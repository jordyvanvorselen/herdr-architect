// architect check for inspections: the shared view rules plus anchors, findings, verdicts and published comments.
// The stored diff (.architect/inspect-<pr>.diff) stands in for GitHub, so every rule runs offline.

import { INSPECTION_SECTIONS, INSPECTION_REQUIRED, VERDICTS, REAL_ANSWERS } from "./inspection.js";
import { ANCHOR_LEVELS } from "./placement.js";
import { diffFile, filesMatching, isCommentable, hunkRanges, formatRanges, mentionsSymbol, pathMatcher } from "./diffmap.js";
import { canonicalObjectId } from "./hits.js";
import { issue, viewName, plural, lintViews } from "./lint.js";

const LIST_LIMIT = 5;

function listSome(items) {
  const shown = items.slice(0, LIST_LIMIT).join(", ");
  return items.length > LIST_LIMIT ? `${shown} and ${items.length - LIST_LIMIT} more` : shown;
}

function findingName(f) {
  return f.title ? `${f.id} "${f.title}"` : f.id;
}

function prName(inspection) {
  return inspection.pr ? `PR #${inspection.pr}` : "the PR";
}

function lintStructure(ins, { expectedPr = null } = {}) {
  const out = [];
  const example = `# PR #${expectedPr ?? ins.pr ?? 412}: <PR title>`;
  if (!ins.title) out.push(issue("error", "title", "inspection", 1, `The inspection has no title. Start the file with "${example}".`));
  else if (!ins.pr) out.push(issue("error", "title", "inspection", ins.titleLine, `The title "${ins.title}" does not name the pull request. Write it as "${example}".`));
  else if (expectedPr && ins.pr !== expectedPr) out.push(issue("warn", "title", "inspection", ins.titleLine, `The title names PR #${ins.pr}, but the file is inspect-${expectedPr}.md. Make them match: the tab and round 2 find an inspection by its number.`));
  if (ins.title && !ins.prTitle && ins.pr) out.push(issue("warn", "title", "inspection", ins.titleLine, `The title names no PR title. Write "# PR #${ins.pr}: <PR title>".`));
  const header = "> Base: <branch> · Head: <branch> · <n> files · round <n>";
  if (ins.metaLine === null) out.push(issue("warn", "header", "inspection", ins.titleLine, `The inspection has no header line. Add "${header}" under the title.`));
  else {
    const missing = [["base", "Base: <branch>"], ["head", "Head: <branch>"], ["fileCount", "<n> files"], ["round", "round <n>"]].filter(([k]) => ins[k] === null).map(([, t]) => t);
    if (missing.length) out.push(issue("warn", "header", "inspection", ins.metaLine, `The header line lacks ${missing.join(", ")}. Write it as "${header}".`));
  }
  for (const s of ins.sections) {
    if (!s.canonical) out.push(issue("warn", "unknown-section", "inspection", s.line, `"## ${s.name}" is not an inspection section. Move its content into a view or a finding; the sections are ${INSPECTION_SECTIONS.join(", ")}.`));
  }
  const known = ins.sections.filter((s) => s.canonical);
  const seen = new Set();
  for (const s of known) {
    if (seen.has(s.canonical)) out.push(issue("error", "section-order", "inspection", s.line, `"## ${s.canonical}" appears twice. Merge them into one section.`));
    seen.add(s.canonical);
  }
  for (let i = 1; i < known.length; i++) {
    const a = known[i - 1], b = known[i];
    if (INSPECTION_SECTIONS.indexOf(b.canonical) < INSPECTION_SECTIONS.indexOf(a.canonical)) {
      out.push(issue("error", "section-order", "inspection", b.line, `"## ${b.canonical}" comes after "## ${a.canonical}". Keep the sections in the order ${INSPECTION_SECTIONS.join(", ")}.`));
    }
  }
  for (const name of INSPECTION_REQUIRED) {
    if (!seen.has(name)) out.push(issue("error", "missing-section", "inspection", null, `The inspection has no "## ${name}" section. Add it after the header, with a "### Module map: <claim>" view first.`));
  }
  if (seen.has("Views") && ins.views.length === 0) out.push(issue("error", "missing-section", "inspection", ins.sections.find((s) => s.canonical === "Views").line, '"## Views" has no views. Add at least one "### Module map: <claim>" view with a d2 block.'));
  const published = ins.sections.find((s) => s.canonical === "Published");
  if (published && (ins.round ?? 1) < 2) out.push(issue("warn", "round", "inspection", published.line, `"## Published" belongs to round 2 and later, but the header says round ${ins.round ?? 1}. Set "round 2" in the header, or remove the section.`));
  if (!published && (ins.round ?? 1) >= 2) out.push(issue("warn", "round", "inspection", ins.metaLine, `The header says round ${ins.round}, but there is no "## Published" section. List the comments published so far under "## Published", each with its verdict.`));
  return out;
}

