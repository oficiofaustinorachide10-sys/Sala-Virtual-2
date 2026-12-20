import React, { useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileUp,
  Hand,
  LogOut,
  MessageSquare,
  Mic,
  MicOff,
  Monitor,
  MonitorOff,
  Users,
  Video,
  VideoOff,
  Wifi,
} from 'lucide-react';
import type { ToastNotice } from '../hooks/useClassroom';
import type {
  AttendanceRecord,
  BoardObject,
  EphemeralPointer,
  Participant,
  PresentationDeck,
  RoomPermissions,
  RoomStateSnapshot,
  StageMode,
} from '../shared/types';
import { downloadProtectedAttendancePdf } from '../utils/attendancePdf';
import { SidebarPanel } from './SidebarPanel';
import { StageArea } from './StageArea';
import { VideoTile } from './VideoTile';

interface ClassroomViewProps {
  connected: boolean;
  selfId: string;
  currentUser: Participant;
  roomState: RoomStateSnapshot;
  remotePointers: Record<string, EphemeralPointer>;
  remoteDrafts: Record<string, BoardObject>;
  notices: ToastNotice[];
  localStream: MediaStream | null;
  localScreenStream: MediaStream | null;
  remoteStreams: Record<string, MediaStream>;
  remoteScreenStream: MediaStream | null;
  mediaError: string | null;
  onToggleMic: () => void;
  onToggleCam: () => void;
  onToggleHand: () => void;
  onStartScreenShare: () => void;
  onStopScreenShare: () => void;
  onLeave: () => void;
  onSendWs: (type: string, payload?: Record<string, unknown>) => void;
  onNotify: (msg: string, tone?: 'info' | 'warning' | 'error') => void;
}

