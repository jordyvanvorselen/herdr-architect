import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");

/** A throwaway home with a stand-in herdr-app, so the scripts never touch the real install. */
function home(t, { claude = true, herdr = true } = {}) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "architect-install-")));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "tools"));
  symlinkSync(process.execPath, join(dir, "tools/node"));
  if (herdr) {
    writeFileSync(join(dir, "tools/herdr-app"), "#!/bin/sh\nexit 0\n");
    chmodSync(join(dir, "tools/herdr-app"), 0o755);
  }
  else {
    for (const tool of ["dirname", "rsync"]) {
      writeFileSync(join(dir, "tools", tool), `#!/bin/sh\nPATH=/usr/bin:/bin exec ${tool} "$@"\n`);
      chmodSync(join(dir, "tools", tool), 0o755);
    }
  }
  if (claude) mkdirSync(join(dir, ".claude"));
  const run = (script, ...args) => {
    const r = spawnSync("/bin/sh", [join(REPO, "scripts", script), ...args], {
      encoding: "utf8",
      // Without Herdr, PATH holds only the stand-ins: a real herdr-app may be in /usr/bin.
      env: { HOME: dir, PATH: join(dir, "tools") + (herdr ? ":/usr/bin:/bin" : "") },
    });
    return { code: r.status, out: r.stdout + r.stderr };
  };
  return {
    dir, run,
    path: (p) => join(dir, p),
    mod: join(dir, ".config/herdr-app/mods/architect"),
    data: join(dir, ".config/herdr-app/data/architect"),
    link: join(dir, ".local/bin/architect"),
    skill: join(dir, ".claude/skills/architect/SKILL.md"),
    inspectSkill: join(dir, ".claude/skills/inspect/SKILL.md"),
  };
}

const ours = readFileSync(join(REPO, "mods/architect/skill/SKILL.md"), "utf8");
const oursInspect = readFileSync(join(REPO, "mods/architect/skill/inspect/SKILL.md"), "utf8");

describe("install.sh", () => {
  test("installs the mod, the command and the skill in one go", (t) => {
    const h = home(t);
    const r = h.run("install.sh");
    assert.equal(r.code, 0, r.out);
    assert.ok(existsSync(join(h.mod, "main.js")));
    assert.ok(lstatSync(h.link).isSymbolicLink());
    assert.equal(readFileSync(h.skill, "utf8"), ours);
    assert.equal(readFileSync(h.inspectSkill, "utf8"), oursInspect, "the /inspect skill comes with it");
  });

  test("updates an older copy of the skill", (t) => {
    const h = home(t);
    mkdirSync(dirname(h.skill), { recursive: true });
    writeFileSync(h.skill, "old text that runs architect guide");
    h.run("install.sh");
    assert.equal(readFileSync(h.skill, "utf8"), ours);
  });

  test("never overwrites someone's own skill that happens to be called architect", (t) => {
    const h = home(t);
    mkdirSync(dirname(h.skill), { recursive: true });
    writeFileSync(h.skill, "my house designs");
    const r = h.run("install.sh");
    assert.equal(r.code, 0, r.out);
    assert.equal(readFileSync(h.skill, "utf8"), "my house designs");
    assert.match(r.out, /another skill/);
  });

  test("never overwrites someone's own skill called inspect, a name other tools like to use", (t) => {
    const h = home(t);
    mkdirSync(dirname(h.inspectSkill), { recursive: true });
    writeFileSync(h.inspectSkill, "inspect my garden");
    const r = h.run("install.sh");
    assert.equal(r.code, 0, r.out);
    assert.equal(readFileSync(h.inspectSkill, "utf8"), "inspect my garden");
    assert.equal(readFileSync(h.skill, "utf8"), ours, "the /architect skill is still installed next to it");
    assert.match(r.out, /skills\/inspect is another skill/);
  });

  test("works without Claude Code, because any agent can follow the guide", (t) => {
    const h = home(t, { claude: false });
    const r = h.run("install.sh");
    assert.equal(r.code, 0, r.out);
    assert.ok(!existsSync(h.path(".claude")), "no Claude folder is made for someone who does not use it");
  });

  test("stops before it copies anything when Herdr is missing", (t) => {
    const h = home(t, { herdr: false });
    const r = h.run("install.sh");
    assert.equal(r.code, 1);
    assert.match(r.out, /herdr-app is not on your PATH/);
    assert.ok(!existsSync(h.mod));
  });
});

describe("architect setup", () => {
  test("finishes an install of which an agent only copied the mod folder, as the Herdr gallery does", (t) => {
    const h = home(t);
    cpSync(join(REPO, "mods/architect"), h.mod, { recursive: true });
    const r = spawnSync(process.execPath, [join(h.mod, "bin/architect.mjs"), "setup"], { encoding: "utf8", env: { HOME: h.dir, PATH: "/usr/bin:/bin" } });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(readFileSync(h.skill, "utf8"), ours);
    assert.equal(readFileSync(h.inspectSkill, "utf8"), oursInspect, "the gallery install gets /inspect too");
    const guide = spawnSync(process.execPath, [h.link, "guide"], { encoding: "utf8" });
    assert.equal(guide.stdout.trim(), join(h.mod, "AGENTS.md"), "the linked command finds its own guide");
  });

  test("never replaces another program called architect", (t) => {
    const h = home(t);
    mkdirSync(dirname(h.link), { recursive: true });
    writeFileSync(h.link, "someone else's tool");
    const r = h.run("install.sh");
    assert.equal(r.code, 0, r.out);
    assert.equal(readFileSync(h.link, "utf8"), "someone else's tool");
    assert.match(r.out, /another program/);
  });

  test("can run again after an update", (t) => {
    const h = home(t);
    h.run("install.sh");
    const r = h.run("install.sh");
    assert.equal(r.code, 0, r.out);
    assert.ok(lstatSync(h.link).isSymbolicLink());
  });
});

