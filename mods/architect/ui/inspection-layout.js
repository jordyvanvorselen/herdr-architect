// The Inspection tab's frame: rail (the PR and its views), footer (counts, checks, publish), the verdict menu, the
// publish notice and the empty screens. The centre is the Plan tab's; the right column is in findings.js.
import { lintSummary } from "../core/lint.js";
import { changedViewIds } from "../core/diff.js";
import { ago, defaultVerdict, reviewVerdict } from "../core/session.js";
import { viewTree, prSize } from "../core/inspection-view.js";
import { commitsSince } from "../core/claims.js";
import { verdictOptions, VERDICT_LABELS } from "../core/publish.js";
import { div, h_flex, v_flex, alpha, sectionLabel, dot, icon, button, iconButton, pill } from "./style.js";
import { renderFrame, centred, emptyCard, code } from "./layout.js";
import { side } from "./findings.js";
import { tildePath } from "./files.js";

const VERDICT_ABOUT = Object.freeze({
  comment: "Feedback, without approving or blocking.",
  approve: "The pull request can be merged.",
  "request-changes": "These must be addressed before merging.",
});

export function renderInspectionTab(tab, t, cx) {
  return renderFrame(tab, t, cx, {
    rail, side, footer, noDocument, waiting, loading: "Opening the inspection…", overlay: verdictMenu, notice,
  });
}

// ---------- empty screens ----------

function noDocument(tab, t) {
  const list = tab.candidates;
  let extra;
  if (list == null) extra = div().text_size(12).text_color(t.dim).child("Looking for inspections in this space…");
  else if (!list.length) {
    extra = v_flex().gap(8)
      .child(div().text_size(12).text_color(t.dim).child("No inspection in the folders of this space. Ask an agent in the worktree:"))
      .child(code(t, "/inspect <pr number>"));
  } else {
    extra = v_flex().gap(6).w_full().children(list.map((c, i) => h_flex().id("cand-" + i).w_full().px(12).py(9).gap(10).items_center().rounded(8)
      .border_1().border_color(t.border).cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => tab.openCandidate(c.path, cx))
      .child(pill(t, "PR #" + c.pr, { color: t.accent }))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(div().truncate().text_size(12.5).child(c.title ?? "Untitled inspection"))
        .child(div().truncate().text_size(11).text_color(t.dim).child(tildePath(c.folder))))));
  }
  return centred(t, emptyCard(t, list?.length > 1 ? "Which pull request?" : "No inspection open",
    "An agent turns a pull request into diagrams with /inspect, writes .architect/inspect-<pr>.md in its worktree and opens it here. You keep or dismiss its findings, add your own comments, and publish one GitHub review.", extra));
}

function waiting(tab, t) {
  return centred(t, emptyCard(t, "Waiting for the inspection",
    "Nothing is at this path yet. The agent writes the inspection there, and this tab shows it as soon as it appears.",
    v_flex().gap(10).child(code(t, tab.planPath))
      .child(h_flex().gap(8).items_center().child(dot(t.working ?? t.accent, 7).loop("opacity", { from: 0.25, to: 1, period: 1200 }))
        .child(div().text_size(12).text_color(t.dim).child("Watching the folder")))));
}

// ---------- left rail ----------

