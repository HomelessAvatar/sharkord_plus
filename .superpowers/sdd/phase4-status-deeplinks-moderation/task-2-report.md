# Task 2 Report: Channel Deep Links via `?channelId=` (`#1020`)

## Summary
Implemented channel deep link parsing, search parameter building, and the `useChannelDeepLink` hook in the client, wired into `ServerView`.

- **Commit:** `f653cc74` — `feat(client): support channel deep links via channelId query parameter (#1020)` (branch `development`)

## Files Changed
- Modified: `apps/client/src/components/routing/helpers.ts`
  - Added `parseChannelIdFromSearch(search: string): number | null` validating strict digit format (`/^\d+$/`) and `Number.isSafeInteger(parsed) && parsed > 0`.
  - Added `buildChannelSearch(search: string, channelId: number | null): string` using `URLSearchParams` to set or delete `channelId` while preserving all other query parameters.
- Created: `apps/client/src/components/routing/hooks/use-channel-deep-link.ts`
  - Implemented `useChannelDeepLink`, guarded with `typeof window === 'undefined'` and `isConnected`.
  - Applies initial `?channelId=` once after connection if the channel is in `useReferenceableChannels()` (non-DM channels passing `canViewChannel`).
  - Tracks pending deep link selection across React StrictMode double-effects via `pendingDeepLinkIdRef` so the initial query param is not stripped before Redux state updates.
  - Syncs subsequent `selectedChannelId` changes via `window.history.replaceState` only when `nextSearch !== window.location.search` and `window.history?.replaceState` is a function.
- Modified: `apps/client/src/screens/server-view/index.tsx`
  - Invoked `useChannelDeepLink()` inside `ServerView`.
- Modified: `apps/client/src/components/routing/__tests__/helpers.test.ts`
  - Added unit tests for `parseChannelIdFromSearch` and `buildChannelSearch`.

## TDD Evidence
1. **Red:** Added tests in `apps/client/src/components/routing/__tests__/helpers.test.ts` and ran:
   - `bun test apps/client/src/components/routing/__tests__/helpers.test.ts`
   - Result: Failed (`SyntaxError: Export named 'buildChannelSearch' not found in module 'C:\Users\ersan\sharkord_plus\apps\client\src\components\routing\helpers.ts'`).
2. **Green:** Implemented `parseChannelIdFromSearch`, `buildChannelSearch`, `useChannelDeepLink`, and `ServerView` integration, then re-ran:
   - `bun test apps/client/src/components/routing/__tests__/helpers.test.ts`
   - Result: `31 pass, 0 fail, 36 expect() calls` across 1 file.

## Verification Output
Ran after final edits:
- `bun run magic` (`format`, `check-types`, `lint` across all workspaces): exited with code `0`.
- `bun run test`: exited with code `0`.
  - `@sharkord/shared`: `227 pass, 2 skip, 0 fail` (229 tests across 14 files; skips are pre-existing in `strip-zalgo`).
  - `client`: `286 pass, 0 fail` (286 tests across 32 files).
  - `@sharkord/server`: `2031 pass, 1 skip, 0 fail` (2032 tests across 76 files; skip is pre-existing in `cron helpers`).
  - Note: an earlier `bun run test` run hit a single transient 5036ms hook timeout in `@sharkord/server` (`rate limiting subject > should follow the user across addresses rather than the address`), which passed cleanly on re-run after `bun run magic`.

## Self-Review & Notes
- Hook behavior for `useChannelDeepLink` is verified by typecheck, lint, and code inspection (no DOM/React hook test runner is configured in `apps/client`).
- Pre-existing `useRestoreLastSelectedChannel` in `apps/client/src/components/left-sidebar/hooks.ts` runs on mount before `ServerView` effects, so `?channelId=` takes precedence on initial load; `left-sidebar/hooks.ts` was not modified.
