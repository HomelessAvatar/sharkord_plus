# Phase 4 Task 3 Report: Username Moderation & Reserved/Control-Character Guard (#828)

**Status:** DONE  
**Commit:** `c9c285f9` — `feat(users): enforce username validation for reserved and invisible characters (#828)`  
**Branch:** `development`

## Summary of Changes
1. **`packages/shared/src/helpers/validate-username.ts`** (new):
   - Exported `USERNAME_MIN_LENGTH = 2`, `USERNAME_MAX_LENGTH = 32`, and `validateUsername`.
   - Rejects ASCII control characters (`[\u0000-\u001F\u007F]`) and zero-width/invisible/bidi format characters (`[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]`) prior to trimming so leading/trailing BOM or invisible characters are not silently stripped.
   - Trims outer whitespace (`normalized = username.trim()`) and enforces length bounds (`2..32`).
   - Rejects consecutive excessive whitespace (`/\s{2,}/`) while allowing international Unicode characters (Turkish, CJK, Cyrillic, Latin), single spaces, `_`, `-`, and `.`.
   - Rejects reserved system names case-insensitively after stripping leading `@` prefix(es): `'deleted'`, `'system'`, `'everyone'`, `'here'`, `'channel'`, `'admin'`, `'administrator'`, `'moderator'`, `'sharkord'`.
2. **`packages/shared/src/helpers/index.ts`**:
   - Re-exported `./validate-username` (surfaced via `packages/shared/src/index.ts`).
3. **`apps/server/src/http/login.ts`**:
   - Validated `data.identity` with `validateUsername` on new-user registration (after the closed-registration check) and returned `HttpValidationError('identity', usernameCheck.reason)` (`400` JSON error), storing `usernameCheck.normalized`.
4. **`apps/server/src/routers/users/update-user.ts`**:
   - Validated `input.name` with `validateUsername`, rejecting invalid/reserved names with `invariant(..., { code: 'BAD_REQUEST', message: check.reason })` and passing `check.normalized` to `updateUserProfile`.

## TDD Evidence
1. **Red (failing tests written first):**
   - `packages/shared/src/helpers/__tests__/validate-username.test.ts`: failed with `Cannot find module '../validate-username'` (0 pass, 1 fail).
   - `apps/server/src/routers/__tests__/users.test.ts` + `apps/server/src/http/__tests__/login.test.ts`: 4 newly added tests failed as expected (136 pass, 4 fail across 140 tests).
2. **Green (implementation + verification):**
   - `bun test packages/shared/src/helpers/__tests__/validate-username.test.ts`: 8 pass, 0 fail (48 expect calls).
   - `bun --cwd apps/server test src/routers/__tests__/users.test.ts src/http/__tests__/login.test.ts`: 140 pass, 0 fail (465 expect calls).

## Verification Output
- `bun run magic`: exited with code 0 (`format`, `check-types`, and `lint` passed with 0 errors across all workspaces).
- `bun run test`: exited with code 0 (`@sharkord/shared`, `@sharkord/server`: 2035 pass, 1 pre-existing skip in `cron helpers`, 0 fail across 76 files).

## Files Changed
- `packages/shared/src/helpers/validate-username.ts` (created)
- `packages/shared/src/helpers/__tests__/validate-username.test.ts` (created)
- `packages/shared/src/helpers/index.ts` (modified)
- `apps/server/src/http/login.ts` (modified)
- `apps/server/src/http/__tests__/login.test.ts` (modified)
- `apps/server/src/routers/users/update-user.ts` (modified)
- `apps/server/src/routers/__tests__/users.test.ts` (modified)
