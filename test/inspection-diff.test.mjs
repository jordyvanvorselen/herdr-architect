import { test } from "node:test";
import assert from "node:assert/strict";
import { diffInspections, diffPlans, viewBanner, changedViewIds } from "../mods/architect/core/diff.js";
import { parsePlan } from "../mods/architect/core/plan.js";
import { parseInspection } from "../mods/architect/core/inspection.js";
import { fixture, hitsOf } from "./helpers.mjs";

const round1 = parseInspection(fixture("inspect-small/inspect-412.md"));
const round2 = parseInspection(fixture("inspect-round2/inspect-412.md"));

test("an unchanged inspection has no changes", () => {
  const d = diffInspections(round1, round1);
  assert.equal(d.changed, false);
  assert.deepEqual(changedViewIds(d), []);
});

test("since round 1: views by what they are, findings and published comments by id and text", () => {
  const d = diffInspections(round1, round2);
  assert.equal(d.changed, true);
  assert.deepEqual(d.views.map((v) => [v.id, v.beforeId ?? null, v.status]), [["V1", null, "new"], ["V2", "V1", "changed"], ["V2", null, "removed"]],
    "Review vs actual is new, the module map moved from V1 to V2 with a reworded claim, and round 1's flow view was dropped");
  assert.deepEqual(changedViewIds(d), ["V1", "V2"]);
  assert.deepEqual(d.findings, { added: [], removed: ["F2", "F3"], changed: ["F1"] }, "round 2 reuses F1 for a new finding, which shows as changed");
  assert.deepEqual(d.published.added, ["C1", "C2", "C3", "C4"]);
});

test("a new verdict or anchor on an unchanged diagram still marks the view, so the rail can dot it", () => {
  const before = parseInspection(fixture("inspect-plan-vs-actual/inspect-377.md"));
  const after = parseInspection(fixture("inspect-plan-vs-actual/inspect-377.md").replace("- verdict backend.retry: missing", "- verdict backend.retry: built differently"));
  const v2 = diffInspections(before, after).views[1];
  assert.deepEqual([v2.status, v2.sourceChanged, v2.annotationsChanged], ["changed", false, true]);
  assert.equal(viewBanner(v2, 1, { unit: "round" }), "Since round 1: anchors or verdicts changed");
});

test("objects are compared when both rounds compiled, and the banner counts rounds", () => {
  const before = parseInspection(fixture("inspect-small/inspect-412.md"));
  const after = parseInspection(fixture("inspect-small/inspect-412.md").replace("moment: StatusMoment {class: [store; new]}", "moment: StatusMoment {class: [store; new]}\n  retry: RetryPolicy {class: [service; new]}"));
  const d = diffInspections(before, after, {
    beforeHits: { V1: hitsOf({ id: "alarm.moment" }) },
    afterHits: { V1: hitsOf({ id: "alarm.moment" }, { id: "alarm.retry" }) },
  });
  assert.equal(viewBanner(d.views[0], 1, { unit: "round" }), "Since round 1: 1 new");
});

test("plans keep their version banner", () => {
  assert.equal(viewBanner({ status: "new" }, 2), "Since v2: new view");
});

const reviewVsActual = "### Review vs actual: Two of four published comments are settled\n\n```d2\nalarm: alarm\n```\n\n- verdict alarm: not fixed\n\n";

function withViewFirst(text, view) {
  return text.replace("## Views\n\n", "## Views\n\n" + view);
}

test("a view inserted first does not mark the views after it as changed", () => {
  const d = diffInspections(round1, parseInspection(withViewFirst(fixture("inspect-small/inspect-412.md"), reviewVsActual)));
  assert.deepEqual(d.views.map((v) => [v.id, v.beforeId ?? null, v.status]), [["V1", null, "new"], ["V2", "V1", "unchanged"], ["V3", "V2", "unchanged"]]);
  assert.deepEqual(changedViewIds(d), ["V1"]);
});

test("swapping two views changes neither", () => {
  const text = fixture("inspect-small/inspect-412.md");
  const [head, rest] = text.split("### Module map:");
  const [moduleMap, tail] = rest.split("### How it flows:");
  const [flow, after] = tail.split("## Findings");
  const swapped = parseInspection(head + "### How it flows:" + flow.trimEnd() + "\n\n### Module map:" + moduleMap.trimEnd() + "\n\n## Findings" + after);
  const d = diffInspections(round1, swapped);
  assert.deepEqual(d.views.map((v) => [v.id, v.beforeId, v.status]), [["V1", "V2", "unchanged"], ["V2", "V1", "unchanged"]]);
});

test("a reworded title still matches its view, as a changed view rather than a new one", () => {
  const after = parseInspection(withViewFirst(fixture("inspect-small/inspect-412.md"), reviewVsActual)
    .replace("### Module map: Status changes become recorded moments inside alarm", "### Module map: Moments are recorded inside alarm"));
  const moduleMap = diffInspections(round1, after).views.find((v) => v.title === "Moments are recorded inside alarm");
  assert.deepEqual([moduleMap.id, moduleMap.beforeId, moduleMap.status, moduleMap.titleChanged, moduleMap.sourceChanged], ["V2", "V1", "changed", true, false]);
});

test("two views of one kind with reworded titles are told apart by the objects they show", () => {
  const view = (title, a, b) => `### Module map: ${title}\n\n\`\`\`d2\n${a}: A\n${b}: B\n${a} -> ${b}\n\`\`\`\n\n`;
  const doc = (views) => `# PR #7: Split\n\n> base main · head split · commit abc1234 · 2 files\n\n## Views\n\n${views}## Findings\n`;
  const before = parseInspection(doc(view("Payments are split", "payments", "ledger") + view("Refunds move", "refunds", "queue")));
  const after = parseInspection(doc(view("Refunds now queue", "refunds", "queue") + view("Payments split off", "payments", "ledger")));
  const d = diffInspections(before, after);
  assert.deepEqual(d.views.map((v) => [v.id, v.beforeId, v.status]), [["V1", "V2", "changed"], ["V2", "V1", "changed"]]);
  assert.ok(d.views.every((v) => !v.sourceChanged), "each view is paired with the one that has the same diagram");
});

test("compiled objects are compared between the matched views, whatever their position", () => {
  const after = parseInspection(withViewFirst(fixture("inspect-small/inspect-412.md"), reviewVsActual)
    .replace("moment: StatusMoment {class: [store; new]}", "moment: StatusMoment {class: [store; new]}\n  retry: RetryPolicy {class: [service; new]}"));
  const d = diffInspections(round1, after, {
    beforeHits: { V1: hitsOf({ id: "alarm.moment" }) },
    afterHits: { V2: hitsOf({ id: "alarm.moment" }, { id: "alarm.retry" }) },
  });
  assert.equal(viewBanner(d.views[1], 1, { unit: "round" }), "Since round 1: 1 new");
});

test("plans still match views by position: an inserted view marks the ones after it", () => {
  const plan = (views) => `# Plan\n\n## Views\n\n${views}## Steps\n\n1. Build it\n`;
  const view = (kind, id) => `### ${kind}: ${id}\n\n\`\`\`d2\n${id}: ${id}\n\`\`\`\n\n`;
  const before = parsePlan(plan(view("Module map", "a")));
  const after = parsePlan(plan(view("How it flows", "b") + view("Module map", "a")));
  assert.deepEqual(diffPlans(before, after).views.map((v) => [v.id, v.status]), [["V1", "changed"], ["V2", "new"]]);
});
