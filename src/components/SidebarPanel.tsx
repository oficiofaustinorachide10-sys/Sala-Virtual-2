import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Hand,
  MessageSquare,
  Mic,
  MicOff,
  PenTool,
  Pin,
  Send,
  Shield,
  Users,
  Video,
  VideoOff,
  VolumeX,
  XCircle,
} from 'lucide-react';
import type {
  ChatMessage,
  LiveAttendanceEntry,
  Participant,
  RoomPermissions,
  UserRole,
} from '../shared/types';

interface SidebarPanelProps {
  participants: Participant[];
  attendance: LiveAttendanceEntry[];
  permissions: RoomPermissions;
  chat: ChatMessage[];
  selfId: string;
  role: UserRole;
  activeTab: 'chat' | 'participants';
  onTabChange: (tab: 'chat' | 'participants') => void;
  onSendChat: (text: string) => void;
  onUpdatePermissions: (patch: Partial<RoomPermissions>) => void;
  onMuteAll: () => void;
  onModerateParticipant: (targetId: string, patch: Record<string, unknown>) => void;
  onDownloadPdf?: () => void;
}

function formatTime(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

export const SidebarPanel: React.FC<SidebarPanelProps> = ({
  participants,
  attendance,
  permissions,
  chat,
  selfId,
  role,
  activeTab,
  onTabChange,
  onSendChat,
  onUpdatePermissions,
  onMuteAll,
  onModerateParticipant,
  onDownloadPdf,
}) => {
  const [draft, setDraft] = useState('');
  const [showPermPanel, setShowPermPanel] = useState(true);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (activeTab === 'chat') {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [chat.length, activeTab]);

  const raisedHands = participants
    .filter((p) => p.handRaised)
    .sort((a, b) => (a.handRaisedAt || 0) - (b.handRaisedAt || 0));

  const sortedParticipants = [...participants].sort((a, b) => {
    if (a.role !== b.role) return a.role === 'teacher' ? -1 : 1;
    if (a.handRaised !== b.handRaised) return a.handRaised ? -1 : 1;
    if (a.speaking !== b.speaking) return a.speaking ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  const canChat = role === 'teacher' || permissions.allowStudentChat;

  const handleSubmitChat = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || !canChat) return;
    onSendChat(trimmed);
    setDraft('');
  };

  return (
    <aside className="flex flex-col h-full bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
      {/* Tab Switcher */}
      <div className="p-2 border-b border-slate-800 grid grid-cols-2 gap-1 bg-slate-900">
        <button
          type="button"
          onClick={() => onTabChange('chat')}
          className={`inline-flex items-center justify-center gap-2 py-2 px-3 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
            activeTab === 'chat'
              ? 'bg-slate-800 text-white'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <MessageSquare className="w-4 h-4" />
          <span>Chat</span>
        </button>

        <button
          type="button"
          onClick={() => onTabChange('participants')}
          className={`inline-flex items-center justify-center gap-2 py-2 px-3 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
            activeTab === 'participants'
              ? 'bg-slate-800 text-white'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Users className="w-4 h-4" />
          <span className="tabular-nums">Participantes ({participants.length})</span>
          {raisedHands.length > 0 && (
            <span className="inline-flex items-center gap-0.5 text-amber-400 font-mono tabular-nums">
              <Hand className="w-3.5 h-3.5" />
              {raisedHands.length}
            </span>
          )}
        </button>
      </div>

      {/* Chat View */}
      {activeTab === 'chat' && (
        <div className="flex-1 min-h-0 flex flex-col">
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {chat.map((msg) => {
              if (msg.kind === 'system') {
                return (
                  <div
                    key={msg.id}
                    className="text-xs text-slate-400 text-center py-2 border-y border-slate-800/70"
                  >
                    {msg.text}
                  </div>
                );
              }
              const isMine = msg.senderId === selfId;
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                >
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-400 mb-1">
                    <span className="font-semibold text-slate-200">{msg.senderName}</span>
                    {msg.senderRole === 'teacher' && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-sky-400 font-medium">Professor</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{formatTime(msg.timestamp)}</span>
                  </div>
                  <div
                    className={`max-w-[88%] px-3.5 py-2 rounded-xl text-sm leading-relaxed break-words ${
                      isMine
                        ? 'bg-sky-600 text-white'
                        : 'bg-slate-800 text-slate-100 border border-slate-700/60'
                    }`}
                  >
                    {msg.text}
                  </div>
                </div>
              );
            })}
            <div ref={chatEndRef} />
          </div>

          <form
            onSubmit={handleSubmitChat}
            className="p-3 border-t border-slate-800 bg-slate-900/95"
          >
            <div className="flex items-center gap-2">
              <input
                type="text"
                disabled={!canChat}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={
                  canChat
                    ? 'Enviar mensagem para a sala...'
                    : 'Chat desativado pelo professor'
                }
                className="flex-1 px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-500 disabled:opacity-50"
              />
              <button
                type="submit"
                disabled={!canChat || !draft.trim()}
                title="Enviar mensagem"
                className="p-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white transition-colors cursor-pointer disabled:cursor-default"
              >
                <Send className="w-4 h-4" />
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Participants & Moderation View */}
      {activeTab === 'participants' && (
        <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-800">
          {/* Raised Hands Queue */}
          {raisedHands.length > 0 && (
            <div className="p-4 space-y-3 bg-amber-950/20">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-amber-300 flex items-center gap-1.5">
                  <Hand className="w-4 h-4" />
                  <span>Mãos levantadas ({raisedHands.length})</span>
                </h3>
              </div>
              <div className="space-y-2">
                {raisedHands.map((student, idx) => (
                  <div
                    key={student.id}
                    className="flex items-center justify-between gap-2 bg-slate-950/80 border border-slate-800 rounded-xl px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-white truncate">
                        {idx + 1}. {student.name}
                      </p>
                      <p className="text-[11px] text-slate-400">Aguardando palavra</p>
                    </div>
                    {role === 'teacher' && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            onModerateParticipant(student.id, {
                              canMic: true,
                              spotlighted: true,
                              handRaised: false,
                            })
                          }
                          className="px-2.5 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 text-[11px] font-semibold text-white transition-colors cursor-pointer"
                        >
                          Dar palavra
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onModerateParticipant(student.id, { handRaised: false })
                          }
                          className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-medium text-slate-300 transition-colors cursor-pointer"
                        >
                          Abaixar
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Teacher Room Permissions Control Panel */}
          {role === 'teacher' && (
            <div className="p-4 space-y-3">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setShowPermPanel((s) => !s)}
                  className="flex items-center gap-2 text-xs font-semibold text-slate-200 hover:text-white cursor-pointer"
                >
                  <Shield className="w-4 h-4 text-sky-400" />
                  <span>Permissões da turma</span>
                </button>
                <button
                  type="button"
                  onClick={onMuteAll}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-600/20 hover:bg-red-600/35 border border-red-500/40 text-[11px] font-semibold text-red-200 transition-colors cursor-pointer"
                >
                  <VolumeX className="w-3.5 h-3.5" />
                  <span>Silenciar todos</span>
                </button>
              </div>

              {showPermPanel && (
                <div className="grid grid-cols-1 gap-2 pt-1">
                  {[
                    {
                      key: 'allowStudentMic' as const,
                      label: 'Microfone dos alunos',
                      val: permissions.allowStudentMic,
                    },
                    {
                      key: 'allowStudentCam' as const,
                      label: 'Câmera dos alunos',
                      val: permissions.allowStudentCam,
                    },
                    {
                      key: 'allowStudentDraw' as const,
                      label: 'Desenho na lousa',
                      val: permissions.allowStudentDraw,
                    },
                    {
                      key: 'allowStudentChat' as const,
                      label: 'Mensagens no chat',
                      val: permissions.allowStudentChat,
                    },
                  ].map((item) => (
                    <div
                      key={item.key}
                      className="flex items-center justify-between bg-slate-950/70 border border-slate-800/80 rounded-xl px-3 py-2"
                    >
                      <span className="text-xs text-slate-300">{item.label}</span>
                      <button
                        type="button"
                        onClick={() => onUpdatePermissions({ [item.key]: !item.val })}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                          item.val
                            ? 'bg-emerald-600/20 text-emerald-300 border border-emerald-500/40'
                            : 'bg-slate-800 text-slate-400 border border-slate-700'
                        }`}
                      >
                        {item.val ? 'Permitido' : 'Bloqueado'}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Live Attendance Section (Teacher sees full deduplicated list; Student sees ONLY self) */}
          {role === 'teacher' ? (
            <div className="p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-slate-300 tabular-nums">
                  Presença ao vivo ({attendance.filter((a) => a.present).length}/{attendance.length})
                </h3>
                {onDownloadPdf && (
                  <button
                    type="button"
                    onClick={onDownloadPdf}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-600/20 hover:bg-sky-600/35 border border-sky-500/40 text-[11px] font-semibold text-sky-200 transition-colors cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    <span>PDF</span>
                  </button>
                )}
              </div>
              {attendance.length === 0 ? (
                <p className="text-[11px] text-slate-500">
                  Aguardando alunos entrarem pelo link.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {attendance.map((entry) => (
                    <div
                      key={entry.studentId}
                      className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-slate-950/60 border border-slate-800/70 text-xs"
                    >
                      <span
                        className={`truncate font-medium ${
                          entry.present ? 'text-slate-100' : 'text-red-400'
                        }`}
                      >
                        {entry.studentName}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 font-mono text-[11px] tabular-nums shrink-0 ${
                          entry.present ? 'text-emerald-400' : 'text-red-400'
                        }`}
                      >
                        {entry.present ? (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        ) : (
                          <XCircle className="w-3.5 h-3.5" />
                        )}
                        <span>{entry.totalMinutes} min</span>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            (() => {
              const own = attendance.find((a) => a.studentId === selfId);
              if (!own) return null;
              return (
                <div className="p-4 space-y-2">
                  <h3 className="text-xs font-semibold text-slate-300">Sua presença nesta aula</h3>
                  <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className={own.present ? 'text-emerald-400 font-semibold' : 'text-amber-300 font-semibold'}>
                        {own.present ? 'Presença confirmada' : 'Em andamento'}
                      </span>
                      <span className="font-mono tabular-nums text-slate-200">
                        {own.totalMinutes} / 10 min
                      </span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full transition-all duration-300 ${
                          own.present ? 'bg-emerald-500' : 'bg-sky-500'
                        }`}
                        style={{ width: `${Math.min(100, Math.round((own.totalSeconds / 600) * 100))}%` }}
                      />
                    </div>
                  </div>
                </div>
              );
            })()
          )}

          {/* Participant List */}
          <div className="p-4 space-y-2.5">
            <h3 className="text-xs font-semibold text-slate-400">
              Na sala agora ({participants.length})
            </h3>
            <div className="space-y-2">
              {sortedParticipants.map((p) => {
                const effMic =
                  p.role === 'teacher'
                    ? true
                    : p.canMic !== null
                      ? p.canMic
                      : permissions.allowStudentMic;
                const effCam =
                  p.role === 'teacher'
                    ? true
                    : p.canCam !== null
                      ? p.canCam
                      : permissions.allowStudentCam;
                const effDraw =
                  p.role === 'teacher'
                    ? true
                    : p.canDraw !== null
                      ? p.canDraw
                      : permissions.allowStudentDraw;

                return (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-2 py-2 px-3 rounded-xl bg-slate-950/60 border border-slate-800/80"
                  >
                    <div className="min-w-0 flex items-center gap-2.5">
                      <div
                        className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold text-white shrink-0"
                        style={{ backgroundColor: p.color }}
                      >
                        {p.name.slice(0, 1).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-xs font-medium text-white">
                          <span className="truncate">
                            {p.name}
                            {p.id === selfId ? ' (Você)' : ''}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                          <span className={p.role === 'teacher' ? 'text-sky-400 font-medium' : ''}>
                            {p.role === 'teacher' ? 'Professor' : 'Aluno'}
                          </span>
                          {p.speaking && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-sky-300">Falando</span>
                            </>
                          )}
                          {p.handRaised && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-amber-300">Mão levantada</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Status & Teacher Moderation Buttons */}
                    {role === 'teacher' && p.role === 'student' ? (
                      <div className="flex items-center gap-1 shrink-0">
                        {/* Force mute / allow mic */}
                        <button
                          type="button"
                          title={
                            p.micOn
                              ? 'Desligar microfone deste aluno'
                              : effMic
                                ? 'Bloquear microfone deste aluno'
                                : 'Permitir microfone deste aluno'
                          }
                          onClick={() => {
                            if (p.micOn) {
                              onModerateParticipant(p.id, { micOn: false, canMic: false });
                            } else {
                              onModerateParticipant(p.id, { canMic: !effMic });
                            }
                          }}
                          className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                            p.micOn
                              ? 'bg-emerald-600/20 text-emerald-300 hover:bg-red-600/30 hover:text-red-200'
                              : !effMic
                                ? 'bg-red-950/60 text-red-400 hover:bg-slate-800'
                                : 'bg-slate-800 text-slate-400 hover:text-white'
                          }`}
                        >
                          {p.micOn ? (
                            <Mic className="w-3.5 h-3.5" />
                          ) : (
                            <MicOff className="w-3.5 h-3.5" />
                          )}
                        </button>

                        {/* Force cam off / allow cam */}
                        <button
                          type="button"
                          title={
                            p.camOn
                              ? 'Desligar câmera deste aluno'
                              : effCam
                                ? 'Bloquear câmera deste aluno'
                                : 'Permitir câmera deste aluno'
                          }
                          onClick={() => {
                            if (p.camOn) {
                              onModerateParticipant(p.id, { camOn: false, canCam: false });
                            } else {
                              onModerateParticipant(p.id, { canCam: !effCam });
                            }
                          }}
                          className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                            p.camOn
                              ? 'bg-emerald-600/20 text-emerald-300 hover:bg-red-600/30 hover:text-red-200'
                              : !effCam
                                ? 'bg-red-950/60 text-red-400 hover:bg-slate-800'
                                : 'bg-slate-800 text-slate-400 hover:text-white'
                          }`}
                        >
                          {p.camOn ? (
                            <Video className="w-3.5 h-3.5" />
                          ) : (
                            <VideoOff className="w-3.5 h-3.5" />
                          )}
                        </button>

                        {/* Whiteboard draw permission */}
                        <button
                          type="button"
                          title={
                            effDraw
                              ? 'Bloquear desenho na lousa para este aluno'
                              : 'Permitir desenho na lousa para este aluno'
                          }
                          onClick={() =>
                            onModerateParticipant(p.id, { canDraw: !effDraw })
                          }
                          className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                            effDraw
                              ? 'bg-slate-800 text-sky-300 hover:text-white'
                              : 'bg-red-950/60 text-red-400 hover:bg-slate-800'
                          }`}
                        >
                          <PenTool className="w-3.5 h-3.5" />
                        </button>

                        {/* Spotlight toggle */}
                        <button
                          type="button"
                          title={
                            p.spotlighted
                              ? 'Remover destaque de vídeo'
                              : 'Destacar vídeo deste aluno'
                          }
                          onClick={() =>
                            onModerateParticipant(p.id, {
                              spotlighted: !p.spotlighted,
                            })
                          }
                          className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                            p.spotlighted
                              ? 'bg-sky-600 text-white'
                              : 'bg-slate-800 text-slate-400 hover:text-white'
                          }`}
                        >
                          <Pin className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5 shrink-0">
                        {p.micOn ? (
                          <Mic className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <MicOff className="w-3.5 h-3.5 text-slate-500" />
                        )}
                        {p.camOn ? (
                          <Video className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <VideoOff className="w-3.5 h-3.5 text-slate-500" />
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </aside>
  );
};
