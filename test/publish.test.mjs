import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  confirmModel, plannedComments, postedBody, preparePublish, startPublish, nextStep, advance, reviewCommit, matchPostedThreads,
  confirmFingerprint, nextPublishedRecord, onlyMarkersComments, startedByThisRun, leftoverOfMarker,
} from "../mods/architect/core/publish.js";
import { emptyInspectionSession, keepFinding, editFinding, upsertComment, followUp, setResolve, chooseVerdict, letGo } from "../mods/architect/core/session.js";
import { parseInspection } from "../mods/architect/core/inspection.js";
import { parseDiff } from "../mods/architect/core/diffmap.js";
import { resolvePlacement, parseAnchor } from "../mods/architect/core/placement.js";
import { parsePublishedRecord, formatPublishingMarker, formatPublishedRecord, publishedRecordIsComplete, markerIsFresh, PUBLISH_LEASE_MS } from "../mods/architect/core/published-record.js";
import { fixture } from "./helpers.mjs";

const HEAD = "a3f9c1d2e4b5a6978877665544332211aabbccdd";
const json = (name) => JSON.parse(fixture(`publish/${name}`));
const ok = (data) => ({ code: 0, stdout: JSON.stringify(data), stderr: "" });
const done = { ok: true };
const REPO = { nameWithOwner: "acme/alarms", url: "https://github.com/acme/alarms" };

const round1 = parseInspection(fixture("inspect-small/inspect-412.md").replace("· 5 files", `· commit ${HEAD.slice(0, 7)} · 5 files`));
const diff1 = parseDiff(fixture("inspect-small/inspect-412.diff"));
const round2 = parseInspection(fixture("inspect-round2/inspect-412.md"));
const diff2 = parseDiff(fixture("inspect-round2/inspect-412.diff"));
const files = { publishing: ".architect/inspect-412.publishing", published: ".architect/inspect-412.published.md" };

function drive(run, respond) {
  const steps = [];
  let step;
  while ((step = nextStep(run))) {
    steps.push(step);
    run = advance(run, respond(step, steps));
    if (steps.length > 100) throw new Error("the run does not end");
  }
  return { run, steps, names: steps.map((s) => s.name), result: run.result };
}

function contextWith(patch = {}) {
  const ctx = json("context.json");
  Object.assign(ctx.data.repository.pullRequest, patch);
  return ctx;
}

function prepare({ round2: r2 = false, marker = null, context = contextWith(), markerReview = null } = {}) {
  return drive(preparePublish({ pr: 412, round2: r2, marker, ghDir: "/gh" }), (step) => {
    if (step.name === "repo") return ok(REPO);
    if (step.name === "context") return ok(context);
    if (step.name === "marker-review") return ok({ data: { node: markerReview } });
    return ok(json(step.input.variables.endCursor ? "threads-page-2.json" : "threads-page-1.json"));
  });
}

const facts1 = prepare().result.facts;
const prepared2 = prepare({ round2: true }).result;

const pendingNode = (id, createdAt, bodies, totalCount = bodies.length) => ({ id, createdAt, comments: { totalCount, nodes: bodies.map((body) => ({ body, path: "a.kt" })) } });

/** Answers like GitHub would when everything goes well; `over` replaces the answer for a step name. */
function github(over = {}) {
  const posted = [];
  return (step) => {
    if (over[step.name]) return over[step.name](step, posted);
    if (step.kind !== "gh") return done;
    if (step.name === "check-rollback") return ok(contextWith({ reviews: { nodes: [pendingNode("PRR_new", "x", posted.map((p) => p.body))] } }));
    if (step.name === "cleanup" || step.name === "rollback") return ok({ data: { deletePullRequestReview: { pullRequestReview: { id: "x", state: "PENDING" } } } });
    if (step.name === "start") return ok({ data: { addPullRequestReview: { pullRequestReview: { id: "PRR_new", state: "PENDING" } } } });
    if (step.name.startsWith("threads-") || step.name.startsWith("replies-") || step.name.startsWith("resolve-")) {
      const data = {};
      for (const [alias, input] of Object.entries(step.input.variables)) {
        if (alias.startsWith("t")) { posted.push({ alias, ...input }); data[alias] = { thread: { id: `PRRT_add_${alias}`, comments: { nodes: [{ url: `u/${alias}` }] } } }; }
        if (alias.startsWith("r")) data[alias] = { comment: { id: `PRRC_${alias}`, url: `u/${alias}` } };
        if (alias.startsWith("a")) data[alias] = { thread: { id: input.threadId, isResolved: true } };
      }
      return ok({ data });
    }
    if (step.name === "submit") return ok({ data: { submitPullRequestReview: { pullRequestReview: { id: "PRR_new", state: "COMMENTED", url: "https://github.com/acme/alarms/pull/412#pullrequestreview-9", submittedAt: "now" } } } });
    if (step.name.startsWith("read-back")) {
      const nodes = posted.map((p) => ({
        id: `PRRT_read_${p.alias}`, subjectType: p.subjectType, path: p.path, line: p.line ?? null, viewerCanResolve: true, viewerCanReply: true,
        comments: { totalCount: 1, nodes: [{ id: "c", url: `https://github.com/acme/alarms/pull/412#discussion_${p.alias}`, body: p.body, viewerDidAuthor: true, author: { login: "reviewer" }, pullRequestReview: { id: "PRR_new", state: "COMMENTED" } }] },
      }));
      return ok({ data: { repository: { pullRequest: { reviewThreads: { pageInfo: { hasNextPage: false }, nodes } } } } });
    }
    if (step.name === "check-submit") return ok({ data: { node: { id: "PRR_new", state: "COMMENTED", url: "https://github.com/acme/alarms/pull/412#pullrequestreview-9" } } });
    throw new Error("unexpected step " + step.name);
  };
}

const kept = upsertComment(keepFinding(keepFinding(emptyInspectionSession(), "F1"), "F3"), { id: "c1", target: { view: "V1", object: "alarm" }, text: "Belongs in element, not alarm." });

