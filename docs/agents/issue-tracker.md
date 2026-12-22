# Issue tracker: GitHub

Issues and specs live in this repository’s GitHub Issues. Use the `gh` CLI for issues and pull requests.

Before filing, verify `gh repo view --json nameWithOwner` returns `netzhuffle/parmelae-bot`. If it differs, target the project explicitly with `-R netzhuffle/parmelae-bot`.

Publish with `gh issue create --title "..." --body "..."`. Find tickets with `gh issue list --state open --label "..."`. Read `gh issue view <n> --json title,body,labels,comments`. For PRs, use `gh pr view <n>`, `gh pr view <n> --comments` and `gh pr diff <n>`. Use `gh issue edit` or `gh pr edit` with `--add-label` or `--remove-label`. Comment before closing.

## Pull requests as a triage surface

**PRs as a request surface: yes.**

External PRs have `authorAssociation` of `CONTRIBUTOR`, `FIRST_TIME_CONTRIBUTOR`, or `NONE`.

GitHub shares one number space across issues and PRs, so a bare `#42` may be either — resolve with `gh pr view 42` and fall back to `gh issue view 42`.

## Triage labels

See the [triage label mapping](triage-labels.md).

## Wayfinding operations

`/wayfinder` uses GitHub issues with native sub-issues and issue dependencies.

Use the map headings Destination, Notes, Decisions so far, Not yet specified and Out of scope. Check available labels with `gh label list` first. Apply `wayfinder:map` and child labels only when available. Omit the label flag for missing labels. Create children with `gh issue create --parent <map> --label wayfinder:<type>` using research, prototype, grilling or task. Add blockers with `gh issue edit <child> --add-blocked-by <blocker>`.

If your CLI lacks these flags, use the REST alternatives below.

- **Children:** `gh api --method POST repos/netzhuffle/parmelae-bot/issues/<map>/sub_issues -F sub_issue_id=<child-db-id>`. Where sub-issues are unavailable, use a task list in the map and `Part of #<map>` in each child.
- **Blocking:** `gh api --method POST repos/netzhuffle/parmelae-bot/issues/<child>/dependencies/blocked_by -F issue_id=<blocker-db-id>`. The ID is the numeric database ID (`gh api repos/netzhuffle/parmelae-bot/issues/<n> --jq .id`), rather than the issue number or `node_id`. Where native dependencies are unavailable, use `Blocked by: #<n>, #<n>` in the child body.
- **Frontier query:** Scope open issues to the map’s sub-issues or task list; native `issue_dependencies_summary.blocked_by` counts open blockers. With body-based dependencies, resolve each blocker’s state.

Unless the user names a ticket, claim the first open, unassigned child with no open blockers in map order using `gh issue edit <n> --add-assignee @me`. Comment with the answer, close the child and link the decision under Decisions so far.
