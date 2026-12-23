import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  KNOWN_CLASSES, assembleD2Input, d2Args, postProcessSvg, rsvgArgs, renderScaleForZoom,
  parseD2Output, shortHash, renderFileName,
} from "../mods/architect/core/render.js";
import { MACOS_FONTS } from "../mods/architect/core/tools.js";
import { themeFileText, themeRoles, mix, parseHex, DEFAULT_DARK_COLORS } from "../mods/architect/core/theme.js";
import { fixture, MOD } from "./helpers.mjs";

const rawSvg = fixture("svg/what-changes.svg");

describe("theme file", () => {
  test("a dark colour map picks d2's dark base theme 200 and maps the panel colours onto its palette (SPIKE.md C)", () => {
    const text = themeFileText(DEFAULT_DARK_COLORS, { dark: true });
    assert.match(text, /theme: 200\n/);
    assert.match(text, /N1: "#eeeeef"/, "N1 is the foreground");
    assert.match(text, /N7: "#111720"/, "N7 is the background");
    assert.match(text, /B1: "#91b6ee"/, "B1 is the accent");
  });

  test("a light colour map picks the light base theme 0", () => {
    assert.match(themeFileText({}, { dark: false }), /theme: 0\n/);
  });

  test("it defines every arch-* variable that classes.d2 refers to, so the vocabulary compiles against any theme", () => {
    const classes = readFileSync(join(MOD, "d2/classes.d2"), "utf8");
    const used = new Set([...classes.matchAll(/\$\{([\w-]+)\}/g)].map((m) => m[1]));
    const text = themeFileText();
    for (const name of used) assert.match(text, new RegExp(`\\n  ${name}: "#[0-9a-f]{6}"`), `theme file defines ${name}`);
  });

  test("status colours come from the terminal greens, yellows and reds of the theme", () => {
    const roles = themeRoles({ ansi2: "#00ff00", ansi3: "#ffff00", ansi1: "#ff0000" });
    assert.deepEqual([roles.new, roles.changed, roles.removed], ["#00ff00", "#ffff00", "#ff0000"]);
  });

  test("translucent Herdr colours such as border #ffffff18 are flattened onto the background, because d2 needs opaque hex", () => {
    const roles = themeRoles({ ...DEFAULT_DARK_COLORS, raised: "#ffffff18" });
    assert.match(roles.raised, /^#[0-9a-f]{6}$/);
    assert.equal(roles.raised, mix("#ffffff18", "#111720"));
  });

  test("missing or malformed colours fall back to the built-in defaults instead of producing a broken d2 file", () => {
    const roles = themeRoles({ accent: "not a colour", foreground: undefined });
    assert.equal(roles.accent, "#91b6ee");
    assert.equal(roles.foreground, "#eeeeef");
  });

  test("hex parsing accepts 3, 4, 6 and 8 digits and rejects the rest", () => {
    assert.deepEqual(parseHex("#fff"), { r: 255, g: 255, b: 255, a: 1 });
    assert.equal(parseHex("#ffffff80").a.toFixed(2), "0.50");
    assert.equal(parseHex("red"), null);
    assert.equal(mix("#ffffff", "#000000", 0.5), "#808080");
  });
});

describe("d2 input and arguments", () => {
  test("the input is theme, then vocabulary, then the view, and knows where the view starts", () => {
    const input = assembleD2Input({ theme: "t1\nt2\n", classes: "c1", source: "v1\nv2" });
    assert.equal(input.text, "t1\nt2\nc1\nv1\nv2\n");
    assert.equal(input.sourceStartLine, 4);
    assert.equal(input.text.split("\n")[input.sourceStartLine - 1], "v1");
  });

  test("d2 measures with the given TTFs (SPIKE.md B) and omits its version stamp", () => {
    const args = d2Args({ input: "in.d2", output: "out.svg", fonts: MACOS_FONTS });
    assert.deepEqual(args, [
      "--omit-version",
      "--font-regular", MACOS_FONTS.regular, "--font-bold", MACOS_FONTS.bold,
      "--font-italic", MACOS_FONTS.italic, "--font-semibold", MACOS_FONTS.semibold,
      "--font-mono", MACOS_FONTS.mono,
      "in.d2", "out.svg",
    ]);
  });

  test("stdout output asks d2 for SVG explicitly, since a dash has no file extension", () => {
    assert.deepEqual(d2Args({ input: "-", output: "-", fonts: null }), ["--omit-version", "--stdout-format", "svg", "-", "-"]);
  });

  test("layout engine and sketch are passed through", () => {
    assert.deepEqual(d2Args({ input: "a", output: "b", fonts: null, layout: "elk", sketch: true }), ["--omit-version", "--layout", "elk", "--sketch", "a", "b"]);
  });

  test("rsvg-convert renders at scale 2, and at 4 once the view is zoomed past 1.5x (SPIKE.md F)", () => {
    assert.deepEqual(rsvgArgs({ input: "a.svg", output: "a.png" }), ["-z", "2", "-f", "png", "-o", "a.png", "a.svg"]);
    assert.equal(renderScaleForZoom(1.5), 2);
    assert.equal(renderScaleForZoom(1.6), 4);
  });

  test("the vocabulary file defines exactly the known classes", () => {
    const classes = readFileSync(join(MOD, "d2/classes.d2"), "utf8");
    const start = classes.indexOf("classes: {");
    const block = classes.slice(start, classes.indexOf("\n}\n", start));
    const defined = [...block.matchAll(/^  ([\w-]+): \{/gm)].map((m) => m[1]);
    assert.deepEqual(defined.sort(), [...KNOWN_CLASSES].sort());
    assert.doesNotMatch(classes, /#[0-9a-f]{3,8}\b/i, "classes.d2 holds no colours: they come from the generated theme file");
  });
});

describe("SVG post-processing (font route of SPIKE.md B) on real d2 output", () => {
  test("the raw fixture really carries d2's embedded fonts, so the tests below test something", () => {
    assert.match(rawSvg, /@font-face/);
    assert.match(rawSvg, /font-family:d2-\d+-font-regular/);
  });

  test("embedded @font-face blocks are removed: GPUI and rsvg ignore them and fall back to serif", () => {
    const out = postProcessSvg(rawSvg, { fonts: MACOS_FONTS });
    assert.doesNotMatch(out, /@font-face/);
    assert.ok(out.length < rawSvg.length / 2, "dropping the embedded woff2 fonts shrinks the SVG");
  });

  test("d2's font families become the installed font with the right weight and style", () => {
    const fonts = MACOS_FONTS;
    const out = postProcessSvg(rawSvg, { fonts });
    assert.doesNotMatch(out, /font-family:d2-/);
    assert.match(out, /font-family:"Arial"/);
    assert.match(out, /font-family:"Arial";font-weight:bold/);
    assert.equal(postProcessSvg('.x{font-family:d2-1-font-italic}', { fonts }), '.x{font-family:"Arial";font-style:italic}');
    assert.equal(postProcessSvg('.x{font-family:d2-1-font-semibold}', { fonts }), '.x{font-family:"Arial";font-weight:600}');
    assert.equal(postProcessSvg('.x{font-family:d2-1-font-mono-bold}', { fonts }), '.x{font-family:"Courier New"}');
  });

  test("without usable installed fonts the SVG keeps d2's own fonts untouched", () => {
    assert.equal(postProcessSvg(rawSvg, { fonts: null }), rawSvg);
  });

  test("stripping masks removes every mask reference and makes the label wash opaque, so lines do not show through labels", () => {
    const out = postProcessSvg(rawSvg, { stripMasks: true });
    assert.match(rawSvg, /mask="url\(#/);
    assert.doesNotMatch(out, /mask="url\(/);
    assert.match(out, /\.edge-label-wash\{fill-opacity:1\}/);
  });

  test("the SVG keeps its masks by default: the image() route shows them correctly", () => {
    assert.match(postProcessSvg(rawSvg), /mask="url\(#/);
  });
});

describe("d2 diagnostics", () => {
  test("a compile error maps the input line back to the line in the d2 block and in plan.md", () => {
    const out = parseD2Output(fixture("d2-stderr/compile-error.txt"), { sourceStartLine: 83, planLine: 40 });
    assert.deepEqual(out, [{ severity: "error", line: 3, planLine: 42, message: 'unknown shape "hexagonnn"' }]);
  });

  test("warnings keep their severity and info and success lines are dropped", () => {
    const out = parseD2Output(fixture("d2-stderr/deprecation-warning.txt"), { sourceStartLine: 83 });
    assert.deepEqual(out, [{ severity: "warn", line: 1, planLine: null, message: 'shape "sql_table" is deprecated and will be removed in D2 1.0. Use "sql-table" instead.' }]);
  });

  test("an error inside the theme or vocabulary has no view line, so it is not blamed on the author", () => {
    const out = parseD2Output("err: failed to compile -: -:5:1: bad theme", { sourceStartLine: 83, planLine: 40 });
    assert.deepEqual(out, [{ severity: "error", line: null, planLine: null, message: "bad theme" }]);
  });

  test("an error without a location is kept whole, and a file path with spaces still parses", () => {
    assert.deepEqual(parseD2Output("err: something broke"), [{ severity: "error", line: null, planLine: null, message: "something broke" }]);
    assert.deepEqual(parseD2Output("err: failed to compile /My Plans/a.d2: /My Plans/a.d2:2:3: oops")[0].line, 2);
  });
});

test("render names are content hashes: image() caches by path, so a new render needs a new name (SPIKE.md 4)", () => {
  assert.equal(renderFileName({ input: "a", scale: 2, ext: "png" }), shortHash("a", 2) + ".png");
  assert.notEqual(renderFileName({ input: "a", scale: 2 }), renderFileName({ input: "a", scale: 4 }));
  assert.notEqual(renderFileName({ input: "a" }), renderFileName({ input: "b" }));
});
