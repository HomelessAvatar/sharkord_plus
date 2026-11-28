# Phase 4: User Statuses, Channel Deep Links & Username Moderation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement `#912` (User Statuses: Online, Idle, Do Not Disturb, Invisible with DND notification suppression), `#1020` (Channel Deep Links via `?channelId=`), and `#828` (Username validation against control/invisible Unicode chars and reserved system names).

**Architecture:** Three independent tasks: (1) extend `UserStatus` in `packages/shared`, add `users.setStatus` route + `wss.ts` preferred-status tracking (masking `INVISIBLE` as `OFFLINE` to other users), and add status picker + DND notification suppression on client; (2) add pure URL channel-ID parsing/sync helpers and a `useChannelDeepLink` hook in `apps/client/src/components/routing/`; (3) add shared `validateUsername` helper and enforce it on server registration and profile username updates.

**Tech Stack:** TypeScript, React, tRPC, Zod, Bun (`bun:test`), i18next.

## Global Constraints

- Follow `AGENTS.md`: named exports only (`const foo = ...; export { foo };` on server, inline `export const` on client/shared), kebab-case filenames, `React.memo` / `useCallback` / `useMemo`, no inline JSX arrow handlers, no `any`.
- Server routes must follow the Security Check Order in `AGENTS.md` (`protectedProcedure`, `.input(z.object(...))`, `invariant`).
- All new user-facing i18n keys must be added to ALL 9 locales (`en`, `cs`, `es`, `fr`, `it`, `pt-BR`, `ru`, `tr`, `zh`) and verified with `bun run --filter '@sharkord/scripts' synci18n`.
- Run `bun run test` and `bun run magic` before every commit.

## Review Focus

- `UserStatus.INVISIBLE` (`#912`) must NEVER leak a user's online presence to other users: `getStatusById` / `join` / `setStatus` broadcasts must send `UserStatus.OFFLINE` to other connected users while returning `UserStatus.INVISIBLE` to the user's own sockets/sessions.
- `UserStatus.DND` must suppress client notification sounds and desktop OS notifications (without blocking voice audio or incoming messages).
- Channel deep links (`#1020`) must validate channel visibility (`canViewChannel` / `visibleChannels`) before selecting, ignore non-positive/non-numeric `?channelId=` values, and preserve unrelated query params when updating `window.location.search`.
- `validateUsername` (`#828`) must reject zero-width/bidi/control Unicode characters and reserved system names (`deleted`, `system`, `everyone`, `here`, `channel`) without breaking valid international Unicode letters/numbers, spaces, `_`, `-`, or `.`.

---

### Task 1: User Statuses — Online, Idle, Do Not Disturb & Invisible (`#912`)

**Files:**
- Modify: `packages/shared/src/types.ts` (`UserStatus`: add `DND = 'dnd'`, `INVISIBLE = 'invisible'`)
- Modify: `apps/server/src/utils/wss.ts` (`setUserPreferredStatus`, `getUserPreferredStatus`, `getStatusById`)
- Create: `apps/server/src/routers/users/set-status.ts`
- Modify: `apps/server/src/routers/users/index.ts`
- Modify: `apps/server/src/routers/others/join.ts`
- Modify: `apps/client/src/components/user-status/index.tsx`
- Modify: `apps/client/src/components/right-sidebar/index.tsx`
- Modify: `apps/client/src/components/left-sidebar/user-control.tsx`
- Modify: `apps/client/src/components/notifications-controller/` (suppress sound/desktop notifications when own status is `UserStatus.DND`)
- Modify: `apps/client/src/i18n/locales/{en,cs,es,fr,it,pt-BR,ru,tr,zh}/sidebar.json` (and `common.json` if needed)
- Test: `apps/server/src/routers/__tests__/users.test.ts`

**Interfaces:**
- Produces tRPC mutation `users.setStatus` (`setStatusRoute`) with `.input(z.object({ status: z.nativeEnum(UserStatus).refine((s) => s !== UserStatus.OFFLINE) }))`.

- [ ] **Step 1: Write failing server tests in `apps/server/src/routers/__tests__/users.test.ts`**
  - Test `users.setStatus`:
    1. Authenticated user can set status to `ONLINE`, `IDLE`, `DND`, and `INVISIBLE`.
    2. Setting `OFFLINE` directly is rejected (`BAD_REQUEST`).
    3. `getStatusById(userId, viewerUserId)` returns `DND` for both self and others when `DND`, and returns `INVISIBLE` for self vs `OFFLINE` for other viewers when `INVISIBLE`.