describe("the confirm, round 1", () => {
  test("nothing kept and nothing written: nothing to publish, and the button says so by being off", () => {
    const c = confirmModel({ inspection: round1, diff: diff1, session: emptyInspectionSession(), facts: facts1 });
    assert.equal(c.outcome, "nothing");
    assert.equal(c.button.enabled, false);
    assert.match(c.note, /Nothing to publish yet/);
  });

  test("every comment shows who wrote it, where it lands and its text; AI findings come first", () => {
    const c = confirmModel({ inspection: round1, diff: diff1, session: kept, facts: facts1 });
    assert.equal(c.outcome, "review");
    assert.deepEqual(c.comments.map((x) => [x.author, x.placement.path, x.where]), [
      ["AI", "alarm/listener/StatusListener.kt", "line 41"],
      ["AI", "notify/MomentHandler.kt", c.comments[1].where],
      ["yours", "alarm/moment/StatusMoment.kt", "file"],
    ]);
    assert.equal(c.comments[2].text, "Belongs in element, not alarm.", "the person's comment is published exactly as written");
    assert.equal(c.heading, "3 comments");
    assert.equal(c.commit, HEAD, "an abbreviated inspected sha that matches the head posts on the full head sha");
    assert.equal(c.button.label, "Publish");
    assert.match(c.note, /right away/);
  });

  test("an edited finding is still the AI's, marked edited, with the person's text", () => {
    const c = confirmModel({ inspection: round1, diff: diff1, session: editFinding(emptyInspectionSession(), "F1", "Keep lost changes."), facts: facts1 });
    assert.deepEqual([c.comments[0].author, c.comments[0].edited, c.comments[0].body], ["AI", true, "Keep lost changes."]);
  });

  test("the person's own comment on a symbol whose declaration isn't in the diff goes on its file word for word, and the confirm says why", () => {
    const placement = resolvePlacement(parseAnchor("symbol alarm/moment/StatusMoment.kt#nowhereToBeFound"), diff1);
    const session = upsertComment(emptyInspectionSession(), { id: "c1", target: { view: "V1", object: "alarm.moment" }, text: "Rename this.", placement });
    const c = confirmModel({ inspection: round1, diff: diff1, session, facts: facts1 });
    assert.equal(c.comments[0].placement.kind, "file");
    assert.equal(c.comments[0].body, "Rename this.", "the person's text is never altered, not even with a prefix");
    assert.equal(c.comments[0].note, "Lands on the file: the declaration of nowhereToBeFound is not in the diff");
    assert.ok(c.warnings.some((w) => w.kind === "downgraded" && /nowhereToBeFound/.test(w.message)));
  });

  test("an AI finding about a symbol that lands on its file names the symbol first, unless its text already does", () => {
    const placement = resolvePlacement(parseAnchor("symbol alarm/moment/StatusMoment.kt#nowhereToBeFound"), diff1);
    assert.equal(postedBody("Rename this.", placement, { author: "AI" }), "About `nowhereToBeFound`:\n\nRename this.");
    assert.equal(postedBody("Rename nowhereToBeFound.", placement, { author: "AI" }), "Rename nowhereToBeFound.", "text that names the symbol already is left alone");
    assert.equal(postedBody("Rename this.", placement, { author: "yours" }), "Rename this.", "the person's text goes out exactly as written");
  });

  test("a line range is posted on its last line only, and the confirm says so", () => {
    const placement = resolvePlacement(parseAnchor("line alarm/listener/StatusListener.kt:40-41"), diff1);
    assert.equal(placement.startLine, 40, "the fixture range must be commentable for this test to mean anything");
    const session = upsertComment(emptyInspectionSession(), { id: "c1", target: {}, text: "Both lines.", placement });
    const [comment] = plannedComments(round1, diff1, session);
    assert.deepEqual([comment.placement.line, comment.placement.startLine, comment.where], [41, null, "line 41 (of lines 40-41)"]);
  });

  test("on their own PR the author gets Comment only, with the reason; a chosen Approve falls back to Comment", () => {
    const own = prepare({ context: contextWith({ viewerDidAuthor: true }) }).result.facts;
    const c = confirmModel({ inspection: round1, diff: diff1, session: chooseVerdict(kept, "approve"), facts: own });
    assert.deepEqual(c.verdicts.map((v) => [v.value, v.enabled]), [["approve", false], ["comment", true], ["request-changes", false]]);
    assert.match(c.verdicts[0].reason, /own/);
    assert.equal(c.verdict, "comment");
  });

  test("a closed or merged PR blocks publishing with a message that says what to do", () => {
    for (const [state, kind] of [["CLOSED", "pr-closed"], ["MERGED", "pr-merged"]]) {
      const facts = prepare({ context: contextWith({ state }) }).result.facts;
      const c = confirmModel({ inspection: round1, diff: diff1, session: kept, facts });
      assert.equal(c.outcome, "blocked");
      assert.equal(c.blockers[0].kind, kind);
      assert.equal(c.button.enabled, false);
    }
  });

  test("a pending review the person made on github.com blocks, and is never cleaned up by architect", () => {
    const facts = prepare({ context: contextWith({ reviews: { nodes: [{ id: "PRR_theirs", createdAt: "x" }] } }) }).result.facts;
    const c = confirmModel({ inspection: round1, diff: diff1, session: kept, facts, marker: { reviewId: "PRR_ours" } });
    assert.equal(c.outcome, "blocked");
    assert.equal(c.blockers[0].kind, "pending-review");
    assert.equal(c.cleanup, null);
    const run = startPublish({ confirm: c, facts, inspection: round1, files });
    assert.equal(nextStep(run), null, "a blocked confirm starts no call at all");
  });

  test("a pending review architect left behind (named in .publishing) is removed first, then the review goes out", () => {
    const marker = { reviewId: "PRR_ours", comments: [{ body: "Keep failed changes." }] };
    const facts = prepare({ marker, context: contextWith({ reviews: { nodes: [{ id: "PRR_ours", createdAt: "x", comments: { totalCount: 1, nodes: [{ body: "Keep failed changes.", path: "a.kt" }] } }] } }) }).result.facts;
    const c = confirmModel({ inspection: round1, diff: diff1, session: kept, facts, marker });
    assert.equal(c.cleanup, "PRR_ours");
    const lock = { "read-lock": () => ({ text: formatPublishingMarker(marker) }), "check-cleanup": () => ok(contextWith({ reviews: { nodes: [{ id: "PRR_ours", createdAt: "x", comments: { totalCount: 1, nodes: [{ body: "Keep failed changes.", path: "a.kt" }] } }] } })) };
    const { names, steps, result } = drive(startPublish({ confirm: c, facts, inspection: round1, files }), github(lock));
    assert.deepEqual(names.slice(0, 5), ["read-lock", "claim", "check-cleanup", "cleanup", "start"], "the leftover is read again right before it is deleted");
    assert.deepEqual(steps[3].input.variables, { input: { pullRequestReviewId: "PRR_ours" } });
    assert.equal(result.status, "published");
  });

  test("a marker whose review was submitted means the last publish went out unrecorded: record it instead of posting twice", () => {
    const marker = { reviewId: "PRR_lost", round: 1, verdict: "comment", comments: [] };
    const p = prepare({ marker, markerReview: { id: "PRR_lost", state: "COMMENTED", url: "https://github.com/acme/alarms/pull/412#pullrequestreview-1" } });
    assert.ok(p.names.includes("marker-review"));
    const c = confirmModel({ inspection: round1, diff: diff1, session: kept, facts: p.result.facts, marker, markerReview: p.result.markerReview });
    assert.equal(c.outcome, "recover");
    assert.equal(c.blockers[0].kind, "already-published");
    assert.deepEqual(c.button, { label: "Record it", enabled: true });
  });

  test("the head moved: a full inspected sha keeps the comments on it with a warning; an abbreviated one blocks", () => {
    const old = "1111111111111111111111111111111111111111";
    const full = reviewCommit({ commit: old }, facts1, { pr: 412 });
    assert.equal(full.commit, old);
    assert.equal(full.warning.kind, "head-moved");
    const abbreviated = reviewCommit({ commit: "1111111" }, facts1, { pr: 412 });
    assert.equal(abbreviated.blocker.kind, "head-moved");
    assert.match(abbreviated.blocker.message, /\/inspect 412/);
    const unknown = reviewCommit({ commit: null }, facts1);
    assert.deepEqual([unknown.commit, unknown.warning.kind], [HEAD, "no-commit"]);
  });

  test("without the stored diff comments can't be placed: it blocks and names the command that stores it", () => {
    const c = confirmModel({ inspection: round1, diff: null, session: kept, facts: facts1 });
    assert.equal(c.blockers[0].kind, "no-diff");
    assert.match(c.blockers[0].message, /gh pr diff 412/);
  });

  test("Request changes with nothing to say asks for a summary line before it can be published", () => {
    const c = confirmModel({ inspection: round1, diff: diff1, session: chooseVerdict(emptyInspectionSession(), "request-changes"), facts: facts1 });
    assert.equal(c.summary.needed, true);
    assert.equal(c.button.enabled, false);
    const withSummary = confirmModel({ inspection: round1, diff: diff1, session: chooseVerdict(emptyInspectionSession(), "request-changes"), facts: facts1, summary: "Please add retries." });
    assert.equal(withSummary.button.enabled, true);
  });
});

