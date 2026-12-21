import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { AppUser } from '../supabase';
import {
  Bell,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  LogOut,
  Mic,
  MicOff,
  Plus,
  Trash2,
  Video,
  VideoOff,
  XCircle,
} from 'lucide-react';
import {
  createRoomInDb,
  deleteRoomById,
  getRoomById,
  listStudentAttendance,
  listTeacherAttendance,
  listTeacherRooms,
  markAttendanceSeenByStudent,
  updateRoomStatus,
} from '../services/classroomDb';
import type { AttendanceRecord, ClassroomRoom } from '../shared/types';
import { downloadProtectedAttendancePdf } from '../utils/attendancePdf';
import {
  formatCountdown,
  formatDateOnly,
  formatScheduledDate,
  formatTimeOnly,
} from '../utils/timeUtils';

type DashboardTab = 'rooms' | 'create' | 'attendance';

interface DashboardProps {
  user: AppUser;
  invitedRoomId: string | null;
  onClearInvite: () => void;
  onEnterRoom: (room: ClassroomRoom, micOn: boolean, camOn: boolean) => Promise<void>;
  onSignOut: () => Promise<void>;
}

function defaultScheduleInput(): string {
  const d = new Date(Date.now() + 60 * 60 * 1000);
  d.setMinutes(Math.ceil(d.getMinutes() / 5) * 5, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

export const Dashboard: React.FC<DashboardProps> = ({
  user,
  invitedRoomId,
  onClearInvite,
  onEnterRoom,
  onSignOut,
}) => {
  const [activeTab, setActiveTab] = useState<DashboardTab>('rooms');
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [teacherRooms, setTeacherRooms] = useState<ClassroomRoom[]>([]);
  const [teacherAttendance, setTeacherAttendance] = useState<AttendanceRecord[]>([]);
  const [studentAttendance, setStudentAttendance] = useState<AttendanceRecord[]>([]);
  const [loadingData, setLoadingData] = useState(true);

  const [invitedRoom, setInvitedRoom] = useState<ClassroomRoom | null>(null);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [inviteLoading, setInviteLoading] = useState(false);

  // Create room form
  const [discipline, setDiscipline] = useState('');
  const [scheduleInput, setScheduleInput] = useState(defaultScheduleInput);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createdNotice, setCreatedNotice] = useState<ClassroomRoom | null>(null);

  // Pre-join device controls
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [enteringRoomId, setEnteringRoomId] = useState<string | null>(null);
  const [previewStream, setPreviewStream] = useState<MediaStream | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);

  // Attendance filter
  const [attendanceSubView, setAttendanceSubView] = useState<'teacher' | 'student'>('teacher');
  const [disciplineFilter, setDisciplineFilter] = useState<string>('all');
  const [copiedRoomId, setCopiedRoomId] = useState<string | null>(null);

  // Keep countdown clock ticking cleanly every 30s
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(id);
  }, []);

  // Load owner's private rooms & attendance records
  const refreshAll = async () => {
    setLoadingData(true);
    try {
      const [rooms, tAtt, sAtt] = await Promise.all([
        listTeacherRooms(user.uid),
        listTeacherAttendance(user.uid),
        listStudentAttendance(user.uid),
      ]);
      setTeacherRooms(rooms);
      setTeacherAttendance(tAtt);
      setStudentAttendance(sAtt);
      if (rooms.length === 0 && sAtt.length > 0) {
        setAttendanceSubView('student');
      }
    } catch {
      // handled in classroomDb
    } finally {
      setLoadingData(false);
    }
  };

  useEffect(() => {
    refreshAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user.uid]);

  // Resolve invited room strictly by exact shared link ID
  useEffect(() => {
    if (!invitedRoomId) {
      setInvitedRoom(null);
      setInviteError(null);
      return;
    }
    let active = true;
    setInviteLoading(true);
    setInviteError(null);
    getRoomById(invitedRoomId)
      .then((found) => {
        if (!active) return;
        if (!found) {
          setInvitedRoom(null);
          setInviteError('Sala não encontrada ou o link foi removido pelo professor.');
        } else {
          setInvitedRoom(found);
        }
      })
      .catch(() => {
        if (active) {
          setInviteError('Não foi possível acessar esta sala com o link informado.');
        }
      })
      .finally(() => {
        if (active) setInviteLoading(false);
      });
    return () => {
      active = false;
    };
  }, [invitedRoomId]);

  // Camera preview when an invited room card is active
  useEffect(() => {
    if (!invitedRoom || !camOn || !navigator.mediaDevices?.getUserMedia) {
      setPreviewStream(null);
      return;
    }
    let active = true;
    let streamRef: MediaStream | null = null;
    navigator.mediaDevices
      .getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 360 } }, audio: false })
      .then((s) => {
        if (!active) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef = s;
        setPreviewStream(s);
      })
      .catch(() => {
        if (active) setPreviewStream(null);
      });
    return () => {
      active = false;
      streamRef?.getTracks().forEach((t) => t.stop());
    };
  }, [invitedRoom, camOn]);

  useEffect(() => {
    if (previewVideoRef.current) {
      previewVideoRef.current.srcObject = previewStream;
    }
  }, [previewStream]);

  const unreadStudentCount = useMemo(
    () => studentAttendance.filter((r) => !r.seenByStudent).length,
    [studentAttendance]
  );

  // Next upcoming class across teacher's private rooms
  const nextClass = useMemo(() => {
    const upcoming = teacherRooms
      .filter((r) => r.scheduledAtMs >= nowMs - 3 * 60 * 60 * 1000)
      .sort((a, b) => a.scheduledAtMs - b.scheduledAtMs);
    return upcoming[0] || null;
  }, [teacherRooms, nowMs]);

  const handleCopyLink = (roomId: string) => {
    const url = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(roomId)}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedRoomId(roomId);
    window.setTimeout(() => setCopiedRoomId(null), 2000);
  };

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    setCreatedNotice(null);

    const trimmed = discipline.trim();
    if (trimmed.length < 2) {
      setCreateError('Informe o nome da disciplina.');
      return;
    }
    const scheduledMs = new Date(scheduleInput).getTime();
    if (!Number.isFinite(scheduledMs) || scheduledMs <= 0) {
      setCreateError('Selecione uma data e horário válidos para a aula.');
      return;
    }

    setCreating(true);
    try {
      const room = await createRoomInDb(user, trimmed, scheduledMs);
      setTeacherRooms((prev) => [room, ...prev].sort((a, b) => b.scheduledAtMs - a.scheduledAtMs));
      setCreatedNotice(room);
      setDiscipline('');
      setScheduleInput(defaultScheduleInput());
      setActiveTab('rooms');
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Erro ao criar a sala.');
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteRoom = async (roomId: string) => {
    try {
      await deleteRoomById(roomId);
      setTeacherRooms((prev) => prev.filter((r) => r.roomId !== roomId));
    } catch {
      // handled in classroomDb
    }
  };

  const handleLaunchRoom = async (room: ClassroomRoom) => {
    setEnteringRoomId(room.roomId);
    previewStream?.getTracks().forEach((t) => t.stop());
    setPreviewStream(null);
    if (room.ownerId === user.uid && room.status === 'scheduled') {
      updateRoomStatus(room.roomId, 'live').catch(() => {});
    }
    await onEnterRoom(room, micOn, camOn);
    setEnteringRoomId(null);
  };

  // Group teacher attendance by room (ordered MOST RECENT -> OLDEST)
  const teacherSessions = useMemo(() => {
    const byRoom = new Map<string, { room: ClassroomRoom; records: AttendanceRecord[] }>();
    for (const r of teacherRooms) {
      byRoom.set(r.roomId, { room: r, records: [] });
    }
    for (const rec of teacherAttendance) {
      const existing = byRoom.get(rec.roomId);
      if (existing) {
        existing.records.push(rec);
      } else {
        byRoom.set(rec.roomId, {
          room: {
            roomId: rec.roomId,
            ownerId: rec.teacherId,
            ownerName: rec.teacherName,
            discipline: rec.discipline,
            disciplineKey: rec.disciplineKey,
            lessonNumber: rec.lessonNumber,
            scheduledAtMs: rec.scheduledAtMs,
            scheduledAtIso: new Date(rec.scheduledAtMs).toISOString(),
            status: 'ended',
          },
          records: [rec],
        });
      }
    }
    let list = Array.from(byRoom.values());
    if (disciplineFilter !== 'all') {
      list = list.filter((s) => s.room.disciplineKey === disciplineFilter);
    }
    return list.sort((a, b) => b.room.scheduledAtMs - a.room.scheduledAtMs);
  }, [teacherRooms, teacherAttendance, disciplineFilter]);

  const teacherDisciplines = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of teacherRooms) map.set(r.disciplineKey, r.discipline);
    for (const a of teacherAttendance) map.set(a.disciplineKey, a.discipline);
    return Array.from(map.entries()).map(([key, name]) => ({ key, name }));
  }, [teacherRooms, teacherAttendance]);

  // Group student's OWN attendance by discipline (ordered MOST RECENT -> OLDEST)
  const studentByDiscipline = useMemo(() => {
    const map = new Map<string, { discipline: string; records: AttendanceRecord[] }>();
    for (const rec of studentAttendance) {
      if (!map.has(rec.disciplineKey)) {
        map.set(rec.disciplineKey, { discipline: rec.discipline, records: [] });
      }
      map.get(rec.disciplineKey)!.records.push(rec);
    }
    const groups = Array.from(map.values());
    groups.forEach((g) => g.records.sort((a, b) => b.scheduledAtMs - a.scheduledAtMs));
    return groups.sort(
      (a, b) => (b.records[0]?.scheduledAtMs || 0) - (a.records[0]?.scheduledAtMs || 0)
    );
  }, [studentAttendance]);

  const handleMarkSeen = async (record: AttendanceRecord) => {
    if (record.seenByStudent) return;
    setStudentAttendance((prev) =>
      prev.map((r) => (r.id === record.id ? { ...r, seenByStudent: true } : r))
    );
    await markAttendanceSeenByStudent(record.id).catch(() => {});
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* 3-Zone Top Navigation Bar */}
      <header className="border-b border-slate-800 bg-slate-900/90 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3.5 flex items-center justify-between gap-6">
          <span className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0">
            AulaViva
          </span>

          <nav className="flex items-center gap-1 sm:gap-2 overflow-x-auto">
            <button
              type="button"
              onClick={() => {
                setActiveTab('rooms');
                if (invitedRoomId) onClearInvite();
              }}
              className={`px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'rooms' && !invitedRoomId
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Minhas Salas
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('create');
                if (invitedRoomId) onClearInvite();
              }}
              className={`px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'create' && !invitedRoomId
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Criar Sala
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('attendance');
                if (invitedRoomId) onClearInvite();
                if (teacherRooms.length === 0 && studentAttendance.length > 0) {
                  setAttendanceSubView('student');
                }
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'attendance' && !invitedRoomId
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <span>Lista de Presença</span>
              {unreadStudentCount > 0 && (
                <span className="inline-flex items-center gap-1 text-amber-400 font-mono text-xs tabular-nums">
                  <Bell className="w-3.5 h-3.5" />
                  {unreadStudentCount}
                </span>
              )}
            </button>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <div className="hidden sm:flex items-center gap-2 text-xs text-slate-300">
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={user.displayName || 'Usuário'}
                  referrerPolicy="no-referrer"
                  className="w-7 h-7 rounded-full object-cover border border-slate-700"
                />
              ) : (
                <div className="w-7 h-7 rounded-full bg-sky-600 flex items-center justify-center text-xs font-semibold text-white">
                  {(user.displayName || user.email || 'U')[0].toUpperCase()}
                </div>
              )}
              <span className="max-w-[140px] truncate">{user.displayName || user.email}</span>
            </div>
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sair</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-8 space-y-8">
        {/* Shared-Link Entry Card (ONLY way to enter another teacher's private room) */}
        {invitedRoomId && (
          <section className="bg-slate-900 border border-slate-800 rounded-2xl p-6 sm:p-8">
            {inviteLoading ? (
              <p className="text-sm text-slate-400">Verificando link da sala...</p>
            ) : inviteError ? (
              <div className="space-y-4">
                <h1 className="font-display text-xl font-semibold text-white">
                  Link de sala indisponível
                </h1>
                <p className="text-sm text-red-400">{inviteError}</p>
                <button
                  type="button"
                  onClick={onClearInvite}
                  className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white cursor-pointer"
                >
                  Voltar ao início
                </button>
              </div>
            ) : invitedRoom ? (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
                <div className="lg:col-span-6 space-y-4">
                  <div className="flex items-center gap-2 text-xs text-sky-400 font-medium">
                    <span>
                      {invitedRoom.ownerId === user.uid
                        ? 'Você é o professor desta sala'
                        : 'Acesso como aluno via link compartilhado'}
                    </span>
                  </div>
                  <h1 className="font-display text-2xl sm:text-3xl font-semibold text-white">
                    {invitedRoom.discipline} — Aula {invitedRoom.lessonNumber}
                  </h1>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
                    <span>Professor(a): {invitedRoom.ownerName}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatScheduledDate(invitedRoom.scheduledAtMs)}</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-sky-300 font-medium">
                      {formatCountdown(invitedRoom.scheduledAtMs, nowMs).label}
                    </span>
                  </div>

                  {invitedRoom.ownerId !== user.uid && (
                    <p className="text-xs text-slate-400 leading-relaxed">
                      Sua presença será registrada automaticamente após <strong className="text-slate-200">10 minutos</strong> de permanência. Caso desconecte e volte, seu tempo continua de onde parou sem duplicar seu nome.
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-3 pt-2">
                    <button
                      type="button"
                      disabled={enteringRoomId === invitedRoom.roomId}
                      onClick={() => handleLaunchRoom(invitedRoom)}
                      className="px-6 py-3 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-sm font-semibold text-white transition-colors cursor-pointer"
                    >
                      {enteringRoomId === invitedRoom.roomId
                        ? 'Entrando...'
                        : 'Entrar na Sala'}
                    </button>
                    <button
                      type="button"
                      onClick={onClearInvite}
                      className="px-4 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 transition-colors cursor-pointer"
                    >
                      Voltar
                    </button>
                  </div>
                </div>

                <div className="lg:col-span-6 space-y-3">
                  <div className="relative aspect-video rounded-xl overflow-hidden bg-slate-950 border border-slate-800 flex items-center justify-center">
                    {previewStream && camOn ? (
                      <video
                        ref={previewVideoRef}
                        autoPlay
                        playsInline
                        muted
                        className="w-full h-full object-cover scale-x-[-1]"
                      />
                    ) : (
                      <div className="text-center px-4">
                        <div className="w-14 h-14 mx-auto rounded-full bg-slate-800 flex items-center justify-center text-lg font-semibold text-white mb-2">
                          {(user.displayName || 'U')[0].toUpperCase()}
                        </div>
                        <p className="text-xs text-slate-400">
                          {camOn ? 'Pré-visualização de câmera' : 'Câmera desligada'}
                        </p>
                      </div>
                    )}
                    <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-2 bg-slate-950/90 border border-slate-700/80 px-2.5 py-1.5 rounded-xl">
                      <button
                        type="button"
                        onClick={() => setMicOn((v) => !v)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                          micOn ? 'bg-slate-800 text-white' : 'bg-red-600 text-white'
                        }`}
                      >
                        {micOn ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
                        <span>{micOn ? 'Mic ativo' : 'Mic mudo'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setCamOn((v) => !v)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                          camOn ? 'bg-slate-800 text-white' : 'bg-red-600 text-white'
                        }`}
                      >
                        {camOn ? <Video className="w-3.5 h-3.5" /> : <VideoOff className="w-3.5 h-3.5" />}
                        <span>{camOn ? 'Câm. ativa' : 'Câm. off'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ) : null}
          </section>
        )}

        {/* TAB 1: Minhas Salas (Private to Teacher) */}
        {!invitedRoomId && activeTab === 'rooms' && (
          <div className="space-y-8">
            {/* Student Notification Callout if unread attendance records exist */}
            {unreadStudentCount > 0 && (
              <div className="bg-amber-950/25 border border-amber-800/60 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3 text-sm text-amber-100">
                  <Bell className="w-5 h-5 text-amber-400 shrink-0" />
                  <span>
                    Você tem <strong className="tabular-nums">{unreadStudentCount}</strong>{' '}
                    {unreadStudentCount === 1
                      ? 'nova lista de presença disponível'
                      : 'novas listas de presença disponíveis'}{' '}
                    em suas disciplinas.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setAttendanceSubView('student');
                    setActiveTab('attendance');
                  }}
                  className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-xs font-semibold text-slate-950 transition-colors cursor-pointer"
                >
                  Ver minha presença
                </button>
              </div>
            )}

            {/* Recently Created Confirmation */}
            {createdNotice && (
              <div className="bg-emerald-950/25 border border-emerald-800/60 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-0.5">
                  <p className="text-sm font-semibold text-emerald-200">
                    Sala criada: {createdNotice.discipline} — Aula {createdNotice.lessonNumber}
                  </p>
                  <p className="text-xs text-emerald-300/80">
                    Compartilhe o link com os alunos para permitir a entrada na aula.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopyLink(createdNotice.roomId)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white cursor-pointer"
                  >
                    {copiedRoomId === createdNotice.roomId ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {copiedRoomId === createdNotice.roomId ? 'Link copiado' : 'Copiar link'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleLaunchRoom(createdNotice)}
                    className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white cursor-pointer"
                  >
                    Abrir sala
                  </button>
                </div>
              </div>
            )}

            {/* Next Upcoming Class Countdown */}
            <section className="bg-slate-900 border border-slate-800 rounded-2xl p-6 sm:p-8 flex flex-col md:flex-row md:items-center md:justify-between gap-6">
              <div className="space-y-2">
                <span className="text-xs font-medium text-sky-400">Próxima aula</span>
                {nextClass ? (
                  <>
                    <h1 className="font-display text-2xl sm:text-3xl font-semibold text-white">
                      {nextClass.discipline} — Aula {nextClass.lessonNumber}
                    </h1>
                    <div className="flex flex-wrap items-center gap-3 text-xs sm:text-sm text-slate-400">
                      <span className="inline-flex items-center gap-1.5">
                        <Calendar className="w-4 h-4 text-slate-500" />
                        <span>{formatScheduledDate(nextClass.scheduledAtMs)}</span>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1.5 text-sky-300 font-semibold tabular-nums">
                        <Clock className="w-4 h-4" />
                        <span>{formatCountdown(nextClass.scheduledAtMs, nowMs).label}</span>
                      </span>
                    </div>
                  </>
                ) : (
                  <>
                    <h1 className="font-display text-2xl font-semibold text-white">
                      Nenhuma aula agendada
                    </h1>
                    <p className="text-sm text-slate-400">
                      Crie uma sala informando a disciplina e o horário para começar a lecionar.
                    </p>
                  </>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3 shrink-0">
                {nextClass && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleCopyLink(nextClass.roomId)}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 transition-colors cursor-pointer"
                    >
                      {copiedRoomId === nextClass.roomId ? (
                        <Check className="w-4 h-4 text-emerald-400" />
                      ) : (
                        <Copy className="w-4 h-4" />
                      )}
                      <span>
                        {copiedRoomId === nextClass.roomId ? 'Link copiado' : 'Copiar link'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleLaunchRoom(nextClass)}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white transition-colors cursor-pointer"
                    >
                      <ExternalLink className="w-4 h-4" />
                      <span>Iniciar / Entrar</span>
                    </button>
                  </>
                )}
                {!nextClass && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('create')}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white transition-colors cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Criar primeira sala</span>
                  </button>
                )}
              </div>
            </section>

            {/* Teacher's Private Rooms List */}
            <section className="space-y-4">
              <div className="flex items-center justify-between gap-4">
                <h2 className="font-display text-lg font-semibold text-white">
                  Minhas Salas ({teacherRooms.length})
                </h2>
                <button
                  type="button"
                  onClick={() => setActiveTab('create')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Nova Sala</span>
                </button>
              </div>

              {loadingData ? (
                <div className="py-12 text-center text-sm text-slate-400">
                  Carregando suas salas...
                </div>
              ) : teacherRooms.length === 0 ? (
                <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-10 text-center space-y-2">
                  <p className="text-sm font-medium text-slate-200">
                    Você ainda não criou nenhuma sala.
                  </p>
                  <p className="text-xs text-slate-400 max-w-md mx-auto">
                    Suas salas são privadas e não aparecem para outros usuários. Apenas quem receber o link poderá entrar como aluno.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {teacherRooms.map((room) => {
                    const countdown = formatCountdown(room.scheduledAtMs, nowMs);
                    return (
                      <div
                        key={room.roomId}
                        className="bg-slate-900 border border-slate-800 rounded-2xl p-5 flex flex-col justify-between gap-4"
                      >
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                            <span className="font-mono text-slate-300">
                              Aula {room.lessonNumber}
                            </span>
                            <span
                              className={`font-medium tabular-nums ${
                                countdown.state === 'live'
                                  ? 'text-emerald-400'
                                  : countdown.state === 'soon'
                                    ? 'text-amber-400'
                                    : countdown.state === 'upcoming'
                                      ? 'text-sky-400'
                                      : 'text-slate-500'
                              }`}
                            >
                              {countdown.label}
                            </span>
                          </div>
                          <h3 className="font-display text-base font-semibold text-white truncate">
                            {room.discipline}
                          </h3>
                          <p className="text-xs text-slate-400 tabular-nums">
                            {formatDateOnly(room.scheduledAtMs)} · {formatTimeOnly(room.scheduledAtMs)}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 pt-3 border-t border-slate-800">
                          <button
                            type="button"
                            onClick={() => handleLaunchRoom(room)}
                            className="flex-1 py-2 px-3 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white transition-colors cursor-pointer"
                          >
                            Entrar
                          </button>
                          <button
                            type="button"
                            title="Copiar link privado da sala"
                            onClick={() => handleCopyLink(room.roomId)}
                            className="inline-flex items-center gap-1 py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 transition-colors cursor-pointer"
                          >
                            {copiedRoomId === room.roomId ? (
                              <Check className="w-3.5 h-3.5 text-emerald-400" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            <span>{copiedRoomId === room.roomId ? 'Copiado' : 'Link'}</span>
                          </button>
                          <button
                            type="button"
                            title="Remover sala"
                            onClick={() => handleDeleteRoom(room.roomId)}
                            className="p-2 rounded-lg bg-slate-800 hover:bg-red-950/70 text-slate-400 hover:text-red-300 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {/* TAB 2: Criar Sala */}
        {!invitedRoomId && activeTab === 'create' && (
          <section className="max-w-xl mx-auto bg-slate-900 border border-slate-800 rounded-2xl p-6 sm:p-8 space-y-6">
            <div>
              <h1 className="font-display text-2xl font-semibold text-white">
                Criar nova sala de aula
              </h1>
              <p className="mt-1.5 text-sm text-slate-400 leading-relaxed">
                Ao criar a sala você será automaticamente o professor. A numeração das aulas (Aula 1, Aula 2...) é organizada automaticamente por disciplina.
              </p>
            </div>

            <form onSubmit={handleCreateRoom} className="space-y-5">
              <div>
                <label
                  htmlFor="discipline-name"
                  className="block text-xs font-medium text-slate-300 mb-1.5"
                >
                  Nome da disciplina *
                </label>
                <input
                  id="discipline-name"
                  type="text"
                  required
                  minLength={2}
                  maxLength={120}
                  value={discipline}
                  onChange={(e) => setDiscipline(e.target.value)}
                  placeholder="Ex.: Matemática Aplicada"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
                />
              </div>

              <div>
                <label
                  htmlFor="class-schedule"
                  className="block text-xs font-medium text-slate-300 mb-1.5"
                >
                  Data e horário da aula *
                </label>
                <input
                  id="class-schedule"
                  type="datetime-local"
                  required
                  value={scheduleInput}
                  onChange={(e) => setScheduleInput(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white focus:outline-none focus:border-sky-500 [color-scheme:dark]"
                />
              </div>

              {createError && <p className="text-xs text-red-400">{createError}</p>}

              <div className="flex items-center gap-3 pt-2">
                <button
                  type="submit"
                  disabled={creating}
                  className="flex-1 py-3 px-4 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-sm font-semibold text-white transition-colors cursor-pointer"
                >
                  {creating ? 'Criando sala...' : 'Criar Sala Privada'}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('rooms')}
                  className="py-3 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
              </div>
            </form>
          </section>
        )}

        {/* TAB 3: Lista de Presença (Teacher Protected PDF + Student Private Notifications) */}
        {!invitedRoomId && activeTab === 'attendance' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h1 className="font-display text-2xl font-semibold text-white">
                  Lista de Presença
                </h1>
                <p className="mt-1 text-sm text-slate-400">
                  Presença confirmada automaticamente após 10 minutos de permanência na aula, da mais recente para a mais antiga.
                </p>
              </div>

              <div className="flex items-center gap-1 p-1 bg-slate-900 border border-slate-800 rounded-xl">
                <button
                  type="button"
                  onClick={() => setAttendanceSubView('teacher')}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    attendanceSubView === 'teacher'
                      ? 'bg-sky-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Minhas Aulas (Professor)
                </button>
                <button
                  type="button"
                  onClick={() => setAttendanceSubView('student')}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    attendanceSubView === 'student'
                      ? 'bg-sky-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <span>Minhas Participações (Aluno)</span>
                  {unreadStudentCount > 0 && (
                    <span className="font-mono text-amber-300 tabular-nums">
                      ({unreadStudentCount})
                    </span>
                  )}
                </button>
              </div>
            </div>

            {attendanceSubView === 'teacher' ? (
              <div className="space-y-5">
                {teacherDisciplines.length > 0 && (
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setDisciplineFilter('all')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                        disciplineFilter === 'all'
                          ? 'bg-slate-800 text-white'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      Todas as disciplinas
                    </button>
                    {teacherDisciplines.map((d) => (
                      <button
                        key={d.key}
                        type="button"
                        onClick={() => setDisciplineFilter(d.key)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                          disciplineFilter === d.key
                            ? 'bg-slate-800 text-white'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {d.name}
                      </button>
                    ))}
                  </div>
                )}

                {teacherSessions.length === 0 ? (
                  <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-10 text-center text-sm text-slate-400">
                    Nenhuma aula registrada ainda. Crie uma sala e compartilhe o link para gerar listas de presença automaticamente.
                  </div>
                ) : (
                  <div className="space-y-4">
                    {teacherSessions.map(({ room, records }) => {
                      const presentCount = records.filter((r) => r.present).length;
                      const absentCount = records.length - presentCount;
                      const sorted = [...records].sort((a, b) => {
                        if (a.present !== b.present) return a.present ? -1 : 1;
                        return a.studentName.localeCompare(b.studentName, 'pt-BR');
                      });

                      return (
                        <div
                          key={room.roomId}
                          className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden"
                        >
                          <div className="px-5 py-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-4">
                            <div className="space-y-1">
                              <h2 className="font-display text-base font-semibold text-white">
                                {room.discipline} — Aula {room.lessonNumber}
                              </h2>
                              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400 tabular-nums">
                                <span>{formatScheduledDate(room.scheduledAtMs)}</span>
                                <span aria-hidden="true">·</span>
                                <span className="text-emerald-400 font-medium">
                                  {presentCount} {presentCount === 1 ? 'presente' : 'presentes'}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="text-red-400 font-medium">
                                  {absentCount} {absentCount === 1 ? 'ausente (<10 min)' : 'ausentes (<10 min)'}
                                </span>
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => {
                                void downloadProtectedAttendancePdf({
                                  discipline: room.discipline,
                                  lessonNumber: room.lessonNumber,
                                  scheduledAtMs: room.scheduledAtMs,
                                  teacherName: room.ownerName,
                                  roomId: room.roomId,
                                  records: sorted,
                                }).catch((err) => {
                                  console.error('PDF export error:', err);
                                });
                              }}
                              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white transition-colors cursor-pointer"
                            >
                              <Download className="w-4 h-4" />
                              <span>Baixar PDF Protegido</span>
                            </button>
                          </div>

                          {sorted.length === 0 ? (
                            <div className="px-5 py-4 text-xs text-slate-500">
                              Nenhum aluno entrou nesta aula ainda.
                            </div>
                          ) : (
                            <div className="divide-y divide-slate-800/70">
                              {sorted.map((rec) => (
                                <div
                                  key={rec.id}
                                  className="px-5 py-3 flex items-center justify-between gap-4 text-sm"
                                >
                                  <span
                                    className={`font-medium truncate ${
                                      rec.present ? 'text-slate-100' : 'text-red-400'
                                    }`}
                                  >
                                    {rec.studentName}
                                  </span>

                                  <div className="flex items-center gap-4 shrink-0 text-xs tabular-nums">
                                    {rec.present ? (
                                      <span className="inline-flex items-center gap-1.5 text-emerald-400 font-semibold">
                                        <CheckCircle2 className="w-4 h-4" />
                                        <span>Presente</span>
                                      </span>
                                    ) : (
                                      <span className="inline-flex items-center gap-1.5 text-red-400 font-semibold">
                                        <XCircle className="w-4 h-4" />
                                        <span>Ausente (&lt;10 min)</span>
                                      </span>
                                    )}
                                    <span
                                      className={`font-mono w-16 text-right ${
                                        rec.present ? 'text-emerald-300' : 'text-red-300'
                                      }`}
                                    >
                                      {rec.totalMinutes} min
                                    </span>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              /* Student Private Attendance List — Shows ONLY their own name, organized by discipline */
              <div className="space-y-5">
                {studentByDiscipline.length === 0 ? (
                  <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-10 text-center text-sm text-slate-400">
                    Você ainda não participou de nenhuma aula compartilhada. Quando participar, sua presença aparecerá aqui organizada por disciplina.
                  </div>
                ) : (
                  studentByDiscipline.map((group) => (
                    <section
                      key={group.discipline}
                      className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden"
                    >
                      <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-4">
                        <h2 className="font-display text-base font-semibold text-white">
                          {group.discipline}
                        </h2>
                        <span className="text-xs text-slate-400 tabular-nums">
                          {group.records.length}{' '}
                          {group.records.length === 1 ? 'aula registrada' : 'aulas registradas'}
                        </span>
                      </div>

                      <div className="divide-y divide-slate-800/70">
                        {group.records.map((rec) => (
                          <div
                            key={rec.id}
                            className={`px-5 py-3.5 flex flex-wrap items-center justify-between gap-4 ${
                              !rec.seenByStudent ? 'bg-amber-950/15' : ''
                            }`}
                          >
                            <div className="space-y-0.5 min-w-0">
                              <div className="flex items-center gap-2 text-sm">
                                <span
                                  className={`font-semibold ${
                                    rec.present ? 'text-white' : 'text-red-400'
                                  }`}
                                >
                                  {rec.studentName}
                                </span>
                                <span className="text-slate-500">·</span>
                                <span className="text-slate-300 text-xs font-medium">
                                  Aula {rec.lessonNumber}
                                </span>
                                {!rec.seenByStudent && (
                                  <span className="text-xs text-amber-400 font-medium">
                                    · Nova
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-slate-400 tabular-nums">
                                {formatScheduledDate(rec.scheduledAtMs)} · Prof. {rec.teacherName}
                              </p>
                            </div>

                            <div className="flex items-center gap-4 shrink-0">
                              {rec.present ? (
                                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400 tabular-nums">
                                  <CheckCircle2 className="w-4 h-4" />
                                  <span>Presente ({rec.totalMinutes} min)</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-400 tabular-nums">
                                  <XCircle className="w-4 h-4" />
                                  <span>Ausente — {rec.totalMinutes} min (&lt;10 min)</span>
                                </span>
                              )}

                              {!rec.seenByStudent && (
                                <button
                                  type="button"
                                  onClick={() => handleMarkSeen(rec)}
                                  className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-medium text-slate-200 cursor-pointer"
                                >
                                  Marcar vista
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </section>
                  ))
                )}
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
};
