// Finds the programs and fonts architect draws with, on any system. The searches are generators that
// yield {command, args, timeout} and receive {code, stdout} (null when it could not run), so the Plan
// tab (async exec) and the CLI (spawnSync) share them; runSearch and runSearchSync drive them.

export const TOOLS = Object.freeze({ d2: "d2", rsvg: "rsvg-convert", fcMatch: "fc-match" });
export const INSTALL_URLS = Object.freeze({
  d2: "https://d2lang.com/tour/install",
  rsvg: "https://gitlab.gnome.org/GNOME/librsvg",
});

const MARK = "@@architect-path@@";

/** Prints "name<TAB>path" for each named tool that is in the PATH-like list $1 and actually runs. */
const LOCATE = `dirs=$1; shift
set -f; IFS=:
for name do
  for dir in $dirs; do
    case $dir in /*) ;; *) continue ;; esac
    path=$dir/$name
    test -f "$path" && test -x "$path" || continue
    "$path" --version >/dev/null 2>&1 </dev/null && printf '%s\\t%s\\n' "$name" "$path" && break
  done
done
exit 0`;

const OWN_PATH = 'printf "%s%s\\n" "$1" "$PATH"';

/**
 * Version managers such as mise, asdf and nvm often set PATH in the interactive shell's config only,
 * hence -i. setsid keeps that shell from taking over a terminal the app was started from.
 */
const SHELL_PATH = `shell=\${SHELL:-/bin/sh}
set -- -lic "printf '\\n%s%s\\n' '$1' \\"\\$PATH\\""
if command -v setsid >/dev/null 2>&1; then exec setsid -w "$shell" "$@" </dev/null; fi
exec "$shell" "$@" </dev/null`;

const KNOWN_DIRS = `printf '%s%s\\n' "$1" "$HOME/.local/bin:\${MISE_DATA_DIR:-\${XDG_DATA_HOME:-$HOME/.local/share}/mise}/shims:\${ASDF_DATA_DIR:-$HOME/.asdf}/shims:$HOME/go/bin:$HOME/.nix-profile/bin:/run/current-system/sw/bin:/opt/homebrew/bin:/home/linuxbrew/.linuxbrew/bin:/usr/local/bin:/usr/bin"`;

const REMEMBERED = "remembered"; // stands for memory.shellPath; nothing to run

const sh = (script, args, timeout = 10000) => ({ command: "/bin/sh", args: ["-c", script, "architect", ...args], timeout });

/** The PATH printed after the marker; anything else a shell's startup files print is ignored. */
export function parseMarkedPath(stdout) {
  const line = String(stdout ?? "").split("\n").findLast((l) => l.startsWith(MARK));
  return line ? line.slice(MARK.length).trim() || null : null;
}

/**
 * Where each tool is: {d2, rsvg, fcMatch}, an absolute path or null. Looks on this process's PATH, then
 * (with `loginShell`) on the PATH of the person's shell, then in the usual install folders. fc-match alone
 * is not worth a longer search. `memory` keeps the shell's PATH: later searches try it first and start the shell
 * again only when a tool is still missing, as its PATH may have changed since. A shell that gave no answer
 * (null) is not asked again, because one that hangs would hold up every search until its timeout.
 */
export function* locateTools({ loginShell = false, memory = {} } = {}) {
  const found = { d2: null, rsvg: null, fcMatch: null };
  for (const source of [OWN_PATH, loginShell && memory.shellPath && REMEMBERED, loginShell && memory.shellPath !== null && SHELL_PATH, KNOWN_DIRS]) {
    if (!source) continue;
    if (found.d2 && found.rsvg) break;
    const missing = Object.keys(found).filter((k) => !found[k]);
    const dirs = source === REMEMBERED ? memory.shellPath : parseMarkedPath((yield sh(source, [MARK]))?.stdout);
    if (source === SHELL_PATH) memory.shellPath = dirs;
    if (!dirs) continue;
    const run = yield sh(LOCATE, [dirs, ...missing.map((k) => TOOLS[k])], 30000);
    for (const line of (run?.stdout ?? "").split("\n")) {
      const [name, path] = line.split("\t");
      const key = missing.find((k) => TOOLS[k] === name);
      if (key && path) found[key] = path;
    }
  }
  return found;
}

const SUPPLEMENTAL = "/System/Library/Fonts/Supplemental/";
/** SPIKE.md B: d2 must measure with the same static TTF the SVG is later drawn with. macOS ships these. */
export const MACOS_FONTS = Object.freeze({
  family: "Arial",
  regular: SUPPLEMENTAL + "Arial.ttf",
  bold: SUPPLEMENTAL + "Arial Bold.ttf",
  italic: SUPPLEMENTAL + "Arial Italic.ttf",
  semibold: SUPPLEMENTAL + "Arial Bold.ttf",
  mono: SUPPLEMENTAL + "Courier New.ttf",
  monoFamily: "Courier New",
});

/** Asked of fontconfig in this order. It answers with a substitute when a family is not installed. */
const FAMILIES = ["Arial", "Liberation Sans", "DejaVu Sans", "Noto Sans", "sans-serif"];
const FC_MATCH = `fc=$1; shift
for pattern do "$fc" -f '%{family[0]}\\t%{file}\\t%{variable}\\n' "$pattern" 2>/dev/null; done`;

function parseFace(line) {
  const [family, file, variable] = String(line ?? "").split("\t");
  const usable = /^[\w .-]+$/.test(family) && /^\/.*\.ttf$/i.test(file ?? "") && variable !== "True";
  return usable ? { family, file } : null;
}

/** Turns fc-match's answers (regular, bold, italic, semibold, mono) into a font set, or null when d2 cannot use them. */
export function parseFontMatches(stdout) {
  const [regular, bold, italic, semibold, mono] = String(stdout ?? "").split("\n").slice(0, 5).map(parseFace);
  if (!regular || bold?.family !== regular.family || italic?.family !== regular.family) return null;
  return {
    family: regular.family,
    regular: regular.file,
    bold: bold.file,
    italic: italic.file,
    semibold: semibold?.family === regular.family ? semibold.file : bold.file,
    mono: mono?.file ?? null,
    monoFamily: mono?.family ?? null,
  };
}

/** The installed fonts to measure and draw with, or null to leave d2's own fonts in place. */
export function* locateFonts({ fcMatch = null } = {}) {
  const { regular, bold, italic, mono } = MACOS_FONTS;
  const readable = (paths) => sh('for f do test -r "$f" || exit 1; done', paths);
  if ((yield readable([regular, bold, italic]))?.code === 0) {
    return (yield readable([mono]))?.code === 0 ? MACOS_FONTS : { ...MACOS_FONTS, mono: null, monoFamily: null };
  }
  if (!fcMatch) return null;
  for (const family of FAMILIES) {
    const run = yield sh(FC_MATCH, [fcMatch, family, `${family}:bold`, `${family}:italic`, `${family}:semibold`, "Courier New"]);
    const fonts = parseFontMatches(run?.stdout);
    if (fonts) return fonts;
  }
  return null;
}

/** Drives a search with an async `run(request)`; a rejected run counts as no answer. */
export async function runSearch(search, run) {
  let step = search.next();
  while (!step.done) {
    let answer = null;
    try { answer = await run(step.value); } catch { /* could not start, or timed out */ }
    step = search.next(answer);
  }
  return step.value;
}

export function runSearchSync(search, run) {
  let step = search.next();
  while (!step.done) step = search.next(run(step.value));
  return step.value;
}
