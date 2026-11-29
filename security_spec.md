# Aranya Firestore Security Specification

## 1. Core Data Invariants
1. **Strict Single-Tenant Isolation**: Every document lives under `/users/{userId}` or a direct subcollection of `/users/{userId}` and includes an immutable `ownerId` strictly equal to `userId` and `request.auth.uid`.
2. **Verified Email Identity**: All reads and writes require an authenticated Firebase user with `request.auth.token.email_verified == true`.
3. **Zero Shadow Fields**: Every `create` enforces `keys().hasAll(...) && keys().hasOnly(...)` and every `update` uses action-based `affectedKeys().hasOnly(...)` combined with `isValid[Entity](incoming())`.
4. **Strict Size & Array Bounds**: Every string field enforces an explicit `.size()` ceiling matching `firebase-blueprint.json`, and every array enforces a `.size() <= MAX` bound.
5. **Temporal Integrity**: `createdAt` must equal `request.time` on creation and remain immutable on update; `updatedAt` must equal `request.time` on both creation and update.
6. **Parent Gate & Non-Blanket Queries**: Every `allow list` validates `isOwner(userId) && resource.data.ownerId == request.auth.uid` without calling `get()` inside `list`.

## 2. The Dirty Dozen Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Cross-user read**: Authenticated user `uid_b` calls `get('/users/uid_a/notes/note1')`.
2. **Identity spoofing on create**: `uid_a` creates `/users/uid_a/tasks/t1` with `{ ownerId: 'uid_b', ... }`.
3. **Shadow field injection**: `uid_a` creates a task containing extra key `isAdmin: true`.
4. **Unverified email write**: Authenticated user with `email_verified: false` writes to `/users/{uid}/tasks/t1`.
5. **Path ID poisoning**: `uid_a` creates `/users/uid_a/tasks/invalid$id!with/junk` or 200-char ID.
6. **Denial-of-wallet string overflow**: `uid_a` writes a 500KB string into `tasks.title` (limit 240).
7. **Sankalpa array overflow**: `uid_a` updates `profile.sankalpaIds` with 4 items (max 3).
8. **Immutable timestamp forgery**: `uid_a` creates a note with backdated `createdAt: Timestamp(2020-01-01)`.
9. **Immutable ownerId mutation**: `uid_a` updates an existing goal to change `ownerId` to `'uid_b'`.
10. **Terminal focus block reopening**: `uid_a` attempts to edit a `completed` FocusBlock's `durationMins` or `title` after completion (only `resetBreakCompleted` may be acknowledged).
11. **Invalid enum value poisoning**: `uid_a` writes `pillar: 'FakePillar'` on a Goal or LifeLesson.
12. **Blanket cross-user list query**: `uid_b` lists `/users/uid_a/lifeLessons`.
