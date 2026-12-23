import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { MACOS_FONTS, locateFonts, locateTools, parseFontMatches, parseMarkedPath, runSearch, runSearchSync } from "../mods/architect/core/tools.js";
import { run } from "./helpers.mjs";

function script(path, body) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, "#!/bin/sh\n" + body + "\n");
  chmodSync(path, 0o755);
  return path;
}

/** A home whose tools are stand-ins, and a search in it with a PATH that holds only `bin`. */
function machine(t) {
  const home = mkdtempSync(join(tmpdir(), "architect-tools-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const env = { HOME: home, PATH: join(home, "bin"), SHELL: join(home, "shell") };
  // As an rc file does: prints noise, then puts the version manager's folder on PATH, for -i only.
  script(env.SHELL, `echo "welcome back"\ncase $1 in *i*) PATH="${home}/managed:$PATH" ;; esac\nexec /bin/sh -c "$2"`);
  return { home, env, find: (options) => runSearchSync(locateTools(options), (r) => run(r, env)) };
}

describe("finding d2 and rsvg-convert", () => {
  test("a tool on this process's PATH wins", (t) => {
    const m = machine(t);
    const d2 = script(join(m.home, "bin/d2"), "exit 0");
    script(join(m.home, "managed/d2"), "exit 0");
    assert.equal(m.find({ loginShell: true }).d2, d2);
  });

  test("a tool only the person's interactive shell knows, such as one from mise, is found from a desktop app's bare PATH", (t) => {
    const m = machine(t);
    const d2 = script(join(m.home, "managed/d2"), "exit 0");
    assert.equal(m.find({ loginShell: true }).d2, d2);
  });

  test("the mise shims are found even when the shell cannot be asked", (t) => {
    const m = machine(t);
    m.env.SHELL = "/nonexistent/shell";
    const d2 = script(join(m.home, ".local/share/mise/shims/d2"), "exit 0");
    assert.equal(m.find({ loginShell: true }).d2, d2);
  });

  test("a program that does not run, such as a shim without an active version, is passed over for one that does", (t) => {
    const m = machine(t);
    script(join(m.home, "bin/d2"), "exit 1");
    const d2 = script(join(m.home, "managed/d2"), "exit 0");
    assert.equal(m.find({ loginShell: true }).d2, d2);
  });

  test("the shell's PATH is remembered for later searches, and the shell is not needed when d2 and rsvg-convert are on this PATH", (t) => {
    const m = machine(t);
    const memory = {};
    m.find({ loginShell: true, memory });
    m.env.SHELL = "/nonexistent/shell";
    const d2 = script(join(m.home, "managed/d2"), "exit 0");
    assert.equal(m.find({ loginShell: true, memory }).d2, d2);

    for (const name of ["d2", "rsvg-convert"]) script(join(m.home, "bin", name), "exit 0");
    const unasked = {};
    m.find({ loginShell: true, memory: unasked });
    assert.deepEqual(unasked, {});
  });

  test("a broken program earlier on the same PATH does not hide a working one", (t) => {
    const m = machine(t);
    script(join(m.home, "bin/d2"), "exit 1");
    const d2 = script(join(m.home, "second/d2"), "exit 0");
    m.env.PATH += ":" + join(m.home, "second");
    assert.equal(m.find().d2, d2);
  });

  test("a tool installed in a folder that is new on the shell's PATH is found without restarting the app", (t) => {
    const m = machine(t);
    const memory = {};
    m.find({ loginShell: true, memory });
    assert.ok(!memory.shellPath.includes(join(m.home, "new")), "the remembered PATH predates the new folder");
    script(m.env.SHELL, `PATH="${m.home}/new:$PATH"\nexec /bin/sh -c "$2"`);
    const d2 = script(join(m.home, "new/d2"), "exit 0");
    assert.equal(m.find({ loginShell: true, memory }).d2, d2);
  });

  test("a shell that gives no answer is not asked again, so that one that hangs delays only the first search", (t) => {
    const m = machine(t);
    const memory = {};
    let asked = 0;
    const reply = (r) => (r.args[1].includes("-lic") ? (asked++, null) : run(r, m.env));
    for (let i = 0; i < 2; i++) runSearchSync(locateTools({ loginShell: true, memory }), reply);
    assert.equal(asked, 1);
  });

  test("the async driver treats a command that cannot start as no answer", async () => {
    const found = await runSearch(locateTools({ loginShell: true }), async () => { throw new Error("no such file"); });
    assert.deepEqual(found, { d2: null, rsvg: null, fcMatch: null });
  });

  test("what startup files print around the PATH is ignored", () => {
    assert.equal(parseMarkedPath("hello\n@@architect-path@@/a b:/c\nbye\n"), "/a b:/c");
    assert.equal(parseMarkedPath("hello"), null);
  });
});

describe("choosing fonts", () => {
  const faces = (family, dir = "/f/", ext = "ttf", variable = "False") =>
    ["Regular", "Bold", "Italic", "SemiBold"].map((s) => `${family}\t${dir}${s}.${ext}\t${variable}`);
  const mono = "Noto Sans Mono\t/f/Mono.ttf\tFalse";

  test("fontconfig's substitute for Arial is used under its own name, so d2 measures with the font that is drawn", () => {
    assert.deepEqual(parseFontMatches([...faces("Noto Sans"), mono].join("\n")), {
      family: "Noto Sans", regular: "/f/Regular.ttf", bold: "/f/Bold.ttf", italic: "/f/Italic.ttf", semibold: "/f/SemiBold.ttf",
      mono: "/f/Mono.ttf", monoFamily: "Noto Sans Mono",
    });
  });

  test("fonts d2 cannot load are refused: variable fonts, collections and faces of mixed families", () => {
    assert.equal(parseFontMatches(faces("Noto Sans", "/f/", "ttf", "True").join("\n")), null);
    assert.equal(parseFontMatches(faces("Noto Sans", "/f/", "ttc").join("\n")), null);
    assert.equal(parseFontMatches([faces("A")[0], ...faces("B").slice(1)].join("\n")), null);
    assert.equal(parseFontMatches(""), null);
  });

  const answer = (search, reply) => runSearchSync(search, reply);

  test("macOS keeps its own Arial and does not need fontconfig", () => {
    assert.deepEqual(answer(locateFonts(), () => ({ code: 0, stdout: "" })), MACOS_FONTS);
  });

  test("the command line's runner reports exit codes the way the font search reads them", () => {
    assert.equal(run({ command: "/bin/sh", args: ["-c", "exit 0"] }).code, 0);
    assert.equal(run({ command: "/bin/sh", args: ["-c", "exit 3"] }).code, 3);
    // Every file "exists", but through the real runner: this is what the command does on macOS.
    const always = (r) => run({ ...r, args: ["-c", "exit 0"] });
    assert.deepEqual(answer(locateFonts(), always), MACOS_FONTS);
  });

  test("a later family is tried when the first answer is a variable font", () => {
    const reply = ({ args }) => {
      if (!args.includes("/bin/fc-match")) return { code: 1, stdout: "" };
      return { code: 0, stdout: (args.includes("DejaVu Sans") ? faces("DejaVu Sans") : faces("Noto Sans", "/f/", "ttf", "True")).join("\n") };
    };
    assert.equal(answer(locateFonts({ fcMatch: "/bin/fc-match" }), reply).family, "DejaVu Sans");
  });

  test("with no usable font d2 keeps its own", () => {
    assert.equal(answer(locateFonts(), () => ({ code: 1, stdout: "" })), null);
  });
});
