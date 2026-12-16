import { test } from "node:test";
import assert from "node:assert/strict";
import { parseHits, leafShapes, connectionEnds, isConnectionId, toDisplay, hitAt, pathBox, canonicalObjectId, typicalFontSize } from "../mods/architect/core/hits.js";
import { postProcessSvg } from "../mods/architect/core/render.js";
import { fixture } from "./helpers.mjs";

const whatChanges = parseHits(postProcessSvg(fixture("svg/what-changes.svg")));
const sequence = parseHits(postProcessSvg(fixture("svg/sequence.svg")));
const sqlTable = parseHits(postProcessSvg(fixture("svg/sql-table.svg")));
const byId = (hits, id) => hits.regions.find((r) => r.id === id);

test("the viewBox is read from d2's inner svg element", () => {
  assert.ok(whatChanges.viewBox.w > 0 && whatChanges.viewBox.h > 0);
});

test("every shape of the nested view is found by its full d2 path, containers included", () => {
  const shapes = whatChanges.regions.filter((r) => r.kind === "shape").map((r) => r.id).sort();
  assert.deepEqual(shapes, ["backend", "backend.api", "backend.db", "backend.jobs", "backend.worker", "files", "legacy", "operator"]);
});

test("ids are HTML-unescaped after base64 decoding, so connection ids read as d2 writes them (SPIKE.md surprise 12)", () => {
  const conns = whatChanges.regions.filter((r) => r.kind === "connection").map((r) => r.id).sort();
  assert.deepEqual(conns, [
    "(backend.worker -> files)[0]", "(legacy -> backend.db)[0]", "(operator -> backend.api)[0]",
    "backend.(api -> jobs)[0]", "backend.(jobs -> worker)[0]", "backend.(worker -> db)[0]",
  ]);
});

test("applied classes come from the group's class attribute, so status is known without reading the d2 source", () => {
  assert.deepEqual(byId(whatChanges, "backend.api").classes, ["service", "changed"]);
  assert.deepEqual(byId(whatChanges, "legacy").classes, ["service", "removed"]);
  assert.deepEqual(byId(whatChanges, "(legacy -> backend.db)[0]").classes, ["removed"]);
  assert.deepEqual(byId(whatChanges, "(operator -> backend.api)[0]").classes, []);
});

test("labels are the object's text: shape labels, connection labels and an sql table's name", () => {
  assert.equal(byId(whatChanges, "backend.jobs").label, "Export job queue");
  assert.equal(byId(whatChanges, "backend.(worker -> db)[0]").label, "reads events in pages");
  assert.equal(byId(sqlTable, "export").label, "export");
});

test("a connection label has its own box (the label wash) for precise hit-testing of curved arrows (SPIKE.md E)", () => {
  const c = byId(whatChanges, "backend.(api -> jobs)[0]");
  assert.ok(c.labelBox && c.labelBox.w > 0 && c.labelBox.h > 0);
});

test("non-rectangular shapes get a box too: the cylinder store and the person are paths", () => {
  for (const id of ["backend.db", "operator"]) {
    const box = byId(whatChanges, id).box;
    assert.ok(box.w > 20 && box.h > 20, `${id} has a real box`);
  }
});

test("a container's box encloses its children", () => {
  const outer = byId(whatChanges, "backend").box, inner = byId(whatChanges, "backend.worker").box;
  assert.ok(inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h);
});

test("leaf shapes leave out containers: seven leaves in the nested view", () => {
  assert.equal(leafShapes(whatChanges).length, 7);
});

test("a sequence diagram yields actors, one lifeline each, and its messages as connections", () => {
  assert.deepEqual(sequence.regions.filter((r) => r.kind === "lifeline").map((r) => r.id), ["(operator -- )[0]", "(api -- )[0]", "(worker -- )[0]", "(files -- )[0]"]);
  assert.equal(sequence.regions.filter((r) => r.kind === "connection").length, 6);
  assert.equal(byId(sequence, "(api -> operator)[1]").label, "download link", "repeated messages are told apart by their index");
});

