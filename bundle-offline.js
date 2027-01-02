const fs = require("fs");
const path = require("path");

const buildDir = "build";
const indexPath = path.join(buildDir, "index.html");
let html = fs.readFileSync(indexPath, "utf8");

const mimeTypes = {
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".json": "application/json",
  ".html": "text/html",
  ".js": "application/javascript",
  ".wickobj": "application/octet-stream"
};

const assetMap = {};
function walkDir(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkDir(full);
    } else {
      const rel = path.relative(buildDir, full).replace(/\\/g, "/");
      const ext = path.extname(rel).toLowerCase();
      const mime = mimeTypes[ext] || "application/octet-stream";
      const b64 = fs.readFileSync(full).toString("base64");
      assetMap[rel] = `data:${mime};base64,${b64}`;
    }
  }
}

walkDir(path.join(buildDir, "static", "media"));
walkDir(path.join(buildDir, "cursors"));
walkDir(path.join(buildDir, "builtinlibrary"));

if (fs.existsSync(path.join(buildDir, "fonts", "fontList.json"))) {
  assetMap["fonts/fontList.json"] = "data:application/json;base64," + fs.readFileSync(path.join(buildDir, "fonts", "fontList.json")).toString("base64");
}

["player.html", "wickengine.js"].forEach(f => {
  const fp = path.join(buildDir, f);
  if (fs.existsSync(fp)) {
    const mime = f.endsWith(".html") ? "text/html" : "application/javascript";
    assetMap[f] = `data:${mime};base64,` + fs.readFileSync(fp).toString("base64");
  }
});

const coreDir = path.join(buildDir, "coreAssets");
if (fs.existsSync(coreDir)) {
  for (const entry of fs.readdirSync(coreDir)) {
    if (entry.endsWith(".html") || entry.endsWith(".json")) {
      const fp = path.join(coreDir, entry);
      if (fs.statSync(fp).isFile()) {
        const mime = entry.endsWith(".html") ? "text/html" : "application/json";
        assetMap["coreAssets/" + entry] = `data:${mime};base64,` + fs.readFileSync(fp).toString("base64");
      }
    }
  }
}

if (fs.existsSync(path.join(buildDir, "favicon.ico"))) {
  assetMap["favicon.ico"] = "data:image/x-icon;base64," + fs.readFileSync(path.join(buildDir, "favicon.ico")).toString("base64");
}

const clipitorPath = path.join(buildDir, "clipitor.js");
const clipitorCode = fs.existsSync(clipitorPath)
  ? fs.readFileSync(clipitorPath, "utf8").replace(/<\/script>/gi, "<\\/script>")
  : "";

