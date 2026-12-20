import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { OperationType, db, handleFirestoreError } from '../firebase';
import type { AttendanceRecord, ClassroomRoom, RoomStatus } from '../shared/types';
import { normalizeDisciplineKey } from '../utils/timeUtils';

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

export async function syncUserProfile(user: User): Promise<void> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const existing = await getDoc(ref);
    const displayName = (user.displayName || user.email?.split('@')[0] || 'Participante').slice(0, 80);
    const email = (user.email || '').slice(0, 160);
    const photoURL = (user.photoURL || '').slice(0, 512);

    if (!existing.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        displayName,
        email,
        ...(photoURL ? { photoURL } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName,
        email,
        ...(photoURL ? { photoURL } : {}),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function listTeacherRooms(ownerId: string): Promise<ClassroomRoom[]> {
  const path = 'rooms';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', ownerId),
      limit(100)
    );
    const snap = await getDocs(q);
    const items: ClassroomRoom[] = [];
    snap.forEach((d) => {
      items.push(d.data() as ClassroomRoom);
    });
    return items.sort((a, b) => b.scheduledAtMs - a.scheduledAtMs);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function getRoomById(roomId: string): Promise<ClassroomRoom | null> {
  const clean = roomId.trim().toUpperCase();
  if (!clean) return null;
  const path = `rooms/${clean}`;
  try {
    const snap = await getDoc(doc(db, 'rooms', clean));
    if (!snap.exists()) return null;
    return snap.data() as ClassroomRoom;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function createRoomInDb(
  user: User,
  disciplineInput: string,
  scheduledAtMs: number
): Promise<ClassroomRoom> {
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

  const room: ClassroomRoom = {
    roomId,
    ownerId: user.uid,
    ownerName,
    discipline,
    disciplineKey,
    lessonNumber,
    scheduledAtMs: safeScheduledAtMs,
    scheduledAtIso,
    status: 'scheduled',
  };

  const path = `rooms/${roomId}`;
  try {
    await setDoc(doc(db, 'rooms', roomId), {
      ...room,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return room;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateRoomStatus(roomId: string, status: RoomStatus): Promise<void> {
  const path = `rooms/${roomId}`;
  try {
    await updateDoc(doc(db, 'rooms', roomId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteRoomById(roomId: string): Promise<void> {
  const path = `rooms/${roomId}`;
  try {
    await deleteDoc(doc(db, 'rooms', roomId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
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

  const docId = `${room.roomId}__${studentId}`;
  const path = `attendance/${docId}`;
  const ref = doc(db, 'attendance', docId);

  const safeSeconds = Math.max(0, Math.min(86400, Math.floor(totalSeconds)));
  const totalMinutes = Math.floor(safeSeconds / 60);
  const present = totalMinutes >= 10;
  const cleanName = studentName.trim().slice(0, 80) || 'Aluno';

  try {
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      const safeJoined = Math.floor(joinedAtMs);
      const safeLast = Math.max(safeJoined, Math.floor(lastSeenAtMs));
      await setDoc(ref, {
        roomId: room.roomId,
        teacherId: room.ownerId,
        teacherName: room.ownerName.slice(0, 80),
        studentId,
        studentName: cleanName,
        discipline: room.discipline.slice(0, 120),
        disciplineKey: room.disciplineKey.slice(0, 120),
        lessonNumber: room.lessonNumber,
        scheduledAtMs: Math.floor(room.scheduledAtMs),
        totalSeconds: safeSeconds,
        totalMinutes,
        present,
        seenByStudent: false,
        joinedAtMs: safeJoined,
        lastSeenAtMs: safeLast,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const prev = existing.data() as AttendanceRecord;
      const mergedSeconds = Math.max(prev.totalSeconds || 0, safeSeconds);
      const mergedMinutes = Math.floor(mergedSeconds / 60);
      const mergedPresent = mergedMinutes >= 10;
      const mergedLast = Math.max(prev.lastSeenAtMs || prev.joinedAtMs, Math.floor(lastSeenAtMs));

      if (mergedSeconds > prev.totalSeconds || cleanName !== prev.studentName) {
        await updateDoc(ref, {
          studentName: cleanName,
          totalSeconds: mergedSeconds,
          totalMinutes: mergedMinutes,
          present: mergedPresent,
          lastSeenAtMs: mergedLast,
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function listTeacherAttendance(teacherId: string): Promise<AttendanceRecord[]> {
  const path = 'attendance';
  try {
    const q = query(
      collection(db, path),
      where('teacherId', '==', teacherId),
      limit(300)
    );
    const snap = await getDocs(q);
    const items: AttendanceRecord[] = [];
    snap.forEach((d) => {
      items.push({ id: d.id, ...(d.data() as Omit<AttendanceRecord, 'id'>) });
    });
    return items.sort((a, b) => b.scheduledAtMs - a.scheduledAtMs);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function listStudentAttendance(studentId: string): Promise<AttendanceRecord[]> {
  const path = 'attendance';
  try {
    const q = query(
      collection(db, path),
      where('studentId', '==', studentId),
      limit(200)
    );
    const snap = await getDocs(q);
    const items: AttendanceRecord[] = [];
    snap.forEach((d) => {
      items.push({ id: d.id, ...(d.data() as Omit<AttendanceRecord, 'id'>) });
    });
    return items.sort((a, b) => b.scheduledAtMs - a.scheduledAtMs);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function markAttendanceSeenByStudent(attendanceId: string): Promise<void> {
  const path = `attendance/${attendanceId}`;
  try {
    await updateDoc(doc(db, 'attendance', attendanceId), {
      seenByStudent: true,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}
