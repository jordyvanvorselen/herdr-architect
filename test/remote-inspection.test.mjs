import { test, describe, after } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { fixture } from "./helpers.mjs";
import { INSPECTION_TEXT, DIFF_TEXT, HEAD } from "./publish-sim.mjs";

// Herdr's own modules exist only inside Herdr. These stand-ins let the real tab run here, with `world` as the computers.
const names = {
  herdr: "props theme settings agents terminals spaces panes hc exec notify openOverlay closeOverlay watchFolder nextCommand checking readTextFile writeTextFile appHome home window knownAgents run updates".split(" "),
  "gpui-kit": ["div", "svg", "image", "View"],
  "gpui-base": ["ScrollHandle", "TextView", "h_flex", "v_flex", "TextareaState", "Textarea", "InputState", "Input"],
};
const hooks = `const names = ${JSON.stringify(names)};
export async function resolve(s, c, next) { return names[s] ? { url: "stub:" + s, shortCircuit: true } : next(s, c); }
export async function load(url, c, next) {
  if (!url.startsWith("stub:")) return next(url, c);
  const m = url.slice(5);
  return { format: "module", shortCircuit: true, source: names[m].map((n) => "export const " + n + " = (...a) => globalThis.herdrStub." + n + "(...a);").join("\\n") };
}`;
register("data:text/javascript," + encodeURIComponent(hooks));
globalThis.localStorage = { getItem: () => null, setItem() {} };

const HERE = null, WORK = "work", DIR = "/srv/alarms", PATH = DIR + "/.architect/inspect-412.md";
const RECORD = PATH.replace(".md", ".published.md"), MARKER = PATH.replace(".md", ".publishing");
const json = (data) => ({ code: 0, stdout: JSON.stringify(data), stderr: "" });

function makeWorld() {
  const w = { files: new Map(), down: false, ghCalls: [], posted: 0, toasts: [], overlays: [], onGh: null };
  const key = (on, path) => (on ?? "here") + ":" + path;
  w.get = (on, path) => w.files.get(key(on, path)) ?? null;
  w.set = (on, path, text) => w.files.set(key(on, path), text);
  const reach = (on) => { if (on && w.down) throw new Error("ssh: connection closed"); };

  function gh(args, on) {
    const at = args.indexOf("--input");
    const name = args[0] === "repo" ? "repo" : args[at + 1].split("/").pop().replace(/^412-|\.json$/g, "");
    w.ghCalls.push({ name, on });
    const input = at < 0 ? null : JSON.parse(w.get(on, args[at + 1]));
    w.onGh?.(name);
    reach(on);
    if (name === "repo") return json({ nameWithOwner: "acme/alarms", url: "https://github.com/acme/alarms" });
    if (name === "context") return { code: 0, stdout: fixture("publish/context.json"), stderr: "" };
    if (name === "start") return json({ data: { addPullRequestReview: { pullRequestReview: { id: "PRR_new", state: "PENDING" } } } });
    if (name.startsWith("threads-")) return json({ data: Object.fromEntries(Object.keys(input.variables).map((a) => [a, { thread: { id: "T_" + a, comments: { nodes: [{ url: "u/" + a }] } } }])) });
    if (name === "submit") { w.posted++; return json({ data: { submitPullRequestReview: { pullRequestReview: { id: "PRR_new", state: "COMMENTED", url: "https://github.com/acme/alarms/pull/412#r" } } } }); }
    if (name.startsWith("read-back")) return json({ data: { repository: { pullRequest: { reviewThreads: { pageInfo: { hasNextPage: false }, nodes: [] } } } } });
    throw new Error("unexpected gh call " + name);
  }

  async function exec(command, args = [], { on = HERE } = {}) {
    await null;
    const ok = { code: 0, stdout: "", stderr: "" };
    if (command === "sh" && args[1]?.includes('exec gh "$@"')) return gh(args.slice(3), on);
    reach(on);
    if (command === "gh") return gh(args, on);
    if (command === "sh" && args[1]?.startsWith("mktemp")) return { ...ok, stdout: "/tmp/architect-abc123\n" };
    if (command === "sh" && args[1]?.startsWith("printf %s \"$1\" >")) { w.set(on, args[4], (args[1].includes(">>") ? w.get(on, args[4]) ?? "" : "") + args[3]); return ok; }
    if (command === "mv") { w.set(on, args[2], w.get(on, args[1])); w.files.delete(key(on, args[1])); return ok; }
    if (command === "rm") { w.files.delete(key(on, args.at(-1))); return ok; }
    if (command === "git") return { ...ok, stdout: DIR + "\n" };
    if (command === "ls") return { ...ok, stdout: [...w.files.keys()].filter((k) => k.startsWith(key(on, args[1] + "/"))).map((k) => k.split("/").pop()).join("\n") };
    return command === "mkdir" ? ok : { code: 1, stdout: "", stderr: "" }; // no d2 here: this is not about the drawings
  }

  const space = { id: "s1", active: true, machine: WORK, folder: DIR, tabs: [{ id: "tab1", mod: "architect" }] };
  globalThis.herdrStub = {
    props: () => w.props, theme: () => ({}), settings: () => ({ dark: true }), agents: () => [], terminals: () => [], spaces: () => [space], panes: () => [],
    exec, notify: (n) => w.toasts.push(n), openOverlay: (o) => { w.overlays.push(o); return w.overlays.length; }, closeOverlay() {},
    watchFolder: () => { throw new Error("watchFolder only sees this computer"); }, nextCommand: () => new Promise(() => {}), checking: () => false,
    readTextFile: async (path, { on = HERE } = {}) => { await null; reach(on); return w.get(on, path); },
    writeTextFile: async (path, text) => { w.set(HERE, path, text); },
    appHome: () => "/home/me/herdr", home: () => "/home/me", window: () => ({ visible: true, platform: "macos" }),
    ScrollHandle: null, div() {}, hc: async () => ({ code: 0 }),
  };
  return w;
}