const offlineRuntime = `<script>
window.__OFFLINE_ASSETS__ = ${JSON.stringify(assetMap)};
window.__CLIPITOR_CODE__ = ${JSON.stringify(clipitorCode)};
(function() {
  // 1. Safe History & Storage Shims
  try {
    var origPush = history.pushState.bind(history);
    var origReplace = history.replaceState.bind(history);
    history.pushState = function(s, t, u) { try { return origPush(s, t, u); } catch (e) {} };
    history.replaceState = function(s, t, u) { try { return origReplace(s, t, u); } catch (e) {} };
  } catch (e) {}

  try {
    var testKey = "__clp_test__";
    window.localStorage.setItem(testKey, "1");
    window.localStorage.removeItem(testKey);
  } catch (e) {
    var memStore = {};
    var fakeStorage = {
      getItem: function(k) { return Object.prototype.hasOwnProperty.call(memStore, k) ? memStore[k] : null; },
      setItem: function(k, v) { memStore[k] = String(v); },
      removeItem: function(k) { delete memStore[k]; },
      clear: function() { memStore = {}; }
    };
    try { Object.defineProperty(window, "localStorage", { value: fakeStorage }); } catch (err) {}
    try { Object.defineProperty(window, "sessionStorage", { value: fakeStorage }); } catch (err) {}
  }

  function lookupAsset(url) {
    if (!url || typeof url !== "string" || url.startsWith("data:") || url.startsWith("blob:")) return null;
    var clean = decodeURIComponent(url.split("?")[0].split("#")[0]).replace(/^file:\\/\\/\\/.*\\//, "").replace(/^\\.\\//, "").replace(/^\\//, "");
    if (window.__OFFLINE_ASSETS__[clean]) return window.__OFFLINE_ASSETS__[clean];
    var keys = Object.keys(window.__OFFLINE_ASSETS__);
    for (var i = 0; i < keys.length; i++) {
      if (clean.endsWith(keys[i])) return window.__OFFLINE_ASSETS__[keys[i]];
    }
    return null;
  }

  function decodeDataUrl(dataUrl) {
    var parts = dataUrl.split(",");
    var mime = (parts[0].match(/:(.*?);/) || [])[1] || "application/octet-stream";
    var bin = atob(parts[1]);
    var arr = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    var isText = mime.indexOf("svg") !== -1 || mime.indexOf("json") !== -1 || mime.indexOf("html") !== -1 || mime.indexOf("javascript") !== -1 || mime.indexOf("text") !== -1;
    return { mime: mime, bytes: arr, text: isText ? new TextDecoder().decode(arr) : null };
  }

  function isLocalOrRelative(url) {
    return typeof url === "string" && (url.startsWith("file://") || (!url.startsWith("http://") && !url.startsWith("https://") && !url.startsWith("data:") && !url.startsWith("blob:")));
  }

  // 2. Intercept XMLHttpRequest
  var origOpen = XMLHttpRequest.prototype.open;
  var origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function(method, url) {
    this._offlineUrl = url;
    this._offlineDataUrl = lookupAsset(url);
    return origOpen.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function() {
    if (this._offlineDataUrl || isLocalOrRelative(this._offlineUrl)) {
      var self = this;
      var isJson = String(this._offlineUrl).split("?")[0].endsWith(".json");
      var decoded = this._offlineDataUrl ? decodeDataUrl(this._offlineDataUrl) : {
        mime: isJson ? "application/json" : "text/plain",
        bytes: new Uint8Array(0),
        text: isJson ? "{}" : ""
      };
      setTimeout(function() {
        Object.defineProperty(self, "readyState", { value: 4 });
        Object.defineProperty(self, "status", { value: 200 });
        Object.defineProperty(self, "statusText", { value: "OK" });
        Object.defineProperty(self, "responseText", { value: decoded.text || "" });
        Object.defineProperty(self, "response", { value: self.responseType === "arraybuffer" ? decoded.bytes.buffer : (decoded.text || decoded.bytes.buffer) });
        if (self.onreadystatechange) self.onreadystatechange();
        if (self.onload) self.onload();
        self.dispatchEvent(new Event("load"));
        self.dispatchEvent(new Event("loadend"));
      }, 0);
      return;
    }
    return origSend.apply(this, arguments);
  };

  // 3. Intercept fetch()
  var origFetch = window.fetch;
  window.fetch = function(input) {
    var url = typeof input === "string" ? input : (input && input.url);
    var dataUrl = lookupAsset(url);
    if (dataUrl) {
      var decoded = decodeDataUrl(dataUrl);
      return Promise.resolve(new Response(decoded.bytes, { status: 200, headers: { "Content-Type": decoded.mime } }));
    }
    if (isLocalOrRelative(url)) {
      var isJson = url.split("?")[0].endsWith(".json");
      return Promise.resolve(new Response(isJson ? "{}" : "", { status: 200, headers: { "Content-Type": isJson ? "application/json" : "text/plain" } }));
    }
    return origFetch.apply(this, arguments);
  };

  // 4. Intercept <img> src & Element.setAttribute
  var imgDesc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src");
  if (imgDesc && imgDesc.set) {
    Object.defineProperty(HTMLImageElement.prototype, "src", {
      get: imgDesc.get,
      set: function(val) {
        var dataUrl = lookupAsset(val);
        imgDesc.set.call(this, dataUrl || val);
      }
    });
  }
  var origSetAttr = Element.prototype.setAttribute;
  Element.prototype.setAttribute = function(name, val) {
    if (name === "src" || name === "href") {
      var dataUrl = lookupAsset(val);
      if (dataUrl) val = dataUrl;
    }
    return origSetAttr.call(this, name, val);
  };
  // 5. Intercept CSS cursor: url("cursors/...") in style attributes & <style> tags
  function rewriteCursorUrl(val) {
    if (typeof val === "string" && val.indexOf("url(") !== -1) {
      return val.replace(/url\(["']?([^"')]+)["']?\)/gi, function(m, u) {
        var dataUrl = lookupAsset(u);
        return dataUrl ? 'url("' + dataUrl + '")' : m;
      });
    }
    return val;
  }

  var origSetAttr2 = Element.prototype.setAttribute;
  Element.prototype.setAttribute = function(name, val) {
    if (name === "style") val = rewriteCursorUrl(val);
    return origSetAttr2.call(this, name, val);
  };

  var origSetProp = CSSStyleDeclaration.prototype.setProperty;
  CSSStyleDeclaration.prototype.setProperty = function(prop, val, priority) {
    if (prop === "cursor") val = rewriteCursorUrl(val);
    return origSetProp.call(this, prop, val, priority);
  };

  // Watch inline style mutations and runtime <style> tags for cursor: url(...)
  var cursorObs = new MutationObserver(function(muts) {
    for (var i = 0; i < muts.length; i++) {
      var m = muts[i];
      if (m.type === "attributes" && m.attributeName === "style") {
        var cur = m.target.getAttribute("style");
        if (cur && cur.indexOf("cursors/") !== -1) {
          m.target.setAttribute("style", rewriteCursorUrl(cur));
        }
      } else if (m.type === "childList") {
        for (var j = 0; j < m.addedNodes.length; j++) {
          var n = m.addedNodes[j];
          if (n.tagName === "STYLE" && n.textContent && n.textContent.indexOf("cursors/") !== -1) {
            n.textContent = rewriteCursorUrl(n.textContent);
          }
        }
      }
    }
  });
  cursorObs.observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ["style"] });
})();
<\/script>`;

