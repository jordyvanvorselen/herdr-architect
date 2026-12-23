// The Plan tab's layout: left rail, centre (the active view), right column, footer.
import { TextView } from "gpui-base";
import { settings } from "herdr";
import { changedViewIds, viewBanner } from "../core/diff.js";
import { lintSummary } from "../core/lint.js";
import { INSTALL_URLS } from "../core/tools.js";
import { sendState, ago, checksWarning } from "../core/session.js";
import { div, h_flex, v_flex, alpha, statusColor, changeColor, sectionLabel, dot, icon, button, iconButton, pill } from "./style.js";
import { MOD_DIR, modKey, tildePath } from "./files.js";
import { floatingUpdatePill, updatePill } from "./updates.js";
import { renderDiagram, diagramCard, onWindowMove, onWindowUp, uiZoom } from "./diagram.js";
import { windowToMod } from "../core/viewport.js";

const RAIL = 248, SIDE = 336, PAD_X = 40;

export function renderTab(tab, t, cx) {
  return renderFrame(tab, t, cx, { rail, side, footer, noDocument: noPlan, waiting, loading: "Opening the plan…" });
}

/**
 * The frame both document tabs share: status screens, then rail | centre | side over the footer. `parts` supplies what
 * differs by document type: rail, side, footer, the empty screens, and an optional floating `overlay` (a menu).
 */
export function renderFrame(tab, t, _cx, parts) {
  const { rail, side, footer, noDocument, waiting, loading, overlay = null, notice = null } = parts;
  const root = v_flex().id("architect").relative().size_full().bg(t.background).text_color(t.foreground).text_size(13)
    .track_focus(tab.handle)
    .on_key_down((e, cx) => tab.key(e, cx))
    .on_size_change((size, cx) => { tab.size = size; cx.notify(); })
    .on_window_mouse_move((e, cx) => onWindowMove(tab, e, cx))
    .on_window_mouse_up("left", () => onWindowUp(tab));
  const update = floatingUpdatePill(tab, t);
  if (tab.status === "noplan") return root.child(noDocument(tab, t)).when(!!update, (el) => el.child(update));
  if (tab.status === "init" || tab.status === "loading") return root.child(centred(t, v_flex().items_center().gap(10)
    .child(dot(t.dim, 8).loop("opacity", { from: 0.25, to: 1, period: 1100 }))
    .child(div().text_color(t.muted).child(loading))));
  if (tab.status === "missing") return root.child(waiting(tab, t)).when(!!update, (el) => el.child(update));
  const narrow = (windowToMod(tab.size, uiZoom())?.width ?? 1400) < 1180;
  return root
    .child(h_flex().flex_1().min_h(0).w_full()
      .child(rail(tab, t, narrow ? 216 : RAIL))
      .child(centre(tab, t))
      .child(side(tab, t, narrow ? 288 : SIDE)))
    .when(tab.showIssues && (tab.issues?.length ?? 0) > 0, (el) => el.child(issuesPanel(tab, t)))
    .when(!!notice, (el) => { const n = notice(tab, t); return n ? el.child(n) : el; })
    .child(footer(tab, t))
    .when(!!overlay, (el) => el.child(overlay(tab, t)));
}

export function centred(_t, child) {
  return div().size_full().flex().items_center().justify_center().p(40).child(child);
}

export function emptyCard(t, title, body, extra = null) {
  return v_flex().max_w(520).gap(12).items_start()
    .child(icon("doc", t.dim, 28))
    .child(div().text_size(18).font_semibold().child(title))
    .child(div().text_size(13).line_height(1.55).text_color(t.muted).child(body))
    .when(!!extra, (el) => el.child(extra));
}

export function code(t, text) {
  return div().px(8).py(3).rounded(6).bg(t.raised).border_1().border_color(t.border)
    .font_family(settings().font_family ?? "JetBrains Mono").text_size(12).text_color(t.foreground).child(text);
}

