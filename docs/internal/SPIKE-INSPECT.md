# Spike: GitHub calls for inspections

Date: 2026-12-21. gh 2.101.0, github.com GraphQL schema as of that day. Scope: the six assumptions in SPEC-INSPECT.md, "To verify by spike".

**Nothing was posted.** Evidence comes from GitHub's docs, GraphQL schema introspection (`gh api graphql` with `__type`), read-only queries against this repo's PRs #1 and #2 and against public threads in `cli/cli`, `gh` runs that fail on purpose (no login, unknown repo, unknown PR), and the mod API declarations in `gpui-kit.d.ts`. Every write call below is therefore **unexecuted**. The manual test at the end is what turns them into verified calls.

## Observed on real GitHub (2026-12-22)

- `addPullRequestReviewThread` answers `{"thread": null}` with **no error and exit 0** for a line outside the diff, a line past the end of
  the file, a path that isn't in the PR, and any line of a file too large to show (25,000 lines). A missing thread is a refusal.
- Thread ids returned while the review is pending are the ids after submit. A reply added to a pending review lands inside its thread.
- Bodies come back byte for byte, with leading spaces and trailing blank lines.
- File comments work on deleted, renamed, binary and very large files.
- `gh pr diff` fails above 300 files (HTTP 406, `too_large`).

## Verdicts

| # | Assumption | Verdict |
|---|---|---|
| 1 | File-level and line comments go out as one unit | **Confirmed by introspection, with a correction.** REST can't put file-level comments in a review, and GraphQL `addPullRequestReview(threads:)` can't either. The route is: pending review, then `addPullRequestReviewThread(subjectType: FILE)`, then submit. All-or-nothing comes from deleting the pending review on failure; it is not transactional. |
| 2 | Reply and resolve work through `gh api graphql`; the review's author may resolve | Calls **confirmed by introspection**. The permission part is **wrong as stated**: per GitHub's docs you can resolve if you opened the PR or have write access. A reviewer without write access can't resolve a thread they started. Use `viewerCanResolve` per thread. |
| 3 | Which lines take an inline comment, checked offline | **Confirmed by docs** (every line inside a hunk, with side rules). A parser prototype ran against PR #2's diff. The exact error for a line outside the diff is **not verifiable without posting**. |
| 4 | Thread ids stable between rounds, readable with replies | **Confirmed by read-only observation** of public threads that outlived later pushes (`isOutdated: true`, same id, replies linked by `replyTo`). Whether a pending thread keeps its id after submit is **not verifiable without posting**; the sequence doesn't depend on it. |
| 5 | `exec("gh", …)` uses the person's login and returns errors the tab can show | **Confirmed by docs** (d.ts: "the user's real environment (HOME, PATH, auth)") and by running `gh` failure cases in a shell. **Not run from inside the mod.** `exec` has no stdin. |
| 6 | Nobody can approve their own PR; hide Approve | **Confirmed by docs** for Approve. Request changes on your own PR is not in the docs; hide both (Comment only) and check in the manual test. |

## 1. One review with file-level and line comments

- REST `POST /repos/{o}/{r}/pulls/{n}/reviews`: each `comments[]` entry takes `path, position, body, line, side, start_line, start_side`. `subject_type` is not an input there. It only exists on the single-comment endpoint (`POST …/pulls/{n}/comments`), which posts at once, outside a review.
- GraphQL `AddPullRequestReviewInput`: `pullRequestId!, commitOID, body, event, threads: [DraftPullRequestReviewThread]` (`comments` is deprecated and position-based). `DraftPullRequestReviewThread` has `path, line, side, startLine, startSide, body` and **no `subjectType`**.
- `AddPullRequestReviewThreadInput` ("Adds a new thread to a pending Pull Request Review"): `pullRequestReviewId, pullRequestId, path, body!, line, side = RIGHT, startLine, startSide, subjectType = LINE`, with enum `PullRequestReviewThreadSubjectType { LINE FILE }`. Payload: `thread { id … }`.
- `SubmitPullRequestReviewInput`: `pullRequestReviewId, event: PullRequestReviewEvent!, body`. Events: `COMMENT APPROVE REQUEST_CHANGES DISMISS`.
- `DeletePullRequestReviewInput`: `pullRequestReviewId!`. REST docs: "Submitted reviews cannot be deleted", so delete only works as rollback for a pending review.
- A pending review is seen only by its author until it is submitted (commenting docs: batching "avoids sending multiple notifications"). Deleting it leaves nothing on the PR.
- One pending review per person per PR. The viewer's own pending review shows in `reviews(states: [PENDING])`; other people's never do. On PR #1 and #2 the list was empty. The error for creating a second one was not provoked.

