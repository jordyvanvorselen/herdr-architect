// The GitHub side of publishing as plain data: the gh invocations, the GraphQL they send, readers for what comes back,
// and the messages a person sees when something fails. Nothing here runs a process: the tab executes the steps.

export const GH_TIMEOUT_MS = 60000;
/** GraphQL documents with more aliases get split, as SPIKE-INSPECT.md advises for very large reviews. */
export const ALIASES_PER_CALL = 50;

export const CONTEXT_QUERY = `query Context($owner: String!, $repo: String!, $number: Int!) {
  viewer { login }
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $number) {
      id number url state isDraft headRefOid baseRefOid viewerDidAuthor
      author { login }
      reviews(states: [PENDING], first: 1) { nodes { id createdAt comments(first: 100) { totalCount nodes { body path } } } }
    }
  }
}`;

export const THREADS_QUERY = `query Threads($owner: String!, $repo: String!, $number: Int!, $endCursor: String) {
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
}`;

export const START_REVIEW_MUTATION = `mutation Start($input: AddPullRequestReviewInput!) {
  addPullRequestReview(input: $input) { pullRequestReview { id state } }
}`;

export const SUBMIT_REVIEW_MUTATION = `mutation Submit($input: SubmitPullRequestReviewInput!) {
  submitPullRequestReview(input: $input) { pullRequestReview { id state url submittedAt } }
}`;

export const REVIEW_STATE_QUERY = `query ReviewState($id: ID!) {
  node(id: $id) { ... on PullRequestReview { id state url submittedAt } }
}`;

export const DELETE_REVIEW_MUTATION = `mutation Rollback($input: DeletePullRequestReviewInput!) {
  deletePullRequestReview(input: $input) { pullRequestReview { id state } }
}`;

const ALIASED = Object.freeze({
  thread: { prefix: "t", operation: "Threads", type: "AddPullRequestReviewThreadInput", field: "addPullRequestReviewThread", made: "thread", selection: "thread { id path line subjectType comments(first: 1) { nodes { url } } }" },
  reply: { prefix: "r", operation: "Replies", type: "AddPullRequestReviewThreadReplyInput", field: "addPullRequestReviewThreadReply", made: "comment", selection: "comment { id url }" },
  resolve: { prefix: "a", operation: "Resolve", type: "ResolveReviewThreadInput", field: "resolveReviewThread", made: "thread", selection: "thread { id isResolved }" },
});

/**
 * One GraphQL document with an alias and a variable per input, numbered from `first` so an error's path names the item:
 * {query, variables}. `kind` is "thread", "reply" or "resolve".
 */
export function aliasedMutation(kind, inputs, first = 0) {
  const a = ALIASED[kind];
  const names = inputs.map((_, i) => a.prefix + (first + i));
  const params = names.map((n) => `$${n}: ${a.type}!`).join(", ");
  const body = names.map((n) => `  ${n}: ${a.field}(input: $${n}) { ${a.selection} }`).join("\n");
  return { query: `mutation ${a.operation}(${params}) {\n${body}\n}`, variables: Object.fromEntries(names.map((n, i) => [n, inputs[i]])) };
}

/** The global index an alias stands for ("t12" -> 12), or null. */
export function aliasIndex(alias) {
  const m = /^[a-z](\d+)$/.exec(String(alias ?? ""));
  return m ? +m[1] : null;
}

/** Splits a list into runs of at most `size`. */
export function chunk(list, size = ALIASES_PER_CALL) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

function joinPath(dir, name) {
  return dir ? String(dir).replace(/\/+$/, "") + "/" + name : name;
}

/**
 * A `gh api graphql` invocation. exec has no stdin, so the body goes through a file: the tab writes `input` as JSON to
 * `inputPath`, runs `gh <args>` in the worktree, and deletes the file afterwards (it holds the person's comments).
 * `read` names what the step takes from the response.
 */
export function graphqlStep({ name, label, query, variables, pr, dir = "", read }) {
  const inputPath = joinPath(dir, `${pr}-${name}.json`);
  return { kind: "gh", name, label, args: ["api", "graphql", "--input", inputPath], inputPath, input: { query, variables }, read, timeout: GH_TIMEOUT_MS };
}

