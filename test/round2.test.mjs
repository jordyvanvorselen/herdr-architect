import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { confirmModel, preparePublish, startPublish, nextStep, advance, resolveRows } from "../mods/architect/core/publish.js";
import {
  emptyInspectionSession, followUp, letGo, keepFinding, recordPublish, publishState, threadDecision, defaultVerdict, bumpRound,
  findingDecision, inspectionCounts, publishedThisRound, chooseVerdict, adoptRound, acceptThread,
} from "../mods/architect/core/session.js";
import { parseInspection } from "../mods/architect/core/inspection.js";
import { parseDiff } from "../mods/architect/core/diffmap.js";
import { fixture } from "./helpers.mjs";

const ok = (data) => ({ code: 0, stdout: JSON.stringify(data), stderr: "" });
const json = (name) => JSON.parse(fixture(`publish/${name}`));
const round1 = parseInspection(fixture("inspect-small/inspect-412.md"));
const round2 = parseInspection(fixture("inspect-round2/inspect-412.md"));
const diff2 = parseDiff(fixture("inspect-round2/inspect-412.diff"));
const files = { publishing: ".architect/inspect-412.publishing", published: ".architect/inspect-412.published.md" };
const inRound2 = { ...emptyInspectionSession(), round: 2, published: { round: 1, hash: "r1", verdict: "comment", findings: [] } };

function drive(run, respond) {
  let step, n = 0;
  while ((step = nextStep(run))) {
    if (++n > 100) throw new Error("the run does not end");
    run = advance(run, respond(step));
  }
  return run.result;
}

const prepared = drive(preparePublish({ pr: 412, round2: true, ghDir: "/gh" }), (step) => {
  if (step.name === "repo") return ok({ nameWithOwner: "acme/alarms", url: "https://github.com/acme/alarms" });
  if (step.name === "context") return ok(json("context.json"));
  return ok(json(step.input.variables.endCursor ? "threads-page-2.json" : "threads-page-1.json"));
});

function github(failResolve = false) {
  return (step) => {
    if (step.kind !== "gh") return { ok: true };
    if (step.name === "start") return ok({ data: { addPullRequestReview: { pullRequestReview: { id: "PRR_new", state: "PENDING" } } } });
    if (step.name.startsWith("replies-")) return ok({ data: Object.fromEntries(Object.keys(step.input.variables).map((a) => [a, { comment: { id: "c", url: null } }])) });
    if (step.name === "submit") return ok({ data: { submitPullRequestReview: { pullRequestReview: { id: "PRR_new", state: "COMMENTED", url: "https://github.com/acme/alarms/pull/412#pullrequestreview-2" } } } });
    if (step.name.startsWith("resolve-")) {
      const aliases = Object.keys(step.input.variables);
      if (failResolve) return { code: 1, stdout: JSON.stringify({ data: Object.fromEntries(aliases.map((a) => [a, null])), errors: aliases.map((a) => ({ type: "FORBIDDEN", path: [a], message: "Resource not accessible by integration" })) }) };
      return ok({ data: Object.fromEntries(aliases.map((a) => [a, { thread: { id: step.input.variables[a].threadId, isResolved: true } }])) });
    }
    if (step.name.startsWith("read-back")) return ok(json(step.input.variables.endCursor ? "threads-page-2.json" : "threads-page-1.json"));
    return ok({ data: {} });
  };
}

function publish(session, { failResolve = false } = {}) {
  const confirm = confirmModel({ inspection: round2, diff: diff2, session, ...prepared });
  const result = drive(startPublish({ confirm, facts: prepared.facts, inspection: round2, files }), github(failResolve));
  return { confirm, result, after: recordPublish(session, { ...result.session, ...result.threads, hash: "r2" }) };
}

describe("round 2: the round number", () => {
  test("an inspection opened for the first time in round 2 is round 2", () => {
    assert.equal(adoptRound(emptyInspectionSession(), 2).round, 2);
    assert.equal(adoptRound({ ...emptyInspectionSession(), round: 3 }, 2).round, 3, "never back to an earlier round");
    const published = recordPublish(emptyInspectionSession(), { hash: "h", verdict: "comment" });
    assert.equal(adoptRound(published, 2).round, 1, "after a publish the next round comes from the agent rewriting the file (bumpRound)");
  });
});

describe("round 2: the footer tells the truth", () => {
  test("a settled thread GitHub won't let the person resolve is not counted as a thread to resolve", () => {
    const s = letGo(inRound2, "C3");
    assert.equal(publishState(round2, s).summary, "2 threads to resolve · 2 open");
    assert.equal(publishState(round2, s, { refused: ["C3"] }).summary, "1 thread to resolve · 2 open", "the confirm would show C3 disabled, so the footer must not promise it");
  });
});