function noPlan(tab, t) {
  const list = tab.candidates;
  if (tab.needsSetup && !list?.length) {
    return centred(t, emptyCard(t, "One step left",
      "The Plan tab is installed, but your agent can't find the architect command yet. Run this once in a terminal. It links the command and adds the architect skill to Claude Code, OpenCode, Pi and Hermes.",
      code(t, "node " + tildePath(MOD_DIR()) + "/bin/architect.mjs setup")));
  }
  let extra;
  if (list == null) extra = div().text_size(12).text_color(t.dim).child("Looking for plans in this space…");
  else if (!list.length) extra = v_flex().gap(8).child(div().text_size(12).text_color(t.dim).child("No plan in the folders of this space. From an agent's worktree:")).child(code(t, "architect open"));
  else extra = v_flex().gap(6).w_full().children(list.map((p, i) => h_flex().id("cand-" + i).w_full().px(12).py(9).gap(10).rounded(8)
    .border_1().border_color(t.border).cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => tab.openCandidate(p, cx))
    .child(icon("doc", t.muted)).child(div().flex_1().min_w(0).truncate().text_size(12.5).child(p))));
  return centred(t, emptyCard(t, "No plan open",
    "An agent writes its plan to .architect/plan.md in its worktree and opens it here with architect open. The review you send goes back to that agent.", extra));
}

function waiting(tab, t) {
  return waitingFor(tab, t, "plan");
}

/** The screen while there is no document yet; `what` is "plan" or "inspection". */
export function waitingFor(tab, t, what) {
  if (tab.readError) {
    return centred(t, emptyCard(t, `Can't read the ${what} on ${tab.machine}`,
      `This tab keeps trying and shows the ${what} as soon as it can be read. Herdr says:`,
      v_flex().gap(10).child(code(t, tab.readError)).child(code(t, `${tab.machine}: ${tab.planPath}`))));
  }
  return centred(t, emptyCard(t, "Waiting for the " + what,
    `Nothing is at this path yet. The agent writes the ${what} there, and this tab shows it as soon as it appears.`,
    v_flex().gap(10).child(code(t, tab.machine ? `${tab.machine}: ${tab.planPath}` : tab.planPath))
      .child(h_flex().gap(8).items_center().child(dot(t.working ?? t.accent, 7).loop("opacity", { from: 0.25, to: 1, period: 1200 }))
        .child(div().text_size(12).text_color(t.dim).child(tab.machine ? `Checking ${tab.machine} every few seconds` : "Watching the folder")))));
}

// ---------- left rail ----------

function rail(tab, t, width) {
  const plan = tab.plan, s = tab.session;
  const changed = new Set(tab.diff ? changedViewIds(tab.diff) : []);
  const newViews = new Set(tab.diff ? tab.diff.views.filter((v) => v.status === "new").map((v) => v.id) : []);
  return v_flex().id("rail").w(width).flex_none().h_full().bg(t.chrome ?? t.surface).border_r(1).border_color(t.border)
    .child(v_flex().id("rail-scroll").flex_1().min_h(0).overflow_y_scrollbar().px(20).pt(24).pb(16)
      .child(h_flex().gap(8).items_center().pb(10)
        .child(div().text_size(10.5).font_semibold().text_color(t.dim).child("PLAN"))
        .child(pill(t, "v" + (s?.version ?? 1), { color: t.accent }))
        .when(tab.baseVersion != null, (el) => el.child(div().text_size(11).text_color(t.dim).child("since v" + tab.baseVersion))))
      .child(div().text_size(16).font_semibold().line_height(1.35).child(plan.title ?? "Untitled plan"))
      .when(!!plan.goal, (el) => el.child(div().pt(8).text_size(12.5).line_height(1.5).text_color(t.muted).child(plan.goal)))
      .child(div().h(26))
      .child(sectionLabel(t, "Views", plan.views.length))
      .child(v_flex().gap(2).children(plan.views.map((v, i) => {
        const active = i === tab.viewIndex;
        const c = tab.compiled[v.id];
        const broken = c && !c.ok && !c.noD2;
        const mark = newViews.has(v.id) ? t.ansi2 : changed.has(v.id) ? t.ansi3 : null;
        return v_flex().id("view-" + v.id).px(10).py(9).gap(3).rounded(8).cursor_pointer()
          .bg(active ? t.selected : alpha(t.selected, 0)).hover((st) => st.bg(active ? t.selected : t.hover))
          .on_click((_e, cx) => tab.selectView(i, cx))
          .child(h_flex().gap(6).items_center()
            .child(div().text_size(10.5).font_semibold().text_color(active ? t.muted : t.dim).child(v.kind.toUpperCase()))
            .child(div().flex_1())
            .when(broken, (el) => el.child(icon("alert", t.ansi1, 12)))
            .when(!!mark, (el) => el.child(dot(mark, 7))))
          .child(div().text_size(12.5).line_height(1.4).text_color(active ? t.foreground : t.muted).child(v.title || v.heading));
      }))))
    .child(v_flex().flex_none().px(20).py(14).gap(3).border_t(1).border_color(t.border)
      .child(div().text_size(11).text_color(t.dim).truncate().child(shortPath(tab)))
      .when(!!tab.machine, (el) => el.child(machineLine(tab, t))));
}

