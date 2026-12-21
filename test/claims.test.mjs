import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { matchingFinding,
  driftColumn, planReference, planApproval, verdictTally, publishedColumn, publishedObject, publishedAuthor, commitsSince, shortDate,
} from "../mods/architect/core/claims.js";
import { parseInspection, parseHonoured } from "../mods/architect/core/inspection.js";
import { lintInspection } from "../mods/architect/core/inspection-lint.js";
import { emptyInspectionSession, keepFinding, dismissFinding, followUp, letGo, acceptThread } from "../mods/architect/core/session.js";
import { parsePublishedRecord } from "../mods/architect/core/published-record.js";
import { fixture } from "./helpers.mjs";

const fresh = emptyInspectionSession();
const NOW = Date.parse("2026-12-21T12:00:00Z");
const pvaText = fixture("inspect-plan-vs-actual/inspect-377.md");
const pva = parseInspection(pvaText);
const pvaView = pva.views.find((v) => v.verdictKind === "plan");
const withLines = parseInspection(pvaText.replace("- anchor backend.api: symbol src/export/ExportApi.kt#requestExport\n- anchor backend.worker",
  "- plan: \"CSV export of installation events\" v3, approved 2026-12-12, steps 2 and 3\n- decision D1 Run in a background job: honoured\n- decision D2 Keep the old endpoint: not honoured, removed in ExportApi\n- anchor backend.api: symbol src/export/ExportApi.kt#requestExport\n- anchor backend.worker"));
const linedView = withLines.views.find((v) => v.verdictKind === "plan");
const round2 = parseInspection(fixture("inspect-round2/inspect-412.md"));
const reviewView = round2.views.find((v) => v.verdictKind === "review");

describe("the Drift column of Plan vs actual", () => {
  test("drift cards are grouped missing, built differently, unplanned; as planned is kept apart to collapse", () => {
    const col = driftColumn(pva, fresh, pvaView);
    assert.deepEqual(col.groups.map((g) => [g.title, g.items.map((x) => x.objectId)]), [
      ["Missing", ["backend.retry"]], ["Built differently", ["backend.worker"]], ["Unplanned", ["audit"]],
    ]);
    assert.deepEqual(col.asPlanned.map((x) => x.objectId), ["backend.api", "backend.jobs", "(backend.api -> backend.jobs)[0]"]);
  });

  test("each drift card carries the drift finding about its object, so Comment and Dismiss decide that finding", () => {
    const col = driftColumn(pva, fresh, pvaView);
    const missing = col.groups[0].items[0];
    assert.equal(missing.finding.id, "F1");
    assert.equal(missing.decision.state, "open", "drift is a draft: nothing is published until the person keeps it");
    assert.equal(missing.note, "planned in step 3 and not in this PR", "the finding's own note says more than the bare verdict line");
    assert.deepEqual(col.order, ["F1", "F2", "F3"], "n and p step through the drift cards in the order they show");
  });

  test("the tally counts verdicts on objects in the fixed order ✓ ~ ✗ +", () => {
    assert.deepEqual(verdictTally(pvaView).map((t) => [t.symbol, t.count]), [["✓", 3], ["~", 1], ["✗", 1], ["+", 1]]);
  });

  test("selecting an object narrows the column to its drift", () => {
    const col = driftColumn(pva, fresh, pvaView, { object: "backend.worker" });
    assert.deepEqual(col.groups.map((g) => g.items.map((x) => x.key)), [["F2"]]);
  });

  test("a kept drift item counts as decided; a dismissed one too", () => {
    const s = dismissFinding(keepFinding(fresh, "F1"), "F2");
    assert.equal(driftColumn(pva, s, pvaView).undecided, 1, "only F3 is still undecided");
  });

  test("a drift finding about an object without a verdict line still shows, under its own verdict", () => {
    const noVerdicts = { ...pvaView, verdicts: [] };
    const col = driftColumn(pva, fresh, noVerdicts);
    assert.deepEqual(col.groups.flatMap((g) => g.items.map((x) => x.key)), ["F1", "F2", "F3"]);
  });

  test("objects get their diagram label when the tab knows it", () => {
    const col = driftColumn(pva, fresh, pvaView, { labels: new Map([["backend.retry", "Retry scheduler"]]) });
    assert.equal(col.groups[0].items[0].label, "Retry scheduler");
  });
});

describe("the plan a Plan vs actual view judges", () => {
  test("read from the header when the view has no plan line: title, version and the steps this PR covers", () => {
    const p = planReference(pva, pvaView, { now: NOW });
    assert.deepEqual([p.title, p.version, p.steps, p.stepsText, p.approved], ["CSV export of installation events", 3, [1, 2, 3], "steps 1 to 3", null]);
  });

  test("the view's own plan line wins, with the approval date", () => {
    const p = planReference(withLines, linedView, { now: NOW });
    assert.deepEqual([p.version, p.approved, p.steps], [3, "12 Dec", [2, 3]]);
  });

  test("the plan's own state fills in the approval date the text leaves out, only for the same version", () => {
    const approval = planApproval({ history: [{ kind: "review", version: 2, at: 1 }, { kind: "approval", version: 3, at: Date.parse("2026-12-12T10:00:00Z") }] }, 3);
    assert.equal(planReference(pva, pvaView, { approval, now: NOW }).approved, "12 Dec");
    assert.equal(planReference(pva, pvaView, { approval: { version: 2, at: 5 }, now: NOW }).approved, null, "an approval of another version says nothing about v3");
  });

  test("decisions answered during planning are checked as honoured or not", () => {
    const col = driftColumn(withLines, fresh, linedView);
    assert.deepEqual(col.decisions, [
      { id: "D1", label: "Run in a background job", honoured: true, note: null },
      { id: "D2", label: "Keep the old endpoint", honoured: false, note: "removed in ExportApi" },
    ]);
    assert.equal(linedView.prose.includes("- plan:"), false, "plan and decision lines are data, not prose under the title");
  });

  test("honoured reads words and symbols; anything else is reported by the checks", () => {
    assert.deepEqual([parseHonoured("✓").honoured, parseHonoured("Not honored, gone").honoured, parseHonoured("maybe").honoured], [true, false, null]);
    const bad = parseInspection(pvaText.replace("- verdict backend.api: as planned", "- verdict backend.api: as planned\n- decision D1: perhaps"));
    const issues = lintInspection(bad, {}, {});
    assert.ok(issues.some((i) => i.rule === "decision" && i.severity === "error"), "an unreadable decision line is an error the agent fixes");
  });

  test("dates read as a short day and month, with the year only when it is another year", () => {
    assert.deepEqual([shortDate("2026-12-12", NOW), shortDate("2025-03-01", NOW), shortDate("soon", NOW)], ["12 Dec", "1 Mar 2025", null]);
  });
});

