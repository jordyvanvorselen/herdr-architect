// Publishing an inspection as one GitHub review, as pure data: the confirm the person sees, and a step machine the tab
// executes (gh calls, the marker and the published record). Follows the call sequences of docs/internal/SPIKE-INSPECT.md.
// Nothing here spawns a process or touches a file.

import { findingDecision, threadDecision, reviewVerdict, REVIEW_VERDICTS } from "./session.js";
import { findingPlacement, commentPlacement, objectAnchor } from "./inspection.js";
import { describePlacement, formatAnchor } from "./placement.js";
import {
  CONTEXT_QUERY, THREADS_QUERY, START_REVIEW_MUTATION, SUBMIT_REVIEW_MUTATION, REVIEW_STATE_QUERY, DELETE_REVIEW_MUTATION,
  ALIASES_PER_CALL, aliasedMutation, graphqlStep, repoStep, readGh, readRepo, readContext, readThreadsPage,
  readStartedReview, readSubmittedReview, readReviewState, readAliased, looksLikeLineRefusal, saysNodeIsGone, failure,
} from "./github.js";
import { formatPublishingMarker, formatPublishedRecord, nextEntryId, parsePublishingMarker, markerIsFresh, PUBLISH_LEASE_MS } from "./published-record.js";

export const VERDICT_LABELS = Object.freeze({ approve: "Approve", comment: "Comment", "request-changes": "Request changes" });
const GRAPHQL_EVENTS = Object.freeze({ approve: "APPROVE", comment: "COMMENT", "request-changes": "REQUEST_CHANGES" });
const SHA = /^[0-9a-f]{40}$/i;

function plural(n, one, many = one + "s") {
  return `${n} ${n === 1 ? one : many}`;
}

function short(sha) {
  return sha ? String(sha).slice(0, 7) : "?";
}

function firstLine(text, max = 72) {
  const line = String(text ?? "").trim().split("\n")[0];
  return line.length > max ? line.slice(0, max - 1).trimEnd() + "…" : line;
}

// ---- What will be posted ----

/** GitHub takes single-line comments only in this design (SPIKE-INSPECT.md 3.6): a range lands on its last line. */
function singleLine(placement) {
  if (!placement || placement.kind !== "line" || !placement.startLine) return placement;
  return { ...placement, startLine: null, range: `${placement.startLine}-${placement.line}` };
}

