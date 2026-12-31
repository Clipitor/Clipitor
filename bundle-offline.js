      if (
        rel === "index.html" ||
        rel === "Cliptor-Offline.html" ||
        rel === "download.html" ||
        rel === "clipitor.js" ||
        rel.startsWith("coreAssets/") ||
        rel.endsWith(".js") ||
        rel.endsWith(".css") ||
        rel.endsWith(".map") ||
        rel.endsWith(".wick")
      ) continue;
