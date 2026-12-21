// plan.md -> plan model with stable ids (decisions D1.., views V1.., steps by number).

import { shortHash } from "./render.js";

export const SECTION_ORDER = Object.freeze(["Decisions", "Views", "Steps", "Risks"]);
export const REQUIRED_SECTIONS = Object.freeze(["Views", "Steps"]);

const FENCE = /^\s*(\`{3,}|~{3,})\s*([\w-]*)/;

function canonicalSection(name) {
  return SECTION_ORDER.find((s) => s.toLowerCase() === name.trim().toLowerCase()) ?? null;
}

/** Splits text into lines tagged with whether they sit inside a fenced code block. */
export function scanLines(text) {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const out = [];
  let fence = null;
  lines.forEach((raw, i) => {
    const m = FENCE.exec(raw);
    if (!fence && m) {
      fence = { marker: m[1], lang: m[2].toLowerCase(), start: i + 1 };
      out.push({ raw, n: i + 1, fenceOpen: fence });
    } else if (fence && m && raw.trim().startsWith(fence.marker[0].repeat(fence.marker.length)) && raw.trim().replace(/[\`~]/g, "") === "") {
      out.push({ raw, n: i + 1, fenceClose: fence });
      fence = null;
    } else {
      out.push({ raw, n: i + 1, inFence: fence });
    }
  });
  return out;
}

function splitList(value) {
  return value.split(/[,;]/).map((s) => s.trim().replace(/^\`|\`$/g, "")).filter(Boolean);
}

export function proseOf(lines) {
  return lines.map((l) => l.raw).join("\n").replace(/^\n+|\s+$/g, "");
}

function parseDecision(block, index) {
  const written = /^D(\d+)\s*[:.]\s*/i.exec(block.heading);
  const heading = block.heading.slice(written ? written[0].length : 0).trim();
  const options = [];
  const context = [];
  for (const l of block.body) {
    const m = /^\s*[-*+]\s+(.*)$/.exec(l.raw);
    if (m && !l.inFence) {
      const rec = /^\(recommended\)\s*/i.exec(m[1]);
      options.push({ text: m[1].slice(rec ? rec[0].length : 0).trim(), recommended: !!rec, line: l.n });
    } else if (l.raw.trim()) {
      context.push(l);
    }
  }
  return { id: written ? `D${+written[1]}` : `D${index + 1}`, question: heading, options, context: proseOf(context), line: block.line };
}

/** One "### <Kind>: <claim>" block of a Views section; shared by plans and inspections. */
export function parseView(block, index) {
  const colon = block.heading.indexOf(":");
  const kind = (colon >= 0 ? block.heading.slice(0, colon) : block.heading).trim();
  const title = colon >= 0 ? block.heading.slice(colon + 1).trim() : "";
  const d2Blocks = [];
  const prose = [];
  let current = null;
  for (const l of block.body) {
    if (l.fenceOpen && l.fenceOpen.lang === "d2") {
      current = { startLine: l.n + 1, lines: [] };
      continue;
    }
    if (current) {
      if (l.fenceClose) { d2Blocks.push(current); current = null; } else current.lines.push(l.raw);
      continue;
    }
    prose.push(l);
  }
  if (current) d2Blocks.push(current);
  const first = d2Blocks[0];
  return {
    id: `V${index + 1}`,
    kind,
    title,
    heading: block.heading,
    prose: proseOf(prose),
    source: first ? first.lines.join("\n") + "\n" : "",
    sourceLine: first ? first.startLine : null,
    d2BlockCount: d2Blocks.length,
    line: block.line,
  };
}

function parseSteps(body) {
  const steps = [];
  let step = null;
  for (const l of body) {
    const head = !l.inFence && /^(\d+)[.)]\s+(.*)$/.exec(l.raw);
    if (head) {
      step = { id: +head[1], title: head[2].trim(), depends: [], dependsInvalid: [], touches: [], pr: null, detail: [], line: l.n };
      steps.push(step);
      continue;
    }
    if (!step) continue;
    const field = !l.inFence && /^\s+[-*+]\s+(depends|touches|pr)\s*:\s*(.*)$/i.exec(l.raw);
    if (field) {
      const key = field[1].toLowerCase(), value = field[2].trim();
      if (key === "depends") {
        for (const token of splitList(value)) {
          const n = /^(?:step\s*)?(\d+)$/i.exec(token);
          if (n) step.depends.push(+n[1]); else step.dependsInvalid.push(token);
        }
      } else if (key === "touches") step.touches.push(...splitList(value));
      else step.pr = value || null;
      continue;
    }
    step.detail.push(l.raw.replace(/^ {1,4}/, ""));
  }
  for (const s of steps) s.detail = s.detail.join("\n").replace(/^\n+|\s+$/g, "");
  return steps;
}

function parseRisks(body) {
  const risks = [];
  for (const l of body) {
    const m = !l.inFence && /^[-*+]\s+(.*)$/.exec(l.raw);
    if (m) risks.push({ text: m[1].trim(), line: l.n });
    else if (risks.length && /^\s+\S/.test(l.raw)) risks[risks.length - 1].text += " " + l.raw.trim();
  }
  return risks;
}

/** Groups section body lines into "### " blocks (outside code fences). */
export function subBlocks(body) {
  const blocks = [];
  for (const l of body) {
    const m = !l.inFence && !l.fenceOpen && /^###\s+(.*?)\s*#*\s*$/.exec(l.raw);
    if (m) blocks.push({ heading: m[1], line: l.n, body: [] });
    else if (blocks.length) blocks[blocks.length - 1].body.push(l);
  }
  return blocks;
}

/**
 * Parses plan.md. Never throws: anything malformed is left for lintPlan to report.
 * Returns {title, titleLine, goal, sections: [{name, canonical, line}], decisions, views, steps, risks}.
 */
export function parsePlan(text) {
  const { title, titleLine, preamble, sections } = splitDocument(text, canonicalSection);
  const goalLines = quoteLines(preamble).map((l) => l.text);
  const goalText = goalLines.join(" ").trim();
  const goal = goalText ? goalText.replace(/^goal\s*:\s*/i, "") : null;
  const bodyOf = (name) => sections.find((s) => s.canonical === name)?.body ?? [];
  return {
    title,
    titleLine,
    goal,
    sections: sections.map(({ name, canonical, line }) => ({ name, canonical, line })),
    decisions: subBlocks(bodyOf("Decisions")).map(parseDecision),
    views: subBlocks(bodyOf("Views")).map(parseView),
    steps: parseSteps(bodyOf("Steps")),
    risks: parseRisks(bodyOf("Risks")),
  };
}

/**
 * Splits a document into its "# " title, the lines before the first "## " section, and the sections with their body lines.
 * `canonical(name)` maps a section heading to the name the document type knows, or null.
 */
export function splitDocument(text, canonical) {
  const lines = scanLines(String(text ?? ""));
  let title = null, titleLine = null;
  const preamble = [];
  const sections = [];
  let section = null;
  for (const l of lines) {
    const code = l.inFence || l.fenceOpen || l.fenceClose;
    const h1 = !code && /^#\s+(.*?)\s*#*\s*$/.exec(l.raw);
    const h2 = !code && /^##\s+(.*?)\s*#*\s*$/.exec(l.raw);
    if (h1 && title === null && !sections.length) { title = h1[1]; titleLine = l.n; continue; }
    if (h2) {
      section = { name: h2[1], canonical: canonical(h2[1]), line: l.n, body: [] };
      sections.push(section);
      continue;
    }
    if (section) section.body.push(l);
    else preamble.push(l);
  }
  return { title, titleLine, preamble, sections };
}

/** The "> " quote lines among scanned lines, outside code, without their marker. */
export function quoteLines(lines) {
  return lines
    .filter((l) => !(l.inFence || l.fenceOpen || l.fenceClose) && /^>\s?/.test(l.raw))
    .map((l) => ({ text: l.raw.replace(/^>\s?/, "").trim(), line: l.n }));
}

/** A short stable key for a plan path, here or on another machine: the name of the mod's data folder for that plan. */
export function planKey(absolutePath, machine = null) {
  return machine ? shortHash(machine, absolutePath) : shortHash(absolutePath);
}
