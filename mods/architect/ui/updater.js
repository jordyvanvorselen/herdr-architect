// Looks for updates of the mod, starts one, and opens "What's New" once per version. Herdr comes in as `io`, so all of it
// runs under node --test: {readChangelog, readState, writeState(text, expected), latestRelease, checksAllowed, usedBefore,
// openWhatsNew, startAgent, home, now}.
import { availableUpdate, checkDue, compareVersions, installedVersion, parseUpdateState, releaseVersion, updateTask, whatsNew } from "../core/updates.js";

const TRIES = 5;

export class Updater {
  constructor(io) {
    this.io = io;
    this.installed = null;
    this.state = parseUpdateState(null);
  }

  /** Changes the saved state; `next(state)` returns null for no change. True when this call wrote it. */
  async change(next) {
    for (let i = 0; i < TRIES; i++) {
      const text = await this.io.readState();
      this.state = parseUpdateState(text);
      const state = next(this.state);
      if (!state) return false;
      try {
        await this.io.writeState(JSON.stringify(state, null, 2) + "\n", text);
        this.state = state;
        return true;
      } catch { /* another tab wrote first: look again */ }
    }
    return false;
  }

  async showNews() {
    this.installed = installedVersion(await this.io.readChangelog());
    const usedBefore = parseUpdateState(await this.io.readState()).seen ? true : await this.io.usedBefore();
    let show = null;
    const claimed = await this.change((state) => {
      const news = whatsNew(state, this.installed, { usedBefore, now: this.io.now() });
      show = news?.show ?? null;
      return news?.state ?? null;
    });
    if (claimed && show) await this.io.openWhatsNew(show);
  }

  async check() {
    this.state = parseUpdateState(await this.io.readState());
    if (!this.io.checksAllowed() || !checkDue(this.state, this.io.now())) return;
    let latest = null;
    try { latest = releaseVersion(await this.io.latestRelease()); } catch { /* offline: the next check asks again */ }
    if (latest) await this.change((state) => ({ ...state, latest, checkedAt: this.io.now() }));
  }

  offer() {
    return availableUpdate(this.state, this.installed, this.io.now());
  }

  /** Starts an agent on the update, once, whichever tab asked. */
  async update() {
    let to = null;
    const claimed = await this.change((state) => {
      const offer = availableUpdate(state, this.installed, this.io.now());
      if (!offer || offer.updating) return null;
      to = offer.version;
      return { ...state, updating: { version: to, at: this.io.now() } };
    });
    if (!claimed) return;
    try {
      await this.io.startAgent(updateTask({ from: this.installed, to, home: this.io.home }));
    } catch (e) {
      await this.change((state) => (state.updating && compareVersions(state.updating.version, to) === 0 ? { ...state, updating: null } : null));
      throw e;
    }
  }
}
