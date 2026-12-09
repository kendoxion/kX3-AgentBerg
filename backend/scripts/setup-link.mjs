#!/usr/bin/env node
/**
 * Zero-dependency InvokerKX3 signed setup Deep Link + ISO/IEC 18004 Terminal QR generator.
 *
 * Deep Link format:
 *   kx3://setup?url=<URL_ENCODED>&key=<KEY_ENCODED>&ts=<UNIX_TIMESTAMP>&sig=<HMAC_SHA256>
 *
 * Signature formula (exact contract for Kotlin client verification):
 *   HMAC-SHA256(secret = rawAccessKey, message = `${normalizedGatewayUrl}|${unixTimestampSeconds}`).hex()
 */
import crypto from "node:crypto";
import { pathToFileURL } from "node:url";

export function normalizeGatewayUrl(rawUrl) {
  return String(rawUrl ?? "").trim().replace(/\/+$/, "");
}

export function signSetupPayload(gatewayUrl, accessKey, ts) {
  const cleanUrl = normalizeGatewayUrl(gatewayUrl);
  const cleanKey = String(accessKey ?? "").trim();
  const tsStr = String(ts);
  return crypto
    .createHmac("sha256", cleanKey)
    .update(`${cleanUrl}|${tsStr}`, "utf8")
    .digest("hex");
}

export function buildSetupLink(gatewayUrl, accessKey, ts = Math.floor(Date.now() / 1000)) {
  const cleanUrl = normalizeGatewayUrl(gatewayUrl);
  const cleanKey = String(accessKey ?? "").trim();
  if (!cleanUrl || !cleanKey) {
    throw new Error("Both gatewayUrl and accessKey are required to build a kx3://setup link");
  }
  const timestamp = Math.floor(Number(ts));
  const sig = signSetupPayload(cleanUrl, cleanKey, timestamp);
  const urlEnc = encodeURIComponent(cleanUrl);
  const keyEnc = encodeURIComponent(cleanKey);
  return {
    url: cleanUrl,
    ts: timestamp,
    sig,
    link: `kx3://setup?url=${urlEnc}&key=${keyEnc}&ts=${timestamp}&sig=${sig}`,
  };
}

// ============================================================================
// Pure JS ISO/IEC 18004 QR Code Encoder (Byte Mode, ECC Level L, Versions 1..14)
// ============================================================================

// [version]: [totalDataCodewords, ecCodewordsPerBlock, group1Blocks, group1Data, group2Blocks, group2Data]
const VERSION_L_SPECS = [
  null,
  [19, 7, 1, 19, 0, 0],     // V1  (21x21)  max 17 bytes
  [34, 10, 1, 34, 0, 0],    // V2  (25x25)  max 32 bytes
  [55, 15, 1, 55, 0, 0],    // V3  (29x29)  max 53 bytes
  [80, 20, 1, 80, 0, 0],    // V4  (33x33)  max 78 bytes
  [108, 26, 1, 108, 0, 0],  // V5  (37x37)  max 106 bytes
  [136, 18, 2, 68, 0, 0],   // V6  (41x41)  max 134 bytes
  [156, 20, 2, 78, 0, 0],   // V7  (45x45)  max 154 bytes
  [194, 24, 2, 97, 0, 0],   // V8  (49x49)  max 192 bytes
  [232, 30, 2, 116, 0, 0],  // V9  (53x53)  max 230 bytes
  [274, 18, 2, 68, 2, 69],  // V10 (57x57)  max 271 bytes
  [324, 20, 4, 81, 0, 0],   // V11 (61x61)  max 321 bytes
  [370, 24, 2, 92, 2, 93],  // V12 (65x65)  max 367 bytes
  [428, 26, 4, 107, 0, 0],  // V13 (69x69)  max 425 bytes
  [461, 30, 3, 115, 1, 116],// V14 (73x73)  max 458 bytes
];

const ALIGNMENT_CENTERS = [
  null,
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
  [6, 30, 54],
  [6, 32, 58],
  [6, 34, 62],
  [6, 26, 46, 66],
];

