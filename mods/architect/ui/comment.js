// The comment popup: opened at the pointer over a node, arrow, step or decision; posts back to the tab that opened it.
// In an inspection it also says where the comment lands on GitHub, shows a few lines of that place from the stored
// diff, and lets the person move it to another file of the module. It edits a finding's text the same way.
import { TextareaState, Textarea } from "gpui-base";
import { props, closeOverlay, theme, settings } from "herdr";
import { post } from "./bus.js";
import { modKey } from "./files.js";
import { textBeforeSubmit } from "../core/typing.js";
import { div, h_flex, v_flex, button, icon, alpha } from "./style.js";

export class CommentPopup {
  init(_view, cx) {
    const p = props() ?? {};
    this.p = p;
    this.text = p.text ?? "";
    this.before = this.text; // the text one change earlier
    this.choice = 0; // index into this.options; 0 is where the agent proposed
    this.options = [...(p.landing?.options ?? [])];
    if (p.landing) {
      const i = this.options.findIndex((o) => o.path === p.landing.current.path && o.where === p.landing.current.where);
      if (i < 0) this.options.push(p.landing.current);
      this.choice = i < 0 ? this.options.length - 1 : i;
    }
    this.picking = false;
    const placeholder = {
      finding: "The comment as it will be published",
      inspection: "What should the author change or explain?",
      "follow-up": "Your reply, in the same thread on GitHub",
    }[p.mode] ?? "What should the agent change or explain?";
    this.area = TextareaState.new({ placeholder, value: this.text, rows: 4 });
    this.area.set_soft_wrap(true);
    this.area.on("change", (_e, cx) => {
      const had = !!this.text.trim();
      this.before = this.text;
      this.text = this.area.value();
      if (had !== !!this.text.trim()) cx.notify();
    });
    this.area.on("submit", (e) => { if (e?.secondary) { this.text = textBeforeSubmit(this.before, this.text, this.area.selected_range().start); this.save(); } });
    this.handle = cx.focus_handle();
    this.area.focus();
    cx.timer.after(120, () => this.area.focus());
  }

  place() {
    return this.options[this.choice] ?? this.p.landing?.current ?? null;
  }

  save() {
    const p = this.p;
    if (p.mode === "finding") {
      post(p.key, { type: "finding-edit", id: p.id, text: this.text });
      return closeOverlay(p.overlay);
    }
    if (p.mode === "follow-up") {
      if (this.text.trim() || p.editing) post(p.key, { type: "follow-up", id: p.id, text: this.text });
      return closeOverlay(p.overlay);
    }
    if (!this.text.trim() && !p.editing) return this.cancel();
    const msg = { type: "comment", id: p.id, target: p.target, text: this.text };
    // Only a place the person picked is stored; the proposed one keeps following the agent's anchors.
    if (p.landing) msg.placement = this.choice > 0 ? this.options[this.choice].placement : null;
    post(p.key, msg);
    closeOverlay(p.overlay);
  }

  remove() {
    if (this.p.mode === "finding") post(this.p.key, { type: "finding-edit", id: this.p.id, text: "" });
    else if (this.p.mode === "follow-up") post(this.p.key, { type: "follow-up", id: this.p.id, text: "" });
    else post(this.p.key, { type: "delete", id: this.p.id });
    closeOverlay(this.p.overlay);
  }

  cancel() {
    closeOverlay(this.p.overlay);
  }

  pick(i, cx) {
    this.choice = i;
    this.picking = false;
    cx.notify();
  }

  title() {
    const p = this.p;
    if (p.mode === "finding") return "Edit finding";
    if (p.mode === "follow-up") return p.editing ? "Edit follow-up" : "Follow up on " + String(p.about ?? "").split(":")[0];
    if (p.mode === "inspection") return p.editing ? "Edit comment" : "Comment on " + shortAbout(p.about);
    return p.editing ? "Edit comment" : "Comment";
  }

