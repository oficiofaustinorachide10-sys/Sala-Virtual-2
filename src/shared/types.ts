export type UserRole = 'teacher' | 'student';

export type StageMode = 'whiteboard' | 'presentation' | 'screenshare';

export type DrawTool =
  | 'pen'
  | 'highlighter'
  | 'eraser'
  | 'line'
  | 'rect'
  | 'circle'
  | 'arrow'
  | 'text'
  | 'laser';

export interface StrokePoint {
  x: number;
  y: number;
}

export interface BoardObject {
  id: string;
  boardId: string;
  authorId: string;
  authorName: string;
  tool: Exclude<DrawTool, 'laser' | 'eraser'>;
  color: string;
  width: number;
  points: StrokePoint[];
  text?: string;
  createdAt: number;
}

export interface Participant {
  id: string;
  name: string;
  role: UserRole;
  color: string;
  micOn: boolean;
  camOn: boolean;
  speaking: boolean;
  handRaised: boolean;
  handRaisedAt: number | null;
  spotlighted: boolean;
  canMic: boolean | null;
  canCam: boolean | null;
  canDraw: boolean | null;
  connected: boolean;
  attendanceSeconds: number;
}

export interface RoomPermissions {
  allowStudentMic: boolean;
  allowStudentCam: boolean;
  allowStudentDraw: boolean;
  allowStudentChat: boolean;
}

export interface PresentationDeck {
  id: string;
  title: string;
  fileType: string;
  uploadedBy: string;
  totalPages: number;
  pageUrls: string[];
  currentPage: number;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderRole: UserRole;
  text: string;
  timestamp: number;
  kind: 'message' | 'system';
}

export interface LiveAttendanceEntry {
  studentId: string;
  studentName: string;
  totalSeconds: number;
  totalMinutes: number;
  present: boolean;
  connected: boolean;
  joinedAtMs: number;
  lastSeenAtMs: number;
}

export interface RoomStateSnapshot {
  roomId: string;
  roomTitle: string;
  ownerId: string;
  ownerName: string;
  discipline: string;
  disciplineKey: string;
  lessonNumber: number;
  scheduledAtMs: number;
  participants: Participant[];
  attendance: LiveAttendanceEntry[];
  permissions: RoomPermissions;
  stageMode: StageMode;
  whiteboardPages: string[];
  currentWhiteboardPageIndex: number;
  boardObjects: Record<string, BoardObject[]>;
  presentation: PresentationDeck | null;
  screenSharerId: string | null;
  screenSharerName: string | null;
  chat: ChatMessage[];
}

export interface EphemeralPointer {
  participantId: string;
  name: string;
  color: string;
  boardId: string;
  x: number;
  y: number;
  kind: 'cursor' | 'laser';
  active: boolean;
}

export interface EphemeralDraftStroke {
  participantId: string;
  boardId: string;
  object: BoardObject | null;
}

export type RoomStatus = 'scheduled' | 'live' | 'ended';

export interface ClassroomRoom {
  roomId: string;
  ownerId: string;
  ownerName: string;
  discipline: string;
  disciplineKey: string;
  lessonNumber: number;
  scheduledAtMs: number;
  scheduledAtIso: string;
  status: RoomStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AttendanceRecord {
  id: string;
  roomId: string;
  teacherId: string;
  teacherName: string;
  studentId: string;
  studentName: string;
  discipline: string;
  disciplineKey: string;
  lessonNumber: number;
  scheduledAtMs: number;
  totalSeconds: number;
  totalMinutes: number;
  present: boolean;
  seenByStudent: boolean;
  joinedAtMs: number;
  lastSeenAtMs: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}
