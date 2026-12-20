# Security Specification — AulaViva

## 1. Data Invariants
1. Every `/users/{userId}` document stores Google PII (`email`) strictly scoped to `request.auth.uid == userId`. No listing is allowed.
2. Every `/rooms/{roomId}` document is private: only its creator (`ownerId == request.auth.uid`) may `list`, `update`, or `delete` it. Other signed-in users may only `get` a room if they already hold its exact unguessable `roomId` from the teacher's shared link.
3. No room or attendance document stores user emails or PII beyond display names.
4. Every `/attendance/{attendanceId}` document uses the deterministic key `<roomId>__<studentUid>` to prevent duplicate names on disconnect/reconnect.
5. An attendance record's `present` flag strictly equals `totalMinutes >= 10`, where `totalMinutes == int(totalSeconds / 60)`.
6. Students may only `get`/`list` their own attendance records (`studentId == request.auth.uid`). Teachers may only `get`/`list` records belonging to rooms they own (`teacherId == request.auth.uid`).

## 2. Red Team Audit ("Dirty Dozen" Scenarios Blocked)
1. **Unauthenticated read/write** → Blocked by global default-deny + `isSignedIn()`/`isVerified()`.
2. **Email spoofing / unverified account write** → Blocked by `request.auth.token.email_verified == true`.
3. **Cross-user room discovery (`list /rooms`)** → Blocked by `resource.data.ownerId == request.auth.uid`.
4. **Cross-student attendance leak (`list /attendance` without `studentId == uid`)** → Blocked by `resource.data.studentId == request.auth.uid || resource.data.teacherId == request.auth.uid`.
5. **Duplicate student attendance row via fake doc ID** → Blocked by `attendanceId == (incoming().roomId + '__' + request.auth.uid)`.
6. **Fake room attendance creation** → Blocked by `exists(/rooms/$(roomId))` and matching `ownerId`, `discipline`, `disciplineKey`, `lessonNumber`, `scheduledAtMs`.
7. **Spoofing `present: true` with 2 minutes** → Blocked by `data.present == (data.totalMinutes >= 10)` and `data.totalMinutes == int(data.totalSeconds / 60)`.
8. **Shadow/ghost field injection (e.g., `isAdmin: true`)** → Blocked by `keys().hasOnly(...)` on create and `affectedKeys().hasOnly(...)` on update.
9. **ID poisoning (1KB+ junk doc ID)** → Blocked by `isValidId()` / `isValidRoomId()` regex & length checks.
10. **Immutable field tampering (`ownerId`, `roomId`, `studentId`, `createdAt`, `scheduledAtMs`)** → Blocked by equality checks against `existing()`.
11. **Backdating/forward-dating timestamps** → Blocked by `createdAt == request.time` and `updatedAt == request.time`.
12. **Teacher spoofing self as student in own room** → Blocked by `incoming().teacherId != request.auth.uid`.
