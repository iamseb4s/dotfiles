// NAME: Sleek Npv Sections
// DESCRIPTION: Tags now-playing-view blocks (right sidebar only) to hide or reorder them.

(function sleekNpvSections() {
  const HIDE_MARK =
    /credits|créditos|about the artist|acerca del artista|monthly listeners|oyentes mensuales|^on tour$|^en gira$|related music videos|videos musicales relacionados|^music videos$|^videos musicales$|^merch$|^merchandise$|^merch de artistas$/i;
  const SECTION_TOKEN = "nL2a9KOrkvOlg4iyuRDL";
  const CLASS = "sleek-hide-section";

  function panel() {
    return (
      document.querySelector('[class*="Root__right-sidebar"]') ||
      document.querySelector('[class*="right-sidebar-peekContent"]')
    );
  }

  function sectionFor(node, root) {
    let el = node;
    for (let i = 0; i < 12 && el && el !== root; i++, el = el.parentElement) {
      const cls = typeof el.className === "string" ? el.className : "";
      if (cls.includes(SECTION_TOKEN)) return el;
    }
    const sec = node.closest("section");
    return sec && root.contains(sec) ? sec : null;
  }

  function expand(block) {
    const btn = [...block.querySelectorAll("button")].find((b) =>
      /^(show more|mostrar más)$/i.test((b.textContent || "").trim())
    );
    if (btn) btn.click();
  }

  function apply() {
    const root = panel();
    if (!root) return;

    const found = new Set();
    root.querySelectorAll("h1,h2,h3,h4,span,p,div").forEach((el) => {
      if (el.children.length) return;
      const text = (el.textContent || "").trim();
      if (!text || !HIDE_MARK.test(text)) return;
      const section = sectionFor(el, root);
      if (section) found.add(section);
    });

    document.querySelectorAll("." + CLASS).forEach((el) => {
      if (!found.has(el)) el.classList.remove(CLASS);
    });
    found.forEach((el) => el.classList.add(CLASS));

    // lyrics + queue (solo dentro del panel)
    root.querySelectorAll("h2,h3").forEach((h) => {
      const t = (h.textContent || "").trim();
      if (/^(lyrics|letra)/i.test(t)) {
        const block = sectionFor(h, root);
        const container = block && block.parentElement;
        if (container && root.contains(container)) container.classList.add("sleek-npv-lyrics");
        if (block) expand(block);
      }
      if (/^(next in queue|a continuación|en cola)/i.test(t)) {
        const sec = h.closest("section");
        const container = sec && sec.parentElement;
        if (container && root.contains(container)) container.classList.add("sleek-npv-queue");
      }
    });
  }

  setInterval(apply, 1000);
  window.addEventListener("resize", apply);
  apply();
})();
