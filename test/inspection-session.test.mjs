import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  emptyInspectionSession, parseInspectionSession, bumpRound, baseRound, findingDecision, keepFinding, dismissFinding, editFinding,
  resetFinding, groupFindings, upsertComment, placeComment, toggleSeen, isSeen, chooseVerdict, defaultVerdict, reviewVerdict,
  threadDecision, followUp, acceptThread, letGo, clearThread, setResolve, inspectionCounts, publishState, pruneInspectionDraft,
  recordPublish, emptySession, sessionKind, parseSession as parsePlanSession,
} from "../mods/architect/core/session.js";
import { parseInspection } from "../mods/architect/core/inspection.js";
import { fixture } from "./helpers.mjs";

const round1 = parseInspection(fixture("inspect-small/inspect-412.md"));
const round2 = parseInspection(fixture("inspect-round2/inspect-412.md"));
const [F1, F2] = round1.findings;
const C = Object.fromEntries(round2.published.map((c) => [c.id, c]));
const fresh = emptyInspectionSession();

describe("findings", () => {
  test("nothing publishes unless kept: a fresh finding is open, and one triaged \"no\" starts dismissed", () => {
    assert.equal(findingDecision(fresh, F1).state, "open");
    assert.equal(findingDecision(fresh, F2).state, "dismissed");
    assert.equal(inspectionCounts(round1, fresh).comments, 0);
  });

  test("keep, dismiss and reset", () => {
    assert.equal(findingDecision(keepFinding(fresh, "F1"), F1).state, "kept");
    assert.equal(findingDecision(keepFinding(fresh, "F2"), F2).state, "kept", "the person can overrule the agent's triage");
    assert.equal(findingDecision(dismissFinding(fresh, "F1"), F1).state, "dismissed");
    assert.equal(findingDecision(resetFinding(keepFinding(fresh, "F2"), "F2"), F2).state, "dismissed");
  });

  test("editing a finding keeps it with the person's text exactly as typed; clearing the edit goes back to the agent's text, still kept", () => {
    const edited = editFinding(fresh, "F1", "  Please keep failed changes in a dead-letter store. ");
    assert.deepEqual(findingDecision(edited, F1), { state: "kept", text: "  Please keep failed changes in a dead-letter store. ", edited: true, byAgent: false }, "G1: the edit is the person's own text, so its whitespace goes to GitHub as typed");
    assert.deepEqual(findingDecision(editFinding(edited, "F1", ""), F1), { state: "kept", text: F1.body, edited: false, byAgent: false });
    assert.deepEqual(findingDecision(editFinding(edited, "F1", " \n "), F1).text, F1.body, "only an all-whitespace edit counts as empty");
  });

  test("groups: unsure first because it asks for judgement, then real ones; not-real ones collapse into their own group", () => {
    const g = groupFindings(round1, fresh);
    assert.deepEqual(g.review.map((x) => x.finding.id), ["F3", "F1"]);
    assert.deepEqual(g.notReal.map((x) => x.finding.id), ["F2"]);
    assert.deepEqual(g.drift, []);
  });

  test("drift findings of Plan vs actual get their own group", () => {
    const pva = parseInspection(fixture("inspect-plan-vs-actual/inspect-377.md"));
    const g = groupFindings(pva, fresh);
    assert.deepEqual(g.drift.map((x) => x.finding.id), ["F1", "F2", "F3"]);
    assert.deepEqual(g.review.map((x) => x.finding.id), ["F4"]);
    assert.equal(g.drift[0].decision.state, "open", "drift is a draft: it becomes a comment only when kept");
  });
});

describe("the person's comments", () => {
  test("keep their chosen placement, and the placement can be changed in the popup", () => {
    const placement = { path: "alarm/moment/StatusMoment.kt", kind: "file" };
    let s = upsertComment(fresh, { id: "c1", target: { objectId: "alarm" }, text: "Belongs in element", placement, at: 1 });
    assert.deepEqual(s.comments[0], { id: "c1", target: { objectId: "alarm" }, text: "Belongs in element", at: 1, placement });
    s = placeComment(s, "c1", { path: "alarm/moment/StatusMomentRecorder.kt", kind: "file" });
    assert.equal(s.comments[0].placement.path, "alarm/moment/StatusMomentRecorder.kt");
  });

  test("plan comments look exactly as before when no placement is given", () => {
    assert.deepEqual(upsertComment(emptySession(), { id: "c1", target: "V1", text: "x", at: 1 }).comments[0], { id: "c1", target: "V1", text: "x", at: 1 });
  });
});

describe("seen modules", () => {
  test("toggle on and off", () => {
    const s = toggleSeen(fresh, "alarm");
    assert.equal(isSeen(s, "alarm"), true);
    assert.equal(isSeen(toggleSeen(s, "alarm"), "alarm"), false);
  });
});

