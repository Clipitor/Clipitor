window.project = window.wickEditor && window.wickEditor.project;
// === CLIPITOR — Audio Scrubbing
(function (clipSelf) {
  if (clipSelf && clipSelf.project) {
    window.project = clipSelf.project;
    clipSelf.x = -99999;
    clipSelf.y = -99999;
    clipSelf.opacity = 0;
  }

  const st = {
    fpOpen: localStorage.getItem("clp_fp_open") === "true"
  };

  const getProject = () => {
    if (window.project && window.project.activeTimeline) return window.project;
    if (window.Wick && Wick.ObjectCache && Wick.ObjectCache.getAllObjects) {
      const allP = Wick.ObjectCache.getAllObjects().filter(o => o && o.classname === "Project");
      if (allP.length) {
        window.project = allP[allP.length - 1];
        return window.project;
      }
    }
    return null;
  };

  const startAudioScrubbing = () => {
    const AC = window.AudioContext || window.webkitAudioContext;
    let ac = AC ? new AC() : null;
    const bufCache = new Map();
    let lastTlId = null, lastPos = -1, scrubNode = null, scrubHowl = null;

    const wakeAC = () => {
      if (AC && (!ac || ac.state === "closed")) { ac = new AC(); bufCache.clear(); }
      if (ac && ac.state !== "running") ac.resume().catch(() => {});
      if (window.Howler && window.Howler.ctx && window.Howler.ctx.state !== "running") window.Howler.ctx.resume().catch(() => {});
      return ac;
    };
    ["pointerdown", "touchstart", "click"].forEach(ev => window.addEventListener(ev, wakeAC, { capture: true, passive: true }));

    const stopScrub = () => {
      if (scrubHowl) { try { scrubHowl.howl.stop(scrubHowl.id); } catch (e) {} scrubHowl = null; }
      if (scrubNode) { try { scrubNode.stop(); } catch (e) {} scrubNode = null; }
    };

    const scrubFrameSound = async (tl, pos, fps, proj) => {
      if (!tl || !tl.layers) return;
      const ctx = wakeAC();
      stopScrub();
      for (const lay of tl.layers) {
        if (lay.hidden) continue;
        const fr = (lay.frames || new Array()).find(f => f && pos >= f.start && pos <= f.end);
        const sRef = fr && (fr.sound || fr.soundAssetUUID);
        if (!sRef) continue;
        const off = ((fr.soundStart || 0) / 1000) + ((pos - fr.start) / fps);
        if (off < 0) continue;
        const asset = typeof sRef === "object" ? sRef : (proj.getAssetByUUID && proj.getAssetByUUID(sRef));
        if (!asset) continue;
        const howl = asset._sound || asset._howl || (asset.sound && asset.sound._sound);
        if (howl && typeof howl.play === "function") {
          try {
            const id = howl.play();
            howl.seek(off, id);
            scrubHowl = { howl, id };
            setTimeout(() => { try { howl.stop(id); } catch (e) {} }, 65);
            continue;
          } catch (e) {}
        }
        let src = asset.dataURL || asset.src;
        if (!src && asset.uuid && window.Wick && Wick.FileCache && Wick.FileCache.getFile) {
          const f = Wick.FileCache.getFile(asset.uuid);
          if (f) src = f.dataURL || f.src || (typeof f === "string" ? f : null);
        }
        if (src && ctx) {
          let job = bufCache.get(asset.uuid);
          if (!job) {
            job = fetch(src).then(r => r.arrayBuffer()).then(ab => ctx.decodeAudioData(ab)).catch(() => null);
            if (asset.uuid) bufCache.set(asset.uuid, job);
          }
          const buf = await job;
          if (buf && off < buf.duration) {
            const node = ctx.createBufferSource();
            node.buffer = buf;
            node.connect(ctx.destination);
            node.start(0, off, Math.min(buf.duration - off, 0.065));
            scrubNode = node;
          }
        }
      }
    };

    setInterval(() => {
      try {
        const proj = getProject();
        if (!proj) return;
        if (proj.focus && (proj.focus.identifier === "WickDreamsAddon" || proj.focus.identifier === "WickedFlash" || proj.focus.identifier === "Clipitor")) {
          proj.focus = proj.root;
          if (proj.view) proj.view.render();
        }
        if (proj.playing || proj._playing) { stopScrub(); return; }
        const tl = proj.activeTimeline || proj.timeline;
        if (!tl) return;
        const pos = tl.playheadPosition;
        if (tl.uuid !== lastTlId) { lastTlId = tl.uuid; lastPos = pos; return; }
        if (pos !== lastPos) {
          lastPos = pos;
          scrubFrameSound(tl, pos, proj.framerate || 12, proj);
        }
      } catch (e) {}
    }, 55);
  };
// === CLIPITOR — Clip Inspector & Layer Inspector UI 
  const svgThumbCache = new Map();

  const getClipFrameSVGs = (clip) => {
    if (!clip || !clip.timeline || !clip.timeline.layers) return new Array();
    const cacheKey = clip.uuid + "_" + (clip.timeline.length || 1) + "_" + clip.timeline.layers.length;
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
    const marks = new Array();
    layers.forEach(l => (l.frames || new Array()).forEach(f => { marks[f.start] = true; marks[f.end + 1] = true; }));
    marks.pop();
    const ns = ["http:/", "/www.w3.org", "/2000/svg"].join("");
    const out = new Array();
    marks.forEach((ok, idx) => {
      if (!ok) return;
      let svg = "";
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
        ? (bounds.x - pad) + " " + (bounds.y - pad) + " " + (bounds.width + pad * 2) + " " + (bounds.height + pad * 2)
        : "-50 -50 100 100";
      const raw = '<svg version="1.1" xmlns="' + ns + '" viewBox="' + vb + '">' + svg + '</svg>';
      out.push({ image: "data:image/svg+xml;base64," + window.btoa(unescape(encodeURIComponent(raw))), index: idx });
    });
    svgThumbCache.set(cacheKey, out);
    return out;
  };

  const getSelectedObjects = () => {
    const p = getProject();
    return (p && p.selection && p.selection.getSelectedObjects && p.selection.getSelectedObjects()) || new Array();
  };

  const resolveClipLayer = (clip, tl) => {
    if (!clip) return null;
    const layers = (tl && tl.layers) || new Array();
    return clip.parentLayer
      || (clip.parentFrame && clip.parentFrame.parent)
      || (clip.parent && clip.parent.parent)
      || layers.find(l => l && Array.isArray(l.frames) && l.frames.some(f => Array.isArray(f.clips) && f.clips.includes(clip)))
      || (tl && tl.activeLayer)
      || null;
  };

  const startFramePickerUI = () => {
    document.querySelectorAll("#clp-clip-box, #clp-layer-box, #clp-m1-css").forEach(n => n.remove());
    if (window._clpInspObserver) {
      try { window._clpInspObserver.disconnect(); } catch (e) {}
    }

    const css = document.createElement("style");
    css.id = "clp-m1-css";
    css.textContent = [
      "#clp-clip-box{border-bottom:2px solid rgb(25,25,25);flex-direction:column;align-items:center;padding:6px 10px 8px 10px;display:none;width:100%;box-sizing:border-box;font-family:'Nunito Sans',sans-serif;user-select:none;}",
      "#clp-clip-box.is-visible{display:flex!important;}",
      "#clp-layer-box{border-top:2px solid rgb(25,25,25);flex-direction:column;align-items:center;padding:8px 10px;margin-top:4px;display:none;width:100%;box-sizing:border-box;font-family:'Nunito Sans',sans-serif;user-select:none;}",
      "#clp-layer-box.is-visible{display:flex!important;}",
      "#clp-clip-box .wick-frame-picker-switch{width:100%;height:28px;background-color:rgb(76,175,80);color:rgb(255,255,255);border:none;border-radius:2px;padding:2px;font-size:16px;font-weight:400;cursor:pointer;touch-action:manipulation;}",
      "#clp-clip-box .wick-frame-picker-switch:hover{filter:brightness(1.06);}",
      "#clp-clip-box .clp-split-btn{width:100%;height:28px;margin-top:6px;background-color:rgb(30,144,255);color:rgb(255,255,255);border:none;border-radius:2px;padding:2px;font-size:15.5px;font-weight:400;cursor:pointer;touch-action:manipulation;}",
      "#clp-clip-box .clp-split-btn:hover{filter:brightness(1.06);}",
      "#clp-clip-box .wick-frame-picker-button-container{width:100%;height:100%;position:relative;display:none;flex-direction:column;margin-top:0px;}",
      "#clp-clip-box .wick-frame-picker-button-container.is-open{display:flex!important;}",
      "#clp-clip-box .wick-frame-picker-disabled{text-align:center;color:rgb(255,255,255);background-color:rgba(48,48,48,0.5);justify-content:center;align-items:flex-start;width:100%;height:100%;padding:5px 0px;display:flex;position:absolute;top:0px;left:0px;z-index:2;font-weight:400;}",
      "#clp-clip-box .frameButton{width:100%;background-color:rgba(0,0,0,0);flex-direction:row;justify-content:flex-start;align-items:center;display:flex;border:none;padding:0;margin:0;color:rgb(255,255,255);cursor:pointer;touch-action:manipulation;}",
      "#clp-clip-box .frameButton:hover{background-color:rgba(0,0,0,0.1);}",
      "#clp-clip-box .frameButton-active{background-color:rgb(66,97,128);}",
      "#clp-clip-box .frameButton-active:hover{background-color:rgba(66,97,128,0.8);}",
      "#clp-clip-box .frameButton > *{margin:3px;pointer-events:none;}",
      "#clp-clip-box .frameButton-image{background-color:rgb(99,99,99);justify-content:center;align-items:center;width:60px;height:60px;display:flex;flex:none;}",
      "#clp-clip-box .frameButton-image > *{width:100%;max-height:100%;object-fit:contain;}",
      "#clp-clip-box .frameButton-text{margin-left:5px;font-size:16px;font-weight:700;}",
      ".clp-field-row{width:100%;display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:6px;}",
      ".clp-field-row:first-child{margin-top:0px;}",
      ".clp-field-lbl{font-size:13px;font-weight:400;color:rgb(225,225,225);white-space:nowrap;}",
      ".clp-field-sel{flex:1;min-width:0;height:26px;background-color:#FFFFFF;color:#333333;border:none;border-radius:2px;padding:0 26px 0 8px;font-family:'Nunito Sans',sans-serif;font-size:13.5px;font-weight:400;outline:none;cursor:pointer;appearance:none;-webkit-appearance:none;background-image:linear-gradient(to bottom,#CCCCCC,#CCCCCC),url(\"data:image/svg+xml;utf8,<svg xmlns='http://w3.org' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%23999999' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'><polyline points='6 9 12 15 18 9'/></svg>\");background-repeat:no-repeat,no-repeat;background-position:right 24px center,right 7px center;background-size:1px 16px,12px 12px;}",
      "#clp-border-row{width:100%;display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:7px;padding:3px 0;cursor:pointer;touch-action:manipulation;}",
      "#clp-border-lbl{font-size:13.5px;font-weight:600;color:rgb(225,225,225);white-space:nowrap;}",
      "#clp-chk-clipborder{width:20px;height:20px;min-width:20px;min-height:20px;accent-color:rgb(76,175,80);cursor:pointer;flex:none;margin:0;}"
    ].join("\n");
    document.head.appendChild(css);

    const clipBox = document.createElement("div");
    clipBox.id = "clp-clip-box";
    clipBox.className = "inspector-item";
    clipBox.innerHTML = '<button type="button" class="wick-button wick-frame-picker-switch" id="clp-btn-fp-toggle">Toggle Frame Picker</button>'
      + '<div class="wick-frame-picker-button-container' + (st.fpOpen ? " is-open" : "") + '" id="clp-fp-drawer"></div>'
      + '<button type="button" class="wick-button clp-split-btn" id="clp-btn-split-frame">Split Frame</button>'
      + '<div id="clp-border-row"><span id="clp-border-lbl">Hide Clip Border</span><input type="checkbox" id="clp-chk-clipborder"/></div>';

    const layerBox = document.createElement("div");
    layerBox.id = "clp-layer-box";
    layerBox.className = "inspector-item";
    layerBox.innerHTML = '<div class="clp-field-row"><span class="clp-field-lbl">Parent Layer</span><select class="clp-field-sel" id="clp-parent-sel"><option value="">None</option></select></div>'
      + '<div class="clp-field-row"><span class="clp-field-lbl">Mask Layer</span><select class="clp-field-sel" id="clp-mask-sel"><option value="">None</option></select></div>';
// === CLIPITOR — Split Frame, Layer Inspector, Clip Inspector Features
    const fpToggleBtn = clipBox.querySelector("#clp-btn-fp-toggle");
    const fpDrawer = clipBox.querySelector("#clp-fp-drawer");
    const splitFrameBtn = clipBox.querySelector("#clp-btn-split-frame");
    const borderRow = clipBox.querySelector("#clp-border-row");
    const borderChk = clipBox.querySelector("#clp-chk-clipborder");
    const parentSel = layerBox.querySelector("#clp-parent-sel");
    const maskSel = layerBox.querySelector("#clp-mask-sel");

    const findInspectorRoot = () => document.querySelector(".inspector") || document.querySelector("[class*='inspector' i]");

    const findInspectorContainer = () => {
      const insp = findInspectorRoot();
      if (!insp) return null;
      return insp.querySelector(".inspector-content") || insp.querySelector("[class*='content' i]") || insp.querySelector("[class*='body' i]") || insp;
    };

        const ensureInspectorBoxesMounted = () => {
      const container = findInspectorContainer();
      if (!container) return;

      // 1. Mount clipBox right above Name in Inspector Clip
      const inputs = Array.from(container.querySelectorAll("input"));
      const nameInput = inputs.find(inp => (inp.placeholder || "").toLowerCase().includes("name"));
      if (nameInput) {
        let nameRow = nameInput.parentElement;
        while (nameRow && nameRow.parentElement && nameRow.parentElement !== container) {
          nameRow = nameRow.parentElement;
        }
        if (nameRow && nameRow.parentElement === container) {
          if (clipBox.parentElement !== container || clipBox.nextElementSibling !== nameRow) {
            container.insertBefore(clipBox, nameRow);
          }
        }
      }

      // 2. Mount layerBox directly at the bottom of container (never inside Opacity's flex row!)
      if (layerBox.parentElement !== container || container.lastElementChild !== layerBox) {
        container.appendChild(layerBox);
      }
    };

    const getSelectedLayer = () => {
      const sel = getSelectedObjects();
      if (!Array.isArray(sel) || sel.length !== 1) return null;
      const obj = sel[0];
      if (!obj) return null;
      if (obj.classname === "Layer") return obj;
      if (obj.classname === "Frame" && obj.parent && obj.parent.classname === "Layer") return obj.parent;
      return null;
    };

    splitFrameBtn.onpointerdown = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const p = getProject();
      const tl = p && (p.activeTimeline || p.timeline);
      const sel = getSelectedObjects();
      const clip = (Array.isArray(sel) && sel.length === 1 && sel[0] && sel[0].classname === "Clip") ? sel[0] : null;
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
        refreshInspectorBoxes(true);
      }
    };

    maskSel.onchange = (e) => {
      const p = getProject();
      const targetLay = getSelectedLayer();
      if (!targetLay) return;

      const maskUUID = e.target.value || null;
      targetLay._clpMaskUUID = maskUUID;
      try {
        const map = JSON.parse(localStorage.getItem("clp_layer_masks_v1") || "{}");
        if (!maskUUID) delete map[targetLay.uuid];
        else map[targetLay.uuid] = maskUUID;
        localStorage.setItem("clp_layer_masks_v1", JSON.stringify(map));
      } catch (err) {}

      if (window._clpApplyClipMasks) window._clpApplyClipMasks();
      if (p && p.view) p.view.render();
      refreshInspectorBoxes(true);
    };

    const setClipBorderHidden = (hide) => {
      const p = getProject();
      const sel = getSelectedObjects();
      const clip = (Array.isArray(sel) && sel.length === 1 && sel[0] && sel[0].classname === "Clip") ? sel[0] : null;
      if (!p || !clip) return;
      clip._hideBorder = Boolean(hide);
      borderChk.checked = clip._hideBorder;
      if (p.view) p.view.render();
    };

    borderChk.onchange = (e) => setClipBorderHidden(e.target.checked);
    borderRow.onpointerdown = (e) => {
      if (e.target === borderChk) return;
      e.preventDefault();
      e.stopPropagation();
      setClipBorderHidden(!borderChk.checked);
    };

    let lastStateKey = "";
    let lastClipUuid = "";

    const refreshInspectorBoxes = (force) => {
      const p = getProject();
      if (!p || p.playing) return;

      ensureInspectorBoxesMounted();
      const sel = getSelectedObjects();
      const tl = p.activeTimeline || p.timeline;
      const clip = (Array.isArray(sel) && sel.length === 1 && sel[0] && sel[0].classname === "Clip") ? sel[0] : null;
      const selectedLay = getSelectedLayer();

      const layers = ((tl && tl.layers) || new Array()).filter(l => l && l.name !== "WickDreamsAddon" && l.name !== "WickedFlash" && l.name !== "Clipitor");
      const laySig = layers.map(l => l.uuid + ":" + l.name).join(",");

      if (selectedLay) {
        layerBox.classList.add("is-visible");
        if (selectedLay._clpMaskUUID === undefined) {
          try {
            const map = JSON.parse(localStorage.getItem("clp_layer_masks_v1") || "{}");
            if (map[selectedLay.uuid]) selectedLay._clpMaskUUID = map[selectedLay.uuid];
          } catch (err) {}
        }
        const curParent = selectedLay._clpParentUUID || "";
        const curMask = selectedLay._clpMaskUUID || "";
        const layerKey = "L|" + selectedLay.uuid + "|" + curParent + "|" + curMask + "|" + laySig;
        if (force || layerKey !== window._clpLastLayerKey) {
          window._clpLastLayerKey = layerKey;
          const otherLayersHtml = '<option value="">None</option>'
            + layers.filter(l => l.uuid !== selectedLay.uuid).map(l => '<option value="' + l.uuid + '">' + (l.name || "Layer") + '</option>').join("");
          parentSel.innerHTML = otherLayersHtml;
          parentSel.value = curParent;
          maskSel.innerHTML = otherLayersHtml;
          maskSel.value = curMask;
        }
      } else {
        layerBox.classList.remove("is-visible");
        window._clpLastLayerKey = "";
      }

      if (!clip) {
        clipBox.classList.remove("is-visible");
        fpDrawer.innerHTML = "";
        lastStateKey = "none";
        lastClipUuid = "";
        return;
      }

      if (clip.uuid !== lastClipUuid) {
        fpDrawer.innerHTML = "";
        lastClipUuid = clip.uuid;
      }

      borderChk.checked = Boolean(clip._hideBorder);

      const key = "C|" + clip.uuid + "|" + clip.animationType + "|" + clip.singleFrameNumber + "|" + st.fpOpen;
      if (force || key !== lastStateKey) {
        lastStateKey = key;

        if (st.fpOpen) {
          fpDrawer.innerHTML = "";
          const thumbs = getClipFrameSVGs(clip);

          thumbs.forEach(item => {
            const row = document.createElement("button");
            row.type = "button";
            const activeIdx = clip.animationType === "single" ? clip.singleFrameNumber : -1;
            row.className = "wick-button frameButton" + (activeIdx === item.index ? " frameButton-active" : "");
            row.innerHTML = '<div class="frameButton-image"><img src="' + item.image + '" alt=""/></div><span class="frameButton-text">' + item.index + '</span>';
            row.onpointerdown = (e) => {
              e.preventDefault();
              e.stopPropagation();
              const frame = clip.parentFrame;
              const layer = resolveClipLayer(clip, tl);
              const pos = p && p.activeTimeline && p.activeTimeline.playheadPosition;
              const idx = frame && frame.clips ? frame.clips.indexOf(clip) : 0;
              let target = clip;

              if (frame && frame.cut && pos && frame.start < pos) {
                frame.cut();
                const rf = (layer && layer.frames && layer.frames.find(f => f.start === pos)) || (layer && layer.activeFrame);
                target = (rf && rf.clips && (rf.clips[idx] || rf.clips[0])) || clip;
                p.selection.clear();
                p.selection.select(target);
              }

              target.animationType = "single";
              target.singleFrameNumber = item.index;
              if (p && p.view) p.view.render();
              if (p && p.guiElement) p.guiElement.draw();
              refreshInspectorBoxes(true);
            };
            fpDrawer.appendChild(row);
          });

          if (clip.animationType !== "single") {
            const dis = document.createElement("div");
            dis.className = "wick-frame-picker-disabled";
            dis.textContent = 'Requires Animation set to "Single Frame"';
            fpDrawer.appendChild(dis);
          }
        }
      }

      clipBox.classList.add("is-visible");
    };

    fpToggleBtn.onpointerdown = (e) => {
      e.preventDefault();
      e.stopPropagation();
      st.fpOpen = !st.fpOpen;
      localStorage.setItem("clp_fp_open", String(st.fpOpen));
    fpDrawer.classList.toggle("is-open", st.fpOpen);
    if (st.fpOpen) refreshInspectorBoxes(true);
    };
    window._clpRefreshInspector = refreshInspectorBoxes;
    const inspTarget = document.querySelector(".inspector") || document.querySelector("[class*='inspector' i]") || document.body;
    const obs = new MutationObserver(() => {
    obs.disconnect();
    refreshInspectorBoxes(false);
    obs.observe(inspTarget, { childList: true, subtree: true });
    });
    window._clpInspObserver = obs;
    refreshInspectorBoxes(true);
    obs.observe(inspTarget, { childList: true, subtree: true });
    window.addEventListener("pointerup", () => refreshInspectorBoxes(false), true);
    };
