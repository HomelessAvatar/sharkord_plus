# Phase 3: Reconnection Re-Stream, Channel Members Pane & Edit Attachments Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement `#1037` (resume camera & screen share after transient WebSocket reconnection), `#458` (filter Members Pane to members who have access to private channels), and `#499` (keep edited messages expanded and allow removing/adding attachments when editing).

**Architecture:** Three independent tasks: (1) preserve live `MediaStream` tracks across transient disconnects in `useVoiceSessionRecovery` and re-produce them onto the new `producerTransport` after `rejoin`; (2) add a `channels.getMembers` tRPC query returning accessible `userId`s for a channel and filter `RightSidebar` when the selected channel is private; (3) extend `editMessageRoute` with optional `removeFileIds` and `files` (temp file ids) and add attachment editing UI to `MessageEditInline`.

**Tech Stack:** TypeScript, React, Mediasoup Client, tRPC, Drizzle/SQLite, Zod, Bun (`bun:test`), i18next.

## Global Constraints

- Follow `AGENTS.md`: named exports only (`const foo = ...; export { foo };` on server, inline `export const` on client/shared), kebab-case filenames, `React.memo` / `useCallback` / `useMemo`, no inline JSX arrow handlers, no `any`.
- Server routes must follow the Security Check Order in `AGENTS.md` (`protectedProcedure`, `.input(z.object(...))`, `assertChannelAccess`, permission/ownership checks, `db.transaction` sync callback, `invariant`).
- Every new server route must have tests covering happy path + rejections in `apps/server/src/routers/__tests__/`.
- All new user-facing i18n keys must be added to ALL 9 locales (`en`, `cs`, `es`, `fr`, `it`, `pt-BR`, `ru`, `tr`, `zh`) and verified with `bun run --filter '@sharkord/scripts' synci18n`.

## Review Focus

- Reconnect recovery (`#1037`) must NEVER re-publish tracks whose `readyState !== 'live'`, and explicit `leaveVoice` must still stop all local tracks and clear recovery state so camera/screen-share LEDs turn off.
- `channels.getMembers` (`#458`) must call `assertChannelAccess(ctx, input.channelId)` before returning member IDs so unauthorized callers cannot enumerate private channel or DM membership.
- `editMessageRoute` (`#499`) must validate that `removeFileIds` belong to `messageId` (never deleting files from other messages!), enforce server settings gates (`storageUploadEnabled`, `storageFileSharingInDirectMessages`, `storageMaxFilesPerMessage`) when adding new `files`, and reject edits that leave BOTH `content` empty AND zero remaining attachments.
- Removing an attachment during edit should delete the `message_files` row (and clean up orphaned file if appropriate, matching `deleteMessage` pattern) inside a synchronous `db.transaction`.

---

### Task 1: Resume Camera & Screen Share After Transient Reconnection (`#1037`)

**Files:**
- Modify: `apps/client/src/components/voice-provider/helpers.ts`
- Modify: `apps/client/src/components/voice-provider/hooks/use-voice-session-recovery.ts`
- Modify: `apps/client/src/components/voice-provider/index.tsx`
- Test: `apps/client/src/components/voice-provider/__tests__/helpers.test.ts`

**Interfaces:**
- Produces in `apps/client/src/components/voice-provider/helpers.ts`:
  - `export const hasLiveMediaTrack = (stream: MediaStream | undefined, kind?: 'audio' | 'video'): boolean`
  - `export const stopMediaStreamTracks = (stream: MediaStream | undefined): void`

- [ ] **Step 1: Write failing tests in `apps/client/src/components/voice-provider/__tests__/helpers.test.ts`**
  - Test `hasLiveMediaTrack`: returns `true` only when a matching track has `readyState === 'live'`, and `false` for `undefined`, empty tracks, or `'ended'` tracks.
- [ ] **Step 2: Run test to verify it fails**
  - Run: `$env:USERPROFILE\.bun\bin\bun.exe test apps/client/src/components/voice-provider/__tests__/helpers.test.ts`
  - Expected: FAIL (`hasLiveMediaTrack` not defined).
- [ ] **Step 3: Implement `hasLiveMediaTrack`, `suspendForReconnect` in `voice-provider/index.tsx` & `use-voice-session-recovery.ts`, and republish live `localVideoStream` / `localScreenShareStream` after `rejoin` (`init`) succeeds**
  - On transient disconnect (`wasConnected && !isConnected`), close transports/producers/consumers (`suspendForReconnect`) WITHOUT stopping live `localVideoStream` or `localScreenShareStream` tracks, and record `pendingReconnectMediaRef.current = { webcam: hasLiveMediaTrack(localVideoStream, 'video'), screenShare: hasLiveMediaTrack(localScreenShareStream, 'video') }`.
  - After `rejoin` (`init`) succeeds, if `pendingReconnectMediaRef.current.webcam` and `hasLiveMediaTrack(localVideoStream, 'video')`, re-produce video track onto `producerTransport.current` (updating `localVideoProducer.current` and server voice state `webcamEnabled: true`). Same for `screenShare` (`localScreenShareStream` video + optional audio track -> `localScreenShareProducer.current` / `localScreenShareAudioProducer.current` + `sharingScreen: true`). Clear ended tracks cleanly.
