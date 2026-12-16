/**
 * Linear-time ReDoS-safe secret scrubber for tool outputs before they reach
 * LLM providers, SQLite chat history, or UI logs.
 *
 * Ported & fixed from Aether's SecretRedactor:
 *  - Fix #1: Vendor-prefixed / hyphenated key patterns (sk-ant-, sk-proj-, sk-or-v1-, etc.)
 *    run BEFORE generic `sk-` so hyphenated tails are never left exposed.
 *  - Fix #2: `Bearer` redaction only scrubs actual token-shaped payloads (>= 16 chars)
 *    and preserves the word `Bearer` itself so normal prose ("Bearer token missing") stays readable.
 */

interface RedactRule {
  regex: RegExp;
  replacement: string;
}

const PREFIX_RULES: RedactRule[] = [
  // PEM private key blocks (RSA / EC / OPENSSH / PGP)
  {
    regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
    replacement: "[redacted-private-key]",
  },
  // Specific hyphenated sk-* prefixes FIRST (prevents partial tail leakage)
  { regex: /\bsk-ant-[A-Za-z0-9_-]{12,}/g, replacement: "[redacted]" },
  { regex: /\bsk-(?:proj|svcacct|admin|org|or-v1)-[A-Za-z0-9_-]{12,}/g, replacement: "[redacted]" },
  { regex: /\bsk-[A-Za-z0-9_-]{16,}/g, replacement: "[redacted]" },

  // AI / search / tooling provider keys
  { regex: /\bgsk_[A-Za-z0-9]{16,}/g, replacement: "[redacted]" },
  { regex: /\bxai-[A-Za-z0-9_-]{16,}/g, replacement: "[redacted]" },
  { regex: /\bpplx-[A-Za-z0-9]{16,}/g, replacement: "[redacted]" },
  { regex: /\bfw_[A-Za-z0-9]{16,}/g, replacement: "[redacted]" },
  { regex: /\br8_[A-Za-z0-9]{16,}/g, replacement: "[redacted]" },
  { regex: /\bhf_[A-Za-z0-9]{16,}/g, replacement: "[redacted]" },
  { regex: /\btgp_v1_[A-Za-z0-9_-]{12,}/g, replacement: "[redacted]" },
  { regex: /\btvly-[A-Za-z0-9_-]{12,}/g, replacement: "[redacted]" },
  { regex: /\bfc-[A-Za-z0-9]{24,}/g, replacement: "[redacted]" },
  { regex: /\bjina_[A-Za-z0-9_-]{24,}/g, replacement: "[redacted]" },

  // Cloud & infra
  { regex: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, replacement: "[redacted]" },
  { regex: /\bAIza[0-9A-Za-z\-_]{20,}/g, replacement: "[redacted]" },
  { regex: /\bya29\.[A-Za-z0-9_-]{20,}/g, replacement: "[redacted]" },
  { regex: /\bdop_v1_[0-9a-f]{64}/g, replacement: "[redacted]" },
  { regex: /\bsbp_[A-Za-z0-9]{24,}/g, replacement: "[redacted]" },
  { regex: /\bsb_(?:publishable|secret)_[A-Za-z0-9_-]{12,}/g, replacement: "[redacted]" },

  // Code hosts & registries
  { regex: /\bgh[posru]_[A-Za-z0-9]{16,}/g, replacement: "[redacted]" },
  { regex: /\bgithub_pat_[A-Za-z0-9_]{20,}/g, replacement: "[redacted]" },
  { regex: /\bglpat-[A-Za-z0-9_-]{16,}/g, replacement: "[redacted]" },
  { regex: /\bnpm_[A-Za-z0-9]{32,}/g, replacement: "[redacted]" },
  { regex: /\bdckr_pat_[A-Za-z0-9_-]{16,}/g, replacement: "[redacted]" },
  { regex: /\bnapi-[A-Za-z0-9]{32,}/g, replacement: "[redacted]" },
  { regex: /\blin_api_[A-Za-z0-9]{24,}/g, replacement: "[redacted]" },

  // Payments & messaging
  { regex: /\b[sr]k_(?:live|test)_[A-Za-z0-9]{16,}/g, replacement: "[redacted]" },
  { regex: /\bwhsec_[A-Za-z0-9]{16,}/g, replacement: "[redacted]" },
  { regex: /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/g, replacement: "[redacted]" },
  { regex: /\b(?:AC|SK)[0-9a-fA-F]{32}\b/g, replacement: "[redacted]" },
  { regex: /\bxox[abpros]-[A-Za-z0-9-]{10,}/g, replacement: "[redacted]" },
  { regex: /\b\d{8,10}:[A-Za-z0-9_-]{33,}/g, replacement: "[redacted]" },

  // Signed tokens & auth headers (preserves 'Bearer ' prefix, only scrubs >=16-char token payloads)
  { regex: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g, replacement: "[redacted-jwt]" },
  { regex: /(\bBearer\s+)[A-Za-z0-9._~+/=-]{16,}/gi, replacement: "$1[redacted]" },
  { regex: /(\bBasic\s+)[A-Za-z0-9+/=]{16,}/gi, replacement: "$1[redacted]" },

  // URL user:password@ userinfo
  {
    regex: /([a-zA-Z][A-Za-z0-9+.-]{1,20}:\/\/)[^\s/@:]{1,64}:[^\s/@]{6,}@/g,
    replacement: "$1[redacted]@",
  },
];

