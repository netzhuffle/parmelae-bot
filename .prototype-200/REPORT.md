# #200 time, randomness and SQLite prototype

PASS for the scoped comparison at `820768e399288fc7d31e78f5c5df9bd5845f748a` on Bun 1.5.0, macOS arm64. The source and evidence are disposable and live outside tracked production files. The completed matrix ran 58 fresh child processes, zero failures.

## Behavior

The comparison uses the real schedule-message tool, scheduled-message service and repository, Prisma adapter, draft session and random sticker strategy. Telegram delivery uses the repository stub. Synthetic sessions use identical chat and user IDs, distinct data and virtual clock epochs, fresh files or memory connections. A barrier proves the two installations in each configuration were ready before the behavior checks.

- Both control styles sent no draft, one draft and still one draft at virtual +29, +30 and +31 ms. They sent no reminder, one reminder and still one reminder at +4999, +5000 and +5001 ms. All eight concurrent installations exercised both random outcomes. The roll of 0 sent sticker index 4. The roll of .999 sent nothing.
- A separate same-process probe advanced A's injected clock and observed draft counts [1,0]. Its independent random sources chose [true,false]. Advancing the runtime fake timer advanced both installations and produced draft counts [1,1]. A second runtime random configuration overwrote the first and produced [false,false].
- The file variants retained their own pending reminder, chat and user across child process exit. A second process restart after delivery confirmed durable deletion of each reminder and retention of its chat and user. Deleting the disposable database and reopening it produced zero chat, user and reminder rows.
- The working memory variant applied the same 33 production SQL migrations to the SQLite handle provided to Prisma. The application schema had the same 21 objects and hash `9068142c55e751e4` as the file variant. Normal production migration applied to `:memory:` closes that handle, so the subsequent stock Prisma client reported a missing ScheduledMessage table. The same-handle memory variant lost pending reminders, chats and users on a real restart.
- Both clock styles made `sendAt` deterministic. The Prisma `scheduledAt @default(now())` value followed the runtime fake clock. The injection prototype left Prisma's default timestamp on wall time. Explicitly write controlled timestamps if injection is selected.
- The existing reload logic sent immediately when the pending reminder was due in exactly 1,000 ms. This happened with both controls. Use a restart more than 1,000 ms before the deadline for the passing #203 journey and record the early-delivery behavior separately.
- Bun fake timers reset the application process's high-resolution clocks and intercepted `Bun.sleep`. The first runtime/file concurrent probe stalled in a coordinator sleep and had invalid child startup measurements. The corrected run used a pre-fake barrier and child phase timings, plus an external stopwatch for full startup. A separate normal `bun` invocation verified virtual date, timer and random control is available outside the test runner.

## Startup

Five alternating fresh child processes and fresh stores per combination. Each timed process imported the slice, initialized controls, applied 33 migrations and ran a Prisma repository query. The parent measured spawn to readiness. The migration range is the observed child phase. Child sampling omits full application initialization and real network operations. The laptop had 12 logical cores and a 1-minute load average of 3.27 when sampling started.

| Setup | Spawn to ready median | Min to max | Migration median |
| --- | ---: | ---: | ---: |
| Injected controls, temporary file | 309.3 ms | 305.6–329.8 ms | 106.2 ms |
| Injected controls, memory | 216.7 ms | 212.5–222.5 ms | 13.9 ms |
| Runtime controls, temporary file | 310.3 ms | 302.1–317.5 ms | 105.1 ms |
| Runtime controls, memory | 217.3 ms | 212.9–223.3 ms | 14.2 ms |

File startup spent roughly 92 ms more on migrations. Child Prisma connection and first-query medians were similar at 27.5–29.8 ms. The tested file alternative includes Prisma migration metadata and disk writes. Control-style differences are inside the observed startup spread. The measurements do not predict #203's complete journey runtime.

## Recommendation for #203

Use one temporary SQLite file per installation and retain it across restart. If #201 chooses one process per installation, trial Bun fake timers and scripted random draws inside the isolated application child. Keep the coordinator, real-time watchdog and elapsed-time instrumentation outside the patched runtime. This follows current production time sources including Prisma defaults. Choose injected controls for shared-process execution, and pass virtual timestamps at persistence boundaries that otherwise use wall time. The isolated timers in this prototype establish feasibility for the tested deadlines only.

If full-journey startup warrants it, measure creating a private copy of one closed, checked, fully migrated blank database. Compare setup and startup separately before adopting the optimization.

## Rerun and evidence

From the assigned checkout, export `PATH="$HOME/.bun/bin:$PATH"`, run `bun .prototype-200/prepare.ts` and then `bun .prototype-200/run.ts`. The runner needs the checkout's installed packages and generated Prisma client. Each run prints its own evidence directory.

- Passing sample data and per-phase observations are in `evidence-BtsY6e/events.jsonl`.
- Summary and exact revision are in `evidence-BtsY6e/summary.json`.
- The original failed coordinator experiment is in `evidence-B8fyHj/events.jsonl`.
