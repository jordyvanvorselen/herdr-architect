// The comment popup: opened at the pointer over a node, arrow, step or decision; posts back to the Plan tab.
import { TextareaState, Textarea } from "gpui-base";
import { props, closeOverlay, theme } from "herdr";
import { post } from "./bus.js";
import { modKey } from "./files.js";
import { div, h_flex, v_flex, button, icon } from "./style.js";

export class CommentPopup {
  init(view, cx) {
    const p = props() ?? {};
    this.p = p;
    this.text = p.text ?? "";
    this.area = TextareaState.new({ placeholder: "What should the agent change or explain?", value: this.text, rows: 4 });
    this.area.set_soft_wrap(true);
    this.area.on("change", (_e, cx) => {
      const had = !!this.text.trim();
      this.text = this.area.value();
      if (had !== !!this.text.trim()) cx.notify();
    });
    this.area.on("submit", (e) => { if (e?.secondary) this.save(); });
    this.handle = cx.focus_handle();
    this.area.focus();
    cx.timer.after(120, () => this.area.focus());
  }

  save() {
    const p = this.p;
    if (!this.text.trim() && !p.editing) return this.cancel();
    post(p.key, { type: "comment", id: p.id, target: p.target, text: this.text });
    closeOverlay(p.overlay);
  }

  remove() {
    post(this.p.key, { type: "delete", id: this.p.id });
    closeOverlay(this.p.overlay);
  }

  cancel() {
    closeOverlay(this.p.overlay);
  }

  render() {
    const t = theme(), p = this.p;
    const ready = !!this.text.trim();
    return v_flex().id("comment").size_full().p(16).gap(10).bg(t.popover).text_color(t.foreground)
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.keystroke === "cmd-enter" || e.keystroke === "ctrl-enter") { this.save(); cx.stop_propagation(); }
        else if (e.key === "escape") { this.cancel(); cx.stop_propagation(); }
      })
      .child(h_flex().gap(8).items_center()
        .child(icon("comment", t.accent, 14))
        .child(div().flex_1().text_size(13).font_semibold().child(p.editing ? "Edit comment" : "Comment"))
        .child(div().text_size(11).text_color(t.dim).child("Esc")))
      .child(div().text_size(12).line_height(1.4).text_color(t.muted).truncate().child(p.about ?? ""))
      .child(div().id("comment-box").flex_1().min_h(0).rounded(8).border_1().border_color(t.accent).bg(t.background).px(10).py(8)
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .child(Textarea.new(this.area).size_full().text_size(13).text_color(t.foreground)))
      .child(h_flex().gap(8).items_center()
        .child(div().text_size(11).text_color(t.dim).child(modKey() + "↵ to save"))
        .child(div().flex_1())
        .when(!!p.editing, (el) => el.child(button(t, "c-delete", "Delete", () => this.remove(), { kind: "ghost", size: "sm" })))
        .child(button(t, "c-cancel", "Cancel", () => this.cancel(), { size: "sm" }))
        .child(button(t, "c-save", p.editing ? "Save" : "Add comment", () => this.save(), { kind: "primary", size: "sm", enabled: ready || !!p.editing })));
  }

  close() {
    this.area?.release();
  }
}
