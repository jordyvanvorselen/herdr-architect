import { test } from "node:test";
import assert from "node:assert/strict";
import { diffInspections, viewBanner, changedViewIds } from "../mods/architect/core/diff.js";
import { parseInspection } from "../mods/architect/core/inspection.js";
import { fixture, hitsOf } from "./helpers.mjs";

const round1 = parseInspection(fixture("inspect-small/inspect-412.md"));
const round2 = parseInspection(fixture("inspect-round2/inspect-412.md"));

test("an unchanged inspection has no changes", () => {
  const d = diffInspections(round1, round1);
  assert.equal(d.changed, false);
  assert.deepEqual(changedViewIds(d), []);
});

test("since round 1: views by id, findings and published comments by id and text", () => {
  const d = diffInspections(round1, round2);
  assert.equal(d.changed, true);
  assert.deepEqual(d.views.map((v) => [v.id, v.status]), [["V1", "changed"], ["V2", "changed"]]);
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