html = html.replace("<head>", () => "<head>" + offlineRuntime);
html = html.replace(/<link[^>]+rel=["']manifest["'][^>]*>/gi, "");

html = html.replace(/<link[^>]+href=["']([^"']+\.css)["'][^>]*>/gi, (match, href) => {
  const cleanHref = href.split("?")[0].replace(/^\.?\//, "");
  const filePath = path.join(buildDir, cleanHref);
  if (fs.existsSync(filePath)) {
    let css = fs.readFileSync(filePath, "utf8");
    css = css.replace(/url\(["']?([^"')]+)["']?\)/gi, (um, u) => {
      const cleanU = u.split("?")[0].replace(/^(\.\.\/)+/, "").replace(/^\.?\//, "");
      const found = Object.keys(assetMap).find(k => k.endsWith(cleanU));
      return found ? `url("${assetMap[found]}")` : um;
    });
    return "<style>" + css + "</style>";
  }
  return match;
});

const bodyScripts = [];
const scriptRegex = new RegExp('<script[^>]+src=["\']([^"\']+\\.js)["\'][^>]*><\\/script>', 'gi');
const closeScriptRegex = new RegExp('<\\/script>', 'gi');

html = html.replace(scriptRegex, (match, src) => {
  const cleanSrc = src.split("?")[0].replace(/^\.?\//, "");
  const filePath = path.join(buildDir, cleanSrc);
  if (fs.existsSync(filePath)) {
    const js = fs.readFileSync(filePath, "utf8").replace(closeScriptRegex, "<\\/script>");
    bodyScripts.push("<" + "script>" + js + "<" + "/script>");
    return "";
  }
  return match;
});

html = html.replace("<" + "/body>", () => bodyScripts.join("\n") + "\n<" + "/body>");

if (assetMap["favicon.ico"]) {
  html = html.replace(/href=["'][^"']*favicon\.(ico|png)["']/gi, () => `href="${assetMap["favicon.ico"]}"`);
}

fs.writeFileSync(path.join(buildDir, "Cliptor-Offline.html"), html);
console.log("Bundled Cliptor-Offline.html MB:", (fs.statSync(path.join(buildDir, "Cliptor-Offline.html")).size / (1024 * 1024)).toFixed(2));
