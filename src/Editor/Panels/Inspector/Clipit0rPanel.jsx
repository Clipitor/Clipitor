import React, { Component } from 'react';

const svgThumbCache = new Map();

function getClipFrameSVGs(clip) {
  if (!clip || !clip.timeline || !clip.timeline.layers) return [];
  const cacheKey = clip.uuid + '_' + (clip.timeline.length || 1) + '_' + clip.timeline.layers.length;
  if (svgThumbCache.has(cacheKey)) return svgThumbCache.get(cacheKey);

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
    let svg = '';
    let bounds = null;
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
    const vb = bounds
      ? `${bounds.x - pad} ${bounds.y - pad} ${bounds.width + pad * 2} ${bounds.height + pad * 2}`
      : '-50 -50 100 100';
    const raw = `<svg version="1.1" xmlns="http://w3.org" viewBox="${vb}">${svg}</svg>`;
    out.push({ image: 'data:image/svg+xml;base64,' + window.btoa(unescape(encodeURIComponent(raw))), index: idx });
  });

  svgThumbCache.set(cacheKey, out);
  return out;
}

function resolveClipLayer(clip, tl) {
  if (!clip) return null;
  const layers = (tl && tl.layers) || [];
  return clip.parentLayer
    || (clip.parentFrame && clip.parentFrame.parent)
    || (clip.parent && clip.parent.parent)
    || layers.find(l => l && Array.isArray(l.frames) && l.frames.some(f => Array.isArray(f.clips) && f.clips.includes(clip)))
    || (tl && tl.activeLayer)
    || null;
}

class Clipit0rPanel extends Component {
  constructor(props) {
    super(props);
    this.state = {
      fpOpen: localStorage.getItem('clp_fp_open') === 'true'
    };
  }

  toggleFramePicker = () => {
    const next = !this.state.fpOpen;
    localStorage.setItem('clp_fp_open', String(next));
    this.setState({ fpOpen: next });
  };

  handlePickFrame = (clip, frameIndex) => {
    const p = this.props.project || (window.wickEditor && window.wickEditor.project);
    if (!p || !clip) return;
    const tl = p.activeTimeline || p.timeline;
    const frame = clip.parentFrame;
    const layer = resolveClipLayer(clip, tl);
    const pos = tl && tl.playheadPosition;
    const idx = frame && frame.clips ? frame.clips.indexOf(clip) : 0;
    let target = clip;

    if (frame && frame.cut && pos && frame.start < pos) {
      frame.cut();
      const rf = (layer && layer.frames && layer.frames.find(f => f.start === pos)) || (layer && layer.activeFrame);
      target = (rf && rf.clips && (rf.clips[idx] || rf.clips[0])) || clip;
      p.selection.clear();
      p.selection.select(target);
    }

    target.animationType = 'single';
    target.singleFrameNumber = frameIndex;
    if (p.view) p.view.render();
    if (p.guiElement) p.guiElement.draw();
    this.forceUpdate();
  };

  handleSplitFrame = (clip) => {
    const p = this.props.project || (window.wickEditor && window.wickEditor.project);
    const tl = p && (p.activeTimeline || p.timeline);
    if (!p || !tl || !clip) return;

    const frame = clip.parentFrame;
    const layer = resolveClipLayer(clip, tl);
    const pos = tl.playheadPosition;
    const idx = frame && Array.isArray(frame.clips) ? frame.clips.indexOf(clip) : 0;

    if (frame && frame.cut && pos && frame.start < pos && pos <= frame.end) {
      frame.cut();
      const rf = (layer && layer.frames && layer.frames.find(f => f.start === pos)) || (layer && layer.activeFrame);
      const target = (rf && rf.clips && (rf.clips[idx] || rf.clips[0])) || clip;
      if (clip._hideBorder) target._hideBorder = true;
      p.selection.clear();
      p.selection.select(target);
      if (p.projectDidChange) p.projectDidChange();
      if (p.view) p.view.render();
      if (p.guiElement) p.guiElement.draw();
      this.forceUpdate();
    }
  };