/** In the rail of a document on another machine: which one, or that it can't be read right now. */
export function machineLine(tab, t) {
  return div().text_size(11).text_color(tab.readError ? t.ansi3 : t.dim).truncate()
    .child(tab.readError ? `can't read from ${tab.machine}, trying again` : `on ${tab.machine}`);
}

function shortPath(tab) {
  const cwd = tab.cwd ?? "";
  const repo = cwd.split("/").filter(Boolean).pop() ?? "";
  return repo ? repo + " · .architect/plan.md" : tab.planPath;
}

// ---------- centre ----------

function centre(tab, t) {
  const plan = tab.plan;
  const box = v_flex().id("centre").flex_1().min_w(0).h_full()
    .on_size_change((size, cx) => { tab.centreSize = size; cx.notify(); });
  if (!plan.views.length) {
    return box.child(centred(t, emptyCard(t, "Nothing to show yet",
      tab.noViewsText ?? "The plan has no views. Each view is a \"### Kind: claim\" heading under \"## Views\" with one d2 block. The checks below say what is missing.")));
  }
  const view = plan.views[tab.viewIndex];
  const size = windowToMod(tab.centreSize, uiZoom());
  const width = Math.max(320, (size?.width ?? 900) - 2 * PAD_X - 12);
  const maxHeight = Math.max(300, (size?.height ?? 700) * 0.74);
  const viewDiff = tab.diff?.views.find((v) => v.id === view.id);
  const banner = tab.viewBannerText ? tab.viewBannerText(viewDiff) : viewBanner(viewDiff, tab.baseVersion);
  const removed = viewDiff?.objects?.removed ?? [];
  return box.child(v_flex().id("centre-scroll").size_full().overflow_y_scrollbar()
    .child(v_flex().w_full().px(PAD_X).pt(26).pb(40).gap(0)
      .child(h_flex().items_center().gap(10).pb(10)
        .child(div().text_size(10.5).font_semibold().text_color(t.dim).child(`${view.kind.toUpperCase()}  ·  VIEW ${tab.viewIndex + 1} OF ${plan.views.length}`))
        .child(div().flex_1())
        .child(button(t, "comment-view", "Comment on view", (_e, cx) => tab.openComment({ view: view.id }, cx), { kind: "ghost", size: "sm", iconName: "comment" }))
        .child(iconButton(t, "prev-view", "chevron-left", (_e, cx) => tab.selectView(tab.viewIndex - 1, cx), { enabled: tab.viewIndex > 0 }))
        .child(iconButton(t, "next-view", "chevron-right", (_e, cx) => tab.selectView(tab.viewIndex + 1, cx), { enabled: tab.viewIndex < plan.views.length - 1 })))
      .child(div().max_w(920).text_size(23).font_semibold().line_height(1.3).child(view.title || view.heading))
      .when(!!banner, (el) => el.child(changeBanner(t, banner, removed)))
      .when(!!view.prose, (el) => el.child(div().max_w(780).pt(12).text_size(13.5).text_color(t.muted)
        .child(TextView.markdown("prose-" + view.id, view.prose).w_full())))
      .child(div().h(22))
      .child(diagramArea(tab, view, t, { width, maxHeight }))
      .child(legend(tab, t))));
}

