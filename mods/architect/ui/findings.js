// The Inspection tab's right column: the agent's findings to keep, edit or dismiss, the person's own comments, and in
// an overview the changed files by module. Its rows are direct children of the scroll area, so selecting a finding
// can scroll it into view (InspectionTab.revealFinding).
import { findingDecision } from "../core/session.js";
import { triage, shortPath, landing, moduleFiles } from "../core/inspection-view.js";
import { describePlacement } from "../core/placement.js";
import { div, h_flex, v_flex, alpha, sectionLabel, dot, icon, button, iconButton, pill, changeColor } from "./style.js";

const REAL_TONE = { yes: "ansi1", unsure: "ansi3" };
const DRIFT_TONES = ["ansi2", "ansi3", "ansi1", "ansi5"];

export function side(tab, t, width) {
  const ins = tab.inspection, s = tab.session;
  const rows = [];
  const index = new Map();
  if (!s) return v_flex().w(width).flex_none().h_full().bg(t.chrome ?? t.surface).border_l(1).border_color(t.border);
  const col = tab.column();
  const view = ins.views[tab.viewIndex];

  if (!tab.diffMap) rows.push(noDiffCard(tab, t));
  if (tab.selectedObject) rows.push(filterChip(tab, t, col));

  rows.push(h_flex().items_center().pt(rows.length ? 18 : 0)
    .child(div().flex_1().child(sectionLabel(t, "Findings", ins.findings.length || null)))
    .child(findingsStatus(t, col)));
  if (!ins.findings.length) rows.push(quiet(t, "The reviewer found nothing. Your own comments below are all that goes out."));
  else if (tab.selectedObject && !col.review.length && !col.notReal.length) rows.push(quiet(t, "No findings on this object."));
  for (const x of col.review) { index.set(x.finding.id, rows.length); rows.push(findingCard(tab, t, x)); }
  if (col.notReal.length) {
    rows.push(notRealToggle(tab, t, col.notReal.length));
    if (tab.showNotReal) for (const x of col.notReal) { index.set(x.finding.id, rows.length); rows.push(findingCard(tab, t, x)); }
  }
  if (col.drift.length) {
    rows.push(div().pt(18).child(sectionLabel(t, "Drift from the plan", col.drift.length)));
    for (const x of col.drift) { index.set(x.finding.id, rows.length); rows.push(findingCard(tab, t, x)); }
  }

  const mine = s.comments.filter((c) => !tab.selectedObject || c.target?.object === tab.selectedObject);
  rows.push(div().pt(26).child(sectionLabel(t, "Mine", s.comments.length || null)));
  if (!mine.length) {
    rows.push(quiet(t, tab.selectedObject ? "No comment of yours here yet. Click the box again, or press c, to add one."
      : "Click a box, an arrow or Comment on view to add one. It is published exactly as you write it."));
  }
  for (const c of mine) rows.push(commentCard(tab, t, c, s.comments.indexOf(c)));

  const groups = moduleFiles(ins, tab.diffMap, view, s);
  if (groups.length) {
    const seen = groups.filter((g) => g.seen).length;
    rows.push(div().pt(26).child(sectionLabel(t, "Files by module", `${seen} of ${groups.filter((g) => g.objectId).length} seen`)));
    for (const g of groups) rows.push(moduleGroup(tab, t, g));
  }
  rows.push(keyHints(t));
  tab.sideRows = index;

  return v_flex().id("side").w(width).flex_none().h_full().bg(t.chrome ?? t.surface).border_l(1).border_color(t.border)
    .child(v_flex().id("side-scroll").flex_1().min_h(0).w_full().overflow_y_scrollbar().track_scroll(tab.sideScroll).px(16).pt(22).pb(28).gap(8)
      .children(rows));
}

function quiet(t, text) {
  return div().px(4).text_size(12).line_height(1.5).text_color(t.dim).child(text);
}

function findingsStatus(t, col) {
  if (!col.total) return div();
  if (col.handled) return h_flex().gap(5).items_center().pb(10).child(icon("check", t.ansi2, 12)).child(div().text_size(11).text_color(t.muted).child("All decided"));
  return div().pb(10).text_size(11).text_color(t.dim).child(`${col.undecided} to decide`);
}

function noDiffCard(tab, t) {
  const pr = tab.pr ?? "<pr>";
  return v_flex().p(12).gap(6).rounded(9).bg(alpha(t.ansi3, 0.08)).border_1().border_color(alpha(t.ansi3, 0.35))
    .child(h_flex().gap(7).items_center().child(icon("alert", t.ansi3, 13)).child(div().text_size(12.5).font_semibold().child("The stored diff is missing")))
    .child(div().text_size(12).line_height(1.45).text_color(t.muted).child("You can triage and comment. To show where comments land and to publish, ask the agent to store it:"))
    .child(div().px(8).py(4).rounded(6).bg(t.raised).text_size(11.5).font_family("JetBrains Mono").child(`gh pr diff ${pr} > .architect/inspect-${pr}.diff`));
}

