// Review text sent to the agent: chosen decisions and comments, or a short approval.

import { connectionEnds, isConnectionId } from "./hits.js";

/**
 * Describes a comment target in words. Targets:
 * {view, object?, label?} (a whole view, or an object in it by d2 id), {step}, {decision}.
 */
export function describeTarget(plan, target = {}) {
  if (target.step != null) {
    const step = plan.steps.find((s) => s.id === Number(target.step));
    return step ? `step ${step.id} "${step.title}"` : `step ${target.step}`;
  }
  if (target.decision) {
    const d = plan.decisions.find((x) => x.id === target.decision);
    return d ? `${d.id} "${d.question}"` : target.decision;
  }
  if (target.view) {
    const v = plan.views.find((x) => x.id === target.view);
    const viewText = v ? `${v.id} "${v.kind}: ${v.title}"` : target.view;
    if (!target.object) return viewText;
    const label = target.label ? ` "${target.label}"` : "";
    if (isConnectionId(target.object)) {
      const ends = connectionEnds(target.object);
      const arrow = ends ? `${ends.from} ${ends.arrow} ${ends.to}` : target.object;
      return `${viewText}, arrow \`${arrow}\`${label}`;
    }
    return `${viewText}, node \`${target.object}\`${label}`;
  }
  return "the plan as a whole";
}

function quote(text) {
  return String(text).trim().split("\n").map((l) => (l ? "> " + l : ">")).join("\n");
}

/** Decisions the person answered, as [{decision, option, index}] in plan order. Unknown ids and indexes are dropped. */
export function answeredDecisions(plan, chosen = {}) {
  return plan.decisions
    .filter((d) => Number.isInteger(chosen[d.id]) && d.options[chosen[d.id]])
    .map((d) => ({ decision: d, option: d.options[chosen[d.id]], index: chosen[d.id] }));
}

/**
 * The Markdown review. `chosen` maps decision ids to the chosen option index; `comments` is
 * [{target, text}]; `planPath` is how the agent should refer to the plan file.
 */
export function composeReview({ plan, version, chosen = {}, comments = [], planPath = ".architect/plan.md" }) {
  const answers = answeredDecisions(plan, chosen);
  const unanswered = plan.decisions.filter((d) => !answers.some((a) => a.decision === d));
  const notes = comments.filter((c) => String(c.text ?? "").trim());
  const out = [`# Review of "${plan.title ?? "Untitled plan"}" (v${version})`, ""];
  out.push(`The person reviewed v${version} of ${planPath}: ${answers.length} of ${plan.decisions.length} decisions answered, ${notes.length} ${notes.length === 1 ? "comment" : "comments"}.`);
  if (answers.length || unanswered.length) {
    out.push("", "## Decisions", "");
    for (const { decision, option } of answers) {
      const recommended = decision.options.find((o) => o.recommended);
      const note = option.recommended ? " (your recommendation)" : recommended ? ` (instead of your recommendation: ${recommended.text})` : "";
      out.push(`- ${decision.id} ${decision.question} **${option.text}**${note}`);
    }
    for (const d of unanswered) out.push(`- ${d.id} ${d.question} Not answered yet: keep it open.`);
  }
  if (notes.length) {
    out.push("", "## Comments");
    notes.forEach((c, i) => {
      out.push("", `${i + 1}. On ${describeTarget(plan, c.target)}:`, "", quote(c.text));
    });
  }
  out.push("", "## What to do", "", `Revise ${planPath} to settle the decisions and address every comment, then run \`architect check\` and fix what it reports. Keep the view, step and decision ids stable where their meaning did not change.`);
  return out.join("\n") + "\n";
}

/** The short message sent when the person approves a version without changes. */
export function composeApproval({ plan, version, planPath = ".architect/plan.md" }) {
  return `Plan "${plan.title ?? "Untitled plan"}" v${version} (${planPath}) is approved. Go ahead and implement it, step by step.`;
}

/** The footer's primary action: send when there is something to send, otherwise approve. */
export function primaryAction({ plan, chosen = {}, comments = [] }) {
  const decisions = answeredDecisions(plan, chosen).length;
  const notes = comments.filter((c) => String(c.text ?? "").trim()).length;
  if (!decisions && !notes) return { kind: "approve", label: "Approve plan" };
  return {
    kind: "send",
    label: `Send review · ${decisions} ${decisions === 1 ? "decision" : "decisions"}, ${notes} ${notes === 1 ? "comment" : "comments"}`,
  };
}
