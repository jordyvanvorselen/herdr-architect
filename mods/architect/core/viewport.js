// Fitting a diagram into the centre column, and zooming and panning it.

export const MIN_ZOOM = 1;
export const MAX_ZOOM = 6;
/** Label text should not render smaller than this many screen px (logical px). */
export const MIN_TEXT_PX = 11;

/**
 * The scale (display px per viewBox unit) at which the whole diagram fits: the column's width, no taller
 * than maxHeight, and never blown up past maxUpscale (a three-box view should not fill the screen).
 */
export function fitScale(viewBox, { width, maxHeight, maxUpscale = 1 }) {
  if (!viewBox || !(viewBox.w > 0) || !(viewBox.h > 0) || !(width > 0)) return 1;
  return Math.min(width / viewBox.w, maxHeight > 0 ? maxHeight / viewBox.h : Infinity, maxUpscale);
}

/** The smallest scale at which the diagram's typical text (in viewBox units) still reads at MIN_TEXT_PX. */
export function readableScale(fontSize, minTextPx = MIN_TEXT_PX) {
  return minTextPx / (fontSize > 0 ? fontSize : 16);
}

/**
 * The scale a view opens at: the fitted scale, unless that would shrink the text below readable,
 * in which case the readable scale (the picture then overflows along its long axis).
 */
export function startScale(viewBox, { width, maxHeight, maxUpscale = 1, fontSize = 16, minTextPx = MIN_TEXT_PX }) {
  const fit = fitScale(viewBox, { width, maxHeight, maxUpscale });
  return Math.max(fit, Math.min(readableScale(fontSize, minTextPx), maxUpscale));
}

/**
 * The frame and the picture inside it for a zoom level and a pan offset. Zoom 1 is the start scale.
 * Returns {scale, fit, start, minZoom, frame: {w, h}, image: {x, y, w, h}, overflow: {x, y}, more: {left, right, top, bottom}}.
 * The frame is the column width and as tall as the picture, up to maxHeight (or the fitted height, if taller);
 * a picture smaller than the frame is centred, a larger one starts at its left and top edge.
 * `minZoom` (< 1 when the start scale is the readable one) zooms back out to the whole picture.
 */
export function layoutDiagram(viewBox, { width, maxHeight, zoom = 1, pan = { x: 0, y: 0 }, maxUpscale, fontSize, minTextPx }) {
  const fit = fitScale(viewBox, { width, maxHeight, maxUpscale });
  const start = startScale(viewBox, { width, maxHeight, maxUpscale, fontSize, minTextPx });
  const scale = start * zoom;
  const w = viewBox.w * scale, h = viewBox.h * scale;
  const frame = { w: width, h: Math.min(h, Math.max(maxHeight, viewBox.h * fit)) };
  const at = clampPan(pan, { w, h }, frame);
  const image = { x: at.x, y: at.y, w, h };
  const e = 0.5;
  return {
    scale, fit, start, minZoom: fit / start, frame, image,
    overflow: { x: w > frame.w + e, y: h > frame.h + e },
    more: { left: at.x < -e, right: at.x + w > frame.w + e, top: at.y < -e, bottom: at.y + h > frame.h + e },
  };
}

/** A size Herdr reports (window px) in the mod's own px, which is what layouts are written in. */
export function windowToMod(size, uiZoom) {
  if (!size) return null;
  const z = Number(uiZoom) > 0 ? Number(uiZoom) : 1;
  return { width: size.width / z, height: size.height / z };
}

/** Keeps the picture covering the frame when it is larger, and centred along an axis where it is smaller. */
export function clampPan(pan, image, frame) {
  const axis = (p, size, room) => (size <= room ? (room - size) / 2 : Math.min(0, Math.max(room - size, p)));
  return { x: axis(pan.x, image.w, frame.w), y: axis(pan.y, image.h, frame.h) };
}

/** Zooms by `factor` keeping the point under the pointer (frame px) where it is. Returns {zoom, pan}. */
export function zoomAt({ zoom, pan }, factor, point, { min = MIN_ZOOM, max = MAX_ZOOM } = {}) {
  const next = Math.max(Math.min(min, zoom), Math.min(max, zoom * factor));
  const k = next / zoom;
  const p = point ?? { x: 0, y: 0 };
  return { zoom: next, pan: { x: p.x - (p.x - pan.x) * k, y: p.y - (p.y - pan.y) * k } };
}

/** Converts a point in frame px to the picture's own px, which is what core/hits.js hitAt expects. */
export function framePointToImage(point, image) {
  return { x: point.x - image.x, y: point.y - image.y };
}

const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * Where a small tag (new / changed) goes next to an object's box, all in frame px: just outside the
 * top-right corner, else the top-left, bottom-right or bottom-left, whichever first keeps clear of the
 * label boxes in `obstacles` and stays inside `bounds`. Falls back to the first corner.
 */
export function placeTag(box, tag, obstacles = [], bounds = null, gap = 3) {
  const above = box.y - tag.h - gap, below = box.y + box.h + gap;
  const right = box.x + box.w - tag.w, left = box.x;
  const spots = [{ x: right, y: above }, { x: left, y: above }, { x: right, y: below }, { x: left, y: below }];
  const inside = (s) => !bounds || (s.x >= 0 && s.y >= 0 && s.x + tag.w <= bounds.w && s.y + tag.h <= bounds.h);
  const clear = (s) => !obstacles.some((o) => o && overlaps({ ...s, ...tag, x: s.x, y: s.y }, o));
  return spots.find((s) => inside(s) && clear(s)) ?? spots.find(inside) ?? spots[0];
}