// === CLIPITOR — Layer Parenting 
  const getSavedParents = () => {
    try {
      return JSON.parse(localStorage.getItem("clp_layer_parents_v2") || "{}");
    } catch (e) { return {}; }
  };

  const setSavedParent = (childUUID, data) => {
    const map = getSavedParents();
    if (!data) delete map[childUUID];
    else map[childUUID] = data;
    localStorage.setItem("clp_layer_parents_v2", JSON.stringify(map));
  };

  const getLayerFrame = (layer, pos) => {
    if (!layer || !Array.isArray(layer.frames)) return null;
    return layer.frames.find(f => f && pos >= f.start && pos <= f.end) || null;
  };

  const getLayerClip = (layer, pos) => {
    const fr = getLayerFrame(layer, pos);
    return (fr && Array.isArray(fr.clips) && fr.clips[0]) || null;
  };

  const computeLocalRig = (pClip, cClip) => {
    const dx = (cClip.x || 0) - (pClip.x || 0);
    const dy = (cClip.y || 0) - (pClip.y || 0);
    const pRotRad = ((pClip.rotation || 0) * Math.PI) / 180;
    const cos = Math.cos(-pRotRad);
    const sin = Math.sin(-pRotRad);
    const psx = (pClip.scaleX && Math.abs(pClip.scaleX) > 0.0001) ? pClip.scaleX : 1;
    const psy = (pClip.scaleY && Math.abs(pClip.scaleY) > 0.0001) ? pClip.scaleY : 1;
    return {
      lx: (dx * cos - dy * sin) / psx,
      ly: (dx * sin + dy * cos) / psy,
      lRot: (cClip.rotation || 0) - (pClip.rotation || 0),
      lSx: (cClip.scaleX || 1) / psx,
      lSy: (cClip.scaleY || 1) / psy
    };
  };

  const getInterpolatedChildRig = (childLay, cFrame, pos) => {
    const baseRig = (cFrame && cFrame._clpRig) || childLay._clpRig;
    const tweens = (cFrame && Array.isArray(cFrame.tweens)) ? cFrame.tweens.slice().sort((a, b) => a.playheadPosition - b.playheadPosition) : new Array();
    if (!tweens.length) return baseRig;

    const localPos = pos - cFrame.start + 1;
    const valid = tweens.filter(tw => tw && tw._clpRig);
    if (!valid.length) return baseRig;

    let prev = valid[0];
    let next = valid[valid.length - 1];
    for (let i = 0; i < valid.length; i++) {
      if (valid[i].playheadPosition <= localPos) prev = valid[i];
      if (valid[i].playheadPosition >= localPos) { next = valid[i]; break; }
    }
    if (prev === next || next.playheadPosition === prev.playheadPosition) return prev._clpRig;

    const t = Math.max(0, Math.min(1, (localPos - prev.playheadPosition) / (next.playheadPosition - prev.playheadPosition)));
    const a = prev._clpRig;
    const b = next._clpRig;
    return {
      lx: a.lx + (b.lx - a.lx) * t,
      ly: a.ly + (b.ly - a.ly) * t,
      lRot: a.lRot + (b.lRot - a.lRot) * t,
      lSx: a.lSx + (b.lSx - a.lSx) * t,
      lSy: a.lSy + (b.lSy - a.lSy) * t
    };
  };

  const hydrateSavedParents = (tl) => {
    if (!tl || !Array.isArray(tl.layers)) return;
    const map = getSavedParents();
    tl.layers.forEach(lay => {
      if (!lay || !lay.uuid || !map[lay.uuid]) return;
      if (lay._clpParentUUID === undefined) {
        lay._clpParentUUID = map[lay.uuid].parentUUID;
        lay._clpRig = map[lay.uuid].rig || null;
      }
      const frameRigs = map[lay.uuid].frameRigs || {};
      if (Array.isArray(lay.frames)) {
        lay.frames.forEach(fr => {
          if (fr && fr.uuid && !fr._clpRig && frameRigs[fr.uuid]) {
            fr._clpRig = frameRigs[fr.uuid];
          }
        });
      }
    });
  };

  const saveLayerRigState = (childLay) => {
    const frameRigs = {};
    if (Array.isArray(childLay.frames)) {
      childLay.frames.forEach(fr => {
        if (fr && fr.uuid && fr._clpRig) frameRigs[fr.uuid] = fr._clpRig;
      });
    }
    setSavedParent(childLay.uuid, {
      parentUUID: childLay._clpParentUUID,
      rig: childLay._clpRig,
      frameRigs
    });
  };

  let lastTimelinePos = -1;

  const syncParentedLayers = (skipRender) => {
    const p = getProject();
    const tl = p && (p.activeTimeline || p.timeline);
    if (!p || !tl || !Array.isArray(tl.layers)) return;
    hydrateSavedParents(tl);

    const pos = tl.playheadPosition || 1;
    const playheadChanged = pos !== lastTimelinePos;
    lastTimelinePos = pos;

    const sel = getSelectedObjects();
    const isPlaying = Boolean(p.playing || p._playing);
    let movedAny = false;

    tl.layers.forEach(childLay => {
      if (!childLay || !childLay._clpParentUUID) return;
      const parentLay = tl.layers.find(l => l && l.uuid === childLay._clpParentUUID);
      const pClip = getLayerClip(parentLay, pos);
      const cFrame = getLayerFrame(childLay, pos);
      const cClip = (cFrame && Array.isArray(cFrame.clips) && cFrame.clips[0]) || null;
      if (!pClip || !cClip) return;

      if (!cFrame._clpRig) {
        cFrame._clpRig = childLay._clpRig ? Object.assign({}, childLay._clpRig) : computeLocalRig(pClip, cClip);
        if (!childLay._clpRig) childLay._clpRig = Object.assign({}, cFrame._clpRig);
        saveLayerRigState(childLay);
      }

      const tweens = (cFrame && Array.isArray(cFrame.tweens)) ? cFrame.tweens : new Array();
      const localPos = pos - cFrame.start + 1;
      const activeTween = tweens.find(tw => tw && tw.playheadPosition === localPos) || null;
      const childSelected = Array.isArray(sel) && sel.includes(cClip) && !sel.includes(pClip);

      // Update ONLY this frame's (or this tween diamond's) rig when user drags/poses child
      if (!isPlaying && childSelected && !playheadChanged) {
        const nextRig = computeLocalRig(pClip, cClip);
        if (activeTween) {
          activeTween._clpRig = nextRig;
        } else {
          const r = cFrame._clpRig;
          if (
            Math.abs(nextRig.lx - r.lx) > 0.01 ||
            Math.abs(nextRig.ly - r.ly) > 0.01 ||
            Math.abs(nextRig.lRot - r.lRot) > 0.05 ||
            Math.abs(nextRig.lSx - r.lSx) > 0.002 ||
            Math.abs(nextRig.lSy - r.lSy) > 0.002
          ) {
            cFrame._clpRig = nextRig;
            saveLayerRigState(childLay);
          }
        }
        return;
      }

      if (activeTween && !activeTween._clpRig) {
        activeTween._clpRig = computeLocalRig(pClip, cClip);
      }

      const r = getInterpolatedChildRig(childLay, cFrame, pos);
      if (!r) return;

      const psx = (pClip.scaleX && Math.abs(pClip.scaleX) > 0.0001) ? pClip.scaleX : 1;
      const psy = (pClip.scaleY && Math.abs(pClip.scaleY) > 0.0001) ? pClip.scaleY : 1;
      const sx = r.lx * psx;
      const sy = r.ly * psy;
      const pRotRad = ((pClip.rotation || 0) * Math.PI) / 180;
      const cos = Math.cos(pRotRad);
      const sin = Math.sin(pRotRad);

      const targetX = (pClip.x || 0) + (sx * cos - sy * sin);
      const targetY = (pClip.y || 0) + (sx * sin + sy * cos);
      const targetRot = (pClip.rotation || 0) + r.lRot;
      const targetSx = r.lSx * psx;
      const targetSy = r.lSy * psy;

      if (
        Math.abs((cClip.x || 0) - targetX) > 0.01 ||
        Math.abs((cClip.y || 0) - targetY) > 0.01 ||
        Math.abs((cClip.rotation || 0) - targetRot) > 0.05 ||
        Math.abs((cClip.scaleX || 1) - targetSx) > 0.002 ||
        Math.abs((cClip.scaleY || 1) - targetSy) > 0.002
      ) {
        cClip.x = targetX;
        cClip.y = targetY;
        cClip.rotation = targetRot;
        cClip.scaleX = targetSx;
        cClip.scaleY = targetSy;
        movedAny = true;
      }
    });

    if (!skipRender && movedAny && p.view && p.view.render) p.view.render();
  };
