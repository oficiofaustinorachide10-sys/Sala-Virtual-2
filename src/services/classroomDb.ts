import { requireSupabase, type AppUser } from '../supabase';
import type { AttendanceRecord, ClassroomRoom, RoomStatus } from '../shared/types';
import { normalizeDisciplineKey } from '../utils/timeUtils';

interface RoomRow {
  room_id: string;
  owner_id: string;
  owner_name: string;
  discipline: string;
  discipline_key: string;
  lesson_number: number;
  scheduled_at_ms: number | string;
  scheduled_at_iso: string;
  status: RoomStatus;
  created_at?: string;
  updated_at?: string;
}

interface AttendanceRow {
  id: string;
  room_id: string;
  teacher_id: string;
  teacher_name: string;
  student_id: string;
  student_name: string;
  discipline: string;
  discipline_key: string;
  lesson_number: number;
  scheduled_at_ms: number | string;
  total_seconds: number;
  total_minutes: number;
  present: boolean;
  seen_by_student: boolean;
  joined_at_ms: number | string;
  last_seen_at_ms: number | string;
  created_at?: string;
  updated_at?: string;
}

function mapRoomRow(row: RoomRow): ClassroomRoom {
  return {
    roomId: row.room_id,
    ownerId: row.owner_id,
    ownerName: row.owner_name,
    discipline: row.discipline,
    disciplineKey: row.discipline_key,
    lessonNumber: Number(row.lesson_number),
    scheduledAtMs: Number(row.scheduled_at_ms),
    scheduledAtIso: row.scheduled_at_iso,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapAttendanceRow(row: AttendanceRow): AttendanceRecord {
  return {
    id: row.id,
    roomId: row.room_id,
    teacherId: row.teacher_id,
    teacherName: row.teacher_name,
    studentId: row.student_id,
    studentName: row.student_name,
    discipline: row.discipline,
    disciplineKey: row.discipline_key,
    lessonNumber: Number(row.lesson_number),
    scheduledAtMs: Number(row.scheduled_at_ms),
    totalSeconds: Number(row.total_seconds),
    totalMinutes: Number(row.total_minutes),
    present: Boolean(row.present),
    seenByStudent: Boolean(row.seen_by_student),
    joinedAtMs: Number(row.joined_at_ms),
    lastSeenAtMs: Number(row.last_seen_at_ms),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function throwDbError(context: string, error: unknown): never {
  const message =
    error && typeof error === 'object' && 'message' in error
      ? String((error as { message: unknown }).message)
      : String(error);
  console.error(`Supabase DB error (${context}):`, message);
  throw new Error(message || 'Erro ao comunicar com o Supabase.');
}

export function generateRoomCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let code = '';
  for (let i = 0; i < bytes.length; i++) {
    code += alphabet[bytes[i] % alphabet.length];
  }
  return `AULA-${code}`;
}

export async function syncUserProfile(user: AppUser): Promise<void> {
  const sb = requireSupabase();
  const displayName = (user.displayName || user.email?.split('@')[0] || 'Participante').slice(0, 80);
  const email = (user.email || '').slice(0, 160);
  const photoUrl = (user.photoURL || '').slice(0, 512) || null;

  const { error } = await sb.from('profiles').upsert(
    {
      id: user.uid,
      display_name: displayName,
      email,
      photo_url: photoUrl,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'id' }
  );
  if (error) {
    throwDbError('syncUserProfile', error);
  }
}

export async function listTeacherRooms(ownerId: string): Promise<ClassroomRoom[]> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('rooms')
    .select('*')
    .eq('owner_id', ownerId)
    .order('scheduled_at_ms', { ascending: false })
    .limit(100);

  if (error) {
    throwDbError('listTeacherRooms', error);
  }
  return ((data || []) as RoomRow[]).map(mapRoomRow);
}

export async function getRoomById(roomId: string): Promise<ClassroomRoom | null> {
  const clean = roomId.trim().toUpperCase();
  if (!clean) return null;
  const sb = requireSupabase();

  const { data, error } = await sb.rpc('get_room_by_code', { p_room_id: clean });
  if (error) {
    throwDbError('getRoomById', error);
  }

  const rows = (Array.isArray(data) ? data : data ? [data] : []) as RoomRow[];
  if (rows.length === 0) return null;
  return mapRoomRow(rows[0]);
}

export async function createRoomInDb(
  user: AppUser,
  disciplineInput: string,
  scheduledAtMs: number
): Promise<ClassroomRoom> {
  const sb = requireSupabase();
  const discipline = disciplineInput.trim().slice(0, 120);
  if (discipline.length < 2) {
    throw new Error('Informe o nome da disciplina (mínimo 2 caracteres).');
  }
  const disciplineKey = normalizeDisciplineKey(discipline);
  const existingRooms = await listTeacherRooms(user.uid);
  const sameDisciplineRooms = existingRooms.filter((r) => r.disciplineKey === disciplineKey);
  const maxLesson = sameDisciplineRooms.reduce((acc, r) => Math.max(acc, r.lessonNumber), 0);
  const lessonNumber = maxLesson + 1;

  const roomId = generateRoomCode();
  const ownerName = (user.displayName || user.email?.split('@')[0] || 'Professor').slice(0, 80);
  const safeScheduledAtMs = Math.floor(scheduledAtMs);
  const scheduledAtIso = new Date(safeScheduledAtMs).toISOString();

  const { data, error } = await sb
    .from('rooms')
    .insert({
      room_id: roomId,
      owner_id: user.uid,
      owner_name: ownerName,
      discipline,
      discipline_key: disciplineKey,
      lesson_number: lessonNumber,
      scheduled_at_ms: safeScheduledAtMs,
      scheduled_at_iso: scheduledAtIso,
      status: 'scheduled',
    })
    .select('*')
    .single();

  if (error) {
    throwDbError('createRoomInDb', error);
  }
  return mapRoomRow(data as RoomRow);
}

export async function updateRoomStatus(roomId: string, status: RoomStatus): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb
    .from('rooms')
    .update({ status, updated_at: new Date().toISOString() })
    .eq('room_id', roomId);

  if (error) {
    throwDbError('updateRoomStatus', error);
  }
}

export async function deleteRoomById(roomId: string): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb.from('rooms').delete().eq('room_id', roomId);
  if (error) {
    throwDbError('deleteRoomById', error);
  }
}