function lintAnchor(anchor, where, line, subject) {
  const out = [];
  if (!anchor || !anchor.level) return [issue("error", "anchor", where, line, `${subject} has an empty anchor. Write "<level> <path>[#symbol][:line]", such as "file src/Status.kt".`)];
  if (!ANCHOR_LEVELS.includes(anchor.level)) {
    out.push(issue("error", "anchor", where, line, `${subject} has the anchor level "${anchor.level}". Use one of ${ANCHOR_LEVELS.join(", ")}.`));
    return out;
  }
  if (!anchor.path) out.push(issue("error", "anchor", where, line, `${subject} has a ${anchor.level} anchor without a path. Name the file it lands on, as in "${anchor.level} src/Status.kt${anchor.level === "line" ? ":42" : anchor.level === "symbol" ? "#onStatus" : ""}".`));
  else if (anchor.level === "line" && !anchor.line) out.push(issue("error", "anchor", where, line, `${subject} is anchored to a line of ${anchor.path} but names no line. Write "line ${anchor.path}:<line>", or anchor the file.`));
  else if (anchor.level === "symbol" && !anchor.symbol) out.push(issue("error", "anchor", where, line, `${subject} is anchored to a symbol of ${anchor.path} but names none. Write "symbol ${anchor.path}#<class or method>".`));
  return out;
}

function lintAnchorInDiff(anchor, diff, where, line, subject) {
  if (!anchor?.path || !ANCHOR_LEVELS.includes(anchor.level)) return [];
  const file = diffFile(diff, anchor.path);
  if (!file) {
    const folder = filesMatching(diff, [anchor.path]).length > 0 && !/[*?]/.test(anchor.path);
    if (folder && anchor.level === "module") return [];
    if (folder) return [issue("error", "anchor-path", where, line, `${subject} is anchored to ${anchor.path}, which is a folder. A ${anchor.level} anchor names one changed file; use "module ${anchor.path}" or name the file.`)];
    return [issue("error", "anchor-path", where, line, `${subject} is anchored to ${anchor.path}, which this PR does not change. Anchor it to one of the PR's ${plural(diff.files.length, "changed file")}, as listed in the stored diff.`)];
  }
  if (anchor.line && anchor.level !== "module" && anchor.level !== "file") {
    const side = anchor.side ?? (file.status === "removed" ? "LEFT" : "RIGHT");
    const lines = anchor.startLine ? [...Array(anchor.line - anchor.startLine + 1)].map((_, i) => anchor.startLine + i) : [anchor.line];
    const outside = lines.filter((n) => !isCommentable(file, side, n));
    if (file.binary) return [issue("error", "anchor-line", where, line, `${subject} names a line of ${file.path}, which is a binary file. Anchor the file instead: "file ${file.path}".`)];
    if (outside.length) {
      const shown = formatRanges(hunkRanges(file, side));
      const before = side === "LEFT" ? " before the change" : "";
      return [issue("error", "anchor-line", where, line, `${subject} is anchored to line ${outside[0]}${before} of ${file.path}, which is not in the diff, so GitHub would only take it as a file-level comment. Use a line the diff shows (${shown || "none"}) or anchor the file.`)];
    }
  }
  if (anchor.level === "symbol" && anchor.symbol && !anchor.line && !mentionsSymbol(file, anchor.symbol)) {
    return [issue("warn", "anchor-symbol", where, line, `${subject} is anchored to ${anchor.symbol}, which the diff of ${file.path} never mentions, so it lands as a file-level comment naming ${anchor.symbol}. Check the spelling, or add its declaration line: "symbol ${file.path}#${anchor.symbol}:<line>".`)];
  }
  return [];
}

