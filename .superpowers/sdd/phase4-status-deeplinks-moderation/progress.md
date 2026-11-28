# SDD ledger — plan: docs/superpowers/plans/2026-11-28-phase4-status-deeplinks-moderation.md

Note: No separate design spec file; rulings made directly against the plan and `AGENTS.md`.

## Pre-flight Scan
| Pair / Task | Shared File / Interface | Finding & Ruling |
| :--- | :--- | :--- |
| Task 1 ↔ Task 3 | `apps/server/src/routers/__tests__/users.test.ts` | Disjoint `describe` blocks (`users.setStatus` vs `validateUsername` / `update-user`). Sequential order avoids conflicts. |
| Task 1 ↔ Task 2 | None | Clean — user statuses vs routing/channel deep links. |
| Task 1 | `types.ts`, `wss.ts`, `set-status.ts`, `users/index.ts`, `join.ts`, `user-status`, `right-sidebar`, `user-control`, `notifications-controller`, `users.test.ts` | Self-consistent. |
| Task 2 | `routing/helpers.ts`, `use-channel-deep-link.ts`, `routing/index.tsx`, `routing/__tests__/helpers.test.ts` | Self-consistent. |
| Task 3 | `validate-username.ts`, `shared/index.ts`, `http/register.ts`, `update-user.ts`, `validate-username.test.ts`, `users.test.ts` | Self-consistent. |

## Progress
- Task 1: in_progress (base b0a68cec)
- Task 1: complete (commits b0a68ce..f15fa21, review clean)
- Task 2: in_progress (base f15fa214)
- Task 2: complete (commits f15fa21..f653cc7, review clean)
- Task 3: in_progress (base f653cc74)
- Task 3: complete (commits f653cc7..c9c285f, review clean)
- Final whole-branch review: in_progress (range b0a68cec..c9c285f9)
- Final review fix wave: in_progress (fix_base c9c285f9)
