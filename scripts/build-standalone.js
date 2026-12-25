const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
let html = read("index.html");
const css = read("styles.css").replace(/<\/style/gi, "<\\/style");
const scripts = ["audio-engine.js", "audio-encoders.bundle.js", "app.js"];

html = html.replace('<link rel="stylesheet" href="styles.css" />', () => `<style>${css}</style>`);
for (const file of scripts) {
  const code = read(file).replace(/<\/script/gi, "<\\/script");
  html = html.replace(`<script src="${file}"></script>`, () => `<script>${code}</script>`);
}

if (/<script[^>]+src=/i.test(html) || /<link[^>]+rel=["']stylesheet/i.test(html)) {
  throw new Error("Standalone build contains an external asset");
}
fs.writeFileSync(path.join(root, "stutterz.html"), html);
process.stdout.write(`Built stutterz.html (${Buffer.byteLength(html)} bytes)\n`);
