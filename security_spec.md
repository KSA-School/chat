# Security Specification — Chat App Firestore Rules

## 1. Data Invariants
1. Every document lives under `/users/{userId}/...` and is strictly isolated to `request.auth.uid == userId` with `request.auth.token.email_verified == true`.
2. `ChatMessage` documents stay compact (`text <= 4000`, `imageName <= 200`, `replyTo.text <= 200`). Images are never stored inside `ChatMessage`.
3. Every `ChatMessage` with `hasImage == true` must be created atomically alongside `/users/{userId}/messageMedia/{messageId}` (`existsAfter`), and vice versa (`getAfter`).
4. `ChatMessage` updates may ONLY modify `['reaction', 'updatedAt']` (action-based allowlist), while `ownerId`, `createdAt`, `text`, `hasImage`, `imageName`, and `replyTo` remain strictly immutable.
5. `createdAt` and `updatedAt` must always equal `request.time`.
6. Client-side deletes on `messages` and `messageMedia` are denied.
7. All document IDs (`userId`, `messageId`, `replyTo.id`) must match `^[a-zA-Z0-9_\-]+$` and be `<= 128` chars.
8. Every `allow list` rule enforces `resource.data.ownerId == request.auth.uid` plus path ownership.

## 2. The "Dirty Dozen" Attack Payloads
1. **Unauthenticated read/write**: `auth = null` attempting `get/list/create` on `/users/u1/messages/m1`. -> Expected: `PERMISSION_DENIED`.
2. **Unverified email spoofing**: `auth = { uid: "u1", token: { email_verified: false } }` attempting `create`. -> Expected: `PERMISSION_DENIED`.
3. **Cross-user snooping**: `auth = { uid: "u2", token: { email_verified: true } }` listing `/users/u1/messages`. -> Expected: `PERMISSION_DENIED`.
4. **Owner spoofing on create**: `u1` creating `/users/u1/messages/m1` with `ownerId: "u2"`. -> Expected: `PERMISSION_DENIED`.
5. **Shadow / ghost field injection**: `u1` creating a message with extra field `isAdmin: true`. -> Expected: `PERMISSION_DENIED`.
6. **ID poisoning**: `u1` writing to `/users/u1/messages/bad$id!...` or 200-char ID. -> Expected: `PERMISSION_DENIED`.
7. **Text size exhaustion**: `u1` creating a message with `text` of length 5000 (`> 4000`). -> Expected: `PERMISSION_DENIED`.
8. **Client timestamp forgery**: `u1` creating a message with a forged `createdAt` instead of `request.time`. -> Expected: `PERMISSION_DENIED`.
9. **Disallowed reaction value poisoning**: `u1` updating `reaction` to `"💀"` or a 1000-char string. -> Expected: `PERMISSION_DENIED`.
10. **Immutable text/owner tampering on update**: `u1` updating `text` or `ownerId` during reaction update. -> Expected: `PERMISSION_DENIED`.
11. **Orphaned media creation**: `u1` creating `/users/u1/messageMedia/m99` without creating `/users/u1/messages/m99` in the same batch. -> Expected: `PERMISSION_DENIED`.
12. **Dangling image message**: `u1` creating `/users/u1/messages/m100` with `hasImage: true` without creating `/users/u1/messageMedia/m100` in the same batch. -> Expected: `PERMISSION_DENIED`.
