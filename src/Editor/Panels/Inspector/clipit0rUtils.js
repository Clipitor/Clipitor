const svgThumbCache = new Map();

export function getClipFrameSVGs(clip) {
  if (!clip || !clip.timeline || !clip.timeline.layers) return [];
  const key = `${clip.uuid}_${clip.timeline.length || 1}_${clip.timeline.layers.length}`;
  if (svgThumbCache.has(key)) return svgThumbCache.get(key);

  try {
    const origP = clip.timeline.playheadPosition;
    for (let fi = 1; fi <= (clip.timeline.length || 1); fi++) {
      clip.timeline.playheadPosition = fi;
      if (clip.view && clip.view.render) clip.view.render();
    }
    clip.timeline.playheadPosition = origP;
    if (clip.view && clip.view.render) clip.view.render();
  } catch (e) {}

  const layers = clip.timeline.layers.filter(l => !l.hidden).reverse();
  const marks = [];
  layers.forEach(l => (l.frames || []).forEach(f => { marks[f.start] = true; marks[f.end + 1] = true; }));
  marks.pop();

  const out = [];
  marks.forEach((ok, idx) => {
    if (!ok) return;
    let svg = '', bounds = null;
    layers.forEach(l => {
      const f = l.getFrameAtPlayheadPosition(idx);
      if (f && f.contentful && f.view && f.view.objectsLayer) {
        const lay = f.view.objectsLayer;
        svg += lay.exportSVG({ asString: true });
        if (lay.strokeBounds && lay.strokeBounds.width > 0) {
          bounds = bounds ? bounds.unite(lay.strokeBounds) : lay.strokeBounds.clone();
        }
      }
    });
    const pad = 4;
    const vb = bounds ? `${bounds.x - pad} ${bounds.y - pad} ${bounds.width + pad * 2} ${bounds.height + pad * 2}` : '-50 -50 100 100';
    const raw = `<svg version="1.1" xmlns="http://w3.org" viewBox="${vb}">${svg}</svg>`;
    out.push({ image: 'data:image/svg+xml;base64,' + window.btoa(unescape(encodeURIComponent(raw))), index: idx });
  });

  svgThumbCache.set(key, out);
  return out;
}

export function resolveClipLayer(clip, tl) {
  if (!clip) return null;
  const layers = (tl && tl.layers) || [];
  return clip.parentLayer
    || (clip.parentFrame && clip.parentFrame.parent)
    || layers.find(l => l && Array.isArray(l.frames) && l.frames.some(f => Array.isArray(f.clips) && f.clips.includes(clip)))
    || (tl && tl.activeLayer) || null;
}