describe("the confirm, round 2", () => {
  const base = { inspection: round2, diff: diff2, facts: prepared2.facts, threads: prepared2.threads };

  test("threads come from every page, so the ones on page two are known too", () => {
    assert.deepEqual(prepared2.threads.map((t) => t.id.slice(-2)), ["aA", "aB", "aC", "aD", "aE"]);
  });

  test("a comment fixed as stated is pre-ticked to resolve where GitHub allows it; where it doesn't, the row is off with GitHub's reason", () => {
    const session = letGo(emptyInspectionSession(), "C4");
    const c = confirmModel({ ...base, session });
    const row = (id) => c.resolves.find((r) => r.publishedId === id);
    assert.deepEqual([row("C2").ticked, row("C2").disabled], [true, false]);
    assert.deepEqual([row("C4").ticked, row("C4").disabled], [false, true]);
    assert.match(row("C4").reason, /PR author or people with write access/);
    assert.equal(row("C1"), undefined, "a comment that is not fixed and not settled is not offered for resolving");
  });

  test("the person can untick a pre-ticked thread", () => {
    const c = confirmModel({ ...base, session: setResolve(emptyInspectionSession(), "C2", false) });
    assert.equal(c.resolves.find((r) => r.publishedId === "C2").ticked, false);
  });

  test("a thread someone else started is never resolved by the tab", () => {
    const threads = base.threads.map((t) => (t.id.endsWith("aB") ? { ...t, startedByViewer: false, startedBy: "colleague" } : t));
    const c = confirmModel({ ...base, threads, session: emptyInspectionSession() });
    const row = c.resolves.find((r) => r.publishedId === "C2");
    assert.deepEqual([row.ticked, row.disabled], [false, true]);
    assert.match(row.reason, /colleague/);
  });

  test("with only resolves to do, no review is posted: an empty Comment review would be noise", () => {
    const c = confirmModel({ ...base, session: emptyInspectionSession() });
    assert.equal(c.outcome, "resolve-only");
    assert.equal(c.button.label, "Resolve 1 thread");
    assert.match(c.note, /No review is posted/);
  });

  test("a follow-up is a reply in its thread; when GitHub won't take a reply there, publishing is blocked with what to do", () => {
    const session = followUp(emptyInspectionSession(), "C1", "Still in alarm/: only the class was renamed.");
    const c = confirmModel({ ...base, session });
    assert.equal(c.outcome, "review");
    assert.deepEqual(c.replies.map((r) => [r.publishedId, r.thread]), [["C1", "PRRT_kwDOK8n1Ac5mQ1aA"]]);
    assert.equal(c.heading, "1 reply · 1 thread to resolve");
    const locked = base.threads.map((t) => (t.id.endsWith("aA") ? { ...t, viewerCanReply: false } : t));
    assert.equal(confirmModel({ ...base, threads: locked, session }).blockers[0].kind, "reply-refused");
  });
});