  handleToggleHideBorder = (clip) => {
    const p = this.props.project || (window.wickEditor && window.wickEditor.project);
    if (!p || !clip) return;
    clip._hideBorder = !clip._hideBorder;
    if (p.view) p.view.render();
    this.forceUpdate();
  };

  handleParentChange = (targetLay, parentUUID) => {
    const p = this.props.project || (window.wickEditor && window.wickEditor.project);
    if (!targetLay) return;
    targetLay._clpParentUUID = parentUUID || null;
    try {
      const map = JSON.parse(localStorage.getItem('clp_layer_parents_v1') || '{}');
      if (!parentUUID) delete map[targetLay.uuid];
      else map[targetLay.uuid] = parentUUID;
      localStorage.setItem('clp_layer_parents_v1', JSON.stringify(map));
    } catch (err) {}
    if (window._clpApplyLayerParenting) window._clpApplyLayerParenting();
    if (p && p.view) p.view.render();
    this.forceUpdate();
  };

  handleMaskChange = (targetLay, maskUUID) => {
    const p = this.props.project || (window.wickEditor && window.wickEditor.project);
    if (!targetLay) return;
    targetLay._clpMaskUUID = maskUUID || null;
    try {
      const map = JSON.parse(localStorage.getItem('clp_layer_masks_v1') || '{}');
      if (!maskUUID) delete map[targetLay.uuid];
      else map[targetLay.uuid] = maskUUID;
      localStorage.setItem('clp_layer_masks_v1', JSON.stringify(map));
    } catch (err) {}
    if (window._clpApplyClipMasks) window._clpApplyClipMasks();
    if (p && p.view) p.view.render();
    this.forceUpdate();
  };

