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
  // === CLIPITOR — PART 2A: Frame Picker & Clip Border Helpers ===
  const initClipInspectorTools = () => {
    let hideBorders = localStorage.getItem("clp_hide_clip_borders") === "true";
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

    const applyBorderVisibility = (proj) => {
      if (!proj || !proj.activeTimeline || !proj.activeTimeline.layers) return;
      proj.activeTimeline.layers.forEach(l => {
        const f = l.activeFrame;
        if (!f || !f.clips) return;
        f.clips.forEach(c => {
          if (c.view && c.view.group && c.view.group.children) {
            c.view.group.children.forEach(ch => {
              if (ch && ch.strokeColor && ch.dashArray && ch.dashArray.length > 0) {
                ch.visible = !hideBorders;
              }
            });
          }
        });
      });
    };
        // === CLIPITOR — PART 2B: Clip Inspector UI & Persistent Frame Picker ===
    setInterval(() => {
      const proj = window.project || (window.Wick && window.Wick.ObjectCache && window.Wick.ObjectCache.getAllObjects().find(o => o && o.classname === "Project"));
      if (!proj) return;
      applyBorderVisibility(proj);
      if (proj.playing) return;

      const tl = proj.activeTimeline || proj.timeline;
      const curLayer = tl && tl.activeLayer;
      const curFrame = tl && tl.activeFrame;
      const sel = (proj.selection && proj.selection.getSelectedObjects && proj.selection.getSelectedObjects()) || [];
      const selectedClip = sel.length === 1 && sel[0] && sel[0].classname === "Clip" ? sel[0] : null;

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
          if (proj.selection && sel.length === 0) proj.selection.select(sameClip);
        } else {
          activeClip = null;
          lastLayerId = null;
        }
      }

      const clip = activeClip;
      const existingBar = document.getElementById("clp-clip-extra-btns");
      const existingSection = document.getElementById("clp-frame-picker-section");

      if (!clip) {
        if (existingBar) existingBar.remove();
        if (existingSection) existingSection.remove();
        return;
      }

      if (clip.animationType !== lastAnimType) {
        lastAnimType = clip.animationType;
        isExpanded = clip.animationType === "single";
      }

      const inspectorBody = document.querySelector(".inspector-body") || document.querySelector(".inspector-content");
      if (inspectorBody) {
        let bar = existingBar;
        if (!bar) {
          bar = document.createElement("div");
          bar.id = "clp-clip-extra-btns";
          bar.style.cssText = "display:flex;flex-direction:column;gap:6px;margin-bottom:8px;";
          inspectorBody.insertBefore(bar, inspectorBody.firstChild);
        }
        const barKey = `${clip.uuid}_${hideBorders}`;
        if (bar.dataset.key !== barKey) {
          bar.dataset.key = barKey;
          bar.innerHTML = `
            <button type="button" id="clp-split-frame-btn" style="width:100%;background:#1e90ff;color:#fff;border:none;border-radius:3px;padding:6px;font-size:12.5px;font-weight:700;cursor:pointer;">Split Frame</button>
            <div id="clp-hide-border-row" style="display:flex;align-items:center;justify-content:space-between;font-size:12.5px;color:#e5e5e5;cursor:pointer;padding:2px 0;">
              <span>Hide Clip Border</span>
              <input type="checkbox" ${hideBorders ? "checked" : ""} readOnly style="accent-color:#1e90ff;cursor:pointer;margin:0;"/>
            </div>
          `;
          bar.querySelector("#clp-split-frame-btn").onclick = () => {
            const fr = clip.parentFrame;
            const pos = tl && tl.playheadPosition;
            if (fr && fr.cut && pos && fr.start < pos && pos <= fr.end) {
              fr.cut();
              if (proj.view && proj.view.render) proj.view.render();
            }
          };
          bar.querySelector("#clp-hide-border-row").onclick = () => {
            hideBorders = !hideBorders;
            localStorage.setItem("clp_hide_clip_borders", String(hideBorders));
            applyBorderVisibility(proj);
            bar.dataset.key = "";
          };
        }
      }

      const animLabel = Array.from(document.querySelectorAll("*")).find(el =>
        el.children.length === 0 && el.textContent &&
        (el.textContent.trim() === "Animation" || el.textContent.trim() === "Animation Type")
      );
      if (!animLabel) return;

      let anchorRow = animLabel.closest(".inspector-item") || animLabel.parentElement;
      if (!anchorRow || !anchorRow.parentElement) return;
      if (anchorRow.nextElementSibling && anchorRow.nextElementSibling.textContent && anchorRow.nextElementSibling.textContent.trim().startsWith("Frame")) {
        anchorRow = anchorRow.nextElementSibling;
      }

      let section = existingSection;
      if (!section) {
        section = document.createElement("div");
        section.id = "clp-frame-picker-section";
        section.style.cssText = "display:flex;flex-direction:column;margin:6px 0 8px 0;user-select:none;";
        anchorRow.parentElement.insertBefore(section, anchorRow.nextSibling);
      }

      const isSingle = clip.animationType === "single";
      const showList = isSingle && isExpanded;
      const secKey = `${clip.uuid}_${clip.animationType}_${clip.singleFrameNumber}_${showList}`;
      if (section.dataset.key === secKey) return;
      section.dataset.key = secKey;

      section.innerHTML = "";
      const header = document.createElement("div");
      header.style.cssText = `display:flex;align-items:center;justify-content:space-between;padding:4px 2px 6px 2px;font-size:13px;font-weight:700;color:#e5e5e5;opacity:${isSingle ? "1" : "0.4"};cursor:${isSingle ? "pointer" : "not-allowed"};`;
      header.innerHTML = `<span>Frame Picker</span><span style="font-size:13px;color:#bbb;">${showList ? "⌄" : "›"}</span>`;
      header.onclick = () => {
        if (!isSingle) return;
        isExpanded = !isExpanded;
        section.dataset.key = "";
      };
      section.appendChild(header);

      if (!showList) return;

      const listBox = document.createElement("div");
      listBox.style.cssText = "display:flex;flex-direction:column;gap:6px;padding:6px;background:#2b2b2b;border:1px solid #3d3d3d;border-radius:4px;max-height:220px;overflow-y:auto;";
      getClipThumbs(clip).forEach(t => {
        const active = Number(clip.singleFrameNumber) === Number(t.index);
        const item = document.createElement("div");
        item.style.cssText = `display:flex;align-items:center;gap:8px;padding:4px 6px;background:#3a3a3a;border-radius:3px;cursor:pointer;border:2px solid ${active ? "#1e90ff" : "transparent"};`;
        item.innerHTML = `<img src="${t.image}" alt="" style="width:42px;height:42px;object-fit:contain;background:#4a4a4a;border-radius:2px;flex-shrink:0;"/><span style="font-size:12.5px;font-weight:700;color:#fff;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${t.label}</span>`;
        item.onclick = () => {
          applyPickedFrame(proj, clip, t.index);
          section.dataset.key = "";
        };
        listBox.appendChild(item);
      });
      section.appendChild(listBox);
    }, 200);
  };
  initClipInspectorTools();

  // === CLIPITOR — PART 3: Layer Parenting & Clip Masking ===
  const initLayerRigging = () => {
    const parentMap = {};
    const maskMap = {};

    setInterval(() => {
      const proj = window.project || (window.Wick && window.Wick.ObjectCache && window.Wick.ObjectCache.getAllObjects().find(o => o && o.classname === "Project"));
      if (!proj || !proj.activeTimeline || !proj.activeTimeline.layers) return;
      const layers = proj.activeTimeline.layers;

      layers.forEach(layer => {
        const parentUuid = parentMap[layer.uuid];
        const isMask = Boolean(maskMap[layer.uuid]);
        const frame = layer.activeFrame;
        if (!frame || !frame.clips) return;

        if (parentUuid) {
          const pLayer = layers.find(l => l.uuid === parentUuid);
          const pClip = pLayer && pLayer.activeFrame && pLayer.activeFrame.clips && pLayer.activeFrame.clips[0];
          if (pClip) {
            frame.clips.forEach(c => {
              if (!c._clpBaseOffset) {
                c._clpBaseOffset = {
                  x: c.x - pClip.x,
                  y: c.y - pClip.y,
                  rot: (c.rotation || 0) - (pClip.rotation || 0)
                };
              }
              const rad = ((pClip.rotation || 0) - (pClip._clpInitRot || 0)) * (Math.PI / 180);
              const ox = c._clpBaseOffset.x;
              const oy = c._clpBaseOffset.y;
              c.x = pClip.x + (ox * Math.cos(rad) - oy * Math.sin(rad));
              c.y = pClip.y + (ox * Math.sin(rad) + oy * Math.cos(rad));
              c.rotation = (pClip.rotation || 0) + c._clpBaseOffset.rot;
            });
          }
        }
        if (isMask && frame.view && frame.view.objectsLayer) {
          frame.view.objectsLayer.opacity = proj.playing ? 0 : 0.35;
        }
      });

      if (proj.playing) return;
      const sel = (proj.selection && proj.selection.getSelectedObjects && proj.selection.getSelectedObjects()) || [];
      const layer = sel.length === 1 && sel[0] && sel[0].classname === "Layer" ? sel[0] : null;
      const existing = document.getElementById("clp-layer-rig-box");
      if (!layer) {
        if (existing) existing.remove();
        return;
      }

      const inspectorBody = document.querySelector(".inspector-body") || document.querySelector(".inspector-content");
      if (!inspectorBody) return;

      let box = existing;
      if (!box) {
        box = document.createElement("div");
        box.id = "clp-layer-rig-box";
        box.style.cssText = "display:flex;flex-direction:column;gap:8px;padding:8px;margin-top:8px;background:#262626;border:1px solid #3a3a3a;border-radius:4px;color:#fff;font-size:12.5px;";
        inspectorBody.appendChild(box);
      }

      const key = `${layer.uuid}_${parentMap[layer.uuid] || ""}_${Boolean(maskMap[layer.uuid])}_${layers.length}`;
      if (box.dataset.key === key) return;
      box.dataset.key = key;

      const options = [`<option value="">None (No Parent)</option>`]
        .concat(layers.filter(l => l.uuid !== layer.uuid).map(l =>
          `<option value="${l.uuid}" ${parentMap[layer.uuid] === l.uuid ? "selected" : ""}>${l.name || "Layer"}</option>`
        )).join("");

      box.innerHTML = `
        <div style="font-weight:700;color:#e5e5e5;">Layer Rigging</div>
        <div style="display:flex;flex-direction:column;gap:4px;">
          <span style="color:#bbb;font-size:11.5px;">Parent Layer</span>
          <select id="clp-parent-select" style="background:#1b1b1b;color:#fff;border:1px solid #444;border-radius:3px;padding:4px;font-size:12px;">${options}</select>
        </div>
        <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
          <input id="clp-mask-chk" type="checkbox" ${maskMap[layer.uuid] ? "checked" : ""} style="accent-color:#1e90ff;"/>
          <span>Mask Layer</span>
        </label>
      `;

      box.querySelector("#clp-parent-select").onchange = (e) => {
        parentMap[layer.uuid] = e.target.value || null;
        if (layer.activeFrame && layer.activeFrame.clips) {
          layer.activeFrame.clips.forEach(c => { delete c._clpBaseOffset; });
        }
        box.dataset.key = "";
      };
      box.querySelector("#clp-mask-chk").onchange = (e) => {
        maskMap[layer.uuid] = e.target.checked;
        box.dataset.key = "";
      };
    }, 150);
  };
  initLayerRigging();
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
  }, 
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
