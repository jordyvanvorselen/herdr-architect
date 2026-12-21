import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  viewTree, triage, objectBadges, findingsColumn, stepFinding, viewIndexForObject, landing, moduleFiles, prSize, shortPath,
} from "../mods/architect/core/inspection-view.js";
import { parseInspection } from "../mods/architect/core/inspection.js";
import { parseDiff } from "../mods/architect/core/diffmap.js";
import { emptyInspectionSession, keepFinding, dismissFinding, toggleSeen } from "../mods/architect/core/session.js";
import { fixture } from "./helpers.mjs";

const large = parseInspection(fixture("inspect-large/inspect-518.md"));
const largeDiff = parseDiff(fixture("inspect-large/inspect-518.diff"));
const small = parseInspection(fixture("inspect-small/inspect-412.md"));
const smallDiff = parseDiff(fixture("inspect-small/inspect-412.diff"));
const fresh = emptyInspectionSession();

describe("the rail's view tree", () => {
  test("a detail view nests under the module map it details, labelled by its module", () => {
    const tree = viewTree(large.views);
    assert.equal(tree[0].depth, 0);
    assert.deepEqual([tree[1].depth, tree[1].parent, tree[1].label], [1, 0, "alarm"], "Module map › alarm sits under view 1");
  });

  test("a detail view without its overview stays at the top, so no view disappears from the rail", () => {
    const tree = viewTree([{ kind: "Module map › alarm" }, { kind: "Events" }]);
    assert.deepEqual(tree.map((n) => [n.depth, n.label]), [[0, "Module map › alarm"], [0, "Events"]]);
  });
});

describe("triage in words", () => {
  test("real, what happens when not fixed and the fix size read at a glance", () => {
    const t = triage(large.findings.find((f) => f.id === "F2"));
    assert.deepEqual([t.real, t.fix], ["Real", "~15 lines"]);
    assert.match(t.unfixed, /lost/);
  });

  test("a finding the agent did not triage says so instead of pretending it is real", () => {
    assert.equal(triage({ real: null, fixLines: null, fix: null }).real, "Not triaged");
  });
});

describe("badges and the findings column", () => {
  test("badges count the findings still in play and empty as the person dismisses them", () => {
    const before = objectBadges(large, fresh).get("alarm");
    assert.deepEqual(before, { count: 2, undecided: 2 });
    const after = objectBadges(large, dismissFinding(keepFinding(fresh, "F1"), "F2")).get("alarm");
    assert.deepEqual(after, { count: 1, undecided: 0 }, "kept still counts, dismissed does not");
  });

  test("not-real findings are not in a badge: the agent already set them aside", () => {
    assert.equal(objectBadges(large, fresh).get("element"), undefined);
  });

  test("selecting an object narrows the column to its findings", () => {
    const col = findingsColumn(large, fresh, { object: "element" });
    assert.deepEqual(col.review.map((x) => x.finding.id), []);
    assert.deepEqual(col.notReal.map((x) => x.finding.id), ["F3"]);
  });

  test("every finding decided reads as handled; n and p step only through the visible ones", () => {
    let s = fresh;
    for (const f of large.findings) s = keepFinding(s, f.id);
    const col = findingsColumn(large, s);
    assert.equal(col.handled, true);
    assert.equal(col.order.includes("F3"), false, "the collapsed not-real group is skipped");
    assert.equal(findingsColumn(large, s, { showNotReal: true }).order.includes("F3"), true);
  });

  test("stepping stops at the ends instead of wrapping, so a held key does not loop", () => {
    assert.equal(stepFinding(["F1", "F2"], null, 1), "F1");
    assert.equal(stepFinding(["F1", "F2"], "F2", 1), "F2");
    assert.equal(stepFinding(["F1", "F2"], null, -1), "F2");
    assert.equal(stepFinding([], null, 1), null);
  });
});

describe("drift from an approved plan", () => {
  const pva = parseInspection(fixture("inspect-plan-vs-actual/inspect-377.md"));
  test("a drift finding shows its verdict where a triaged one shows real or not", () => {
    const f = pva.findings.find((x) => x.drift);
    assert.ok(f, "the fixture has drift");
    const t = triage(f);
    assert.equal(t.drift, true);
    assert.match(t.real, new RegExp(f.verdict.verdict));
  });

  test("drift counts as undecided in the column, so it agrees with the footer's count", () => {
    const col = findingsColumn(pva, fresh);
    const drift = pva.findings.filter((x) => x.drift).length;
    assert.equal(col.drift.length, drift);
    assert.ok(col.undecided >= drift);
    assert.ok(col.order.includes(pva.findings.find((x) => x.drift).id), "n and p reach drift findings too");
  });
});

describe("the view that holds an object", () => {
  test("the current view wins when it has the object; otherwise the first view that has it", () => {
    const byView = new Map([[large.views[0].id, new Set(["alarm"])], [large.views[1].id, new Set(["alarm", "moment"])]]);
    assert.equal(viewIndexForObject(large.views, "alarm", { objectsByView: byView, current: 1 }), 1);
    assert.equal(viewIndexForObject(large.views, "moment", { objectsByView: byView, current: 0 }), 1);
  });

  test("before the diagrams compile, anchors tell where an object is", () => {
    assert.equal(viewIndexForObject(large.views, "listener.status", { current: 0 }), 1);
    assert.equal(viewIndexForObject(large.views, "nowhere"), null);
  });
});

describe("where a comment lands", () => {
  test("the popup shows the proposed place with lines from the stored diff, and other files of the module to move to", () => {
    const l = landing(large, largeDiff, { objectId: "alarm", viewId: large.views[0].id });
    assert.equal(l.current.path, "alarm/moment/StatusMoment.kt");
    assert.ok(l.current.lines.length > 0, "a few lines of the place");
    assert.ok(l.options.length > 1, "the other files of alarm");
    assert.ok(l.options.every((o) => o.path.startsWith("alarm/") || o.path.startsWith("test/alarm/")));
  });

  test("a place the person picked is kept as the current one", () => {
    const l0 = landing(large, largeDiff, { objectId: "alarm" });
    const other = l0.options[1];
    assert.equal(landing(large, largeDiff, { objectId: "alarm", chosen: other.placement }).current.path, other.path);
  });

  test("without a stored diff there is nothing to show, and the popup says so instead", () => {
    assert.equal(landing(large, null, { objectId: "alarm" }), null);
  });
});

describe("the overview's files by module", () => {
  test("files group by module, set-aside files stay listed, and seen marks show", () => {
    const groups = moduleFiles(large, largeDiff, large.views[0], toggleSeen(fresh, "notify"));
    const ids = groups.map((g) => g.objectId);
    assert.ok(ids.includes("alarm") && ids.includes("aside"));
    assert.equal(groups.find((g) => g.objectId === "aside").aside, true);
    assert.equal(groups.find((g) => g.objectId === "notify").seen, true);
    const listed = groups.reduce((n, g) => n + g.files.length, 0);
    assert.ok(listed >= largeDiff.files.length, "every changed file is somewhere in the list");
  });

  test("a view without file groups has no file list", () => {
    assert.deepEqual(moduleFiles(small, smallDiff, small.views.find((v) => !v.files.length && !v.aside.length), fresh), []);
  });

  test("the PR's size and short paths for cards", () => {
    assert.match(prSize(smallDiff), /^\d+ files? · \+\d+ −\d+$/);
    assert.equal(prSize(null), null);
    assert.equal(shortPath("alarm/listener/StatusListener.kt"), "…/listener/StatusListener.kt");
  });
});
