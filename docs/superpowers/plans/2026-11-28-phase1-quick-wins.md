# Phase 1: Quick Wins & Bug Fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix upstream bugs `#1034` and `#752` (sender degradation guard), complete `#988` dynamic tray icons for voice state, and implement `#481` separate DM pin permission.

**Architecture:** Four independent, self-contained tasks spanning the client stats popover, WebRTC screen share sender parameters, Tauri tray icon state, and server/shared message-pin permissions. Each task ships with unit/integration tests and passes `bun run magic`, `bun run test`, and `cargo test`.

**Tech Stack:** TypeScript, React, Tailwind CSS, Bun (`bun:test`), Drizzle/SQLite, tRPC, Rust/Tauri 2.0.

## Global Constraints

- Follow `AGENTS.md`: named exports only (`const foo = ...; export { foo };` on server, inline `export const` on client/shared), kebab-case filenames, no `any`.
- Every new user-facing string or permission key goes through i18n (`bun run synci18n` in `packages/scripts`).
- Every server route change follows the Security Check Order in `AGENTS.md` and covers happy path + rejection cases in `apps/server/src/routers/__tests__/`.
- Keep `sharkord_plus` version at `0.3.23`; run `bun run magic` and `bun run test` before each commit.

## Review Focus

- Long hardware encoder names (e.g. `GPU (MediaFoundationVideoEncodeAccelerator (NVIDIA H.264 Encoder MFT))`) must truncate cleanly without overflowing `StatsPopover` or hiding the metric label.
- `degradationPreference: 'maintain-framerate'` must never crash browsers/WebViews that omit or reject the field on `RTCRtpEncodingParameters` / `setParameters`.
- Dynamic tray icon updates in Tauri must gracefully handle non-desktop (`#[cfg(not(desktop))]`) targets and invalid/missing icon state without panicking.
- `Permission.PIN_DM_MESSAGES` (or allowing DM participants / separate DM pin permission) must never allow a non-member of a DM to pin messages, and must not break non-DM `Permission.PIN_MESSAGES` checks.
- All new permission keys must exist in `en/permissions.json` and sync cleanly across all locales via `synci18n`.

---

### Task 1: Fix Transport Statistics Text Overflow (`#1034`)

**Files:**
- Modify: `apps/client/src/components/left-sidebar/stats-popover/parts.tsx:41-50`
- Modify: `apps/client/src/components/left-sidebar/stats-popover/screen-share-stats.tsx`
- Test: `apps/client/src/components/left-sidebar/__tests__/stats-popover.test.ts`

**Interfaces:**
- Modifies `StatsRow` in `apps/client/src/components/left-sidebar/stats-popover/parts.tsx` so `value` handles overflow (`min-w-0 truncate text-right`) and `label` uses `shrink-0`.

- [ ] **Step 1: Write a failing test or check layout helper**
  - Add a test in `apps/client/src/components/left-sidebar/__tests__/stats-popover.test.ts` verifying `StatsRow` renders with truncation/overflow classes (`min-w-0`, `truncate`) when given a long encoder string like `GPU (MediaFoundationVideoEncodeAccelerator (NVIDIA H.264 Encoder MFT))`.
- [ ] **Step 2: Run test to verify it fails**
  - Run: `bun test apps/client/src/components/left-sidebar/__tests__/stats-popover.test.ts`
  - Expected: FAIL because `StatsRow` currently uses `shrink-0` on `value` without `truncate`.
- [ ] **Step 3: Update `StatsRow` in `parts.tsx` (and add `title` tooltip if string)**
  - In `apps/client/src/components/left-sidebar/stats-popover/parts.tsx`, change `label` span to `shrink-0 text-muted-foreground` and `value` span to `min-w-0 truncate text-right tabular-nums` (with `title={typeof value === 'string' ? value : undefined}`).
- [ ] **Step 4: Run test and `bun run magic`**
  - Run: `bun test apps/client/src/components/left-sidebar/__tests__/stats-popover.test.ts` and `bun run magic`
  - Expected: PASS
- [ ] **Step 5: Commit**
  - `git add apps/client/src/components/left-sidebar/stats-popover/parts.tsx apps/client/src/components/left-sidebar/__tests__/stats-popover.test.ts`
  - `git commit -m "fix(client): prevent transport statistics encoder text overflow (#1034)"`

---

### Task 2: Enforce `degradationPreference: 'maintain-framerate'` on Screen Share Sender (`#752`)

**Files:**
- Modify: `apps/client/src/components/voice-provider/helpers.ts`
- Modify: `apps/client/src/components/voice-provider/index.tsx:1270-1305`
- Test: `apps/client/src/components/voice-provider/__tests__/helpers.test.ts`

**Interfaces:**
- Produces: `applyScreenShareDegradationPreference(rtpSender: RTCRtpSender | undefined): Promise<void>` in `apps/client/src/components/voice-provider/helpers.ts`.

- [ ] **Step 1: Write the failing test**
  - In `apps/client/src/components/voice-provider/__tests__/helpers.test.ts`, add tests for `applyScreenShareDegradationPreference`:
    1. Sets `params.degradationPreference = 'maintain-framerate'` and calls `setParameters(params)`.
    2. Safely catches and ignores errors if `getParameters` / `setParameters` rejects or `rtpSender` is undefined.
- [ ] **Step 2: Run test to verify it fails**
  - Run: `bun test apps/client/src/components/voice-provider/__tests__/helpers.test.ts`
  - Expected: FAIL with `applyScreenShareDegradationPreference` not defined.
