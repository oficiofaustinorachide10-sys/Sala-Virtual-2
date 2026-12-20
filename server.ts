import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import multer from 'multer';
import { WebSocket, WebSocketServer } from 'ws';
import type {
  BoardObject,
  ChatMessage,
  LiveAttendanceEntry,
  Participant,
  PresentationDeck,
  RoomPermissions,
  RoomStateSnapshot,
  StageMode,
  UserRole,
} from './src/shared/types.ts';

const PORT = Number(process.env.PORT || 3000);
const SLIDES_ROOT = '/tmp/aulaviva-slides';

fs.mkdirSync(SLIDES_ROOT, { recursive: true });

interface ConnectedClient {
  ws: WebSocket;
  participantId: string;
  roomId: string;
}

interface InternalAttendance {
  studentId: string;
  studentName: string;
  accumulatedMs: number;
  activeSinceMs: number | null;
  joinedAtMs: number;
  lastSeenAtMs: number;
}

interface InternalRoom {
  roomId: string;
  roomTitle: string;
  ownerId: string;
  ownerName: string;
  discipline: string;
  disciplineKey: string;
  lessonNumber: number;
  scheduledAtMs: number;
  participants: Map<string, Participant>;
  attendance: Map<string, InternalAttendance>;
  clients: Map<string, WebSocket>;
  permissions: RoomPermissions;
  stageMode: StageMode;
  whiteboardPages: string[];
  currentWhiteboardPageIndex: number;
  boardObjects: Map<string, BoardObject[]>;
  presentation: PresentationDeck | null;
  screenSharerId: string | null;
  screenSharerName: string | null;
  chat: ChatMessage[];
  lastActivity: number;
}

const rooms = new Map<string, InternalRoom>();

const PARTICIPANT_COLORS = [
  '#0284C7',
  '#059669',
  '#D97706',
  '#7C3AED',
  '#DB2777',
  '#0D9488',
  '#DC2626',
  '#4F46E5',
];

function computeAttendanceSeconds(rec: InternalAttendance, nowMs: number): number {
  const extra = rec.activeSinceMs !== null ? Math.max(0, nowMs - rec.activeSinceMs) : 0;
  return Math.floor((rec.accumulatedMs + extra) / 1000);
}

function serializeAttendance(room: InternalRoom, nowMs: number = Date.now()): LiveAttendanceEntry[] {
  const list: LiveAttendanceEntry[] = [];
  for (const rec of room.attendance.values()) {
    const totalSeconds = computeAttendanceSeconds(rec, nowMs);
    const totalMinutes = Math.floor(totalSeconds / 60);
    list.push({
      studentId: rec.studentId,
      studentName: rec.studentName,
      totalSeconds,
      totalMinutes,
      present: totalMinutes >= 10,
      connected: rec.activeSinceMs !== null,
      joinedAtMs: rec.joinedAtMs,
      lastSeenAtMs: rec.activeSinceMs !== null ? nowMs : rec.lastSeenAtMs,
    });
  }
  return list.sort((a, b) => {
    if (a.present !== b.present) return a.present ? -1 : 1;
    return a.studentName.localeCompare(b.studentName, 'pt-BR');
  });
}

