---
name: verify-allowlist
description: Check chat exclusion and delegation when changing Parmelae's AllowlistedReplyStrategy or chat ID representation.
---

Run `bun .agents/skills/verify-allowlist/check.ts` from the installed checkout (Bun 1.4.5). Expect 7,810 cases and exit 0.

An absent chat must return false without calling the subclass. Otherwise a strategy could respond outside configured chats. A present chat must delegate once and return that answer.

The finite check executes src/AllowlistedReplyStrategy.ts, method willHandle, against all ordered lists of length 0–4 over the five bigint IDs in check.ts, each candidate and both subclass answers. The oracle uses strict equality. For ordinary bigint arrays, includes uses the same equality on bigints, so an absent ID takes the immediate false return for any length. Recheck this argument on source changes. The run alone covers only the finite domain. It excludes config parsing, custom arrays, overrides and routing.

On failure replay the printed list, chat and answer. Compare calls and result with the rule above. Report a mismatch in production before editing expectations. For intentional contract changes update the oracle and scope together. In a disposable checkout replace the guard’s false return with true, expect failure on the empty list, then rerun on clean source.

Last matched at 686f301e1f8533e80bced3176531cf343f66e543. Diff the covered method against that commit. Advance it only after confirming the new committed code matches the argument and rerunning both checks.