describe("verdict", () => {
  test("defaults to Comment in round 1", () => {
    assert.equal(reviewVerdict(round1, fresh), "comment");
  });

  test("choosing sets it, choosing it again goes back to the default; unknown verdicts are ignored", () => {
    const s = chooseVerdict(fresh, "request-changes");
    assert.equal(reviewVerdict(round1, s), "request-changes");
    assert.equal(chooseVerdict(s, "request-changes").verdict, null);
    assert.equal(chooseVerdict(fresh, "merge"), fresh);
  });

  test("round 2 defaults to Approve once every published comment is settled and nothing new is raised", () => {
    assert.equal(defaultVerdict(round2, fresh), "comment", "C1 is not fixed, C3 disputed, C4 not yet accepted");
    let s = letGo(fresh, "C1");
    s = letGo(s, "C3");
    s = acceptThread(s, "C4");
    assert.equal(defaultVerdict(round2, s), "approve", "C2 is fixed as stated and pre-ticked");
    assert.equal(defaultVerdict(round2, setResolve(s, "C2", false)), "comment", "unticking C2 means it is not settled");
    assert.equal(defaultVerdict(round2, keepFinding(s, "F1")), "comment", "a kept new finding raises something");
    assert.equal(defaultVerdict(round2, upsertComment(s, { id: "c", target: "x", text: "One more thing" })), "comment", "so does a new comment of the person's own");
  });
});

describe("round 2 threads", () => {
  test("fixed as stated is pre-ticked to resolve and can be unticked", () => {
    assert.deepEqual(threadDecision(fresh, C.C2), { action: null, text: null, resolve: true, settled: true });
    assert.deepEqual(threadDecision(setResolve(fresh, "C2", false), C.C2), { action: null, text: null, resolve: false, settled: false });
  });

  test("other verdicts stay open until the person acts", () => {
    assert.deepEqual(threadDecision(fresh, C.C1), { action: null, text: null, resolve: false, settled: false });
  });

  test("follow up replies without resolving; empty text withdraws it", () => {
    const s = followUp(fresh, "C1", "It is still in alarm/.");
    assert.deepEqual(threadDecision(s, C.C1), { action: "follow-up", text: "It is still in alarm/.", resolve: false, settled: false });
    assert.equal(threadDecision(followUp(s, "C1", " "), C.C1).action, null);
    assert.equal(setResolve(s, "C1", true), s, "a thread being followed up is not resolved in the same breath");
  });

  test("accept and let it go resolve the thread; clear undoes", () => {
    assert.equal(threadDecision(acceptThread(fresh, "C4"), C.C4).resolve, true);
    assert.equal(threadDecision(letGo(fresh, "C3"), C.C3).resolve, true);
    assert.equal(threadDecision(clearThread(letGo(fresh, "C3"), "C3"), C.C3).resolve, false);
  });
});

describe("publish state", () => {
  test("round 1 counts mine, AI kept and not real, and the button counts the comments", () => {
    let s = upsertComment(fresh, { id: "c1", target: "alarm", text: "Belongs in element" });
    s = keepFinding(s, "F1");
    const st = publishState(round1, s);
    assert.equal(st.summary, "1 mine · 1 AI kept · 1 not real");
    assert.deepEqual([st.enabled, st.label, st.verdict], [true, "Publish review · 2 comments", "comment"]);
  });

  test("an empty Comment review is not offered", () => {
    assert.deepEqual([publishState(round1, fresh).enabled, publishState(round1, fresh).summary], [false, "1 not real"]);
  });

  test("U6: only the person's own dismissals count as dismissed; the agent's \"not real\" ones are counted as not real", () => {
    assert.deepEqual([inspectionCounts(round1, fresh).dismissed, inspectionCounts(round1, fresh).notReal], [0, 1], "before the person acts nothing is dismissed by them");
    const s = dismissFinding(dismissFinding(fresh, "F1"), "F2");
    assert.deepEqual([inspectionCounts(round1, s).dismissed, inspectionCounts(round1, s).notReal], [2, 0], "dismissing the agent's not-real finding makes it the person's decision");
    assert.equal(publishState(round1, dismissFinding(fresh, "F1")).summary, "1 dismissed · 1 not real");
  });

  test("U1: after a round is published there is nothing \"to decide\", and the person's dismissals stay dismissed", () => {
    const s = recordPublish(dismissFinding(keepFinding(fresh, "F1"), "F3"), { hash: "h1", verdict: "comment", findings: ["F1"], comments: 1, at: 5 });
    assert.equal(findingDecision(s, round1.findings.find((f) => f.id === "F3")).state, "dismissed", "a dismissed finding must not come back as undecided after publishing");
    assert.equal(findingDecision(s, F1).state, "published");
    assert.equal(publishState(round1, s).toDecide, 0, "the calm published state does not nag");
    assert.equal(publishState(round1, fresh).toDecide, 2, "before publishing the undecided findings are counted");
  });

  test("a leftover marker of an earlier publish keeps the button on to record it, even when nothing new is drafted", () => {
    const s = recordPublish(keepFinding(fresh, "F1"), { hash: "h1", verdict: "comment", findings: ["F1"], comments: 1, at: 5 });
    assert.deepEqual([publishState(round1, s, { leftover: true }).enabled, publishState(round1, s, { leftover: true }).label], [true, "Record the last publish"]);
  });

  test("round 2 counts follow-ups, threads to resolve and open ones, and names the round and verdict", () => {
    const s = followUp(fresh, "C1", "Still in alarm/.");
    const st = publishState(round2, s);
    assert.equal(st.summary, "1 follow-up · 1 thread to resolve · 2 open");
    assert.equal(st.label, "Publish round 2 · Comment");
  });

  test("after publishing, the button says so until something new is drafted", () => {
    const published = recordPublish(keepFinding(fresh, "F1"), { hash: "h1", verdict: "comment", findings: ["F1"], comments: 1, at: 5 });
    assert.deepEqual([publishState(round1, published).enabled, publishState(round1, published).label], [false, "Round 1 published"]);
    assert.equal(findingDecision(published, F1).state, "published", "a published finding is not offered again in the same round");
    assert.equal(publishState(round1, keepFinding(published, "F3")).enabled, true);
  });
});