// === CLIPITOR — PART 3B: Playback Hook & Top-Level Boot ===
  const startLayerParenting = () => {
    if (window.Wick && Wick.Timeline && Wick.Timeline.prototype.applyTweens && !Wick.Timeline.prototype._clpTweenHook) {
      Wick.Timeline.prototype._clpTweenHook = true;
      const origApplyTweens = Wick.Timeline.prototype.applyTweens;
      Wick.Timeline.prototype.applyTweens = function () {
        const res = origApplyTweens.apply(this, arguments);
        syncParentedLayers(true);
        return res;
      };
    }

    if (window.Wick && Wick.View && Wick.View.Project && Wick.View.Project.prototype.render && !Wick.View.Project.prototype._clpSyncRender) {
      Wick.View.Project.prototype._clpSyncRender = true;
      const origProjRender = Wick.View.Project.prototype.render;
      Wick.View.Project.prototype.render = function () {
        syncParentedLayers(true);
        return origProjRender.apply(this, arguments);
      };
    }

    const tick = () => {
      syncParentedLayers(false);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);

    document.addEventListener("change", (e) => {
      if (!e.target || e.target.id !== "clp-parent-sel") return;
      const p = getProject();
      const tl = p && (p.activeTimeline || p.timeline);
      const sel = getSelectedObjects();
      const selObj = (Array.isArray(sel) && sel.length === 1) ? sel[0] : null;
      const childLay = selObj
        ? (selObj.classname === "Layer" ? selObj : (selObj.classname === "Frame" ? selObj.parent : resolveClipLayer(selObj, tl)))
        : null;
      if (!childLay || !tl) return;

      const targetParentUUID = e.target.value;
      if (!targetParentUUID) {
        childLay._clpParentUUID = null;
        childLay._clpRig = null;
        setSavedParent(childLay.uuid, null);
      } else {
        childLay._clpParentUUID = targetParentUUID;
        const parentLay = (tl.layers || new Array()).find(l => l && l.uuid === targetParentUUID);
        const pos = tl.playheadPosition || 1;
        const pClip = getLayerClip(parentLay, pos);
        const cClip = getLayerClip(childLay, pos);
        childLay._clpRig = (pClip && cClip) ? computeLocalRig(pClip, cClip) : null;
        setSavedParent(childLay.uuid, { parentUUID: targetParentUUID, rig: childLay._clpRig });
      }
      if (window._clpRefreshInspector) window._clpRefreshInspector(true);
    }, true);
  };

  const initAddon = () => {
    const p = getProject();
    if (!window.Wick || !p) return false;

    try {
      p.root.timeline.layers.filter(l => l && (l.name === "WickDreamsAddon" || l.name === "WickedFlash" || l.name === "Clipitor")).forEach(l => {
        l.locked = false;
        l.hidden = false;
        l.remove();
      });
    } catch (e) {}

    if (!window._clipitorBooted) {
      window._clipitorBooted = true;
      startAudioScrubbing();
      startLayerParenting();
      startFramePickerUI();
    }
    return true;
  };

  if (!initAddon()) {
    const boot = setInterval(() => { if (initAddon()) clearInterval(boot); }, 50);
  }
})(typeof this !== "undefined" ? this : null);


