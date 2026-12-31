import React, { Component } from 'react';
import { getClipFrameSVGs, resolveClipLayer } from './clipit0rUtils';

export default class Clipit0rPanel extends Component {
  state = { fpOpen: localStorage.getItem('clp_fp_open') === 'true' };

  render() {
    const p = this.props.project || (window.wickEditor && window.wickEditor.project);
    if (!p || p.playing) return null;
    const sel = (p.selection && p.selection.getSelectedObjects && p.selection.getSelectedObjects()) || [];
    const obj = sel.length === 1 ? sel[0] : null;
    if (!obj) return null;

    const tl = p.activeTimeline || p.timeline;
    const layers = ((tl && tl.layers) || []).filter(l => l && l.name !== 'Clipitor');
    const lay = obj.classname === 'Layer' ? obj : (obj.classname === 'Frame' && obj.parent && obj.parent.classname === 'Layer' ? obj.parent : null);

    if (lay) {
      const others = layers.filter(l => l.uuid !== lay.uuid);
      return (
        <div className="inspector-item" style={{ padding: '8px 10px', borderTop: '2px solid #191919' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
            <span style={{ color: '#e1e1e1', fontSize: 13 }}>Parent Layer</span>
            <select value={lay._clpParentUUID || ''} onChange={e => { lay._clpParentUUID = e.target.value || null; p.view && p.view.render(); this.forceUpdate(); }}>
              <option value="">None</option>
              {others.map(l => <option key={l.uuid} value={l.uuid}>{l.name || 'Layer'}</option>)}
            </select>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span style={{ color: '#e1e1e1', fontSize: 13 }}>Mask Layer</span>
            <select value={lay._clpMaskUUID || ''} onChange={e => { lay._clpMaskUUID = e.target.value || null; p.view && p.view.render(); this.forceUpdate(); }}>
              <option value="">None</option>
              {others.map(l => <option key={l.uuid} value={l.uuid}>{l.name || 'Layer'}</option>)}
            </select>
          </div>
        </div>
      );
    }

    if (obj.classname !== 'Clip') return null;
    const thumbs = this.state.fpOpen ? getClipFrameSVGs(obj) : [];

    return (
      <div className="inspector-item" style={{ padding: '6px 10px', borderBottom: '2px solid #191919' }}>
        <button type="button" className="wick-button" style={{ width: '100%', height: 28, background: '#4caf50', color: '#fff', border: 'none' }}
          onClick={() => { const next = !this.state.fpOpen; localStorage.setItem('clp_fp_open', String(next)); this.setState({ fpOpen: next }); }}>
          Toggle Frame Picker
        </button>
        {this.state.fpOpen && (
          <div style={{ position: 'relative', marginTop: 4 }}>
            {thumbs.map(t => (
              <button key={t.index} type="button" style={{ width: '100%', display: 'flex', alignItems: 'center', background: obj.animationType === 'single' && obj.singleFrameNumber === t.index ? '#426180' : 'transparent', border: 'none', color: '#fff' }}
                onClick={() => {
                  const fr = obj.parentFrame, l = resolveClipLayer(obj, tl), pos = tl && tl.playheadPosition, idx = fr && fr.clips ? fr.clips.indexOf(obj) : 0;
                  let target = obj;
                  if (fr && fr.cut && pos && fr.start < pos) { fr.cut(); const rf = l && l.frames && l.frames.find(f => f.start === pos); target = (rf && rf.clips && (rf.clips[idx] || rf.clips[0])) || obj; p.selection.clear(); p.selection.select(target); }
                  target.animationType = 'single'; target.singleFrameNumber = t.index; p.view && p.view.render(); this.forceUpdate();
                }}>
                <img src={t.image} alt="" style={{ width: 50, height: 50, background: '#636363', objectFit: 'contain', margin: 3 }} />
                <span style={{ fontWeight: 700, marginLeft: 6 }}>{t.index}</span>
              </button>
            ))}
            {obj.animationType !== 'single' && <div style={{ position: 'absolute', inset: 0, background: 'rgba(48,48,48,0.6)', color: '#fff', textAlign: 'center', paddingTop: 6 }}>Requires "Single Frame"</div>}
          </div>
        )}
        <button type="button" className="wick-button" style={{ width: '100%', height: 28, marginTop: 6, background: '#1e90ff', color: '#fff', border: 'none' }}
          onClick={() => {
            const fr = obj.parentFrame, l = resolveClipLayer(obj, tl), pos = tl && tl.playheadPosition, idx = fr && fr.clips ? fr.clips.indexOf(obj) : 0;
            if (fr && fr.cut && pos && fr.start < pos && pos <= fr.end) { fr.cut(); const rf = l && l.frames && l.frames.find(f => f.start === pos); const target = (rf && rf.clips && (rf.clips[idx] || rf.clips[0])) || obj; target._hideBorder = obj._hideBorder; p.selection.clear(); p.selection.select(target); p.view && p.view.render(); this.forceUpdate(); }
          }}>
          Split Frame
        </button>
        <div onClick={() => { obj._hideBorder = !obj._hideBorder; p.view && p.view.render(); this.forceUpdate(); }} style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6, cursor: 'pointer' }}>
          <span style={{ color: '#e1e1e1', fontSize: 13 }}>Hide Clip Border</span>
          <input type="checkbox" checked={Boolean(obj._hideBorder)} readOnly />
        </div>
      </div>
    );
  }
}
