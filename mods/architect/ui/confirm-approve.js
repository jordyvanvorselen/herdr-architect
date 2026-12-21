// Asked once before approving a plan whose checks report errors: the checks advise, the person decides.
import { props, closeOverlay, theme } from "herdr";
import { post } from "./bus.js";
import { div, h_flex, v_flex, button, icon } from "./style.js";

export class ConfirmApprove {
  init(_view, cx) {
    this.p = props() ?? {};
    this.handle = cx.focus_handle();
    this.handle.focus();
  }

  yes() {
    post(this.p.key, { type: "confirm-send", confirmed: [...(this.p.confirmed ?? []), "errors"] });
    closeOverlay(this.p.overlay);
  }

  render() {
    const t = theme(), p = this.p, n = p.errors ?? 0;
    const errors = `${n} ${n === 1 ? "error" : "errors"}`;
    return v_flex().id("confirm-approve").size_full().p(18).gap(12).bg(t.popover).text_color(t.foreground)
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "enter") this.yes();
        else if (e.key === "escape") closeOverlay(p.overlay);
        else return;
        cx.stop_propagation();
      })
      .child(h_flex().gap(8).items_center()
        .child(icon("alert", t.ansi3, 16))
        .child(div().flex_1().text_size(15).font_semibold().child(`Approve v${p.version} with ${errors} in checks?`))
        .child(div().text_size(11).text_color(t.dim).child("Esc")))
      .child(div().flex_1().text_size(12.5).line_height(1.5).text_color(t.muted).child(
        `The checks found ${errors} in the plan. They are advice for the agent, who sees the same list when it runs architect check. You can approve anyway.`))
      .child(h_flex().justify_end().gap(8)
        .child(button(t, "ca-cancel", "Cancel", () => closeOverlay(p.overlay)))
        .child(button(t, "ca-yes", "Approve anyway", () => this.yes(), { kind: "primary" })));
  }

  close() {}
}