// GF(256) with primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11d)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
}

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEcc(data, ecCount) {
  const gen = rsGeneratorPoly(ecCount);
  const rem = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    rem.copyWithin(0, 1);
    rem[ecCount - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecCount; j++) {
        rem[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return rem;
}

function chooseVersion(byteLen) {
  for (let v = 1; v < VERSION_L_SPECS.length; v++) {
    const countBits = v <= 9 ? 8 : 16;
    const capacityBits = VERSION_L_SPECS[v][0] * 8;
    if (4 + countBits + byteLen * 8 <= capacityBits) return v;
  }
  throw new Error(`Payload too long for QR Versions 1..14 (${byteLen} bytes)`);
}

function encodeDataBits(bytes, version) {
  const [totalDataCodewords, ecPerBlock, g1Blocks, g1Data, g2Blocks, g2Data] = VERSION_L_SPECS[version];
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };
  // Mode indicator 0100 (Byte mode)
  pushBits(0b0100, 4);
  pushBits(bytes.length, version <= 9 ? 8 : 16);
  for (const b of bytes) pushBits(b, 8);

  const capacityBits = totalDataCodewords * 8;
  // Terminator (up to 4 zero bits)
  const term = Math.min(4, capacityBits - bits.length);
  for (let i = 0; i < term; i++) bits.push(0);
  // Pad to byte boundary
  while (bits.length % 8 !== 0) bits.push(0);

  const dataCodewords = new Uint8Array(totalDataCodewords);
  let idx = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
    dataCodewords[idx++] = b;
  }
  const padBytes = [0xec, 0x11];
  let p = 0;
  while (idx < totalDataCodewords) {
    dataCodewords[idx++] = padBytes[p++ & 1];
  }

  // Split into RS blocks and interleave
  const blocks = [];
  let offset = 0;
  for (let i = 0; i < g1Blocks; i++) {
    const slice = dataCodewords.subarray(offset, offset + g1Data);
    offset += g1Data;
    blocks.push({ data: slice, ecc: rsComputeEcc(slice, ecPerBlock) });
  }
  for (let i = 0; i < g2Blocks; i++) {
    const slice = dataCodewords.subarray(offset, offset + g2Data);
    offset += g2Data;
    blocks.push({ data: slice, ecc: rsComputeEcc(slice, ecPerBlock) });
  }

  const maxDataLen = Math.max(g1Data, g2Data);
  const interleaved = [];
  for (let i = 0; i < maxDataLen; i++) {
    for (const blk of blocks) {
      if (i < blk.data.length) interleaved.push(blk.data[i]);
    }
  }
  for (let i = 0; i < ecPerBlock; i++) {
    for (const blk of blocks) interleaved.push(blk.ecc[i]);
  }
  return interleaved;
}

function bchFormatBits(ecLevelBits, maskPattern) {
  const data = (ecLevelBits << 3) | maskPattern;
  let rem = data << 10;
  const poly = 0x537;
  for (let i = 14; i >= 10; i--) {
    if ((rem >>> i) & 1) rem ^= poly << (i - 10);
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function bchVersionBits(version) {
  let rem = version << 12;
  const poly = 0x1f25;
  for (let i = 17; i >= 12; i--) {
    if ((rem >>> i) & 1) rem ^= poly << (i - 12);
  }
  return (version << 12) | rem;
}

function maskCondition(mask, r, c) {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return false;
  }
}

function buildBaseMatrix(version) {
  const size = version * 4 + 17;
  const mat = Array.from({ length: size }, () => new Uint8Array(size));
  const isFunc = Array.from({ length: size }, () => new Uint8Array(size));

  const setFunc = (r, c, dark) => {
    if (r < 0 || r >= size || c < 0 || c >= size) return;
    mat[r][c] = dark ? 1 : 0;
    isFunc[r][c] = 1;
  };

  // Finder patterns + separators
  const drawFinder = (tr, tc) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = tr + dr;
        const c = tc + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const onRing = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const inCore = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        setFunc(r, c, inOuter && (onRing || inCore));
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // Alignment patterns
  const centers = ALIGNMENT_CENTERS[version];
  for (const cr of centers) {
    for (const cc of centers) {
      if (isFunc[cr][cc]) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          setFunc(cr + dr, cc + dc, dist !== 1);
        }
      }
    }
  }

  // Reserve format info strips + fixed dark module
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      isFunc[8][i] = 1;
      isFunc[i][8] = 1;
    }
  }
  for (let i = size - 8; i < size; i++) {
    isFunc[8][i] = 1;
    isFunc[i][8] = 1;
  }
  setFunc(size - 8, 8, true);

  // Version info (versions >= 7)
  if (version >= 7) {
    const vBits = bchVersionBits(version);
    for (let i = 0; i < 18; i++) {
      const bit = Boolean((vBits >>> i) & 1);
      const a = Math.floor(i / 3);
      const b = size - 11 + (i % 3);
      setFunc(a, b, bit);
      setFunc(b, a, bit);
    }
  }

  return { size, mat, isFunc };
}

function applyFormatBits(mat, size, formatBits) {
  for (let i = 0; i <= 5; i++) mat[8][i] = (formatBits >>> (14 - i)) & 1;
  mat[8][7] = (formatBits >>> 8) & 1;
  mat[8][8] = (formatBits >>> 7) & 1;
  mat[7][8] = (formatBits >>> 6) & 1;
  for (let i = 0; i <= 5; i++) mat[5 - i][8] = (formatBits >>> (5 - i)) & 1;

  for (let i = 0; i < 8; i++) mat[8][size - 1 - i] = (formatBits >>> i) & 1;
  for (let i = 0; i < 7; i++) mat[size - 7 + i][8] = (formatBits >>> (14 - i)) & 1;
}

