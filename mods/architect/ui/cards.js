// Small pieces the Inspection tab's right columns share (findings, drift, published): quiet text, pressed toggles,
// verdict pills and tallies, collapsible group headers, the calm "published" card, rows that point elsewhere, key hints.
import { ago, publishedThisRound } from "../core/session.js";
import { VERDICT_LABELS } from "../core/publish.js";
import { div, h_flex, v_flex, alpha, icon, button, pill } from "./style.js";

/** Tones of the four verdicts, by slot: matches, differs, absent, outside the claim (the diagram's tags use the same). */
export const VERDICT_TONES = Object.freeze(["ansi2", "ansi3", "ansi1", "ansi5"]);

export function verdictTone(t, slot) {
  return t[VERDICT_TONES[slot]] ?? t.muted;
}

export function quiet(t, text) {
  return div().px(4).text_size(12).line_height(1.5).text_color(t.dim).child(text);
}

/** A verdict as a pill: "✗ Not fixed". */
export function verdictPill(t, symbol, words, slot) {
  const text = words ? `${symbol} ${words[0].toUpperCase()}${words.slice(1)}` : symbol;
  return pill(t, text, { color: slot == null ? t.dim : verdictTone(t, slot) });
}

/** "✓ 5  ~ 1  ✗ 1  + 1": a chip per verdict, the ones with no count dimmed so the row never changes shape. */
export function tally(t, items) {
  return h_flex().gap(6).flex_wrap().children(items.map((x) => h_flex().h(22).px(7).gap(5).items_center().rounded(6)
    .bg(x.count ? alpha(verdictTone(t, x.slot), 0.12) : t.raised)
    .child(div().text_size(11.5).font_semibold().text_color(x.count ? verdictTone(t, x.slot) : t.dim).child(x.symbol))
    .child(div().text_size(11.5).text_color(x.count ? t.foreground : t.dim).child(String(x.count)))));
}

/** A pressed-or-not toggle: same size either way, so nothing jumps; a second click undoes it. */
export function toggle(t, id, label, on, color, onClick, { iconName = null } = {}) {
  return h_flex().id(id).h(26).px(10).gap(5).items_center().rounded(6).cursor_pointer().flex_none()
    .text_size(11.5).font_medium()
    .bg(on ? alpha(color, 0.16) : t.raised).border_1().border_color(on ? alpha(color, 0.6) : t.input).text_color(on ? t.foreground : t.muted)
    .hover((st) => st.opacity(0.88))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((e, cx) => { cx.stop_propagation(); onClick(e, cx); })
    .when(on && !!iconName, (el) => el.child(icon(iconName, color, 11)))
    .child(label);
}

/** A tick box with its label, for "Resolve when you publish". Disabled ones say why underneath. */
export function tick(t, id, label, on, onClick, { reason = null } = {}) {
  const enabled = !reason;
  return v_flex().gap(3)
    .child(h_flex().id(id).gap(8).items_center().flex_none()
      .when(enabled, (el) => el.cursor_pointer().on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((e, cx) => { cx.stop_propagation(); onClick(e, cx); }))
      .child(div().w(14).h(14).flex_none().rounded(4).border_1().border_color(on && enabled ? t.accent : t.dim)
        .bg(on && enabled ? t.accent : alpha(t.accent, 0)).flex().items_center().justify_center()
        .when(on && enabled, (el) => el.child(icon("check", t.accent_foreground ?? t.background, 10))))
      .child(div().text_size(12).text_color(enabled ? t.foreground : t.dim).child(label)))
    .when(!enabled, (el) => el.child(div().pl(22).text_size(11).line_height(1.4).text_color(t.dim).child(reason)));
}

