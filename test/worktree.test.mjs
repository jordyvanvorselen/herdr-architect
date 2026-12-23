import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chunks, createWorktree } from "../mods/architect/ui/worktree.js";
import { outcomeOfError } from "../mods/architect/ui/publisher.js";

/** A worktree on the machine "work", played by real shells here, with only the tools in `bin` ahead of the system's. */
function remote(t, { gh = null, machine = "work" } = {}) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "architect-worktree-")));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const d of ["bin", "app", "repo", "tmp", "home"]) mkdirSync(join(dir, d));
  if (gh) { writeFileSync(join(dir, "bin/gh"), "#!/bin/sh\n" + gh); chmodSync(join(dir, "bin/gh"), 0o755); }
  const calls = [];
  const w = { dir, calls, down: null };
  const env = { PATH: join(dir, "bin") + ":/usr/bin:/bin", HOME: join(dir, "home"), TMPDIR: join(dir, "tmp") };
  w.wt = createWorktree({
    machine, cwd: join(dir, "repo"), appDir: join(dir, "app"),
    exec: async (command, args, { cwd, on = null } = {}) => {
      calls.push({ command, args, on });
      if (on && w.down) throw new Error(w.down);
      const r = spawnSync(command, args, { cwd, env, encoding: "utf8" });
      if (r.error) throw r.error;
      return { code: r.status, stdout: r.stdout, stderr: r.stderr };
    },
    readTextFile: async (path, { on }) => {
      calls.push({ command: "read", args: [path], on });
      if (w.down) throw new Error(w.down);
      return existsSync(path) ? readFileSync(path, "utf8") : null;
    },
    readLocal: async (path) => (existsSync(path) ? readFileSync(path, "utf8") : null),
    writeLocal: async (path, text) => writeFileSync(path, text),
  });
  return w;
}

describe("the files of an inspection on another machine", () => {
  test("a text comes back byte for byte, also when it holds shell syntax and is larger than one argument may be", async (t) => {
    const w = remote(t), path = join(w.dir, "repo/record.md");
    const text = "$(rm -rf x) `y` 'z' %s \\n \n" + "é😀".repeat(60000) + "\n\n";
    await w.wt.write(path, text);
    assert.equal(await w.wt.read(path), text);
    assert.deepEqual(readdirSync(join(w.dir, "repo")), ["record.md"], "the part file was renamed over the target");
    assert.ok(w.calls.every((c) => c.on === "work"), "nothing of it may touch the same path on this computer");
  });

  test("a chunk never ends inside an emoji, which would arrive as two broken characters", () => {
    assert.deepEqual(chunks("a😀b", 2), ["a", "😀", "b"]);
    assert.deepEqual(chunks(""), [""], "an empty file is still written");
  });

  test("a machine that can't be reached is an error and not a missing file: a marker taken for missing could post a review twice", async (t) => {
    const w = remote(t);
    assert.equal(await w.wt.read(join(w.dir, "repo/none.publishing")), null);
    w.down = "ssh: connection closed";
    await assert.rejects(w.wt.read(join(w.dir, "repo/none.publishing")), /connection closed/);
    assert.equal(w.wt.lost, true);
  });

  test("the tab's own files stay on this computer", async (t) => {
    const w = remote(t), draft = join(w.dir, "app/draft.json");
    await w.wt.write(draft, "{}");
    assert.equal(await w.wt.read(draft), "{}");
    assert.deepEqual(w.calls, []);
  });

  test("on this computer nothing is sent to a machine", async (t) => {
    const w = remote(t, { machine: null }), path = join(w.dir, "repo/record.md");
    await w.wt.write(path, "text");
    assert.equal(await w.wt.read(path), "text");
    await w.wt.remove(path);
    assert.ok(!existsSync(path));
    assert.ok(w.calls.every((c) => !c.on));
  });
});

describe("gh on another machine", () => {
  test("runs in the worktree there and reads its request from a private folder that is gone afterwards", async (t) => {
    const w = remote(t, { gh: 'pwd; cat "$2"' });
    let used;
    const r = await w.wt.withRequests(async (dir) => {
      used = dir;
      await w.wt.write(dir + "/1-start.json", '{"body":"it\'s"}');
      return w.wt.gh(["--input", dir + "/1-start.json"]);
    });
    assert.equal(r.stdout, join(w.dir, "repo") + '\n{"body":"it\'s"}');
    await new Promise((done) => setTimeout(done, 0));
    assert.ok(!existsSync(used), "it held the person's comments");
  });

  test("a connection lost during a call counts as no answer, because GitHub may already have the review", async (t) => {
    const w = remote(t, { gh: "exit 0" });
    w.down = "ssh: connection closed";
    const error = await w.wt.gh(["api"]).catch((e) => e);
    assert.deepEqual(outcomeOfError(error), { timedOut: true }, "read as 'gh is not installed', the publish would call it a clean failure");
    assert.equal(w.wt.dropped, true);
  });

  test("a machine without gh says so", async (t) => {
    const w = remote(t, { gh: "exit 127" });
    const error = await w.wt.gh(["api"]).catch((e) => e);
    assert.match(outcomeOfError(error).spawnError, /not found on work/);
  });
});
