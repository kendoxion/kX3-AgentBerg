#!/usr/bin/env node
/**
 * Syncs verified InvokerKX3 visual, font, vendor, and audio assets from the Android module
 * into desktop/public/assets/ so both platforms share one canonical source of truth.
 * Never touches secrets (keystore/, backend/.cloudflare-credentials.local.txt, .dev.vars).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const desktopDir = path.resolve(__dirname, "..");
const repoRoot = path.resolve(desktopDir, "..");
const resRoot = path.join(repoRoot, "app", "src", "main", "res");
const outRoot = path.join(desktopDir, "public", "assets");

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function copyMatching(srcDir, dstDir, filterFn) {
  if (!fs.existsSync(srcDir)) return 0;
  ensureDir(dstDir);
  let count = 0;
  for (const name of fs.readdirSync(srcDir)) {
    const src = path.join(srcDir, name);
    if (!fs.statSync(src).isFile()) continue;
    if (filterFn && !filterFn(name)) continue;
    fs.copyFileSync(src, path.join(dstDir, name));
    count++;
  }
  return count;
}

/**
 * Converts Android VectorDrawable XML (ic_vendor_*.xml) into clean standalone SVG files.
 */
function convertVectorDrawableToSvg(xmlText) {
  const vwMatch = xmlText.match(/android:viewportWidth="([^"]+)"/);
  const vhMatch = xmlText.match(/android:viewportHeight="([^"]+)"/);
  const vw = vwMatch ? vwMatch[1] : "24";
  const vh = vhMatch ? vhMatch[1] : "24";

  const pathRegex = /<path\b([\s\S]*?)\/>/g;
  const paths = [];
  let m;
  while ((m = pathRegex.exec(xmlText)) !== null) {
    const attrs = m[1];
    const dMatch = attrs.match(/android:pathData="([^"]+)"/);
    if (!dMatch) continue;
    const fillMatch = attrs.match(/android:fillColor="([^"]+)"/);
    const strokeMatch = attrs.match(/android:strokeColor="([^"]+)"/);
    const strokeWMatch = attrs.match(/android:strokeWidth="([^"]+)"/);
    const fillTypeMatch = attrs.match(/android:fillType="([^"]+)"/);

    let fill = fillMatch ? fillMatch[1] : "currentColor";
    if (fill.startsWith("@") || fill.startsWith("?")) fill = "currentColor";
    if (fill.length === 9 && fill.startsWith("#")) {
      // #AARRGGBB -> #RRGGBB
      fill = "#" + fill.slice(3);
    }
    const extra = [];
    if (strokeMatch) {
      let s = strokeMatch[1];
      if (s.startsWith("@") || s.startsWith("?")) s = "currentColor";
      extra.push(`stroke="${s}"`);
    }
    if (strokeWMatch) extra.push(`stroke-width="${strokeWMatch[1]}"`);
    if (fillTypeMatch && fillTypeMatch[1] === "evenOdd") extra.push(`fill-rule="evenodd"`);
    paths.push(`<path d="${dMatch[1]}" fill="${fill}" ${extra.join(" ")}/>`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${vw} ${vh}">${paths.join("")}</svg>\n`;
}

ensureDir(outRoot);

const fontsCopied = copyMatching(path.join(resRoot, "font"), path.join(outRoot, "fonts"), (n) => /\.(ttf|otf|woff2?)$/i.test(n));
const nodpiCopied = copyMatching(path.join(resRoot, "drawable-nodpi"), path.join(outRoot, "heroes"), (n) => /\.(png|jpe?g|webp)$/i.test(n));
const rawCopied = copyMatching(path.join(resRoot, "raw"), path.join(outRoot, "sounds"), (n) => /\.(mp3|wav|ogg)$/i.test(n));

// Convert vendor vector XMLs to SVG
const vendorDir = path.join(outRoot, "vendors");
ensureDir(vendorDir);
let vendorsConverted = 0;
const drawableDir = path.join(resRoot, "drawable");
if (fs.existsSync(drawableDir)) {
  for (const name of fs.readdirSync(drawableDir)) {
    if (!name.startsWith("ic_vendor_") || !name.endsWith(".xml")) continue;
    const xml = fs.readFileSync(path.join(drawableDir, name), "utf8");
    const svg = convertVectorDrawableToSvg(xml);
    const outName = name.replace(/\.xml$/i, ".svg");
    fs.writeFileSync(path.join(vendorDir, outName), svg, "utf8");
    vendorsConverted++;
  }
}

// Copy InvokerKX3 app icon
const appIconSrc = path.join(repoRoot, "docs", "invoker-icon.png");
if (fs.existsSync(appIconSrc)) {
  fs.copyFileSync(appIconSrc, path.join(outRoot, "invoker-icon.png"));
}

// Copy local Three.js ES modules for 100% offline 3D Artifacts Sandbox
const threeBuildDir = path.join(desktopDir, "node_modules", "three", "build");
const vendorOutDir = path.join(desktopDir, "public", "vendor");
let threeCopied = 0;
if (fs.existsSync(threeBuildDir)) {
  ensureDir(vendorOutDir);
  for (const name of fs.readdirSync(threeBuildDir)) {
    if (!/^three\.(module|core)(\.min)?\.js$/i.test(name)) continue;
    fs.copyFileSync(path.join(threeBuildDir, name), path.join(vendorOutDir, name));
    threeCopied++;
  }
}

// Ensure resources/ directory exists for electron-builder extraResources
ensureDir(path.join(desktopDir, "resources", "bin"));
ensureDir(path.join(desktopDir, "resources", "models"));
ensureDir(path.join(desktopDir, "resources", "python"));

console.log(
  `[sync-assets] fonts=${fontsCopied}, hero/tier/item/ability=${nodpiCopied}, sounds=${rawCopied}, vendorSvgs=${vendorsConverted}, threeModules=${threeCopied}`,
);