function objectIdsOf(hits) {
  return new Set((hits?.regions ?? []).map((r) => r.id));
}

function lintViewAnnotations(v, facts, diff) {
  const out = [];
  const name = viewName(v);
  const ids = facts?.hits ? objectIdsOf(facts.hits) : null;
  const unknown = (id) => ids && !ids.has(canonicalObjectId(id));
  const example = ids ? [...ids].find((o) => !o.includes("(")) : null;
  const seenAnchors = new Map();
  for (const a of v.anchors) {
    const subject = `${name} object ${a.objectId}`;
    if (unknown(a.objectId)) out.push(issue("error", "anchor-object", v.id, a.line, `${name} anchors "${a.objectId}", which is not an object of this view. Use the d2 id of one of its shapes${example ? `, such as ${example}` : ""}.`));
    const key = canonicalObjectId(a.objectId);
    if (seenAnchors.has(key)) out.push(issue("error", "anchor-object", v.id, a.line, `${name} anchors ${a.objectId} twice (also on line ${seenAnchors.get(key)}). Keep one anchor per object; list its other files with "- files ${a.objectId}: <paths>".`));
    seenAnchors.set(key, a.line);
    out.push(...lintAnchor(a.anchor, v.id, a.line, subject));
    if (diff) out.push(...lintAnchorInDiff(a.anchor, diff, v.id, a.line, subject));
  }
  if (v.verdicts.length && !v.verdictKind) {
    out.push(issue("error", "verdict", v.id, v.verdicts[0].line, `${name} gives verdicts, but only "Plan vs actual" and "Review vs actual" views carry them. Remove the verdict lines or make the view one of those kinds.`));
  } else {
    for (const vd of v.verdicts) {
      if (!vd.verdict) out.push(issue("error", "verdict", v.id, vd.line, `${name} gives ${vd.objectId} the verdict "${vd.raw}". A ${v.kind} verdict is one of ${VERDICTS[v.verdictKind].map((x) => x.text).join(", ")}.`));
      if (unknown(vd.objectId)) out.push(issue("error", "verdict", v.id, vd.line, `${name} gives a verdict to "${vd.objectId}", which is not an object of this view. Use the d2 id of one of its shapes${example ? `, such as ${example}` : ""}.`));
    }
  }
  const planKind = v.verdictKind === "plan";
  if (!planKind && v.plan) out.push(issue("warn", "plan-line", v.id, v.plan.line, `${name} names a plan, but only a "Plan vs actual" view is judged against one. Drop the "- plan:" line or make the view a Plan vs actual.`));
  for (const d of v.decisions ?? []) {
    if (!planKind) out.push(issue("warn", "decision", v.id, d.line, `${name} checks decision ${d.id}, but decisions are checked in a "Plan vs actual" view. Move the line there.`));
    else if (d.honoured === null) out.push(issue("error", "decision", v.id, d.line, `${name} says decision ${d.id} is "${d.raw}". Write "honoured" or "not honoured", then a comma and a few words if needed.`));
  }
  for (const group of [...v.files.map((f) => ({ ...f, key: "files" })), ...v.aside.map((f) => ({ ...f, key: "aside" }))]) {
    if (unknown(group.objectId)) out.push(issue("error", "files-object", v.id, group.line, `${name} lists ${group.key} for "${group.objectId}", which is not an object of this view. Use the d2 id of the box that stands for them.`));
    if (!group.patterns.length) out.push(issue("error", "files-object", v.id, group.line, `${name} lists no paths for ${group.objectId}. Write "- ${group.key} ${group.objectId}: <path or glob>, …".`));
    if (diff) {
      const empty = group.patterns.filter((p) => !filesMatching(diff, [p]).length);
      if (empty.length) out.push(issue("warn", "files-match", v.id, group.line, `${name} lists ${listSome(empty)} for ${group.objectId}, which match${empty.length === 1 ? "es" : ""} none of the PR's changed files. Fix the path or drop it.`));
    }
  }
  return out;
}