describe("the skill for each agent", () => {
  const FOLDERS = { claude: ".claude", opencode: ".config/opencode", pi: ".pi/agent", hermes: ".hermes" };
  const skillIn = (h, folder, name = "architect") => h.path(join(folder, "skills", name, "SKILL.md"));
  const setup = (h, env = {}) => {
    const r = spawnSync(process.execPath, [join(REPO, "mods/architect/bin/architect.mjs"), "setup"], { encoding: "utf8", env: { HOME: h.dir, PATH: "/usr/bin:/bin", ...env } });
    return { code: r.status, out: r.stdout + r.stderr };
  };

  for (const [name, folder] of Object.entries(FOLDERS)) {
    test(`${name} alone gets it, and no folder is made for the others`, (t) => {
      const h = home(t, { claude: false });
      mkdirSync(h.path(folder), { recursive: true });
      const r = h.run("install.sh");
      assert.equal(r.code, 0, r.out);
      assert.equal(readFileSync(skillIn(h, folder), "utf8"), ours);
      assert.equal(readFileSync(skillIn(h, folder, "inspect"), "utf8"), oursInspect, "/inspect is for every agent, not just Claude Code");
      for (const other of Object.values(FOLDERS)) if (other !== folder) assert.ok(!existsSync(h.path(other)), other);
    });
  }

  test("a moved config folder is used instead of the default one", (t) => {
    const h = home(t, { claude: false });
    for (const f of ["c", "x/opencode", "p", "h", ...Object.values(FOLDERS)]) mkdirSync(h.path(f), { recursive: true });
    setup(h, { CLAUDE_CONFIG_DIR: h.path("c"), XDG_CONFIG_HOME: h.path("x"), PI_CODING_AGENT_DIR: h.path("p"), HERMES_HOME: h.path("h") });
    for (const f of ["c", "x/opencode", "p", "h"]) assert.ok(existsSync(skillIn(h, f)), f);
    for (const f of Object.values(FOLDERS)) assert.ok(!existsSync(skillIn(h, f)), f);
    mkdirSync(h.path("o"));
    setup(h, { OPENCODE_CONFIG_DIR: h.path("o"), XDG_CONFIG_HOME: h.path("x") });
    assert.ok(existsSync(skillIn(h, "o")));
  });

  test("a folder that cannot take the skill does not keep the other agents from getting it", (t) => {
    const h = home(t);
    mkdirSync(h.path(".hermes"));
    writeFileSync(h.path(".claude/skills"), "a file, not a folder");
    const r = setup(h);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /the skill for Claude Code was not installed/);
    assert.ok(existsSync(skillIn(h, ".hermes")));
  });

  test("uninstalling removes it from every agent", (t) => {
    const h = home(t);
    for (const f of Object.values(FOLDERS)) mkdirSync(h.path(f), { recursive: true });
    h.run("install.sh");
    for (const f of Object.values(FOLDERS)) assert.ok(existsSync(skillIn(h, f)), f);
    assert.equal(h.run("uninstall.sh").code, 0);
    for (const f of Object.values(FOLDERS)) for (const name of ["architect", "inspect"]) assert.ok(!existsSync(dirname(skillIn(h, f, name))), `${f} ${name}`);
  });
});

describe("uninstall.sh", () => {
  test("removes what install.sh added and keeps the person's drafts and preferences", (t) => {
    const h = home(t);
    h.run("install.sh");
    mkdirSync(h.data, { recursive: true });
    writeFileSync(join(h.data, "AGENTS.local.md"), "three views at most");
    const r = h.run("uninstall.sh");
    assert.equal(r.code, 0, r.out);
    for (const p of [h.mod, h.link, dirname(h.skill), dirname(h.inspectSkill)]) assert.ok(!existsSync(p), p);
    assert.ok(existsSync(join(h.data, "AGENTS.local.md")));
  });

  test("--purge deletes the drafts and preferences too", (t) => {
    const h = home(t);
    h.run("install.sh");
    mkdirSync(h.data, { recursive: true });
    assert.equal(h.run("uninstall.sh", "--purge").code, 0);
    assert.ok(!existsSync(h.data));
  });

  test("a mistyped option removes nothing", (t) => {
    const h = home(t);
    h.run("install.sh");
    assert.equal(h.run("uninstall.sh", "--prune").code, 2);
    assert.ok(existsSync(h.mod));
  });

  test("leaves a command and a skill of the same name alone when they are not ours", (t) => {
    const h = home(t);
    mkdirSync(dirname(h.link), { recursive: true });
    writeFileSync(h.link, "someone else's tool");
    mkdirSync(dirname(h.skill), { recursive: true });
    writeFileSync(h.skill, "my house designs");
    mkdirSync(dirname(h.inspectSkill), { recursive: true });
    writeFileSync(h.inspectSkill, "inspect my garden");
    assert.equal(h.run("uninstall.sh").code, 0);
    assert.ok(existsSync(h.link));
    assert.ok(existsSync(h.skill));
    assert.ok(existsSync(h.inspectSkill));
  });
});
