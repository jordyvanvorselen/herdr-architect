// herdr-architect: the Plan tab. One mod whose faces are chosen by its props: the tab itself ({plan, terminal, cwd}),
// What's New ({open: "whats-new"}), and by props.kind the comment popup, agent picker and send confirmations the tab opens.
import { View } from "gpui-kit";
import { props } from "herdr";
import { PlanTab } from "./ui/plan-tab.js";
import { CommentPopup } from "./ui/comment.js";
import { AgentPicker } from "./ui/pick-agent.js";
import { ConfirmApprove } from "./ui/confirm-approve.js";
import { ConfirmTerminal } from "./ui/confirm-terminal.js";
import { WhatsNewTab } from "./ui/whats-new.js";

const FACES = { comment: CommentPopup, "pick-agent": AgentPicker, "confirm-approve": ConfirmApprove, "confirm-terminal": ConfirmTerminal };
const TABS = { "whats-new": WhatsNewTab };

export default class Architect extends View {
  init(_props, cx) {
    const p = props() ?? {};
    const Face = FACES[p.kind] ?? TABS[p.open] ?? PlanTab;
    this.face = new Face();
    this.face.init(this, cx);
  }

  render(cx) {
    return this.face.render(cx);
  }

  async close(cx) {
    this.face.close?.(cx);
  }
}
