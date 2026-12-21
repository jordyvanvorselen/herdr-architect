// The publish confirm: every comment with its text and where it lands, the verdict, warnings and what blocks, in round 2
// the replies and the threads to resolve. It reads what the tab fetched from GitHub (bus.js stash) and computes the
// confirm itself as the person changes the verdict, the summary or a tick; the tab checks it again before posting.
import { InputState, Input } from "gpui-base";
import { props, closeOverlay, theme, settings } from "herdr";
import { post, unstash } from "./bus.js";
import { confirmWith } from "./publisher.js";
import { div, h_flex, v_flex, alpha, button, icon, pill } from "./style.js";

export class ConfirmPublish {
  init(_view, cx) {
    this.p = props() ?? {};
    this.shelf = unstash(this.p.key);
    this.verdict = null;
    this.resolves = {};
    this.summary = "";
    this.sent = false;
    this.input = InputState.new({ placeholder: "One line for the review body (optional)" });
    this.input.on("change", (_e, cx) => { this.summary = this.input.value(); cx.notify(); });
    this.input.on("submit", () => this.publish());
    this.handle = cx.focus_handle();
    this.handle.focus();
  }

  model() {
    if (!this.shelf || this.shelf.token !== this.p.token) return null;
    return confirmWith(this.shelf.base(), { verdict: this.verdict, summary: this.summary, resolves: this.resolves }).model;
  }

  publish() {
    const m = this.model();
    if (this.sent || !m?.button.enabled) return;
    this.sent = true;
    post(this.p.key, { type: "publish", token: this.p.token, verdict: m.verdict, summary: this.summary, resolves: this.resolves });
    closeOverlay(this.p.overlay);
  }

