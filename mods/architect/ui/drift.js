// The right column of a Plan vs actual view: which plan and which of its steps this PR is judged against, the verdict
// tally, drift cards grouped by verdict (each with Comment and Dismiss), what was built as planned (collapsed), and the
// decisions answered during planning, honoured or not. A kept drift item is published like any finding.
import { div, h_flex, v_flex, alpha, sectionLabel, icon, button, pill } from "./style.js";
import { quiet, toggle, tally, groupHeader, verdictTone, elsewhere } from "./cards.js";

export function driftRows(tab, t, b, view) {
  const col = tab.driftColumn(view);
  b.add(header(t, col));
  const total = col.groups.reduce((n, g) => n + g.items.length, 0);
  if (!total && !col.asPlanned.length) {
    b.add(quiet(t, tab.selectedObject ? "No verdict on this object." : "No verdicts yet. The agent gives each part of the plan a verdict line under the diagram."));
  } else if (!total) {
    b.add(h_flex().mt(10).px(12).py(10).gap(8).items_center().rounded(9).bg(alpha(t.ansi2, 0.07)).border_1().border_color(alpha(t.ansi2, 0.3))
      .child(icon("check", t.ansi2, 13)).child(div().text_size(12.5).child(tab.selectedObject ? "Built as planned." : "Everything judged was built as planned.")));
  }
  for (const g of col.groups) {
    b.add(groupHeader(t, "drift-" + g.slot, { symbol: g.symbol, slot: g.slot, title: g.title, count: g.items.length }));
    for (const x of g.items) b.add(driftCard(tab, t, x), x.key);
  }
  if (col.asPlanned.length) {
    const open = tab.showAsPlanned;
    b.add(groupHeader(t, "drift-0", { symbol: "✓", slot: 0, title: "As planned", count: col.asPlanned.length, open, hint: open ? null : "show",
      onToggle: (_e, cx) => { tab.showAsPlanned = !tab.showAsPlanned; cx.notify(); } }));
    if (open) for (const x of col.asPlanned) b.add(plannedRow(tab, t, x), x.key);
  }
  if (col.decisions.length) {
    b.add(div().pt(22).child(sectionLabel(t, "Decisions from planning", `${col.decisions.filter((d) => d.honoured).length} of ${col.decisions.length} honoured`)));
    for (const d of col.decisions) b.add(decisionRow(t, d));
  }
  const others = tab.inspection.findings.filter((f) => !f.drift);
  if (others.length) {
    const c = tab.column();
    const open = c.published ? 0 : c.review.filter((x) => x.decision.state === "open").length;
    const status = open ? `${open} to decide` : c.published ? "Published this round" : "All decided";
    b.add(elsewhere(t, "to-findings", `Other findings (${others.length})`, status, "Show", (_e, cx) => {
      const next = c.review.find((x) => x.decision.state === "open") ?? c.review[0] ?? c.notReal[0];
      if (next) tab.selectFinding(next.finding.id, cx);
    }));
  }
}

function header(t, col) {
  const p = col.plan;
  const title = (p?.version ? `Plan v${p.version}` : "The approved plan") + (p?.approved ? `, approved ${p.approved}` : "");
  const steps = p?.stepsText ? "This PR: " + p.stepsText + (p.of && !/of/.test(p.stepsText) ? ` of ${p.of}` : "") : null;
  return v_flex().id("drift-head").p(12).gap(8).rounded(10).bg(t.surface ?? t.background).border_1().border_color(t.border)
    .child(h_flex().gap(8).items_center()
      .child(div().flex_1().min_w(0).text_size(13).font_semibold().child(title))
      .child(div().text_size(10.5).font_semibold().text_color(t.dim).child("DRIFT")))
    .when(!!p?.title, (el) => el.child(div().text_size(12).text_color(t.muted).truncate().child(p.title)))
    .child(div().text_size(12).text_color(steps ? t.foreground : t.dim).child(steps ?? "Which steps this PR covers is not stated, so every verdict counts."))
    .child(tally(t, col.tally));
}

