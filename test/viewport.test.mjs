import { test } from "node:test";
import assert from "node:assert/strict";
import { fitScale, layoutDiagram, clampPan, zoomAt, MAX_ZOOM, readableScale, startScale, placeTag, windowToMod } from "../mods/architect/core/viewport.js";

const wide = { x: 0, y: 0, w: 2500, h: 500 }; // the "What order" chain, about 5:1
const tall = { x: 0, y: 0, w: 600, h: 1800 };
const small = { x: 0, y: 0, w: 300, h: 200 };

test("a 5:1 diagram whose text stays readable fits the column's width, in a frame only as tall as the picture", () => {
  const l = layoutDiagram(wide, { width: 1000, maxHeight: 600, fontSize: 40 });
  assert.equal(l.scale, 0.4);
  assert.deepEqual(l.frame, { w: 1000, h: 200 });
  assert.deepEqual(l.image, { x: 0, y: 0, w: 1000, h: 200 });
});

test("a tall diagram is limited by the maximum height and centred across the width", () => {
  const l = layoutDiagram(tall, { width: 1000, maxHeight: 600, fontSize: 40 });
  assert.equal(l.scale, 600 / 1800);
  assert.equal(l.frame.h, 600);
  assert.equal(l.image.x, (1000 - 200) / 2);
});

test("a small diagram is not blown up past the upscale limit", () => {
  assert.equal(fitScale(small, { width: 1000, maxHeight: 600 }), 1, "a table of three rows would otherwise fill the screen");
});

test("zooming into a wide diagram lets its frame grow up to the maximum height", () => {
  const l = layoutDiagram(wide, { width: 1000, maxHeight: 600, zoom: 4, fontSize: 40 });
  assert.equal(l.frame.h, 600);
  assert.equal(l.image.h, 800);
});

test("zoom keeps the point under the pointer in place and stays within its limits", () => {
  const z = zoomAt({ zoom: 1, pan: { x: 0, y: 0 } }, 2, { x: 100, y: 50 });
  assert.deepEqual(z, { zoom: 2, pan: { x: -100, y: -50 } });
  assert.equal(zoomAt({ zoom: 1, pan: { x: 0, y: 0 } }, 0.5, null).zoom, 1, "never smaller than the fitted picture");
  assert.equal(zoomAt({ zoom: MAX_ZOOM, pan: { x: 0, y: 0 } }, 2, null).zoom, MAX_ZOOM);
});

test("panning cannot drag the picture away from the frame's edges", () => {
  assert.deepEqual(clampPan({ x: 50, y: -900 }, { w: 2000, h: 800 }, { w: 1000, h: 600 }), { x: 0, y: -200 });
});

test("a view opens at the readable scale when fitting would shrink its 16 px text below 11 px on screen", () => {
  assert.equal(readableScale(16), 11 / 16);
  assert.equal(startScale(wide, { width: 1000, maxHeight: 600, fontSize: 16 }), 11 / 16, "fit would be 0.4, text at 6.4 px");
  assert.equal(startScale(small, { width: 1000, maxHeight: 600, fontSize: 16 }), 1, "a view that fits readably opens fitted");
});

test("a 5:1 view too small to read opens readable, aligned left, with more to the right and a zoom-out back to the whole", () => {
  const l = layoutDiagram(wide, { width: 1000, maxHeight: 600, fontSize: 16 });
  assert.equal(l.scale, 11 / 16);
  assert.deepEqual(l.image, { x: 0, y: 0, w: 2500 * 11 / 16, h: 500 * 11 / 16 });
  assert.equal(l.frame.h, 500 * 11 / 16, "the frame is as tall as the readable picture, not the maximum");
  assert.deepEqual(l.overflow, { x: true, y: false });
  assert.deepEqual(l.more, { left: false, right: true, top: false, bottom: false });
  assert.equal(l.minZoom, 0.4 / (11 / 16));
});

test("panning a wide view to its end shows more on the left and none on the right", () => {
  const l = layoutDiagram(wide, { width: 1000, maxHeight: 600, fontSize: 16, pan: { x: -5000, y: 0 } });
  assert.equal(l.image.x, 1000 - 2500 * 11 / 16);
  assert.deepEqual([l.more.left, l.more.right], [true, false]);
});

test("a very tall view opens readable at its top, with more below", () => {
  const towering = { x: 0, y: 0, w: 400, h: 4000 };
  const l = layoutDiagram(towering, { width: 1000, maxHeight: 600, fontSize: 16 });
  assert.equal(l.scale, 11 / 16);
  assert.equal(l.frame.h, 600);
  assert.equal(l.image.y, 0);
  assert.deepEqual(l.overflow, { x: false, y: true });
  assert.equal(l.more.bottom, true);
});

test("zooming out may go below 1 down to the whole picture when the view opened at the readable scale", () => {
  assert.equal(zoomAt({ zoom: 1, pan: { x: 0, y: 0 } }, 0.1, null, { min: 0.58 }).zoom, 0.58);
});

test("a change tag goes outside the object's top-right corner, and moves to another corner when that covers a label", () => {
  const box = { x: 100, y: 100, w: 120, h: 40 }, tag = { w: 50, h: 16 };
  assert.deepEqual(placeTag(box, tag), { x: 170, y: 81 });
  const containerLabel = { x: 150, y: 78, w: 90, h: 20 };
  assert.deepEqual(placeTag(box, tag, [containerLabel]), { x: 100, y: 81 }, "top-left when the top-right covers the label");
  assert.deepEqual(placeTag(box, tag, [containerLabel, { x: 90, y: 75, w: 40, h: 20 }]), { x: 170, y: 143 }, "then below");
  assert.deepEqual(placeTag({ x: 0, y: 2, w: 60, h: 30 }, tag, [], { w: 500, h: 300 }), { x: 10, y: 35 }, "inside the frame at its edge");
});

test("with Herdr zoomed in, a column holds fewer of the mod's pixels, so the diagram frame does not run past its edge", () => {
  assert.deepEqual(windowToMod({ width: 840, height: 600 }, 1.2), { width: 700, height: 500 });
  assert.deepEqual(windowToMod({ width: 840, height: 600 }, undefined), { width: 840, height: 600 });
  assert.equal(windowToMod(null, 1.2), null, "before the first layout there is no size yet");
});
