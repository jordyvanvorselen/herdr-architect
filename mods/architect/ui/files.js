// File helpers over Herdr's fs functions: writes go under ~/.config/herdr-app only, exec for the rest.
import { exec, readTextFile, writeTextFile, appHome, home } from "herdr";

export const MOD_DIR = () => appHome() + "/mods/architect";
export const DATA_ROOT = () => appHome() + "/data/architect";

/** A path as a person would type it, with ~ for the home folder. */
export function tildePath(path) {
  const h = home();
  return h && path.startsWith(h + "/") ? "~" + path.slice(h.length) : path;
}

/** A path image() accepts: relative to the app folder (SPIKE.md 4, surprise 4). */
export function appRelative(path) {
  const home = appHome() + "/";
  return path.startsWith(home) ? path.slice(home.length) : path;
}

export async function ensureDir(dir) {
  await exec("mkdir", ["-p", dir]);
}

export async function readText(path) {
  try { return await readTextFile(path); } catch { return null; }
}

/** writeTextFile needs the current content (compare-and-swap); read it when the first try fails. */
export async function writeText(path, text) {
  try {
    await writeTextFile(path, text, null);
  } catch {
    const current = await readText(path);
    await writeTextFile(path, text, current);
  }
}

export async function exists(path) {
  try { return (await exec("test", ["-s", path])).code === 0; } catch { return false; }
}

export function dirname(path) {
  const i = path.lastIndexOf("/");
  return i > 0 ? path.slice(0, i) : "/";
}
