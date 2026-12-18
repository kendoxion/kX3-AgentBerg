import crypto from "node:crypto";
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { strFromU8, unzipSync } from "fflate";
import type { Attachment } from "../../shared/types/entities";

const execFileAsync = promisify(execFile);

const IMAGE_EXTS = new Map<string, string>([
  [".png", "image/png"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".webp", "image/webp"],
  [".gif", "image/gif"],
]);

const TEXT_EXTS = new Set([
  ".txt", ".md", ".json", ".jsonc", ".yaml", ".yml", ".toml", ".xml", ".csv", ".tsv",
  ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".kt", ".kts", ".java", ".py", ".rs",
  ".go", ".c", ".cpp", ".h", ".hpp", ".cs", ".html", ".css", ".scss", ".sql", ".sh",
  ".ps1", ".bat", ".env", ".gitignore", ".dockerfile", ".log", ".ini", ".cfg", ".conf", ".properties",
  ".gradle", ".rb", ".php", ".swift", ".vue", ".svelte", ".lua", ".r", ".tex", ".rst", ".svg", ".lock",
]);

function extractDocxXmlText(filePath: string): string {
  const bytes = fs.readFileSync(filePath);
  const entries = unzipSync(new Uint8Array(bytes));
  const xmlBytes = entries["word/document.xml"];
  if (!xmlBytes) return "";
  const xml = strFromU8(xmlBytes);
  return xml
    .replace(/<\/w:p>/g, "\n")
    .replace(/<w:tab\/>/g, "\t")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function resolveBundledPython(): string {
  const candidates = [
    path.join(process.resourcesPath ?? "", "resources", "python", "python.exe"),
    path.resolve(__dirname, "..", "..", "..", "resources", "python", "python.exe"),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return process.platform === "win32" ? "python" : "python3";
}

async function extractPdfTextWithPython(filePath: string): Promise<string> {
  const script = `
import sys
p = sys.argv[1]
try:
    import pypdf
    r = pypdf.PdfReader(p)
    print("\\n\\n".join((page.extract_text() or "") for page in r.pages[:60]))
except Exception:
    try:
        import fitz
        doc = fitz.open(p)
        print("\\n\\n".join(doc[i].get_text() for i in range(min(60, len(doc)))))
    except Exception:
        raw = open(p, "rb").read()
        import re
        chunks = re.findall(rb"[\\x20-\\x7E]{6,}", raw)
        print("\\n".join(c.decode("latin1", "ignore") for c in chunks[:400]))
`;
  try {
    const { stdout } = await execFileAsync(resolveBundledPython(), ["-c", script, filePath], {
      timeout: 15_000,
      maxBuffer: 4 * 1024 * 1024,
      windowsHide: true,
    });
    return stdout.trim().slice(0, 48_000);
  } catch {
    return "(PDF binary attached — install pypdf for full text extraction)";
  }
}

export async function prepareAttachment(filePath: string, uploadsDir: string): Promise<Attachment> {
  fs.mkdirSync(uploadsDir, { recursive: true });
  const stat = fs.statSync(filePath);
  const name = path.basename(filePath);
  const ext = path.extname(name).toLowerCase();
  const id = crypto.randomUUID().slice(0, 12);
  const destPath = path.join(uploadsDir, `${id}_${name}`);
  fs.copyFileSync(filePath, destPath);

  const imgMime = IMAGE_EXTS.get(ext);
  if (imgMime) {
    const buf = fs.readFileSync(destPath);
    const previewDataUrl = `data:${imgMime};base64,${buf.toString("base64")}`;
    return { id, name, mimeType: imgMime, sizeBytes: stat.size, localPath: destPath, previewDataUrl };
  }

  if (ext === ".docx") {
    let extractedText = "";
    try {
      extractedText = extractDocxXmlText(destPath).slice(0, 48_000);
    } catch {
      extractedText = "";
    }
    return {
      id,
      name,
      mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      sizeBytes: stat.size,
      localPath: destPath,
      extractedText,
    };
  }

  if (ext === ".pdf") {
    const extractedText = await extractPdfTextWithPython(destPath);
    return { id, name, mimeType: "application/pdf", sizeBytes: stat.size, localPath: destPath, extractedText };
  }

  if (TEXT_EXTS.has(ext) && stat.size <= 512 * 1024) {
    const extractedText = fs.readFileSync(destPath, "utf8").slice(0, 48_000);
    return { id, name, mimeType: "text/plain", sizeBytes: stat.size, localPath: destPath, extractedText };
  }

  return { id, name, mimeType: "application/octet-stream", sizeBytes: stat.size, localPath: destPath };
}
