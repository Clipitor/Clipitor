const fs = require("fs");
const path = require("path");

const buildDir = "build";
const indexPath = path.join(buildDir, "index.html");

if (!fs.existsSync(indexPath)) {
  console.error("Missing build/index.html");
  process.exit(1);
}

let html = fs.readFileSync(indexPath, "utf8");

// Inline CSS files safely
html = html.replace(/<link[^>]+href=["']([^"']+\.css)["'][^>]*>/gi, (match, href) => {
  const cleanHref = href.split("?")[0].replace(/^\.?\//, "");
  const filePath = path.join(buildDir, cleanHref);
  if (fs.existsSync(filePath)) {
    return "<style>" + fs.readFileSync(filePath, "utf8") + "</style>";
  }
  return match;
});

// Inline JS bundles safely (escaping </script> tags)
html = html.replace(/<script[^>]+src=["']([^"']+\.js)["'][^>]*><\/script>/gi, (match, src) => {
  const cleanSrc = src.split("?")[0].replace(/^\.?\//, "");
  const filePath = path.join(buildDir, cleanSrc);
  if (fs.existsSync(filePath)) {
    const js = fs.readFileSync(filePath, "utf8").replace(/<\/script>/gi, "<\\/script>");
    return "<script>" + js + "</script>";
  }
  return match;
});

// Inline clipitor.js for offline file:// usage on iPad
const clipitorPath = path.join(buildDir, "clipitor.js");
if (fs.existsSync(clipitorPath)) {
  const clipitorCode = fs.readFileSync(clipitorPath, "utf8");
  const safeClipitor = JSON.stringify(clipitorCode);
  html = html.replace(
    /const code\s*=\s*await\s*\(await fetch\([^)]+\)\)\.text\(\);/,
    "const code = " + safeClipitor + ";"
  );
}

fs.writeFileSync(path.join(buildDir, "Cliptor-Offline.html"), html);
console.log("Successfully bundled Cliptor-Offline.html!");