/** The parts of Herdr's context the tab uses. Sleeping waits for the test to let time pass. */
function context() {
  const sleepers = [], timers = [];
  const cx = {
    focus_handle: () => ({}), notify() {},
    spawn: (fn) => { fn(cx).catch((e) => { cx.crash = e; }); },
    sleep: () => new Promise((wake) => sleepers.push(wake)),
    timer: { every: (_ms, fn) => timers.push(fn), after() {} },
  };
  cx.pass = async () => { for (const fn of timers) fn(cx); for (const wake of sleepers.splice(0)) wake(); await settle(); };
  return cx;
}
const settle = () => new Promise((done) => setTimeout(done, 25));

const { InspectionTab } = await import("../mods/architect/ui/inspection-tab.js");
const { ScrollHandle } = await import("gpui-base");
ScrollHandle.new = () => ({ scroll_to_item() {} });
const { unstash, post } = await import("../mods/architect/ui/bus.js");
const { confirmWith } = await import("../mods/architect/ui/publisher.js");
after(() => { delete globalThis.herdrStub; });

async function open({ props = { plan: PATH, cwd: DIR, terminal: null } } = {}) {
  const w = makeWorld(), cx = context();
  w.props = props;
  w.set(WORK, PATH, INSPECTION_TEXT);
  w.set(WORK, PATH.replace(".md", ".diff"), DIFF_TEXT);
  w.set(HERE, PATH, "# PR #412: Another file at the same path here");
  const tab = new InspectionTab();
  tab.init({}, cx);
  await settle();
  return { w, cx, tab };
}

async function confirm({ cx, tab, w }) {
  if (!Object.keys(tab.session.findings ?? {}).length) tab.decide("F1", "keep", cx);
  await settle();
  tab.pressPublish(cx);
  await settle();
  assert.equal(tab.phase, "confirming", JSON.stringify(tab.notice));
  const { token, base } = unstash(tab.key);
  const { model } = confirmWith(base());
  assert.ok(w.overlays.length);
  return () => { post(tab.key, { type: "publish", token, verdict: model.verdict, summary: "", resolves: {}, fingerprint: model.fingerprint }); return cx.pass(); };
}

describe("an inspection on another machine", () => {
  test("shows that machine's file, never the one at the same path on this computer", async () => {
    const { tab, cx } = await open();
    assert.equal(cx.crash, undefined);
    assert.equal(tab.machine, WORK);
    assert.equal(tab.text, INSPECTION_TEXT);
    assert.ok(tab.diffMap, "with the diff stored next to it, or no comment could be placed");
  });

  test("is found from the command palette in a space on that machine", async () => {
    const { tab } = await open({ props: { open: "inspection" } });
    assert.equal(tab.machine, WORK);
    assert.equal(tab.text, INSPECTION_TEXT);
  });

  test("picks up a change of any of its files, also of a diff or record that changes alone", async () => {
    const { w, cx, tab } = await open();
    w.set(WORK, PATH.replace(".md", ".diff"), DIFF_TEXT + "\n");
    await cx.pass();
    assert.equal(tab.diffText, DIFF_TEXT + "\n");
    w.set(WORK, PATH, INSPECTION_TEXT + "\n");
    await cx.pass();
    assert.equal(tab.text, INSPECTION_TEXT + "\n");
  });

  test("stays on screen while the machine can't be reached, and says so until it is back", async () => {
    const { w, cx, tab } = await open();
    w.down = true;
    await cx.pass();
    assert.match(tab.readError, /connection closed/);
    await tab.load(cx, true);
    assert.equal(tab.status, "ready");
    assert.equal(tab.text, INSPECTION_TEXT);
    w.down = false;
    await cx.pass();
    assert.equal(tab.readError, null);
  });

  test("is published by gh on that machine, with the record there for round 2 and the draft here", async () => {
    const o = await open(), { w, tab } = o;
    await (await confirm(o))();
    assert.equal(tab.notice.kind, "success", tab.notice.message);
    assert.equal(w.posted, 1);
    assert.ok(w.ghCalls.every((c) => c.on === WORK));
    assert.ok(w.get(WORK, RECORD), "the agent over there reads it in round 2");
    assert.equal(w.get(WORK, MARKER), null);
    assert.equal(w.get(HERE, RECORD), null);
    assert.ok(w.get(HERE, tab.dataDir + "/inspection.json"));
    assert.deepEqual([...w.files.keys()].filter((k) => k.includes("/tmp/architect-")), [], "no request with comments is left behind");
  });

  test("a machine gone before the publish starts posts nothing, and Publish works again once it is back", async () => {
    const o = await open(), { w, tab } = o;
    const publish = await confirm(o);
    w.down = true;
    await publish();
    assert.equal(tab.notice.title, "Can't reach work");
    assert.equal(w.posted, 0);
    assert.equal(tab.phase, null, "a tab left publishing would never offer the button again");
    w.down = false;
    await (await confirm(o))();
    assert.equal(w.posted, 1);
  });

  test("a connection lost while the review is sent leaves the marker, so the next Publish can check instead of posting twice", async () => {
    const o = await open(), { w, tab } = o;
    const publish = await confirm(o);
    w.onGh = (name) => { if (name === "submit") { w.posted++; w.down = true; } };
    await publish();
    assert.equal(tab.notice.title, "Lost the connection to work");
    assert.equal(w.posted, 1);
    assert.match(w.get(WORK, MARKER) ?? "", /PRR_new/, "it names the review that may be out");
    assert.equal(tab.phase, null);
  });
});
