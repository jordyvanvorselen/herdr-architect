import { test } from "node:test";
import assert from "node:assert/strict";
import { parsePlan } from "../mods/architect/core/plan.js";
import { parseHits } from "../mods/architect/core/hits.js";
import { diffPlans, diffObjects, changedViewIds, viewBanner, objectChangeMap } from "../mods/architect/core/diff.js";
import { fixture } from "./helpers.mjs";

const v1Text = fixture("csv-export/plan.md");
const before = parsePlan(v1Text);
const beforeHits = { V1: parseHits(fixture("svg/what-changes.svg")) };

function revise(edits) {
  let text = v1Text;
  for (const [a, b] of edits) {
    assert.ok(text.includes(a), `fixture contains ${a}`);
    text = text.replace(a, b);
  }
  return parsePlan(text);
}

function reviseHits(fn) {
  const hits = structuredClone(beforeHits.V1);
  fn(hits.regions);
  return { V1: hits };
}

test("an unchanged plan has no changes", () => {
  const diff = diffPlans(before, parsePlan(v1Text), { beforeHits, afterHits: beforeHits });
  assert.equal(diff.changed, false);
  assert.deepEqual(changedViewIds(diff), []);
  assert.equal(viewBanner(diff.views[0], 1), null);
});

test("objects are compared by d2 id: added, removed, and changed when the label or the status class differs", () => {
  const after = revise([["worker: Export worker {class: [service; new]}", "worker: Export worker pool {class: [service; new]}"]]);
  const afterHits = reviseHits((regions) => {
    regions.find((r) => r.id === "backend.worker").label = "Export worker pool";
    regions.find((r) => r.id === "backend.api").classes = ["service", "new"];
    regions.splice(regions.findIndex((r) => r.id === "legacy"), 1);
    regions.push({ id: "cache", kind: "shape", classes: ["store", "new"], label: "Cache", box: { x: 0, y: 0, w: 1, h: 1 }, labelBox: null });
  });
  const diff = diffPlans(before, after, { beforeHits, afterHits });
  const v1 = diff.views[0];
  assert.equal(v1.status, "changed");
  assert.deepEqual(v1.objects.added.map((o) => o.id), ["cache"]);
  assert.deepEqual(v1.objects.removed.map((o) => o.id), ["legacy"]);
  assert.deepEqual(v1.objects.changed.map((o) => o.id).sort(), ["backend.api", "backend.worker"]);
  assert.equal(viewBanner(v1, 1), "Since v1: 1 new, 2 changed, 1 removed");
  assert.equal(objectChangeMap(v1).get("cache"), "new");
  assert.equal(objectChangeMap(v1).get("backend.worker"), "changed");
  assert.equal(objectChangeMap(v1).has("legacy"), false, "removed objects are not in the new render, so there is nothing to outline");
});

test("a source edit that moves nothing visible still marks the view as changed", () => {
  const after = revise([["direction: right\n", "direction: down\n"]]);
  const diff = diffPlans(before, after);
  const v3 = diff.views.find((v) => v.id === "V3");
  assert.equal(v3.status, "changed");
  assert.equal(viewBanner(v3, 2), "Since v2: the diagram changed");
  assert.deepEqual(changedViewIds(diff), ["V3"]);
});

test("prose and title edits change a view without touching its diagram", () => {
  const after = revise([
    ["The API only accepts the request; a new worker produces the file.", "The API accepts the request."],
    ["### What data: One export row tracks", "### What data: A single export row tracks"],
  ]);
  const diff = diffPlans(before, after);
  assert.equal(viewBanner(diff.views[0], 1), "Since v1: the text changed");
  assert.equal(viewBanner(diff.views[3], 1), "Since v1: new title");
});

test("lifelines are left out of object diffs because they follow their actor", () => {
  const seq = parseHits(fixture("svg/sequence.svg"));
  const without = structuredClone(seq);
  without.regions = without.regions.filter((r) => r.id !== "files" && r.id !== "(files -- )[0]");
  assert.deepEqual(diffObjects(seq, without).removed.map((o) => o.id), ["files"]);
});

test("a new view and a removed view are reported by id", () => {
  const extra = revise([["## Steps", "### What states: Export rows move from queued to ready\n```d2\nq -> r: worker finishes\n```\n\n## Steps"]]);
  const added = diffPlans(before, extra);
  assert.equal(added.views.find((v) => v.id === "V5").status, "new");
  assert.equal(viewBanner(added.views.find((v) => v.id === "V5"), 3), "Since v3: new view");
  const removed = diffPlans(extra, before);
  assert.equal(removed.views.find((v) => v.id === "V5").status, "removed");
});

test("steps and decisions are compared by id and text", () => {
  const after = revise([
    ["   - depends: 1, 3\n", "   - depends: 1\n"],
    ["- Until the operator deletes them\n", ""],
    ["5. Remove the nightly CSV mail\n   - depends: 4\n   - touches: legacy\n   - pr: D\n", ""],
  ]);
  const diff = diffPlans(before, after);
  assert.deepEqual(diff.steps, { added: [], removed: [5], changed: [2] });
  assert.deepEqual(diff.decisions, { added: [], removed: [], changed: ["D2"] });
  assert.equal(diff.changed, true);
});

test("a change to the goal or the risks alone still counts as a change of the plan", () => {
  assert.equal(diffPlans(before, revise([["- A large installation", "- A huge installation"]])).changed, true);
  assert.equal(diffPlans(before, revise([["> Goal: Let an operator", "> Goal: Let any operator"]])).changed, true);
});

test("a view that no longer compiles shows that its diagram changed, not that every object was removed", () => {
  const after = revise([["api -> jobs: enqueues export {class: new}", "api -> jobs: enqueues export {"]]);
  const diff = diffPlans(before, after, { beforeHits, afterHits: {} });
  const v1 = diff.views.find((v) => v.id === "V1");
  assert.deepEqual(v1.objects, { added: [], removed: [], changed: [] });
  assert.equal(viewBanner(v1, 1), "Since v1: the diagram changed");
});
