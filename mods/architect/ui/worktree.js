// The worktree of an inspection, here or on another machine: its files, and gh run in it. Drafts and diagrams stay on this
// computer. Herdr's functions come in as arguments, so test/worktree.test.mjs can run this against real shells.

const CHUNK = 30000; // characters; Linux takes at most 128 KB per argument, and one character can be 3 bytes

const GH = `PATH="$PATH:$HOME/.local/bin:/opt/homebrew/bin:/home/linuxbrew/.linuxbrew/bin:/usr/local/bin"; export PATH
command -v gh >/dev/null 2>&1 || exit 127
exec gh "$@"`;

const isHighSurrogate = (code) => code >= 0xd800 && code <= 0xdbff;

/** Splits a text into arguments that fit, never inside a surrogate pair. */
export function chunks(text, size = CHUNK) {
  const out = [];
  for (let i = 0; i < text.length;) {
    let end = Math.min(text.length, i + size);
    if (end < text.length && isHighSurrogate(text.charCodeAt(end - 1))) end -= 1;
    out.push(text.slice(i, end));
    i = end;
  }
  return out.length ? out : [""];
}

function check(r, what) {
  if (r.code !== 0) throw new Error((r.stderr || what + " failed").trim());
  return r;
}

/**
 * `appDir`: the tab's folder under Herdr's home, always on this computer. `readLocal` and `writeLocal` work there;
 * `readLocal` answers null for any file it can't read, while a remote read rejects when the machine can't be reached.
 */
export function createWorktree({ machine = null, cwd, appDir, exec, readTextFile, readLocal, writeLocal }) {
  const ours = (path) => path.startsWith(appDir + "/");

  async function reach(call) {
    try {
      const r = await call();
      wt.lost = false;
      return r;
    } catch (e) {
      if (!/timed?\s*out|timeout/i.test(String(e?.message ?? e))) wt.lost = wt.dropped = true;
      throw e;
    }
  }

  const remote = (command, args, options = {}) => reach(() => exec(command, args, { ...options, on: machine }));

  const wt = {
    machine,
    lost: false, // the last call didn't reach the machine
    dropped: false, // some call since resetConnection() didn't

    resetConnection() {
      wt.lost = wt.dropped = false;
    },

    async read(path) {
      if (!machine || ours(path)) return readLocal(path);
      return reach(() => readTextFile(path, { on: machine }));
    },

    /** Replaces a file in one step, so a crash or a lost connection never leaves half a marker or published record. */
    async write(path, text) {
      if (ours(path)) return writeLocal(path, text);
      const part = path + ".part";
      if (machine) {
        let to = ">";
        for (const chunk of chunks(text)) {
          check(await remote("sh", ["-c", `printf %s "$1" ${to} "$2"`, "architect", chunk, part]), "writing the file");
          to = ">>";
        }
        check(await remote("mv", ["-f", part, path]), "mv");
        return;
      }
      // The mod writes under the app folder only, so a file in the worktree goes through cp.
      const tmp = `${appDir}/outgoing-${Math.random().toString(36).slice(2, 10)}.tmp`;
      await writeLocal(tmp, text);
      try {
        check(await exec("cp", [tmp, part]), "cp");
        check(await exec("mv", ["-f", part, path]), "mv");
      } finally {
        exec("rm", ["-f", tmp]).catch(() => {});
      }
    },

    async remove(path) {
      if (!machine || ours(path)) await exec("rm", ["-f", path]);
      else await remote("rm", ["-f", path]);
    },

    /** Runs gh in the worktree, with the login of the machine the worktree is on. */
    async gh(args, { timeout } = {}) {
      if (!machine) return exec("gh", args, { cwd, timeout });
      let r;
      try {
        r = await remote("sh", ["-c", GH, "architect", ...args], { cwd, timeout });
      } catch (e) {
        // gh may have done its work before the connection went, so this must read as "no answer", never as "didn't run".
        throw new Error(`timed out: ${String(e?.message ?? e)}`);
      }
      if (r.code === 127) throw new Error(`gh was not found on ${machine}`);
      return r;
    },

    /** Runs `use(dir)` with a folder gh can read its request files from; on another machine a private one, removed afterwards. */
    async withRequests(use) {
      if (!machine) {
        await exec("mkdir", ["-p", appDir + "/gh"]);
        return use(appDir + "/gh");
      }
      const dir = check(await remote("sh", ["-c", 'mktemp -d "${TMPDIR:-/tmp}/architect-XXXXXX"']), "mktemp").stdout.trim();
      if (!/^\/.*\/architect-\w+$/.test(dir)) throw new Error("no folder for the requests to GitHub");
      try { return await use(dir); } finally { exec("rm", ["-rf", dir], { on: machine }).catch(() => {}); }
    },
  };
  return wt;
}