- [ ] **Step 2: Run server test to verify it fails**
  - Expected: FAIL (`users.setStatus` does not exist).
- [ ] **Step 3: Implement `UserStatus` values, `wss.ts` preferred status map, `set-status.ts`, `UserStatusBadge`, `RightSidebar`, `UserControl` status selector, DND notification suppression, and all 9 locales**
- [ ] **Step 4: Run `bun run --filter '@sharkord/scripts' synci18n`, `bun run test`, and `bun run magic`**
  - Expected: All PASS.
- [ ] **Step 5: Commit**
  - `git commit -am "feat(users): add DND and Invisible user statuses with status switcher (#912)"`

---

### Task 2: Channel Deep Links via `?channelId=` (`#1020`)

**Files:**
- Modify: `apps/client/src/components/routing/helpers.ts`
- Create: `apps/client/src/components/routing/hooks/use-channel-deep-link.ts`
- Modify: `apps/client/src/screens/server-view/index.tsx` (or `routing/index.tsx`)
- Test: `apps/client/src/components/routing/__tests__/helpers.test.ts`

**Interfaces:**
- Produces in `apps/client/src/components/routing/helpers.ts`:
  - `export const parseChannelIdFromSearch = (search: string): number | null`
  - `export const buildChannelSearch = (search: string, channelId: number | null): string`

- [ ] **Step 1: Write failing tests in `apps/client/src/components/routing/__tests__/helpers.test.ts`**
  - Test `parseChannelIdFromSearch` (`?channelId=12` -> `12`, `?foo=1&channelId=0` -> `null`, `?channelId=abc` -> `null`, `?channelId=-5` -> `null`, `''` -> `null`) and `buildChannelSearch` (preserves other query params, sets/removes `channelId`).
- [ ] **Step 2: Run test to verify it fails**
  - Expected: FAIL.
- [ ] **Step 3: Implement `parseChannelIdFromSearch`, `buildChannelSearch`, and `useChannelDeepLink` hook**
  - On initial connection, if `?channelId=` resolves to a valid visible channel (`canViewChannel`), select it; when `selectedChannelId` changes, sync `?channelId=` via `window.history.replaceState` without altering pathname or unrelated params.
- [ ] **Step 4: Run `bun run test` and `bun run magic`**
  - Expected: All PASS.
- [ ] **Step 5: Commit**
  - `git commit -am "feat(client): support channel deep links via channelId query parameter (#1020)"`

---

### Task 3: Username Moderation & Reserved/Control-Character Guard (`#828`)

**Files:**
- Create: `packages/shared/src/helpers/validate-username.ts`
- Modify: `packages/shared/src/index.ts` (export `validateUsername`)
- Modify: `apps/server/src/http/register.ts` (or wherever registration creates users — verify exact file)
- Modify: `apps/server/src/routers/users/update-user.ts`
- Test: `packages/shared/src/helpers/__tests__/validate-username.test.ts`
- Test: `apps/server/src/routers/__tests__/users.test.ts`

**Interfaces:**
- Produces in `packages/shared/src/helpers/validate-username.ts`:
  - `export const USERNAME_MIN_LENGTH = 2;`
  - `export const USERNAME_MAX_LENGTH = 32;`
  - `export const validateUsername = (username: string): { valid: true; normalized: string } | { valid: false; reason: string }`

- [ ] **Step 1: Write failing tests in `packages/shared/src/helpers/__tests__/validate-username.test.ts` and `apps/server/src/routers/__tests__/users.test.ts`**
  - Test `validateUsername`:
    1. Valid names (`"Alice"`, `"Erşan_01"`, `"User.Name"`) pass and trim outer whitespace.
    2. Too short (`"a"`, `"  "`) or > 32 chars fail.
    3. Invisible/zero-width/bidi/control characters (`"Ali\u200Bce"`, `"Bob\u202E"`, `"Test\x00"`) fail.
    4. Reserved names (`"system"`, `"Deleted"`, `"everyone"`, `"here"`, `"@everyone"`) fail.
- [ ] **Step 2: Run tests to verify they fail**
  - Expected: FAIL.
- [ ] **Step 3: Implement `validateUsername`, wire into `update-user.ts` and registration endpoint**
- [ ] **Step 4: Run `bun run test` and `bun run magic`**
  - Expected: All PASS.
- [ ] **Step 5: Commit**
  - `git commit -am "feat(users): enforce username validation for reserved and invisible characters (#828)"`
