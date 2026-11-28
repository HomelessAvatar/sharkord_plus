### Task 2: Channel Deep Links via `?channelId=` (`#1020`)

**Files:**
- Modify: `apps/client/src/components/routing/helpers.ts`
- Create: `apps/client/src/components/routing/hooks/use-channel-deep-link.ts`
- Modify: `apps/client/src/screens/server-view/index.tsx` (or `apps/client/src/components/routing/index.tsx` — check where `selectedChannelId` is initialized/managed)
- Test: `apps/client/src/components/routing/__tests__/helpers.test.ts`

**Interfaces:**
- Produces in `apps/client/src/components/routing/helpers.ts`:
  - `export const parseChannelIdFromSearch = (search: string): number | null`
  - `export const buildChannelSearch = (search: string, channelId: number | null): string`

**Global Constraints:**
- Follow `AGENTS.md`: named exports only, kebab-case filenames, `useEffect`/`useCallback`, no `any`.
- `parseChannelIdFromSearch`: returns a positive integer (`Number.isSafeInteger(n) && n > 0` and strictly digits `/^\d+$/`) or `null`.
- `buildChannelSearch`: uses `URLSearchParams(search)`, sets/deletes `'channelId'`, preserves all other query params, and returns `params.toString() ? `?${params.toString()}` : ''`.
- `useChannelDeepLink`:
  1. Only applies initial `?channelId=` once after channels load / user is connected, and ONLY if that channel exists in the user's visible channels (`visibleChannelsSelector` or `channelsMap` + `canViewChannel` — never selecting an inaccessible channel!).
  2. When `selectedChannelId` changes afterwards, updates `window.history.replaceState(null, '', `${window.location.pathname}${nextSearch}${window.location.hash}`)` only if `nextSearch !== window.location.search`.
  3. Safe in non-browser/Tauri environments (guard `typeof window === 'undefined'`).

- [ ] **Step 1: Write failing tests in `apps/client/src/components/routing/__tests__/helpers.test.ts`**
  - Test `parseChannelIdFromSearch` (`'?channelId=12'` -> `12`, `'?foo=1&channelId=0'` -> `null`, `'?channelId=abc'` -> `null`, `'?channelId=-5'` -> `null`, `'?channelId=12px'` -> `null`, `''` -> `null`) and `buildChannelSearch` (preserves other params, removes when `null`).
- [ ] **Step 2: Run test to verify it fails**
  - Expected: FAIL (`parseChannelIdFromSearch` not defined).
- [ ] **Step 3: Implement `parseChannelIdFromSearch`, `buildChannelSearch`, and `useChannelDeepLink`**
- [ ] **Step 4: Run `bun run test` and `bun run magic`**
  - Expected: All PASS.
- [ ] **Step 5: Commit**
  - `git add -A`
  - `git commit -m "feat(client): support channel deep links via channelId query parameter (#1020)"`