function changeBanner(t, text, removed) {
  const c = t.ansi3;
  return h_flex().mt(14).px(12).py(8).gap(10).items_center().rounded(8).bg(alpha(c, 0.1)).border_1().border_color(alpha(c, 0.35)).max_w(920)
    .child(dot(c, 7))
    .child(div().text_size(12.5).text_color(t.foreground).child(text))
    .when(removed.length > 0, (el) => el.child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted)
      .child("removed: " + removed.map((r) => r.label ?? r.id).join(", "))));
}

function diagramArea(tab, view, t, size) {
  const c = tab.compiled[view.id];
  if (!tab.tools) return diagramCard(t, size.width, div().text_color(t.dim).child("Checking for d2…"));
  if (c?.noD2 || (!c && !tab.tools.d2)) {
    return diagramCard(t, size.width, v_flex().gap(10)
      .child(div().text_size(14).font_semibold().child("d2 was not found"))
      .child(div().text_size(12.5).text_color(t.muted).child("The Plan tab draws diagrams with d2, and it is not on your PATH. Install it, then reopen this tab:"))
      .child(code(t, INSTALL_URLS.d2))
      .child(sourceBlock(t, view.source)), { tone: t.ansi3 });
  }
  if (c?.noBlock) {
    return diagramCard(t, size.width, v_flex().gap(8)
      .child(div().text_size(14).font_semibold().child("This view has no diagram"))
      .child(div().text_size(12.5).text_color(t.muted).child("Add one ```d2 block under its heading.")), { height: 140 });
  }
  if (!c) {
    return diagramCard(t, size.width, h_flex().gap(8).items_center()
      .child(dot(t.dim, 7).loop("opacity", { from: 0.25, to: 1, period: 1000 }))
      .child(div().text_size(12.5).text_color(t.dim).child("Rendering…")));
  }
  if (!c.ok) {
    const errors = c.diagnostics.filter((d) => d.severity === "error");
    return diagramCard(t, size.width, v_flex().gap(10)
      .child(h_flex().gap(8).items_center().child(icon("alert", t.ansi1, 16)).child(div().text_size(14).font_semibold().child("This view does not compile")))
      .child(div().text_size(12.5).text_color(t.muted).child("d2 says:"))
      .child(v_flex().gap(4).p(12).rounded(8).bg(t.raised).font_family(settings().font_family ?? "JetBrains Mono").text_size(12)
        .children(errors.map((d) => div().text_color(t.foreground).child((d.planLine ? `plan.md:${d.planLine}  ` : d.line ? `line ${d.line}  ` : "") + d.message))))
      .child(div().text_size(12).text_color(t.dim).child("The other views still work. The agent's next save renders this one again.")), { tone: t.ansi1, height: 200 });
  }
  return renderDiagram(tab, view, t, size);
}

function sourceBlock(t, source) {
  return div().w_full().p(12).rounded(8).bg(t.raised).font_family(settings().font_family ?? "JetBrains Mono").text_size(11.5).text_color(t.muted)
    .child(v_flex().children(source.replace(/\n$/, "").split("\n").map((l) => div().whitespace_nowrap().child(l || " "))));
}