const SSH_SECRET_RE = /\b(?:SSHPASS\s*=|sshpass\b[^\r\n]*?\s-p)[^\r\n]*/gi;

const ASSIGNMENT_RE =
  /(?<![A-Za-z0-9])([A-Za-z0-9_.-]{1,64})(["']?[^\S\r\n]{0,8}[=:][^\S\r\n]{0,8}["']?)([A-Za-z0-9+/_-]{16,})(?![A-Za-z0-9_(])/gm;

const PASSWORD_RE =
  /(?<![A-Za-z0-9])([A-Za-z0-9_.-]{1,64})(["']?[^\S\r\n]{0,8}[=:][^\S\r\n]{0,8}["']?)([^\s"']{3,})/gm;

const CREDENTIAL_WORDS = new Set([
  "key",
  "keys",
  "apikey",
  "secret",
  "secrets",
  "secretkey",
  "token",
  "tokens",
  "accesstoken",
  "refreshtoken",
  "credential",
  "credentials",
  "password",
  "passwd",
  "passphrase",
  "passcode",
  "authkey",
  "accesskey",
  "privatekey",
  "signingkey",
  "sessionkey",
]);

const PASSWORD_WORDS = new Set(["password", "passwd", "passphrase", "passcode"]);

function identifierSegments(name: string): string[] {
  return name.toLowerCase().split(/[_.-]+/).filter(Boolean);
}

export function redactSshSecrets(text: string): string {
  return text.replace(SSH_SECRET_RE, "[SSH redacted]");
}

export function redactSecrets(text: string): string {
  if (!text) return text;
  let out = redactSshSecrets(text);
  for (const rule of PREFIX_RULES) {
    out = out.replace(rule.regex, rule.replacement);
  }
  out = out.replace(ASSIGNMENT_RE, (full, name: string, sep: string) => {
    if (identifierSegments(name).some((seg) => CREDENTIAL_WORDS.has(seg))) {
      return `${name}${sep}[redacted]`;
    }
    return full;
  });
  out = out.replace(PASSWORD_RE, (full, name: string, sep: string, val: string) => {
    if (val === "[redacted]") return full;
    if (identifierSegments(name).some((seg) => PASSWORD_WORDS.has(seg))) {
      return `${name}${sep}[redacted]`;
    }
    return full;
  });
  return out;
}
