### Task 1: User Statuses — Online, Idle, Do Not Disturb & Invisible (`#912`)

**Files:**
- Modify: `packages/shared/src/types.ts` (`UserStatus`: add `DND = 'dnd'`, `INVISIBLE = 'invisible'`)
- Modify: `apps/server/src/utils/wss.ts` (`setUserPreferredStatus`, `getUserPreferredStatus`, `getStatusById`)
- Create: `apps/server/src/routers/users/set-status.ts`
- Modify: `apps/server/src/routers/users/index.ts`
- Modify: `apps/server/src/routers/others/join.ts`
- Modify: `apps/server/src/db/publishers.ts` (or publish `USER_UPDATE` per viewer so `INVISIBLE` is `OFFLINE` for others and `INVISIBLE` for self!)
- Modify: `apps/client/src/components/user-status/index.tsx`
- Modify: `apps/client/src/components/right-sidebar/index.tsx`
- Modify: `apps/client/src/components/left-sidebar/user-control.tsx`
- Modify: `apps/client/src/components/notifications-controller/` (check exact files in `notifications-controller/` and suppress sound/desktop notifications when own status is `UserStatus.DND`)
- Modify: `apps/client/src/i18n/locales/{en,cs,es,fr,it,pt-BR,ru,tr,zh}/sidebar.json`
- Test: `apps/server/src/routers/__tests__/users.test.ts`

**Interfaces:**
- Produces tRPC mutation `users.setStatus` (`setStatusRoute`) with `.input(z.object({ status: z.nativeEnum(UserStatus).refine((s) => s !== UserStatus.OFFLINE) }))`.
- Produces in `apps/server/src/utils/wss.ts`:
  - `setUserPreferredStatus(userId: number, status: UserStatus): void`
  - `getStatusById(userId: number, viewerUserId?: number): UserStatus`

**Global Constraints:**
- Follow `AGENTS.md`: named exports only (`const foo = ...; export { foo };` on server, `export const` on client/shared), kebab-case filenames, `React.memo` / `useCallback` / `useMemo`, no inline JSX arrow handlers, no `any`.
- `UserStatus.INVISIBLE` must NEVER leak a user's online presence to other users: `getStatusById` / `join` / `setStatus` broadcasts must send `UserStatus.OFFLINE` to other connected users while returning `UserStatus.INVISIBLE` to the user's own sockets/sessions! (Also check `join.ts` so joining users get other invisible users as `OFFLINE` and their own user as `INVISIBLE`, and check `onUserJoin` / `onUserLeave` in `wss.ts` so connecting/disconnecting while `INVISIBLE` does not broadcast `ONLINE`!)
- `UserStatus.DND` must suppress client notification sounds and desktop OS notifications (without blocking voice audio or incoming messages).
- Add all new status i18n keys (`statusOnline`, `statusIdle`, `statusDnd`, `statusInvisible`, `setStatus`) to ALL 9 `sidebar.json` locales (`en`, `cs`, `es`, `fr`, `it`, `pt-BR`, `ru`, `tr`, `zh`) and verify with `bun run --filter '@sharkord/scripts' synci18n`.

- [ ] **Step 1: Write failing server tests in `apps/server/src/routers/__tests__/users.test.ts`**
  - Test `users.setStatus` and `getStatusById`:
    1. Authenticated user can set status to `ONLINE`, `IDLE`, `DND`, and `INVISIBLE`.
    2. Setting `OFFLINE` directly is rejected (`BAD_REQUEST`).
    3. `getStatusById(userId, viewerUserId)` returns `DND` for both self and others when `DND`, and returns `INVISIBLE` for self vs `OFFLINE` for other viewers when `INVISIBLE`.
- [ ] **Step 2: Run server test to verify it fails**
  - Expected: FAIL (`users.setStatus` does not exist).
- [ ] **Step 3: Implement `UserStatus` values, `wss.ts` preferred status map, `set-status.ts`, `join.ts` / `publishers.ts` masking, `UserStatusBadge`, `RightSidebar` (`DND` in Online, `INVISIBLE` in Offline/Self), `UserControl` status selector, DND notification suppression, and all 9 `sidebar.json` locales**
- [ ] **Step 4: Run `bun run --filter '@sharkord/scripts' synci18n`, `bun run test`, and `bun run magic`**
  - Expected: All PASS.
- [ ] **Step 5: Commit**
  - `git add -A`
  - `git commit -m "feat(users): add DND and Invisible user statuses with status switcher (#912)"`