export const ClassroomView: React.FC<ClassroomViewProps> = ({
  connected,
  selfId,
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
  onToggleMic,
  onToggleCam,
  onToggleHand,
  onStartScreenShare,
  onStopScreenShare,
  onLeave,
  onSendWs,
  onNotify,
}) => {
  const [sidebarTab, setSidebarTab] = useState<'chat' | 'participants'>('chat');
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const stageUploadRef = useRef<HTMLInputElement | null>(null);

  const role = currentUser.role;
  const permissions = roomState.permissions;

  const canMic =
    role === 'teacher'
      ? true
      : currentUser.canMic !== null
        ? currentUser.canMic
        : permissions.allowStudentMic;

  const canCam =
    role === 'teacher'
      ? true
      : currentUser.canCam !== null
        ? currentUser.canCam
        : permissions.allowStudentCam;

  const canDraw =
    role === 'teacher'
      ? true
      : currentUser.canDraw !== null
        ? currentUser.canDraw
        : permissions.allowStudentDraw;

  // Bandwidth-saving video selection: ONLY active teacher(s) + speaking/spotlighted students
  const teachers = roomState.participants.filter((p) => p.role === 'teacher');
  const activeSpeakers = roomState.participants.filter(
    (p) => p.role === 'student' && (p.speaking || p.spotlighted)
  );
  const raisedCount = roomState.participants.filter((p) => p.handRaised).length;

  const resolveStream = (p: Participant): MediaStream | null => {
    if (p.id === selfId) return localStream;
    return remoteStreams[p.id] || null;
  };

  const handleCopyInvite = () => {
    const url = `${window.location.origin}/?room=${encodeURIComponent(roomState.roomId)}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedLink(true);
    window.setTimeout(() => setCopiedLink(false), 2000);
  };

  const handleDownloadAttendancePdf = () => {
    const records: AttendanceRecord[] = (roomState.attendance || []).map((a) => ({
      id: `${roomState.roomId}__${a.studentId}`,
      roomId: roomState.roomId,
      teacherId: roomState.ownerId,
      teacherName: roomState.ownerName,
      studentId: a.studentId,
      studentName: a.studentName,
      discipline: roomState.discipline,
      disciplineKey: roomState.disciplineKey,
      lessonNumber: roomState.lessonNumber,
      scheduledAtMs: roomState.scheduledAtMs,
      totalSeconds: a.totalSeconds,
      totalMinutes: a.totalMinutes,
      present: a.present,
      seenByStudent: false,
      joinedAtMs: a.joinedAtMs,
      lastSeenAtMs: a.lastSeenAtMs,
    }));

    void downloadProtectedAttendancePdf({
      discipline: roomState.discipline,
      lessonNumber: roomState.lessonNumber,
      scheduledAtMs: roomState.scheduledAtMs,
      teacherName: roomState.ownerName,
      roomId: roomState.roomId,
      records,
    }).catch(() => {
      onNotify('Não foi possível gerar o PDF protegido agora.', 'error');
    });
  };

  return (
    <div className="h-screen bg-slate-950 text-slate-100 flex flex-col overflow-hidden">
      {/* Top Bar */}
      <header className="border-b border-slate-800 bg-slate-900/90 px-4 sm:px-6 py-3 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <span className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0">
            AulaViva
          </span>
          <span className="text-slate-600" aria-hidden="true">
            /
          </span>
          <span className="text-xs sm:text-sm font-medium text-slate-200 truncate">
            {roomState.discipline} — Aula {roomState.lessonNumber}
          </span>
        </div>

        <div className="hidden md:flex items-center gap-4 text-xs text-slate-300">
          <span className="inline-flex items-center gap-1.5 font-medium tabular-nums whitespace-nowrap shrink-0">
            <Users className="w-3.5 h-3.5 text-sky-400" />
            <span>
              {roomState.participants.length}{' '}
              {roomState.participants.length === 1 ? 'participante' : 'participantes'}
            </span>
          </span>

          <span className="text-slate-600" aria-hidden="true">
            ·
          </span>

          <span className="inline-flex items-center gap-1.5 text-slate-400 whitespace-nowrap shrink-0">
            <Wifi className="w-3.5 h-3.5 text-emerald-400" />
            <span>Professor e quem fala</span>
          </span>

          {raisedCount > 0 && (
            <>
              <span className="text-slate-600" aria-hidden="true">
                ·
              </span>
              <button
                type="button"
                onClick={() => {
                  setSidebarTab('participants');
                  setMobileSidebarOpen(true);
                }}
                className="inline-flex items-center gap-1.5 text-amber-300 hover:text-amber-200 font-medium tabular-nums whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Hand className="w-3.5 h-3.5" />
                <span>
                  {raisedCount} {raisedCount === 1 ? 'mão levantada' : 'mãos levantadas'}
                </span>
              </button>
            </>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {role === 'teacher' && (
            <button
              type="button"
              onClick={handleDownloadAttendancePdf}
              title="Baixar lista de presença em PDF protegido"
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-sky-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>PDF Presença</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleCopyInvite}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copiedLink ? (
              <Check className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            <span className="hidden sm:inline">
              {copiedLink ? 'Copiado' : 'Copiar link'}
            </span>
          </button>

          <button
            type="button"
            onClick={onLeave}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600/90 hover:bg-red-500 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Sair</span>
          </button>
        </div>
      </header>

      {/* Main Classroom Grid */}
      <div className="flex-1 min-h-0 p-3 sm:p-4 grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-4 relative">
        {/* Left Spotlight Column */}
        <div className="lg:col-span-3 xl:col-span-2 flex lg:flex-col gap-3 overflow-x-auto lg:overflow-y-auto shrink-0">
          <div className="min-w-[210px] lg:min-w-0 space-y-2">
            <div className="flex items-center justify-between px-1">
              <span className="text-[11px] font-semibold text-sky-400">
                Professor em destaque
              </span>
              {!connected && (
                <span className="text-[11px] text-amber-400">Reconectando...</span>
              )}
            </div>

            {teachers.length > 0 ? (
              <div className="space-y-2">
                {teachers.map((teacher) => (
                  <VideoTile
                    key={teacher.id}
                    participant={teacher}
                    stream={resolveStream(teacher)}
                    isSelf={teacher.id === selfId}
                    variant="spotlight"
                  />
                ))}
              </div>
            ) : (
              <div className="aspect-video rounded-xl bg-slate-900 border border-slate-800 flex flex-col items-center justify-center p-3 text-center">
                <span className="text-xs font-medium text-slate-300">
                  Aguardando professor
                </span>
                <span className="text-[11px] text-slate-500 mt-0.5">
                  Prof. {roomState.ownerName}
                </span>
              </div>
            )}
          </div>

          <div className="min-w-[210px] lg:min-w-0 space-y-2">
            <div className="flex items-center justify-between px-1">
              <span className="text-[11px] font-semibold text-slate-400">
                Quem está falando ({activeSpeakers.length})
              </span>
            </div>

            {activeSpeakers.length > 0 ? (
              <div className="space-y-2">
                {activeSpeakers.map((speaker) => (
                  <VideoTile
                    key={speaker.id}
                    participant={speaker}
                    stream={resolveStream(speaker)}
                    isSelf={speaker.id === selfId}
                    variant="speaker"
                  />
                ))}
              </div>
            ) : (
              <div className="rounded-xl bg-slate-900/60 border border-slate-800/80 p-3 text-xs text-slate-400 leading-relaxed">
                Economia de banda ativa: nenhum aluno falando no momento. Apenas o professor está sendo exibido.
              </div>
            )}

            {mediaError && (
              <div className="rounded-xl bg-amber-950/30 border border-amber-800/50 p-2.5 text-[11px] text-amber-200 leading-snug">
                {mediaError}
              </div>
            )}
          </div>
        </div>

        {/* Center Stage */}
        <div className="lg:col-span-6 xl:col-span-7 min-h-[360px] lg:min-h-0 flex flex-col">
          <StageArea
            stageMode={roomState.stageMode}
            whiteboardPages={roomState.whiteboardPages}
            currentWhiteboardPageIndex={roomState.currentWhiteboardPageIndex}
            boardObjects={roomState.boardObjects}
            presentation={roomState.presentation}
            screenSharerId={roomState.screenSharerId}
            screenSharerName={roomState.screenSharerName}
            localScreenStream={localScreenStream}
            remoteScreenStream={remoteScreenStream}
            remotePointers={remotePointers}
            remoteDrafts={remoteDrafts}
            selfId={selfId}
            selfName={currentUser.name}
            role={role}
            canDraw={canDraw}
            externalFileInputRef={stageUploadRef}
            onChangeStageMode={(mode: StageMode) =>
              onSendWs('stage:mode', { stageMode: mode })
            }
            onSelectWhiteboardPage={(index) =>
              onSendWs('whiteboard:page-select', { index })
            }
            onAddWhiteboardPage={() => onSendWs('whiteboard:page-add')}
            onAddObject={(obj: BoardObject) => onSendWs('draw:add', { object: obj })}
            onUpsertObject={(obj: BoardObject) =>
              onSendWs('draw:upsert', { object: obj })
            }
            onPreviewObject={(boardId, obj) =>
              onSendWs('draw:preview', { boardId, object: obj })
            }
            onDeleteObject={(boardId, objectId) =>
              onSendWs('draw:delete', { boardId, objectId })
            }
            onClearBoard={(boardId) => onSendWs('draw:clear', { boardId })}
            onPointerMove={(boardId, x, y, kind, active) =>
              onSendWs('pointer:move', { boardId, x, y, kind, active })
            }
            onSetPresentation={(deck: PresentationDeck) =>
              onSendWs('presentation:set', { presentation: deck })
            }
            onChangePresentationPage={(page) =>
              onSendWs('presentation:page', { page })
            }
            onStartScreenShare={onStartScreenShare}
            onStopScreenShare={onStopScreenShare}
            onNotify={onNotify}
          />
        </div>

        {/* Right Chat & Participants Sidebar */}
        <div
          className={`${
            mobileSidebarOpen
              ? 'fixed inset-0 z-40 bg-slate-950/90 p-3 flex flex-col lg:static lg:p-0 lg:bg-transparent'
              : 'hidden lg:flex lg:flex-col'
          } lg:col-span-3 xl:col-span-3 min-h-0`}
        >
          {mobileSidebarOpen && (
            <div className="flex justify-end mb-2 lg:hidden">
              <button
                type="button"
                onClick={() => setMobileSidebarOpen(false)}
                className="px-3 py-1.5 rounded-lg bg-slate-800 text-xs font-medium text-white"
              >
                Fechar painel
              </button>
            </div>
          )}
          <div className="flex-1 min-h-0">
            <SidebarPanel
              participants={roomState.participants}
              attendance={roomState.attendance || []}
              permissions={roomState.permissions}
              chat={roomState.chat}
              selfId={selfId}
              role={role}
              activeTab={sidebarTab}
              onTabChange={setSidebarTab}
              onSendChat={(text) => onSendWs('chat:send', { text })}
              onUpdatePermissions={(patch: Partial<RoomPermissions>) =>
                onSendWs('moderation:permissions', patch)
              }
              onMuteAll={() => onSendWs('moderation:mute-all')}
              onModerateParticipant={(targetId, patch) =>
                onSendWs('moderation:participant', { targetId, ...patch })
              }
              onDownloadPdf={role === 'teacher' ? handleDownloadAttendancePdf : undefined}
            />
          </div>
        </div>

        {/* Toast Notifications */}
        {notices.length > 0 && (
          <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 flex flex-col items-center gap-2 pointer-events-none">
            {notices.map((n) => (
              <div
                key={n.id}
                className={`px-4 py-2 rounded-xl text-xs font-medium border shadow-lg ${
                  n.tone === 'error'
                    ? 'bg-red-950/95 border-red-700 text-red-100'
                    : n.tone === 'warning'
                      ? 'bg-amber-950/95 border-amber-700 text-amber-100'
                      : 'bg-slate-900/95 border-slate-700 text-slate-100'
                }`}
              >
                {n.text}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Bottom Media Control Bar */}
      <footer className="border-t border-slate-800 bg-slate-900/95 px-4 py-2.5 flex items-center justify-between gap-3 shrink-0">
        <div className="hidden sm:flex items-center gap-2 text-xs text-slate-400">
          <span className="font-medium text-slate-200">{currentUser.name}</span>
          <span aria-hidden="true">·</span>
          <span>{role === 'teacher' ? 'Professor' : 'Aluno'}</span>
        </div>

        <div className="flex items-center gap-2 mx-auto sm:mx-0 flex-wrap justify-center">
          <button
            type="button"
            disabled={!canMic && !currentUser.micOn}
            onClick={onToggleMic}
            title={!canMic ? 'Microfone bloqueado pelo professor' : 'Alternar microfone'}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
              currentUser.micOn
                ? 'bg-slate-800 hover:bg-slate-700 text-white'
                : 'bg-red-600/90 hover:bg-red-500 text-white'
            }`}
          >
            {currentUser.micOn ? (
              <Mic className="w-4 h-4 text-emerald-400" />
            ) : (
              <MicOff className="w-4 h-4" />
            )}
            <span>{currentUser.micOn ? 'Microfone' : 'Mic desligado'}</span>
          </button>

          <button
            type="button"
            disabled={!canCam && !currentUser.camOn}
            onClick={onToggleCam}
            title={!canCam ? 'Câmera bloqueada pelo professor' : 'Alternar câmera'}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
              currentUser.camOn
                ? 'bg-slate-800 hover:bg-slate-700 text-white'
                : 'bg-red-600/90 hover:bg-red-500 text-white'
            }`}
          >
            {currentUser.camOn ? (
              <Video className="w-4 h-4 text-emerald-400" />
            ) : (
              <VideoOff className="w-4 h-4" />
            )}
            <span>{currentUser.camOn ? 'Câmera' : 'Câm. desligada'}</span>
          </button>

          {role === 'student' && (
            <button
              type="button"
              onClick={onToggleHand}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                currentUser.handRaised
                  ? 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                  : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
              }`}
            >
              <Hand className="w-4 h-4" />
              <span>
                {currentUser.handRaised ? 'Abaixar a mão' : 'Levantar a mão'}
              </span>
            </button>
          )}

          {role === 'teacher' && (
            <>
              <button
                type="button"
                onClick={
                  roomState.screenSharerId === selfId
                    ? onStopScreenShare
                    : onStartScreenShare
                }
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  roomState.screenSharerId === selfId
                    ? 'bg-red-600 hover:bg-red-500 text-white'
                    : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                }`}
              >
                {roomState.screenSharerId === selfId ? (
                  <MonitorOff className="w-4 h-4" />
                ) : (
                  <Monitor className="w-4 h-4 text-sky-400" />
                )}
                <span>
                  {roomState.screenSharerId === selfId
                    ? 'Parar tela'
                    : 'Compartilhar tela'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onSendWs('stage:mode', { stageMode: 'presentation' });
                  window.setTimeout(() => stageUploadRef.current?.click(), 50);
                }}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FileUp className="w-4 h-4" />
                <span>Subir PDF / Slides</span>
              </button>
            </>
          )}
        </div>

        <div className="flex lg:hidden items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setSidebarTab('chat');
              setMobileSidebarOpen(true);
            }}
            className="p-2 rounded-xl bg-slate-800 text-slate-200"
            title="Abrir chat"
          >
            <MessageSquare className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setSidebarTab('participants');
              setMobileSidebarOpen(true);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl bg-slate-800 text-xs font-mono tabular-nums text-slate-200"
            title="Abrir participantes"
          >
            <Users className="w-4 h-4" />
            <span>{roomState.participants.length}</span>
          </button>
        </div>
      </footer>
    </div>
  );
};
