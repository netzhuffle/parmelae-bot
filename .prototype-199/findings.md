# #199 simulation boundary results

Goal. Verify Parmelae offline using production processing from a Telegram mention through a real tool call and streamed reply. Worktree HEAD is `820768e399288fc7d31e78f5c5df9bd5845f748a`. Bun 1.5.0, macOS arm64. The fixture code is throwaway. Each invocation uses a fresh SQLite file initialized from repo migrations, a clean environment with synthetic credentials, and either in-process responses or ephemeral IPv4 loopback. The fixture suppresses daily deletion and pins randomness. The polling variants use the production supervisor.

## Recommendation for #203

Use Telegraf's `handleUpdate`, intercept the per-bot Telegram `callApi`, and run real `ChatOpenAI` with production Responses API settings and a synthetic SSE `Response` supplied through the client's fetch option. This keeps the real mention strategy, SQLite, graph, tool, Telegram delivery service, and SDK message conversion and SSE decoding. It runs in a sandbox that denies local listeners. Correlate completion with final persistence or an explicit completion signal. The production middleware dispatches `handleMessage` without awaiting it. Keep any Telegram wire smoke separate for HTTP serialization, transport and Telegraf error mapping.

| Choice | What the run exercised | Coverage outside that choice |
| --- | --- | --- |
| Telegraf update injection | `getMe`, Telegraf middleware, production message routing, generation and delivery | Polling launch, webhook deletion, update offset and cancellation |
| Simulated polling | Production supervisor, `getMe`, `deleteWebhook`, real `getUpdates`, middleware and offset 71 | Long-running Telegram service, real network conditions, polling recovery |
| Telegram API interception | Production payload assembly, real Telegraf method wrappers, draft 429 and final 403 handling using synthetic `TelegramError` | HTTP serialization, response decoding, automatic HTTP status mapping and in-flight HTTP cancellation |
| Local Telegram transport | Same production path plus real HTTP JSON, `ok` envelopes and error conversion | Telegram-side validation and production network conditions |
| Scripted LangChain | Actual model node, graph tool loop and callbacks. The fake yields normalized LangChain chunks and implements the token callback. | OpenAI request serialization, split argument assembly, response schema and SSE JSON decoding |
| Local Responses API | Real SDK POST to `/v1/responses`, configured model, tool schema, split arguments, function call output, SSE text and parser failures | Hosted API compatibility and authentication |
| Real SDK with fetch interception | Same OpenAI request JSON and SSE decoding, including malformed SSE, without listener permissions | Socket behavior and HTTP transfer to an external process |

Happy path evidence. Alice's mention at Telegram message 32 reached `identity-query`; its announcement persisted the tool call and `call_offline_199` output `Schi Parmelä`. The next model request included that exact call ID and result. Draft requests preceded the final `This is Schi Parmelä.`, which replied to message 32 and linked to the persisted announcement. The local HTTP stream produced the same result as scripted chunks and an in-process SSE response.

## Failures and existing behavior

- A 429 on the first draft disabled later drafts for the fixture's chat. The bot still made one successful final reply. A 403 on the final send reached the production handler as a Telegram error. SQLite retained the original and announcement/tool result, with no final row or final linkage. Both Telegram transports reproduced these effects.
- Malformed SSE JSON on the model turn after a successful tool triggered two production graph retries. The fixture repeated the tool-call response on each graph restart. The run recorded six model requests, three announcements, three persisted tool results and one error reply. Keep this behavior visible when probing a reminder: an error after scheduling can replay a side effect. A scripted LangChain exception demonstrated the retry path and could only synthetically imitate the decoder error.
- Invalid function arguments `bad-json` reached the SDK in valid SSE. With the scripted invalid response repeated, LangChain produced no executable tool call. The agent made three requests, stored no tool result, and delivered `Fehler: Agent stream must end with assistant text.`
- Both model variants emitted intermediate draft text containing the raw tool result immediately before assistant prose. The final reply contained only the assistant answer. This is existing production behavior in the pinned revision.
- Telegraf's loopback polling sent and stored the reply, then threw on a clean-stop attempt while `getUpdates` was in flight. Its network client tried to redact Bun's read-only abort error message. With polling stopped just after middleware dispatch and before the next request, both model variants completed and synchronized offset 71. API interception also completed, but had no HTTP abort to exercise.
- An earlier controlled input addressed `@offline_fixture_bot`. Storage escaped its underscores and the raw username comparison skipped the mention, so it made zero model requests. The evidence run uses `@offlinefixturebot`.

## Rerun and evidence

- `bash .prototype-199/run.sh intercept-only` exercises the no-socket cases. See `evidence/no-socket-matrix.log`.
- `bash .prototype-199/run.sh` exercises all socket combinations. The two in-flight shutdown scenarios return nonzero after proving delivery. See `evidence/final-loopback-matrix.log` and detailed `evidence/poll-http-*.log`.
- `bash .prototype-199/run.sh poll-teardown` reproduces the between-request stop. See `evidence/poll-between-requests.log`.
- `evidence/inject-http-responses.log` records both full model requests, SSE frames, Telegram envelopes and persisted rows. `evidence/inject-intercept-responses-fetch.log` records the selected no-socket equivalent.
- `evidence/baseline.log` records the 24 passing existing agent, Telegram draft, graph and supervisor tests.