function lintFindings(ins, viewFacts, diff) {
  const out = [];
  const seen = new Set();
  for (const f of ins.findings) {
    if (seen.has(f.id)) out.push(issue("error", "finding-id", f.id, f.line, `Two findings are called ${f.id}. Give each finding its own number.`));
    seen.add(f.id);
  }
  const allHits = ins.views.map((v) => viewFacts[v.id]?.hits);
  const objects = allHits.length && allHits.every(Boolean) ? new Set(allHits.flatMap((h) => h.regions.map((r) => r.id))) : null;
  const anchored = new Set(ins.views.flatMap((v) => [...v.anchors, ...v.files, ...v.aside].map((a) => canonicalObjectId(a.objectId))));
  for (const f of ins.findings) {
    const name = findingName(f);
    if (f.drift) {
      if (!f.verdict.verdict) out.push(issue("error", "finding-verdict", f.id, f.fields.verdict.line, `${name} has the verdict "${f.verdict.raw}". A drift finding's verdict is one of ${VERDICTS.plan.map((x) => x.text).join(", ")}.`));
    } else {
      const missing = ["real", "unfixed", "fix"].filter((k) => !f.fields[k]?.value);
      if (missing.length) out.push(issue("error", "finding-fields", f.id, f.line, `${name} lacks ${missing.map((k) => `"${k}"`).join(", ")}. Triage every finding: "- real: yes|no|unsure, <evidence>", "- unfixed: <what happens if it stays>", "- fix: ~<n> lines".`));
      if (f.real && f.fields.real.value && !f.real.answer) out.push(issue("error", "finding-real", f.id, f.fields.real.line, `${name} has "real: ${f.real.raw}". Start it with ${REAL_ANSWERS.join(", ")}, then one line of evidence.`));
    }
    if (!f.body) out.push(issue("error", "finding-body", f.id, f.line, `${name} has no comment text. Write the comment as it would be published, below its fields.`));
    if (f.object && objects && !objects.has(canonicalObjectId(f.object))) {
      out.push(issue("error", "finding-object", f.id, f.fields.object.line, `${name} is about "${f.object}", which is not an object in any view. Use the d2 id of a shape, such as ${[...objects].find((o) => !o.includes("(")) ?? "alarm.listener"}.`));
    }
    if (f.anchor) {
      out.push(...lintAnchor(f.anchor, f.id, f.fields.anchor.line, name));
      if (diff) out.push(...lintAnchorInDiff(f.anchor, diff, f.id, f.fields.anchor.line, name));
    } else if (!f.object) {
      out.push(issue("error", "finding-anchor", f.id, f.line, `${name} has no anchor and no object, so it has nowhere to land on GitHub. Add "- anchor: line <path>:<line>" (or file, symbol, module).`));
    } else if (!anchored.has(canonicalObjectId(f.object))) {
      out.push(issue("warn", "finding-anchor", f.id, f.line, `${name} has no anchor, and its object ${f.object} has none either, so it would land on the PR's first file. Add "- anchor: <level> <path>".`));
    }
  }
  return out;
}