function penaltyScore(mat, size) {
  let score = 0;
  // Rule 1: runs of 5+ same color
  for (let r = 0; r < size; r++) {
    let run = 1;
    for (let c = 1; c < size; c++) {
      if (mat[r][c] === mat[r][c - 1]) {
        run++;
      } else {
        if (run >= 5) score += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) score += 3 + (run - 5);
  }
  for (let c = 0; c < size; c++) {
    let run = 1;
    for (let r = 1; r < size; r++) {
      if (mat[r][c] === mat[r - 1][c]) {
        run++;
      } else {
        if (run >= 5) score += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) score += 3 + (run - 5);
  }
  // Rule 2: 2x2 blocks
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = mat[r][c];
      if (v === mat[r][c + 1] && v === mat[r + 1][c] && v === mat[r + 1][c + 1]) score += 3;
    }
  }
  // Rule 4: dark ratio balance
  let dark = 0;
  for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) dark += mat[r][c];
  const pct = (dark * 100) / (size * size);
  score += Math.floor(Math.abs(pct - 50) / 5) * 10;
  return score;
}

export function generateQrMatrix(text) {
  const bytes = Buffer.from(String(text), "utf8");
  const version = chooseVersion(bytes.length);
  const codewords = encodeDataBits(bytes, version);
  const { size, mat: baseMat, isFunc } = buildBaseMatrix(version);

  // Place data bits in zigzag column pairs (right-to-left, skipping col 6)
  const bitStream = [];
  for (const cw of codewords) {
    for (let b = 7; b >= 0; b--) bitStream.push((cw >>> b) & 1);
  }

  let bitIdx = 0;
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step;
      for (let dx = 0; dx < 2; dx++) {
        const c = right - dx;
        if (!isFunc[r][c]) {
          baseMat[r][c] = bitIdx < bitStream.length ? bitStream[bitIdx++] : 0;
        }
      }
    }
    upward = !upward;
  }

  // Evaluate all 8 masks and choose optimal (ECC Level L = 0b01)
  let bestMask = 0;
  let bestScore = Infinity;
  let bestMat = null;
  for (let mask = 0; mask < 8; mask++) {
    const candidate = baseMat.map((row) => new Uint8Array(row));
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (!isFunc[r][c] && maskCondition(mask, r, c)) {
          candidate[r][c] ^= 1;
        }
      }
    }
    applyFormatBits(candidate, size, bchFormatBits(0b01, mask));
    const s = penaltyScore(candidate, size);
    if (s < bestScore) {
      bestScore = s;
      bestMask = mask;
      bestMat = candidate;
    }
  }
  return { version, size, mask: bestMask, matrix: bestMat };
}

/**
 * Renders a compact QR code for dark terminals using Unicode half-blocks
 * (inverted polarity: white light modules with black dark modules inside a 2-module white quiet zone).
 */
export function renderTerminalQr(text, { quietZone = 2, asciiOnly = false } = {}) {
  const { size, matrix } = generateQrMatrix(text);
  const total = size + quietZone * 2;
  const isDark = (r, c) => {
    const mr = r - quietZone;
    const mc = c - quietZone;
    if (mr < 0 || mr >= size || mc < 0 || mc >= size) return false;
    return matrix[mr][mc] === 1;
  };

  if (asciiOnly) {
    const lines = [];
    for (let r = 0; r < total; r++) {
      let line = "  ";
      for (let c = 0; c < total; c++) {
        line += isDark(r, c) ? "  " : "##";
      }
      lines.push(line);
    }
    return lines.join("\n");
  }

  // Pack 2 pixel rows into 1 terminal line (light module = foreground white block, dark module = terminal background)
  const lines = [];
  for (let r = 0; r < total; r += 2) {
    let line = "  ";
    for (let c = 0; c < total; c++) {
      const topLight = !isDark(r, c);
      const botLight = r + 1 < total ? !isDark(r + 1, c) : true;
      if (topLight && botLight) line += "█";
      else if (topLight && !botLight) line += "▀";
      else if (!topLight && botLight) line += "▄";
      else line += " ";
    }
    lines.push(line);
  }
  return lines.join("\n");
}

function runCli() {
  const args = process.argv.slice(2);
  let url = "";
  let key = "";
  let ts = Math.floor(Date.now() / 1000);
  let jsonOut = false;
  let asciiOnly = false;

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--url") url = args[++i] ?? "";
    else if (a === "--key") key = args[++i] ?? "";
    else if (a === "--ts") ts = Number(args[++i]);
    else if (a === "--json") jsonOut = true;
    else if (a === "--ascii") asciiOnly = true;
  }

  if (!url || !key) {
    console.error("Usage: node scripts/setup-link.mjs --url <GATEWAY_URL> --key <ACCESS_KEY> [--ts <UNIX_TS>] [--json] [--ascii]");
    process.exit(1);
  }

  const payload = buildSetupLink(url, key, ts);
  const qr = renderTerminalQr(payload.link, { quietZone: 2, asciiOnly });

  if (jsonOut) {
    console.log(JSON.stringify({ ...payload, qr }));
    return;
  }

  console.log("");
  console.log("  Scan this QR code in InvokerKX3 (Settings -> Network):");
  console.log("");
  console.log(qr);
  console.log("");
  console.log("  Signed Setup Deep Link (copy & paste into InvokerKX3):");
  console.log(`  ${payload.link}`);
  console.log("");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCli();
}