function driftCard(tab, t, x) {
  const f = x.finding, d = x.decision;
  const on = f ? tab.selectedFinding === f.id : tab.focusKey === x.key;
  const tone = verdictTone(t, x.verdict.slot);
  const dimmed = d?.state === "dismissed";
  const select = (cx) => tab.selectItem(x.key, cx, { reveal: false });
  const objectLine = x.label && x.objectId && x.label !== x.objectId ? `${x.label} · ${x.objectId}` : x.objectId;
  return v_flex().id("drift-" + x.key).p(12).gap(7).rounded(10).bg(t.surface ?? t.background).border_1()
    .border_color(on ? t.accent : d?.state === "kept" ? alpha(t.accent, 0.45) : t.border)
    .when(on, (el) => el.bg(alpha(t.accent, 0.06)))
    .cursor_pointer().on_click((_e, cx) => select(cx))
    .child(h_flex().gap(6).items_center().opacity(dimmed ? 0.6 : 1)
      .child(pill(t, `${x.verdict.symbol} ${x.verdict.verdict}`, { color: tone }))
      .child(div().flex_1())
      .when(!!d?.edited, (el) => el.child(div().text_size(10.5).text_color(t.dim).child("edited")))
      .when(!!f, (el) => el.child(div().text_size(10.5).font_semibold().text_color(t.dim).child(f.id))))
    .child(v_flex().gap(5).opacity(dimmed ? 0.6 : 1)
      .child(div().text_size(13).font_semibold().line_height(1.4).child(f?.title || x.label || x.objectId || "Untitled"))
      .when(!!x.note, (el) => el.child(div().text_size(12).line_height(1.45).text_color(t.muted).child(capital(x.note))))
      .when(on && !!d?.text, (el) => el.child(div().mt(2).p(9).rounded(7).bg(t.raised).text_size(12).line_height(1.5).child(d.text)))
      .when(!!objectLine, (el) => el.child(div().text_size(11).text_color(t.dim).truncate().font_family("JetBrains Mono").child(objectLine))))
    .child(actions(tab, t, x));
}

function actions(tab, t, x) {
  const f = x.finding, d = x.decision;
  if (d?.state === "published") return h_flex().gap(6).items_center().child(icon("check", t.ansi2, 12)).child(div().text_size(11.5).text_color(t.muted).child("Published this round"));
  if (!f) {
    return h_flex().gap(6).items_center()
      .child(button(t, "comment-" + x.key, "Comment", (_e, cx) => tab.commentOnObject(x.objectId, cx), { size: "sm", iconName: "comment" }))
      .child(div().text_size(11).text_color(t.dim).child("No drift finding: write your own"));
  }
  const kept = d.state === "kept", dismissed = d.state === "dismissed";
  return h_flex().gap(6).items_center()
    .child(toggle(t, "keep-" + f.id, kept ? "Will comment" : "Comment", kept, t.accent, (_e, cx) => tab.decide(f.id, "keep", cx), { iconName: "check" }))
    .child(button(t, "edit-" + f.id, "Edit", (_e, cx) => { cx.stop_propagation(); tab.openFindingEditor(f.id, cx); }, { kind: "ghost", size: "sm" }))
    .child(div().flex_1())
    .child(toggle(t, "dismiss-" + f.id, dismissed ? "Dismissed" : "Dismiss", dismissed, t.muted, (_e, cx) => tab.decide(f.id, "dismiss", cx), { iconName: "close" }));
}

function plannedRow(tab, t, x) {
  const on = tab.focusKey === x.key;
  return h_flex().id("planned-" + x.key).px(10).py(7).gap(8).items_center().rounded(8).cursor_pointer()
    .bg(on ? alpha(t.accent, 0.08) : alpha(t.accent, 0)).hover((st) => st.bg(t.hover))
    .on_click((_e, cx) => tab.selectItem(x.key, cx, { reveal: false }))
    .child(div().w(14).text_size(12).font_semibold().text_color(verdictTone(t, 0)).child("✓"))
    .child(v_flex().flex_1().min_w(0).gap(1)
      .child(div().truncate().text_size(12.5).child(x.label ?? x.objectId))
      .when(!!x.note, (el) => el.child(div().truncate().text_size(11.5).text_color(t.dim).child(x.note))));
}

function decisionRow(t, d) {
  const tone = d.honoured ? t.ansi2 : t.ansi1;
  return v_flex().px(10).py(8).gap(3).rounded(8).border_1().border_color(t.border)
    .child(h_flex().gap(8).items_start()
      .child(div().flex_none().pt(1).text_size(11).font_semibold().text_color(t.dim).child(d.id))
      .child(div().flex_1().min_w(0).text_size(12.5).line_height(1.4).child(d.label ?? "Decision " + d.id))
      .child(h_flex().flex_none().gap(4).items_center()
        .child(div().text_size(12).font_semibold().text_color(tone).child(d.honoured ? "✓" : "✗"))
        .child(div().text_size(11.5).text_color(tone).child(d.honoured ? "honoured" : "not honoured"))))
    .when(!!d.note, (el) => el.child(div().pl(26).text_size(11.5).line_height(1.4).text_color(t.muted).child(capital(d.note))));
}

function capital(s) {
  const text = String(s ?? "");
  return text ? text[0].toUpperCase() + text.slice(1) : text;
}