describe("publishing, step by step", () => {
  test("round 1: start a pending review, note it, add every comment in one call, submit, read back, record", () => {
    const confirm = confirmModel({ inspection: round1, diff: diff1, session: kept, facts: facts1 });
    const { names, steps, result } = drive(startPublish({ confirm, facts: facts1, inspection: round1, files, ghDir: "/gh", now: () => "2026-12-21T15:00:00Z" }), github());
    assert.deepEqual(names, ["read-lock", "claim", "start", "write-marker", "threads-1", "submit", "read-back", "write-record", "save-session", "remove-marker"]);
    assert.deepEqual(steps[2].input.variables.input, { pullRequestId: "PR_kwDOK8n1Ac5x", commitOID: HEAD });
    assert.equal(steps[3].path, files.publishing);
    assert.equal(JSON.parse(steps[3].text).reviewId, "PRR_new", "the marker is written before any comment is added, so a crash can be cleaned up");
    const inputs = Object.values(steps[4].input.variables);
    assert.deepEqual(inputs.map((i) => [i.subjectType, i.path, i.line ?? null]), [
      ["LINE", "alarm/listener/StatusListener.kt", 41], [inputs[1].subjectType, "notify/MomentHandler.kt", inputs[1].line ?? null], ["FILE", "alarm/moment/StatusMoment.kt", null],
    ]);
    assert.deepEqual(steps[5].input.variables.input, { pullRequestReviewId: "PRR_new", event: "COMMENT" });
    assert.equal(result.status, "published");
    assert.deepEqual(result.session, { verdict: "comment", findings: ["F1", "F3"], comments: 3, replies: 0, resolved: 0, url: "https://github.com/acme/alarms/pull/412#pullrequestreview-9" });
    assert.equal(result.toast.kind, "success");
    const record = parsePublishedRecord(result.record.text);
    assert.deepEqual(record.entries.map((e) => [e.id, e.thread, e.author]), [["C1", "PRRT_read_t0", "AI"], ["C2", "PRRT_read_t1", "AI"], ["C3", "PRRT_read_t2", "yours"]]);
  });

  test("a comment GitHub refuses takes the whole review back, and the toast names that comment", () => {
    const confirm = confirmModel({ inspection: round1, diff: diff1, session: kept, facts: facts1 });
    const refuse = { "threads-1": () => ({ code: 1, stdout: fixture("publish/threads-partial-failure.json"), stderr: "gh: pull_request_review_thread.line must be part of the diff" }) };
    const { names, steps, result } = drive(startPublish({ confirm, facts: facts1, inspection: round1, files }), github(refuse));
    assert.deepEqual(names, ["read-lock", "claim", "start", "write-marker", "threads-1", "check-rollback", "rollback", "remove-marker-failed"]);
    assert.deepEqual(steps[6].input.variables, { input: { pullRequestReviewId: "PRR_new" } });
    assert.equal(result.status, "failed");
    assert.equal(result.failure.kind, "line-not-in-diff");
    assert.match(result.toast.message, /notify\/MomentHandler\.kt/);
    assert.match(result.toast.message, /Nothing was posted/);
  });

  test("a submit that times out is checked before anything is deleted: still pending means roll back", () => {
    const confirm = confirmModel({ inspection: round1, diff: diff1, session: kept, facts: facts1 });
    const answers = { submit: () => ({ timedOut: true }), "check-submit": () => ok({ data: { node: { id: "PRR_new", state: "PENDING" } } }) };
    const { names, result } = drive(startPublish({ confirm, facts: facts1, inspection: round1, files }), github(answers));
    assert.deepEqual(names.slice(-4), ["check-submit", "check-rollback", "rollback", "remove-marker-failed"]);
    assert.equal(result.failure.kind, "timeout");
  });

  test("a submit that times out but did go through is treated as published", () => {
    const confirm = confirmModel({ inspection: round1, diff: diff1, session: kept, facts: facts1 });
    const { names, result } = drive(startPublish({ confirm, facts: facts1, inspection: round1, files }), github({ submit: () => ({ timedOut: true }) }));
    assert.ok(!names.includes("rollback"));
    assert.equal(result.status, "published");
  });

  test("when GitHub can't even say whether the review went out, the marker stays so the next publish can clean up", () => {
    const confirm = confirmModel({ inspection: round1, diff: diff1, session: kept, facts: facts1 });
    const answers = { submit: () => ({ timedOut: true }), "check-submit": () => ({ code: 1, stdout: "", stderr: "error connecting to api.github.com" }) };
    const { names, steps, result } = drive(startPublish({ confirm, facts: facts1, inspection: round1, files }), github(answers));
    assert.ok(!names.some((n) => n.startsWith("remove")));
    assert.equal(steps.at(-1).name, "release");
    assert.equal(JSON.parse(steps.at(-1).text).reviewId, "PRR_new", "the marker is kept, only without the run id, so the next publish checks it and isn't told one is still running");
    assert.equal(JSON.parse(steps.at(-1).text).runId, null);
    assert.equal(result.failure.kind, "submit-unknown");
  });

  test("a failed rollback says an unsubmitted review is left that only the person can see", () => {
    const confirm = confirmModel({ inspection: round1, diff: diff1, session: kept, facts: facts1 });
    const answers = { "threads-1": () => ({ code: 1, stdout: "", stderr: "error connecting to api.github.com" }), rollback: () => ({ code: 1, stdout: "", stderr: "error connecting to api.github.com" }) };
    const { result } = drive(startPublish({ confirm, facts: facts1, inspection: round1, files }), github(answers));
    assert.equal(result.failure.kind, "rollback-failed");
    assert.match(result.toast.message, /only you can see it/);
  });

  test("a start that times out adopts the pending review it finds, since none existed when the confirm opened", () => {
    const confirm = confirmModel({ inspection: round1, diff: diff1, session: kept, facts: facts1 });
    const answers = { start: () => ({ timedOut: true }), "find-started": () => ok(contextWith({ reviews: { nodes: [{ id: "PRR_new", createdAt: "2026-12-21T15:00:04Z", comments: { totalCount: 0, nodes: [] } }] } })) };
    const { names, result } = drive(startPublish({ confirm, facts: facts1, inspection: round1, files, now: () => "2026-12-21T15:00:00Z" }), github(answers));
    assert.deepEqual(names.slice(0, 5), ["read-lock", "claim", "start", "find-started", "write-marker"]);
    assert.equal(result.status, "published");
  });

  test("more than 50 comments go out in several calls, numbered on so errors still name the right comment", () => {
    let session = emptyInspectionSession();
    for (let i = 0; i < 51; i++) session = upsertComment(session, { id: `c${i}`, target: { object: "alarm" }, text: `Comment ${i}` });
    const confirm = confirmModel({ inspection: round1, diff: diff1, session, facts: facts1 });
    const { steps } = drive(startPublish({ confirm, facts: facts1, inspection: round1, files }), github());
    const calls = steps.filter((s) => s.name.startsWith("threads-"));
    assert.deepEqual(calls.map((s) => Object.keys(s.input.variables).length), [50, 1]);
    assert.deepEqual(Object.keys(calls[1].input.variables), ["t50"]);
  });

  test("round 2: replies go in the pending review, threads are resolved only after the submit, and the record keeps round 1", () => {
    const session = followUp(emptyInspectionSession(), "C1", "Still in alarm/: only the class was renamed.");
    const confirm = confirmModel({ inspection: round2, diff: diff2, session, ...prepared2 });
    const previous = parsePublishedRecord(fixture("publish/published-round1.md"));
    const { names, steps, result } = drive(startPublish({ confirm, facts: prepared2.facts, inspection: round2, files, previous }), github());
    assert.deepEqual(names, ["read-lock", "claim", "start", "write-marker", "replies-1", "submit", "resolve-1", "read-back", "write-record", "save-session", "remove-marker"]);
    assert.ok(names.indexOf("resolve-1") > names.indexOf("submit"), "a failed publish must never leave threads resolved");
    assert.deepEqual(steps[4].input.variables.r0, { pullRequestReviewId: "PRR_new", pullRequestReviewThreadId: "PRRT_kwDOK8n1Ac5mQ1aA", body: "Still in alarm/: only the class was renamed." });
    assert.deepEqual(steps[6].input.variables, { a0: { threadId: "PRRT_kwDOK8n1Ac5mQ1aB" } });
    const record = parsePublishedRecord(result.record.text);
    assert.equal(record.entries.find((e) => e.thread === "PRRT_kwDOK8n1Ac5mQ1aB").resolved, 2);
    assert.equal(record.entries.find((e) => e.kind === "reply").replyTo, "C1");
    assert.equal(record.entries.find((e) => e.thread === "PRRT_kwDOK8n1Ac5mQ1aD").source, "github", "a thread started on github.com and listed under Published is kept too");
    assert.deepEqual(record.reviews.map((r) => r.round), [1, 2]);
  });

  test("a thread that can't be resolved doesn't undo the review: published, with a warning and the thread to retry", () => {
    const confirm = confirmModel({ inspection: round2, diff: diff2, session: followUp(emptyInspectionSession(), "C1", "Still there."), ...prepared2 });
    const fail = { "resolve-1": () => ({ code: 1, stdout: JSON.stringify({ data: { a0: null }, errors: [{ type: "FORBIDDEN", path: ["a0"], message: "Resource not accessible by integration" }] }) }) };
    const { result } = drive(startPublish({ confirm, facts: prepared2.facts, inspection: round2, files }), github(fail));
    assert.equal(result.status, "published");
    assert.equal(result.toast.kind, "warning");
    assert.deepEqual(result.unresolved.map((u) => u.publishedId), ["C2"]);
    assert.match(result.toast.message, /couldn't be resolved/);
  });

  test("resolves only: no review and no marker, just the resolve call and the record", () => {
    const confirm = confirmModel({ inspection: round2, diff: diff2, session: emptyInspectionSession(), ...prepared2 });
    const { names, result } = drive(startPublish({ confirm, facts: prepared2.facts, inspection: round2, files }), github());
    assert.deepEqual(names, ["read-lock", "resolve-1", "write-record", "save-session"], "resolving alone claims nothing, but still waits for a publish running elsewhere");
    assert.equal(result.status, "resolved");
    assert.deepEqual(result.session, { verdict: null, findings: [], comments: 0, replies: 0, resolved: 1, url: null });
  });

  test("recovering an unrecorded publish reads its threads back and records the comments the marker kept", () => {
    const confirm1 = confirmModel({ inspection: round1, diff: diff1, session: kept, facts: facts1 });
    const marker = { reviewId: "PRR_new", round: 1, verdict: "comment", commit: HEAD, comments: confirm1.comments, replies: [] };
    const markerReview = { id: "PRR_new", state: "COMMENTED", url: "https://github.com/acme/alarms/pull/412#pullrequestreview-9" };
    const confirm = confirmModel({ inspection: round1, diff: diff1, session: emptyInspectionSession(), facts: facts1, marker, markerReview });
    const readBack = { "read-back": () => ok({ data: { repository: { pullRequest: { reviewThreads: { pageInfo: { hasNextPage: false }, nodes: confirm1.comments.map((c, i) => ({ id: `PRRT_r${i}`, path: c.placement.path, subjectType: c.placement.kind === "line" ? "LINE" : "FILE", line: c.placement.line, comments: { nodes: [{ body: c.body, viewerDidAuthor: true, pullRequestReview: { id: "PRR_new", state: "COMMENTED" } }] } })) } } } } }) };
    const { names, result } = drive(startPublish({ confirm, facts: facts1, inspection: round1, files }), github({ ...readBack, "read-lock": () => ({ text: formatPublishingMarker(marker) }) }));
    assert.deepEqual(names, ["read-lock", "claim", "read-back", "write-record", "save-session", "remove-marker"]);
    assert.equal(result.status, "recorded");
    assert.deepEqual(parsePublishedRecord(result.record.text).entries.map((e) => e.thread), ["PRRT_r0", "PRRT_r1", "PRRT_r2"]);
  });

  test("gh missing or signed out stops before anything is read, with the command that fixes it", () => {
    const missing = drive(preparePublish({ pr: 412 }), () => ({ spawnError: "spawn gh ENOENT" }));
    assert.equal(missing.result.failure.kind, "gh-missing");
    const out = drive(preparePublish({ pr: 412 }), () => ({ code: 4, stdout: "", stderr: fixture("publish/not-logged-in.txt") }));
    assert.equal(out.result.failure.command, "gh auth login");
  });

  test("a PR number the repository doesn't have reads as no-pr", () => {
    const answer = (step) => (step.name === "repo" ? ok(REPO) : { code: 1, stdout: JSON.stringify({ data: { viewer: { login: "r" }, repository: { pullRequest: null } }, errors: [{ type: "NOT_FOUND", path: ["repository", "pullRequest"], message: "Could not resolve to a PullRequest with the number of 412." }] }), stderr: "" });
    assert.equal(drive(preparePublish({ pr: 412 }), answer).result.failure.kind, "no-pr");
  });
});

describe("matching posted comments to their threads", () => {
  test("a thread read back is matched on path and text; when the read-back misses it, the id the add call returned is used", () => {
    const comments = [{ body: "A", placement: { path: "x.kt", kind: "file" } }, { body: "B", placement: { path: "y.kt", kind: "line", line: 3 } }];
    const threads = [{ id: "T1", reviewId: "R", path: "x.kt", subjectType: "FILE", url: "u1", comments: [{ body: "A\r\n" }] }];
    assert.deepEqual(matchPostedThreads(comments, threads, "R", new Map([[1, { thread: "T_add", url: "u2" }]])), [{ thread: "T1", url: "u1" }, { thread: "T_add", url: "u2" }]);
  });
});

describe("the inspection header", () => {
  test("names the commit it was written for, so comments land on the code that was inspected", () => {
    assert.equal(round1.commit, HEAD.slice(0, 7));
  });
});

describe("publish safety", () => {
  const T0 = "2026-12-21T15:00:00Z";

  test("S3: the fingerprint of a confirm changes with any comment text, verdict, summary or tick, and only then", () => {
    const base = confirmModel({ inspection: round1, diff: diff1, session: kept, facts: facts1 });
    assert.equal(confirmFingerprint(confirmModel({ inspection: round1, diff: diff1, session: kept, facts: facts1 })), base.fingerprint, "the same inputs give the same fingerprint");
    const edited = upsertComment(kept, { id: "c1", target: { view: "V1", object: "alarm" }, text: "Belongs in element." });
    assert.notEqual(confirmModel({ inspection: round1, diff: diff1, session: edited, facts: facts1 }).fingerprint, base.fingerprint, "a changed comment text");
    assert.notEqual(confirmModel({ inspection: round1, diff: diff1, session: chooseVerdict(kept, "request-changes"), facts: facts1 }).fingerprint, base.fingerprint, "a changed verdict");
    assert.notEqual(confirmModel({ inspection: round1, diff: diff1, session: kept, facts: facts1, summary: "Thanks" }).fingerprint, base.fingerprint, "a changed summary");
    const r2 = confirmModel({ inspection: round2, diff: diff2, session: emptyInspectionSession(), ...prepared2 });
    const unticked = confirmModel({ inspection: round2, diff: diff2, session: setResolve(emptyInspectionSession(), "C2", false), ...prepared2 });
    assert.notEqual(unticked.fingerprint, r2.fingerprint, "an unticked resolve");
  });

  test("S4: the in-progress marker is removed only after the record and the draft are saved", () => {
    const confirm = confirmModel({ inspection: round1, diff: diff1, session: kept, facts: facts1 });
    const { names } = drive(startPublish({ confirm, facts: facts1, inspection: round1, files }), github());
    assert.ok(names.indexOf("remove-marker") > names.indexOf("write-record") && names.indexOf("remove-marker") > names.indexOf("save-session"));
  });

  test("S4: when the draft can't be saved after a successful post, the marker stays and the toast says the review WAS published and what wasn't saved", () => {
    const confirm = confirmModel({ inspection: round1, diff: diff1, session: kept, facts: facts1 });
    const { names, result } = drive(startPublish({ confirm, facts: facts1, inspection: round1, files }), github({ "save-session": () => ({ error: "disk full" }) }));
    assert.ok(!names.includes("remove-marker"), "the marker is what tells the next Publish that this review went out");
    assert.equal(result.status, "published");
    assert.equal(result.toast.kind, "warning");
    assert.match(result.toast.message, /The review is on GitHub, but couldn't save the tab's draft \(disk full\)/);
    assert.match(result.toast.message, /nothing is posted twice/);
  });

  test("S4: when the published record can't be written, the marker stays and the toast names the file", () => {
    const confirm = confirmModel({ inspection: round1, diff: diff1, session: kept, facts: facts1 });
    const { names, result } = drive(startPublish({ confirm, facts: facts1, inspection: round1, files }), github({ "write-record": () => ({ error: "read-only" }) }));
    assert.ok(!names.includes("remove-marker"));
    assert.ok(names.includes("save-session"), "the draft is still saved, so the tab shows what went out");
    assert.match(result.toast.message, /inspect-412\.published\.md \(read-only\)/);
  });

  test("S4: comments the published record already holds for this round are never posted again", () => {
    const first = confirmModel({ inspection: round1, diff: diff1, session: kept, facts: facts1 });
    const posted = drive(startPublish({ confirm: first, facts: facts1, inspection: round1, files }), github()).result;
    const record = parsePublishedRecord(posted.record.text);
    const again = confirmModel({ inspection: round1, diff: diff1, session: kept, facts: facts1, record });
    assert.equal(again.comments.length, 0, "the session was lost, the record says they went out: nothing is posted twice");
    assert.equal(again.outcome, "nothing");
    assert.ok(again.warnings.some((w) => w.kind === "already-posted" && /3 comments are already on GitHub from round 1/.test(w.message)));
  });

  test("S4: recording a review the record already holds leaves the record as it is", () => {
    const previous = parsePublishedRecord(fixture("publish/published-round1.md"));
    const url = previous.reviews[0].url;
    const next = nextPublishedRecord({ previous, pr: 412, round: previous.reviews[0].round, verdict: "comment", url, comments: [{ body: "again", placement: { path: "a.kt", kind: "file" }, author: "AI", source: "finding", id: "F1" }] });
    assert.deepEqual([next.reviews.length, next.entries.length], [previous.reviews.length, previous.entries.length]);
  });

  test("S5: architect's leftover pending review is removed only when every comment on it is one the marker recorded", () => {
    const marker = { reviewId: "PRR_ours", comments: [{ body: "Keep failed changes." }], replies: [{ body: "Still there." }] };
    const context = (bodies, total) => contextWith({ reviews: { nodes: [pendingNode("PRR_ours", "x", bodies, total)] } });
    const confirmFor = (ctx) => confirmModel({ inspection: round1, diff: diff1, session: kept, facts: prepare({ marker, context: ctx }).result.facts, marker });
    assert.equal(confirmFor(context(["Keep failed changes.", "Still there."])).cleanup, "PRR_ours");
    const added = confirmFor(context(["Keep failed changes.", "I added this on github.com"]));
    assert.deepEqual([added.cleanup, added.outcome, added.blockers[0].kind], [null, "blocked", "pending-review"], "a comment the person added there would be lost: leave it alone");
    const more = confirmFor(context(["Keep failed changes."], 101));
    assert.equal(more.cleanup, null, "comments that weren't all read can't be checked, so the review is left alone");
    assert.equal(onlyMarkersComments({ id: "x", comments: null }, marker), false, "comments that weren't read at all count as unknown");
  });

  test("S6: a start that times out adopts only an empty pending review created after the run started", () => {
    const confirm = confirmModel({ inspection: round1, diff: diff1, session: kept, facts: facts1 });
    const tryWith = (node) => drive(startPublish({ confirm, facts: facts1, inspection: round1, files, now: () => T0 }),
      github({ start: () => ({ timedOut: true }), "find-started": () => ok(contextWith({ reviews: { nodes: [node] } })) }));
    const older = tryWith(pendingNode("PRR_old", "2026-12-21T14:00:00Z", []));
    assert.deepEqual([older.names, older.result.failure.kind], [["read-lock", "claim", "start", "find-started", "release"], "timeout"], "an older pending review is the person's, not ours");
    const busy = tryWith(pendingNode("PRR_busy", "2026-12-21T15:00:03Z", ["mine"]));
    assert.deepEqual(busy.names, ["read-lock", "claim", "start", "find-started", "release"], "a pending review with comments is never adopted");
    assert.equal(startedByThisRun({ id: "PRR_skew", createdAt: "2026-12-21T14:59:00Z", commentCount: 0 }, T0), true, "a minute of clock difference between here and GitHub is allowed");
  });

  test("S8: a marker that can't be written stops the publish and takes the just-started review back", () => {
    const confirm = confirmModel({ inspection: round1, diff: diff1, session: kept, facts: facts1 });
    const { names, steps, result } = drive(startPublish({ confirm, facts: facts1, inspection: round1, files }), github({ "write-marker": () => ({ error: "permission denied" }) }));
    assert.deepEqual(names, ["read-lock", "claim", "start", "write-marker", "check-rollback", "rollback", "remove-marker-failed"], "no comment is added without the marker");
    assert.deepEqual(steps[5].input.variables, { input: { pullRequestReviewId: "PRR_new" } });
    assert.equal(result.failure.kind, "marker-failed");
    assert.match(result.toast.message, /nothing was posted/);
  });

  test("S8: a start that fails (not a timeout) checks for a review left behind and removes it only when it is this run's", () => {
    const confirm = confirmModel({ inspection: round1, diff: diff1, session: kept, facts: facts1 });
    const refused = () => ({ code: 1, stdout: "", stderr: "gh: Something went wrong (HTTP 502)" });
    const ours = drive(startPublish({ confirm, facts: facts1, inspection: round1, files, now: () => T0 }),
      github({ start: refused, "check-started": () => ok(contextWith({ reviews: { nodes: [pendingNode("PRR_half", "2026-12-21T15:00:02Z", [])] } })) }));
    assert.deepEqual(ours.names, ["read-lock", "claim", "start", "check-started", "rollback", "remove-marker-failed"]);
    assert.deepEqual(ours.steps[4].input.variables, { input: { pullRequestReviewId: "PRR_half" } });
    assert.equal(ours.result.status, "failed");
    const none = drive(startPublish({ confirm, facts: facts1, inspection: round1, files, now: () => T0 }), github({ start: refused, "check-started": () => ok(contextWith()) }));
    assert.deepEqual(none.names, ["read-lock", "claim", "start", "check-started", "release"]);
    const theirs = drive(startPublish({ confirm, facts: facts1, inspection: round1, files, now: () => T0 }),
      github({ start: refused, "check-started": () => ok(contextWith({ reviews: { nodes: [pendingNode("PRR_theirs", "2026-12-20T09:00:00Z", [])] } })) }));
    assert.ok(!theirs.names.includes("rollback"), "a pending review that isn't this run's is never deleted");
  });
});

describe("publish guarantees after the verifier's break script", () => {
  const T0 = "2026-12-21T15:00:00Z";
  const later = (ms) => new Date(Date.parse(T0) + ms).toISOString();
  const TYPED = "    indented code first\n\nsecond para   \n";
  const badGateway = () => ({ code: 1, stdout: "", stderr: "gh: HTTP 502: Bad Gateway (https://api.github.com/graphql)" });

  test("G1: the person's comment, follow-up and summary go to GitHub byte for byte; only all-whitespace text counts as empty", () => {
    const session = upsertComment(emptyInspectionSession(), { id: "c1", target: { view: "V1", object: "alarm" }, text: TYPED });
    const c = confirmModel({ inspection: round1, diff: diff1, session, facts: facts1, summary: "  Looks good overall.\n" });
    assert.equal(c.comments[0].body, TYPED, "leading indentation and trailing whitespace are the person's");
    assert.equal(c.summary.text, "  Looks good overall.\n");
    const { steps } = drive(startPublish({ confirm: c, facts: facts1, inspection: round1, files }), github());
    assert.equal(steps.find((s) => s.name === "threads-1").input.variables.t0.body, TYPED, "the GraphQL variable holds the text as typed");
    assert.equal(steps.find((s) => s.name === "submit").input.variables.input.body, "  Looks good overall.\n");
    assert.equal(confirmModel({ inspection: round1, diff: diff1, session, facts: facts1, summary: " \n " }).summary.text, "", "a summary of only whitespace is no summary");
    assert.equal(upsertComment(session, { id: "c1", target: {}, text: " \n\t" }).comments.length, 0, "a comment of only whitespace is removed");
    const reply = confirmModel({ inspection: round2, diff: diff2, session: followUp(emptyInspectionSession(), "C1", TYPED), ...prepared2 });
    assert.equal(reply.replies[0].body, TYPED);
    assert.equal(followUp(emptyInspectionSession(), "C1", "  ").threads.C1, undefined, "a follow-up of only whitespace is withdrawn");
  });

  test("G1: an AI finding the person edited is theirs: it goes out exactly as edited, without the \"About\" prefix; unedited ones keep it", () => {
    const symbolLevel = parseInspection(fixture("inspect-small/inspect-412.md").replace("- anchor: line alarm/listener/StatusListener.kt:41", "- anchor: symbol alarm/moment/StatusMoment.kt#nowhereToBeFound"));
    const unedited = plannedComments(symbolLevel, diff1, keepFinding(emptyInspectionSession(), "F1"))[0];
    assert.match(unedited.body, /^About `nowhereToBeFound`:\n\n/);
    const edited = plannedComments(symbolLevel, diff1, editFinding(emptyInspectionSession(), "F1", "  Mine now.\n"))[0];
    assert.deepEqual([edited.body, edited.edited], ["  Mine now.\n", true]);
  });

  test("G4: while a marker names a review, a transient error reading that review blocks calmly instead of posting everything again", () => {
    const marker = { reviewId: "PRR_lost", runId: null, round: 1, verdict: "comment", comments: [] };
    const answer = (step) => (step.name === "repo" ? ok(REPO) : step.name === "context" ? ok(contextWith()) : badGateway());
    const p = drive(preparePublish({ pr: 412, marker, ghDir: "/gh" }), answer);
    assert.equal(p.result.status, "failed");
    assert.equal(p.result.failure.kind, "marker-unread");
    assert.match(p.result.failure.message, /nothing was posted\. Press Publish again in a moment/);
    const unread = confirmModel({ inspection: round1, diff: diff1, session: kept, facts: facts1, marker, markerReview: null });
    assert.deepEqual([unread.outcome, unread.blockers[0].kind, unread.button.enabled], ["blocked", "marker-unread", false], "the confirm itself refuses too, whoever builds it");
    const gone = drive(preparePublish({ pr: 412, marker, ghDir: "/gh" }), (step) => (step.name === "repo" ? ok(REPO) : step.name === "context" ? ok(contextWith())
      : { code: 1, stdout: JSON.stringify({ data: { node: null }, errors: [{ type: "NOT_FOUND", message: "Could not resolve to a node with the global id of 'PRR_lost'" }] }), stderr: "" }));
    assert.deepEqual([gone.result.status, gone.result.markerReview.state], ["ready", "GONE"], "GitHub saying the review doesn't exist is a positive answer: publishing may go on");
    assert.equal(confirmModel({ inspection: round1, diff: diff1, session: kept, facts: facts1, marker, markerReview: gone.result.markerReview }).outcome, "review");
  });

  test("G5: the leftover pending review is read again right before it is deleted; a comment added since keeps it", () => {
    const marker = { reviewId: "PRR_ours", comments: [{ body: "Belongs" }], replies: [] };
    const leftover = (bodies) => contextWith({ reviews: { nodes: [pendingNode("PRR_ours", "2026-01-01T00:00:00Z", bodies)] } });
    const facts = prepare({ marker, context: leftover(["Belongs"]) }).result.facts;
    const confirm = confirmModel({ inspection: round1, diff: diff1, session: kept, facts, marker });
    assert.equal(confirm.cleanup, "PRR_ours");
    const lock = { "read-lock": () => ({ text: formatPublishingMarker(marker) }) };
    const added = drive(startPublish({ confirm, facts, inspection: round1, files }), github({ ...lock, "check-cleanup": () => ok(leftover(["Belongs", "my own note typed on github.com"])) }));
    assert.ok(!added.names.includes("cleanup") && !added.names.includes("start"), "nothing is deleted and nothing started");
    assert.equal(added.result.failure.kind, "pending-review");
    const unread = drive(startPublish({ confirm, facts, inspection: round1, files }), github({ ...lock, "check-cleanup": badGateway }));
    assert.ok(!unread.names.includes("cleanup"), "a review that couldn't be read again is never deleted");
    const fine = drive(startPublish({ confirm, facts, inspection: round1, files }), github({ ...lock, "check-cleanup": () => ok(leftover(["Belongs"])) }));
    assert.equal(fine.result.status, "published");
  });

  test("G5: taking this run's own review back also reads it first, and leaves it when the person added a comment to it on github.com", () => {
    const confirm = confirmModel({ inspection: round1, diff: diff1, session: kept, facts: facts1 });
    const refuse = { "threads-1": () => ({ code: 1, stdout: fixture("publish/threads-partial-failure.json"), stderr: "gh: line must be part of the diff" }) };
    const theirs = drive(startPublish({ confirm, facts: facts1, inspection: round1, files }),
      github({ ...refuse, "check-rollback": () => ok(contextWith({ reviews: { nodes: [pendingNode("PRR_new", "x", ["added on github.com"])] } })) }));
    assert.ok(!theirs.names.includes("rollback"));
    assert.equal(theirs.result.failure.kind, "rollback-left");
  });

  test("G8: a marker written by a publish still running elsewhere (fresh, other run) refuses before anything is read or cleaned up", () => {
    const running = { reviewId: "PRR_busy", runId: "run-other", at: T0, comments: [] };
    assert.equal(markerIsFresh(running, later(PUBLISH_LEASE_MS - 1000)), true);
    assert.equal(markerIsFresh(running, later(PUBLISH_LEASE_MS + 1000)), false, "a run that stopped renewing its marker is stale after the lease");
    assert.equal(markerIsFresh({ ...running, runId: null }, T0), false, "a marker its run let go of is never fresh");
    assert.equal(markerIsFresh(running, T0, "run-other"), false, "a run's own marker doesn't lock it out");
    const p = drive(preparePublish({ pr: 412, marker: running, ghDir: "/gh", now: () => later(1000) }), () => { throw new Error("no call may be made"); });
    assert.deepEqual([p.names, p.result.failure.kind, p.result.failure.title], [[], "publish-running", "A publish is already running for this pull request"]);
  });

  test("G8: the lock is checked again when the run starts: a publish that began elsewhere after the confirm opened stops this one", () => {
    const confirm = confirmModel({ inspection: round1, diff: diff1, session: kept, facts: facts1 });
    const other = formatPublishingMarker({ reviewId: null, runId: "run-other", at: T0 });
    const r = drive(startPublish({ confirm, facts: facts1, inspection: round1, files, now: () => later(2000) }), github({ "read-lock": () => ({ text: other }) }));
    assert.deepEqual([r.names, r.result.failure.kind], [["read-lock"], "publish-running"]);
    const stale = drive(startPublish({ confirm, facts: facts1, inspection: round1, files, now: () => later(PUBLISH_LEASE_MS + 5000) }), github({ "read-lock": () => ({ text: other }) }));
    assert.equal(stale.result.failure.kind, "publish-changed", "a stale marker the confirm didn't see sends the person back through Publish, where the recover path handles it");
  });

  test("G8: a stale marker goes through the recover path: its review is read and, when it went out, recorded instead of posted", () => {
    const marker = { reviewId: "PRR_lost", runId: "run-dead", at: T0, round: 1, verdict: "comment", comments: [] };
    const p = drive(preparePublish({ pr: 412, marker, ghDir: "/gh", now: () => later(PUBLISH_LEASE_MS + 1000) }), (step) => (step.name === "repo" ? ok(REPO) : step.name === "context" ? ok(contextWith())
      : ok({ data: { node: { id: "PRR_lost", state: "COMMENTED", url: "https://github.com/acme/alarms/pull/412#pullrequestreview-1" } } })));
    assert.ok(p.names.includes("marker-review"));
    assert.equal(confirmModel({ inspection: round1, diff: diff1, session: kept, facts: p.result.facts, marker, markerReview: p.result.markerReview }).outcome, "recover");
  });

  test("G8: a run that claimed the pull request and failed lets go of it, so the next press isn't told a publish is running", () => {
    const confirm = confirmModel({ inspection: round1, diff: diff1, session: kept, facts: facts1 });
    const { steps, result } = drive(startPublish({ confirm, facts: facts1, inspection: round1, files }), github({ start: badGateway, "check-started": () => ok(contextWith()) }));
    assert.equal(result.failure.kind, "github");
    assert.deepEqual([steps.at(-1).name, steps.at(-1).kind], ["release", "remove"], "a claim that names no review is removed");
    assert.ok(steps.filter((s) => s.kind === "gh" && s.name !== "read-lock").every((s) => JSON.parse(s.lease.text).runId), "every gh call renews the claim while the run holds it");
  });

  test("leftover detection: an empty pending review created after a dead run last wrote its marker is that run's", () => {
    const claim = { reviewId: null, runId: "run-dead", at: T0 };
    assert.equal(leftoverOfMarker({ id: "PRR_x", createdAt: later(500), comments: [], commentCount: 0 }, claim), true);
    assert.equal(leftoverOfMarker({ id: "PRR_x", createdAt: later(500), comments: [{ body: "mine" }], commentCount: 1 }, claim), false, "one with a comment may be the person's");
    assert.equal(leftoverOfMarker({ id: "PRR_x", createdAt: "2026-12-20T09:00:00Z", comments: [], commentCount: 0 }, claim), false, "one from before is the person's");
  });

  test("a rollback that fails says the truth: with no marker kept, the person discards the review on github.com, with the link", () => {
    const confirm = confirmModel({ inspection: round1, diff: diff1, session: kept, facts: facts1 });
    const { result } = drive(startPublish({ confirm, facts: facts1, inspection: round1, files }), github({ "write-marker": () => ({ error: "permission denied" }), rollback: badGateway }));
    assert.equal(result.failure.kind, "rollback-failed");
    assert.doesNotMatch(result.failure.message, /next publish removes it/, "no marker names that review, so nothing would remove it");
    assert.match(result.failure.message, /discard the pending review/);
    assert.equal(result.failure.url, facts1.pr.url);
    const kept2 = drive(startPublish({ confirm, facts: facts1, inspection: round1, files }), github({ "threads-1": badGateway, rollback: badGateway }));
    assert.match(kept2.result.failure.message, /the next publish removes it/, "with the marker written, the next publish does clean it up");
  });

  test("a published record that doesn't read back whole is never rewritten: publishing and recording are blocked with what to do", () => {
    const whole = formatPublishedRecord(parsePublishedRecord(fixture("publish/published-round1.md")));
    assert.equal(publishedRecordIsComplete(whole), true);
    assert.equal(publishedRecordIsComplete(null), true, "no record yet is fine");
    assert.equal(publishedRecordIsComplete(whole.slice(0, Math.floor(whole.length * 0.6))), false, "cut off mid-write");
    assert.equal(publishedRecordIsComplete(""), false, "an empty file lost everything");
    assert.equal(publishedRecordIsComplete(formatPublishedRecord(parsePublishedRecord(whole), { end: false })), true, "a record written before the end line existed still counts when it reads back exactly");
    const c = confirmModel({ inspection: round1, diff: diff1, session: kept, facts: facts1, recordDamaged: true, backup: ".architect/inspect-412.published.md.bak" });
    assert.deepEqual([c.outcome, c.blockers[0].kind, c.button.enabled], ["blocked", "record-damaged", false]);
    assert.match(c.blockers[0].message, /inspect-412\.published\.md\.bak/);
    const recover = confirmModel({ inspection: round1, diff: diff1, session: kept, facts: facts1, marker: { reviewId: "PRR_lost" }, markerReview: { id: "PRR_lost", state: "COMMENTED" }, recordDamaged: true });
    assert.equal(recover.outcome, "blocked", "recording into a cut-off record would drop earlier rounds too");
    const run = startPublish({ confirm: confirmModel({ inspection: round1, diff: diff1, session: kept, facts: facts1 }), facts: facts1, inspection: round1, files, recordDamaged: true });
    assert.equal(nextStep(run), null, "the machine refuses as well, before any call");
  });

  test("a kept finding already in the record is reported once and its ids are handed back, so the tab marks it published", () => {
    const posted = drive(startPublish({ confirm: confirmModel({ inspection: round1, diff: diff1, session: kept, facts: facts1 }), facts: facts1, inspection: round1, files }), github()).result;
    const again = confirmModel({ inspection: round1, diff: diff1, session: kept, facts: facts1, record: parsePublishedRecord(posted.record.text) });
    assert.deepEqual(again.alreadyPosted, [{ source: "finding", id: "F1" }, { source: "finding", id: "F3" }, { source: "comment", id: "c1" }]);
  });
});
