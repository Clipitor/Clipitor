const fs = require("fs");
const path = require("path");
const buildDir = "build";

let html = fs.readFileSync(path.join(buildDir, "index.html"), "utf8");
const clipitorCode = fs.existsSync(path.join(buildDir, "clipitor.js"))
  ? fs.readFileSync(path.join(buildDir, "clipitor.js"), "utf8")
  : "";

html = html.replace(/<link[^>]+href="([^"]+\.css)"[^>]*>/g, (m, href) => {
  const file = path.join(buildDir, href.replace(/^\.?\//, ""));
  return fs.existsSync(file) ? "<style>" + fs.readFileSync(file, "utf8") + "</style>" : m;
});

html = html.replace(/<script[^>]+src="([^"]+\.js)"[^>]*><\/script>/g, (m, src) => {
  const file = path.join(buildDir, src.replace(/^\.?\//, ""));
  if (!fs.existsSync(file)) return m;
  const js = fs.readFileSync(file, "utf8").replace(/<\/script>/gi, "<\\/script>");
  return "<script>" + js + "</script>";
  
});

const safeClipitor = JSON.stringify(clipitorCode);
html = html.replace(
  /const code = await \(await fetch\([^)]+\)\)\.text\(\);/,
  "const code = " + safeClipitor + ";"
);

fs.writeFileSync(path.join(buildDir, "Cliptor-Offline.html"), html);
console.log("Created Cliptor-Offline.html successfully!");