// === CLIPITOR — Per-Clip Border Hider & Live Vector Clip Masking 
(() => {
  const applyPerClipBorders = () => {
    const p = window.project;
    const paper = p && p.view && p.view.paper && p.view.paper.project;
    if (!paper || !Array.isArray(paper.layers)) return;

    const hiddenMap = {};
    if (window.Wick && Wick.ObjectCache && Wick.ObjectCache.getAllObjects) {
      Wick.ObjectCache.getAllObjects().forEach(o => {
        if (o && o.classname === "Clip" && o._hideBorder) {
          hiddenMap["clip_border_" + o.uuid] = true;
        }
      });
    }

    const guiLayer = paper.layers.find(l => l && l.name === "wick_project_gui");
    if (guiLayer && Array.isArray(guiLayer.children)) {
      guiLayer.children.forEach(grp => {
        const wt = grp && grp.data && grp.data.wickType;
        if (typeof wt === "string" && wt.indexOf("clip_border_") === 0) {
          const hide = Boolean(hiddenMap[wt]);
          grp.visible = !hide;
          grp.opacity = hide ? 0 : 1;
        }
      });
    }
  };

  const collectBakedMaskPaths = (maskLay, pos, outList) => {
    if (!maskLay || !Array.isArray(maskLay.frames)) return;
    const fr = maskLay.frames.find(f => f && pos >= f.start && pos <= f.end);
    if (!fr) return;

    const walkPaper = (node) => {
      if (!node) return;
      if (node.className === "Path" || node.className === "CompoundPath") {
        if (node.segments && node.segments.length >= 3) {
          const clone = node.clone({ insert: false });
          clone.closed = true;
          clone.applyMatrix = true;
          clone.transform(node.globalMatrix);
          outList.push(clone);
        } else if (Array.isArray(node.children)) {
          node.children.forEach(walkPaper);
        }
      } else if (Array.isArray(node.children)) {
        node.children.forEach(walkPaper);
      }
    };

    if (Array.isArray(fr.clips) && fr.clips.length) {
      fr.clips.forEach(c => { if (c && c.view && c.view.group) walkPaper(c.view.group); });
    }
    if (Array.isArray(fr.paths) && fr.paths.length) {
      fr.paths.forEach(pt => { if (pt && pt.view && pt.view.item) walkPaper(pt.view.item); });
    }
  };

  const applyClipMasks = () => {
    const p = window.project;
    const tl = p && (p.activeTimeline || p.timeline);
    const paper = p && p.view && p.view.paper;
    if (!tl || !Array.isArray(tl.layers) || !paper) return;

    let maskMap = {};
    try { maskMap = JSON.parse(localStorage.getItem("clp_layer_masks_v1") || "{}"); } catch (e) {}

    const pos = tl.playheadPosition || 1;

    tl.layers.forEach(lay => {
      if (!lay) return;
      if (lay._clpMaskUUID === undefined && maskMap[lay.uuid]) {
        lay._clpMaskUUID = maskMap[lay.uuid];
      }

      const fr = Array.isArray(lay.frames) ? lay.frames.find(f => f && pos >= f.start && pos <= f.end) : null;
      const targetClip = (fr && Array.isArray(fr.clips) && fr.clips[0]) || null;
      const tGroup = targetClip && targetClip.view && targetClip.view.group;
      if (!tGroup) return;

      if (Array.isArray(tGroup.children)) {
        tGroup.children.slice().forEach(ch => {
          if (ch && ch._clpIsMaskNode) {
            try { ch.remove(); } catch (e) {}
          }
        });
      }

      if (!lay._clpMaskUUID) {
        tGroup.clipped = false;
        return;
      }

      const maskLay = tl.layers.find(l => l && l.uuid === lay._clpMaskUUID);
      const worldPaths = new Array();
      collectBakedMaskPaths(maskLay, pos, worldPaths);

      if (!worldPaths.length) {
        tGroup.clipped = false;
        return;
      }

      let unified = worldPaths[0];
      for (let i = 1; i < worldPaths.length; i++) {
        if (unified.unite) {
          const merged = unified.unite(worldPaths[i], { insert: false });
          if (merged) unified = merged;
        }
      }

      const invTarget = tGroup.globalMatrix.inverted();
      unified.applyMatrix = true;
      unified.transform(invTarget);
      unified.clipMask = true;
      unified._clpIsMaskNode = true;

      tGroup.insertChild(0, unified);
      tGroup.clipped = true;
    });
  };

  window._clpApplyClipMasks = applyClipMasks;

  if (window.Wick && Wick.View && Wick.View.Project && Wick.View.Project.prototype.render && !Wick.View.Project.prototype._clpCombinedHook) {
    Wick.View.Project.prototype._clpCombinedHook = true;
    const origProjRender = Wick.View.Project.prototype.render;
    Wick.View.Project.prototype.render = function () {
      const res = origProjRender.apply(this, arguments);
      applyPerClipBorders();
      applyClipMasks();
      return res;
    };
  }

  if (window._clpBorderInterval) clearInterval(window._clpBorderInterval);
  window._clpBorderInterval = setInterval(() => {
    applyPerClipBorders();
    applyClipMasks();
  }, 40);
})();
  // === CLIPITOR — PART 5A: Frame Picker Helpers ===
  const initFramePickerSection = () => {
    let isExpanded = true;
    let activeClip = null;
    let lastLayerId = null;
    let lastAnimType = null;

    const getClipThumbs = (clip) => {
      if (!clip || !clip.timeline || !clip.timeline.layers) return [];
      const layers = clip.timeline.layers.filter(l => !l.hidden).slice().reverse();
      const marks = {};
      layers.forEach(l => (l.frames || []).forEach(f => {
        marks[f.start] = f.name || "";
      }));
      const indices = Object.keys(marks).map(Number).sort((a, b) => a - b);
      if (!indices.length) indices.push(1);

      const origPos = clip.timeline.playheadPosition;
      const results = [];
      indices.forEach(idx => {
        try {
          clip.timeline.playheadPosition = idx;
          if (clip.view && clip.view.render) clip.view.render();
        } catch (e) {}

        let svg = "", bounds = null;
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
        const pad = 6;
        const vb = bounds
          ? `${bounds.x - pad} ${bounds.y - pad} ${bounds.width + pad * 2} ${bounds.height + pad * 2}`
          : "-50 -50 100 100";
        const raw = `<svg version="1.1" xmlns="http://w3.org" viewBox="${vb}">${svg}</svg>`;
        results.push({
          index: idx,
          label: marks[idx] ? `${idx} - ${marks[idx]}` : `${idx}`,
          image: "data:image/svg+xml;base64," + window.btoa(unescape(encodeURIComponent(raw)))
        });
      });

      try {
        clip.timeline.playheadPosition = origPos;
        if (clip.view && clip.view.render) clip.view.render();
      } catch (e) {}

      return results;
    };

    const applyPickedFrame = (proj, clip, frameIdx) => {
      const tl = proj.activeTimeline || proj.timeline;
      const fr = clip.parentFrame;
      const lay = clip.parentLayer || (fr && fr.parent) || (tl && tl.activeLayer);
      const pos = tl && tl.playheadPosition;
      const idx = fr && fr.clips ? fr.clips.indexOf(clip) : 0;
      let target = clip;

      if (fr && fr.cut && pos && fr.start < pos && pos <= fr.end) {
        fr.cut();
        const rightFrame = lay && lay.frames && lay.frames.find(f => f.start === pos);
        target = (rightFrame && rightFrame.clips && (rightFrame.clips[idx] || rightFrame.clips[0])) || clip;
        if (proj.selection) {
          proj.selection.clear();
          proj.selection.select(target);
        }
      }
      target.animationType = "single";
      target.singleFrameNumber = frameIdx;
      activeClip = target;
      if (proj.view && proj.view.render) proj.view.render();
    };
    // === CLIPITOR — PART 5B: Persistent Frame Picker Section UI ===
    const updateFramePickerSection = () => {
      const proj = resolveProject();
      if (!proj || proj.playing) return;

      const tl = proj.activeTimeline || proj.timeline;
      const curLayer = tl && tl.activeLayer;
      const curFrame = tl && tl.activeFrame;
      const sel = (proj.selection && proj.selection.getSelectedObjects && proj.selection.getSelectedObjects()) || [];
      const selectedClip = sel.length === 1 && sel[0] && sel[0].classname === "Clip" ? sel[0] : null;

      Array.from(document.querySelectorAll("button")).forEach(b => {
        if (b.textContent && b.textContent.trim() === "Toggle Frame Picker") b.remove();
      });

      if (selectedClip) {
        if (!activeClip || activeClip.uuid !== selectedClip.uuid) {
          activeClip = selectedClip;
          lastLayerId = curLayer && curLayer.uuid;
          lastAnimType = selectedClip.animationType;
          isExpanded = selectedClip.animationType === "single";
        }
      } else if (sel.length > 0 || (curLayer && lastLayerId && curLayer.uuid !== lastLayerId)) {
        activeClip = null;
        lastLayerId = null;
      } else if (activeClip) {
        const frameClips = (curFrame && curFrame.clips) || [];
        if (frameClips.length > 0) {
          const sameClip = frameClips.find(c => c.uuid === activeClip.uuid) || frameClips[0];
          activeClip = sameClip;
          if (proj.selection && sel.length === 0) {
            proj.selection.select(sameClip);
          }
        } else {
          activeClip = null;
          lastLayerId = null;
        }
      }

      const clip = activeClip;
      if (!clip) return;

      if (clip.animationType !== lastAnimType) {
        lastAnimType = clip.animationType;
        isExpanded = clip.animationType === "single";
      }

      const animLabel = Array.from(document.querySelectorAll("*")).find(el =>
        el.children.length === 0 && el.textContent && el.textContent.trim() === "Animation Type"
      );
      if (!animLabel) return;

      const animRow = animLabel.closest(".inspector-item") || animLabel.parentElement;
      if (!animRow || !animRow.parentElement) return;

      let section = document.getElementById("clp-frame-picker-section");
      if (!section) {
        section = document.createElement("div");
        section.id = "clp-frame-picker-section";
        section.style.cssText = "display:flex;flex-direction:column;margin:6px 0 8px 0;user-select:none;";
        animRow.parentElement.insertBefore(section, animRow.nextSibling);
      }

      const isSingle = clip.animationType === "single";
      const showList = isSingle && isExpanded;

      const renderKey = `${clip.uuid}_${clip.animationType}_${clip.singleFrameNumber}_${showList}`;
      if (section.dataset.renderKey === renderKey) return;
      section.dataset.renderKey = renderKey;

      section.innerHTML = "";

      const header = document.createElement("div");
      header.style.cssText = `display:flex;align-items:center;justify-content:space-between;padding:4px 2px 6px 2px;font-size:13px;font-weight:700;color:#e5e5e5;opacity:${isSingle ? "1" : "0.4"};cursor:${isSingle ? "pointer" : "not-allowed"};`;
      header.innerHTML = `<span>Frame Picker</span><span style="font-size:13px;color:#bbb;">${showList ? "⌄" : "›"}</span>`;
      header.onclick = () => {
        if (!isSingle) return;
        isExpanded = !isExpanded;
        section.dataset.renderKey = "";
        updateFramePickerSection();
      };
      section.appendChild(header);

      if (!showList) return;

      const listBox = document.createElement("div");
      listBox.style.cssText = "display:flex;flex-direction:column;gap:6px;padding:6px;background:#2b2b2b;border:1px solid #3d3d3d;border-radius:4px;max-height:220px;overflow-y:auto;";

      const thumbs = getClipThumbs(clip);
      thumbs.forEach(t => {
        const active = Number(clip.singleFrameNumber) === Number(t.index);
        const item = document.createElement("div");
        item.style.cssText = `display:flex;align-items:center;gap:8px;padding:4px 6px;background:#3a3a3a;border-radius:3px;cursor:pointer;border:2px solid ${active ? "#1e90ff" : "transparent"};`;
        item.innerHTML = `<img src="${t.image}" alt="" style="width:42px;height:42px;object-fit:contain;background:#4a4a4a;border-radius:2px;flex-shrink:0;"/><span style="font-size:12.5px;font-weight:700;color:#fff;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${t.label}</span>`;
        item.onclick = () => {
          applyPickedFrame(proj, clip, t.index);
          section.dataset.renderKey = "";
          updateFramePickerSection();
        };
        listBox.appendChild(item);
      });

      section.appendChild(listBox);
    };

    setInterval(updateFramePickerSection, 250);
  };
  initFramePickerSection();

  // === CLIPITOR — PART 6A: Plugin Storage & .wickobj / .js Extractor ===
  const startPluginManager = () => {
    const STORAGE_KEY = "clp_saved_plugins_v1";
    const loadPlugins = () => {
      try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]"); } catch (e) { return []; }
    };
    const savePlugins = (list) => {
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(list)); } catch (e) {}
    };

    const resolveProject = () => {
      if (window.project) return window.project;
      if (window.Wick && window.Wick.ObjectCache && window.Wick.ObjectCache.getAllObjects) {
        const list = window.Wick.ObjectCache.getAllObjects().filter(o => o && o.classname === "Project");
        if (list.length) return (window.project = list[list.length - 1]);
      }
      return null;
    };

    const runPluginCode = (name, code) => {
      try {
        const proj = resolveProject();
        window.project = proj;
        const mockClip = {
          project: proj,
          parent: proj && proj.activeFrame,
          x: -99999,
          y: -99999,
          opacity: 0,
          remove: () => {}
        };
        (new Function("project", code)).call(mockClip, proj);
        console.log("[Cliptor Plugin] Activated:", name);
      } catch (err) {
        console.error("[Cliptor Plugin] Error in " + name + ":", err);
        alert("Plugin error in " + name + ": " + err.message);
      }
    };

    loadPlugins().forEach(pl => {
      if (pl.enabled !== false && pl.code) runPluginCode(pl.name, pl.code);
    });

    const fileInput = document.createElement("input");
    fileInput.type = "file";
    fileInput.style.display = "none";
    document.body.appendChild(fileInput);

    const extractWickobjFallback = async (file) => {
      const parseWickobjJson = (text) => {
        const data = JSON.parse(text);
        const scripts = (data.object && data.object.scripts) || data.scripts || [];
        const joined = scripts.map(s => s.src || s.code || "").join("\n\n");
        if (joined.trim()) return joined;
        const match = JSON.stringify(data).match(/"src"\s*:\s*"((?:[^"\\]|\\.)*)"/);
        if (match) return JSON.parse('"' + match[1] + '"');
        return "";
      };

      const rawText = await file.text();
      if (rawText.trim().startsWith("{")) {
        const code = parseWickobjJson(rawText);
        if (code.trim()) return code;
      }

      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      const ZipLib = window.JSZip || (window.Wick && window.Wick.JSZip);
      if (ZipLib) {
        const zip = await ZipLib.loadAsync(buf);
        const jsonEntry = zip.file("wickobj.json") || Object.values(zip.files).find(f => f.name.endsWith(".json"));
        if (jsonEntry) {
          const code = parseWickobjJson(await jsonEntry.async("string"));
          if (code.trim()) return code;
        }
      }
      if (typeof DecompressionStream !== "undefined") {
        let p = 0;
        while (p + 30 < bytes.length) {
          if (bytes[p] === 0x50 && bytes[p+1] === 0x4b && bytes[p+2] === 0x03 && bytes[p+3] === 0x04) {
            const method = bytes[p+8] | (bytes[p+9] << 8);
            const compSize = (bytes[p+18] | (bytes[p+19] << 8) | (bytes[p+20] << 16) | (bytes[p+21] << 24)) >>> 0;
            const nameLen = bytes[p+26] | (bytes[p+27] << 8);
            const extraLen = bytes[p+28] | (bytes[p+29] << 8);
            const name = new TextDecoder().decode(bytes.slice(p + 30, p + 30 + nameLen));
            const dataStart = p + 30 + nameLen + extraLen;
            const compData = bytes.slice(dataStart, dataStart + compSize);
            if (name.endsWith(".json")) {
              let text = "";
              if (method === 0) text = new TextDecoder().decode(compData);
              else if (method === 8) {
                const ds = new DecompressionStream("deflate-raw");
                const writer = ds.writable.getWriter();
                writer.write(compData);
                writer.close();
                text = await new Response(ds.readable).text();
              }
              if (text) {
                const code = parseWickobjJson(text);
                if (code.trim()) return code;
              }
            }
            p = dataStart + compSize;
          } else { p++; }
        }
      }
      throw new Error("Could not read scripts from .wickobj file.");
    };

    let onPluginImported = null;
    fileInput.onchange = async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      fileInput.value = "";
      try {
        const extractedCode = file.name.toLowerCase().endsWith(".wickobj")
          ? await extractWickobjFallback(file)
          : await file.text();
        if (!extractedCode || !extractedCode.trim()) throw new Error("No runnable script found in file.");

        const plugins = loadPlugins();
        const existingIdx = plugins.findIndex(p => p.name === file.name);
        const entry = { name: file.name, code: extractedCode, enabled: true };
        if (existingIdx >= 0) plugins[existingIdx] = entry;
        else plugins.push(entry);
        savePlugins(plugins);
        runPluginCode(file.name, extractedCode);
        if (onPluginImported) onPluginImported();
      } catch (err) {
        alert("Failed to import plugin: " + err.message);
      }
    };

    // === CLIPITOR — PART 6B: Builtin Library "Plugins" Tab & Cards ===
    const mountBuiltinLibraryTab = () => {
      const allEls = Array.from(document.querySelectorAll("*"));
      const clipsTab = allEls.find(el =>
        el.children.length === 0 && el.textContent && el.textContent.trim() === "Clips" &&
        el.parentElement && Array.from(el.parentElement.children).some(sib => sib.textContent && sib.textContent.trim() === "Sounds")
      );
      if (!clipsTab || document.getElementById("clp-builtin-plugins-tab")) return;

      const tabBar = clipsTab.parentElement;
      const soundsTab = Array.from(tabBar.children).find(sib => sib.textContent && sib.textContent.trim() === "Sounds");
      const gridContainer = tabBar.nextElementSibling;
      if (!gridContainer) return;

      const pluginsTab = soundsTab.cloneNode(true);
      pluginsTab.id = "clp-builtin-plugins-tab";
      pluginsTab.textContent = "Plugins";
      pluginsTab.style.cursor = "pointer";
      pluginsTab.style.marginLeft = "0px";
      tabBar.appendChild(pluginsTab);

      const pluginsGrid = document.createElement("div");
      pluginsGrid.id = "clp-builtin-plugins-grid";
      pluginsGrid.style.cssText = "display:none;grid-template-columns:repeat(3,1fr);gap:14px;padding-top:4px;max-height:310px;overflow-y:auto;";
      gridContainer.parentElement.insertBefore(pluginsGrid, gridContainer.nextSibling);

      const renderPluginsGrid = () => {
        const plugins = loadPlugins();
        pluginsGrid.innerHTML = "";

        const importCard = document.createElement("div");
        importCard.style.cssText = "display:flex;flex-direction:column;gap:5px;";
        importCard.innerHTML = `
          <div style="font-size:12.5px;color:#e5e5e5;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">Import Addon</div>
          <div style="width:100%;height:74px;background:#ffffff;border-radius:2px;display:flex;flex-direction:column;align-items:center;justify-content:center;color:#222;cursor:pointer;">
            <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#222" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12h14"/></svg>
            <span style="font-size:11px;font-weight:700;margin-top:2px;">.js / .wickobj</span>
          </div>
          <button type="button" style="width:100%;height:26px;background:#ff9900;color:#fff;font-weight:600;border:none;border-radius:2px;font-size:12.5px;cursor:pointer;">Import Plugin</button>
        `;
        importCard.querySelector("div:nth-child(2)").onclick = () => fileInput.click();
        importCard.querySelector("button").onclick = () => fileInput.click();
        pluginsGrid.appendChild(importCard);

        plugins.forEach((pl, idx) => {
          const card = document.createElement("div");
          card.style.cssText = "display:flex;flex-direction:column;gap:5px;";
          card.innerHTML = `
            <div style="display:flex;align-items:center;justify-content:space-between;font-size:12.5px;color:#e5e5e5;">
              <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:110px;" title="${pl.name}">${pl.name}</span>
              <span class="clp-pl-del" style="color:#ff6b6b;font-weight:700;cursor:pointer;padding:0 3px;">×</span>
            </div>
            <div style="width:100%;height:74px;background:#ffffff;border-radius:2px;display:flex;flex-direction:column;align-items:center;justify-content:center;color:#222;">
              <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#222" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>
              <label style="display:flex;align-items:center;gap:4px;font-size:11px;font-weight:700;color:#333;margin-top:4px;cursor:pointer;">
                <input type="checkbox" ${pl.enabled !== false ? "checked" : ""} style="accent-color:#4caf50;margin:0;cursor:pointer;"/>
                Auto-Load
              </label>
            </div>
            <button type="button" class="clp-pl-run" style="width:100%;height:26px;background:#ff9900;color:#fff;font-weight:600;border:none;border-radius:2px;font-size:12.5px;cursor:pointer;">Inject Now</button>
          `;
          card.querySelector("input").onchange = (ev) => {
            const all = loadPlugins();
            all[idx].enabled = ev.target.checked;
            savePlugins(all);
          };
          card.querySelector(".clp-pl-run").onclick = () => runPluginCode(pl.name, pl.code);
          card.querySelector(".clp-pl-del").onclick = () => {
            const all = loadPlugins();
            all.splice(idx, 1);
            savePlugins(all);
            renderPluginsGrid();
          };
          pluginsGrid.appendChild(card);
        });
      };

      onPluginImported = renderPluginsGrid;

      let pluginsActive = false;
      const syncTabStyles = () => {
        if (pluginsActive) {
          gridContainer.style.display = "none";
          pluginsGrid.style.display = "grid";
          [clipsTab, soundsTab].forEach(t => { t.style.borderBottom = "2px solid transparent"; t.style.opacity = "0.75"; });
          pluginsTab.style.borderBottom = "2px solid #ff9900";
          pluginsTab.style.opacity = "1";
        } else {
          pluginsGrid.style.display = "none";
          gridContainer.style.display = "";
          pluginsTab.style.borderBottom = "2px solid transparent";
          pluginsTab.style.opacity = "0.75";
          [clipsTab, soundsTab].forEach(t => { t.style.borderBottom = ""; t.style.opacity = "1"; });
        }
      };

      pluginsTab.addEventListener("click", (e) => { e.stopPropagation(); pluginsActive = true; syncTabStyles(); renderPluginsGrid(); }, true);
      [clipsTab, soundsTab].forEach(t => t.addEventListener("click", () => { pluginsActive = false; syncTabStyles(); }, true));
    };

    setInterval(mountBuiltinLibraryTab, 400);
    mountBuiltinLibraryTab();
  };
  startPluginManager();
