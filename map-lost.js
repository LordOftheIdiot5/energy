/* A phone can take the graphics memory away from a map, most often while another app is in front. The browser then gives it back empty, or not at all.
     NordlMapLost.watch(map, again)   again: draws the map once more when the memory is back
   While it is gone the page says so and offers to load the map again; an empty field never looks like a map without anything on it. */
(function (root) {
  'use strict';
  const WAIT = 2500;   // most phones give it back sooner than this: then nothing is said
  function watch(map, again) {
    const canvas = map.getCanvas(), note = document.createElement('div'); let timer = 0;
    note.className = 'map-lost'; note.setAttribute('role', 'alert'); note.hidden = true;
    note.style.cssText = 'position:absolute;z-index:5;left:50%;top:50%;transform:translate(-50%,-50%);width:min(280px,calc(100% - 24px));padding:14px 16px;border-radius:12px;background:#0d1621;color:#e8eef5;border:1px solid rgba(160,190,220,.35);font:14px/1.45 system-ui,sans-serif;text-align:center';
    const words = document.createElement('p'), load = document.createElement('button'); words.style.margin = '0 0 10px'; words.textContent = 'The map stopped: this device took its graphics memory back.';
    load.type = 'button'; load.textContent = 'Load the map again'; load.style.cssText = 'min-height:40px;padding:8px 16px;border:0;border-radius:9px;background:#3ddbb0;color:#04110d;font:inherit;font-weight:650;cursor:pointer'; load.onclick = () => location.reload();
    note.append(words, load); map.getContainer().append(note);
    const gone = () => { const gl = canvas.getContext('webgl2') || canvas.getContext('webgl'); return !gl || gl.isContextLost(); };
    const tell = () => { clearTimeout(timer); timer = setTimeout(() => { note.hidden = !gone(); }, WAIT); };
    canvas.addEventListener('webglcontextlost', tell);
    canvas.addEventListener('webglcontextrestored', () => { clearTimeout(timer); note.hidden = true; });
    map.on('webglcontextrestored', again);
    // back from another app: some phones tell nothing while the page was hidden
    document.addEventListener('visibilitychange', () => { if (document.hidden) return; if (gone()) tell(); else { map.resize(); map.triggerRepaint(); } });
  }
  root.NordlMapLost = { watch };
})(window);