  render() {
    const t = theme(), m = this.model();
    const root = v_flex().id("confirm-publish").size_full().bg(t.popover).text_color(t.foreground)
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.keystroke === "cmd-enter" || e.keystroke === "ctrl-enter") this.publish();
        else if (e.key === "escape") closeOverlay(this.p.overlay);
        else return;
        cx.stop_propagation();
      });
    if (!m) {
      return root.p(18).gap(12)
        .child(div().text_size(15).font_semibold().child("This confirm is out of date"))
        .child(div().text_size(12.5).text_color(t.muted).child("Close it and press Publish again; the tab reads GitHub afresh."))
        .child(h_flex().justify_end().child(button(t, "cp-close", "Close", () => closeOverlay(this.p.overlay))));
    }
    const mono = settings().font_family ?? "JetBrains Mono";
    const own = m.verdicts.find((v) => !v.enabled);
    return root
      .child(v_flex().px(20).pt(18).pb(12).gap(12).flex_none()
        .child(h_flex().gap(8).items_center()
          .child(div().flex_1().text_size(15).font_semibold().child(m.title))
          .child(div().text_size(11).text_color(t.dim).child("Esc")))
        .child(h_flex().gap(6).items_center()
          .child(div().w(56).text_size(12).text_color(t.dim).child("Verdict"))
          .children(m.verdicts.map((v) => this.verdictChip(t, v, v.value === m.verdict))))
        .when(!!own, (el) => el.child(div().pl(62).text_size(11.5).text_color(t.dim).child(own.reason))))
      .child(v_flex().id("cp-scroll").flex_1().min_h(0).overflow_y_scrollbar().px(20).pb(12).gap(10)
        .children(m.blockers.map((b) => this.callout(t, t.ansi1, b.title, b.message, b.command)))
        .children(m.warnings.map((w) => h_flex().gap(8).items_start()
          .child(div().pt(2).child(icon("alert", t.ansi3, 12)))
          .child(div().flex_1().min_w(0).text_size(12).line_height(1.45).text_color(t.muted).child(w.message))))
        .when(!!m.heading, (el) => el.child(div().pt(4).text_size(10.5).font_semibold().text_color(t.dim).child(m.heading.toUpperCase())))
        .children(m.comments.map((c) => v_flex().p(10).gap(5).rounded(8).bg(t.surface ?? t.background).border_1().border_color(t.border)
          .child(h_flex().gap(8).items_center()
            .child(pill(t, c.author === "AI" ? "AI" : "yours", { color: c.author === "AI" ? t.ansi5 : t.accent }))
            .child(div().flex_1().min_w(0).truncate().text_size(11.5).font_family(mono).child(c.placement?.path ?? "nowhere"))
            .child(div().flex_none().text_size(11).text_color(t.muted).child(c.where)))
          .child(div().text_size(12).line_height(1.45).text_color(t.foreground).child(clip(c.body, 220)))
          .when(!!c.placement?.downgraded && !!c.placement?.reason, (el) => el.child(div().text_size(11).text_color(t.dim).child("On the file: " + c.placement.reason)))))
        .children(m.replies.map((r) => v_flex().p(10).gap(5).rounded(8).bg(t.surface ?? t.background).border_1().border_color(t.border)
          .child(h_flex().gap(8).items_center().child(pill(t, "reply", { color: t.accent }))
            .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.muted).child(`${r.publishedId}: ${r.target}`)))
          .child(div().text_size(12).line_height(1.45).child(clip(r.body, 220)))))
        .when(m.resolves.length > 0, (el) => el.child(div().pt(4).text_size(10.5).font_semibold().text_color(t.dim).child("RESOLVE THREADS")))
        .children(m.resolves.map((r) => this.resolveRow(t, r)))
        .child(v_flex().pt(6).gap(6)
          .child(div().text_size(11.5).text_color(t.dim).child(m.summary.needed ? "Summary (needed for Request changes without comments)" : "Summary"))
          .child(div().h(32).px(10).rounded(7).border_1().border_color(m.summary.needed ? t.ansi3 : t.input).bg(t.background).flex().items_center()
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .child(Input.new(this.input).w_full().text_size(12.5)))))
      .child(h_flex().flex_none().px(20).py(14).gap(10).items_center().border_t(1).border_color(t.border)
        .child(div().flex_1().min_w(0).text_size(12).line_height(1.4).text_color(m.outcome === "blocked" ? t.ansi1 : t.muted).child(m.note))
        .child(button(t, "cp-cancel", "Cancel", () => closeOverlay(this.p.overlay)))
        .child(button(t, "cp-publish", m.button.label, () => this.publish(), { kind: "primary", enabled: m.button.enabled && !this.sent, iconName: m.button.enabled ? "send" : null })));
  }

  verdictChip(t, v, on) {
    return h_flex().id("cv-" + v.value).h(28).px(10).gap(6).items_center().rounded(7).border_1()
      .border_color(on ? t.accent : t.input).bg(on ? alpha(t.accent, 0.14) : t.raised)
      .text_size(12).text_color(v.enabled ? (on ? t.foreground : t.muted) : t.dim)
      .when(v.enabled, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)).on_click((_e, cx) => {
        this.verdict = v.value;
        post(this.p.key, { type: "verdict", verdict: v.value });
        cx.notify();
      }))
      .child(div().w(11).h(11).rounded_full().border_1().border_color(on ? t.accent : t.dim).flex().items_center().justify_center()
        .when(on, (el) => el.child(div().w(5).h(5).rounded_full().bg(t.accent))))
      .child(v.label);
  }

  resolveRow(t, r) {
    const on = r.ticked;
    return h_flex().id("rs-" + r.publishedId).gap(9).items_start().px(4).py(4)
      .when(!r.disabled, (el) => el.cursor_pointer().on_click((_e, cx) => { this.resolves = { ...this.resolves, [r.publishedId]: !on }; cx.notify(); }))
      .child(div().mt(1).w(14).h(14).flex_none().rounded(4).border_1().border_color(on ? t.accent : t.dim).bg(on ? t.accent : alpha(t.accent, 0))
        .flex().items_center().justify_center().when(on, (el) => el.child(icon("check", t.accent_foreground ?? t.background, 10))))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(div().text_size(12).text_color(r.disabled ? t.dim : t.foreground).truncate().child(`${r.publishedId}: ${r.target}`))
        .when(!!r.reason, (el) => el.child(div().text_size(11).text_color(t.dim).child(r.reason))));
  }

  callout(t, tone, title, message, command) {
    return v_flex().p(10).gap(5).rounded(8).bg(alpha(tone, 0.08)).border_1().border_color(alpha(tone, 0.4))
      .child(h_flex().gap(7).items_center().child(icon("alert", tone, 13)).child(div().text_size(12.5).font_semibold().child(title)))
      .child(div().text_size(12).line_height(1.45).text_color(t.muted).child(message))
      .when(!!command, (el) => el.child(div().px(8).py(3).rounded(6).bg(t.raised).text_size(11.5).font_family("JetBrains Mono").child(command)));
  }

  close() {
    if (!this.sent) post(this.p.key, { type: "confirm-cancel" });
    this.input?.release();
  }
}

function clip(text, max) {
  const s = String(text ?? "").trim();
  return s.length > max ? s.slice(0, max - 1).trimEnd() + "…" : s;
}