test("horizontal messages have zero height in the SVG, so their box is padded to stay clickable", () => {
  assert.ok(byId(sequence, "(operator -> api)[0]").box.h >= 12);
});

test("connection ids split into their ends, scoped by the container they are written in", () => {
  assert.deepEqual(connectionEnds("backend.(api -> jobs)[0]"), { from: "backend.api", to: "backend.jobs", arrow: "->", index: 0 });
  assert.deepEqual(connectionEnds("(a <-> b)[2]"), { from: "a", to: "b", arrow: "<->", index: 2 });
  assert.equal(connectionEnds("backend.api"), null);
  assert.equal(isConnectionId("(a -- )[0]"), true);
  assert.equal(isConnectionId("a.b"), false);
});

test("display coordinates scale from viewBox units to the shown width", () => {
  const vb = { x: -10, y: -20, w: 200, h: 100 };
  assert.deepEqual(toDisplay({ x: 90, y: 30, w: 20, h: 10 }, vb, 400), { x: 200, y: 100, w: 40, h: 20 });
});

test("hit-testing prefers a connection's label, then the smallest shape under the point", () => {
  const w = whatChanges.viewBox.w;
  const centre = (b) => ({ x: b.x + b.w / 2 - whatChanges.viewBox.x, y: b.y + b.h / 2 - whatChanges.viewBox.y });
  assert.equal(hitAt(whatChanges, centre(byId(whatChanges, "backend.worker").box), w).id, "backend.worker", "a node inside a container wins over the container");
  assert.equal(hitAt(whatChanges, centre(byId(whatChanges, "backend.(api -> jobs)[0]").labelBox), w).id, "backend.(api -> jobs)[0]");
  assert.equal(hitAt(whatChanges, { x: 1, y: 1 }, w), null);
});

test("pathBox follows absolute moves, lines, curves and arcs", () => {
  assert.deepEqual(pathBox("M 0 0 L 10 5 H 20 V 30 Z"), { x: 0, y: 0, w: 20, h: 30 });
  assert.equal(pathBox(""), null);
});

test("an SVG that is not d2 output yields no regions instead of throwing", () => {
  assert.deepEqual(parseHits("<svg></svg>"), { viewBox: null, regions: [], fontSize: 16 });
});

test("canonicalObjectId files a connection under the deepest container both ends share, as d2 does", () => {
  assert.equal(canonicalObjectId("(gateway.limiter -> gateway.router)[0]"), "gateway.(limiter -> router)[0]");
  assert.equal(canonicalObjectId("gateway.limiter -> gateway.router"), "gateway.(limiter -> router)[0]");
  assert.equal(canonicalObjectId("gateway.(limiter -> router)[0]"), "gateway.(limiter -> router)[0]");
  assert.equal(canonicalObjectId("a.b.(c -> d)[2]"), "a.b.(c -> d)[2]");
  assert.equal(canonicalObjectId("(client -> gateway.limiter)[0]"), "(client -> gateway.limiter)[0]");
  assert.equal(canonicalObjectId("(api->worker)[1]"), "(api -> worker)[1]");
});

test("canonicalObjectId leaves shape ids, hyphenated ones included, alone", () => {
  assert.equal(canonicalObjectId("backend.export-worker"), "backend.export-worker");
  assert.equal(canonicalObjectId(" api "), "api");
});

test("a shape's label text gets a box, so overlays can keep clear of it; the typical font size is the median of the text", () => {
  const svg = postProcessSvg(fixture("svg/what-changes.svg"));
  const hits = parseHits(svg);
  const backend = hits.regions.find((r) => r.id === "backend");
  assert.ok(backend.textBox, "a container has a box for its label");
  assert.ok(backend.textBox.y < backend.box.y + 40, "the container label sits in its top-left corner (classes.d2)");
  assert.equal(hits.regions.find((r) => r.kind === "connection").textBox, null);
  assert.equal(typicalFontSize('<text style="font-size:12px"/><text style="font-size:16px"/><text style="font-size:16px"/><text style="font-size:22px"/>'), 16);
});