function getOrCreateRoom(meta: {
  roomId: string;
  ownerId: string;
  ownerName: string;
  discipline: string;
  disciplineKey: string;
  lessonNumber: number;
  scheduledAtMs: number;
}): InternalRoom {
  const normalizedId = meta.roomId.trim().toUpperCase();
  let room = rooms.get(normalizedId);
  if (!room) {
    const title = `${meta.discipline} — Aula ${meta.lessonNumber}`;
    room = {
      roomId: normalizedId,
      roomTitle: title,
      ownerId: meta.ownerId,
      ownerName: meta.ownerName,
      discipline: meta.discipline,
      disciplineKey: meta.disciplineKey,
      lessonNumber: meta.lessonNumber,
      scheduledAtMs: meta.scheduledAtMs,
      participants: new Map(),
      attendance: new Map(),
      clients: new Map(),
      permissions: {
        allowStudentMic: true,
        allowStudentCam: true,
        allowStudentDraw: true,
        allowStudentChat: true,
      },
      stageMode: 'whiteboard',
      whiteboardPages: ['wb-1'],
      currentWhiteboardPageIndex: 0,
      boardObjects: new Map([['wb-1', []]]),
      presentation: null,
      screenSharerId: null,
      screenSharerName: null,
      chat: [
        {
          id: crypto.randomUUID(),
          senderId: 'system',
          senderName: 'AulaViva',
          senderRole: 'teacher',
          text: `${title} iniciada. Presença registrada automaticamente após 10 minutos de permanência.`,
          timestamp: Date.now(),
          kind: 'system',
        },
      ],
      lastActivity: Date.now(),
    };
    rooms.set(normalizedId, room);
  }
  room.lastActivity = Date.now();
  return room;
}

function serializeRoom(room: InternalRoom): RoomStateSnapshot {
  const nowMs = Date.now();
  const boardObjectsObj: Record<string, BoardObject[]> = {};
  for (const [key, list] of room.boardObjects.entries()) {
    boardObjectsObj[key] = list;
  }

  const participants = Array.from(room.participants.values()).map((p) => {
    const att = room.attendance.get(p.id);
    return {
      ...p,
      attendanceSeconds: att ? computeAttendanceSeconds(att, nowMs) : 0,
    };
  });

  return {
    roomId: room.roomId,
    roomTitle: room.roomTitle,
    ownerId: room.ownerId,
    ownerName: room.ownerName,
    discipline: room.discipline,
    disciplineKey: room.disciplineKey,
    lessonNumber: room.lessonNumber,
    scheduledAtMs: room.scheduledAtMs,
    participants,
    attendance: serializeAttendance(room, nowMs),
    permissions: { ...room.permissions },
    stageMode: room.stageMode,
    whiteboardPages: [...room.whiteboardPages],
    currentWhiteboardPageIndex: room.currentWhiteboardPageIndex,
    boardObjects: boardObjectsObj,
    presentation: room.presentation ? { ...room.presentation } : null,
    screenSharerId: room.screenSharerId,
    screenSharerName: room.screenSharerName,
    chat: [...room.chat],
  };
}

function sendJson(ws: WebSocket | undefined, payload: unknown) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcast(room: InternalRoom, payload: unknown, excludeId?: string) {
  const raw = JSON.stringify(payload);
  for (const [pid, clientWs] of room.clients.entries()) {
    if (excludeId && pid === excludeId) continue;
    if (clientWs.readyState === WebSocket.OPEN) {
      clientWs.send(raw);
    }
  }
}

function effectiveMicAllowed(participant: Participant, perms: RoomPermissions): boolean {
  if (participant.role === 'teacher') return true;
  if (participant.canMic !== null) return participant.canMic;
  return perms.allowStudentMic;
}

function effectiveCamAllowed(participant: Participant, perms: RoomPermissions): boolean {
  if (participant.role === 'teacher') return true;
  if (participant.canCam !== null) return participant.canCam;
  return perms.allowStudentCam;
}