function rail(tab, t, width) {
  const ins = tab.inspection, s = tab.session;
  const changed = new Set(tab.diff ? changedViewIds(tab.diff) : []);
  const newViews = new Set(tab.diff ? tab.diff.views.filter((v) => v.status === "new").map((v) => v.id) : []);
  const size = prSize(tab.diffMap);
  const round = Math.max(s?.round ?? 1, ins.round ?? 1);
  const branches = ins.base && ins.head ? `${ins.head} → ${ins.base}` : null;
  const since = ins.published.length ? commitsSince(ins, tab.record) : null;
  const summary = since && ins.summary?.includes(since) ? ins.summary.replace(since + ".", "").replace(since, "").trim() || null : ins.summary;
  return v_flex().id("rail").w(width).flex_none().h_full().bg(t.chrome ?? t.surface).border_r(1).border_color(t.border)
    .child(v_flex().id("rail-scroll").flex_1().min_h(0).overflow_y_scrollbar().px(20).pt(24).pb(16)
      .child(h_flex().gap(8).items_center().pb(10)
        .child(div().text_size(10.5).font_semibold().text_color(t.dim).child(`PR #${ins.pr ?? tab.pr ?? "?"}`))
        .child(pill(t, "Round " + round, { color: t.accent }))
        .when(tab.baseVersion != null, (el) => el.child(div().text_size(11).text_color(t.dim).child("since round " + tab.baseVersion))))
      .child(div().text_size(16).font_semibold().line_height(1.35).child(ins.prTitle || "Untitled pull request"))
      .child(v_flex().pt(8).gap(3)
        .when(!!since, (el) => el.child(h_flex().gap(6).items_center().child(dot(t.accent, 6)).child(div().text_size(12).text_color(t.foreground).child(since))))
        .when(!!size, (el) => el.child(div().text_size(12).text_color(t.muted).child(size)))
        .when(!!branches, (el) => el.child(div().text_size(11.5).text_color(t.dim).truncate().child(branches))))
      .when(!!summary, (el) => el.child(div().pt(10).text_size(12).line_height(1.5).text_color(t.muted).child(summary)))
      .child(div().h(26))
      .child(sectionLabel(t, "Views", ins.views.length))
      .child(v_flex().gap(2).children(viewTree(ins.views).map((n) => {
        const v = n.view, i = n.index;
        const active = i === tab.viewIndex;
        const c = tab.compiled[v.id];
        const broken = c && !c.ok && !c.noD2;
        const mark = newViews.has(v.id) ? t.ansi2 : changed.has(v.id) ? t.ansi3 : null;
        const label = n.depth ? "› " + n.label : n.label;
        return v_flex().id("view-" + v.id).ml(n.depth ? 14 : 0).px(10).py(n.depth ? 7 : 9).gap(3).rounded(8).cursor_pointer()
          .bg(active ? t.selected : alpha(t.selected, 0)).hover((st) => st.bg(active ? t.selected : t.hover))
          .on_click((_e, cx) => tab.selectView(i, cx))
          .child(h_flex().gap(6).items_center()
            .child(div().text_size(10.5).font_semibold().text_color(active ? t.muted : t.dim).truncate().child(label.toUpperCase()))
            .child(div().flex_1())
            .when(broken, (el) => el.child(icon("alert", t.ansi1, 12)))
            .when(!!mark, (el) => el.child(dot(mark, 7))))
          .child(div().text_size(12.5).line_height(1.4).text_color(active ? t.foreground : t.muted).child(v.title || v.heading));
      }))))
    .child(v_flex().flex_none().px(20).py(14).gap(3).border_t(1).border_color(t.border)
      .child(div().text_size(11).text_color(t.dim).truncate().child(shortPath(tab))));
}

function shortPath(tab) {
  const repo = (tab.cwd ?? "").split("/").filter(Boolean).pop() ?? "";
  const name = tab.planPath.split("/").pop();
  return repo ? `${repo} · .architect/${name}` : tab.planPath;
}

// ---------- footer ----------

function footer(tab, t) {
  const s = tab.session;
  const state = s ? tab.publishState() : { enabled: false, label: "Publish review", summary: "", counts: {} };
  const issues = tab.issues ?? [];
  const errors = issues.filter((i) => i.severity === "error").length;
  const lintColor = !tab.issues ? t.dim : errors ? t.ansi1 : issues.length ? t.ansi3 : t.ansi2;
  const busy = !!tab.phase;
  const label = busy ? (tab.progress ?? (tab.phase === "confirming" ? "Confirm on the dialog" : "Publishing…")) : state.label;
  const enabled = state.enabled && !busy;
  const last = s?.published;
  return h_flex().h(60).flex_none().px(20).gap(18).items_center().bg(t.chrome ?? t.surface).border_t(1).border_color(t.border)
    .child(counts(t, state))
    .child(div().w(1).h(20).bg(t.border))
    .child(h_flex().id("lint").gap(7).items_center().px(8).h(28).rounded(7)
      .when(issues.length > 0, (el) => el.cursor_pointer().hover((st) => st.bg(t.hover)).on_click((_e, cx) => { tab.showIssues = !tab.showIssues; cx.notify(); }))
      .child(icon(errors ? "alert" : "check", lintColor, 13))
      .child(div().text_size(12).text_color(issues.length ? t.foreground : t.muted).child(tab.issues ? (issues.length ? lintSummary(issues) : "Checks pass") : "Checking…")))
    .child(div().flex_1())
    .when(tab.fakeGh(), (el) => el.child(pill(t, "Test mode: fake GitHub", { color: t.ansi5 })))
    .when(!!last && !busy, (el) => el.child(div().text_size(11.5).text_color(t.dim).child(
      `Round ${last.round} published · ${VERDICT_LABELS[last.verdict] ?? "resolved"} · ${ago(last.at)}`)))
    .child(h_flex().flex_none()
      .child(h_flex().id("publish").h(32).px(14).gap(7).items_center().rounded_l(8).border_1()
        .bg(enabled ? t.solid : t.raised).border_color(enabled ? t.solid : t.border)
        .text_size(12.5).font_medium().text_color(enabled ? t.solid_foreground : t.dim)
        .when(busy, (el) => el.child(dot(t.accent, 7).loop("opacity", { from: 0.25, to: 1, period: 900 })))
        .when(enabled, (el) => el.child(icon("send", t.solid_foreground, 14)).cursor_pointer().hover((st) => st.opacity(0.88))
          .on_click((_e, cx) => tab.pressPublish(cx)))
        .child(label))
      .child(div().id("publish-menu").h(32).w(30).flex().items_center().justify_center().rounded_r(8).border_1().border_l(0)
        .bg(enabled ? t.solid : t.raised).border_color(enabled ? t.solid : t.border)
        .when(!busy, (el) => el.cursor_pointer().hover((st) => st.opacity(0.88)).on_click((_e, cx) => { tab.verdictMenu = !tab.verdictMenu; cx.notify(); }))
        .child(div().w(1).h(16).absolute().left(0).bg(alpha(enabled ? t.solid_foreground : t.dim, 0.35)))
        .child(icon("chevron-down", enabled ? t.solid_foreground : t.dim, 13))));
}