export async function getStudentAttendanceForRoom(
  roomId: string,
  studentId: string
): Promise<AttendanceRecord | null> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('attendance')
    .select('*')
    .eq('room_id', roomId)
    .eq('student_id', studentId)
    .maybeSingle();

  if (error) {
    throwDbError('getStudentAttendanceForRoom', error);
  }
  return data ? mapAttendanceRow(data as AttendanceRow) : null;
}

export async function upsertStudentAttendance(params: {
  room: ClassroomRoom;
  studentId: string;
  studentName: string;
  totalSeconds: number;
  joinedAtMs: number;
  lastSeenAtMs: number;
}): Promise<void> {
  const { room, studentId, studentName, totalSeconds, joinedAtMs, lastSeenAtMs } = params;
  if (room.ownerId === studentId) return; // Teacher is never listed as a student

  const sb = requireSupabase();
  const safeSeconds = Math.max(0, Math.min(86400, Math.floor(totalSeconds)));
  const cleanName = studentName.trim().slice(0, 80) || 'Aluno';
  const safeJoined = Math.floor(joinedAtMs);
  const safeLast = Math.max(safeJoined, Math.floor(lastSeenAtMs));

  const { error } = await sb.rpc('upsert_student_attendance', {
    p_room_id: room.roomId,
    p_student_name: cleanName,
    p_total_seconds: safeSeconds,
    p_joined_at_ms: safeJoined,
    p_last_seen_at_ms: safeLast,
  });

  if (error) {
    throwDbError('upsertStudentAttendance', error);
  }
}

export async function listTeacherAttendance(teacherId: string): Promise<AttendanceRecord[]> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('attendance')
    .select('*')
    .eq('teacher_id', teacherId)
    .order('scheduled_at_ms', { ascending: false })
    .limit(300);

  if (error) {
    throwDbError('listTeacherAttendance', error);
  }
  return ((data || []) as AttendanceRow[]).map(mapAttendanceRow);
}

export async function listStudentAttendance(studentId: string): Promise<AttendanceRecord[]> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('attendance')
    .select('*')
    .eq('student_id', studentId)
    .order('scheduled_at_ms', { ascending: false })
    .limit(200);

  if (error) {
    throwDbError('listStudentAttendance', error);
  }
  return ((data || []) as AttendanceRow[]).map(mapAttendanceRow);
}

export async function markAttendanceSeenByStudent(attendanceId: string): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb.rpc('mark_attendance_seen', {
    p_attendance_id: attendanceId,
  });
  if (error) {
    throwDbError('markAttendanceSeenByStudent', error);
  }
}