/** `gh repo view` in the worktree: the repository the PR number belongs to, as gh resolves it for `gh pr diff` too. */
export function repoStep() {
  return { kind: "gh", name: "repo", label: "Finding the repository", args: ["repo", "view", "--json", "nameWithOwner,url"], inputPath: null, input: null, read: "nameWithOwner", timeout: GH_TIMEOUT_MS };
}

// ---- Reading what gh returns ----

const SIGNED_OUT = /gh auth login|not logged in|no oauth token|authentication required|To get started with GitHub CLI/i;
const EXPIRED = /bad credentials|HTTP 401|token.*(expired|revoked)/i;
const SAML = /SAML|single sign-on|SSO/i;
const RATE = /rate limit/i;
const OFFLINE = /error connecting|could not resolve host|dial tcp|no such host|network is unreachable|connection refused|TLS handshake|i\/o timeout|EOF$/im;
const NO_REPO = /not a git repository|none of the git remotes|no git remotes|Could not resolve to a Repository|HTTP 404/i;
const NO_PR = /Could not resolve to a PullRequest/i;
const NO_ACCESS = /Resource not accessible|HTTP 403|FORBIDDEN|must have (push|write|read) access|not authorized|permission/i;
const OWN_PR = /own pull request/i;
const LINE = /\bline\b|\bdiff\b|position|could not be resolved|outside|hunk|path/i;
/** Whether GitHub's message for a refused thread reads like "this line is not part of the diff" (its exact words are unverified). */
export function looksLikeLineRefusal(message) {
  return LINE.test(String(message ?? ""));
}

const PENDING_EXISTS = /pending review|one pending|already has a pending/i;

function messageOf(result, errors) {
  const first = errors.find((e) => e.message)?.message;
  if (first) return first;
  const text = String(result.stderr ?? "").trim() || String(result.stdout ?? "").trim();
  return text.split("\n").map((l) => l.replace(/^gh:\s*/, "").trim()).find(Boolean) ?? "";
}

/** The kind of failure behind a gh result, from its exit code and messages. Context-free: `failure()` turns it into words. */
export function classifyGhFailure({ spawnError = null, code = null, timedOut = false, message = "", errors = [] }) {
  if (spawnError) return "gh-missing";
  if (timedOut) return "timeout";
  if (code === 4 || SIGNED_OUT.test(message)) return "signed-out";
  const types = errors.map((e) => e.type ?? "");
  if (EXPIRED.test(message)) return "signed-out";
  if (SAML.test(message)) return "sso";
  if (RATE.test(message) || types.includes("RATE_LIMITED")) return "rate-limited";
  if (OFFLINE.test(message)) return "offline";
  if (NO_PR.test(message)) return "no-pr";
  if (types.includes("FORBIDDEN") || NO_ACCESS.test(message)) return OWN_PR.test(message) ? "own-pr-verdict" : "no-access";
  if (OWN_PR.test(message)) return "own-pr-verdict";
  if (PENDING_EXISTS.test(message)) return "pending-review";
  if (NO_REPO.test(message) || types.includes("NOT_FOUND")) return "no-repo";
  return "github";
}

/**
 * Reads an exec result ({code, stdout, stderr}, or {spawnError} when gh could not start, or {timedOut}) into
 * {ok, data, errors: [{message, type, alias, index}], message, failure: null|kind, timedOut}. On exit 1 gh still prints the
 * partial `data` of a GraphQL call next to `errors`; it is kept, because the aliases before a failing one did happen.
 */
export function readGh(result = {}) {
  const timedOut = !result.spawnError && (result.timedOut === true || result.code === null || result.code === undefined);
  let json = null;
  try { json = JSON.parse(String(result.stdout ?? "")); } catch { json = null; }
  const errors = (Array.isArray(json?.errors) ? json.errors : []).map((e) => {
    const alias = Array.isArray(e?.path) ? e.path[0] ?? null : null;
    return { message: String(e?.message ?? ""), type: e?.type ?? null, alias, index: aliasIndex(alias) };
  });
  const data = json && typeof json === "object" ? (json.data !== undefined || json.errors ? json.data ?? null : json) : null;
  const ok = !result.spawnError && !timedOut && result.code === 0 && errors.length === 0;
  const message = result.spawnError ? String(result.spawnError) : messageOf(result, errors);
  const failure = ok ? null : classifyGhFailure({ spawnError: result.spawnError, code: result.code, timedOut, message, errors });
  return { ok, data, errors, message, failure, timedOut };
}