  render() {
    const p = this.props.project || (window.wickEditor && window.wickEditor.project);
    if (!p || p.playing) return null;

    const sel = (p.selection && p.selection.getSelectedObjects && p.selection.getSelectedObjects()) || [];
    const single = sel.length === 1 ? sel[0] : null;
    const clip = single && single.classname === 'Clip' ? single : null;
    const selectedLay = single
      ? (single.classname === 'Layer' ? single : (single.classname === 'Frame' && single.parent && single.parent.classname === 'Layer' ? single.parent : null))
      : null;

    if (!clip && !selectedLay) return null;

    const tl = p.activeTimeline || p.timeline;
    const layers = ((tl && tl.layers) || []).filter(l => l && l.name !== 'Clipitor');

    if (selectedLay) {
      if (selectedLay._clpParentUUID === undefined) {
        try {
          const pMap = JSON.parse(localStorage.getItem('clp_layer_parents_v1') || '{}');
          if (pMap[selectedLay.uuid]) selectedLay._clpParentUUID = pMap[selectedLay.uuid];
        } catch (e) {}
      }
      if (selectedLay._clpMaskUUID === undefined) {
        try {
          const mMap = JSON.parse(localStorage.getItem('clp_layer_masks_v1') || '{}');
          if (mMap[selectedLay.uuid]) selectedLay._clpMaskUUID = mMap[selectedLay.uuid];
        } catch (e) {}
      }

      const otherLayers = layers.filter(l => l.uuid !== selectedLay.uuid);
      return (
        <div className="inspector-item" style={{ borderTop: '2px solid rgb(25,25,25)', padding: '8px 10px', marginTop: '6px', width: '100%', boxSizing: 'border-box' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
            <span style={{ fontSize: '13px', color: 'rgb(225,225,225)', whiteSpace: 'nowrap' }}>Parent Layer</span>
            <select
              value={selectedLay._clpParentUUID || ''}
              onChange={(e) => this.handleParentChange(selectedLay, e.target.value)}
              style={{ flex: 1, height: '26px', backgroundColor: '#fff', color: '#333', border: 'none', borderRadius: '2px', padding: '0 8px', fontSize: '13.5px' }}
            >
              <option value="">None</option>
              {otherLayers.map(l => <option key={l.uuid} value={l.uuid}>{l.name || 'Layer'}</option>)}
            </select>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginTop: '6px' }}>
            <span style={{ fontSize: '13px', color: 'rgb(225,225,225)', whiteSpace: 'nowrap' }}>Mask Layer</span>
            <select
              value={selectedLay._clpMaskUUID || ''}
              onChange={(e) => this.handleMaskChange(selectedLay, e.target.value)}
              style={{ flex: 1, height: '26px', backgroundColor: '#fff', color: '#333', border: 'none', borderRadius: '2px', padding: '0 8px', fontSize: '13.5px' }}
            >
              <option value="">None</option>
              {otherLayers.map(l => <option key={l.uuid} value={l.uuid}>{l.name || 'Layer'}</option>)}
            </select>
          </div>
        </div>
      );
    }

    const thumbs = this.state.fpOpen ? getClipFrameSVGs(clip) : [];
    const activeIdx = clip.animationType === 'single' ? clip.singleFrameNumber : -1;

    return (
      <div className="inspector-item" style={{ borderBottom: '2px solid rgb(25,25,25)', padding: '6px 10px 8px 10px', width: '100%', boxSizing: 'border-box', userSelect: 'none' }}>
        <button
          type="button"
          className="wick-button"
          onClick={this.toggleFramePicker}
          style={{ width: '100%', height: '28px', backgroundColor: 'rgb(76,175,80)', color: '#fff', border: 'none', borderRadius: '2px', fontSize: '16px', cursor: 'pointer' }}
        >
          Toggle Frame Picker
        </button>

        {this.state.fpOpen && (
    <div style={{ width: '100%', position: 'relative', display: 'flex', flexDirection: 'column', marginTop: '4px' }}>
    {thumbs.map(item => (
    <button
    key={item.index}
    type="button"
    onClick={() => this.handlePickFrame(clip, item.index)}
    style={{
    width: '100%',
    display: 'flex',
    alignItems: 'center',
    backgroundColor: activeIdx === item.index ? 'rgb(66,97,128)' : 'transparent',
    border: 'none',
    padding: 0,
    color: '#fff',
    cursor: 'pointer'
    }}
    >
    <div style={{ width: '60px', height: '60px', backgroundColor: 'rgb(99,99,99)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '3px' }}>
    <img src={item.image} alt="" style={{ width: '100%', maxHeight: '100%', objectFit: 'contain' }} />
    
    <span style={{ marginLeft: '5px', fontSize: '16px', fontWeight: 700 }}>{item.index}
    
    ))}
    {clip.animationType !== 'single' && (
    <div style={{ position: 'absolute', inset: 0, backgroundColor: 'rgba(48,48,48,0.5)', color: '#fff', display: 'flex', justifyContent: 'center', paddingTop: '5px', textAlign: 'center', zIndex: 2 }}>
    Requires Animation set to "Single Frame"
    
    )}
    
    )}
      <button
        type="button"
        className="wick-button"
        onClick={() => this.handleSplitFrame(clip)}
        style={{ width: '100%', height: '28px', marginTop: '6px', backgroundColor: 'rgb(30,144,255)', color: '#fff', border: 'none', borderRadius: '2px', fontSize: '15.5px', cursor: 'pointer' }}
      >
      Split Frame
              <div
          onClick={() => this.handleToggleHideBorder(clip)}
          style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '7px', padding: '3px 0', cursor: 'pointer' }}
        >
          <span style={{ fontSize: '13.5px', fontWeight: 600, color: 'rgb(225,225,225)' }}>Hide Clip Border</span>
          <input
            type="checkbox"
            checked={Boolean(clip._hideBorder)}
            readOnly
            style={{ width: '20px', height: '20px', accentColor: 'rgb(76,175,80)', cursor: 'pointer', margin: 0 }}
          />
        </div>
      </div>
    );
  }
}

export default Clipit0rPanel;
