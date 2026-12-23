// Updates of the mod itself: which version is here, whether a newer one is out, and what changed since the person last looked.
// The state is one small JSON file: {seen, latest, checkedAt, updating: {version, at}}.

export const REPO_URL = "https://github.com/jordyvanvorselen/herdr-architect";
export const LATEST_RELEASE_URL = "https://api.github.com/repos/jordyvanvorselen/herdr-architect/releases/latest";
export const CHECK_EVERY_MS = 24 * 60 * 60 * 1000;
export const UPDATING_FOR_MS = 20 * 60 * 1000;

const VERSION = /^\d+\.\d+\.\d+$/;

const version = (v) => (typeof v === "string" && VERSION.test(v) ? v : null);
const time = (n) => (Number.isFinite(n) ? n : null);

/** Negative when `a` is older than `b`, positive when it is newer. */
export function compareVersions(a, b) {
  const x = a.split(".").map(Number), y = b.split(".").map(Number);
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

/** The version of GitHub's "latest release" answer, or null when it isn't a plain vX.Y.Z. */
export function releaseVersion(release) {
  return version(String(release?.tag_name ?? "").replace(/^v/, ""));
}

/** The changelog's versions, newest first as written: [{version, date, body}]. */
export function changelogSections(text) {
  return String(text ?? "").split(/^## /m).slice(1).flatMap((part) => {
    const [heading, ...lines] = part.split("\n");
    const m = /^(\d+\.\d+\.\d+)(?:\s+\(([^)]*)\))?\s*$/.exec(heading);
    return m ? [{ version: m[1], date: m[2] ?? null, body: lines.join("\n").trim() }] : [];
  });
}

/** A version's notes as blocks: a "- **Headline.** detail" bullet gives {headline, detail}, anything else {text} as Markdown. */
export function noteBlocks(body) {
  const blocks = [];
  for (const line of body.split("\n")) {
    const item = /^- \*\*(.+?)\.\*\*\s*(.*)$/.exec(line);
    if (item) blocks.push({ headline: item[1], detail: item[2] });
    else if (blocks.at(-1)?.text != null) blocks.at(-1).text += "\n" + line;
    else if (line.trim()) blocks.push({ text: line });
  }
  return blocks;
}

export function installedVersion(changelog) {
  return changelogSections(changelog)[0]?.version ?? null;
}

/** What changed after `from` up to `to`; without `from`, only what `to` brought. */
export function notesBetween(changelog, { from = null, to }) {
  return changelogSections(changelog).filter((s) =>
    (from ? compareVersions(s.version, from) > 0 && compareVersions(s.version, to) <= 0 : s.version === to));
}

export function parseUpdateState(text) {
  let raw = null;
  try { raw = JSON.parse(text ?? "null"); } catch { /* damaged: start over */ }
  const updating = version(raw?.updating?.version) && time(raw.updating.at) != null ? { version: raw.updating.version, at: raw.updating.at } : null;
  return { seen: version(raw?.seen), latest: version(raw?.latest), checkedAt: time(raw?.checkedAt), updating };
}

export function checkDue(state, now) {
  return state.checkedAt == null || now - state.checkedAt >= CHECK_EVERY_MS || now < state.checkedAt;
}

function isUpdating(state, now) {
  return !!state.updating && now - state.updating.at < UPDATING_FOR_MS;
}

/** The update to offer: {version, updating}, or null when this is the newest known version. */
export function availableUpdate(state, installed, now) {
  if (!installed || !state.latest || compareVersions(state.latest, installed) <= 0) return null;
  return { version: state.latest, updating: isUpdating(state, now) };
}

/**
 * Whether this version's notes are still to be shown: null when they were, else {show, state}. `state` is what to save
 * first; `show` is {from, to, focus}, or null for a new install, which has nothing to catch up on.
 */
export function whatsNew(state, installed, { usedBefore, now }) {
  if (!installed || (state.seen && compareVersions(installed, state.seen) <= 0)) return null;
  const asked = isUpdating(state, now) && compareVersions(installed, state.updating.version) >= 0;
  return {
    show: state.seen || usedBefore ? { from: state.seen, to: installed, focus: asked } : null,
    state: { ...state, seen: installed, updating: null },
  };
}

/** The first message of the agent that does the update. `home` is Herdr's folder when it is not the usual one. */
export function updateTask({ from, to, home = null }) {
  const install = (home ? `HERDR_APP_HOME='${home.replace(/'/g, "'\\''")}' ` : "") + "./scripts/install.sh";
  return [
    `Update architect, my mod for the Herdr desktop app, from ${from} to ${to}.`,
    "",
    `1. In a new temporary folder: git clone --depth 1 --branch v${to} ${REPO_URL}.git`,
    `2. In that clone, run: ${install}`,
    "3. Delete the temporary folder.",
    "",
    "The script replaces the mod and its skills; my plans and drafts stay. Don't change anything else.",
    "If a step fails, stop and tell me what it said. Otherwise tell me in one line that it's done, with any note the script printed.",
  ].join("\n");
}
