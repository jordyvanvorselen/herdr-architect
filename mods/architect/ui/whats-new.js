// The "What's New" tab: the changelog between the version the person had and the one they have now.
import { TextView } from "gpui-base";
import { checking, props, theme } from "herdr";
import { installedVersion, noteBlocks, notesBetween } from "../core/updates.js";
import { MOD_DIR, readText } from "./files.js";
import { div, h_flex, v_flex, pill } from "./style.js";

function note(t, id, { headline, detail, text }) {
  const prose = (md) => div().text_size(13.5).line_height(1.6).text_color(t.muted).child(TextView.markdown(id, md).w_full());
  if (!headline) return prose(text);
  return v_flex().gap(3).pb(6)
    .child(div().text_size(14.5).font_semibold().text_color(t.foreground).child(headline))
    .when(!!detail, (el) => el.child(prose(detail)));
}

export class WhatsNewTab {
  init(_view, cx) {
    this.p = props() ?? {};
    this.sections = null;
    if (checking()) return;
    cx.spawn(async (cx) => {
      const changelog = await readText(MOD_DIR() + "/CHANGELOG.md");
      const to = this.p.to ?? installedVersion(changelog);
      this.sections = to ? notesBetween(changelog, { from: this.p.from ?? null, to }) : [];
      cx.notify();
    });
  }

  render() {
    const t = theme(), { from } = this.p, sections = this.sections ?? [];
    return v_flex().id("whats-new").size_full().bg(t.background).text_color(t.foreground).text_size(13)
      .child(v_flex().id("whats-new-scroll").size_full().overflow_y_scrollbar().items_center()
        .child(v_flex().w_full().max_w(760).px(40).pt(44).pb(60).gap(30)
          .child(v_flex().gap(8)
            .child(div().text_size(10.5).font_semibold().text_color(t.dim).child("ARCHITECT"))
            .child(div().text_size(26).font_semibold().child("What's new"))
            .when(!!from, (el) => el.child(div().text_size(13).text_color(t.muted).child(`Since ${from}, the version you had.`))))
          .when(this.sections?.length === 0, (el) => el.child(div().text_color(t.muted).child("There are no release notes for this version.")))
          .children(sections.map((s, i) => v_flex().gap(12).pt(i ? 26 : 0).when(i > 0, (el) => el.border_t(1).border_color(t.border))
            .child(h_flex().gap(10).items_center()
              .child(pill(t, s.version, { color: i ? null : t.accent }))
              .when(!!s.date, (el) => el.child(div().text_size(11.5).text_color(t.dim).child(s.date))))
            .children(noteBlocks(s.body).map((b, n) => note(t, `note-${s.version}-${n}`, b)))))));
  }

  close() {}
}
