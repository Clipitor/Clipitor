(function (clipSelf) {
  // =========================================================================
  // FEATURE 1: Core Project Resolver
  // =========================================================================
  const resolveProject = () => {
    if (clipSelf && clipSelf.project) return (window.project = clipSelf.project);
    if (window.project) return window.project;
    if (window.Wick && window.Wick.ObjectCache && window.Wick.ObjectCache.getAllObjects) {
      const list = window.Wick.ObjectCache.getAllObjects().filter(o => o && o.classname === "Project");
      if (list.length) return (window.project = list[list.length - 1]);
    }
    return null;
  };
  window.project = resolveProject();

  // =========================================================================
  // FEATURE 2: Hide Clip Border Toggle
  // =========================================================================
  const initClipBorderToggle = () => {
    let hideBorders = localStorage.getItem("clp_hide_clip_borders") === "true";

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

    setInterval(() => {
      const proj = resolveProject();
      if (!proj) return;
      applyBorderVisibility(proj);
      if (proj.playing) return;

      const sel = (proj.selection && proj.selection.getSelectedObjects && proj.selection.getSelectedObjects()) || [];
      const selectedClip = sel.length === 1 && sel[0] && sel[0].classname === "Clip" ? sel[0] : null;
      const existing = document.getElementById("clp-clip-border-box");

      if (!selectedClip) {
        if (existing) existing.remove();
        return;
      }

      const inspectorBody = document.querySelector(".inspector-body") || document.querySelector(".inspector-content");
      if (!inspectorBody) return;

      let box = existing;
      if (!box) {
        box = document.createElement("div");
        box.id = "clp-clip-border-box";
        box.className = "inspector-item";
        box.style.cssText = "display:flex;flex-direction:column;margin:4px 0 6px 0;";
        const fp = inspectorBody.querySelector(".wick-frame-picker-container") || inspectorBody.querySelector(".wick-frame-picker-switch");
        if (fp && fp.parentElement === inspectorBody) {
          inspectorBody.insertBefore(box, fp.nextSibling);
        } else {
          inspectorBody.appendChild(box);
        }
      }

      const key = `${selectedClip.uuid}_${hideBorders}`;
      if (box.dataset.key === key) return;
      box.dataset.key = key;

      box.innerHTML = `
        <div id="clp-border-row" style="display:flex;align-items:center;justify-content:space-between;font-size:13px;color:rgb(225,225,225);cursor:pointer;padding:2px 0;">
          <span>Hide Clip Border</span>
          <input type="checkbox" ${hideBorders ? "checked" : ""} readOnly style="width:18px;height:18px;accent-color:rgb(76,175,80);cursor:pointer;margin:0;"/>
        </div>
      `;
      box.querySelector("#clp-border-row").onclick = () => {
        hideBorders = !hideBorders;
        localStorage.setItem("clp_hide_clip_borders", String(hideBorders));
        applyBorderVisibility(proj);
        box.dataset.key = "";
      };
    }, 200);
  };
  initClipBorderToggle();

  // =========================================================================
  // FEATURE 3: Layer Rigging (Parent Layer & Mask Layer)
  // =========================================================================
  const initLayerRigging = () => {
    const parentMap = {};
    const maskMap = {};

    setInterval(() => {
      const proj = resolveProject();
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
      const selectedLayer = sel.length === 1 && sel[0] && sel[0].classname === "Layer" ? sel[0] : null;
      const existing = document.getElementById("clp-layer-rig-box");

      if (!selectedLayer) {
        if (existing) existing.remove();
        return;
      }

      const inspectorBody = document.querySelector(".inspector-body") || document.querySelector(".inspector-content");
      if (!inspectorBody) return;

      let box = existing;
      if (!box) {
        box = document.createElement("div");
        box.id = "clp-layer-rig-box";
        box.className = "inspector-item";
        box.style.cssText = "display:flex;flex-direction:column;gap:8px;padding-top:8px;margin-top:6px;border-top:2px solid rgb(25,25,25);color:rgb(225,225,225);font-size:13px;";
        inspectorBody.appendChild(box);
      }

      const key = `${selectedLayer.uuid}_${parentMap[selectedLayer.uuid] || ""}_${Boolean(maskMap[selectedLayer.uuid])}_${layers.length}`;
      if (box.dataset.key === key) return;
      box.dataset.key = key;

      const options = [`<option value="">None</option>`]
        .concat(layers.filter(l => l.uuid !== selectedLayer.uuid).map(l =>
          `<option value="${l.uuid}" ${parentMap[selectedLayer.uuid] === l.uuid ? "selected" : ""}>${l.name || "Layer"}</option>`
        )).join("");

      box.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
          <span>Parent Layer</span>
          <select id="clp-parent-sel" style="flex:1;height:26px;background:#fff;color:#333;border:none;border-radius:2px;padding:0 6px;">${options}</select>
        </div>
        <label style="display:flex;align-items:center;justify-content:space-between;cursor:pointer;">
          <span>Mask Layer</span>
          <input id="clp-mask-chk" type="checkbox" ${maskMap[selectedLayer.uuid] ? "checked" : ""} style="width:18px;height:18px;accent-color:rgb(76,175,80);cursor:pointer;margin:0;"/>
        </label>
      `;

      box.querySelector("#clp-parent-sel").onchange = (e) => {
        parentMap[selectedLayer.uuid] = e.target.value || null;
        if (selectedLayer.activeFrame && selectedLayer.activeFrame.clips) {
          selectedLayer.activeFrame.clips.forEach(c => { delete c._clpBaseOffset; });
        }
        box.dataset.key = "";
      };
      box.querySelector("#clp-mask-chk").onchange = (e) => {
        maskMap[selectedLayer.uuid] = e.target.checked;
        box.dataset.key = "";
      };
    }, 150);
  };
  initLayerRigging();

  // =========================================================================
  // FEATURE 4: Always-On Audio Scrubbing
  // =========================================================================
  const initAudioScrubbing = () => {
    let lastScrubPos = null;
    let audioCtx = null;

    setInterval(() => {
      const proj = resolveProject();
      if (!proj || proj.playing || !proj.activeTimeline) return;
      const pos = proj.activeTimeline.playheadPosition;
      if (lastScrubPos === null) {
        lastScrubPos = pos;
        return;
      }
      if (pos !== lastScrubPos) {
        lastScrubPos = pos;
        const fps = proj.framerate || 24;
        const sliceSec = 1 / fps;
        (proj.activeTimeline.layers || []).forEach(layer => {
          if (layer.hidden) return;
          const frame = layer.getFrameAtPlayheadPosition(pos);
          if (!frame || !frame.sound) return;
          try {
            const offset = Math.max(0, (pos - frame.start) * sliceSec);
            if (frame.sound.play) {
              frame.sound.play({ offset: offset, duration: sliceSec });
            } else if (frame.sound.src) {
              if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
              const a = new Audio(frame.sound.src);
              a.currentTime = offset;
              a.play().catch(() => {});
              setTimeout(() => a.pause(), sliceSec * 1000);
            }
          } catch (e) {}
        });
      }
    }, 45);
  };
  initAudioScrubbing();
})(this);
  // =========================================================================
  // FEATURE 2: Split Frame Button & Hide Clip Border Toggle
  // =========================================================================
  const initClipTools = () => {
    let hideBorders = localStorage.getItem("clp_hide_clip_borders") === "true";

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

    setInterval(() => {
      const proj = resolveProject();
      if (!proj) return;
      applyBorderVisibility(proj);
      if (proj.playing) return;

      const sel = (proj.selection && proj.selection.getSelectedObjects && proj.selection.getSelectedObjects()) || [];
      const selectedClip = sel.length === 1 && sel[0] && sel[0].classname === "Clip" ? sel[0] : null;
      const existingSplit = document.getElementById("clp-split-frame-box");
      const existingBorder = document.getElementById("clp-clip-border-box");

      if (!selectedClip) {
        if (existingSplit) existingSplit.remove();
        if (existingBorder) existingBorder.remove();
        return;
      }

      const inspectorBody = document.querySelector(".inspector-body") || document.querySelector(".inspector-content");
      if (!inspectorBody) return;

      // 1. Blue "Split Frame" button right ABOVE Toggle Frame Picker
      let splitBox = existingSplit;
      if (!splitBox) {
        splitBox = document.createElement("div");
        splitBox.id = "clp-split-frame-box";
        splitBox.className = "inspector-item";
        splitBox.style.cssText = "display:flex;flex-direction:column;margin-bottom:6px;";
        inspectorBody.insertBefore(splitBox, inspectorBody.firstChild);
      }
      if (splitBox.dataset.uuid !== selectedClip.uuid) {
        splitBox.dataset.uuid = selectedClip.uuid;
        splitBox.innerHTML = `<button type="button" id="clp-btn-split-frame" style="width:100%;height:26px;background:rgb(30,144,255);color:#fff;border:none;border-radius:3px;font-size:12.5px;font-weight:700;cursor:pointer;">Split Frame</button>`;
        splitBox.querySelector("#clp-btn-split-frame").onclick = () => {
          const tl = proj.activeTimeline || proj.timeline;
          const fr = selectedClip.parentFrame;
          const pos = tl && tl.playheadPosition;
          if (fr && fr.cut && pos && fr.start < pos && pos <= fr.end) {
            fr.cut();
            if (proj.view && proj.view.render) proj.view.render();
          }
        };
      }

      // 2. "Hide Clip Border" checkbox right BELOW Toggle Frame Picker
      let borderBox = existingBorder;
      if (!borderBox) {
        borderBox = document.createElement("div");
        borderBox.id = "clp-clip-border-box";
        borderBox.className = "inspector-item";
        borderBox.style.cssText = "display:flex;flex-direction:column;margin:4px 0 6px 0;";
        const fp = inspectorBody.querySelector(".wick-frame-picker-container") || inspectorBody.querySelector(".wick-frame-picker-switch");
        if (fp && fp.parentElement === inspectorBody) {
          inspectorBody.insertBefore(borderBox, fp.nextSibling);
        } else {
          inspectorBody.appendChild(borderBox);
        }
      }
      const key = `${selectedClip.uuid}_${hideBorders}`;
      if (borderBox.dataset.key !== key) {
        borderBox.dataset.key = key;
        borderBox.innerHTML = `
          <div id="clp-border-row" style="display:flex;align-items:center;justify-content:space-between;font-size:13px;color:rgb(225,225,225);cursor:pointer;padding:2px 0;">
            <span>Hide Clip Border</span>
            <input type="checkbox" ${hideBorders ? "checked" : ""} readOnly style="width:18px;height:18px;accent-color:rgb(76,175,80);cursor:pointer;margin:0;"/>
          </div>
        `;
        borderBox.querySelector("#clp-border-row").onclick = () => {
          hideBorders = !hideBorders;
          localStorage.setItem("clp_hide_clip_borders", String(hideBorders));
          applyBorderVisibility(proj);
          borderBox.dataset.key = "";
        };
      }
    }, 200);
  };
  initClipTools();