describe("round 2: after publishing", () => {
  test("a follow-up that went out is not sent again, and resolved threads stay resolved for the rest of the round", () => {
    const { after } = publish(followUp(inRound2, "C1", "Still in alarm/."));
    assert.equal(threadDecision(after, round2.published[0]).action, "replied");
    assert.equal(threadDecision(after, round2.published[1]).action, "resolved", "C2 was fixed as stated and resolved");
    assert.deepEqual(resolveRows(round2, after, prepared.threads), [], "nothing left to resolve");
    assert.deepEqual([publishState(round2, after).enabled, publishState(round2, after).label], [false, "Round 2 published"]);
  });

  test("the default verdict is Comment once the round is published, so an Approve is never offered twice", () => {
    const settled = letGo(letGo(letGo(inRound2, "C1"), "C3"), "C4");
    assert.equal(defaultVerdict(round2, settled), "approve");
    const { after } = publish(settled);
    assert.equal(publishedThisRound(after), true);
    assert.equal(defaultVerdict(round2, after), "comment");
  });

  test("resolves that failed after the review went out can be tried again: only those, without posting a review", () => {
    const { result, after } = publish(followUp(inRound2, "C1", "Still in alarm/."), { failResolve: true });
    assert.equal(result.status, "published");
    assert.deepEqual(result.threads.unresolvedIds, ["C2"]);
    const st = publishState(round2, after);
    assert.deepEqual([st.enabled, st.label], [true, "Resolve 1 thread"], "the button offers exactly the retry");
    const retry = confirmModel({ inspection: round2, diff: diff2, session: after, ...prepared });
    assert.equal(retry.outcome, "resolve-only", "no second review is posted for a retry");
    assert.deepEqual(retry.resolves.map((r) => [r.publishedId, r.ticked]), [["C2", true]]);
    assert.equal(retry.replies.length, 0, "the follow-up already went out");
    const second = drive(startPublish({ confirm: retry, facts: prepared.facts, inspection: round2, files }), github());
    const done = recordPublish(after, { ...second.session, ...second.threads, hash: "r2" });
    assert.equal(threadDecision(done, round2.published[0]).action, "replied", "the earlier follow-up is still remembered as sent");
    assert.deepEqual([publishState(round2, done).enabled, publishState(round2, done).label], [false, "Round 2 published"]);
  });

  test("a settled thread GitHub would not let the person resolve keeps its decision, instead of turning open again", () => {
    const threads = prepared.threads.map((x) => (x.id === "PRRT_kwDOK8n1Ac5mQ1aD" ? { ...x, startedByViewer: false, startedBy: "maria" } : x));
    const session = acceptThread(followUp(inRound2, "C1", "Still in alarm/."), "C4");
    const confirm = confirmModel({ inspection: round2, diff: diff2, session, ...prepared, threads });
    assert.equal(confirm.resolves.find((r) => r.publishedId === "C4").disabled, true);
    const result = drive(startPublish({ confirm, facts: prepared.facts, inspection: round2, files }), github());
    const after = recordPublish(session, { ...result.session, ...result.threads, hash: "r2" });
    assert.equal(threadDecision(after, round2.published[3]).action, "accept");
    assert.equal(inspectionCounts(round2, after, { refused: ["C4"] }).openThreads, 1, "only C3, which the person did not decide; not C4");
  });

  test("a second publish in the same round keeps the earlier published findings marked published", () => {
    let s = recordPublish(keepFinding(emptyInspectionSession(), "F1"), { hash: "h", verdict: "comment", findings: ["F1"] });
    s = recordPublish(keepFinding(s, "F3"), { hash: "h", verdict: "comment", findings: ["F3"] });
    assert.deepEqual(round1.findings.filter((f) => ["F1", "F3"].includes(f.id)).map((f) => findingDecision(s, f).state), ["published", "published"]);
  });

  test("the next round starts clean: thread decisions and the chosen verdict of the old round are not carried over", () => {
    const s = recordPublish(chooseVerdict(followUp(inRound2, "C1", "x"), "request-changes"), { hash: "r2", verdict: "comment", resolvedIds: [], unresolvedIds: ["C1"] });
    const r3 = bumpRound({ ...s, verdict: "approve" }, "r3");
    assert.deepEqual([r3.round, r3.threads, r3.verdict], [3, {}, null]);
    assert.equal(inspectionCounts(round2, r3).followUps, 0);
  });
});
