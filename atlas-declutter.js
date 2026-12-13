/* G06a: observation labels on the atlas (price zones, hydro, weather) must not stack on top of each other.
   After every map move, labels that would overlap an earlier one shrink to a coloured dot. The dot keeps its
   accessible name, click and keyboard focus, and shows the full label on hover or focus. Display only:
   no values are hidden from the source inspectors or the zone selector. */
(function () {
  "use strict";
  const host = document.getElementById("atlasMap");
  if (!host || typeof MutationObserver === "undefined") return;
  const COMPACT = "atlas-observation--compact";
  let pending = false;

  function overlaps(a, b) {
    return a.left < b.right + 2 && b.left < a.right + 2 && a.top < b.bottom + 2 && b.top < a.bottom + 2;
  }

  function run() {
    pending = false;
    const els = [...host.querySelectorAll(".atlas-observation")];
    if (!els.length) return;
    for (const e of els) e.classList.remove(COMPACT);
    const boxes = els.map(e => e.getBoundingClientRect());
    const kept = [];
    els.forEach((e, i) => {
      const r = boxes[i];
      if (!r.width) return;
      if (kept.some(k => overlaps(r, k))) e.classList.add(COMPACT);
      else kept.push(r);
    });
    host.dataset.observationCompact = String(els.filter(e => e.classList.contains(COMPACT)).length);
  }

  function schedule() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(run);
  }

  // MapLibre moves markers by rewriting their inline transform; markers are added and removed as layers change.
  new MutationObserver(muts => {
    if (muts.some(m => m.type === "childList" || (m.target.classList && m.target.classList.contains("atlas-observation")))) schedule();
  }).observe(host, {subtree: true, childList: true, attributes: true, attributeFilter: ["style"]});
  window.addEventListener("resize", schedule);
})();