describe("rounds", () => {
  test("the inspection changing after a publish is round 2, compared with round 1; decisions and seen marks start over", () => {
    let s = toggleSeen(keepFinding(fresh, "F1"), "alarm");
    s = recordPublish(s, { hash: "h1", verdict: "comment", findings: ["F1"] });
    assert.equal(bumpRound(s, "h1"), s, "the same text is still round 1");
    const r2 = bumpRound(toggleSeen(s, "notify"), "h2");
    assert.deepEqual([r2.round, baseRound(r2), r2.seen, r2.findings], [2, 1, [], {}]);
    assert.equal(findingDecision(r2, F1).state, "open", "round 2 may reuse F1 for a new finding");
    assert.equal(bumpRound(r2, "h3").round, 2, "later edits stay in round 2 until it is published");
  });

  test("nothing published yet: round 1, no base", () => {
    assert.deepEqual([bumpRound(fresh, "x").round, baseRound(fresh)], [1, null]);
  });

  test("recordPublish clears the draft and keeps a history", () => {
    let s = followUp(chooseVerdict(upsertComment(fresh, { id: "c", target: "x", text: "y" }), "approve"), "C1", "z");
    s = recordPublish(s, { hash: "h", verdict: "approve", comments: 1, replies: 1, resolved: 0, url: "https://github.com/o/r/pull/412#pullrequestreview-1", at: 9 });
    assert.deepEqual([s.comments, s.threads, s.verdict, s.findings], [[], {}, null, {}]);
    const during = recordPublish(upsertComment(upsertComment(fresh, { id: "a", target: "x", text: "posted" }), { id: "b", target: "x", text: "written while publishing" }), { hash: "h", verdict: "comment", commentIds: ["a"] });
    assert.deepEqual(during.comments.map((c) => c.id), ["b"], "a comment written while the publish ran stays in the draft");
    assert.deepEqual(s.published, { round: 1, hash: "h", at: 9, verdict: "approve", findings: [], comments: 1, replies: 1, resolved: 0, url: "https://github.com/o/r/pull/412#pullrequestreview-1" });
    assert.equal(s.history.length, 1);
  });
});

describe("state.json", () => {
  test("S7: a plan's session is never read as an inspection's, and an inspection's never as a plan's", () => {
    const planState = JSON.stringify({ version: 3, chosen: { D1: 0 }, comments: [{ id: "p1", target: "V1", text: "plan comment" }], sent: null, history: [] });
    assert.deepEqual(parseInspectionSession(planState), fresh, "the Inspection tab must not pick up a plan's comments as its own");
    const inspectionState = JSON.stringify({ ...fresh, comments: [{ id: "c1", target: {}, text: "inspection comment" }] });
    assert.deepEqual(parsePlanSession(inspectionState), emptySession(), "the Plan tab must not pick up an inspection's draft either");
    assert.equal(sessionKind(JSON.parse(planState)), "plan");
    assert.equal(sessionKind(JSON.parse(inspectionState)), "inspection");
  });

  test("unreadable state starts a fresh draft instead of breaking the tab", () => {
    assert.deepEqual(parseInspectionSession("{oops"), fresh);
    assert.deepEqual(parseInspectionSession(""), fresh);
    assert.equal(parseInspectionSession(JSON.stringify({ round: 3 })).round, 3);
  });

  test("decisions for findings and threads the inspection no longer has are dropped", () => {
    const s = keepFinding(followUp(keepFinding(fresh, "F9"), "C9", "gone"), "F1");
    const pruned = pruneInspectionDraft(s, round1);
    assert.deepEqual([Object.keys(pruned.findings), Object.keys(pruned.threads)], [["F1"], []]);
    assert.equal(pruneInspectionDraft(keepFinding(fresh, "F1"), round1).findings.F1.state, "kept");
  });
});
