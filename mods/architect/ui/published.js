// The right column of Review vs actual in round 2: every comment published so far, each putting side by side what was
// asked, what the author replied and what the code shows, with what the person decides: follow up in the same thread,
// accept or let it go (resolves the thread), or leave "fixed as stated" ticked to resolve. Findings on the new code follow.
import { div, h_flex, v_flex, alpha, icon, pill } from "./style.js";
import { quiet, toggle, tick, tally, groupHeader, verdictTone, field } from "./cards.js";
import { findingsRows } from "./findings.js";
import { commitsSince } from "../core/claims.js";

export function publishedRows(tab, t, b) {
  const col = tab.publishedColumn();
  const rounds = col.rounds.length > 1 ? `rounds ${col.rounds.join(" and ")}` : `round ${col.round}`;
  const since = commitsSince(tab.inspection, tab.record);
  b.add(v_flex().id("published-head").p(12).gap(8).rounded(10).bg(t.surface ?? t.background).border_1().border_color(t.border)
    .child(h_flex().gap(8).items_center()
      .child(div().flex_1().min_w(0).text_size(13).font_semibold().child(`Published in ${rounds}`))
      .child(div().text_size(11.5).text_color(t.dim).child(String(col.total))))
    .when(!!since, (el) => el.child(div().text_size(12).text_color(t.muted).child(since)))
    .child(tally(t, col.tally)));
  if (!col.groups.length) b.add(quiet(t, tab.selectedObject ? "No published comment on this object." : "Nothing was published in earlier rounds."));
  for (const g of col.groups) {
    const open = g.open || tab.showFixed;
    const ticked = g.items.filter((x) => x.decision.resolve && !x.refusal).length;
    b.add(groupHeader(t, "pub-" + (g.key ?? "none"), {
      symbol: g.symbol, slot: g.symbol ? ["fixed as stated", "fixed differently", "not fixed", "disputed"].indexOf(g.key) : null, title: g.title, count: g.items.length, open,
      hint: g.open ? null : open ? null : ticked ? `${ticked} to resolve · show` : "show",
      onToggle: g.open ? null : (_e, cx) => { tab.showFixed = !tab.showFixed; cx.notify(); },
    }));
    if (open) for (const x of g.items) b.add(threadCard(tab, t, x), x.key);
  }
  if (tab.inspection.findings.length) findingsRows(tab, t, b, { title: "Findings on new code", empty: "" });
}

function threadCard(tab, t, x) {
  const c = x.published, d = x.decision;
  const on = tab.focusKey === x.key;
  const slot = c.verdict?.slot ?? null;
  const verdict = c.verdict?.verdict ?? "not judged yet";
  const who = x.author === "AI" ? "AI" : "yours";
  return v_flex().id("thread-" + c.id).p(12).gap(8).rounded(10).bg(t.surface ?? t.background).border_1()
    .border_color(on ? t.accent : d.action && !d.done ? alpha(t.accent, 0.45) : t.border)
    .when(on, (el) => el.bg(alpha(t.accent, 0.06)))
    .cursor_pointer().on_click((_e, cx) => tab.selectItem(x.key, cx, { reveal: false }))
    .child(h_flex().gap(6).items_center()
      .child(pill(t, (c.verdict?.symbol ? c.verdict.symbol + " " : "") + verdict, { color: slot == null ? t.dim : verdictTone(t, slot) }))
      .child(div().flex_1())
      .child(pill(t, x.github ? who + " · on GitHub" : who, { color: who === "AI" ? t.ansi5 : t.accent }))
      .child(div().text_size(10.5).font_semibold().text_color(t.dim).child(c.id)))
    .child(div().text_size(11).text_color(t.dim).truncate().font_family("JetBrains Mono").child(c.target))
    .child(v_flex().gap(5)
      .child(field(t, "Asked", c.quote || "(the comment's text was not copied)", { color: t.foreground }))
      .child(field(t, "Reply", c.reply ?? "No reply from the author", { color: c.reply ? t.muted : t.dim }))
      .child(field(t, "Actual", c.actual ?? "Not checked yet", { color: c.actual ? t.muted : t.dim })))
    .when(d.action === "follow-up", (el) => el.child(v_flex().p(9).gap(3).rounded(7).bg(alpha(t.accent, 0.08)).border_1().border_color(alpha(t.accent, 0.3))
      .child(div().text_size(10.5).font_semibold().text_color(t.dim).child("YOUR FOLLOW-UP"))
      .child(div().text_size(12).line_height(1.5).child(d.text))))
    .child(actions(tab, t, x));
}

function actions(tab, t, x) {
  const c = x.published, d = x.decision;
  if (d.action === "resolved") return status(t, "check", t.ansi2, c.record?.resolved ? `Resolved in ${c.record.resolved}` : "Resolved on GitHub");
  if (d.action === "replied") return status(t, "check", t.ansi2, "Follow-up sent");
  const fixed = c.verdict?.verdict === "fixed as stated";
  const accept = c.verdict?.verdict === "fixed differently";
  const settled = d.action === "accept" || d.action === "let-go";
  const followUp = toggle(t, "follow-" + c.id, d.action === "follow-up" ? "Edit follow-up" : "Follow up", d.action === "follow-up", t.accent,
    (_e, cx) => tab.openFollowUp(c.id, cx), { iconName: "comment" });
  const row = h_flex().gap(6).items_center().when(!!c.thread, (el) => el.child(followUp));
  if (fixed) {
    return v_flex().gap(8)
      .child(tick(t, "resolve-" + c.id, "Resolve the thread when you publish", d.resolve, (_e, cx) => tab.toggleResolve(c.id, cx), { reason: x.refusal }))
      .when(!!c.thread, (el) => el.child(row));
  }
  const label = accept ? (settled ? "Accepted" : "Accept") : settled ? "Letting it go" : "Let it go";
  return v_flex().gap(6)
    .child(row.child(div().flex_1()).child(toggle(t, "settle-" + c.id, label, settled, t.ansi2, (_e, cx) => tab.settleThread(c.id, cx), { iconName: "check" })))
    .when(settled, (el) => el.child(x.refusal
      ? div().text_size(11).line_height(1.4).text_color(t.dim).child("Settled, but not resolved here: " + lower(x.refusal))
      : tick(t, "resolve-" + c.id, "Resolve the thread when you publish", d.resolve, (_e, cx) => tab.toggleResolve(c.id, cx))))
    .when(!c.thread, (el) => el.child(div().text_size(11).text_color(t.dim).child("No thread id is recorded, so there is nothing to reply to or resolve.")));
}

function status(t, name, tone, text) {
  return h_flex().gap(6).items_center().child(icon(name, tone, 12)).child(div().text_size(11.5).text_color(t.muted).child(text));
}

function lower(s) {
  return s ? s[0].toLowerCase() + s.slice(1) : s;
}