/** {owner, name, nameWithOwner, url} from `gh repo view --json nameWithOwner,url`. */
export function readRepo(read) {
  const nwo = String(read.data?.nameWithOwner ?? "");
  const [owner, name] = nwo.split("/");
  return owner && name ? { owner, name, nameWithOwner: nwo, url: read.data?.url ?? null } : null;
}

/**
 * The facts the confirm needs, from CONTEXT_QUERY: {viewer, pr: {id, number, url, state, isDraft, headRefOid, baseRefOid,
 * viewerDidAuthor, author}, pending: {id, createdAt, comments: [{body, path}], commentCount}|null}. Null when the PR is not there.
 */
export function readContext(read) {
  const pr = read.data?.repository?.pullRequest;
  if (!pr) return null;
  return {
    viewer: read.data?.viewer?.login ?? null,
    pr: {
      id: pr.id, number: pr.number, url: pr.url ?? null, state: pr.state ?? "OPEN", isDraft: !!pr.isDraft,
      headRefOid: pr.headRefOid ?? null, baseRefOid: pr.baseRefOid ?? null, viewerDidAuthor: !!pr.viewerDidAuthor, author: pr.author?.login ?? null,
    },
    pending: pr.reviews?.nodes?.[0] ? readPending(pr.reviews.nodes[0]) : null,
  };
}

function readPending(r) {
  const nodes = r.comments?.nodes;
  const comments = Array.isArray(nodes) ? nodes.map((c) => ({ body: c?.body ?? "", path: c?.path ?? null })) : null;
  return { id: r.id, createdAt: r.createdAt ?? null, comments, commentCount: r.comments?.totalCount ?? comments?.length ?? null };
}

function readComment(c) {
  return {
    id: c.id, url: c.url ?? null, body: c.body ?? "", createdAt: c.createdAt ?? null, viewerDidAuthor: !!c.viewerDidAuthor,
    author: c.author?.login ?? null, replyTo: c.replyTo?.id ?? null, reviewId: c.pullRequestReview?.id ?? null,
    reviewState: c.pullRequestReview?.state ?? null, commit: c.originalCommit?.oid ?? null,
  };
}

/**
 * One review thread as the tab uses it. `comments` skips the viewer's own unsubmitted (PENDING) comments; `startedByViewer`
 * and `reviewId` come from the first comment, `truncated` says there were more than the 100 comments read.
 */
export function normalizeThread(t) {
  const all = (t.comments?.nodes ?? []).map(readComment);
  const first = all[0] ?? null;
  return {
    id: t.id, isResolved: !!t.isResolved, isOutdated: !!t.isOutdated, subjectType: t.subjectType ?? "LINE", path: t.path ?? null,
    line: t.line ?? null, originalLine: t.originalLine ?? null, side: t.diffSide ?? null,
    viewerCanResolve: !!t.viewerCanResolve, viewerCanReply: !!t.viewerCanReply, resolvedBy: t.resolvedBy?.login ?? null,
    startedByViewer: !!first?.viewerDidAuthor, startedBy: first?.author ?? null, reviewId: first?.reviewId ?? null, url: first?.url ?? null,
    comments: all.filter((c) => c.reviewState !== "PENDING"),
    truncated: (t.comments?.totalCount ?? all.length) > all.length,
  };
}

/** One page of THREADS_QUERY: {threads, hasNextPage, endCursor, author, headRefOid}. */
export function readThreadsPage(read) {
  const pr = read.data?.repository?.pullRequest;
  const page = pr?.reviewThreads;
  return {
    threads: (page?.nodes ?? []).filter(Boolean).map(normalizeThread),
    hasNextPage: !!page?.pageInfo?.hasNextPage,
    endCursor: page?.pageInfo?.endCursor ?? null,
    author: pr?.author?.login ?? null,
    headRefOid: pr?.headRefOid ?? null,
  };
}