function legend(tab, t) {
  const item = (kind, text) => h_flex().gap(6).items_center().child(dot(changeColor(t, kind), 7)).child(div().child(text));
  return h_flex().pt(12).gap(16).flex_wrap().items_center().text_size(11.5).text_color(t.dim)
    .child(item("new", "new")).child(item("changed", "changed")).child(item("removed", "removed"))
    .children((tab.verdictLegend?.(tab.plan.views[tab.viewIndex]) ?? []).map((v) => h_flex().gap(5).items_center()
      .child(div().text_size(12).font_semibold().text_color(v.color).child(v.symbol)).child(div().child(v.text))))
    .child(div().flex_1())
    .child(div().child(tab.tools && !tab.tools.rsvg ? "Install librsvg (rsvg-convert) for sharper zoom" : tab.legendHint ?? `Click a box or an arrow to comment  ·  ${modKey()}scroll or pinch to zoom`));
}

// ---------- right column ----------

function side(tab, t, width) {
  const plan = tab.plan, s = tab.session ?? { chosen: {}, comments: [] };
  const answered = plan.decisions.filter((d) => Number.isInteger(s.chosen[d.id])).length;
  return v_flex().id("side").w(width).flex_none().h_full().bg(t.chrome ?? t.surface).border_l(1).border_color(t.border)
    // Step rows are direct children of the scroll area, so selecting one can scroll it into view (PlanTab.revealStep).
    .child(v_flex().id("side-scroll").flex_1().min_h(0).w_full().overflow_y_scrollbar().track_scroll(tab.sideScroll).px(20).pt(24).pb(32)
      .when(plan.decisions.length > 0, (el) => el.child(v_flex().pb(28)
        .child(sectionLabel(t, "Decisions", `${answered} of ${plan.decisions.length}`))
        .child(v_flex().gap(12).children(plan.decisions.map((d) => decisionCard(tab, t, d, s.chosen[d.id]))))))
      .child(v_flex().pb(28)
        .child(sectionLabel(t, "Comments", s.comments.length || null))
        .child(s.comments.length
          ? v_flex().gap(8).children(s.comments.map((c, i) => commentCard(tab, t, c, i)))
          : div().text_size(12).line_height(1.5).text_color(t.dim).child("Click a box, an arrow or a decision to leave a comment; steps have a Comment button.")))
      .child(sectionLabel(t, "Steps", plan.steps.length))
      .children(plan.steps.map((st) => div().pb(2).child(stepRow(tab, t, st))))
      .when(plan.risks.length > 0, (el) => el.child(v_flex().pt(26)
        .child(sectionLabel(t, "Risks", plan.risks.length))
        .child(v_flex().gap(8).children(plan.risks.map((r) => h_flex().gap(8).items_start()
          .child(div().pt(6).child(dot(t.dim, 4)))
          .child(div().flex_1().min_w(0).text_size(12).line_height(1.5).text_color(t.muted).child(r.text))))))));
}

function decisionCard(tab, t, d, chosen) {
  return v_flex().p(14).gap(10).rounded(10).bg(t.surface ?? t.background).border_1().border_color(Number.isInteger(chosen) ? alpha(t.accent, 0.45) : t.border)
    .child(h_flex().gap(8).items_start()
      .child(div().pt(1).child(pill(t, d.id, { color: t.accent })))
      .child(div().id("q-" + d.id).flex_1().min_w(0).text_size(13).font_semibold().line_height(1.4).cursor_pointer()
        .hover((st) => st.text_color(t.accent)).on_click((_e, cx) => tab.openComment({ decision: d.id }, cx)).child(d.question)))
    .child(v_flex().gap(6).children(d.options.map((o, i) => {
      const on = chosen === i;
      return h_flex().id(`opt-${d.id}-${i}`).px(10).py(8).gap(9).items_start().rounded(8).cursor_pointer()
        .border_1().border_color(on ? t.accent : t.input).bg(on ? alpha(t.accent, 0.14) : t.background)
        .hover((st) => st.bg(on ? alpha(t.accent, 0.2) : t.hover))
        .on_click((_e, cx) => tab.choose(d.id, i, cx))
        .child(div().mt(2).w(13).h(13).flex_none().rounded_full().border_1().border_color(on ? t.accent : t.dim).flex().items_center().justify_center()
          .when(on, (el) => el.child(div().w(7).h(7).rounded_full().bg(t.accent))))
        .child(div().flex_1().min_w(0).text_size(12.5).line_height(1.4).text_color(on ? t.foreground : t.muted).child(o.text))
        .when(o.recommended, (el) => el.child(div().pt(1).child(pill(t, "recommended", { color: t.ansi2 }))));
    })))
    .when(!!d.context, (el) => el.child(div().text_size(12).line_height(1.5).text_color(t.dim).child(d.context)));
}

