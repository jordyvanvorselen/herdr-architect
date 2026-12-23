// Asked when the agent that opened the plan is gone: which agent of this space gets the review.
import { props, closeOverlay, theme, agents, spaces } from "herdr";
import { post } from "./bus.js";
import { div, h_flex, v_flex, button, dot, statusColor } from "./style.js";

export class AgentPicker {
  init(_view, cx) {
    this.p = props() ?? {};
    this.handle = cx.focus_handle();
    this.handle.focus();
  }

  pick(address) {
    post(this.p.key, { type: "pick", address, purpose: this.p.purpose });
    closeOverlay(this.p.overlay);
  }

  render() {
    const t = theme(), p = this.p;
    const all = agents();
    const here = all.filter((a) => a.space === p.space);
    const list = here.length ? here : all;
    const spaceName = spaces().find((s) => s.id === p.space)?.name;
    return v_flex().id("pick-agent").size_full().p(18).gap(12).bg(t.popover).text_color(t.foreground)
      .track_focus(this.handle)
      .on_key_down((e, cx) => { if (e.key === "escape") { closeOverlay(p.overlay); cx.stop_propagation(); } })
      .child(h_flex().items_center().child(div().flex_1().text_size(15).font_semibold().child(p.purpose === "approve" ? "Send the approval to" : "Send the review to"))
        .child(div().text_size(11).text_color(t.dim).child("Esc")))
      .child(div().text_size(12.5).line_height(1.5).text_color(t.muted).child(
        (p.gone ? "The agent that opened this plan is no longer running. " : "") + "Pick the agent that should " + (p.purpose === "approve" ? "build this plan" : "revise this plan") + (here.length && spaceName ? ` (agents in ${spaceName}).` : ".")))
      .child(v_flex().id("pick-list").flex_1().min_h(0).overflow_y_scrollbar().gap(4)
        .when(!list.length, (el) => el.child(div().p(10).text_size(12.5).text_color(t.dim).child("No agents are running. Start the agent again and run architect open from its worktree.")))
        .children(list.map((a) => h_flex().id("agent-" + a.address).px(10).py(9).gap(10).items_center().rounded(8).cursor_pointer()
          .hover((s) => s.bg(t.hover)).on_click(() => this.pick(a.address))
          .child(dot(statusColor(t, a.status), 8))
          .child(v_flex().flex_1().min_w(0).gap(1)
            .child(div().text_size(12.5).font_medium().truncate().child(a.program?.name ?? a.app ?? a.address))
            .child(div().text_size(11.5).text_color(t.dim).truncate().child([a.space_name, "tab " + a.tab_name, a.status].filter(Boolean).join(" · "))))
          .child(div().text_size(11).text_color(t.dim).child(a.address)))))
      .child(h_flex().justify_end().child(button(t, "pick-cancel", "Cancel", () => closeOverlay(p.overlay))));
  }

  close() {}
}