function effectiveDrawAllowed(participant: Participant, perms: RoomPermissions): boolean {
  if (participant.role === 'teacher') return true;
  if (participant.canDraw !== null) return participant.canDraw;
  return perms.allowStudentDraw;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 25 * 1024 * 1024,
    files: 150,
  },
});

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, rooms: rooms.size });
  });

  // Upload rendered visual pages (each page as an exact image file)
  app.post('/api/presentations', upload.array('pages', 150), (req, res) => {
    try {
      const files = req.files as Express.Multer.File[] | undefined;
      if (!files || files.length === 0) {
        res.status(400).json({ error: 'Nenhuma página visual foi enviada.' });
        return;
      }

      const presentationId = crypto.randomUUID().slice(0, 12);
      const deckDir = path.join(SLIDES_ROOT, presentationId);
      fs.mkdirSync(deckDir, { recursive: true });

      const title =
        typeof req.body?.title === 'string' && req.body.title.trim()
          ? req.body.title.trim().slice(0, 160)
          : 'Apresentação da Aula';
      const fileType =
        typeof req.body?.fileType === 'string' && req.body.fileType.trim()
          ? req.body.fileType.trim().slice(0, 40)
          : 'document';

      const pageUrls: string[] = [];

      files.forEach((file, index) => {
        const mime = file.mimetype || 'image/png';
        let ext = 'png';
        if (mime.includes('jpeg') || mime.includes('jpg')) ext = 'jpg';
        else if (mime.includes('webp')) ext = 'webp';
        else if (mime.includes('svg')) ext = 'svg';
        else if (mime.includes('gif')) ext = 'gif';

        const filename = `page-${index + 1}.${ext}`;
        fs.writeFileSync(path.join(deckDir, filename), file.buffer);
        pageUrls.push(`/api/presentations/${presentationId}/page/${filename}`);
      });

      res.json({
        id: presentationId,
        title,
        fileType,
        totalPages: pageUrls.length,
        pageUrls,
        currentPage: 1,
      });
    } catch (err) {
      console.error('Upload presentation error:', err);
      res.status(500).json({ error: 'Falha ao salvar páginas da apresentação.' });
    }
  });

  // Serve exact visual page image
  app.get('/api/presentations/:id/page/:filename', (req, res) => {
    const safeId = req.params.id.replace(/[^a-zA-Z0-9_-]/g, '');
    const safeFilename = path.basename(req.params.filename);
    const filePath = path.join(SLIDES_ROOT, safeId, safeFilename);

    if (!filePath.startsWith(SLIDES_ROOT) || !fs.existsSync(filePath)) {
      res.status(404).send('Página não encontrada.');
      return;
    }

    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.sendFile(filePath);
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    let clientInfo: ConnectedClient | null = null;

    ws.on('message', (raw) => {
      let msg: { type: string; payload?: Record<string, unknown> };
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }

      if (msg.type === 'room:join') {
        const payload = msg.payload || {};
        const roomId = String(payload.roomId || '').trim().toUpperCase();
        const ownerId = String(payload.ownerId || '').trim();
        const ownerName = String(payload.ownerName || 'Professor').trim().slice(0, 80);
        const discipline = String(payload.discipline || 'Aula').trim().slice(0, 120);
        const disciplineKey = String(payload.disciplineKey || 'aula').trim().slice(0, 120);
        const lessonNumber = Math.max(1, Number(payload.lessonNumber) || 1);
        const scheduledAtMs = Number(payload.scheduledAtMs) || Date.now();
        const userId = String(payload.participantId || '').trim() || crypto.randomUUID();
        const name = String(payload.name || 'Participante').trim().slice(0, 80);
        const priorSeconds = Math.max(0, Number(payload.priorSeconds) || 0);

        if (!roomId || !ownerId) return;

        const room = getOrCreateRoom({
          roomId,
          ownerId,
          ownerName,
          discipline,
          disciplineKey,
          lessonNumber,
          scheduledAtMs,
        });

        // Role is strictly derived from room ownership (creator == teacher, everyone else == student)
        const role: UserRole = room.ownerId === userId ? 'teacher' : 'student';

        // Close any stale duplicate WebSocket belonging to the same userId (reconnect deduplication)
        const previousWs = room.clients.get(userId);
        if (previousWs && previousWs !== ws && previousWs.readyState === WebSocket.OPEN) {
          previousWs.close(4000, 'Reconnected from another session');
        }

        const nowMs = Date.now();

        // Update / resume attendance record for students (NEVER duplicates names!)
        let attSeconds = 0;
        if (role === 'student') {
          let att = room.attendance.get(userId);
          if (!att) {
            att = {
              studentId: userId,
              studentName: name,
              accumulatedMs: priorSeconds * 1000,
              activeSinceMs: nowMs,
              joinedAtMs: nowMs,
              lastSeenAtMs: nowMs,
            };
            room.attendance.set(userId, att);
          } else {
            att.studentName = name;
            if (priorSeconds * 1000 > att.accumulatedMs && att.activeSinceMs === null) {
              att.accumulatedMs = priorSeconds * 1000;
            }
            if (att.activeSinceMs === null) {
              att.activeSinceMs = nowMs;
            }
            att.lastSeenAtMs = nowMs;
          }
          attSeconds = computeAttendanceSeconds(att, nowMs);
        }

        // Reuse existing participant slot on reconnect so permissions & color persist
        const existingParticipant = room.participants.get(userId);
        const canMic = role === 'teacher' ? true : existingParticipant?.canMic ?? room.permissions.allowStudentMic;
        const canCam = role === 'teacher' ? true : existingParticipant?.canCam ?? room.permissions.allowStudentCam;

        const participant: Participant = existingParticipant
          ? {
              ...existingParticipant,
              name,
              role,
              connected: true,
              micOn: Boolean(payload.micOn) && canMic,
              camOn: Boolean(payload.camOn) && canCam,
              speaking: false,
              attendanceSeconds: attSeconds,
            }
          : {
              id: userId,
              name,
              role,
              color: PARTICIPANT_COLORS[room.participants.size % PARTICIPANT_COLORS.length],
              micOn: Boolean(payload.micOn) && canMic,
              camOn: Boolean(payload.camOn) && canCam,
              speaking: false,
              handRaised: false,
              handRaisedAt: null,
              spotlighted: role === 'teacher',
              canMic: null,
              canCam: null,
              canDraw: null,
              connected: true,
              attendanceSeconds: attSeconds,
            };

        clientInfo = {
          ws,
          participantId: userId,
          roomId: room.roomId,
        };

        room.participants.set(userId, participant);
        room.clients.set(userId, ws);
        room.lastActivity = nowMs;

        sendJson(ws, {
          type: 'room:init',
          payload: {
            selfId: userId,
            state: serializeRoom(room),
          },
        });

        broadcast(
          room,
          {
            type: 'participant:joined',
            payload: { participant },
          },
          userId
        );

        broadcast(room, {
          type: 'attendance:snapshot',
          payload: { attendance: serializeAttendance(room, nowMs) },
        });
        return;
      }

      if (!clientInfo) return;
      const room = rooms.get(clientInfo.roomId);
      if (!room) return;
      const actor = room.participants.get(clientInfo.participantId);
      if (!actor) return;

      room.lastActivity = Date.now();
      const payload = msg.payload || {};

      switch (msg.type) {
        case 'media:state': {
          const wantMic = typeof payload.micOn === 'boolean' ? payload.micOn : actor.micOn;
          const wantCam = typeof payload.camOn === 'boolean' ? payload.camOn : actor.camOn;

          const micAllowed = effectiveMicAllowed(actor, room.permissions);
          const camAllowed = effectiveCamAllowed(actor, room.permissions);

          actor.micOn = wantMic && micAllowed;
          actor.camOn = wantCam && camAllowed;
          if (!actor.micOn) actor.speaking = false;

          if ((wantMic && !micAllowed) || (wantCam && !camAllowed)) {
            sendJson(ws, {
              type: 'moderation:denied',
              payload: {
                reason:
                  wantMic && !micAllowed
                    ? 'O professor desativou a permissão de microfone para você.'
                    : 'O professor desativou a permissão de câmera para você.',
              },
            });
          }

          broadcast(room, {
            type: 'participant:updated',
            payload: { participant: actor },
          });
          break;
        }

        case 'media:speaking': {
          const isSpeaking = Boolean(payload.speaking) && actor.micOn;
          if (actor.speaking !== isSpeaking) {
            actor.speaking = isSpeaking;
            broadcast(room, {
              type: 'participant:updated',
              payload: { participant: actor },
            });
          }
          break;
        }

        case 'hand:toggle': {
          const next = typeof payload.handRaised === 'boolean' ? payload.handRaised : !actor.handRaised;
          actor.handRaised = next;
          actor.handRaisedAt = next ? Date.now() : null;
          broadcast(room, {
            type: 'participant:updated',
            payload: { participant: actor },
          });
          break;
        }

        case 'moderation:permissions': {
          if (actor.role !== 'teacher') return;
          if (typeof payload.allowStudentMic === 'boolean') {
            room.permissions.allowStudentMic = payload.allowStudentMic;
          }
          if (typeof payload.allowStudentCam === 'boolean') {
            room.permissions.allowStudentCam = payload.allowStudentCam;
          }
          if (typeof payload.allowStudentDraw === 'boolean') {
            room.permissions.allowStudentDraw = payload.allowStudentDraw;
          }
          if (typeof payload.allowStudentChat === 'boolean') {
            room.permissions.allowStudentChat = payload.allowStudentChat;
          }

          for (const p of room.participants.values()) {
            if (p.role === 'student') {
              const micOk = effectiveMicAllowed(p, room.permissions);
              const camOk = effectiveCamAllowed(p, room.permissions);
              let changed = false;
              if (!micOk && p.micOn) {
                p.micOn = false;
                p.speaking = false;
                changed = true;
                sendJson(room.clients.get(p.id), {
                  type: 'moderation:force-media',
                  payload: { micOn: false, reason: 'Microfones dos alunos desativados pelo professor.' },
                });
              }
              if (!camOk && p.camOn) {
                p.camOn = false;
                changed = true;
                sendJson(room.clients.get(p.id), {
                  type: 'moderation:force-media',
                  payload: { camOn: false, reason: 'Câmeras dos alunos desativadas pelo professor.' },
                });
              }
              if (changed) {
                broadcast(room, {
                  type: 'participant:updated',
                  payload: { participant: p },
                });
              }
            }
          }

          broadcast(room, {
            type: 'permissions:updated',
            payload: { permissions: { ...room.permissions } },
          });
          break;
        }

        case 'moderation:mute-all': {
          if (actor.role !== 'teacher') return;
          for (const p of room.participants.values()) {
            if (p.role === 'student' && (p.micOn || p.speaking)) {
              p.micOn = false;
              p.speaking = false;
              sendJson(room.clients.get(p.id), {
                type: 'moderation:force-media',
                payload: { micOn: false, reason: 'O professor silenciou todos os alunos.' },
              });
              broadcast(room, {
                type: 'participant:updated',
                payload: { participant: p },
              });
            }
          }
          break;
        }

        case 'moderation:participant': {
          if (actor.role !== 'teacher') return;
          const targetId = String(payload.targetId || '');
          const target = room.participants.get(targetId);
          if (!target) return;

          if (payload.canMic !== undefined) {
            target.canMic = payload.canMic === null ? null : Boolean(payload.canMic);
          }
          if (payload.canCam !== undefined) {
            target.canCam = payload.canCam === null ? null : Boolean(payload.canCam);
          }
          if (payload.canDraw !== undefined) {
            target.canDraw = payload.canDraw === null ? null : Boolean(payload.canDraw);
          }
          if (typeof payload.handRaised === 'boolean') {
            target.handRaised = payload.handRaised;
            target.handRaisedAt = payload.handRaised ? Date.now() : null;
          }
          if (typeof payload.spotlighted === 'boolean') {
            target.spotlighted = payload.spotlighted;
          }

          const forcePayload: { micOn?: boolean; camOn?: boolean; reason?: string } = {};
          if (payload.micOn === false || !effectiveMicAllowed(target, room.permissions)) {
            if (target.micOn) {
              target.micOn = false;
              target.speaking = false;
              forcePayload.micOn = false;
              forcePayload.reason = 'Seu microfone foi desligado pelo professor.';
            }
          }
          if (payload.camOn === false || !effectiveCamAllowed(target, room.permissions)) {
            if (target.camOn) {
              target.camOn = false;
              forcePayload.camOn = false;
              forcePayload.reason = forcePayload.reason || 'Sua câmera foi desligada pelo professor.';
            }
          }

          if (forcePayload.micOn !== undefined || forcePayload.camOn !== undefined) {
            sendJson(room.clients.get(target.id), {
              type: 'moderation:force-media',
              payload: forcePayload,
            });
          }

          broadcast(room, {
            type: 'participant:updated',
            payload: { participant: target },
          });
          break;
        }

        case 'stage:mode': {
          const mode = payload.stageMode as StageMode;
          if (mode !== 'whiteboard' && mode !== 'presentation' && mode !== 'screenshare') return;
          if (actor.role !== 'teacher' && room.screenSharerId !== actor.id) return;
          room.stageMode = mode;
          broadcast(room, {
            type: 'stage:mode',
            payload: { stageMode: mode },
          });
          break;
        }

        case 'whiteboard:page-add': {
          if (!effectiveDrawAllowed(actor, room.permissions)) return;
          const newPageId = `wb-${room.whiteboardPages.length + 1}-${crypto.randomUUID().slice(0, 4)}`;
          room.whiteboardPages.push(newPageId);
          room.boardObjects.set(newPageId, []);
          room.currentWhiteboardPageIndex = room.whiteboardPages.length - 1;
          room.stageMode = 'whiteboard';
          broadcast(room, {
            type: 'whiteboard:pages',
            payload: {
              whiteboardPages: room.whiteboardPages,
              currentWhiteboardPageIndex: room.currentWhiteboardPageIndex,
              stageMode: room.stageMode,
            },
          });
          break;
        }

        case 'whiteboard:page-select': {
          if (actor.role !== 'teacher') return;
          const index = Number(payload.index);
          if (Number.isInteger(index) && index >= 0 && index < room.whiteboardPages.length) {
            room.currentWhiteboardPageIndex = index;
            room.stageMode = 'whiteboard';
            broadcast(room, {
              type: 'whiteboard:pages',
              payload: {
                whiteboardPages: room.whiteboardPages,
                currentWhiteboardPageIndex: room.currentWhiteboardPageIndex,
                stageMode: room.stageMode,
              },
            });
          }
          break;
        }

        case 'draw:add': {
          if (!effectiveDrawAllowed(actor, room.permissions)) return;
          const obj = payload.object as unknown as BoardObject | undefined;
          if (!obj || !obj.id || !obj.boardId) return;

          const existingList = room.boardObjects.get(obj.boardId) || [];
          const idx = existingList.findIndex((item) => item.id === obj.id);
          const sanitized: BoardObject = {
            ...obj,
            authorId: idx >= 0 ? existingList[idx].authorId : actor.id,
            authorName: idx >= 0 ? existingList[idx].authorName : actor.name,
            createdAt: obj.createdAt || Date.now(),
          };

          if (idx >= 0) {
            if (actor.role !== 'teacher' && existingList[idx].authorId !== actor.id) return;
            existingList[idx] = sanitized;
          } else {
            existingList.push(sanitized);
          }
          room.boardObjects.set(obj.boardId, existingList);

          broadcast(room, {
            type: 'draw:add',
            payload: { object: sanitized },
          });
          break;
        }

        case 'draw:upsert': {
          if (!effectiveDrawAllowed(actor, room.permissions)) return;
          const obj = payload.object as unknown as BoardObject | undefined;
          if (!obj || !obj.id || !obj.boardId) return;

          const existingList = room.boardObjects.get(obj.boardId) || [];
          const idx = existingList.findIndex((item) => item.id === obj.id);

          const sanitized: BoardObject = {
            ...obj,
            authorId: idx >= 0 ? existingList[idx].authorId : actor.id,
            authorName: idx >= 0 ? existingList[idx].authorName : actor.name,
            createdAt: idx >= 0 ? existingList[idx].createdAt : obj.createdAt || Date.now(),
          };

          if (idx >= 0) {
            if (actor.role !== 'teacher' && existingList[idx].authorId !== actor.id) return;
            existingList[idx] = sanitized;
          } else {
            existingList.push(sanitized);
          }
          room.boardObjects.set(obj.boardId, existingList);

          broadcast(
            room,
            {
              type: 'draw:upsert',
              payload: { object: sanitized },
            },
            actor.id
          );
          break;
        }

        case 'draw:preview': {
          if (!effectiveDrawAllowed(actor, room.permissions)) return;
          broadcast(
            room,
            {
              type: 'draw:preview',
              payload: {
                participantId: actor.id,
                boardId: payload.boardId,
                object: payload.object || null,
              },
            },
            actor.id
          );
          break;
        }

        case 'draw:delete': {
          const boardId = String(payload.boardId || '');
          const objectId = String(payload.objectId || '');
          const list = room.boardObjects.get(boardId);
          if (!list) return;
          const target = list.find((o) => o.id === objectId);
          if (!target) return;
          if (actor.role !== 'teacher' && target.authorId !== actor.id) return;

          room.boardObjects.set(
            boardId,
            list.filter((o) => o.id !== objectId)
          );
          broadcast(room, {
            type: 'draw:delete',
            payload: { boardId, objectId },
          });
          break;
        }

        case 'draw:clear': {
          if (actor.role !== 'teacher') return;
          const boardId = String(payload.boardId || '');
          room.boardObjects.set(boardId, []);
          broadcast(room, {
            type: 'draw:clear',
            payload: { boardId },
          });
          break;
        }

        case 'pointer:move': {
          broadcast(
            room,
            {
              type: 'pointer:move',
              payload: {
                participantId: actor.id,
                name: actor.name,
                color: actor.color,
                boardId: payload.boardId,
                x: payload.x,
                y: payload.y,
                kind: payload.kind === 'laser' ? 'laser' : 'cursor',
                active: Boolean(payload.active),
              },
            },
            actor.id
          );
          break;
        }

        case 'presentation:set': {
          if (actor.role !== 'teacher') return;
          const deck = payload.presentation as unknown as PresentationDeck | undefined;
          if (!deck || !deck.id || !Array.isArray(deck.pageUrls)) return;
          room.presentation = {
            id: deck.id,
            title: deck.title,
            fileType: deck.fileType,
            uploadedBy: actor.name,
            totalPages: deck.pageUrls.length,
            pageUrls: deck.pageUrls,
            currentPage: 1,
          };
          room.stageMode = 'presentation';
          broadcast(room, {
            type: 'presentation:set',
            payload: {
              presentation: room.presentation,
              stageMode: room.stageMode,
            },
          });
          break;
        }

        case 'presentation:page': {
          if (actor.role !== 'teacher' || !room.presentation) return;
          const page = Number(payload.page);
          if (Number.isInteger(page) && page >= 1 && page <= room.presentation.totalPages) {
            room.presentation.currentPage = page;
            room.stageMode = 'presentation';
            broadcast(room, {
              type: 'presentation:page',
              payload: { page },
            });
          }
          break;
        }

        case 'screenshare:start': {
          if (actor.role !== 'teacher') return;
          room.screenSharerId = actor.id;
          room.screenSharerName = actor.name;
          room.stageMode = 'screenshare';
          broadcast(room, {
            type: 'screenshare:state',
            payload: {
              screenSharerId: room.screenSharerId,
              screenSharerName: room.screenSharerName,
              stageMode: room.stageMode,
            },
          });
          break;
        }

        case 'screenshare:stop': {
          if (actor.id !== room.screenSharerId && actor.role !== 'teacher') return;
          room.screenSharerId = null;
          room.screenSharerName = null;
          room.stageMode = room.presentation ? 'presentation' : 'whiteboard';
          broadcast(room, {
            type: 'screenshare:state',
            payload: {
              screenSharerId: null,
              screenSharerName: null,
              stageMode: room.stageMode,
            },
          });
          break;
        }

        case 'chat:send': {
          if (actor.role !== 'teacher' && !room.permissions.allowStudentChat) {
            sendJson(ws, {
              type: 'moderation:denied',
              payload: { reason: 'O chat para alunos está desativado no momento.' },
            });
            return;
          }
          const text = String(payload.text || '').trim().slice(0, 1000);
          if (!text) return;

          const message: ChatMessage = {
            id: crypto.randomUUID(),
            senderId: actor.id,
            senderName: actor.name,
            senderRole: actor.role,
            text,
            timestamp: Date.now(),
            kind: 'message',
          };
          room.chat.push(message);
          if (room.chat.length > 250) room.chat.shift();

          broadcast(room, {
            type: 'chat:message',
            payload: { message },
          });
          break;
        }

        case 'rtc:signal': {
          const targetId = String(payload.targetId || '');
          const targetWs = room.clients.get(targetId);
          if (targetWs) {
            sendJson(targetWs, {
              type: 'rtc:signal',
              payload: {
                fromId: actor.id,
                channel: payload.channel || 'camera',
                signal: payload.signal,
              },
            });
          }
          break;
        }
      }
    });

    ws.on('close', () => {
      if (!clientInfo) return;
      const room = rooms.get(clientInfo.roomId);
      if (!room) return;
      const pid = clientInfo.participantId;

      // Ignore close event from a superseded duplicate WebSocket during reconnect
      if (room.clients.get(pid) !== ws) return;

      room.clients.delete(pid);
      room.participants.delete(pid);

      // Pause attendance clock while preserving accumulated seconds for deduplicated reconnect!
      const att = room.attendance.get(pid);
      if (att && att.activeSinceMs !== null) {
        const nowMs = Date.now();
        att.accumulatedMs += Math.max(0, nowMs - att.activeSinceMs);
        att.activeSinceMs = null;
        att.lastSeenAtMs = nowMs;
      }

      if (room.screenSharerId === pid) {
        room.screenSharerId = null;
        room.screenSharerName = null;
        room.stageMode = room.presentation ? 'presentation' : 'whiteboard';
        broadcast(room, {
          type: 'screenshare:state',
          payload: {
            screenSharerId: null,
            screenSharerName: null,
            stageMode: room.stageMode,
          },
        });
      }

      broadcast(room, {
        type: 'participant:left',
        payload: { participantId: pid },
      });

      broadcast(room, {
        type: 'attendance:snapshot',
        payload: { attendance: serializeAttendance(room) },
      });
    });
  });

  // Periodic authoritative attendance tick (every 5 seconds for connected rooms)
  setInterval(() => {
    const nowMs = Date.now();
    for (const room of rooms.values()) {
      if (room.clients.size > 0 && room.attendance.size > 0) {
        broadcast(room, {
          type: 'attendance:snapshot',
          payload: { attendance: serializeAttendance(room, nowMs) },
        });
      }
    }
  }, 5000);

  // Periodic cleanup of inactive empty rooms (keep 2 hours for reconnect continuity)
  setInterval(() => {
    const now = Date.now();
    for (const [id, room] of rooms.entries()) {
      if (room.clients.size === 0 && now - room.lastActivity > 2 * 60 * 60 * 1000) {
        rooms.delete(id);
      }
    }
  }, 10 * 60 * 1000);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`AulaViva server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