## 2. Replies and resolving

- `AddPullRequestReviewThreadReplyInput`: `pullRequestReviewThreadId!, body!, pullRequestReviewId` ("The Node ID of the pending review to which the reply will belong"). With a pending review id the reply waits for the submit. Without one it posts at once.
- `ResolveReviewThreadInput`: `threadId!`, plus `resolutionReason` (documented for Copilot threads only; leave it out). `unresolveReviewThread(threadId)` is the undo.
- `PullRequestReviewThread` exposes `viewerCanResolve`, `viewerCanUnresolve`, `viewerCanReply`, `isResolved`, `resolvedBy`.
- Permission (commenting docs): you can resolve a conversation "if you opened the pull request or if you have write access to the repository". Starting the thread is not enough. Observed: on `cli/cli` threads, this account (no write access) reads `viewerCanResolve: false` and `viewerCanReply: true`.
- Resolving is not part of a review, so the pending/submit unit doesn't cover it.

## 3. Which lines accept an inline comment

From the REST comment docs (the same model as GraphQL `line`/`side`): `line` is a line number in the file, not a diff position. "Use `LEFT` for deletions that appear in red. Use `RIGHT` for additions that appear in green or unchanged lines that appear in white and are shown for context." Lines must be in the PR's diff. The docs describe `line` only as a line "in the pull request diff" and don't name the error for other lines.

Offline rule for the diff the agent stored with `gh pr diff <n>` (the three-dot diff the Files tab shows):

