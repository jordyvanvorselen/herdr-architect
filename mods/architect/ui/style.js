// Small visual vocabulary of the Plan tab, built only from theme() colours.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";

export const ICONS = "mods/architect/icons/";

/** A theme colour with an alpha, for washes behind text (theme colours are #rrggbb or #rrggbbaa). */
export function alpha(color, a) {
  const m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(String(color ?? ""));
  if (!m) return color;
  const base = m[2] ? parseInt(m[2], 16) / 255 : 1;
  return "#" + m[1] + Math.round(Math.max(0, Math.min(1, a * base)) * 255).toString(16).padStart(2, "0");
}

export function statusColor(t, status) {
  return { working: t.working, blocked: t.blocked, done: t.done, idle: t.idle }[status] ?? t.unknown ?? t.dim;
}

/** The colours d2 uses for the status classes (core/theme.js themeRoles). */
export function changeColor(t, kind) {
  return kind === "new" ? t.ansi2 : kind === "removed" ? t.ansi1 : t.ansi3;
}

export function sectionLabel(t, text, extra = null) {
  return h_flex().items_center().gap(8).pb(10)
    .child(div().text_size(10.5).font_semibold().text_color(t.dim).child(text.toUpperCase()))
    .when(extra != null, (el) => el.child(div().text_size(11).text_color(t.dim).child(String(extra))));
}

export function dot(color, size = 7) {
  return div().w(size).h(size).flex_none().rounded_full().bg(color);
}

export function icon(name, color, size = 14) {
  return svg(ICONS + name + ".svg").w(size).h(size).flex_none().text_color(color);
}

/** A button: primary (solid), quiet (raised) or ghost (text only). */
export function button(t, id, text, onClick, { kind = "quiet", enabled = true, size = "md", iconName = null, hint = null } = {}) {
  const h = size === "sm" ? 26 : 32;
  const look = {
    primary: { bg: enabled ? t.solid : t.raised, fg: enabled ? t.solid_foreground : t.dim, border: enabled ? t.solid : t.border },
    quiet: { bg: t.raised, fg: enabled ? t.foreground : t.dim, border: t.input },
    ghost: { bg: null, fg: enabled ? t.muted : t.dim, border: null },
  }[kind];
  let el = h_flex().id(id).h(h).flex_none().px(size === "sm" ? 9 : 14).gap(6).items_center().justify_center().rounded(size === "sm" ? 6 : 8)
    .text_size(size === "sm" ? 11.5 : 12.5).font_medium().text_color(look.fg);
  if (look.bg) el = el.bg(look.bg);
  if (look.border) el = el.border_1().border_color(look.border);
  if (iconName) el = el.child(icon(iconName, look.fg, size === "sm" ? 12 : 14));
  el = el.child(text);
  if (hint) el = el.child(div().pl(2).text_size(11).opacity(0.65).child(hint));
  if (!enabled) return el;
  return el.cursor_pointer()
    .when(kind === "ghost", (e) => e.hover((s) => s.bg(t.hover).text_color(t.foreground)))
    .when(kind !== "ghost", (e) => e.hover((s) => s.opacity(0.88)))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((e, cx) => onClick(e, cx));
}

/** A square icon-only button for toolbars. */
export function iconButton(t, id, name, onClick, { enabled = true } = {}) {
  return div().id(id).w(26).h(26).flex().items_center().justify_center().rounded(6)
    .when(enabled, (e) => e.cursor_pointer().hover((s) => s.bg(t.hover)).on_click((ev, cx) => onClick(ev, cx)))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .child(icon(name, enabled ? t.muted : t.dim, 14));
}

export function pill(t, text, { color = null, mono = false } = {}) {
  const c = color ?? t.muted;
  return div().flex_none().px(6).py(1).rounded(5).text_size(10.5).font_medium()
    .bg(alpha(c, color ? 0.14 : 0.1)).text_color(c)
    .when(mono, (e) => e.font_family("JetBrains Mono"))
    .child(text);
}

export function divider(t) {
  return div().h(1).w_full().flex_none().bg(t.border);
}

export { div, h_flex, v_flex };
