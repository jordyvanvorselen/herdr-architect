// Asked before a review goes to a terminal that runs no agent, where a shell would run the text as commands.
import { props, closeOverlay, theme } from "herdr";
import { post } from "./bus.js";
import { div, h_flex, v_flex, button, icon } from "./style.js";

export class ConfirmTerminal {
  init(_view, cx) {
    this.p = props() ?? {};
    this.handle = cx.focus_handle();
    this.handle.focus();
  }

  pickInstead() {
    post(this.p.key, { type: "pick-instead" });
    closeOverlay(this.p.overlay);
  }

  sendAnyway() {
    post(this.p.key, { type: "confirm-send", confirmed: [...(this.p.confirmed ?? []), "terminal"] });
    closeOverlay(this.p.overlay);
  }

  render() {
    const t = theme(), p = this.p;
    const what = p.purpose === "approve" ? "approval" : "review";
    return v_flex().id("confirm-terminal").size_full().p(18).gap(12).bg(t.popover).text_color(t.foreground)
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "enter") this.pickInstead();
        else if (e.key === "escape") closeOverlay(p.overlay);
        else return;
        cx.stop_propagation();
      })
      .child(h_flex().gap(8).items_center()
        .child(icon("alert", t.ansi3, 16))
        .child(div().flex_1().text_size(15).font_semibold().child("No agent is running in that terminal"))
        .child(div().text_size(11).text_color(t.dim).child("Esc")))
      .child(div().flex_1().text_size(12.5).line_height(1.5).text_color(t.muted).child(
        `The ${what} would go to "${p.label ?? "a terminal"}". If that is a shell, it could run the text as commands. Pick an agent instead, or send it anyway if you know what is running there.`))
      .child(h_flex().justify_end().gap(8)
        .child(button(t, "ct-cancel", "Cancel", () => closeOverlay(p.overlay)))
        .child(button(t, "ct-anyway", "Send anyway", () => this.sendAnyway()))
        .child(button(t, "ct-pick", "Pick an agent", () => this.pickInstead(), { kind: "primary" })));
  }

  close() {}
}
