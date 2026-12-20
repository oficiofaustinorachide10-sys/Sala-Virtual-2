import { useCallback, useEffect, useRef, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { upsertStudentAttendance } from '../services/classroomDb';
import type {
  AttendanceRecord,
  BoardObject,
  ChatMessage,
  ClassroomRoom,
  EphemeralPointer,
  LiveAttendanceEntry,
  Participant,
  PresentationDeck,
  RoomPermissions,
  RoomStateSnapshot,
  StageMode,
} from '../shared/types';

export interface JoinConfig {
  room: ClassroomRoom;
  userId: string;
  name: string;
  micOn: boolean;
  camOn: boolean;
}

export interface ToastNotice {
  id: string;
  text: string;
  tone: 'info' | 'warning' | 'error';
}

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

export function useClassroom() {
  const [connected, setConnected] = useState(false);
  const [joined, setJoined] = useState(false);
  const [selfId, setSelfId] = useState<string | null>(null);
  const [activeRoom, setActiveRoom] = useState<ClassroomRoom | null>(null);
  const [roomState, setRoomState] = useState<RoomStateSnapshot | null>(null);
  const [remotePointers, setRemotePointers] = useState<Record<string, EphemeralPointer>>({});
  const [remoteDrafts, setRemoteDrafts] = useState<Record<string, BoardObject>>({});
  const [notices, setNotices] = useState<ToastNotice[]>([]);

  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [localScreenStream, setLocalScreenStream] = useState<MediaStream | null>(null);
  const [remoteStreams, setRemoteStreams] = useState<Record<string, MediaStream>>({});
  const [remoteScreenStream, setRemoteScreenStream] = useState<MediaStream | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const joinConfigRef = useRef<JoinConfig | null>(null);
  const selfIdRef = useRef<string | null>(null);
  const activeRoomRef = useRef<ClassroomRoom | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const localScreenStreamRef = useRef<MediaStream | null>(null);
  const peerConnectionsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const screenPeersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const reconnectTimerRef = useRef<number | null>(null);

  const lastAttendanceSyncMsRef = useRef<number>(0);
  const lastAttendanceSecondsRef = useRef<number>(0);
  const attendanceJoinedAtRef = useRef<number>(Date.now());
  const lastPresentNotifiedRef = useRef<boolean>(false);

  const addNotice = useCallback((text: string, tone: ToastNotice['tone'] = 'info') => {
    const id = crypto.randomUUID();
    setNotices((prev) => [...prev.slice(-3), { id, text, tone }]);
    window.setTimeout(() => {
      setNotices((prev) => prev.filter((n) => n.id !== id));
    }, 4500);
  }, []);

  const sendWs = useCallback((type: string, payload: Record<string, unknown> = {}) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type, payload }));
    }
  }, []);

  const persistOwnAttendance = useCallback(
    async (entry: LiveAttendanceEntry, force = false) => {
      const room = activeRoomRef.current;
      const uid = selfIdRef.current;
      if (!room || !uid || room.ownerId === uid) return;

      const now = Date.now();
      const crossedTenMin = entry.present && !lastPresentNotifiedRef.current;
      const elapsedSinceLastSync = now - lastAttendanceSyncMsRef.current;

      if (!force && !crossedTenMin && elapsedSinceLastSync < 60000) {
        return;
      }

      lastAttendanceSyncMsRef.current = now;
      lastAttendanceSecondsRef.current = Math.max(
        lastAttendanceSecondsRef.current,
        entry.totalSeconds
      );

      if (crossedTenMin) {
        lastPresentNotifiedRef.current = true;
        addNotice(
          `Presença confirmada em ${room.discipline} — Aula ${room.lessonNumber} (10+ minutos).`,
          'info'
        );
      }

      try {
        await upsertStudentAttendance({
          room,
          studentId: uid,
          studentName: entry.studentName,
          totalSeconds: entry.totalSeconds,
          joinedAtMs: Math.min(attendanceJoinedAtRef.current, entry.joinedAtMs),
          lastSeenAtMs: entry.lastSeenAtMs,
        });
      } catch {
        // Error already logged cleanly by handleFirestoreError
      }
    },
    [addNotice]
  );

  const closePeerConnection = useCallback((peerId: string) => {
    const pc = peerConnectionsRef.current.get(peerId);
    if (pc) {
      pc.close();
      peerConnectionsRef.current.delete(peerId);
    }
    setRemoteStreams((prev) => {
      if (!prev[peerId]) return prev;
      const next = { ...prev };
      delete next[peerId];
      return next;
    });
  }, []);

  const closeScreenPeer = useCallback((peerId: string) => {
    const pc = screenPeersRef.current.get(peerId);
    if (pc) {
      pc.close();
      screenPeersRef.current.delete(peerId);
    }
  }, []);

  const createCameraPeer = useCallback(
    (peerId: string, initiator: boolean) => {
      closePeerConnection(peerId);
      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      peerConnectionsRef.current.set(peerId, pc);

      if (localStreamRef.current) {
        for (const track of localStreamRef.current.getTracks()) {
          pc.addTrack(track, localStreamRef.current);
        }
      } else {
        pc.addTransceiver('audio', { direction: 'recvonly' });
        pc.addTransceiver('video', { direction: 'recvonly' });
      }

      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          sendWs('rtc:signal', {
            targetId: peerId,
            channel: 'camera',
            signal: { candidate: ev.candidate },
          });
        }
      };

      pc.ontrack = (ev) => {
        const [stream] = ev.streams;
        if (stream) {
          setRemoteStreams((prev) => ({ ...prev, [peerId]: stream }));
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          closePeerConnection(peerId);
        }
      };

      if (initiator) {
        pc.createOffer()
          .then((offer) => pc.setLocalDescription(offer).then(() => offer))
          .then((offer) => {
            sendWs('rtc:signal', {
              targetId: peerId,
              channel: 'camera',
              signal: { sdp: offer },
            });
          })
          .catch(() => {});
      }

      return pc;
    },
    [closePeerConnection, sendWs]
  );

  const createScreenPeer = useCallback(
    (peerId: string, initiator: boolean) => {
      closeScreenPeer(peerId);
      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      screenPeersRef.current.set(peerId, pc);

      if (initiator && localScreenStreamRef.current) {
        for (const track of localScreenStreamRef.current.getTracks()) {
          pc.addTrack(track, localScreenStreamRef.current);
        }
      } else if (!initiator) {
        pc.addTransceiver('video', { direction: 'recvonly' });
        pc.addTransceiver('audio', { direction: 'recvonly' });
      }

      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          sendWs('rtc:signal', {
            targetId: peerId,
            channel: 'screen',
            signal: { candidate: ev.candidate },
          });
        }
      };

      pc.ontrack = (ev) => {
        const [stream] = ev.streams;
        if (stream) {
          setRemoteScreenStream(stream);
        }
      };

      if (initiator) {
        pc.createOffer()
          .then((offer) => pc.setLocalDescription(offer).then(() => offer))
          .then((offer) => {
            sendWs('rtc:signal', {
              targetId: peerId,
              channel: 'screen',
              signal: { sdp: offer },
            });
          })
          .catch(() => {});
      }

      return pc;
    },
    [closeScreenPeer, sendWs]
  );

  const handleRtcSignal = useCallback(
    async (
      fromId: string,
      channel: string,
      signal: { sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit }
    ) => {
      if (channel === 'screen') {
        let pc = screenPeersRef.current.get(fromId);
        if (signal.sdp) {
          if (signal.sdp.type === 'offer') {
            pc = createScreenPeer(fromId, false);
          }
          if (!pc) return;
          await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
          if (signal.sdp.type === 'offer') {
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            sendWs('rtc:signal', {
              targetId: fromId,
              channel: 'screen',
              signal: { sdp: answer },
            });
          }
        } else if (signal.candidate && pc) {
          await pc.addIceCandidate(new RTCIceCandidate(signal.candidate)).catch(() => {});
        }
        return;
      }

      let pc = peerConnectionsRef.current.get(fromId);
      if (signal.sdp) {
        if (signal.sdp.type === 'offer') {
          if (!pc) pc = createCameraPeer(fromId, false);
          await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          sendWs('rtc:signal', {
            targetId: fromId,
            channel: 'camera',
            signal: { sdp: answer },
          });
        } else if (pc) {
          await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
        }
      } else if (signal.candidate && pc) {
        await pc.addIceCandidate(new RTCIceCandidate(signal.candidate)).catch(() => {});
      }
    },
    [createCameraPeer, createScreenPeer, sendWs]
  );

  // Voice Activity Detection on local audio track
  useEffect(() => {
    if (!localStream || !joined) return;
    const audioTracks = localStream.getAudioTracks();
    if (audioTracks.length === 0) return;

    let ctx: AudioContext | null = null;
    let rafId = 0;
    let lastSpeaking = false;
    let silenceSince = 0;

    try {
      ctx = new AudioContext();
      const source = ctx.createMediaStreamSource(localStream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      const check = () => {
        const track = localStream.getAudioTracks()[0];
        const isTrackLive = Boolean(track && track.enabled && track.readyState === 'live');
        if (!isTrackLive) {
          if (lastSpeaking) {
            lastSpeaking = false;
            sendWs('media:speaking', { speaking: false });
          }
          rafId = window.setTimeout(check, 200);
          return;
        }

        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        const avg = sum / data.length;
        const now = Date.now();

        if (avg > 16) {
          silenceSince = 0;
          if (!lastSpeaking) {
            lastSpeaking = true;
            sendWs('media:speaking', { speaking: true });
          }
        } else if (lastSpeaking) {
          if (!silenceSince) silenceSince = now;
          if (now - silenceSince > 1400) {
            lastSpeaking = false;
            sendWs('media:speaking', { speaking: false });
          }
        }

        rafId = window.setTimeout(check, 160);
      };

      check();
    } catch {
      // AudioContext unavailable
    }

    return () => {
      if (rafId) window.clearTimeout(rafId);
      if (ctx) ctx.close().catch(() => {});
    };
  }, [localStream, joined, sendWs]);

  const connectSocket = useCallback(
    (config: JoinConfig, priorSeconds: number) => {
      if (wsRef.current) {
        wsRef.current.close();
      }

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        setConnected(true);
        ws.send(
          JSON.stringify({
            type: 'room:join',
            payload: {
              roomId: config.room.roomId,
              ownerId: config.room.ownerId,
              ownerName: config.room.ownerName,
              discipline: config.room.discipline,
              disciplineKey: config.room.disciplineKey,
              lessonNumber: config.room.lessonNumber,
              scheduledAtMs: config.room.scheduledAtMs,
              participantId: config.userId,
              name: config.name,
              micOn: config.micOn,
              camOn: config.camOn,
              priorSeconds: Math.max(priorSeconds, lastAttendanceSecondsRef.current),
            },
          })
        );
      };

      ws.onmessage = (event) => {
        let msg: { type: string; payload?: Record<string, unknown> };
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }
        const payload = msg.payload || {};

        switch (msg.type) {
          case 'room:init': {
            const assignedId = String(payload.selfId);
            const state = payload.state as unknown as RoomStateSnapshot;
            selfIdRef.current = assignedId;
            setSelfId(assignedId);
            setRoomState(state);
            setJoined(true);

            const ownAtt = state.attendance?.find((a) => a.studentId === assignedId);
            if (ownAtt) {
              lastPresentNotifiedRef.current = ownAtt.present;
              persistOwnAttendance(ownAtt, true);
            }

            for (const p of state.participants) {
              if (p.id !== assignedId) {
                createCameraPeer(p.id, assignedId < p.id);
              }
            }
            break;
          }

          case 'attendance:snapshot': {
            const attendance = payload.attendance as unknown as LiveAttendanceEntry[];
            setRoomState((prev) => (prev ? { ...prev, attendance } : prev));
            const uid = selfIdRef.current;
            if (uid) {
              const own = attendance.find((a) => a.studentId === uid);
              if (own) {
                persistOwnAttendance(own, false);
              }
            }
            break;
          }

          case 'participant:joined': {
            const participant = payload.participant as unknown as Participant;
            setRoomState((prev) => {
              if (!prev) return prev;
              const exists = prev.participants.some((p) => p.id === participant.id);
              if (exists) {
                return {
                  ...prev,
                  participants: prev.participants.map((p) =>
                    p.id === participant.id ? participant : p
                  ),
                };
              }
              return {
                ...prev,
                participants: [...prev.participants, participant],
              };
            });

            if (selfIdRef.current && participant.id !== selfIdRef.current) {
              createCameraPeer(participant.id, selfIdRef.current < participant.id);
              if (localScreenStreamRef.current) {
                createScreenPeer(participant.id, true);
              }
            }
            break;
          }

          case 'participant:updated': {
            const participant = payload.participant as unknown as Participant;
            setRoomState((prev) => {
              if (!prev) return prev;
              return {
                ...prev,
                participants: prev.participants.map((p) =>
                  p.id === participant.id ? participant : p
                ),
              };
            });
            break;
          }

          case 'participant:left': {
            const pid = String(payload.participantId);
            closePeerConnection(pid);
            closeScreenPeer(pid);
            setRoomState((prev) => {
              if (!prev) return prev;
              return {
                ...prev,
                participants: prev.participants.filter((p) => p.id !== pid),
              };
            });
            setRemotePointers((prev) => {
              if (!prev[pid]) return prev;
              const next = { ...prev };
              delete next[pid];
              return next;
            });
            setRemoteDrafts((prev) => {
              if (!prev[pid]) return prev;
              const next = { ...prev };
              delete next[pid];
              return next;
            });
            break;
          }

          case 'permissions:updated': {
            const permissions = payload.permissions as unknown as RoomPermissions;
            setRoomState((prev) => (prev ? { ...prev, permissions } : prev));
            break;
          }

          case 'moderation:force-media': {
            if (payload.micOn === false && localStreamRef.current) {
              localStreamRef.current.getAudioTracks().forEach((t) => {
                t.enabled = false;
              });
            }
            if (payload.camOn === false && localStreamRef.current) {
              localStreamRef.current.getVideoTracks().forEach((t) => {
                t.enabled = false;
              });
            }
            if (typeof payload.reason === 'string') {
              addNotice(payload.reason, 'warning');
            }
            break;
          }

          case 'moderation:denied': {
            if (typeof payload.reason === 'string') {
              addNotice(payload.reason, 'error');
            }
            break;
          }

          case 'stage:mode': {
            const stageMode = payload.stageMode as StageMode;
            setRoomState((prev) => (prev ? { ...prev, stageMode } : prev));
            break;
          }

          case 'whiteboard:pages': {
            const whiteboardPages = payload.whiteboardPages as string[];
            const currentWhiteboardPageIndex = Number(payload.currentWhiteboardPageIndex);
            const stageMode = payload.stageMode as StageMode;
            setRoomState((prev) => {
              if (!prev) return prev;
              const nextObjects = { ...prev.boardObjects };
              for (const pid of whiteboardPages) {
                if (!nextObjects[pid]) nextObjects[pid] = [];
              }
              return {
                ...prev,
                whiteboardPages,
                currentWhiteboardPageIndex,
                stageMode,
                boardObjects: nextObjects,
              };
            });
            break;
          }

          case 'draw:add':
          case 'draw:upsert': {
            const obj = payload.object as unknown as BoardObject;
            setRemoteDrafts((prev) => {
              if (!prev[obj.authorId]) return prev;
              const next = { ...prev };
              delete next[obj.authorId];
              return next;
            });
            setRoomState((prev) => {
              if (!prev) return prev;
              const list = prev.boardObjects[obj.boardId] || [];
              const idx = list.findIndex((item) => item.id === obj.id);
              const nextList =
                idx >= 0
                  ? list.map((item, i) => (i === idx ? obj : item))
                  : [...list, obj];
              return {
                ...prev,
                boardObjects: {
                  ...prev.boardObjects,
                  [obj.boardId]: nextList,
                },
              };
            });
            break;
          }

          case 'draw:preview': {
            const pid = String(payload.participantId || '');
            const draftObj = (payload.object as unknown as BoardObject | null) || null;
            if (!pid) break;
            setRemoteDrafts((prev) => {
              if (!draftObj) {
                if (!prev[pid]) return prev;
                const next = { ...prev };
                delete next[pid];
                return next;
              }
              return { ...prev, [pid]: draftObj };
            });
            break;
          }

          case 'draw:delete': {
            const boardId = String(payload.boardId);
            const objectId = String(payload.objectId);
            setRoomState((prev) => {
              if (!prev) return prev;
              const list = prev.boardObjects[boardId] || [];
              return {
                ...prev,
                boardObjects: {
                  ...prev.boardObjects,
                  [boardId]: list.filter((item) => item.id !== objectId),
                },
              };
            });
            break;
          }

          case 'draw:clear': {
            const boardId = String(payload.boardId);
            setRoomState((prev) => {
              if (!prev) return prev;
              return {
                ...prev,
                boardObjects: {
                  ...prev.boardObjects,
                  [boardId]: [],
                },
              };
            });
            break;
          }

          case 'pointer:move': {
            const pointer = payload as unknown as EphemeralPointer;
            setRemotePointers((prev) => ({
              ...prev,
              [pointer.participantId]: pointer,
            }));
            break;
          }

          case 'presentation:set': {
            const presentation = payload.presentation as unknown as PresentationDeck;
            const stageMode = payload.stageMode as StageMode;
            setRoomState((prev) => (prev ? { ...prev, presentation, stageMode } : prev));
            break;
          }

          case 'presentation:page': {
            const page = Number(payload.page);
            setRoomState((prev) => {
              if (!prev || !prev.presentation) return prev;
              return {
                ...prev,
                stageMode: 'presentation',
                presentation: { ...prev.presentation, currentPage: page },
              };
            });
            break;
          }

          case 'screenshare:state': {
            const screenSharerId = (payload.screenSharerId as string | null) ?? null;
            const screenSharerName = (payload.screenSharerName as string | null) ?? null;
            const stageMode = payload.stageMode as StageMode;
            if (!screenSharerId) {
              setRemoteScreenStream(null);
            }
            setRoomState((prev) =>
              prev ? { ...prev, screenSharerId, screenSharerName, stageMode } : prev
            );
            break;
          }

          case 'chat:message': {
            const message = payload.message as unknown as ChatMessage;
            setRoomState((prev) => {
              if (!prev) return prev;
              if (prev.chat.some((m) => m.id === message.id)) return prev;
              return {
                ...prev,
                chat: [...prev.chat, message],
              };
            });
            break;
          }

          case 'rtc:signal': {
            const fromId = String(payload.fromId);
            const channel = String(payload.channel || 'camera');
            const signal = payload.signal as {
              sdp?: RTCSessionDescriptionInit;
              candidate?: RTCIceCandidateInit;
            };
            handleRtcSignal(fromId, channel, signal);
            break;
          }
        }
      };

      ws.onclose = () => {
        setConnected(false);
        if (joinConfigRef.current) {
          reconnectTimerRef.current = window.setTimeout(() => {
            if (joinConfigRef.current) {
              connectSocket(joinConfigRef.current, lastAttendanceSecondsRef.current);
            }
          }, 2000);
        }
      };
    },
    [
      addNotice,
      closePeerConnection,
      closeScreenPeer,
      createCameraPeer,
      createScreenPeer,
      handleRtcSignal,
      persistOwnAttendance,
    ]
  );

  const acquireLocalMedia = useCallback(async (wantMic: boolean, wantCam: boolean) => {
    setMediaError(null);
    if (!navigator.mediaDevices?.getUserMedia) return null;
    if (!wantMic && !wantCam) return null;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: wantMic ? { echoCancellation: true, noiseSuppression: true } : false,
        video: wantCam
          ? { width: { ideal: 960 }, height: { ideal: 540 }, frameRate: { ideal: 24 } }
          : false,
      });
      localStreamRef.current = stream;
      setLocalStream(stream);
      return stream;
    } catch {
      setMediaError(
        'Câmera ou microfone indisponível neste dispositivo. Você ainda pode participar normalmente.'
      );
      return null;
    }
  }, []);

  const joinRoom = useCallback(
    async (config: JoinConfig) => {
      joinConfigRef.current = config;
      activeRoomRef.current = config.room;
      selfIdRef.current = config.userId;
      setActiveRoom(config.room);
      setSelfId(config.userId);
      attendanceJoinedAtRef.current = Date.now();
      lastAttendanceSyncMsRef.current = 0;
      lastAttendanceSecondsRef.current = 0;
      lastPresentNotifiedRef.current = false;

      let priorSeconds = 0;
      if (config.room.ownerId !== config.userId) {
        try {
          const attId = `${config.room.roomId}__${config.userId}`;
          const snap = await getDoc(doc(db, 'attendance', attId));
          if (snap.exists()) {
            const data = snap.data() as AttendanceRecord;
            priorSeconds = data.totalSeconds || 0;
            attendanceJoinedAtRef.current = data.joinedAtMs || Date.now();
            lastAttendanceSecondsRef.current = priorSeconds;
            lastPresentNotifiedRef.current = Boolean(data.present);
          }
        } catch {
          // Proceed cleanly with 0 priorSeconds if record does not exist yet
        }
      }

      await acquireLocalMedia(config.micOn, config.camOn);
      connectSocket(config, priorSeconds);
    },
    [acquireLocalMedia, connectSocket]
  );

  const leaveRoom = useCallback(() => {
    const uid = selfIdRef.current;
    if (uid && roomState?.attendance) {
      const own = roomState.attendance.find((a) => a.studentId === uid);
      if (own) {
        persistOwnAttendance(own, true);
      }
    }

    joinConfigRef.current = null;
    activeRoomRef.current = null;
    if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);

    wsRef.current?.close();
    wsRef.current = null;

    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    setLocalStream(null);

    localScreenStreamRef.current?.getTracks().forEach((t) => t.stop());
    localScreenStreamRef.current = null;
    setLocalScreenStream(null);

    for (const pc of peerConnectionsRef.current.values()) pc.close();
    peerConnectionsRef.current.clear();
    for (const pc of screenPeersRef.current.values()) pc.close();
    screenPeersRef.current.clear();

    setRemoteStreams({});
    setRemoteScreenStream(null);
    setRemoteDrafts({});
    setJoined(false);
    setConnected(false);
    setActiveRoom(null);
    setRoomState(null);
    setSelfId(null);
    selfIdRef.current = null;
  }, [persistOwnAttendance, roomState]);

  const toggleMic = useCallback(async () => {
    if (!roomState || !selfId) return;
    const me = roomState.participants.find((p) => p.id === selfId);
    if (!me) return;
    const nextMic = !me.micOn;

    if (nextMic) {
      let stream = localStreamRef.current;
      if (!stream || stream.getAudioTracks().length === 0) {
        try {
          const newAudio = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true },
          });
          const track = newAudio.getAudioTracks()[0];
          if (!stream) {
            stream = newAudio;
            localStreamRef.current = stream;
            setLocalStream(stream);
          } else {
            stream.addTrack(track);
          }
          for (const [peerId, pc] of peerConnectionsRef.current.entries()) {
            pc.addTrack(track, stream);
            pc.createOffer()
              .then((offer) => pc.setLocalDescription(offer).then(() => offer))
              .then((offer) =>
                sendWs('rtc:signal', { targetId: peerId, channel: 'camera', signal: { sdp: offer } })
              )
              .catch(() => {});
          }
        } catch {
          addNotice('Não foi possível acessar o microfone deste dispositivo.', 'warning');
        }
      } else {
        stream.getAudioTracks().forEach((t) => {
          t.enabled = true;
        });
      }
    } else if (localStreamRef.current) {
      localStreamRef.current.getAudioTracks().forEach((t) => {
        t.enabled = false;
      });
    }

    sendWs('media:state', { micOn: nextMic });
  }, [addNotice, roomState, selfId, sendWs]);

  const toggleCam = useCallback(async () => {
    if (!roomState || !selfId) return;
    const me = roomState.participants.find((p) => p.id === selfId);
    if (!me) return;
    const nextCam = !me.camOn;

    if (nextCam) {
      let stream = localStreamRef.current;
      if (!stream || stream.getVideoTracks().length === 0) {
        try {
          const newVideo = await navigator.mediaDevices.getUserMedia({
            video: { width: { ideal: 960 }, height: { ideal: 540 }, frameRate: { ideal: 24 } },
          });
          const track = newVideo.getVideoTracks()[0];
          if (!stream) {
            stream = newVideo;
            localStreamRef.current = stream;
            setLocalStream(stream);
          } else {
            stream.addTrack(track);
            setLocalStream(new MediaStream(stream.getTracks()));
          }
          for (const [peerId, pc] of peerConnectionsRef.current.entries()) {
            pc.addTrack(track, stream);
            pc.createOffer()
              .then((offer) => pc.setLocalDescription(offer).then(() => offer))
              .then((offer) =>
                sendWs('rtc:signal', { targetId: peerId, channel: 'camera', signal: { sdp: offer } })
              )
              .catch(() => {});
          }
        } catch {
          addNotice('Nenhuma câmera encontrada ou permissão negada.', 'warning');
        }
      } else {
        stream.getVideoTracks().forEach((t) => {
          t.enabled = true;
        });
      }
    } else if (localStreamRef.current) {
      localStreamRef.current.getVideoTracks().forEach((t) => {
        t.enabled = false;
      });
    }

    sendWs('media:state', { camOn: nextCam });
  }, [addNotice, roomState, selfId, sendWs]);

  const toggleHand = useCallback(() => {
    if (!roomState || !selfId) return;
    const me = roomState.participants.find((p) => p.id === selfId);
    if (!me) return;
    sendWs('hand:toggle', { handRaised: !me.handRaised });
  }, [roomState, selfId, sendWs]);

  const stopScreenShare = useCallback(() => {
    if (localScreenStreamRef.current) {
      localScreenStreamRef.current.getTracks().forEach((t) => t.stop());
      localScreenStreamRef.current = null;
      setLocalScreenStream(null);
    }
    for (const pid of screenPeersRef.current.keys()) {
      closeScreenPeer(pid);
    }
    sendWs('screenshare:stop');
  }, [closeScreenPeer, sendWs]);

  const startScreenShare = useCallback(async () => {
    if (!navigator.mediaDevices?.getDisplayMedia) {
      addNotice('Compartilhamento de tela não suportado neste navegador.', 'error');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 24 } },
        audio: true,
      });
      localScreenStreamRef.current = stream;
      setLocalScreenStream(stream);

      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack) {
        videoTrack.onended = () => {
          stopScreenShare();
        };
      }

      sendWs('screenshare:start');
      if (roomState && selfId) {
        for (const p of roomState.participants) {
          if (p.id !== selfId) {
            createScreenPeer(p.id, true);
          }
        }
      }
    } catch {
      addNotice(
        'Compartilhamento de tela cancelado ou bloqueado pelas permissões do navegador.',
        'warning'
      );
    }
  }, [addNotice, createScreenPeer, roomState, selfId, sendWs, stopScreenShare]);

  useEffect(() => {
    return () => {
      joinConfigRef.current = null;
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      wsRef.current?.close();
    };
  }, []);

  const currentUser = roomState?.participants.find((p) => p.id === selfId) || null;

  return {
    connected,
    joined,
    selfId,
    activeRoom,
    currentUser,
    roomState,
    remotePointers,
    remoteDrafts,
    notices,
    localStream,
    localScreenStream,
    remoteStreams,
    remoteScreenStream,
    mediaError,
    joinRoom,
    leaveRoom,
    toggleMic,
    toggleCam,
    toggleHand,
    startScreenShare,
    stopScreenShare,
    sendWs,
    addNotice,
  };
}