function filterChip(tab, t, col) {
  const n = col.review.length + col.notReal.length;
  return h_flex().id("filter").px(10).py(7).gap(8).items_center().rounded(8).bg(alpha(t.accent, 0.1)).border_1().border_color(alpha(t.accent, 0.35))
    .child(div().flex_1().min_w(0).truncate().text_size(12).child(`Showing ${tab.selectedObject} · ${n} ${n === 1 ? "finding" : "findings"}`))
    .child(button(t, "filter-clear", "Show all", (_e, cx) => { tab.selectObject(null, cx); }, { kind: "ghost", size: "sm" }));
}

function notRealToggle(tab, t, n) {
  const open = tab.showNotReal;
  return h_flex().id("not-real").mt(6).px(10).py(8).gap(8).items_center().rounded(8).cursor_pointer().hover((st) => st.bg(t.hover))
    .on_click((_e, cx) => { tab.showNotReal = !tab.showNotReal; tab.saveUi(); cx.notify(); })
    .child(icon(open ? "chevron-down" : "chevron-right", t.dim, 12))
    .child(div().flex_1().text_size(12).text_color(t.muted).child(`Not real (${n})`))
    .child(div().text_size(11).text_color(t.dim).child(open ? "dismissed by the agent" : "spot-check"));
}

function findingCard(tab, t, { finding: f, decision: d }) {
  const tri = triage(f);
  const on = tab.selectedFinding === f.id;
  const published = d.state === "published";
  const dimmed = d.state === "dismissed";
  const place = tab.diffMap ? landing(ins(tab), tab.diffMap, { finding: f })?.current : null;
  const where = place ? `${shortPath(place.path)} · ${place.where}` : f.anchor?.path ? shortPath(f.anchor.path) + (f.anchor.line ? ":" + f.anchor.line : "") : f.object ?? "";
  const tone = tri.drift ? t[DRIFT_TONES[tri.slot]] ?? t.muted : t[REAL_TONE[tri.answer]] ?? t.dim;
  const border = on ? t.accent : d.state === "kept" ? alpha(t.accent, 0.45) : t.border;
  return v_flex().id("finding-" + f.id).p(12).gap(7).rounded(10).bg(t.surface ?? t.background).border_1().border_color(border)
    .when(on, (el) => el.bg(alpha(t.accent, 0.06)))
    .cursor_pointer().on_click((_e, cx) => tab.selectFinding(f.id, cx, { reveal: false }))
    .child(h_flex().gap(6).items_center().opacity(dimmed ? 0.6 : 1)
      .child(pill(t, tri.real, { color: tone }))
      .when(!!tri.fix, (el) => el.child(pill(t, tri.fix)))
      .child(div().flex_1())
      .when(d.edited, (el) => el.child(div().text_size(10.5).text_color(t.dim).child("edited")))
      .child(div().text_size(10.5).font_semibold().text_color(t.dim).child(f.id)))
    .child(v_flex().gap(5).opacity(dimmed ? 0.6 : 1)
      .child(div().text_size(13).font_semibold().line_height(1.4).child(f.title || "Untitled finding"))
      .when(!!tri.unfixed, (el) => el.child(h_flex().gap(6).items_start()
        .child(div().flex_none().text_size(11.5).text_color(t.dim).child(tri.drift ? "Actual" : "If not fixed"))
        .child(div().flex_1().min_w(0).text_size(12).line_height(1.45).text_color(t.muted).child(tri.unfixed))))
      .when(on && !!tri.evidence, (el) => el.child(h_flex().gap(6).items_start()
        .child(div().flex_none().text_size(11.5).text_color(t.dim).child("Why"))
        .child(div().flex_1().min_w(0).text_size(12).line_height(1.45).text_color(t.muted).child(tri.evidence))))
      .when(on && !!d.text, (el) => el.child(div().mt(2).p(9).rounded(7).bg(t.raised).text_size(12).line_height(1.5).child(d.text)))
      .child(div().text_size(11).text_color(t.dim).truncate().font_family("JetBrains Mono").child(where)))
    .child(published
      ? h_flex().gap(6).items_center().child(icon("check", t.ansi2, 12)).child(div().text_size(11.5).text_color(t.muted).child("Published this round"))
      : h_flex().gap(6).items_center()
        .child(choice(tab, t, f.id, "keep", d.state === "kept" ? "Kept" : "Keep", d.state === "kept", t.accent))
        .child(button(t, "edit-" + f.id, "Edit", (_e, cx) => { cx.stop_propagation(); tab.openFindingEditor(f.id, cx); }, { kind: "ghost", size: "sm" }))
        .child(div().flex_1())
        .child(choice(tab, t, f.id, "dismiss", d.state === "dismissed" ? "Dismissed" : "Dismiss", d.state === "dismissed", t.muted)));
}

