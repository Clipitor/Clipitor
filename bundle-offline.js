const fs = require("fs");
const path = require("path");

const buildDir = "build";
const indexPath = path.join(buildDir, "index.html");
let html = fs.readFileSync(indexPath, "utf8");

// Collect every file in build/ (static/media, coreAssets, icons, etc.) into a base64 map
const mimeTypes = {
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".json": "application/json",
  ".wasm": "application/wasm",
  ".zip": "application/zip"
};

const assetMap = {};
function walkDir(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkDir(full);
    } else {
      const rel = path.relative(buildDir, full).replace(/\\/g, "/");
      if (rel === "index.html" || rel === "Cliptor-Offline.html" || rel.endsWith(".map")) continue;
      const ext = path.extname(rel).toLowerCase();
      const mime = mimeTypes[ext] || "application/octet-stream";
      const b64 = fs.readFileSync(full).toString("base64");
      assetMap[rel] = `data:${mime};base64,${b64}`;
    }
  }
}
walkDir(buildDir);

// Inject offline fetch/XHR + history shim so file:// never gets stuck loading assets
const offlineRuntime = `<script>
window.__OFFLINE_ASSETS__ = ${JSON.stringify(assetMap)};
(function() {
  try {
    var origPush = history.pushState.bind(history);
    var origReplace = history.replaceState.bind(history);
    history.pushState = function(s, t, u) { try { return origPush(s, t, u); } catch (e) {} };
    history.replaceState = function(s, t, u) { try { return origReplace(s, t, u); } catch (e) {} };
  } catch (e) {}

  function lookupAsset(url) {
    if (!url || typeof url !== "string") return null;
    var clean = url.split("?")[0].split("#")[0].replace(/^file:\\/\\/\\/.*\\/build\\//, "").replace(/^\\.\\//, "").replace(/^\\//, "");
    if (window.__OFFLINE_ASSETS__[clean]) return window.__OFFLINE_ASSETS__[clean];
    var keys = Object.keys(window.__OFFLINE_ASSETS__);
    for (var i = 0; i < keys.length; i++) {
      if (clean.endsWith(keys[i])) return window.__OFFLINE_ASSETS__[keys[i]];
    }
    return null;
  }

  var origFetch = window.fetch;
  window.fetch = function(input, init) {
    var url = typeof input === "string" ? input : (input && input.url);
    var dataUrl = lookupAsset(url);
    if (dataUrl) {
      return origFetch(dataUrl);
    }
    return origFetch.apply(this, arguments);
  };
})();
</script>`;

html = html.replace("<head>", () => "<head>" + offlineRuntime);

// Inline CSS files safely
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

// Inline JS files safely
html = html.replace(/<script[^>]+src=["']([^"']+\.js)["'][^>]*><\/script>/gi, (match, src) => {
  const cleanSrc = src.split("?")[0].replace(/^\.?\//, "");
  const filePath = path.join(buildDir, cleanSrc);
  if (fs.existsSync(filePath)) {
    const js = fs.readFileSync(filePath, "utf8").replace(/<\/script>/gi, "<\\/script>");
    return "<script>" + js + "</script>";
  }
  return match;
});

// Inline clipitor.js
const clipitorPath = path.join(buildDir, "clipitor.js");
if (fs.existsSync(clipitorPath)) {
  const clipitorCode = fs.readFileSync(clipitorPath, "utf8").replace(/<\/script>/gi, "<\\/script>");
  const safeClipitor = JSON.stringify(clipitorCode);
  html = html.replace(
    /const code\s*=\s*await\s*\(await fetch\([^)]+\)\)\.text\(\);/,
    () => "const code = " + safeClipitor + ";"
  );
}

// Inline wizard hat favicon
if (assetMap["favicon.ico"]) {
  html = html.replace(/href=["'][^"']*favicon\.ico["']/gi, () => `href="${assetMap["favicon.ico"]}"`);
}

fs.writeFileSync(path.join(buildDir, "Cliptor-Offline.html"), html);
console.log("Bundled full Cliptor-Offline.html size (MB):", (fs.statSync(path.join(buildDir, "Cliptor-Offline.html")).size / (1024 * 1024)).toFixed(2));