/** The new pending review's id, or null. */
export function readStartedReview(read) {
  return read.data?.addPullRequestReview?.pullRequestReview?.id ?? null;
}

/** {id, state, url} of a submitted review, or null. */
export function readSubmittedReview(read) {
  const r = read.data?.submitPullRequestReview?.pullRequestReview;
  return r ? { id: r.id, state: r.state, url: r.url ?? null } : null;
}

/**
 * Whether GitHub answered that a node (a review read or deleted by id) doesn't exist: a positive answer, unlike a failure
 * to ask. `read` is readGh's result.
 */
export function saysNodeIsGone(read) {
  if (read.ok) return !read.data?.node;
  return read.errors.some((e) => e.type === "NOT_FOUND") || /could not resolve to a node/i.test(read.message);
}

/** {id, state, url} of a review read by id; null when GitHub no longer has it. */
export function readReviewState(read) {
  const r = read.data?.node;
  return r && r.state ? { id: r.id, state: r.state, url: r.url ?? null } : null;
}

/**
 * The per-alias outcome of an aliased mutation: {done: Map(index -> payload), failed: [{index, message, kind, refusedSilently}]}.
 * An alias whose payload is null without an error of its own failed too (GraphQL stops filling payloads after some errors),
 * and so did one whose payload holds no thread or comment: `refusedSilently`, with no message, as GitHub gave none.
 */
export function readAliased(read, kind, first, count) {
  const a = ALIASED[kind];
  const done = new Map();
  const failed = [];
  for (let i = first; i < first + count; i++) {
    const payload = read.data?.[a.prefix + i] ?? null;
    const error = read.errors.find((e) => e.index === i);
    if (payload?.[a.made] && !error) done.set(i, payload);
    else if (payload && !error) failed.push({ index: i, message: null, kind: "github", refusedSilently: true });
    else {
      const message = error?.message ?? (read.errors[0]?.message || read.message || "GitHub gave no answer for it");
      failed.push({ index: i, message, kind: classifyGhFailure({ message, errors: error ? [error] : [] }) });
    }
  }
  return { done, failed };
}

// ---- Words for the person ----

function prName(ctx) {
  return ctx.pr ? `PR #${ctx.pr}` : "this pull request";
}

function PrName(ctx) {
  return ctx.pr ? `PR #${ctx.pr}` : "The pull request";
}

function repoName(ctx) {
  return ctx.repo ? ctx.repo : "this repository";
}

function said(ctx) {
  return ctx.detail ? ` GitHub said: "${ctx.detail}".` : "";
}

