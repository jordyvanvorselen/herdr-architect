// The diagram: the view's picture with hover and click on its objects, zoom and pan.
import { image } from "gpui-kit";
import { settings } from "herdr";
import { hitAt, toDisplay } from "../core/hits.js";
import { layoutDiagram, framePointToImage, clampPan, placeTag } from "../core/viewport.js";
import { objectChangeMap } from "../core/diff.js";
import { div, h_flex, v_flex, alpha, changeColor, iconButton } from "./style.js";

export const uiZoom = () => Number(settings().zoom) || 1;
const local = (p) => ({ x: p.x / uiZoom(), y: p.y / uiZoom() });

function regionBox(region, vb, image) {
  const box = region.kind === "connection" && region.labelBox ? region.labelBox : region.box;
  const d = toDisplay(box, vb, image.w);
  return { x: d.x + image.x, y: d.y + image.y, w: d.w, h: d.h };
}

function outline(box, color, { width = 2, fill = 0.1, pad = 3, radius = 7 } = {}) {
  return div().absolute().left(box.x - pad).top(box.y - pad).w(box.w + 2 * pad).h(box.h + 2 * pad)
    .rounded(radius).border(width).border_color(color).bg(alpha(color, fill));
}

const TAG_H = 16;
const tagWidth = (text) => text.length * 6 + 12;

function tag(at, text, color, t) {
  return div().absolute().left(at.x).top(at.y).w(tagWidth(text)).h(TAG_H).flex().items_center().justify_center().rounded(4)
    .bg(color).text_size(10).font_semibold().text_color(t.background).child(text);
}

/** Soft edges where the picture continues past the frame, plus a small hint saying how to see the rest. */
function moreHints(L, t) {
  const out = [];
  const strips = 6, step = 7;
  const fade = (side) => {
    for (let i = 0; i < strips; i++) {
      const a = 0.78 * (1 - i / strips);
      const s = div().absolute().bg(alpha(t.background, a));
      if (side === "right") out.push(s.top(0).h(L.frame.h).w(step).left(L.frame.w - (i + 1) * step));
      if (side === "left") out.push(s.top(0).h(L.frame.h).w(step).left(i * step));
      if (side === "bottom") out.push(s.left(0).w(L.frame.w).h(step).top(L.frame.h - (i + 1) * step));
      if (side === "top") out.push(s.left(0).w(L.frame.w).h(step).top(i * step));
    }
  };
  for (const side of ["left", "right", "top", "bottom"]) if (L.more[side]) fade(side);
  if (L.more.right || L.more.bottom || L.more.left || L.more.top) {
    const arrow = L.more.right ? "→" : L.more.bottom ? "↓" : L.more.left ? "←" : "↑";
    const how = L.overflow.y ? "Scroll or drag for more" : "Drag or shift-scroll for more";
    out.push(h_flex().absolute().bottom(10).right(12).px(9).h(24).gap(6).items_center().rounded(12)
      .bg(alpha(t.popover, 0.94)).border_1().border_color(t.border).text_size(11).text_color(t.muted)
      .child(how).child(div().text_color(t.foreground).child(arrow)));
  }
  return out;
}

/** A placeholder card the size of a typical diagram, for rendering, errors and missing tools. */
export function diagramCard(t, width, child, { height = 260, tone = null } = {}) {
  return v_flex().w(width).min_h(height).rounded(12).border_1().border_color(tone ? alpha(tone, 0.5) : t.border)
    .bg(tone ? alpha(tone, 0.06) : t.background).p(24).gap(10).justify_center().child(child);
}

