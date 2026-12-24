# Follow a conversation and watch delivery

## Sub-features

Reply chains, forgotten parents, multiple authors and bots, media context, overlapping turns, formatting, drafts and retries.

## How to get to it (user POV)

Reply to an older message across unrelated chatter. Send photos, captions, thumbnails or other attachments. Ask a second question while the first answer streams.

## Driving it with Bun

```sh
bun test scripts/verification/{context,entries,media,delivery,fallback,overlap,recovery}.test.ts
bun test scripts/verification/recovery-defects.test.ts
```

Compare the visible parent with stored linkage and ordered model input. Verify intervening and unrelated messages stay out of the selected chain. Check file requests and image content. Release Bob before Alice and check both targets. Advance over draft updates and confirm only the final answer persists. Compare parse retries, blank answers, exhausted sends and interrupted streams.

## Gotchas

`seed` adds Telegram history without invoking Parmelae. Use `send` to replay real processing. After a stored chain ends, earlier messages in the same chat can still enter context. Use `launch({ secondaryBot: true })` in a journey to add OtherBot as an author. Drafts are events. The defect run checks raw tool text leaking into a draft.