  render() {
    const t = theme(), p = this.p;
    const ready = !!this.text.trim();
    const finding = p.mode === "finding";
    const follow = p.mode === "follow-up";
    const changedText = finding && this.text.trim() !== String(p.original ?? "").trim();
    return v_flex().id("comment").size_full().p(16).gap(10).bg(t.popover).text_color(t.foreground)
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.keystroke === "cmd-enter" || e.keystroke === "ctrl-enter") { this.save(); cx.stop_propagation(); }
        else if (e.key === "escape") { if (this.picking) { this.picking = false; cx.notify(); } else this.cancel(); cx.stop_propagation(); }
      })
      .child(h_flex().gap(8).items_center()
        .child(icon("comment", t.accent, 14))
        .child(div().flex_1().min_w(0).truncate().text_size(13).font_semibold().child(this.title()))
        .child(div().text_size(11).text_color(t.dim).child("Esc")))
      .child(div().text_size(12).line_height(1.4).text_color(t.muted).truncate().child(p.about ?? ""))
      .child(div().id("comment-box").flex_1().min_h(p.mode ? 64 : 0).rounded(8).border_1().border_color(t.accent).bg(t.background).px(10).py(8)
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .child(Textarea.new(this.area).size_full().text_size(13).text_color(t.foreground)))
      .when(p.mode === "inspection" || finding, (el) => el.child(this.landingBlock(t)))
      .when(follow, (el) => el.child(this.threadBlock(t)))
      .child(h_flex().gap(8).items_center()
        .child(div().text_size(11).text_color(t.dim).child(finding ? "Saving keeps the finding" : follow ? modKey() + "↵ to save · sent when you publish" : modKey() + "↵ to save"))
        .child(div().flex_1())
        .when(finding && changedText && !!p.original, (el) => el.child(button(t, "c-reset", "Use the agent's text", () => this.remove(), { kind: "ghost", size: "sm" })))
        .when(!finding && !!p.editing, (el) => el.child(button(t, "c-delete", follow ? "Remove" : "Delete", () => this.remove(), { kind: "ghost", size: "sm" })))
        .child(button(t, "c-cancel", "Cancel", () => this.cancel(), { size: "sm" }))
        .child(button(t, "c-save", finding ? "Save and keep" : follow ? "Save follow-up" : p.editing ? "Save" : "Add comment", () => this.save(), { kind: "primary", size: "sm", enabled: ready || (!!p.editing && !finding) })));
  }

  /** For a follow-up: what was asked and what the author replied, so the reply can be written without looking it up. */
  threadBlock(t) {
    const p = this.p;
    const line = (label, text, color) => h_flex().gap(8).items_start()
      .child(div().w(46).flex_none().text_size(11.5).text_color(t.dim).child(label))
      .child(div().flex_1().min_w(0).text_size(11.5).line_height(1.45).text_color(color).truncate().child(text));
    return v_flex().gap(4).flex_none().px(8).py(7).rounded(7).bg(t.raised).border_1().border_color(t.border)
      .child(line("Asked", p.asked || "(not copied)", t.foreground))
      .child(line("Reply", p.reply || "No reply from the author", p.reply ? t.muted : t.dim));
  }

  landingBlock(t) {
    const p = this.p, l = p.landing;
    const mono = settings().font_family ?? "JetBrains Mono";
    if (!l) {
      return div().text_size(11.5).line_height(1.45).text_color(t.dim).child(p.noDiff
        ? "Where this lands on GitHub shows once the agent stores the PR's diff."
        : "This lands on the file the agent proposes when you publish.");
    }
    const place = this.place();
    const others = this.options.length - 1;
    const canPick = p.mode !== "finding" && others > 0;
    const head = h_flex().id("lands").gap(8).items_center().px(8).h(28).rounded(7).bg(t.raised).border_1().border_color(this.picking ? t.accent : t.border)
      .when(canPick, (el) => el.cursor_pointer().hover((s) => s.border_color(t.input)).on_click((_e, cx) => { this.picking = !this.picking; cx.notify(); }))
      .child(div().flex_none().text_size(11.5).text_color(t.dim).child("Lands on"))
      .child(div().flex_1().min_w(0).truncate().text_size(11.5).font_family(mono).child(place.path))
      .child(div().flex_none().text_size(11).text_color(t.muted).child(place.where))
      .when(canPick, (el) => el.child(icon("chevron-down", t.muted, 12)));
    const body = this.picking
      ? v_flex().id("lands-options").max_h(112).overflow_y_scrollbar().gap(1).children(this.options.map((o, i) => h_flex().id("opt-" + i).px(8).py(4).gap(8).items_center().rounded(6)
        .cursor_pointer().hover((s) => s.bg(t.hover)).bg(i === this.choice ? alpha(t.accent, 0.12) : alpha(t.accent, 0))
        .on_click((_e, cx) => this.pick(i, cx))
        .child(div().flex_1().min_w(0).truncate().text_size(11.5).font_family(mono).text_color(i === this.choice ? t.foreground : t.muted).child(o.path))
        .child(div().flex_none().text_size(11).text_color(t.dim).child(i === 0 ? "proposed" : o.where))))
      : v_flex().px(8).gap(0).children((place.lines ?? []).map((ln) => h_flex().gap(10).h(17).items_center()
        .child(div().w(30).flex_none().text_size(11).text_color(t.dim).font_family(mono).child(ln.line == null ? "" : String(ln.line)))
        .child(div().flex_1().min_w(0).truncate().text_size(11.5).font_family(mono)
          .text_color(ln.type === "+" ? t.ansi2 : ln.type === "-" ? t.ansi1 : t.muted).child(ln.text || " "))));
    return v_flex().gap(6).flex_none().child(head).child(body)
      .when(!!l.reason && !this.picking && this.choice === 0, (el) => el.child(h_flex().gap(6).items_start()
        .child(div().pt(1).child(icon("alert", t.ansi3, 11)))
        .child(div().flex_1().min_w(0).text_size(11).line_height(1.4).text_color(t.muted).child("Lands on the file: " + l.reason))));
  }

  close() {
    this.area?.release();
  }
}

function shortAbout(about) {
  const s = String(about ?? "").split(" (")[0];
  return s.length > 40 ? s.slice(0, 39) + "…" : s;
}
