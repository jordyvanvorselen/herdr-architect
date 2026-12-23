// herdr-architect: one document tab that adapts to its document (a plan or an inspection), plus the popups and
// dialogs it opens. Faces are chosen by props.kind; the tab itself has props {plan, terminal, cwd}, {open: "inspection"} or {open: "whats-new"}.
import { View } from "gpui-kit";
import { props } from "herdr";
import { PlanTab } from "./ui/plan-tab.js";
import { InspectionTab } from "./ui/inspection-tab.js";
import { CommentPopup } from "./ui/comment.js";
import { AgentPicker } from "./ui/pick-agent.js";
import { ConfirmApprove } from "./ui/confirm-approve.js";
import { ConfirmTerminal } from "./ui/confirm-terminal.js";
import { ConfirmPublish } from "./ui/confirm-publish.js";
import { WhatsNewTab } from "./ui/whats-new.js";
import { prFromPath } from "./core/inspection.js";

const FACES = {
  comment: CommentPopup, "pick-agent": AgentPicker, "confirm-approve": ConfirmApprove, "confirm-terminal": ConfirmTerminal,
  "confirm-publish": ConfirmPublish,
};
const TABS = { plan: PlanTab, inspection: InspectionTab, "whats-new": WhatsNewTab };

/** Which tab a document opens in: by its file name first; the tab itself switches when the content says otherwise. */
function tabKind(p) {
  if (p.open === "inspection" || p.open === "whats-new") return p.open;
  return p.plan && prFromPath(p.plan) != null ? "inspection" : "plan";
}

export default class Architect extends View {
  init(_props, cx) {
    const p = props() ?? {};
    const Face = FACES[p.kind] ?? TABS[tabKind(p)];
    this.face = new Face();
    this.face.init(this, cx);
  }

  /** Hands the tab to the other document type, keeping the path and machine it found (a plan.md that holds an inspection, say). */
  adopt(kind, path, cx, machine = null) {
    if (!TABS[kind] || this.face instanceof TABS[kind]) return;
    this.face.close?.(cx);
    this.face = new TABS[kind]();
    this.face.init(this, cx, path, machine);
    cx.notify();
  }

  render(cx) {
    return this.face.render(cx);
  }

  async close(cx) {
    this.face.close?.(cx);
  }
}
