# Dependency release-age policy

Use the [pinned Bun version](../.bun-version). Release age reduces exposure to compromised packages without guaranteeing safety.

For an urgent security update, review the specific release and record the reason,
review evidence, and removal date in the update PR. Temporarily add only that exact
`package@version` under `[install]` in `bunfig.toml`, for example:

```toml
minimumReleaseAgeExcludes = ["example-package@1.2.3"]
```

Resolve and review the intended update and lockfile diff, then remove the exception
once the release is three days old. Never exempt a whole package, switch registries,
or add lifecycle-script trust to bypass the waiting period.

The [policy check](../scripts/__tests__/dependency-release-age.test.ts) needs `tar` and permission to bind a localhost port.
