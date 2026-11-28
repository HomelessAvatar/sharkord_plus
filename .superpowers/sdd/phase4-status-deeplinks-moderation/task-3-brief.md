### Task 3: Username Moderation & Reserved/Control-Character Guard (`#828`)

**Files:**
- Create: `packages/shared/src/helpers/validate-username.ts`
- Modify: `packages/shared/src/index.ts` (export `validateUsername`, `USERNAME_MIN_LENGTH`, `USERNAME_MAX_LENGTH`)
- Modify: `apps/server/src/http/login.ts` (check where new users are registered!)
- Modify: `apps/server/src/routers/users/update-user.ts`
- Test: `packages/shared/src/helpers/__tests__/validate-username.test.ts`
- Test: `apps/server/src/routers/__tests__/users.test.ts`

**Interfaces:**
- Produces in `packages/shared/src/helpers/validate-username.ts`:
  - `export const USERNAME_MIN_LENGTH = 2;`
  - `export const USERNAME_MAX_LENGTH = 32;`
  - `export const validateUsername = (username: string): { valid: true; normalized: string } | { valid: false; reason: string }`

**Global Constraints:**
- Follow `AGENTS.md`: named exports only (`export const` on shared, `const ...; export { ... };` on server), kebab-case filenames, no `any`.
- `validateUsername` must:
  1. Trim outer whitespace (`const normalized = username.trim()`).
  2. Reject if `normalized.length < USERNAME_MIN_LENGTH` or `normalized.length > USERNAME_MAX_LENGTH`.
  3. Reject ASCII control characters (`[\u0000-\u001F\u007F]`), zero-width/invisible format chars (`[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]`), and leading/trailing or consecutive excessive whitespace if needed — while ALLOWING valid international Unicode letters/numbers (e.g. Turkish `ğüşöçıİ`, CJK, Cyrillic, Latin), spaces, `_`, `-`, `.`.
  4. Reject reserved system names (case-insensitively after stripping `@` prefix): `'deleted'`, `'system'`, `'everyone'`, `'here'`, `'channel'`, `'admin'`, `'administrator'`, `'moderator'`, `'sharkord'`.
- Note: Check `apps/server/src/__tests__/seed.ts` and existing `users.test.ts` / `login.test.ts` to ensure none of the existing seeded test usernames (like `'TestOwner'`, `'RegularUser'`, `'Alice'`, `'Bob'`) are blocked! (Do NOT block `'owner'` or `'user'` unless checked — the reserved list above does not include `'TestOwner'` or `'RegularUser'`).
- In `apps/server/src/routers/users/update-user.ts` and `apps/server/src/http/login.ts`: validate username with `validateUsername` and reject invalid/reserved usernames cleanly (`invariant(..., { code: 'BAD_REQUEST', message: check.reason })` in tRPC, `400` JSON error in HTTP `login.ts`), storing `check.normalized`.

- [ ] **Step 1: Write failing tests in `packages/shared/src/helpers/__tests__/validate-username.test.ts` and `apps/server/src/routers/__tests__/users.test.ts`**
- [ ] **Step 2: Run tests to verify they fail**
  - Expected: FAIL.
- [ ] **Step 3: Implement `validateUsername`, export from `@sharkord/shared`, and wire into `update-user.ts` and `login.ts`**
- [ ] **Step 4: Run `bun run test` and `bun run magic`**
  - Expected: All PASS.
- [ ] **Step 5: Commit**
  - `git add -A`
  - `git commit -m "feat(users): enforce username validation for reserved and invisible characters (#828)"`