- [ ] **Step 3: Implement `applyScreenShareDegradationPreference` and wire it after `localScreenShareProducer.current` is created**
  - Implement in `apps/client/src/components/voice-provider/helpers.ts` and invoke `void applyScreenShareDegradationPreference(localScreenShareProducer.current?.rtpSender)` in `apps/client/src/components/voice-provider/index.tsx`.
- [ ] **Step 4: Run tests and `bun run magic`**
  - Run: `bun test apps/client/src/components/voice-provider/__tests__/helpers.test.ts` and `bun run magic`
  - Expected: PASS
- [ ] **Step 5: Commit**
  - `git add apps/client/src/components/voice-provider/helpers.ts apps/client/src/components/voice-provider/index.tsx apps/client/src/components/voice-provider/__tests__/helpers.test.ts`
  - `git commit -m "fix(client): set maintain-framerate degradationPreference on screen share sender (#752)"`

---

### Task 3: Dynamic Tauri System Tray Icon for Voice States (`#988`)

**Files:**
- Modify: `apps/tauri/src-tauri/src/tray.rs:117-129`
- Modify: `apps/tauri/src-tauri/src/bridge.rs:140-155`
- Modify: `packages/shared/src/desktop.ts` (if voice tray state enum/method is extended)
- Modify: `apps/client/src/components/voice-provider/index.tsx` (sync muted/deafened/active state to bridge when `desktopDynamicTrayIcon` is enabled)
- Test: `apps/tauri/src-tauri/tests/bridge_test.rs`

**Interfaces:**
- Extends `tray::set_tray_voice_state(app, state)` supporting `'idle' | 'active' | 'muted' | 'deafened'` (keeping `set_tray_voice_active` compatible if called elsewhere) and updates tray icon badge/tint + tooltip.

- [ ] **Step 1: Write failing Rust test**
  - Add unit test in `apps/tauri/src-tauri/tests/bridge_test.rs` (or `tray.rs` `#[cfg(test)]`) verifying `TrayVoiceState` parsing (`idle`, `active`, `muted`, `deafened`) and tooltip mapping.
- [ ] **Step 2: Run `cargo test` to verify it fails**
  - Run: `cargo test --manifest-path apps/tauri/src-tauri/Cargo.toml`
  - Expected: FAIL with `TrayVoiceState` not found.
- [ ] **Step 3: Implement `TrayVoiceState` icon overlay/tint + `set_tray_voice_state` command and client sync**
  - Generate crisp RGBA badge variants (green dot for active voice, amber/red dot for muted, purple/red slash for deafened) on the base tray icon RGBA buffer in `tray.rs`, gate with `#[cfg(desktop)]`, expose Tauri command in `bridge.rs`, and wire from client voice state effect.
- [ ] **Step 4: Run `cargo test`, `bun run test`, and `bun run magic`**
  - Expected: All PASS.
- [ ] **Step 5: Commit**
  - `git commit -am "feat(desktop): vary tray icon and tooltip by voice mute/deafen state (#988)"`

---

### Task 4: Separate Permission for Pinning DMs (`#481`)

**Files:**
- Modify: `packages/shared/src/statics/permissions.ts`
- Modify: `apps/server/src/routers/messages/toggle-message-pin.ts`
- Modify: `apps/client/src/components/channel-view/text/message-actions.tsx:205-220`
- Modify: `apps/client/src/i18n/locales/en/permissions.json` (+ run `bun run synci18n`)
- Test: `apps/server/src/routers/__tests__/messages.test.ts`

**Interfaces:**
- Adds `Permission.PIN_DM_MESSAGES = 'PIN_DM_MESSAGES'` (or checks `channel.isDm ? Permission.PIN_DM_MESSAGES : Permission.PIN_MESSAGES`) in `packages/shared/src/statics/permissions.ts` and `toggle-message-pin.ts`.
- Note: check `apps/server/src/db/seed.ts` and `setup.test.ts` if owner role permissions are seeded or if `hasPermission` grants owner automatically.

- [ ] **Step 1: Write failing server test**
  - In `apps/server/src/routers/__tests__/messages.test.ts`, add tests for `toggleMessagePin` in a DM channel:
    1. User with `PIN_DM_MESSAGES` (not `PIN_MESSAGES`) can pin/unpin a DM message.
    2. User with only `PIN_MESSAGES` (not `PIN_DM_MESSAGES`) is rejected on a DM channel.
    3. Non-member of the DM is rejected with `NOT_FOUND`.
- [ ] **Step 2: Run server test to verify it fails**
  - Run: `bun test apps/server/src/routers/__tests__/messages.test.ts`
  - Expected: FAIL because `PIN_DM_MESSAGES` does not exist yet.
- [ ] **Step 3: Add `Permission.PIN_DM_MESSAGES`, update `toggle-message-pin.ts`, client `message-actions.tsx`, and `permissions.json` + `synci18n`**
  - In `toggle-message-pin.ts`, follow security check order: load message & channel (`NOT_FOUND`), `assertChannelAccess`, then check `Permission.PIN_DM_MESSAGES` when `channel.isDm` else `Permission.PIN_MESSAGES`.
- [ ] **Step 4: Run `bun run synci18n`, `bun run test`, and `bun run magic`**
  - Expected: All PASS.
- [ ] **Step 5: Commit**
  - `git commit -am "feat: add separate PIN_DM_MESSAGES permission for DM pinning (#481)"`