function lintPublished(ins) {
  const out = [];
  const seen = new Set();
  for (const c of ins.published) {
    const name = c.target ? `${c.id} "${c.target}"` : c.id;
    if (seen.has(c.id)) out.push(issue("error", "published-id", c.id, c.line, `Two published comments are called ${c.id}. Give each its own number.`));
    seen.add(c.id);
    if (!c.verdict) out.push(issue("warn", "published-verdict", c.id, c.line, `${name} has no verdict. Add "- verdict: <${VERDICTS.review.map((x) => x.text).join("|")}>" after checking the new commits.`));
    else if (!c.verdict.verdict) out.push(issue("error", "published-verdict", c.id, c.fields.verdict.line, `${name} has the verdict "${c.verdict.raw}". Use one of ${VERDICTS.review.map((x) => x.text).join(", ")}.`));
    if (!c.thread) out.push(issue("warn", "published-thread", c.id, c.line, `${name} names no thread, so the tab cannot reply to it or resolve it. Add "- thread: <GitHub thread id>" from the published record.`));
    if (!c.quote) out.push(issue("warn", "published-quote", c.id, c.line, `${name} does not quote the comment as it was posted. Add it as "> …" lines.`));
    if (c.anchor) out.push(...lintAnchor(c.anchor, c.id, c.fields.anchor.line, name));
  }
  return out;
}

function lintCoverage(ins, diff) {
  const out = [];
  const patterns = [
    ...ins.views.flatMap((v) => [...v.anchors.map((a) => a.anchor?.path).filter(Boolean), ...v.files.flatMap((f) => f.patterns), ...v.aside.flatMap((f) => f.patterns)]),
    ...ins.findings.map((f) => f.anchor?.path).filter(Boolean),
  ];
  const matchers = patterns.map(pathMatcher);
  const loose = diff.files.filter((f) => !matchers.some((m) => m(f.path) || (f.oldPath && m(f.oldPath)))).map((f) => f.path);
  const views = ins.sections.find((s) => s.canonical === "Views");
  if (loose.length) {
    out.push(issue("warn", "coverage", "inspection", views?.line ?? null, `${plural(loose.length, "changed file")} of ${prName(ins)} ${loose.length === 1 ? "appears" : "appear"} in no anchor and no set-aside group: ${listSome(loose)}. Give ${loose.length === 1 ? "it" : "them"} to an object with "- files <d2 id>: <path or glob>" under a view, or set ${loose.length === 1 ? "it" : "them"} aside with "- aside <d2 id>: <glob>".`));
  }
  if (ins.fileCount !== null && ins.fileCount !== diff.files.length) {
    out.push(issue("warn", "header", "inspection", ins.metaLine, `The header says ${plural(ins.fileCount, "file")}, but the stored diff changes ${diff.files.length}. Correct the count, or store the PR's current diff again.`));
  }
  return out;
}

/**
 * All lint issues of an inspection. `viewFacts` is as for lintPlan. `diff` is the parsed stored diff (core/diffmap.js
 * parseDiff); pass null with `diffPath` when the file is missing, or leave it undefined to skip every rule that needs it.
 * `expectedPr` is the number in the file name.
 */
export function lintInspection(ins, viewFacts = {}, { diff, diffPath = null, expectedPr = null } = {}) {
  const issues = [...lintStructure(ins, { expectedPr }), ...lintViews(ins.views, viewFacts)];
  const usable = diff && diff.files.length ? diff : null;
  if (diff === null) {
    const pr = ins.pr ?? expectedPr ?? "<pr>";
    issues.push(issue("warn", "diff", "inspection", null, `There is no stored diff${diffPath ? ` at ${diffPath}` : ""}, so anchors and changed files were not checked. Store it with "gh pr diff ${pr} > ${diffPath ?? `.architect/inspect-${pr}.diff`}".`));
  } else if (diff && !diff.files.length) {
    issues.push(issue("warn", "diff", "inspection", null, `The stored diff${diffPath ? ` ${diffPath}` : ""} has no files, so anchors and changed files were not checked. Store it again with "gh pr diff ${ins.pr ?? expectedPr ?? "<pr>"}".`));
  }
  for (const v of ins.views) issues.push(...lintViewAnnotations(v, viewFacts[v.id], usable));
  issues.push(...lintFindings(ins, viewFacts, usable), ...lintPublished(ins));
  if (usable) issues.push(...lintCoverage(ins, usable));
  return issues;
}
