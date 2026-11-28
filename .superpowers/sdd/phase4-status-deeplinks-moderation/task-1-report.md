# Phase 4 Task 1 Report: User Statuses — Online, Idle, Do Not Disturb & Invisible (#912)

## Summary
Implemented `UserStatus.DND` and `UserStatus.INVISIBLE` across `@sharkord/shared`, `@sharkord/server`, and `client`, including server-side per-viewer status masking for `INVISIBLE`, `users.setStatus` tRPC mutation, client status selector in `UserControl`, DND sound and desktop notification suppression, `RightSidebar` / `UserStatusBadge` / `table-user` updates, and translations across all 9 `sidebar.json` locales.

## TDD Evidence
1. **Red**: Added `describe('setStatus', ...)` tests to `apps/server/src/routers/__tests__/users.test.ts` and ran `bun run --filter '@sharkord/server' test -- src/routers/__tests__/users.test.ts -t "setStatus"`. Failed with `SyntaxError: Export named 'getStatusById' not found in module '.../apps/server/src/utils/wss.ts'` (and `users.setStatus` did not exist).
2. **Green**: Implemented `UserStatus.DND`/`INVISIBLE`, `wss.ts` preferred status map + `getStatusById(userId, viewerUserId)`, `set-status.ts`, `join.ts`/`events.ts` masking, and re-ran the targeted test: `3 pass, 0 fail, 14 expect() calls`.
3. **Full Verification**:
   - `bun run --filter '@sharkord/scripts' synci18n` — Exited with code 0 (0 missing keys in `sidebar.json` across all 9 locales).
   - `bun run test` — Exited with code 0 across all workspaces (`@sharkord/shared`, `@sharkord/server`, `client`, etc.).
   - `bun run magic` (`format` + `check-types` + `lint`) — Exited with code 0 (0 errors across all workspaces).

## Files Changed (Commit `f15fa214`)
- `packages/shared/src/types.ts` — Added `DND = 'dnd'` and `INVISIBLE = 'invisible'` to `UserStatus`.
- `apps/server/src/utils/trpc.ts` — Updated `Context.getStatusById` signature with optional `viewerUserId`.
- `apps/server/src/utils/wss.ts` — Added `userPreferredStatus` map, `setUserPreferredStatus`, `getUserPreferredStatus`, `getStatusById(userId, viewerUserId)`, and `INVISIBLE` masking on `handleSocketClose`.
- `apps/server/src/routers/users/set-status.ts` — Created `setStatusRoute` with `OFFLINE` rejection and per-viewer `USER_UPDATE` publishing.
- `apps/server/src/routers/users/index.ts` — Registered `setStatus: setStatusRoute`.
- `apps/server/src/routers/users/events.ts` — Updated `onUserJoinRoute`, `onUserLeaveRoute`, and `onUserUpdateRoute` to forward both global and per-user `publishFor` events.
- `apps/server/src/routers/others/join.ts` — Passed `ctx.user.id` to `ctx.getStatusById` and masked `USER_JOIN` when `INVISIBLE`.
- `apps/server/src/routers/__tests__/users.test.ts` — Added 3 tests for `setStatus`, `OFFLINE` rejection, `getStatusById` masking, and `joinServer` masking.
- `apps/client/src/components/user-status/index.tsx` — Added `DND` (`bg-red-500`) and `INVISIBLE` (`bg-gray-500`) styles.
- `apps/client/src/components/right-sidebar/index.tsx` — Grouped `DND` in Online and `INVISIBLE` in Offline.
- `apps/client/src/components/left-sidebar/user-control.tsx` — Added `DropdownMenu` status switcher with `Memo`ized `StatusMenuItem` and localized status labels.
- `apps/client/src/components/server-screens/server-settings/users/table-user.tsx` — Added `text-red-500` for `UserStatus.DND`.
- `apps/client/src/features/server/users/selectors.ts` — Added `dnd` and `invisible` to `STATUS_ORDER`.
- `apps/client/src/features/server/users/actions.ts` — Preserved `user.status ?? UserStatus.ONLINE` in `handleUserJoin`.
- `apps/client/src/helpers/sounds.ts` — Suppressed `playSound` when `ownUser.status === UserStatus.DND`.
- `apps/client/src/lib/notifications/index.ts` — Suppressed `notify` when `ownUser.status === UserStatus.DND`.
- `apps/client/src/i18n/locales/{en,cs,es,fr,it,pt-BR,ru,tr,zh}/sidebar.json` — Added `statusOnline`, `statusIdle`, `statusDnd`, `statusInvisible`, `setStatus`, `failedUpdateStatus`.