function symbolName(symbol) {
  return String(symbol).split(/[.#]/).pop();
}

/**
 * The text exactly as GitHub gets it. An AI finding about a symbol whose declaration is not in the diff lands file-level, so
 * its text names the symbol first, unless it already does. The person's own text (`author: "yours"`, which includes an AI
 * finding they edited) goes out byte for byte as typed: the confirm and the comment popup say where it lands instead.
 */
export function postedBody(text, placement, { author = "AI" } = {}) {
  if (author !== "AI") return String(text ?? "");
  const body = String(text ?? "").trim();
  if (placement?.kind !== "file" || !placement.symbol) return body;
  const name = symbolName(placement.symbol);
  return body.includes(name) ? body : `About ` + "`" + name + "`" + `:\n\n${body}`;
}

function landing(placement) {
  const where = describePlacement(placement);
  return placement.range ? `${where} (of lines ${placement.range})` : where;
}

/** Why a comment goes on its file instead of a line, in words for the confirm ("Lands on the file: …"); null when it doesn't. */
export function downgradeNote(placement) {
  return placement?.downgraded && placement.reason ? `Lands on the file: ${placement.reason}` : null;
}

function placementText(p) {
  if (!p?.path) return null;
  return formatAnchor({ level: p.kind, path: p.path, symbol: p.kind === "file" ? p.symbol : null, line: p.kind === "line" ? p.line : null, startLine: null, side: p.side });
}

function describeTargetObject(target = {}) {
  if (target.object) return target.label ? `${target.label} (${target.object})` : target.object;
  if (target.view) return `view ${target.view}`;
  return "the PR as a whole";
}

/**
 * Every new comment that will be posted, in the order it is posted: kept findings first (in file order), then the person's
 * own. Each is {key, source: "finding"|"comment", id, author: "AI"|"yours", edited, target, object, anchor, text, body,
 * placement, where}. `body` is what GitHub gets; `placement` is single-line and says whether it was downgraded and why.
 */
export function plannedComments(inspection, diff, session) {
  const out = [];
  for (const finding of inspection.findings) {
    const decision = findingDecision(session, finding);
    if (decision.state !== "kept") continue;
    const placement = singleLine(findingPlacement(inspection, diff, finding));
    const anchor = finding.anchor ?? (finding.object ? objectAnchor(inspection, finding.object) : null);
    out.push({
      key: finding.id, source: "finding", id: finding.id, author: "AI", edited: decision.edited,
      target: `${finding.id}: ${finding.title}`, object: finding.object, anchor: anchor?.text ?? (anchor ? formatAnchor(anchor) : null),
      text: decision.text, body: postedBody(decision.text, placement, { author: decision.edited ? "yours" : "AI" }), placement, where: landing(placement), note: downgradeNote(placement),
    });
  }
  for (const c of session.comments) {
    if (!String(c.text ?? "").trim()) continue;
    const objectId = c.target?.object ?? null;
    const resolved = c.placement ?? commentPlacement(inspection, diff, { objectId, viewId: c.target?.view ?? null });
    const placement = singleLine(resolved);
    const anchor = objectId ? objectAnchor(inspection, objectId, c.target?.view ?? null) : null;
    out.push({
      key: `comment:${c.id}`, source: "comment", id: c.id, author: "yours", edited: false,
      target: describeTargetObject(c.target), object: objectId, anchor: anchor ? (anchor.level === "module" && objectId ? `module ${objectId}` : anchor.text ?? formatAnchor(anchor)) : null,
      text: String(c.text).trim(), body: postedBody(c.text, placement, { author: "yours" }), placement, where: landing(placement), note: downgradeNote(placement),
    });
  }
  return out;
}

/** The input of addPullRequestReviewThread for one planned comment. */
export function threadInput(comment, reviewId) {
  const p = comment.placement;
  const input = { pullRequestReviewId: reviewId, path: p.path, body: comment.body };
  if (p.kind === "line") return { ...input, subjectType: "LINE", line: p.line, side: p.side ?? "RIGHT" };
  return { ...input, subjectType: "FILE" };
}

function threadById(threads, id) {
  return id ? (threads ?? []).find((t) => t.id === id) ?? null : null;
}

/** Follow-ups: {publishedId, target, thread, text, body}, plus a blocker when GitHub can't take one. */
function plannedReplies(inspection, session, threads, ctx) {
  const replies = [], blockers = [];
  for (const c of inspection.published) {
    const d = threadDecision(session, c);
    if (d.action !== "follow-up" || !d.text) continue;
    const label = `the follow-up on ${c.id} (${c.target})`;
    const gh = threadById(threads, c.thread);
    if (!c.thread) blockers.push(failure("no-thread", { ...ctx, comment: `${c.id} (${c.target})` }));
    else if (threads && !gh) blockers.push(failure("reply-refused", { ...ctx, comment: label, detail: "the thread is no longer on the pull request" }));
    else if (gh && !gh.viewerCanReply) blockers.push(failure("reply-refused", { ...ctx, comment: label, url: gh.url ?? ctx.url }));
    replies.push({ publishedId: c.id, target: c.target, thread: c.thread, text: d.text, body: d.text });
  }
  return { replies, blockers };
}

/**
 * A long text folded for the confirm: the first `lines` lines (a very long line counts as several) and, in words, how
 * much is hidden: {lines: [string], more: "12 more lines" | "1400 more characters" | null}. Short texts show whole.
 */
export function foldText(text, { lines = 8, width = 90 } = {}) {
  const all = String(text ?? "").replace(/\r\n?/g, "\n").replace(/^\n+|\s+$/g, "").split("\n");
  const height = (l) => Math.max(1, Math.ceil(l.length / width));
  if (all.reduce((n, l) => n + height(l), 0) <= lines + 2) return { lines: all, more: null };
  const shown = [];
  let used = 0;
  for (const l of all) {
    if (used + height(l) > lines) break;
    shown.push(l);
    used += height(l);
  }
  const hiddenLines = all.length - shown.length;
  if (shown.length) return { lines: shown, more: plural(hiddenLines, "more line") };
  const cut = all[0].slice(0, lines * width).trimEnd();
  const hiddenChars = all.join("\n").length - cut.length;
  return { lines: [cut + "…"], more: all.length > 1 ? `${plural(all.length - 1, "more line")} and the rest of this one` : plural(hiddenChars, "more character") };
}

function sameText(a, b) {
  return normalizeBody(a) === normalizeBody(b);
}

/** Entries of the published record from this round: already on GitHub, so never posted again. */
function postedThisRound(record, round) {
  return (record?.entries ?? []).filter((e) => e.round === round);
}

/**
 * Whether a pending review holds only what architect's marker says it was posting. Only then may it be removed as an
 * unfinished publish: a comment the person added to it on github.com would be lost with it.
 */
export function onlyMarkersComments(pending, marker) {
  if (!pending || !Array.isArray(pending.comments)) return false;
  if ((pending.commentCount ?? pending.comments.length) > pending.comments.length) return false;
  const ours = [...(marker?.comments ?? []), ...(marker?.replies ?? [])].map((c) => normalizeBody(c.body ?? c.text));
  for (const c of pending.comments) {
    const i = ours.indexOf(normalizeBody(c.body));
    if (i < 0) return false;
    ours.splice(i, 1);
  }
  return true;
}

/**
 * Whether a pending review found on GitHub is what an earlier, unfinished publish (its marker) left there, so it may be
 * removed: the review the marker names holding only the marker's comments, or (a run that stopped before it could note the
 * review's id) an empty review created after that run last wrote its marker.
 */
export function leftoverOfMarker(pending, marker) {
  if (!pending?.id || !marker) return false;
  if (marker.reviewId === pending.id) return onlyMarkersComments(pending, marker);
  return startedByThisRun(pending, marker.at ?? marker.startedAt);
}

/**
 * What a confirm commits to: the outcome, verdict, summary, commit, and every comment, reply and ticked resolve with its
 * text and place. Publish compares the fingerprint of the confirm the person saw with a fresh one and refuses on any change.
 */
export function confirmFingerprint(model) {
  if (!model) return null;
  return JSON.stringify({
    outcome: model.outcome, verdict: model.verdict, summary: model.summary?.text ?? "", commit: model.commit ?? null, cleanup: model.cleanup ?? null,
    comments: model.comments.map((c) => [c.key, c.body, c.placement?.path ?? null, c.placement?.kind ?? null, c.placement?.line ?? null, c.placement?.side ?? null]),
    replies: model.replies.map((r) => [r.publishedId, r.thread, r.body]),
    resolves: model.resolves.filter((r) => r.ticked).map((r) => [r.publishedId, r.thread]),
  });
}

const RESOLVE_REFUSED = "GitHub only lets the PR author or people with write access resolve threads.";

/**
 * Rows for the threads the person settled (Accept, Let it go, fixed as stated): {publishedId, target, verdict, thread, action,
 * ticked, disabled, reason}. Ticked only where GitHub allows it and the person started the thread; the rest show disabled,
 * with the reason. Threads others started are never resolved.
 */
export function resolveRows(inspection, session, threads) {
  const rows = [];
  for (const c of inspection.published) {
    const d = threadDecision(session, c);
    const fixed = c.verdict?.verdict === "fixed as stated";
    if (d.done || d.action === "follow-up" || !(d.settled || fixed || d.action)) continue;
    const reason = resolveRefusal(c, threads);
    rows.push({ publishedId: c.id, target: c.target, verdict: c.verdict?.verdict ?? null, thread: c.thread, action: d.action ?? (fixed ? "fixed" : null), ticked: !reason && d.resolve, disabled: !!reason, reason });
  }
  return rows;
}

/**
 * Why the person can't resolve a published comment's thread from here, in words, or null when they can. `threads` is what
 * GitHub said (null when it couldn't be read); the tab passes `{unread: true}` before anything was read, so only what the
 * inspection itself shows (no thread id) counts then.
 */
export function resolveRefusal(c, threads, { unread = false } = {}) {
  if (!c.thread) return "No thread id is recorded for this comment.";
  if (!threads) return unread ? null : "The threads couldn't be read from GitHub.";
  const gh = threadById(threads, c.thread);
  if (!gh) return "This thread is no longer on the pull request.";
  if (gh.isResolved) return gh.resolvedBy ? `Already resolved on GitHub by ${gh.resolvedBy}.` : "Already resolved on GitHub.";
  if (!gh.startedByViewer) return `Started by ${gh.startedBy ?? "someone else"}: only threads you started are resolved here.`;
  if (!gh.viewerCanResolve) return RESOLVE_REFUSED;
  return null;
}

/** The verdicts on offer: [{value, label, enabled, reason}]. On their own PR the author gets Comment only. */
export function verdictOptions(facts) {
  const own = !!facts?.pr?.viewerDidAuthor;
  return REVIEW_VERDICTS.map((value) => {
    const enabled = !own || value === "comment";
    return { value, label: VERDICT_LABELS[value], enabled, reason: enabled ? null : "You opened this pull request: GitHub doesn't let authors approve or request changes on their own." };
  });
}

/**
 * Which commit the comments go on: the one inspected, as SPIKE-INSPECT.md advises, so placement matches the stored diff.
 * {commit, warning, blocker}: an abbreviated inspected sha that differs from the head can't be sent, so that one blocks.
 */
export function reviewCommit(inspection, facts, ctx = {}) {
  const head = facts?.pr?.headRefOid ?? null;
  const inspected = inspection.commit ?? null;
  if (!inspected) {
    return { commit: head, warning: head ? { kind: "no-commit", message: `The inspection doesn't say which commit it was written for, so the comments go on the PR's current head (${short(head)}). Add "commit <sha>" to its header line to pin them.` } : null, blocker: null };
  }
  if (!head || head.toLowerCase().startsWith(inspected.toLowerCase())) return { commit: head ?? (SHA.test(inspected) ? inspected : null), warning: null, blocker: null };
  if (SHA.test(inspected)) {
    return { commit: inspected.toLowerCase(), warning: { kind: "head-moved", message: `The PR has new commits since this inspection (${short(inspected)} → ${short(head)}). Comments are placed on the version you inspected.` }, blocker: null };
  }
  return { commit: null, warning: null, blocker: failure("head-moved", { ...ctx, inspected: short(inspected), current: short(head) }) };
}

/**
 * The publish confirm, as data. Inputs: the parsed inspection, the parsed stored diff, the inspection session, and what
 * preparePublish read from GitHub (`facts`, `threads`, the leftover `marker` and `markerReview`, the state of its review).
 * `summary` is the optional one-line review body.
 *
 * Returns {pr, repo, url, round, title, outcome: "review"|"resolve-only"|"nothing"|"recover"|"blocked", blockers, warnings,
 * verdicts, verdict, comments, replies, resolves, summary, commit, cleanup, counts, heading, note, button: {label, enabled}}.
 */
export function confirmModel({ inspection, diff, session, facts = null, threads = null, marker = null, markerReview = null, summary = "", record = null, recordDamaged = false, backup = null }) {
  const pr = facts?.pr?.number ?? inspection.pr ?? null;
  const repo = facts?.repo?.nameWithOwner ?? null;
  const url = facts?.pr?.url ?? null;
  const ctx = { pr, repo, url };
  const round = Math.max(session.round ?? 1, inspection.round ?? 1);
  const round2 = inspection.published.length > 0;
  const blockers = [], warnings = [];

  const state = facts?.pr?.state;
  if (state === "CLOSED") blockers.push(failure("pr-closed", ctx));
  if (state === "MERGED") blockers.push(failure("pr-merged", ctx));

  let cleanup = null;
  const pending = facts?.pending ?? null;
  if (pending && leftoverOfMarker(pending, marker)) cleanup = pending.id;
  else if (pending) blockers.push(failure("pending-review", ctx));
  // While a marker names a review, publishing waits until GitHub has said what became of it: unread could mean it went out.
  if (marker?.reviewId && pending?.id !== marker.reviewId && !markerReview) blockers.push(failure("marker-unread", ctx));
  const recover = !!(marker && !pending && markerReview && !["PENDING", "GONE"].includes(markerReview.state));

  const hasDiff = !!diff?.files?.length;
  const earlier = postedThisRound(record, round);
  const planned = plannedComments(inspection, diff, session);
  const comments = planned.filter((c) => !earlier.some((e) => e.kind === "comment" && sameText(e.text, c.body) && (!e.placement || !c.placement?.path || e.placement.includes(c.placement.path))));
  const alreadyPosted = planned.filter((c) => !comments.includes(c)).map((c) => ({ source: c.source, id: c.id }));
  if (comments.length < planned.length) {
    const n = planned.length - comments.length;
    warnings.push({ kind: "already-posted", message: `${plural(n, "comment is", "comments are")} already on GitHub from round ${round} (see the published record), so ${n === 1 ? "it isn't" : "they aren't"} posted again.` });
  }
  if (comments.length && !hasDiff) blockers.push(failure("no-diff", ctx));
  else for (const c of comments) if (!c.placement?.path) blockers.push(failure("nowhere", { ...ctx, comment: `"${firstLine(c.text, 40)}"` }));
  const downgraded = comments.filter((c) => c.placement?.downgraded);
  if (downgraded.length) warnings.push({ kind: "downgraded", message: `${plural(downgraded.length, "comment goes", "comments go")} on the file instead of a line: ${downgraded.map((c) => c.placement.reason).filter(Boolean).join("; ")}.` });
  const guessed = comments.filter((c) => c.placement?.guessed);
  if (guessed.length) warnings.push({ kind: "guessed", message: `${plural(guessed.length, "comment has", "comments have")} no anchor of ${guessed.length === 1 ? "its" : "their"} own and ${guessed.length === 1 ? "lands" : "land"} on ${[...new Set(guessed.map((c) => c.placement.path))].join(", ")}. Pick another file in the comment popup if that's wrong.` });

  const planReplies = round2 ? plannedReplies(inspection, session, threads, ctx) : { replies: [], blockers: [] };
  const replies = planReplies.replies.filter((r) => !earlier.some((e) => e.kind === "reply" && e.source === r.publishedId && sameText(e.text, r.body)));
  const replyBlockers = planReplies.blockers;
  blockers.push(...replyBlockers);
  const resolves = round2 ? resolveRows(inspection, session, threads) : [];
  if (round2 && !threads) warnings.push({ kind: "threads-unread", message: "The threads couldn't be read from GitHub, so none can be resolved this time." });
  if ((threads ?? []).some((t) => t.truncated)) warnings.push({ kind: "long-thread", message: "A thread has more than 100 comments; only the first 100 were read." });

  const verdicts = verdictOptions(facts);
  const wanted = reviewVerdict(inspection, session);
  const verdict = verdicts.find((v) => v.value === wanted)?.enabled ? wanted : "comment";

  const commit = facts ? reviewCommit(inspection, facts, ctx) : { commit: null, warning: null, blocker: null };
  if (commit.warning) warnings.push(commit.warning);
  if (commit.blocker) blockers.push(commit.blocker);
  if (cleanup) warnings.push({ kind: "leftover", message: "An unfinished publish from earlier is removed first. Only you could see it." });
  if (facts?.pr?.isDraft) warnings.push({ kind: "draft", message: "The pull request is still a draft." });

  const typed = String(summary ?? "");
  const text = typed.trim() ? typed : "";
  const ticked = resolves.filter((r) => r.ticked);
  const somethingToSay = comments.length + replies.length > 0 || verdict !== "comment";
  const needsSummary = verdict === "request-changes" && !comments.length && !replies.length && !text;
  let outcome = recover ? "recover" : somethingToSay ? "review" : ticked.length ? "resolve-only" : "nothing";
  if (recover) blockers.splice(0, blockers.length, failure("already-published", { ...ctx, url: markerReview.url ?? url }));
  if (blockers.length && !recover) outcome = "blocked";
  if (recordDamaged) {
    blockers.unshift(failure("record-damaged", { ...ctx, path: `.architect/inspect-${pr}.published.md`, backup }));
    outcome = "blocked";
  }

  const counts = {
    comments: comments.length, yours: comments.filter((c) => c.author === "yours").length, ai: comments.filter((c) => c.author === "AI").length,
    replies: replies.length, resolves: ticked.length, downgraded: downgraded.length,
  };
  const headingParts = [];
  if (comments.length || !round2) headingParts.push(plural(comments.length, "comment"));
  if (replies.length) headingParts.push(plural(replies.length, "reply", "replies"));
  if (ticked.length) headingParts.push(`${plural(ticked.length, "thread")} to resolve`);
  const note = {
    review: ticked.length ? `This posts to GitHub right away, then resolves ${plural(ticked.length, "thread")}.` : "This posts to GitHub right away.",
    "resolve-only": `No review is posted: there is nothing new to say. ${plural(ticked.length, "thread")} ${ticked.length === 1 ? "is" : "are"} resolved on GitHub.`,
    nothing: round2 ? "Nothing to publish: follow up on a comment, resolve a thread, keep a finding or choose a verdict." : "Nothing to publish yet: keep a finding or write a comment first.",
    recover: "Records the earlier review in the tab and in .architect; nothing new is posted.",
    blocked: blockers[0]?.message ?? "",
  }[outcome];
  const button = {
    review: { label: needsSummary ? "Add a summary first" : "Publish", enabled: !needsSummary },
    "resolve-only": { label: `Resolve ${plural(ticked.length, "thread")}`, enabled: true },
    nothing: { label: "Publish", enabled: false },
    recover: { label: "Record it", enabled: true },
    blocked: { label: "Publish", enabled: false },
  }[outcome];
  if (needsSummary && outcome === "review") warnings.push({ kind: "needs-summary", message: failure("needs-summary").message });

  const model = {
    pr, repo, url, round, title: round2 ? `Publish round ${round} on PR #${pr}` : `Publish review on PR #${pr}`,
    outcome, blockers, warnings, verdicts, verdict, comments, replies, resolves, summary: { text, needed: needsSummary },
    commit: commit.commit, cleanup, marker, markerReview, counts, heading: headingParts.join(" · ").trim(), note, button, alreadyPosted,
  };
  return { ...model, fingerprint: confirmFingerprint(model) };
}

// ---- The step machine ----
// A run is plain data. The tab loops: step = nextStep(run); execute it; run = advance(run, outcome); until run.done.
// Steps: {kind: "gh", name, label, args, inputPath, input, read, timeout} (write `input` as JSON to `inputPath` when set,
// run gh with `args` in the worktree, delete the input file, pass {code, stdout, stderr} or {spawnError} or {timedOut}),
// {kind: "write", name, label, path, text} and {kind: "remove", name, label, path} (pass {ok: true} or {error}).

/** The step the tab runs next, or null when the run is done (see run.result). */
export function nextStep(run) {
  return run.done ? null : run.step;
}

/** The marker's text for a run holding the pull request: what it knows, its run id, and when it last wrote it. */
function markerText(run, { runId = run.runId, at = run.now() } = {}) {
  return formatPublishingMarker({ ...run.markerContent, runId, at });
}

/**
 * Every gh step of a run that holds the pull request carries a `lease`: the marker rewritten with the current time, which
 * the executor writes before running the step, so another tab sees the publish is still going (see markerIsFresh).
 */
function at(run, step, patch = {}) {
  const next = { ...run, ...patch };
  const leased = next.claimed && step?.kind === "gh" ? { ...step, lease: { path: next.files.publishing, text: markerText(next) } } : step;
  return { ...next, step: leased, done: false };
}

function finish(run, result) {
  return { ...run, step: null, done: true, result };
}

function gql(run, name, label, query, variables, read) {
  return graphqlStep({ name, label, query, variables, pr: run.pr, dir: run.ghDir, read });
}

function ghContext(run, extra = {}) {
  return { pr: run.pr, repo: run.repo?.nameWithOwner ?? null, url: run.url ?? null, ...extra };
}

function failFrom(run, read, extra = {}) {
  return failure(read.failure ?? "github", ghContext(run, { detail: read.message || null, ...extra }));
}

/**
 * Reads what the confirm needs, read-only: the repository, the PR facts, the state of a leftover marker's review, and in
 * round 2 every review thread with its replies. The result is {status: "ready", facts, threads, markerReview} or
 * {status: "failed", failure}.
 */
export function preparePublish({ pr, round2 = false, marker = null, ghDir = "", now = () => new Date().toISOString() }) {
  const run = { program: "prepare", pr, round2, marker, ghDir, now, repo: null, url: null, facts: null, threads: round2 ? [] : null, markerReview: null, step: repoStep(), done: false, result: null };
  // Another tab is publishing this pull request: nothing is read, and its review is never cleaned up from here.
  if (markerIsFresh(marker, now())) return finish(run, { status: "failed", failure: failure("publish-running", { pr, minutes: PUBLISH_LEASE_MS / 60000 }) });
  return run;
}

function threadsPageStep(run, cursor) {
  const n = run.pages ?? 0;
  return gql(run, n ? `threads-page-${n + 1}` : "threads-read", "Reading the review threads", THREADS_QUERY, { owner: run.repo.owner, repo: run.repo.name, number: run.pr, endCursor: cursor ?? null }, "data.repository.pullRequest.reviewThreads");
}

function advancePrepare(run, outcome) {
  const read = readGh(outcome);
  const name = run.step.name;
  if (name === "repo") {
    const repo = read.ok ? readRepo(read) : null;
    if (!repo) return finish(run, { status: "failed", failure: failFrom(run, read.ok ? { ...read, failure: "no-repo" } : read) });
    const next = { ...run, repo };
    return at(next, gql(next, "context", "Reading the pull request", CONTEXT_QUERY, { owner: repo.owner, repo: repo.name, number: run.pr }, "data.viewer, data.repository.pullRequest"));
  }
  if (name === "context") {
    const facts = readContext(read);
    if (!facts) return finish(run, { status: "failed", failure: failFrom(run, read.ok ? { ...read, failure: "no-pr" } : read) });
    if (!read.ok) return finish(run, { status: "failed", failure: failFrom(run, read) });
    const next = { ...run, facts: { ...facts, repo: run.repo }, url: facts.pr.url };
    if (run.marker?.reviewId && facts.pending?.id !== run.marker.reviewId) {
      return at(next, gql(next, "marker-review", "Checking an earlier publish", REVIEW_STATE_QUERY, { id: run.marker.reviewId }, "data.node.state"));
    }
    return afterMarker(next);
  }
  if (name === "marker-review") {
    if (saysNodeIsGone(read)) return afterMarker({ ...run, markerReview: { id: run.marker.reviewId, state: "GONE", url: null } });
    const review = read.ok ? readReviewState(read) : null;
    if (review) return afterMarker({ ...run, markerReview: review });
    // Publishing waits until GitHub has said what became of the earlier review: a guess could post everything twice.
    const actionable = ["signed-out", "sso", "rate-limited", "offline", "no-access", "gh-missing"].includes(read.failure);
    return finish(run, { status: "failed", failure: actionable ? failFrom(run, read) : failure("marker-unread", ghContext(run, { detail: read.message || null })) });
  }
  const page = readThreadsPage(read);
  if (!read.ok) return finish(run, { status: "failed", failure: failFrom(run, read) });
  const next = { ...run, threads: [...run.threads, ...page.threads], pages: (run.pages ?? 0) + 1 };
  if (page.hasNextPage && page.endCursor) return at(next, threadsPageStep(next, page.endCursor));
  return readyPrepare(next);
}

function afterMarker(run) {
  if (run.round2) return at(run, threadsPageStep(run, null));
  return readyPrepare(run);
}

function readyPrepare(run) {
  return finish(run, { status: "ready", facts: run.facts, threads: run.threads, markerReview: run.markerReview });
}

/**
 * A publish run for a confirm the person accepted. `files`: {publishing, published} paths (see publishingPath and
 * publishedRecordPath); `previous`: the parsed published record of earlier rounds; `inspection`: the parsed inspection
 * (round 2 maps threads to its published comments); `facts` from preparePublish.
 */
export function startPublish({ confirm, facts, inspection, files, previous = null, recordDamaged = false, ghDir = "", now = () => new Date().toISOString(), runId = newRunId(now) }) {
  const run = {
    program: confirm.outcome === "recover" ? "recover" : confirm.outcome === "resolve-only" ? "resolve" : "publish",
    pr: confirm.pr, repo: facts.repo, url: facts.pr.url, prId: facts.pr.id, ghDir, files, previous, now, startedAt: now(), runId,
    claimed: false, claimedAt: null, markerContent: null, pendingResult: null,
    confirm: { ...confirm, resolves: confirm.resolves.filter((r) => r.ticked) },
    published: inspection.published.map((c) => ({ id: c.id, target: c.target, thread: c.thread, quote: c.quote, anchor: c.anchor?.text ?? null, object: c.object })),
    reviewId: null, markerWritten: false, submitted: null, added: new Map(), replied: new Map(), resolved: [], unresolved: [],
    readBack: [], readBackFailed: false, recordError: null, sessionError: null, cause: null, step: null, done: false, result: null,
  };
  if (!["review", "resolve-only", "recover"].includes(confirm.outcome)) {
    return finish(run, { status: "failed", failure: confirm.blockers[0] ?? failure("github", { ...ghContext(run), detail: "there is nothing to publish" }) });
  }
  if (recordDamaged) return finish(run, { status: "failed", failure: failure("record-damaged", { ...ghContext(run), path: files.published }) });
  // The marker is the lock: read it right before anything happens, so a publish running in another tab is never touched.
  return at(run, { kind: "read", name: "read-lock", label: "Checking for another publish", path: files.publishing });
}

function newRunId(now) {
  return "run-" + Date.parse(now() ?? "").toString(36) + "-" + Math.random().toString(36).slice(2, 8);
}

/** After the claim: what each program does first. */
function firstStep(run) {
  if (run.program === "recover") {
    const m = run.confirm.marker;
    const recovered = {
      ...run, reviewId: m.reviewId, markerWritten: true, submitted: { url: run.confirm.markerReview?.url ?? null, state: run.confirm.markerReview?.state ?? null },
      confirm: { ...run.confirm, round: m.round ?? run.confirm.round, verdict: m.verdict ?? "comment", commit: m.commit ?? null, comments: m.comments ?? [], replies: m.replies ?? [], resolves: [] },
    };
    return at(recovered, readBackStep(recovered, null));
  }
  if (run.confirm.cleanup) return at(run, pendingCheckStep(run, "check-cleanup", "Checking the unfinished earlier publish"));
  return at(run, startStep(run));
}

function sameMarker(a, b) {
  return (a?.reviewId ?? null) === (b?.reviewId ?? null) && (a?.runId ?? null) === (b?.runId ?? null);
}

function withoutRun(marker) {
  const { runId: _run, at: _at, ...content } = marker ?? {};
  return content;
}

function readLock(run, outcome) {
  const ctx = ghContext(run);
  if (outcome?.error) return failed(run, failure("github", { ...ctx, detail: `couldn't read ${run.files.publishing} (${outcome.error})` }));
  const found = parsePublishingMarker(outcome?.text);
  if (markerIsFresh(found, run.now(), run.runId)) return failed(run, failure("publish-running", { ...ctx, minutes: PUBLISH_LEASE_MS / 60000 }));
  if (!sameMarker(found, run.confirm.marker)) return failed(run, failure("publish-changed", ctx));
  if (run.program === "resolve") return resolveOrReadBack(run, 0);
  // The claim keeps what the earlier marker knew, so a crash right after it loses nothing the next publish needs.
  const next = { ...run, markerContent: found ? withoutRun(found) : { pr: run.pr }, claimedAt: run.now() };
  return at(next, { kind: "write", name: "claim", label: "Claiming the pull request", path: run.files.publishing, text: markerText(next, { at: next.claimedAt }) });
}

function pendingCheckStep(run, name, label) {
  return gql(run, name, label, CONTEXT_QUERY, { owner: run.repo.owner, repo: run.repo.name, number: run.pr }, "data.repository.pullRequest.reviews");
}

function startStep(run) {
  const input = { pullRequestId: run.prId };
  if (run.confirm.commit) input.commitOID = run.confirm.commit;
  return gql(run, "start", "Starting the review", START_REVIEW_MUTATION, { input }, "data.addPullRequestReview.pullRequestReview.id");
}

function rollbackStep(run, reviewId, name = "rollback", label = "Taking the review back") {
  return gql(run, name, label, DELETE_REVIEW_MUTATION, { input: { pullRequestReviewId: reviewId } }, "data.deletePullRequestReview.pullRequestReview.id");
}

function markerStep(run) {
  const c = run.confirm;
  const content = {
    reviewId: run.reviewId, pr: run.pr, round: c.round, verdict: c.verdict, commit: c.commit, startedAt: run.startedAt,
    comments: c.comments.map(({ key, source, id, author, target, object, anchor, text, body, placement }) => ({ key, source, id, author, target, object, anchor, text, body, placement })),
    replies: c.replies,
  };
  return { kind: "write", name: "write-marker", label: "Noting the review in progress", path: run.files.publishing, text: markerText({ ...run, markerContent: content }), content };
}

function threadsStep(run, part) {
  const first = part * ALIASES_PER_CALL;
  const inputs = run.confirm.comments.slice(first, first + ALIASES_PER_CALL).map((c) => threadInput(c, run.reviewId));
  const { query, variables } = aliasedMutation("thread", inputs, first);
  return { ...gql(run, `threads-${part + 1}`, `Adding ${plural(run.confirm.comments.length, "comment")}`, query, variables, "data.t<n>.thread.id"), part, first, count: inputs.length };
}

function repliesStep(run, part) {
  const first = part * ALIASES_PER_CALL;
  const inputs = run.confirm.replies.slice(first, first + ALIASES_PER_CALL).map((r) => ({ pullRequestReviewId: run.reviewId, pullRequestReviewThreadId: r.thread, body: r.body }));
  const { query, variables } = aliasedMutation("reply", inputs, first);
  return { ...gql(run, `replies-${part + 1}`, `Adding ${plural(run.confirm.replies.length, "reply", "replies")}`, query, variables, "data.r<n>.comment.url"), part, first, count: inputs.length };
}

function submitStep(run) {
  const input = { pullRequestReviewId: run.reviewId, event: GRAPHQL_EVENTS[run.confirm.verdict] ?? "COMMENT" };
  if (run.confirm.summary.text) input.body = run.confirm.summary.text;
  return gql(run, "submit", "Publishing the review", SUBMIT_REVIEW_MUTATION, { input }, "data.submitPullRequestReview.pullRequestReview.url");
}

function resolveStep(run, part) {
  const first = part * ALIASES_PER_CALL;
  const inputs = run.confirm.resolves.slice(first, first + ALIASES_PER_CALL).map((r) => ({ threadId: r.thread }));
  const { query, variables } = aliasedMutation("resolve", inputs, first);
  return { ...gql(run, `resolve-${part + 1}`, `Resolving ${plural(run.confirm.resolves.length, "thread")}`, query, variables, "data.a<n>.thread.isResolved"), part, first, count: inputs.length };
}

function readBackStep(run, cursor) {
  const n = run.readBackPages ?? 0;
  return gql(run, n ? `read-back-${n + 1}` : "read-back", "Reading the threads back", THREADS_QUERY, { owner: run.repo.owner, repo: run.repo.name, number: run.pr, endCursor: cursor ?? null }, "data.repository.pullRequest.reviewThreads");
}

function afterThreads(run, part) {
  if (part * ALIASES_PER_CALL < run.confirm.comments.length) return at(run, threadsStep(run, part));
  if (run.confirm.replies.length) return at(run, repliesStep(run, 0));
  return at(run, submitStep(run));
}

function afterReplies(run, part) {
  if (part * ALIASES_PER_CALL < run.confirm.replies.length) return at(run, repliesStep(run, part));
  return at(run, submitStep(run));
}

function resolveOrReadBack(run, part) {
  if (part * ALIASES_PER_CALL < run.confirm.resolves.length) return at(run, resolveStep(run, part));
  if (run.program === "resolve") return at(run, recordStep(run));
  return at(run, readBackStep(run, null));
}

/** Takes this run's review back, after reading it again: a comment the person added to it on github.com keeps it. */
function rollBack(run, cause) {
  return at({ ...run, cause }, pendingCheckStep(run, "check-rollback", "Checking the review before taking it back"));
}

function causeText(run) {
  return run.cause ? `${run.cause.title}: ${run.cause.message}` : null;
}

/**
 * Ends a run with a failure. A run that holds the pull request lets go of it first: the marker stays (without the run id)
 * when it names a review the next publish must look at, and goes when it names none.
 */
function failed(run, cause) {
  const result = { status: "failed", failure: cause, toast: { kind: "error", title: cause.title, message: cause.message, url: cause.url, command: cause.command } };
  if (!run.claimed) return finish(run, result);
  return at({ ...run, claimed: false, pendingResult: result }, releaseStep(run));
}

function releaseStep(run) {
  const path = run.files.publishing;
  if (!run.markerContent?.reviewId) return { kind: "remove", name: "release", label: "Cleaning up", path };
  return { kind: "write", name: "release", label: "Cleaning up", path, text: markerText(run, { runId: null, at: run.claimedAt ?? run.now() }) };
}

function commentInWords(comment) {
  return `the comment on ${comment.placement?.path ?? "?"} (${comment.where}), "${firstLine(comment.text, 40)}"`;
}

function advancePublish(run, outcome) {
  const step = run.step;
  const name = step.name;
  if (step.kind === "read") return readLock(run, outcome);
  if (step.kind === "write" || step.kind === "remove" || step.kind === "session") return advanceFile(run, outcome);
  const read = readGh(outcome);

  if (name === "check-cleanup") {
    const context = read.ok ? readContext(read) : null;
    if (!context) return failed(run, failFrom(run, read.ok ? { ...read, failure: "github", message: "the pull request couldn't be read" } : read));
    const pending = context.pending;
    // Decided on what GitHub says now, not when the confirm opened: a comment added since, or a review that went, stops here.
    if (pending?.id === run.confirm.cleanup && leftoverOfMarker(pending, run.confirm.marker)) return at(run, rollbackStep(run, pending.id, "cleanup", "Removing an unfinished earlier publish"));
    return failed(run, failure(pending ? "pending-review" : "publish-changed", ghContext(run)));
  }
  if (name === "check-rollback") {
    const context = read.ok ? readContext(read) : null;
    if (!context) return failed(run, failure("rollback-failed", ghContext(run, { cause: causeText(run), markerKept: run.markerWritten })));
    const pending = context.pending;
    // No longer pending here: deleted, or submitted on github.com. The marker (when written) lets the next publish find out.
    if (pending?.id !== run.reviewId) return failed(run, run.cause);
    if (!onlyMarkersComments(pending, { comments: run.confirm.comments, replies: run.confirm.replies })) return failed(run, failure("rollback-left", ghContext(run, { cause: causeText(run) })));
    return at(run, rollbackStep(run, run.reviewId));
  }

  if (name === "cleanup") {
    if (!read.ok && !/could not resolve to a node|not found/i.test(read.message)) return failed(run, failFrom(run, read));
    return at(run, startStep(run));
  }
  if (name === "start") {
    const reviewId = read.ok ? readStartedReview(read) : null;
    if (reviewId) { const next = { ...run, reviewId }; return at(next, markerStep(next)); }
    const cause = read.timedOut ? failure("timeout", ghContext(run)) : failFrom(run, read.ok ? { ...read, failure: "github", message: "it didn't return a review" } : read);
    // Whatever went wrong, GitHub may have made the review anyway: look before saying nothing was left behind.
    const check = read.timedOut ? ["find-started", "Checking whether the review was started"] : ["check-started", "Checking that no review was left behind"];
    return at({ ...run, cause }, gql(run, check[0], check[1], CONTEXT_QUERY, { owner: run.repo.owner, repo: run.repo.name, number: run.pr }, "data.repository.pullRequest.reviews"));
  }
  if (name === "find-started" || name === "check-started") {
    const pending = read.ok ? readContext(read)?.pending ?? null : null;
    const ours = startedByThisRun(pending, run.startedAt);
    if (name === "find-started" && ours) { const next = { ...run, reviewId: pending.id, cause: null }; return at(next, markerStep(next)); }
    if (name === "check-started" && ours) return at({ ...run, reviewId: pending.id }, rollbackStep(run, pending.id));
    return failed(run, run.cause);
  }
  if (name.startsWith("threads-")) {
    const { done, failed: bad } = readAliased(read, "thread", step.first, step.count);
    const added = new Map(run.added);
    for (const [i, payload] of done) added.set(i, { thread: payload.thread?.id ?? null, url: payload.thread?.comments?.nodes?.[0]?.url ?? null });
    const next = { ...run, added };
    if (bad.length || !read.ok) {
      const first = bad[0];
      const comment = first ? run.confirm.comments[first.index] : null;
      const kind = read.failure && read.failure !== "github" ? read.failure : first && (first.refusedSilently || looksLikeLineRefusal(first.message)) ? "line-not-in-diff" : first?.kind ?? "github";
      return rollBack(next, failure(kind, ghContext(run, { detail: first ? first.message : read.message, comment: comment ? commentInWords(comment) : null })));
    }
    return afterThreads(next, step.part + 1);
  }
  if (name.startsWith("replies-")) {
    const { done, failed: bad } = readAliased(read, "reply", step.first, step.count);
    const replied = new Map(run.replied);
    for (const [i, payload] of done) replied.set(i, { url: payload.comment?.url ?? null });
    const next = { ...run, replied };
    if (bad.length || !read.ok) {
      const first = bad[0];
      const reply = first ? run.confirm.replies[first.index] : null;
      const kind = read.failure && read.failure !== "github" ? read.failure : first && first.kind !== "github" ? first.kind : "reply-refused";
      return rollBack(next, failure(kind, ghContext(run, { detail: first ? first.message : read.message, comment: reply ? `the follow-up on ${reply.publishedId}` : null })));
    }
    return afterReplies(next, step.part + 1);
  }
  if (name === "submit") {
    const submitted = read.ok ? readSubmittedReview(read) : null;
    if (submitted && submitted.state !== "PENDING") return resolveOrReadBack({ ...run, submitted }, 0);
    const cause = failFrom(run, read);
    return at({ ...run, cause }, gql(run, "check-submit", "Checking whether the review went out", REVIEW_STATE_QUERY, { id: run.reviewId }, "data.node.state"));
  }
  if (name === "check-submit") {
    if (!read.ok) return failed(run, failure("submit-unknown", ghContext(run)));
    const review = readReviewState(read);
    if (!review) return at(run, { kind: "remove", name: "remove-marker-failed", label: "Cleaning up", path: run.files.publishing });
    if (review.state === "PENDING") return rollBack(run, run.cause);
    return resolveOrReadBack({ ...run, submitted: review, cause: null }, 0);
  }
  if (name === "rollback") {
    if (!read.ok && !/could not resolve to a node|not found/i.test(read.message)) return failed(run, failure("rollback-failed", ghContext(run, { cause: causeText(run), markerKept: run.markerWritten })));
    return at(run, { kind: "remove", name: "remove-marker-failed", label: "Cleaning up", path: run.files.publishing });
  }
  if (name.startsWith("resolve-")) {
    const { done, failed: bad } = readAliased(read, "resolve", step.first, step.count);
    const resolved = [...run.resolved, ...[...done.keys()].map((i) => run.confirm.resolves[i].publishedId)];
    const unresolved = [...run.unresolved, ...bad.map((b) => ({ publishedId: run.confirm.resolves[b.index].publishedId, thread: run.confirm.resolves[b.index].thread, message: b.message ?? "GitHub gave no reason" }))];
    return resolveOrReadBack({ ...run, resolved, unresolved }, step.part + 1);
  }
  if (name.startsWith("read-back")) {
    if (!read.ok) return at({ ...run, readBackFailed: true }, recordStep({ ...run, readBackFailed: true }));
    const page = readThreadsPage(read);
    const next = { ...run, readBack: [...run.readBack, ...page.threads], readBackPages: (run.readBackPages ?? 0) + 1 };
    if (page.hasNextPage && page.endCursor) return at(next, readBackStep(next, page.endCursor));
    return at(next, recordStep(next));
  }
  return failed(run, failure("github", ghContext(run, { detail: `unknown step ${name}` })));
}

function advanceFile(run, outcome) {
  const name = run.step.name;
  if (name === "claim") {
    if (outcome?.error) return failed(run, failure("marker-failed", ghContext(run, { detail: outcome.error, path: run.files.publishing, started: false })));
    return firstStep({ ...run, claimed: true });
  }
  if (name === "release") return finish(run, run.pendingResult);
  if (name === "write-marker") {
    // Without the marker a crash mid-publish could not be recovered and the next publish could post twice: stop here.
    if (outcome?.error) return rollBack(run, failure("marker-failed", ghContext(run, { detail: outcome.error, path: run.files.publishing })));
    return afterThreads({ ...run, markerWritten: true, markerContent: run.step.content }, 0);
  }
  if (name === "remove-marker-failed") return failed({ ...run, claimed: false }, run.cause ?? failure("github", ghContext(run, { detail: "the review is gone from GitHub" })));
  if (name === "write-record") {
    const next = { ...run, recordText: run.step.text, recordError: outcome?.error ?? null };
    return at(next, { kind: "session", name: "save-session", label: "Saving the draft", outcome: sessionOutcome(next) });
  }
  if (name === "save-session") {
    const next = { ...run, sessionError: outcome?.error ?? null };
    // The marker goes last: while the record or the draft isn't saved, it is what tells the next Publish this went out.
    if (run.markerWritten && !next.recordError && !next.sessionError) return at({ ...next, claimed: false }, { kind: "remove", name: "remove-marker", label: "Finishing", path: run.files.publishing });
    if (next.claimed) return at({ ...next, claimed: false, pendingResult: publishedResult(next) }, releaseStep(next));
    return finish(next, publishedResult(next));
  }
  if (name === "remove-marker") {
    // A marker that couldn't be removed still names this run: let go of it, so the next press records instead of waiting.
    if (outcome?.error) return at({ ...run, pendingResult: publishedResult(run) }, releaseStep(run));
    return finish(run, publishedResult(run));
  }
  return failed(run, failure("github", ghContext(run, { detail: `unknown step ${name}` })));
}

/** Runs one step's outcome through the machine and returns the next run. */
export function advance(run, outcome = {}) {
  if (run.done) return run;
  return run.program === "prepare" ? advancePrepare(run, outcome) : advancePublish(run, outcome);
}

// ---- After the review went out ----

function normalizeBody(text) {
  return String(text ?? "").replace(/\r\n?/g, "\n").trim();
}

/**
 * The thread each posted comment became, matched on the threads read back: first comment in this review, same path, same
 * text; else the id addPullRequestReviewThread returned. [{thread, url}] in comment order.
 */
export function matchPostedThreads(comments, threads, reviewId, added = new Map()) {
  const ours = threads.filter((t) => t.reviewId === reviewId);
  const taken = new Set();
  return comments.map((c, i) => {
    const pick = (test) => ours.find((t) => !taken.has(t.id) && test(t));
    const found = pick((t) => t.path === c.placement?.path && normalizeBody(t.comments[0]?.body) === normalizeBody(c.body))
      ?? pick((t) => t.path === c.placement?.path && (c.placement?.kind === "file" ? t.subjectType === "FILE" : t.line === c.placement?.line || t.originalLine === c.placement?.line));
    if (found) { taken.add(found.id); return { thread: found.id, url: found.url }; }
    const fromAdd = added.get(i);
    return { thread: fromAdd?.thread ?? null, url: fromAdd?.url ?? null };
  });
}

/**
 * The published record after this round: earlier entries kept, threads listed under "## Published" that the record lacks
 * (started on github.com directly) added, new comments and replies appended, resolved threads marked. A review the record
 * already holds (same round and url) is not added again.
 */
export function nextPublishedRecord({ previous = null, pr, repo, round, verdict, commit, url, at, comments = [], replies = [], resolved = [], listed = [] }) {
  // Recording the same review twice (a crash after the record was written, then "Record it") changes nothing.
  if (url && previous?.reviews?.some((r) => r.round === round && r.url === url)) return { ...previous, pr: previous.pr ?? pr, entries: previous.entries.map((e) => ({ ...e })) };
  const record = { pr, repo: repo ?? previous?.repo ?? null, reviews: [...(previous?.reviews ?? [])], entries: (previous?.entries ?? []).map((e) => ({ ...e })) };
  const byThread = (thread) => record.entries.find((e) => e.kind === "comment" && thread && e.thread === thread);
  for (const c of listed) {
    if (!c.thread || byThread(c.thread)) continue;
    record.entries.push({ id: nextEntryId(record, "C"), kind: "comment", target: c.target, thread: c.thread, round: null, author: "yours", object: c.object ?? null, anchor: c.anchor ?? null, placement: null, source: "github", url: null, replyTo: null, resolved: null, text: c.quote ?? "" });
  }
  for (const c of comments) {
    record.entries.push({ id: nextEntryId(record, "C"), kind: "comment", target: c.anchor ?? placementText(c.placement) ?? c.target, thread: c.thread, round, author: c.author, object: c.object ?? null, anchor: c.anchor ?? null, placement: placementText(c.placement), source: c.source === "finding" ? c.id + (c.edited ? ", edited" : "") : "comment", url: c.url ?? null, replyTo: null, resolved: null, text: c.body });
  }
  for (const r of replies) {
    const parent = byThread(r.thread);
    record.entries.push({ id: nextEntryId(record, "R"), kind: "reply", target: `reply to ${parent?.id ?? r.publishedId}`, thread: r.thread, round, author: "yours", object: null, anchor: null, placement: null, source: r.publishedId, url: r.url ?? null, replyTo: parent?.id ?? null, resolved: null, text: r.body });
  }
  for (const thread of resolved) { const e = byThread(thread); if (e) e.resolved = round; }
  record.reviews.push({ round, verdict: verdict ?? "resolves only", commit: commit ? short(commit) : null, url: url ?? null, at: at ?? null });
  return record;
}

function recordStep(run) {
  const c = run.confirm;
  const reviewed = run.program !== "resolve";
  const matched = reviewed ? matchPostedThreads(c.comments, run.readBack, run.reviewId, run.added) : [];
  const resolvedThreads = c.resolves.filter((r) => run.resolved.includes(r.publishedId)).map((r) => r.thread);
  const record = nextPublishedRecord({
    previous: run.previous, pr: run.pr, repo: run.repo?.nameWithOwner, round: c.round, verdict: reviewed ? c.verdict : null, commit: c.commit,
    url: run.submitted?.url ?? null, at: run.now(),
    comments: c.comments.map((x, i) => ({ ...x, ...matched[i] })),
    replies: c.replies.map((r, i) => ({ ...r, url: run.replied.get(i)?.url ?? null })),
    resolved: resolvedThreads, listed: run.published,
  });
  const text = formatPublishedRecord(record);
  return { kind: "write", name: "write-record", label: "Recording what was published", path: run.files.published, text, record };
}

const CLOCK_SKEW_MS = 120000;

/**
 * Whether a pending review found after a failed or timed-out start is the one this run made: created after the run started
 * (allowing two minutes between this clock and GitHub's) and still empty. Anything else may be the person's own.
 */
export function startedByThisRun(pending, startedAt) {
  if (!pending?.id) return false;
  if ((pending.commentCount ?? pending.comments?.length ?? null) !== 0) return false;
  const created = Date.parse(pending.createdAt ?? ""), started = Date.parse(startedAt ?? "");
  if (Number.isNaN(created) || Number.isNaN(started)) return false;
  return created >= started - CLOCK_SKEW_MS;
}

/** What recordPublish needs: what went out, and the threads that must not be resolved or replied to twice. */
function sessionOutcome(run) {
  const c = run.confirm;
  const reviewed = run.program !== "resolve";
  return {
    verdict: reviewed ? c.verdict : null,
    findings: c.comments.filter((x) => x.source === "finding").map((x) => x.id),
    commentIds: reviewed ? c.comments.filter((x) => x.source === "comment").map((x) => x.id) : [],
    comments: reviewed ? c.comments.length : 0, replies: reviewed ? c.replies.length : 0, resolved: run.resolved.length, url: run.submitted?.url ?? null,
    resolvedIds: run.resolved, unresolvedIds: run.unresolved.map((u) => u.publishedId), repliedIds: reviewed ? c.replies.map((r) => r.publishedId) : [],
  };
}

function publishedResult(run) {
  const c = run.confirm;
  const reviewed = run.program !== "resolve";
  const outcome = sessionOutcome(run);
  const { resolvedIds, unresolvedIds, repliedIds, commentIds: _ids, ...session } = outcome;
  const threads = { resolvedIds, unresolvedIds, repliedIds };
  const notes = [];
  if (run.unresolved.length) notes.push(`${plural(run.unresolved.length, "thread")} couldn't be resolved (${run.unresolved[0].message}); ${run.unresolved.length === 1 ? "it stays" : "they stay"} open in the tab to try again.`);
  if (run.readBackFailed) notes.push("Couldn't read the threads back from GitHub; they're read again next time.");
  const unsaved = [run.recordError ? `${run.files.published} (${run.recordError})` : null, run.sessionError ? `the tab's draft (${run.sessionError})` : null].filter(Boolean);
  if (unsaved.length) {
    const what = run.program === "resolve" ? "The threads were resolved on GitHub" : "The review is on GitHub";
    notes.push(`${what}, but couldn't save ${unsaved.join(" or ")}.${run.markerWritten ? " Press Publish again to record it; nothing is posted twice." : ""}`);
  }
  const what = [];
  if (reviewed && c.comments.length) what.push(plural(c.comments.length, "comment"));
  if (reviewed && c.replies.length) what.push(plural(c.replies.length, "reply", "replies"));
  if (run.resolved.length) what.push(`${plural(run.resolved.length, "thread")} resolved`);
  const title = run.program === "recover" ? `Recorded the earlier review on PR #${run.pr}`
    : run.program === "resolve" ? `Resolved on PR #${run.pr}`
    : `Review published on PR #${run.pr}`;
  const body = run.program === "resolve" ? (what.join(", ") || "Nothing changed") + "." : `${what.join(", ") || "No comments"} · ${VERDICT_LABELS[c.verdict] ?? "Comment"}.`;
  return {
    status: run.program === "recover" ? "recorded" : run.program === "resolve" ? "resolved" : "published",
    reviewId: run.reviewId, url: run.submitted?.url ?? run.url, session, outcome,
    resolved: run.resolved, unresolved: run.unresolved, threads, saved: { record: !run.recordError, session: !run.sessionError },
    record: { path: run.files.published, text: run.recordText ?? null },
    toast: { kind: notes.length ? "warning" : "success", title, message: [body, ...notes].join(" "), url: run.submitted?.url ?? run.url },
  };
}