describe("the Published column of round 2", () => {
  test("not fixed and disputed come first; fixed as stated is collapsed and left out of n and p", () => {
    const col = publishedColumn(round2, fresh, { view: reviewView });
    assert.deepEqual(col.groups.map((g) => [g.title, g.open, g.items.map((x) => x.published.id)]), [
      ["Not fixed", true, ["C1"]], ["Disputed", true, ["C3"]], ["Fixed differently", true, ["C4"]], ["Fixed as stated", false, ["C2"]],
    ]);
    assert.deepEqual(col.order, ["thread:C1", "thread:C3", "thread:C4"]);
    assert.deepEqual(col.tally.map((t) => [t.symbol, t.count]), [["✓", 1], ["~", 1], ["✗", 1], ["?", 1]]);
    assert.equal(col.round, 1);
  });

  test("each comment is tied to the object of the view that carries its verdict, so selecting it outlines that object", () => {
    const ids = Object.fromEntries(round2.published.map((c) => [c.id, publishedObject(c, reviewView)]));
    assert.deepEqual(ids, { C1: "alarm.moment", C2: "alarm.listener", C3: "notify.handler", C4: "alarm.recorder" });
  });

  test("what the person decided travels with the card", () => {
    const s = letGo(followUp(fresh, "C1", "It is still in alarm/."), "C3");
    const items = publishedColumn(round2, s, { view: reviewView }).items;
    const by = Object.fromEntries(items.map((x) => [x.published.id, x.decision.action]));
    assert.deepEqual(by, { C1: "follow-up", C2: null, C3: "let-go", C4: null });
  });

  test("a thread the person can't resolve says why, once GitHub was asked; before that only a missing thread id says so", () => {
    const noThread = { ...round2, published: round2.published.map((c) => (c.id === "C3" ? { ...c, thread: null } : c)) };
    const before = publishedColumn(noThread, fresh, { view: reviewView }).items;
    assert.deepEqual(before.map((x) => !!x.refusal), [false, false, true, false]);
    const threads = round2.published.map((c) => ({ id: c.thread, isResolved: false, startedByViewer: c.id !== "C4", startedBy: c.id === "C4" ? "maria" : "you", viewerCanResolve: true }));
    const after = publishedColumn(round2, fresh, { view: reviewView, threads }).items;
    assert.match(after.find((x) => x.published.id === "C4").refusal, /Started by maria/);
  });

  test("yours or AI comes from the record; a thread started on GitHub directly is marked as such", () => {
    const record = parsePublishedRecord(fixture("publish/published-round1.md"));
    const who = Object.fromEntries(round2.published.map((c) => [c.id, publishedAuthor(c, record)]));
    assert.equal(who.C4.github, true, "C4's note says it was written on GitHub directly");
    assert.ok(["yours", "AI"].includes(who.C1.author));
  });

  test("accepting a comment that was fixed differently resolves it; the column shows the decision", () => {
    const col = publishedColumn(round2, acceptThread(fresh, "C4"), { view: reviewView });
    assert.equal(col.items.find((x) => x.published.id === "C4").decision.resolve, true);
  });

  test("commits since the review: what the agent wrote, else the two commits from the record", () => {
    assert.equal(commitsSince(round2), "3 commits since your review");
    const quiet = { ...round2, summary: null, commit: "bbbbbbb1111" };
    assert.equal(commitsSince(quiet, { reviews: [{ commit: "aaaaaaa" }] }), "New commits since your review (aaaaaaa → bbbbbbb)");
    assert.equal(commitsSince(quiet, null), null);
  });
});

test("a verdict line takes the drift finding on its object whose verdict and note match it, so two drifts on one object each keep their own finding", () => {
  const findings = [
    { id: "F2", object: "limiter", verdict: { verdict: "built differently", note: "counts per key and full URL path" } },
    { id: "F3", object: "limiter", verdict: { verdict: "built differently", note: "step 1 says one line per key per minute" } },
  ];
  assert.equal(matchingFinding(findings, { objectId: "limiter", verdict: "built differently", note: "logs every request over the limit instead of once per key per minute" }).id, "F3");
  assert.equal(matchingFinding(findings, { objectId: "limiter", verdict: "built differently", note: "counts per key and URL path" }).id, "F2");
  assert.equal(matchingFinding(findings, { objectId: "router", verdict: "built differently", note: "x" }), null, "never a finding on another object");
});