function counts(t, state) {
  const c = state.counts ?? {};
  const undecided = c.undecided ?? 0;
  return h_flex().gap(10).items_center().min_w(0)
    .child(div().text_size(12.5).text_color(state.summary === "Nothing drafted yet" ? t.dim : t.foreground).truncate().child(state.summary))
    .when(undecided > 0, (el) => el.child(pill(t, `${undecided} to decide`, { color: t.ansi3 })));
}

// ---------- verdict menu ----------

function verdictMenu(tab, t) {
  if (!tab.verdictMenu || !tab.session) return div();
  const ins = tab.inspection, s = tab.session;
  const chosen = reviewVerdict(ins, s), auto = defaultVerdict(ins, s);
  const options = verdictOptions(tab.facts);
  // A backdrop under the menu: a click anywhere else closes it.
  const backdrop = div().id("verdict-backdrop").absolute().inset_0()
    .on_mouse_down("left", (_e, cx) => { tab.verdictMenu = false; cx.notify(); cx.stop_propagation(); });
  return div().absolute().inset_0().child(backdrop).child(v_flex().id("verdict-menu").absolute().right(20).bottom(66).w(310).p(6).gap(2).rounded(10)
    .bg(t.popover).border_1().border_color(t.border)
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .child(div().px(10).pt(6).pb(4).text_size(10.5).font_semibold().text_color(t.dim).child("VERDICT"))
    .children(options.map((o) => {
      const on = o.value === chosen;
      return h_flex().id("verdict-" + o.value).px(10).py(8).gap(10).items_start().rounded(7)
        .when(o.enabled, (el) => el.cursor_pointer().hover((st) => st.bg(t.hover))
          .on_click((_e, cx) => { tab.chooseVerdict(o.value, cx); tab.verdictMenu = false; cx.notify(); }))
        .child(div().mt(2).w(13).h(13).flex_none().rounded_full().border_1().border_color(on ? t.accent : t.dim).flex().items_center().justify_center()
          .when(on, (el) => el.child(div().w(7).h(7).rounded_full().bg(t.accent))))
        .child(v_flex().flex_1().min_w(0).gap(2)
          .child(h_flex().gap(6).items_center()
            .child(div().text_size(12.5).font_medium().text_color(o.enabled ? t.foreground : t.dim).child(o.label))
            .when(o.value === auto, (el) => el.child(pill(t, "default"))))
          .child(div().text_size(11.5).line_height(1.4).text_color(t.dim).child(o.enabled ? VERDICT_ABOUT[o.value] : o.reason)));
    })));
}

// ---------- the publish notice ----------

function notice(tab, t) {
  const phase = tab.phase;
  if (phase === "publishing" || phase === "preparing") {
    return strip(t, t.accent, dot(t.accent, 8).loop("opacity", { from: 0.25, to: 1, period: 900 }),
      phase === "preparing" ? "Getting ready to publish" : `Publishing to PR #${tab.pr}`, tab.progress ?? "", []);
  }
  const n = tab.notice;
  if (!n) return null;
  const tone = n.kind === "error" ? t.ansi1 : n.kind === "warning" ? t.ansi3 : n.kind === "info" ? t.accent : t.ansi2;
  const actions = [];
  if (n.command) actions.push(code(t, n.command));
  if (n.url) actions.push(button(t, "notice-open", n.kind === "error" ? "Open on GitHub" : "View the review", () => tab.openUrl(n.url), { size: "sm" }));
  if (n.kind === "error") actions.push(button(t, "notice-retry", "Try again", (_e, cx) => tab.pressPublish(cx), { size: "sm", kind: "primary" }));
  actions.push(iconButton(t, "notice-close", "close", (_e, cx) => { tab.notice = null; cx.notify(); }));
  return strip(t, tone, icon(n.kind === "error" ? "alert" : n.kind === "info" ? "doc" : "check", tone, 15), n.title, n.message, actions);
}

function strip(t, tone, mark, title, message, actions) {
  return h_flex().id("notice").flex_none().px(20).py(10).gap(12).items_center().bg(alpha(tone, 0.08)).border_t(1).border_color(alpha(tone, 0.35))
    .child(mark)
    .child(v_flex().flex_1().min_w(0).gap(2)
      .child(div().text_size(12.5).font_semibold().child(title))
      .when(!!message, (el) => el.child(div().text_size(12).line_height(1.45).text_color(t.muted).child(message))))
    .children(actions);
}