function commentCard(tab, t, c, i) {
  return v_flex().id("comment-" + c.id).p(12).gap(6).rounded(9).bg(t.surface ?? t.background).border_1().border_color(t.border)
    .cursor_pointer().hover((st) => st.border_color(t.input)).on_click((_e, cx) => tab.openComment(c.target ?? {}, cx, c))
    .child(h_flex().gap(8).items_center()
      .child(div().w(18).h(18).flex_none().rounded_full().bg(t.accent).flex().items_center().justify_center()
        .text_size(10).font_bold().text_color(t.accent_foreground ?? t.background).child(String(i + 1)))
      .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(targetShort(tab, c.target)))
      .child(iconButton(t, "rm-" + c.id, "close", (_e, cx) => { tab.removeComment(c.id, cx); cx.stop_propagation(); })))
    .child(div().text_size(12.5).line_height(1.45).child(c.text));
}

function targetShort(_tab, target = {}) {
  if (target.step != null) return `Step ${target.step}`;
  if (target.decision) return target.decision;
  if (target.view) return target.object ? `${target.view} · ${target.label ?? target.object}` : `${target.view} · whole view`;
  return "The plan";
}

function stepRow(tab, t, st) {
  const on = tab.selectedStep === st.id;
  const view = tab.plan.views[tab.viewIndex];
  const here = new Set((tab.compiled[view?.id]?.hits?.regions ?? []).map((r) => r.id));
  return v_flex().id("step-" + st.id).px(10).py(9).gap(8).rounded(8).cursor_pointer()
    .bg(on ? t.selected : alpha(t.selected, 0)).hover((s) => s.bg(on ? t.selected : t.hover))
    .on_click((_e, cx) => tab.selectStep(st.id, cx))
    .child(h_flex().gap(10).items_start()
      .child(div().w(20).h(20).flex_none().rounded_full().border_1().border_color(on ? t.accent : t.input).flex().items_center().justify_center()
        .text_size(10.5).font_semibold().text_color(on ? t.accent : t.muted).child(String(st.id)))
      .child(div().flex_1().min_w(0).pt(1).text_size(12.5).line_height(1.4).text_color(on ? t.foreground : t.muted).child(st.title))
      .when(!!st.pr, (el) => el.child(div().pt(1).child(pill(t, "PR " + st.pr)))))
    .when(on, (el) => el.child(v_flex().pl(30).gap(8)
      .when(!!st.detail, (e) => e.child(div().text_size(12).line_height(1.5).text_color(t.muted).child(TextView.markdown("step-" + st.id, st.detail).w_full())))
      .when(st.touches.length > 0, (e) => e.child(h_flex().flex_wrap().gap(4).children(st.touches.map((id) =>
        pill(t, id, { color: here.has(id) ? t.accent : null, mono: true })))))
      .when(st.depends.length > 0, (e) => e.child(div().text_size(11).text_color(t.dim).child("after step " + st.depends.join(", "))))
      .child(h_flex().child(button(t, "cs-" + st.id, "Comment on step", (_e, cx) => { tab.openComment({ step: st.id }, cx); }, { kind: "ghost", size: "sm", iconName: "comment" })))));
}

// ---------- footer ----------