const FAILURES = Object.freeze({
  "gh-missing": () => ({ title: "GitHub CLI not found", message: "Publishing goes through the GitHub CLI with your own login. Install it (brew install gh), run gh auth login once, then press Publish again.", command: "brew install gh" }),
  "signed-out": () => ({ title: "Sign in to GitHub", message: "The GitHub CLI isn't signed in, or its login expired. Run gh auth login in a terminal, then press Publish again.", command: "gh auth login" }),
  sso: (ctx) => ({ title: "Authorize the GitHub CLI for your organization", message: `${repoName(ctx)} needs single sign-on. Run gh auth refresh, approve the organization in the browser, then press Publish again.${said(ctx)}`, command: "gh auth refresh" }),
  "no-repo": (ctx) => ({ title: "No GitHub repository here", message: `The GitHub CLI can't find the repository of ${prName(ctx)} from this worktree. Check that its remote points at GitHub (git remote -v), or run gh repo set-default, then press Publish again.${said(ctx)}`, command: "gh repo set-default" }),
  "no-pr": (ctx) => ({ title: `${PrName(ctx)} not found`, message: `${PrName(ctx)} isn't in ${repoName(ctx)}. If it lives in another repository (a fork, say), run gh repo set-default in this worktree and press Publish again.`, command: "gh repo set-default" }),
  "no-access": (ctx) => ({ title: "No access to review", message: `Your GitHub account can't review ${prName(ctx)} in ${repoName(ctx)}. Check gh auth status shows the right account, or ask for access, then press Publish again.${said(ctx)}`, command: "gh auth status" }),
  "rate-limited": () => ({ title: "GitHub asks to slow down", message: "GitHub's rate limit for your account is used up for now. Wait a few minutes and press Publish again; nothing was lost." }),
  offline: () => ({ title: "Can't reach GitHub", message: "Check your connection and press Publish again; nothing was lost." }),
  timeout: () => ({ title: "GitHub didn't answer", message: "GitHub took longer than a minute to answer. Press Publish again in a moment; nothing was lost." }),
  "pr-closed": (ctx) => ({ title: `${PrName(ctx)} is closed`, message: `${PrName(ctx)} was closed, so a review would reach no one. Reopen it on GitHub if it still needs your review.`, url: ctx.url ?? null }),
  "pr-merged": (ctx) => ({ title: `${PrName(ctx)} is already merged`, message: `${PrName(ctx)} was merged before this review went out. Raise what still matters in a new issue or a follow-up PR.`, url: ctx.url ?? null }),
  "head-moved": (ctx) => ({ title: "The PR changed since this inspection", message: `${PrName(ctx)} has new commits since this inspection${ctx.inspected && ctx.current ? ` (inspected ${ctx.inspected}, now ${ctx.current})` : ""}. Run /inspect ${ctx.pr ?? "<pr>"} again so the comments land on the current code.` }),
  "no-diff": (ctx) => ({ title: "The stored diff is missing", message: `Placing comments needs the PR's diff next to the inspection. Ask the agent to run gh pr diff ${ctx.pr ?? "<pr>"} > .architect/inspect-${ctx.pr ?? "<pr>"}.diff, then press Publish again.`, command: ctx.pr ? `gh pr diff ${ctx.pr} > .architect/inspect-${ctx.pr}.diff` : null }),
  "line-not-in-diff": (ctx) => ({ title: "A comment's line is not in the diff", message: `GitHub refused ${ctx.comment ?? "a comment"}: it doesn't show that line in the PR's diff (the code moved on, or the file is too large). Nothing was posted. Move the comment to its file, or run /inspect ${ctx.pr ?? "<pr>"} again to refresh the diff.${said(ctx)}` }),
  "pending-review": (ctx) => ({ title: "You have an unsubmitted review on GitHub", message: `You started a review on ${prName(ctx)} on github.com that isn't submitted yet. GitHub allows one at a time: submit or discard it there, then press Publish again. Architect leaves it alone.`, url: ctx.url ?? null }),
  "own-pr-verdict": () => ({ title: "Not on your own pull request", message: "GitHub doesn't let the author approve or request changes on their own pull request. Choose Comment and publish again." }),
  "reply-refused": (ctx) => ({ title: "Can't reply in that thread", message: `GitHub doesn't let you reply in the thread of ${ctx.comment ?? "a published comment"} (it may be locked or gone). Withdraw the follow-up, or reply on GitHub.${said(ctx)}`, url: ctx.url ?? null }),
  "no-thread": (ctx) => ({ title: "A published comment has no thread", message: `${ctx.comment ?? "A published comment"} has no thread on GitHub, so there is nowhere to reply. Ask the agent to add its "- thread:" line from .architect/inspect-${ctx.pr ?? "<pr>"}.published.md, or withdraw the follow-up.` }),
  "nowhere": (ctx) => ({ title: "A comment has nowhere to land", message: `${ctx.comment ?? "A comment"} names no file this PR changes. Pick a file in the comment popup.` }),
  "needs-summary": () => ({ title: "Say what to change", message: "Request changes needs a comment or a summary line saying what to change. Add one, or choose Comment." }),
  "already-published": (ctx) => ({ title: "Your last publish did go out", message: `The review architect started earlier on ${prName(ctx)} was posted, but Herdr closed before it was recorded. Publishing again would post the same comments twice. Record it to bring the tab up to date.`, url: ctx.url ?? null }),
  "marker-failed": (ctx) => ({ title: "Couldn't start publishing safely", message: `Architect couldn't write ${ctx.path ?? "its in-progress note"}${ctx.detail ? ` (${ctx.detail})` : ""}, which lets it recover if Herdr closes mid-publish. ${ctx.started === false ? "Nothing was started on GitHub" : "The review was taken back; nothing was posted"}. Check that the .architect folder can be written, then press Publish again.` }),
  "marker-unread": (ctx) => ({ title: "Couldn't check your earlier publish", message: `A publish of ${prName(ctx)} didn't finish earlier, and GitHub couldn't say whether its review went out${ctx.detail ? ` (${ctx.detail.replace(/\.$/, "")})` : ""}. Publishing without knowing could post the same comments twice, so nothing was posted. Press Publish again in a moment.`, url: ctx.url ?? null }),
  "publish-running": (ctx) => ({ title: "A publish is already running for this pull request", message: `Another tab or window is publishing a review of ${prName(ctx)} right now, so nothing was posted from here. Wait for it to finish, then press Publish again if anything is left. If Herdr closed during that publish, this clears by itself within ${ctx.minutes ?? 3} minutes.` }),
  "publish-changed": (ctx) => ({ title: "Another publish changed things meanwhile", message: `A publish of ${prName(ctx)} started or ended elsewhere while this confirm was open, so nothing was posted. Press Publish again to see where things stand.` }),
  "record-damaged": (ctx) => ({ title: "The published record looks cut off", message: `${ctx.path ?? "The published record"} doesn't end the way the Inspection tab writes it, so rewriting it could lose earlier rounds. Nothing was posted and the file is left as it is${ctx.backup ? `; a copy is kept at ${ctx.backup}` : ""}. Restore it (from that copy, git or your editor's history), or delete it to start the record over, then press Publish again.` }),
  "rollback-left": (ctx) => ({ title: "Publishing failed", message: `${ctx.cause ?? "Something failed."} The unsubmitted review on ${prName(ctx)} now also holds a comment that Architect didn't write (added on github.com), so it was left alone. Submit or discard it there, then press Publish again.`, url: ctx.url ?? null }),
  "inspection-changed": () => ({ title: "The inspection changed", message: "The inspection changed while this was open. Review it again." }),
  "rollback-failed": (ctx) => ({ title: "Publishing failed", message: ctx.markerKept
    ? `${ctx.cause ?? "Something failed."} An unsubmitted review is left on GitHub; only you can see it, and the next publish removes it.`
    : `${ctx.cause ?? "Something failed."} An unsubmitted review is left on GitHub; only you can see it. Open ${prName(ctx)}, go to Files changed and discard the pending review (Review changes, then Cancel review), then press Publish again.`, url: ctx.url ?? null }),
  "submit-unknown": (ctx) => ({ title: "Not sure the review went out", message: `GitHub didn't confirm the review and couldn't be asked again. Open ${prName(ctx)} on GitHub to look; pressing Publish again cleans up if it didn't go out.`, url: ctx.url ?? null }),
  unreachable: (ctx) => ({ title: `Can't reach ${ctx.machine ?? "the other machine"}`, message: `The inspection is on ${ctx.machine ?? "another machine"}, and Herdr can't reach it${ctx.detail ? ` (${ctx.detail.replace(/\.$/, "")})` : ""}. Nothing was posted. Check it under Settings > Machines, then press Publish again.` }),
  "connection-lost": (ctx) => ({ title: `Lost the connection to ${ctx.machine ?? "the other machine"}`, message: `The connection went while publishing, so it isn't certain what reached ${prName(ctx)}. Press Publish again when ${ctx.machine ?? "the machine"} is back: architect first checks what went out, so nothing is posted twice.`, url: ctx.url ?? null }),
  github: (ctx) => ({ title: "GitHub refused", message: `${ctx.detail ? ctx.detail.replace(/\.?$/, ".") : "GitHub returned an error."} Nothing was posted; press Publish again, or check ${prName(ctx)} on GitHub.`, url: ctx.url ?? null }),
});

/** The kinds `failure()` knows, so tests can check each has words. */
export const FAILURE_KINDS = Object.freeze(Object.keys(FAILURES));

/**
 * A failure in words: {kind, title, message, command?, url?}. Every message says what to do next. `ctx`: {pr, repo, url,
 * detail (GitHub's own message), comment (which comment, in words), inspected, current, cause}.
 */
export function failure(kind, ctx = {}) {
  const make = FAILURES[kind] ?? FAILURES.github;
  const out = make(ctx);
  return { kind: FAILURES[kind] ? kind : "github", title: out.title, message: out.message, command: out.command ?? null, url: out.url ?? null, detail: ctx.detail ?? null };
}
