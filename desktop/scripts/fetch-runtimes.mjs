#!/usr/bin/env node
/**
 * Stages bundled all-in-one workstation runtimes into desktop/resources/:
 * - Copies @vscode/ripgrep rg.exe into resources/bin/
 * - Detects/stages Python runtime & optional embedded scientific/doc libraries
 * - Prepares resources/models/ for local ONNX embeddings & Whisper STT
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const desktopDir = path.resolve(__dirname, "..");
const binDir = path.join(desktopDir, "resources", "bin");
const modelsDir = path.join(desktopDir, "resources", "models");
const pythonDir = path.join(desktopDir, "resources", "python");

for (const d of [binDir, modelsDir, pythonDir]) {
  fs.mkdirSync(d, { recursive: true });
}

// 1. Stage ripgrep binary
try {
  const { rgPath } = await import("@vscode/ripgrep");
  if (rgPath && fs.existsSync(rgPath)) {
    const dest = path.join(binDir, path.basename(rgPath));
    fs.copyFileSync(rgPath, dest);
    console.log(`[fetch-runtimes] staged ripgrep -> ${dest}`);
  }
} catch (err) {
  console.warn("[fetch-runtimes] @vscode/ripgrep not installed yet:", err?.message ?? err);
}

// 2. Write runtime manifest documenting detected & bundled runtimes
let pythonVersion = "not-found";
try {
  pythonVersion = execFileSync("python", ["--version"], { encoding: "utf8" }).trim();
} catch {
  // ignore
}

let gitVersion = "not-found";
try {
  gitVersion = execFileSync("git", ["--version"], { encoding: "utf8" }).trim();
} catch {
  // ignore
}

const manifest = {
  generatedAt: new Date().toISOString(),
  platform: process.platform,
  arch: process.arch,
  node: process.version,
  python: pythonVersion,
  git: gitVersion,
  offlineModels: {
    embeddings: "Xenova/all-MiniLM-L6-v2",
    whisper: "Xenova/whisper-tiny",
    cacheDir: "resources/models",
  },
};

fs.writeFileSync(path.join(desktopDir, "resources", "runtime-manifest.json"), JSON.stringify(manifest, null, 2), "utf8");
console.log("[fetch-runtimes] wrote resources/runtime-manifest.json", manifest);
