// herdr-architect: the Plan tab. One mod, three faces chosen by props.kind:
// the tab itself (props {plan, terminal, cwd}), and the comment popup, agent picker and send confirmations it opens.
import { View } from "gpui-kit";
import { props } from "herdr";
import { PlanTab } from "./ui/plan-tab.js";
import { CommentPopup } from "./ui/comment.js";
import { AgentPicker } from "./ui/pick-agent.js";
import { ConfirmApprove } from "./ui/confirm-approve.js";
import { ConfirmTerminal } from "./ui/confirm-terminal.js";

const FACES = { comment: CommentPopup, "pick-agent": AgentPicker, "confirm-approve": ConfirmApprove, "confirm-terminal": ConfirmTerminal };

export default class Architect extends View {
  init(_props, cx) {
    const Face = FACES[props()?.kind] ?? PlanTab;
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