function ins(tab) {
  return tab.inspection;
}

/** Keep and Dismiss: the chosen one stays visibly pressed, a second click undoes it. Same size either way, so nothing jumps. */
function choice(tab, t, id, action, label, on, color) {
  return h_flex().id(`${action}-${id}`).h(26).px(10).gap(5).items_center().rounded(6).cursor_pointer()
    .text_size(11.5).font_medium()
    .bg(on ? alpha(color, 0.16) : t.raised).border_1().border_color(on ? alpha(color, 0.6) : t.input).text_color(on ? t.foreground : t.muted)
    .hover((st) => st.opacity(0.88))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => { cx.stop_propagation(); tab.decide(id, action, cx); })
    .when(on, (el) => el.child(icon(action === "keep" ? "check" : "close", color, 11)))
    .child(label);
}

function commentCard(tab, t, c, i) {
  const place = c.placement ?? (tab.diffMap ? landing(tab.inspection, tab.diffMap, { objectId: c.target?.object ?? null, viewId: c.target?.view ?? null })?.current?.placement : null);
  const where = place?.path ? `${shortPath(place.path)} · ${describePlacement(place)}` : null;
  return v_flex().id("comment-" + c.id).p(12).gap(6).rounded(9).bg(t.surface ?? t.background).border_1().border_color(t.border)
    .cursor_pointer().hover((st) => st.border_color(t.input)).on_click((_e, cx) => tab.openComment(c.target ?? {}, cx, c))
    .child(h_flex().gap(8).items_center()
      .child(div().w(18).h(18).flex_none().rounded_full().bg(t.accent).flex().items_center().justify_center()
        .text_size(10).font_bold().text_color(t.accent_foreground ?? t.background).child(String(i + 1)))
      .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(tab.describe(c.target)))
      .child(iconButton(t, "rm-" + c.id, "close", (_e, cx) => { tab.removeComment(c.id, cx); cx.stop_propagation(); })))
    .child(div().text_size(12.5).line_height(1.45).child(c.text))
    .when(!!where, (el) => el.child(div().text_size(11).text_color(t.dim).truncate().font_family("JetBrains Mono").child("Lands on " + where)));
}

function moduleGroup(tab, t, g) {
  const name = g.objectId ?? "Not in any module";
  const stats = `${g.stats.files} ${g.stats.files === 1 ? "file" : "files"} · +${g.stats.additions} −${g.stats.deletions}`;
  return v_flex().id("module-" + (g.objectId ?? "rest")).p(10).gap(6).rounded(9).border_1().border_color(t.border).bg(t.surface ?? t.background)
    .child(h_flex().gap(8).items_center()
      .child(div().flex_1().min_w(0).truncate().text_size(12.5).font_semibold().text_color(g.seen ? t.muted : t.foreground).child(name))
      .when(g.aside, (el) => el.child(pill(t, "set aside")))
      .when(!!g.objectId, (el) => el.child(h_flex().id("seen-" + g.objectId).h(22).px(8).gap(5).items_center().rounded(6).cursor_pointer()
        .bg(g.seen ? alpha(t.ansi2, 0.14) : t.raised).border_1().border_color(g.seen ? alpha(t.ansi2, 0.5) : t.input)
        .text_size(11).text_color(g.seen ? t.foreground : t.muted)
        .on_click((_e, cx) => tab.toggleSeen(g.objectId, cx))
        .when(g.seen, (e) => e.child(icon("check", t.ansi2, 11)))
        .child(g.seen ? "Seen" : "Mark seen"))))
    .child(div().text_size(11).text_color(t.dim).child(stats))
    .when(!g.seen, (el) => el.child(v_flex().gap(3).children(g.files.map((f) => h_flex().gap(7).items_center()
      .child(dot(f.status === "new" ? changeColor(t, "new") : f.status === "removed" ? changeColor(t, "removed") : f.status === "renamed" ? t.dim : changeColor(t, "changed"), 6))
      .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.muted).font_family("JetBrains Mono").child(f.path))))));
}

function keyHints(t) {
  const k = (key, text) => h_flex().gap(4).items_center()
    .child(div().px(5).rounded(4).bg(t.raised).border_1().border_color(t.border).text_size(10.5).text_color(t.muted).child(key))
    .child(div().text_size(11).text_color(t.dim).child(text));
  return h_flex().pt(22).flex_wrap().gap(10)
    .child(k("n p", "findings")).child(k("y", "keep")).child(k("e", "edit")).child(k("x", "dismiss")).child(k("c", "comment")).child(k("esc", "clear"));
}