1. Split on `diff --git `. Take the path from `+++ b/<path>`. For a deleted file (`+++ /dev/null`) take it from `--- a/<path>`. A pure rename or a binary file has no `+++` line at all: take `rename to <path>` or the `b/` half of the `diff --git` line. Paths with unusual characters arrive quoted (`"b/a b.txt"`); unquote them.
2. On `@@ -o[,c] +n[,c] @@` set old = o, new = n.
3. Inside a hunk: `+` gives a commentable `{side: RIGHT, line: new}`, then new++. `-` gives `{side: LEFT, line: old}`, then old++. A space (context) gives `{side: RIGHT, line: new}`, then old++ and new++. Skip `\ No newline at end of file`.
4. A file with no hunks (binary, pure rename, mode change) takes **file-level comments only**.
5. Placement: an anchor `path:line` goes inline when `(path, RIGHT, line)` is in the set. Otherwise it is downgraded to file level (the spec's rule), as long as the path is in the diff. A path that is not in the diff can't take a comment at all, so module and symbol placement must pick a changed file.
6. Keep comments single-line. Ranges would add the rule that start and end sit in one hunk, which is undocumented and not needed by the spec.

A throwaway version of this parser ran over PR #2's diff (76 file sections). Text files gave their hunks and commentable lines. The 3 binary files and the 43 pure renames (`mod/` to `mods/`) have no `+++` line, which is why step 1 needs the fallbacks.

Anchor comments to the commit the diff came from: pass that sha as `commitOID`. Read `headRefOid` before and after `gh pr diff`, and fetch again when they differ.

Not verified: GitHub's diff endpoint refuses very large diffs (406 is listed for "Get a pull request" with no reason given), and files GitHub doesn't render may refuse line comments. Large PRs need the manual test.

## 4. Thread ids and replies, read back

- Threads, comments and reviews have global node ids: `PRRT_…`, `PRRC_…`, `PRR_…`.
- Observed on `cli/cli` PR 15235: a bot started a thread, the author replied "fixed in ababd3d3a" after a later push. The thread kept its id, reads `isOutdated: true`, `isResolved: true` and `resolvedBy`, and the reply has `replyTo { databaseId }` pointing at the root comment. Each reply belongs to its own review (a different `pullRequestReview.id`).
- An outdated thread keeps `originalLine`. `line` can become null when the line is gone; show "outdated" instead of a line.
- Not verifiable without posting: whether the `thread.id` that `addPullRequestReviewThread` returns is still the id after submit. The sequence below reads the threads again after submit, so it doesn't rely on it.

## 5. `exec("gh", …)` from the mod

- d.ts: `exec(command, args?, {cwd, on, timeout})` "Runs a program with the user's real environment (HOME, PATH, auth)", 8 MiB output, 30 s timeout by default, 600 s at most. It resolves `{code, stdout, stderr}` and rejects only when the program can't start. **There is no stdin.** `writeTextFile` only writes under `~/.config/herdr-app` (SPIKE.md).
- `gh` is at `/opt/homebrew/bin/gh` on this machine. Probe `["gh", "/opt/homebrew/bin/gh", "/usr/local/bin/gh"]` with `--version`, as `ui/pipeline.js` does for d2.
- Failure shapes, observed in a shell:

| Case | exit | stdout | stderr |
|---|---|---|---|
| Not logged in (empty `GH_CONFIG_DIR`, no token) | 4 | empty | "To get started with GitHub CLI, please run:  gh auth login …" |
| REST 404 | 1 | the JSON error body | `gh: Not Found (HTTP 404)` |
| GraphQL error in one of two aliases | **1** | `{"data":{"ok":{…},"bad":null},"errors":[{type, path, message}]}` | `gh: <first message>` |
| Any other GraphQL error (here: introspection limit) | 1 | `{"errors":[…]}` | `gh: <message>` |

  So exit 4 means a toast "Sign in to GitHub: run gh auth login". Exit 1 means: parse stdout as JSON, show `errors[0].message` (or stderr without the `gh: ` prefix), and **still read `data`**, because the aliases before the failing one did happen.
- Variables go through a file, since there is no stdin: `writeTextFile(<appHome>/data/architect/gh/<pr>-<step>.json, JSON.stringify({query, variables}))`, then `gh api graphql --input <file>`. Verified read-only: a query with variables sent through `--input` returns data. Don't combine `--input` with `-f/-F` (those then go to the query string). Delete the file afterwards; the bodies hold the person's comments.

## 6. Own PR

- Docs ("Approving a pull request with required reviews"): "Pull request authors cannot approve their own pull requests."
- Detect it with `pullRequest { viewerDidAuthor }` (observed `true` on PR #1 and #2, which this account opened). `gh pr view --json` has no viewer field; comparing `author.login` with `viewer { login }` is the fallback.
- When true, the confirm offers **Comment only**, hiding Approve and Request changes. Request changes on your own PR isn't in the docs: manual test M7.

## Recommended call sequence

Shared: `gql(doc, vars)` writes `{query, variables}` to a file, runs `exec(gh, ["api", "graphql", "--input", file], {timeout: 60000})`, parses stdout, and treats `code !== 0` or a non-empty `errors` as failure while keeping `data`.

### 0. Before the confirm opens (read only)

```graphql
query Context($owner: String!, $repo: String!, $number: Int!) {
  viewer { login }
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $number) {
      id number url state isDraft headRefOid baseRefOid viewerDidAuthor
      author { login }
      reviews(states: [PENDING], first: 1) { nodes { id createdAt } }
    }
  }
}
```

- `viewerDidAuthor` decides which verdicts the confirm offers.
- If `headRefOid` differs from the sha stored with the inspection, say so in the confirm ("2 new commits since this inspection; comments are placed on the version you inspected") and keep the stored sha as `commitOID`.
- If a pending review exists and its id is in `.architect/inspect-<pr>.publishing` (written by us, see a.1), delete it and go on. Otherwise stop with "You have an unsubmitted review on this PR on GitHub. Submit or discard it there first." Never delete a pending review architect didn't create.
- If `state` is not OPEN, stop with a toast.
- Run the offline placement check from section 3 and downgrade what can't go inline, so the confirm shows the final placement.

### (a) Round 1: publish as one unit

1. Create the pending review. No `event`, so it stays PENDING.

   ```graphql
   mutation Start($input: AddPullRequestReviewInput!) {
     addPullRequestReview(input: $input) { pullRequestReview { id state } }
   }
   ```
   ```json
   { "input": { "pullRequestId": "PR_…", "commitOID": "<stored head sha>" } }
   ```

   Write the review id to `.architect/inspect-<pr>.publishing` straight away, for crash recovery in step 0.

2. Add every comment as a thread, all in one document: one alias and one variable per comment.

   ```graphql
   mutation Threads($t0: AddPullRequestReviewThreadInput!, $t1: AddPullRequestReviewThreadInput!) {
     t0: addPullRequestReviewThread(input: $t0) { thread { id path line subjectType } }
     t1: addPullRequestReviewThread(input: $t1) { thread { id path line subjectType } }
   }
   ```
   ```json
   {
     "t0": { "pullRequestReviewId": "PRR_…", "path": "alarm/moment/StatusMoment.kt", "subjectType": "FILE",
             "body": "Belongs in element, not alarm." },
     "t1": { "pullRequestReviewId": "PRR_…", "path": "alarm/listener/StatusListener.kt", "subjectType": "LINE",
             "line": 42, "side": "RIGHT", "body": "Retry branch is never reached…" }
   }
   ```

   GraphQL runs the aliases in order and doesn't stop at one that fails. Any `errors` entry fails the whole publish; its `path[0]` names the alias, so the toast can name the comment. Line comments also go through `addPullRequestReviewThread` (not `addPullRequestReview(threads:)`), so both kinds share one code path and each error points at one comment. For a very large review, send about 50 aliases per document.

3. Submit.

   ```graphql
   mutation Submit($input: SubmitPullRequestReviewInput!) {
     submitPullRequestReview(input: $input) { pullRequestReview { id state url submittedAt } }
   }
   ```
   ```json
   { "input": { "pullRequestReviewId": "PRR_…", "event": "COMMENT", "body": "<optional one-line summary, else leave out>" } }
   ```

4. Read back with (c), filtered to this review id, and write `inspect-<pr>.published.md` with those thread ids. Then delete `.publishing`.

Rollback:

```graphql
mutation Rollback($input: DeletePullRequestReviewInput!) {
  deletePullRequestReview(input: $input) { pullRequestReview { id state } }
}
```

| Fails at | Do |
|---|---|
| 0 | Nothing was written. Toast. |
| 1 | Nothing was written (no review id came back). Toast. |
| 2 | Rollback, then a toast that names the comment from `errors[0].path` with GitHub's message. Delete `.publishing` once the rollback succeeded. |
| 3 | Don't roll back yet: a timeout can hide a success. Read `node(id: "PRR_…") { ... on PullRequestReview { state url } }`. Still `PENDING`: roll back and toast. Anything else: it was published, go on with step 4. |
| the rollback itself | Toast "Publishing failed. An unsubmitted review is left on GitHub (only you can see it); the next publish removes it." `.publishing` lets step 0 clean it up. |
| 4 | The review is out. Toast "Published; couldn't read the threads back", and read again on the next open. |

### (b) Round 2: replies, resolving, verdict

1. Step 0, plus the read in (c), so the confirm knows `viewerCanResolve` and `viewerCanReply` per thread. Pre-tick "resolve" only where `viewerCanResolve` is true and the thread's first comment has `viewerDidAuthor: true`. Where GitHub says no, show the row unticked and disabled: "GitHub only lets the PR author or people with write access resolve threads."
2. With replies, new comments, or a verdict other than Comment: create a pending review (a.1), then add the replies in one document:

   ```graphql
   mutation Replies($r0: AddPullRequestReviewThreadReplyInput!) {
     r0: addPullRequestReviewThreadReply(input: $r0) { comment { id url } }
   }
   ```
   ```json
   { "r0": { "pullRequestReviewId": "PRR_…", "pullRequestReviewThreadId": "PRRT_…", "body": "Still in alarm/: only the class was renamed." } }
   ```

   Findings on new code go into the same pending review as threads (a.2). Then submit (a.3) with the chosen event. Rollback works as in round 1.
3. With no replies, no new comments and verdict Comment, post no review at all: an empty Comment review is noise, and the REST docs require a body for COMMENT. Only resolve.
4. Resolve **after** the submit succeeded, so a failed publish never leaves threads resolved:

   ```graphql
   mutation Resolve($a0: ResolveReviewThreadInput!, $a1: ResolveReviewThreadInput!) {
     a0: resolveReviewThread(input: $a0) { thread { id isResolved } }
     a1: resolveReviewThread(input: $a1) { thread { id isResolved } }
   }
   ```
   ```json
   { "a0": { "threadId": "PRRT_…" }, "a1": { "threadId": "PRRT_…" } }
   ```

   Resolving can't be part of the unit. A failure here doesn't undo the review: toast "Published. 1 thread couldn't be resolved: <message>" and keep that thread open in the tab so the person can retry. Resolving twice is harmless.

### (c) Reading threads back, with replies

```graphql
query Threads($owner: String!, $repo: String!, $number: Int!, $endCursor: String) {
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $number) {
      headRefOid
      author { login }
      reviewThreads(first: 100, after: $endCursor) {
        pageInfo { hasNextPage endCursor }
        nodes {
          id isResolved isOutdated subjectType path line originalLine diffSide
          viewerCanResolve viewerCanReply resolvedBy { login }
          comments(first: 100) {
            totalCount
            nodes {
              id databaseId url body createdAt viewerDidAuthor
              author { login }
              replyTo { id }
              pullRequestReview { id state }
              originalCommit { oid }
            }
          }
        }
      }
    }
  }
}
```

The read-only shape of this query was run against PR #1 and #2 (no threads there) and, with fewer fields, against `cli/cli`. Loop on `endCursor` until `hasNextPage` is false (with `--input` the cursor lives in the body, so `gh --paginate` doesn't help). A thread with more than 100 comments needs another query; rare, so show the first 100 and say so.

- **Published by this person**: a thread whose first comment has `viewerDidAuthor`. Match it to `published.md` by thread id. Threads the person started on github.com directly (no match) are listed under Published too (lead decision).
- **The author's reply**: later comments by `pullRequest.author.login`. Comments by others are shown as context.
- Skip comments whose review is `PENDING`; those are only ever the viewer's own unsubmitted work.
- Right after a round 1 submit, filter on `comments.nodes[0].pullRequestReview.id == <our review id>` to find the new thread ids.

The agent can run the same query in round 2; it only reads.

## Manual test (needs a person, a throwaway PR and a second GitHub account)

- M1. Round 1 with one file-level and one line comment on a changed line, verdict Comment, empty body: one review, both threads, the file comment at the file header.
- M2. The same with a line comment on a line outside every hunk: record GitHub's message; nothing is left on the PR and no pending review remains.
- M3. Stop the publish after step 1 (or fail step 2 with a bad path), then publish again: the orphan pending review is removed through `.publishing`.
- M4. A pending review made by hand on github.com: publish stops with the "unsubmitted review" message and leaves it alone.
- M5. The thread ids that `addPullRequestReviewThread` returns compared with the ids read back after submit.
- M6. Round 2: a reply in a pending review shows up inside the thread after submit, not as a loose comment; resolving after submit works.
- M7. Own PR: Approve and Request changes are refused (record both messages), Comment works.
- M8. A reviewer without write access sees `viewerCanResolve: false` on their own thread and the tab disables resolve.
- M9. Request changes with an empty body (GraphQL `body` is optional, REST says required). If refused, the confirm must ask for a summary line with Request changes.
- M10. All calls through the mod's `exec` in the Herdr app (GUI PATH, keychain login), including the not-logged-in toast.
- M11. A file comment on a deleted file, a renamed file and a binary file.
- M12. A large PR: `gh pr diff` past GitHub's diff limit, and a line comment on a file GitHub doesn't render.