/** A group heading inside a column: "✗ NOT FIXED  1", optionally collapsible. */
export function groupHeader(t, id, { symbol = null, slot = null, title, count, open = true, onToggle = null, hint = null }) {
  return h_flex().id(id).pt(16).pb(6).px(2).gap(7).items_center()
    .when(!!onToggle, (el) => el.cursor_pointer().rounded(6).hover((st) => st.bg(t.hover)).on_click((e, cx) => onToggle(e, cx)))
    .when(!!onToggle, (el) => el.child(icon(open ? "chevron-down" : "chevron-right", t.dim, 12)))
    .when(!!symbol, (el) => el.child(div().text_size(12).font_semibold().text_color(slot == null ? t.dim : verdictTone(t, slot)).child(symbol)))
    .child(div().text_size(10.5).font_semibold().text_color(t.dim).child(title.toUpperCase()))
    .child(div().text_size(11).text_color(t.dim).child(String(count)))
    .child(div().flex_1())
    .when(!!hint, (el) => el.child(div().text_size(11).text_color(t.dim).child(hint)));
}

/** A labelled line inside a card: "Reply   Done in a3f9c1". */
export function field(t, label, text, { color = null, italic = false } = {}) {
  return h_flex().gap(8).items_start()
    .child(div().w(52).flex_none().text_size(11.5).text_color(t.dim).child(label))
    .child(div().flex_1().min_w(0).text_size(12).line_height(1.45).text_color(color ?? t.muted).when(italic, (el) => el.italic()).child(text));
}

/** A row that points at something shown elsewhere, so nothing the footer counts is out of reach. */
export function elsewhere(t, id, title, detail, action, onClick) {
  return h_flex().id(id).mt(10).px(10).py(9).gap(10).items_center().rounded(8).border_1().border_color(t.border).cursor_pointer()
    .hover((st) => st.bg(t.hover)).on_click((e, cx) => onClick(e, cx))
    .child(v_flex().flex_1().min_w(0).gap(2)
      .child(div().text_size(12).font_medium().child(title))
      .when(!!detail, (el) => el.child(div().text_size(11.5).text_color(t.dim).child(detail))))
    .child(div().text_size(11.5).text_color(t.accent).child(action))
    .child(icon("chevron-right", t.accent, 12));
}

/**
 * The calm state after a publish: what went out, a link to it, and what happens next. It stays until the next round
 * arrives, so a person coming back later still sees where things stand.
 */
export function publishedCard(tab, t) {
  const s = tab.session;
  if (!s || !publishedThisRound(s)) return null;
  const p = s.published;
  const what = [];
  if (p.comments) what.push(`${p.comments} ${p.comments === 1 ? "comment" : "comments"}`);
  if (p.replies) what.push(`${p.replies} ${p.replies === 1 ? "reply" : "replies"}`);
  if (p.resolved) what.push(`${p.resolved} resolved`);
  const verdict = p.verdict ? VERDICT_LABELS[p.verdict] : null;
  const line = [verdict, what.join(", ") || null, ago(p.at)].filter(Boolean).join(" · ");
  const pr = tab.pr ?? "<pr>";
  return v_flex().id("published-card").mb(14).p(12).gap(8).rounded(10).bg(alpha(t.ansi2, 0.07)).border_1().border_color(alpha(t.ansi2, 0.35))
    .child(h_flex().gap(8).items_center()
      .child(icon("check", t.ansi2, 14))
      .child(div().flex_1().text_size(13).font_semibold().child(`Round ${p.round} published`))
      .when(!!p.url, (el) => el.child(button(t, "published-open", "View on GitHub", () => tab.openUrl(p.url), { kind: "ghost", size: "sm" }))))
    .child(div().text_size(11.5).text_color(t.muted).child(line))
    .child(div().text_size(12).line_height(1.5).text_color(t.muted)
      .child(`What's next: when the author has pushed, ask the agent to run /inspect ${pr} again. This tab follows on its own and opens round ${p.round + 1}.`));
}

/** The keys of the current column, discreetly at the bottom. */
export function keyHints(t, pairs) {
  const k = (key, text) => h_flex().gap(4).items_center()
    .child(div().px(5).rounded(4).bg(t.raised).border_1().border_color(t.border).text_size(10.5).text_color(t.muted).child(key))
    .child(div().text_size(11).text_color(t.dim).child(text));
  return h_flex().pt(22).flex_wrap().gap(10).children(pairs.map(([key, text]) => k(key, text)));
}
