// architect check: lint rules over a parsed plan plus the facts only d2 can give.

import { SECTION_ORDER, REQUIRED_SECTIONS } from "./plan.js";
import { KNOWN_CLASSES, STATUS_CLASSES } from "./render.js";
import { leafShapes, connectionEnds, canonicalObjectId } from "./hits.js";

export const SHAPE_BUDGET = 9;
export const SHAPE_LIMIT = 12;
export const MESSAGE_BUDGET = 10;
export const FORBIDDEN_STYLE_KEYS = Object.freeze([
  "fill", "fill-pattern", "stroke", "font-color", "font", "font-size", "bold", "italic", "underline", "text-transform",
]);

export const issue = (severity, rule, where, line, message) => ({ severity, rule, where, line: line ?? null, message });

export function viewName(v) {
  return v.title ? `${v.id} "${v.title}"` : `${v.id} "${v.heading}"`;
}

export function plural(n, one, many = one + "s") {
  return `${n} ${n === 1 ? one : many}`;
}

/** Class names a d2 source applies with `class: x` or `class: [x; y]`, with their source line. */
export function classUsages(source) {
  const out = [];
  source.split("\n").forEach((text, i) => {
    const re = /\bclass\s*:\s*(\[[^\]]*\]|[^;{}\n]+)/g;
    let m;
    while ((m = re.exec(text))) {
      const names = m[1].replace(/^\[|\]$/g, "").split(/[;,]/).map((s) => s.trim().replace(/^["']|["']$/g, "")).filter(Boolean);
      for (const name of names) out.push({ name, line: i + 1 });
    }
  });
  return out;
}

/** Inline style keys that set colours or fonts: `style.fill`, or keys inside a `style: {…}` map. */
export function forbiddenStyles(source) {
  const out = [];
  const lines = source.split("\n");
  let depth = 0; // > 0 while inside a style map
  lines.forEach((text, i) => {
    const line = i + 1;
    const dotted = /\bstyle\.([\w-]+)/g;
    let m;
    while ((m = dotted.exec(text))) if (FORBIDDEN_STYLE_KEYS.includes(m[1])) out.push({ key: "style." + m[1], line });
    const overrides = /\b((?:dark-)?theme-overrides)\b/.exec(text);
    if (overrides) out.push({ key: overrides[1], line });
    let rest = text;
    if (depth === 0) {
      const open = /\bstyle\s*:\s*\{/.exec(rest);
      if (!open) return;
      rest = rest.slice(open.index + open[0].length);
      depth = 1;
    }
    let content = "";
    for (const ch of rest) {
      if (ch === "{") depth++;
      else if (ch === "}") { depth--; if (depth === 0) break; }
      content += ch;
    }
    const keys = /(?:^|[;{\s])([\w-]+)\s*:/g;
    while ((m = keys.exec(content))) if (FORBIDDEN_STYLE_KEYS.includes(m[1])) out.push({ key: "style." + m[1], line });
  });
  return out;
}

/**
 * Ids of root shapes placed with a constant `near` (titles, notes) whose shape is text or Markdown.
 * They annotate the diagram, so they do not count against the shape budget.
 */
export function nearTextShapeIds(source) {
  const facts = new Map();
  const fact = (id) => facts.get(id) ?? facts.set(id, {}).get(id);
  const stack = [];
  for (const raw of source.split("\n")) {
    const text = /^\s*#/.test(raw) ? "" : raw;
    const parts = text.split(/([{}])/);
    let line = "";
    for (const part of parts) {
      if (part === "{") {
        const decl = /(?:^|[;\s])([\w.-]+)\s*:\s*(\|md[\s\S]*)?[^;{]*$/.exec(line);
        const id = decl ? decl[1] : null;
        if (id && decl[2]) fact(stack.concat(id).join(".")).markdown = true;
        stack.push(id);
        line = "";
      } else if (part === "}") {
        readKeys(line);
        stack.pop();
        line = "";
      } else line += part;
    }
    readKeys(line);
    const decl = /^\s*([\w.-]+)\s*:\s*\|md\b/.exec(text);
    if (decl) fact(stack.concat(decl[1]).join(".")).markdown = true;
  }
  function readKeys(segment) {
    const owner = stack.length ? stack[stack.length - 1] : null;
    const path = stack.filter(Boolean).join(".");
    for (const m of segment.matchAll(/(?:^|[;\s])([\w.-]+)\s*:\s*([^;]*)/g)) {
      const key = m[1], value = m[2].trim();
      const dotted = /^(.*)\.(near|shape)$/.exec(key);
      const target = dotted ? (path ? path + "." : "") + dotted[1] : owner ? path : null;
      const prop = dotted ? dotted[2] : key;
      if (!target || dotted?.[1].endsWith("label") || dotted?.[1].endsWith("icon")) continue;
      if (prop === "near" && /^(top|center|bottom)-(left|center|right)$/.test(value)) fact(target).near = true;
      if (prop === "shape" && /^text$/.test(value)) fact(target).text = true;
    }
  }
  return [...facts].filter(([id, f]) => !id.includes(".") && f.near && (f.text || f.markdown)).map(([id]) => id);
}

function isSequence(view, hits) {
  if (hits) return hits.regions.some((r) => r.kind === "lifeline");
  return /^\s*shape\s*:\s*sequence[-_]diagram\s*$/m.test(view.source);
}

function lintStructure(plan) {
  const out = [];
  if (!plan.title) out.push(issue("error", "title", "plan", 1, 'The plan has no title. Start the file with "# <plan title>".'));
  if (!plan.goal) out.push(issue("warn", "goal", "plan", plan.titleLine, 'The plan has no goal. Add "> Goal: <one sentence>" under the title.'));
  for (const s of plan.sections) {
    if (!s.canonical) out.push(issue("warn", "unknown-section", "plan", s.line, `"## ${s.name}" is not a plan section. Move its content into a view, a step or Risks; the sections are ${SECTION_ORDER.join(", ")}.`));
  }
  const known = plan.sections.filter((s) => s.canonical);
  const seen = new Set();
  for (const s of known) {
    if (seen.has(s.canonical)) out.push(issue("error", "section-order", "plan", s.line, `"## ${s.canonical}" appears twice. Merge them into one section.`));
    seen.add(s.canonical);
  }
  for (let i = 1; i < known.length; i++) {
    const a = known[i - 1], b = known[i];
    if (SECTION_ORDER.indexOf(b.canonical) < SECTION_ORDER.indexOf(a.canonical)) {
      out.push(issue("error", "section-order", "plan", b.line, `"## ${b.canonical}" comes after "## ${a.canonical}". Keep the sections in the order ${SECTION_ORDER.join(", ")}.`));
    }
  }
  for (const name of REQUIRED_SECTIONS) {
    if (!seen.has(name)) {
      const after = SECTION_ORDER[SECTION_ORDER.indexOf(name) - 1];
      out.push(issue("error", "missing-section", "plan", null, `The plan has no "## ${name}" section. Add it after ${after}.`));
    }
  }
  if (seen.has("Views") && plan.views.length === 0) out.push(issue("error", "missing-section", "plan", plan.sections.find((s) => s.canonical === "Views").line, '"## Views" has no views. Add at least one "### What changes: <claim>" view with a d2 block.'));
  if (seen.has("Steps") && plan.steps.length === 0) out.push(issue("error", "missing-section", "plan", plan.sections.find((s) => s.canonical === "Steps").line, '"## Steps" has no steps. Add numbered steps such as "1. <step title>".'));
  return out;
}

function lintDecisions(plan) {
  const out = [];
  const seen = new Set();
  for (const d of plan.decisions) {
    if (seen.has(d.id)) out.push(issue("error", "decision-id", d.id, d.line, `Two decisions are called ${d.id}. Give each decision its own number; an answered decision keeps its number free, so take the next unused one.`));
    seen.add(d.id);
  }
  for (const d of plan.decisions) {
    const name = `${d.id} "${d.question}"`;
    const n = d.options.length;
    if (n < 2) out.push(issue("error", "decision-options", d.id, d.line, `${name} has ${plural(n, "option")}; a decision needs 2 to 4. Add the alternatives the person can choose from, or drop the decision.`));
    if (n > 4) out.push(issue("error", "decision-options", d.id, d.line, `${name} has ${n} options; a decision needs 2 to 4. Keep the 4 strongest options.`));
    const rec = d.options.filter((o) => o.recommended).length;
    if (rec > 1) out.push(issue("error", "decision-recommended", d.id, d.line, `${name} marks ${rec} options as recommended. Mark at most one with "(recommended)".`));
  }
  return out;
}

function lintViewTitle(v) {
  const name = viewName(v);
  if (!v.title) return [issue("warn", "view-title", v.id, v.line, `${v.id} "${v.heading}" has no claim in its title. Write "### <Kind>: <claim>", for example "How it flows: Exports never block the event pipeline".`)];
  if (v.title.toLowerCase().replace(/[^a-z0-9 ]/g, "").trim() === v.kind.toLowerCase().replace(/[^a-z0-9 ]/g, "").trim()) {
    return [issue("warn", "view-title", v.id, v.line, `${name} repeats its kind as the title. State the claim the diagram makes, such as "Exports run beside the event pipeline".`)];
  }
  const words = v.title.split(/\s+/).filter(Boolean).length;
  if (words < 4) return [issue("warn", "view-title", v.id, v.line, `${name} has ${plural(words, "word")} in its title; a claim needs at least four. State what the diagram shows as a sentence.`)];
  return [];
}

function lintViewSource(v) {
  const out = [];
  const name = viewName(v);
  const at = (line) => (v.sourceLine ? v.sourceLine + line - 1 : v.line);
  for (const u of classUsages(v.source)) {
    if (!KNOWN_CLASSES.includes(u.name)) out.push(issue("error", "unknown-class", v.id, at(u.line), `${name} uses the unknown class "${u.name}" (line ${u.line} of its d2 block). Use one of ${KNOWN_CLASSES.join(", ")}.`));
  }
  for (const s of forbiddenStyles(v.source)) {
    out.push(issue("error", "inline-style", v.id, at(s.line), `${name} sets ${s.key} (line ${s.line} of its d2 block). Remove it and apply a class instead; colours and fonts come from the theme.`));
  }
  v.source.split("\n").forEach((text, i) => {
    if (/\bd2-legend\b/.test(text)) out.push(issue("error", "legend", v.id, at(i + 1), `${name} defines a d2-legend (line ${i + 1} of its d2 block). Remove it; the Plan tab draws its own legend and d2's ignores the theme.`));
    const icon = /\bicon\s*:\s*(https?:\/\/[^\s;}]+)/.exec(text);
    if (icon) out.push(issue("error", "remote-icon", v.id, at(i + 1), `${name} loads a remote icon ${icon[1]} (line ${i + 1} of its d2 block). Use a local file or no icon; remote icons need the network at render time.`));
  });
  return out;
}

function lintViewFacts(v, facts) {
  const out = [];
  const name = viewName(v);
  for (const d of facts?.diagnostics ?? []) {
    const where = d.line ? ` (line ${d.line} of its d2 block)` : "";
    if (d.severity === "error") out.push(issue("error", "d2-compile", v.id, d.planLine ?? v.sourceLine ?? v.line, `${name} does not compile: ${d.message}${where}. Fix the d2 source.`));
    else out.push(issue("warn", "d2-warning", v.id, d.planLine ?? v.sourceLine ?? v.line, `${name}: d2 warns: ${d.message}${where}. Change the source so d2 stops warning.`));
  }
  const hits = facts?.hits;
  if (!hits) return out;
  if (isSequence(v, hits)) {
    const actors = hits.regions.filter((r) => r.kind === "lifeline").length;
    const messages = hits.regions.filter((r) => r.kind === "connection").length;
    if (actors > SHAPE_LIMIT) out.push(issue("error", "budget", v.id, v.line, `${name} has ${actors} actors; the limit is ${SHAPE_LIMIT}. Split it into two sequence views.`));
    else if (actors > SHAPE_BUDGET) out.push(issue("warn", "budget", v.id, v.line, `${name} has ${actors} actors; the budget is ${SHAPE_BUDGET}. Split it into two sequence views.`));
    if (messages > MESSAGE_BUDGET) out.push(issue("warn", "budget", v.id, v.line, `${name} has ${messages} messages; the budget is ${MESSAGE_BUDGET}. Split the flow into two sequence views.`));
  } else {
    const annotations = new Set(nearTextShapeIds(v.source));
    const n = leafShapes(hits).filter((s) => !annotations.has(s.id)).length;
    if (n > SHAPE_LIMIT) out.push(issue("error", "budget", v.id, v.line, `${name} has ${n} shapes; the limit is ${SHAPE_LIMIT}. Split it into an overview and a detail view.`));
    else if (n > SHAPE_BUDGET) out.push(issue("warn", "budget", v.id, v.line, `${name} has ${n} shapes; the budget is ${SHAPE_BUDGET}. Split it into an overview and a detail view.`));
  }
  for (const c of hits.regions.filter((r) => r.kind === "connection")) {
    if (!c.label) {
      const ends = connectionEnds(c.id);
      const arrow = ends ? `${ends.from} ${ends.arrow} ${ends.to}` : c.id;
      out.push(issue("error", "connection-label", v.id, v.line, `${name} has an unlabelled connection ${arrow}. Label every connection with what flows or why.`));
    }
  }
  for (const cls of new Set(hits.regions.flatMap((r) => r.classes))) {
    if (!KNOWN_CLASSES.includes(cls) && !classUsages(v.source).some((u) => u.name === cls)) {
      out.push(issue("error", "unknown-class", v.id, v.line, `${name} uses the unknown class "${cls}". Use one of ${KNOWN_CLASSES.join(", ")}.`));
    }
  }
  return out;
}

function lintSteps(plan, viewFacts) {
  const out = [];
  const ids = new Set();
  for (const s of plan.steps) {
    if (ids.has(s.id)) out.push(issue("error", "step-number", `S${s.id}`, s.line, `Step ${s.id} is numbered twice. Number the steps 1, 2, 3 in order.`));
    ids.add(s.id);
  }
  for (const s of plan.steps) {
    for (const token of s.dependsInvalid) out.push(issue("error", "step-depends", `S${s.id}`, s.line, `Step ${s.id} has "depends: ${token}", which is not a step number. List step numbers separated by commas.`));
    for (const d of s.depends) if (!ids.has(d)) out.push(issue("error", "step-depends", `S${s.id}`, s.line, `Step ${s.id} depends on step ${d}, which does not exist. Refer to an existing step number.`));
  }
  for (const cycle of findCycles(plan.steps)) {
    const first = plan.steps.find((s) => s.id === cycle[0]);
    out.push(issue("error", "step-cycle", `S${cycle[0]}`, first?.line, `Steps ${cycle.join(" -> ")} -> ${cycle[0]} depend on each other in a cycle. Remove one of these dependencies.`));
  }
  const allHits = plan.views.map((v) => viewFacts[v.id]?.hits);
  if (allHits.length && allHits.every(Boolean)) {
    const objects = new Set(allHits.flatMap((h) => h.regions.map((r) => r.id)));
    for (const s of plan.steps) {
      for (const t of s.touches) {
        if (!objects.has(canonicalObjectId(t))) out.push(issue("error", "step-touches", `S${s.id}`, s.line, `Step ${s.id} touches "${t}", which is not an object in any view. Use the d2 id of a shape, such as ${[...objects].find((o) => !o.includes("(")) ?? "backend.api"}.`));
      }
    }
  }
  return out;
}

/** Dependency cycles among steps, each as the list of step ids in order, reported once. */
export function findCycles(steps) {
  const deps = new Map(steps.map((s) => [s.id, s.depends]));
  const state = new Map();
  const cycles = [];
  const seen = new Set();
  const stack = [];
  const visit = (id) => {
    state.set(id, "open");
    stack.push(id);
    for (const d of deps.get(id) ?? []) {
      if (!deps.has(d)) continue;
      if (state.get(d) === "open") {
        const cycle = stack.slice(stack.indexOf(d));
        const key = [...cycle].sort((a, b) => a - b).join(",");
        if (!seen.has(key)) { seen.add(key); cycles.push(cycle); }
      } else if (!state.has(d)) visit(d);
    }
    stack.pop();
    state.set(id, "done");
  };
  for (const s of steps) if (!state.has(s.id)) visit(s.id);
  return cycles;
}

function lintChange(plan, viewFacts) {
  const out = [];
  const used = new Set(plan.views.flatMap((v) => [
    ...classUsages(v.source).map((u) => u.name),
    ...(viewFacts[v.id]?.hits?.regions.flatMap((r) => r.classes) ?? []),
  ]));
  if (plan.views.length && !STATUS_CLASSES.some((c) => used.has(c))) {
    out.push(issue("warn", "no-change", "plan", null, "No object in any view carries new, changed or removed, so the plan shows nothing changing. Apply status classes in the \"What changes\" view."));
  }
  const first = plan.views[0];
  if (first && first.kind.trim().toLowerCase() !== "what changes") {
    out.push(issue("warn", "first-view", first.id, first.line, `The first view ${first.id} is "${first.kind}", not "What changes". Put a "What changes" view first, so the reviewer sees the change before the details.`));
  }
  return out;
}

/**
 * All lint issues of a plan. `viewFacts` maps a view id to what d2 told the caller:
 * {diagnostics: parseD2Output(stderr, …), hits: parseHits(svg) | undefined}. Rules that need a fact
 * the caller did not pass are skipped. Returns [{severity: "error"|"warn", rule, where, line, message}].
 */
export function lintPlan(plan, viewFacts = {}) {
  const issues = [...lintStructure(plan), ...lintDecisions(plan), ...lintViews(plan.views, viewFacts)];
  issues.push(...lintSteps(plan, viewFacts), ...lintChange(plan, viewFacts));
  return issues;
}

/** The rules every view follows, in a plan or an inspection: one d2 block that compiles, a claim, the budget, labels, classes only. */
export function lintViews(views, viewFacts = {}) {
  const issues = [];
  for (const v of views) {
    const name = viewName(v);
    if (v.d2BlockCount === 0) issues.push(issue("error", "d2-block", v.id, v.line, `${name} has no d2 block. Add exactly one \`\`\`d2 block with the diagram.`));
    if (v.d2BlockCount > 1) issues.push(issue("error", "d2-block", v.id, v.line, `${name} has ${v.d2BlockCount} d2 blocks. Keep one diagram per view and move the others into views of their own.`));
    issues.push(...lintViewTitle(v), ...lintViewSource(v), ...lintViewFacts(v, viewFacts[v.id]));
  }
  return issues;
}

export function hasErrors(issues) {
  return issues.some((i) => i.severity === "error");
}

/** One line per issue, as `architect check` prints them: "plan.md:42: error: <message>". */
export function formatIssues(issues, file = "plan.md") {
  return issues
    .slice()
    .sort((a, b) => (a.line ?? 0) - (b.line ?? 0))
    .map((i) => `${file}${i.line ? ":" + i.line : ""}: ${i.severity === "error" ? "error" : "warning"}: ${i.message}`);
}

export function lintSummary(issues) {
  const e = issues.filter((i) => i.severity === "error").length;
  const w = issues.length - e;
  if (!issues.length) return "No problems.";
  return `${plural(e, "error")}, ${plural(w, "warning")}.`;
}