- [ ] **Step 4: Run `bun run test` and `bun run magic`**
  - Expected: All PASS.
- [ ] **Step 5: Commit**
  - `git commit -am "feat(voice): resume active camera and screen share after reconnection (#1037)"`

---

### Task 2: Members Pane — List Channel-Accessible Members (`#458`)

**Files:**
- Create: `apps/server/src/routers/channels/get-members.ts`
- Modify: `apps/server/src/routers/channels/index.ts`
- Modify: `apps/client/src/components/right-sidebar/index.tsx`
- Test: `apps/server/src/routers/__tests__/channels.test.ts`

**Interfaces:**
- Produces tRPC query `channels.getMembers` with `.input(z.object({ channelId: z.number() }))` returning `{ memberIds: number[] }`.

- [ ] **Step 1: Write failing server tests in `apps/server/src/routers/__tests__/channels.test.ts`**
  - Test `channels.getMembers`:
    1. Public channel returns all non-deleted user IDs.
    2. Private channel returns only users with `VIEW_CHANNEL` access (via role or user channel permission) + server owners/admins who bypass private channel restrictions, excluding unauthorized users.
    3. DM channel returns only the DM participants.
    4. Unauthorized user / non-member of DM is rejected (`FORBIDDEN` / `NOT_FOUND`).
- [ ] **Step 2: Run server test to verify it fails**
  - Run: `$env:USERPROFILE\.bun\bin\bun.exe test src/routers/__tests__/channels.test.ts` (from `apps/server`)
  - Expected: FAIL (`channels.getMembers` does not exist).
- [ ] **Step 3: Implement `get-members.ts`, register in `channels/index.ts`, and wire in `apps/client/src/components/right-sidebar/index.tsx`**
  - In `RightSidebar`: read `selectedChannel = useSelectedChannel()`. When `selectedChannel?.private` (or `selectedChannel?.isDm`), fetch `trpc.channels.getMembers.query({ channelId: selectedChannel.id })` and filter `users` to `memberIds` (falling back gracefully while loading).
- [ ] **Step 4: Run `bun run test` and `bun run magic`**
  - Expected: All PASS.
- [ ] **Step 5: Commit**
  - `git commit -am "feat(channels): filter members sidebar to channel-accessible users (#458)"`

---

### Task 3: Manage & Add Attachments When Editing Messages (`#499`)

**Files:**
- Modify: `apps/server/src/routers/messages/edit-message.ts`
- Modify: `apps/client/src/components/channel-view/text/message-edit-inline.tsx`
- Modify: `apps/client/src/components/channel-view/text/message.tsx` (keep expanded while `isEditing`)
- Modify: `apps/client/src/i18n/locales/{en,cs,es,fr,it,pt-BR,ru,tr,zh}/common.json`
- Test: `apps/server/src/routers/__tests__/messages.test.ts`

**Interfaces:**
- Extends `editMessageRoute` input in `apps/server/src/routers/messages/edit-message.ts`:
  - `removeFileIds: z.array(z.number()).optional()`
  - `files: z.array(z.string()).max(20).optional()` (temp file UUIDs matching `send-message.ts`)

- [ ] **Step 1: Write failing server tests in `apps/server/src/routers/__tests__/messages.test.ts`**
  - Test `messages.edit`:
    1. Removing an existing attachment via `removeFileIds` removes the `message_files` link and publishes the updated message.
    2. Attempting to pass a `fileId` in `removeFileIds` that belongs to a different message does not delete that other message's attachment.
    3. Adding new temp file(s) via `files` attaches them (respecting `storageUploadEnabled` and `storageMaxFilesPerMessage` gates).
    4. Editing to empty content when at least one attachment remains is allowed, whereas empty content with zero remaining attachments is rejected (`BAD_REQUEST`).
- [ ] **Step 2: Run server test to verify it fails**
  - Run: `$env:USERPROFILE\.bun\bin\bun.exe test src/routers/__tests__/messages.test.ts` (from `apps/server`)
  - Expected: FAIL.
- [ ] **Step 3: Implement `edit-message.ts` attachment updates, `MessageEditInline` attachment removal/upload UI + `message.tsx` keep-expanded-while-editing, and all 9 `common.json` locales**
- [ ] **Step 4: Run `bun run --filter '@sharkord/scripts' synci18n`, `bun run test`, and `bun run magic`**
  - Expected: All PASS.
- [ ] **Step 5: Commit**
  - `git commit -am "feat(messages): allow managing and adding attachments when editing (#499)"`