function footer(tab, t) {
  const o = tab.originState();
  const issues = tab.issues ?? [];
  const errors = issues.filter((i) => i.severity === "error").length;
  const lintColor = !tab.issues ? t.dim : errors ? t.ansi1 : issues.length ? t.ansi3 : t.ansi2;
  const action = tab.primary();
  const state = tab.busy ? { enabled: false, label: tab.busy } : sendState(tab.session, action);
  const s = tab.session;
  const update = updatePill(tab, t);
  return h_flex().h(60).flex_none().px(20).gap(18).items_center().bg(t.chrome ?? t.surface).border_t(1).border_color(t.border)
    .child(h_flex().gap(9).items_center().min_w(0)
      .child(dot(o.address ? statusColor(t, o.status ?? "idle") : t.dim, 8))
      .child(o.address
        ? h_flex().gap(6).min_w(0).child(div().text_size(12.5).font_medium().child(o.label))
          .child(div().text_size(12).text_color(t.dim).truncate().child([o.status, o.where ? "tab " + o.where : null].filter(Boolean).join(" · ")))
        : div().text_size(12).text_color(t.dim).child(o.known ? "The agent that opened this plan is gone. You pick one when you send." : "No agent linked. You pick one when you send.")))
    .child(div().w(1).h(20).bg(t.border))
    .child(h_flex().id("lint").gap(7).items_center().px(8).h(28).rounded(7)
      .when(issues.length > 0, (el) => el.cursor_pointer().hover((st) => st.bg(t.hover)).on_click((_e, cx) => { tab.showIssues = !tab.showIssues; cx.notify(); }))
      .child(icon(errors ? "alert" : "check", lintColor, 13))
      .child(div().text_size(12).text_color(issues.length ? t.foreground : t.muted).child(tab.issues ? (issues.length ? lintSummary(issues) : "Checks pass") : "Checking…")))
    .child(div().flex_1())
    .when(!!update, (el) => el.child(update))
    .when(errors > 0 && state.enabled, (el) => el.child(h_flex().id("checks-warning").gap(6).items_center().px(9).h(28).rounded(7)
      .bg(alpha(t.ansi3, 0.12)).border_1().border_color(alpha(t.ansi3, 0.4)).cursor_pointer()
      .on_click((_e, cx) => { tab.showIssues = true; cx.notify(); })
      .child(icon("alert", t.ansi3, 13))
      .child(div().text_size(12).text_color(t.foreground).child(checksWarning(issues)))))
    .when(!!s?.sent, (el) => el.child(div().text_size(11.5).text_color(t.dim).child(
      `Sent v${s.sent.version} ${s.sent.kind === "approval" ? "approval" : "review"} · ${ago(s.sent.at)}`)))
    .child(button(t, "primary", state.label, (_e, cx) => tab.send(cx), { kind: "primary", enabled: state.enabled, iconName: state.enabled ? (action.kind === "approve" ? "check" : "send") : null }));
}

function issuesPanel(tab, t) {
  const rows = [...tab.issues].sort((a, b) => (a.severity === b.severity ? 0 : a.severity === "error" ? -1 : 1));
  return v_flex().id("issues").max_h(220).flex_none().border_t(1).border_color(t.border).bg(t.surface ?? t.background)
    .child(h_flex().px(20).pt(12).pb(6).items_center()
      .child(div().flex_1().text_size(10.5).font_semibold().text_color(t.dim).child("CHECKS  ·  THE SAME AS architect check"))
      .child(iconButton(t, "issues-close", "close", (_e, cx) => { tab.showIssues = false; cx.notify(); })))
    .child(v_flex().id("issues-scroll").flex_1().min_h(0).overflow_y_scrollbar().px(20).pb(12).gap(6)
      .children(rows.map((i) => h_flex().gap(10).items_start()
        .child(div().pt(1).child(pill(t, i.severity === "error" ? "error" : "warning", { color: i.severity === "error" ? t.ansi1 : t.ansi3 })))
        .child(div().w(36).flex_none().pt(1).text_size(11).text_color(t.dim).child(i.where === "plan" ? "" : i.where))
        .child(div().flex_1().min_w(0).text_size(12).line_height(1.45).child(i.message)))));
}