export function renderDiagram(tab, view, t, { width, maxHeight }) {
  const c = tab.compiled[view.id];
  const hits = c.hits, vb = hits.viewBox;
  const z = tab.zoomState(view);
  const L = layoutDiagram(vb, { width, maxHeight, zoom: z.zoom, pan: z.pan, fontSize: hits.fontSize });
  (tab.lastLayout ??= {})[view.id] = L;
  const canPan = L.overflow.x || L.overflow.y;
  const pic = tab.pictureFor(view);
  const viewDiff = tab.diff?.views.find((v) => v.id === view.id);
  const changes = tab.wholeViewIsNew?.(viewDiff) ? new Map() : objectChangeMap(viewDiff);
  const touched = tab.touchedIds(view);
  const byId = new Map(hits.regions.map((r) => [r.id, r]));
  const overlays = [];

  // Labels a change tag must not cover: edge label washes and shape label texts, in frame px.
  const labelBoxes = hits.regions.map((r) => {
    const b = r.labelBox ?? r.textBox;
    if (!b) return null;
    const p = toDisplay(b, vb, L.image.w);
    return { id: r.id, x: p.x + L.image.x, y: p.y + L.image.y, w: p.w, h: p.h };
  }).filter(Boolean);
  const placed = [];
  for (const [id, kind] of changes) {
    const r = byId.get(id);
    if (!r || r.kind === "lifeline") continue;
    const box = regionBox(r, vb, L.image), color = changeColor(t, kind);
    const pad = 5, outer = { x: box.x - pad, y: box.y - pad, w: box.w + 2 * pad, h: box.h + 2 * pad };
    const size = { w: tagWidth(kind), h: TAG_H };
    const at = placeTag(outer, size, [...labelBoxes.filter((b) => b.id !== id), ...placed], L.frame);
    placed.push({ ...at, ...size });
    overlays.push(outline(box, color, { width: 1.5, fill: 0.06, pad, radius: 9 }).border_dashed(), tag(at, kind, color, t));
  }
  // Badges and verdict tags wait for the picture they sit on, so they never float over an empty frame.
  const ready = tab.pictureReady?.(view, pic) ?? true;
  // Verdict tags ("✓", "✗"…) of claim-vs-actual views, placed like change tags.
  for (const [id, v] of ready ? tab.verdictTagsFor?.(view) ?? [] : []) {
    const r = byId.get(id);
    if (!r || r.kind === "lifeline") continue;
    const box = regionBox(r, vb, L.image);
    const outer = { x: box.x - 5, y: box.y - 5, w: box.w + 10, h: box.h + 10 };
    const size = { w: tagWidth(v.text), h: TAG_H };
    const at = placeTag(outer, size, [...labelBoxes.filter((b) => b.id !== id), ...placed], L.frame);
    placed.push({ ...at, ...size });
    if (v.outline === "dashed") overlays.push(outline(box, v.color, { width: 1.5, fill: 0.05, pad: 5, radius: 9 }).border_dashed());
    if (v.outline === "heavy") overlays.push(outline(box, v.color, { width: 3, fill: 0.05, pad: 4, radius: 9 }));
    overlays.push(tag(at, v.text, v.color, t));
  }
  for (const id of touched) {
    const r = byId.get(id);
    if (r) overlays.push(outline(regionBox(r, vb, L.image), t.accent, { width: 2, fill: 0.14 }));
  }
  const hovered = tab.hover && byId.get(tab.hover);
  if (hovered) overlays.push(outline(regionBox(hovered, vb, L.image), t.accent, { width: 2, fill: 0.08 }));

  // Comment pins: the comment's number at the top-right corner of its object.
  const comments = tab.session?.comments ?? [];
  comments.forEach((cm, i) => {
    if (cm.target?.view !== view.id || !cm.target.object) return;
    const r = byId.get(cm.target.object);
    if (!r) return;
    const box = regionBox(r, vb, L.image);
    overlays.push(div().absolute().left(box.x + box.w - 9).top(box.y - 9).w(18).h(18).rounded_full().flex().items_center().justify_center()
      .bg(t.accent).text_color(t.accent_foreground ?? t.background).text_size(10).font_bold().child(String(i + 1)));
  });

  // Finding badges: how many findings are still in play on an object, on its top-left corner.
  for (const [id, b] of ready ? tab.objectBadgesFor?.(view) ?? [] : []) {
    const r = byId.get(id);
    if (!r) continue;
    const box = regionBox(r, vb, L.image);
    overlays.push(div().absolute().left(box.x - 9).top(box.y - 9).min_w(18).h(18).px(5).rounded_full().flex().items_center().justify_center()
      .bg(t.background).border_1().border_color(b.color).text_color(b.color).text_size(10).font_bold().child(String(b.count)));
  }

  const objectAt = (at) => {
    if (!at) return null;
    const p = framePointToImage(local(at), L.image);
    const r = p.x >= 0 && p.y >= 0 && p.x <= L.image.w && p.y <= L.image.h ? hitAt(hits, p, L.image.w) : null;
    return r?.id ?? null;
  };

  const hitLayer = div().id("hits-" + view.id).absolute().inset_0()
    .when(!!hovered, (e) => e.cursor_pointer())
    .when(canPan && !hovered, (e) => e.cursor_grab())
    .on_hover((inside, cx) => { if (!inside && tab.hover) { tab.hover = null; cx.notify(); } })
    .on_mouse_move((e, cx) => {
      if (tab.drag) return;
      const id = objectAt(e.local_position);
      if (id !== tab.hover) { tab.hover = id; cx.notify(); }
    })
    .on_mouse_down("left", (e) => {
      tab.dragMoved = false;
      tab.hover = objectAt(e.local_position);
      tab.drag = { start: e.position, pan: { ...L.image }, image: L.image, frame: L.frame, moved: false, view, canPan };
    })
    .on_click((_e, cx) => {
      if (tab.dragMoved || tab.drag?.moved) { tab.dragMoved = false; return; }
      const r = tab.hover && byId.get(tab.hover);
      if (r && tab.clickObject) tab.clickObject(view, r, cx);
      else if (r) tab.openComment({ view: view.id, object: r.id, label: r.label ?? undefined }, cx);
    })
    .on_scroll_wheel((e, cx) => {
      if (e.modifiers?.platform || e.modifiers?.control) {
        tab.zoomBy(view, Math.exp(-e.delta.y / 240), local(e.local_position ?? { x: L.frame.w / 2, y: L.frame.h / 2 }), cx);
        cx.stop_propagation();
      } else if (L.overflow.y || (L.overflow.x && (e.modifiers?.shift || Math.abs(e.delta.x) > Math.abs(e.delta.y)))) {
        // Pans along the axis that overflows; a plain vertical wheel over a wide view still scrolls the column.
        const dx = L.overflow.x ? (e.modifiers?.shift && !e.delta.x ? e.delta.y : e.delta.x) : 0;
        const dy = L.overflow.y ? e.delta.y : 0;
        const pan = clampPan({ x: L.image.x + dx, y: L.image.y + dy }, L.image, L.frame);
        tab.setZoom(view, { zoom: z.zoom, pan }, cx);
        cx.stop_propagation();
      }
    })
    .on_pinch((e, cx) => {
      tab.zoomBy(view, 1 + e.delta, local(e.local_position ?? { x: L.frame.w / 2, y: L.frame.h / 2 }), cx);
      cx.stop_propagation();
    });

  const pct = Math.round(L.scale * 100);
  const toolbar = h_flex().absolute().top(10).right(10).gap(2).p(3).rounded(8).bg(alpha(t.popover, 0.92)).border_1().border_color(t.border)
    .child(iconButton(t, "zoom-out-" + view.id, "minus", (_e, cx) => tab.zoomBy(view, 1 / 1.4, null, cx), { enabled: z.zoom > L.minZoom + 0.001 }))
    .child(div().id("zoom-fit-" + view.id).w(44).h(26).flex().items_center().justify_center().rounded(6).text_size(11).text_color(t.muted)
      .cursor_pointer().hover((s) => s.bg(t.hover)).on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => tab.setZoom(view, { zoom: 1, pan: { x: 0, y: 0 } }, cx)).child(pct + "%"))
    .child(iconButton(t, "zoom-in-" + view.id, "plus", (_e, cx) => tab.zoomBy(view, 1.4, null, cx)));

  return div().id("frame-" + view.id).relative().w(L.frame.w).h(L.frame.h).flex_none().overflow_hidden().rounded(12)
    .bg(t.background).border_1().border_color(t.border)
    .child(image(pic.path).absolute().left(L.image.x).top(L.image.y).w(L.image.w).h(L.image.h))
    .children(overlays)
    .children(moreHints(L, t))
    .child(hitLayer)
    .child(toolbar);
}

/** Drag-to-pan, observed on the root so the drag keeps following the pointer outside the frame. */
export function onWindowMove(tab, e, cx) {
  const d = tab.drag;
  if (!d) return;
  if (e.pressed_button !== "left") { tab.drag = null; return; }
  const dx = (e.position.x - d.start.x) / uiZoom(), dy = (e.position.y - d.start.y) / uiZoom();
  if (!d.moved && Math.hypot(dx, dy) < 4) return;
  d.moved = true;
  const z = tab.zoomState(d.view);
  if (!d.canPan) return;
  const pan = clampPan({ x: d.pan.x + dx, y: d.pan.y + dy }, d.image, d.frame);
  tab.zoom[d.view.id] = { zoom: z.zoom, pan };
  cx.notify();
}

export function onWindowUp(tab) {
  if (tab.drag?.moved) tab.dragMoved = true;
  tab.drag = null;
}
