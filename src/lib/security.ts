/**
 * Shared client & form security helpers:
 *   - HTML escaping (XSS defense in document.write / HTML exports)
 *   - Input & PostgREST search-term sanitization
 *   - Safe HTTP(S) URL & upload magic-byte verification
 *   - Client-side brute-force cooldown rate limiter
 */

const HTML_ESCAPE_MAP: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
  "/": "&#x2F;",
};

export function escapeHtml(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value).replace(/[&<>"'/]/g, (ch) => HTML_ESCAPE_MAP[ch] ?? ch);
}

function stripControlChars(raw: string, allowNewlines: boolean): string {
  let out = "";
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    if (code === 0x7f || code < 0x20) {
      if (allowNewlines && (code === 0x0a || code === 0x0d)) {
        out += raw[i];
      } else if (!allowNewlines && code < 0x20) {
        out += " ";
      }
      continue;
    }
    out += raw[i];
  }
  return out;
}

/**
 * Strip ASCII control characters (optionally preserving newlines for addresses/notes)
 * and bound string length.
 */
export function sanitizeText(
  value: unknown,
  maxLen = 500,
  allowNewlines = false,
): string {
  if (value === null || value === undefined) return "";
  return stripControlChars(String(value), allowNewlines).trim().slice(0, maxLen);
}

/**
 * Sanitize user search terms before interpolating into Supabase `.or()` / `.ilike()` expressions.
 * Strips PostgREST filter syntax characters (commas, parentheses, wildcards, quotes, backslashes).
 */
export function sanitizeSearchTerm(term: string, maxLen = 80): string {
  return stripControlChars(term, false)
    .replace(/[,()*%\\'"]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

/**
 * Only permit https:// URLs (plus http://localhost or http://127.0.0.1 for local dev).
 * Blocks javascript:, data:, vbscript:, file:, etc.
 */
export function sanitizeHttpUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:") return parsed.toString();
    if (
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
    ) {
      return parsed.toString();
    }
    return "";
  } catch {
    return "";
  }
}

/** Verify uploaded logo files by magic bytes so disguised HTML/SVG cannot be uploaded */
export async function verifyImageMagicBytes(file: File): Promise<boolean> {
  try {
    const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
    if (header.length < 4) return false;

    // PNG: 89 50 4E 47 0D 0A 1A 0A
    const isPng =
      header.length >= 8 &&
      header[0] === 0x89 &&
      header[1] === 0x50 &&
      header[2] === 0x4e &&
      header[3] === 0x47 &&
      header[4] === 0x0d &&
      header[5] === 0x0a &&
      header[6] === 0x1a &&
      header[7] === 0x0a;
    if (isPng) return true;

    // JPEG: FF D8 FF
    const isJpeg = header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
    if (isJpeg) return true;

    // WEBP: "RIFF" .... "WEBP"
    const isWebp =
      header.length >= 12 &&
      header[0] === 0x52 &&
      header[1] === 0x49 &&
      header[2] === 0x46 &&
      header[3] === 0x46 &&
      header[8] === 0x57 &&
      header[9] === 0x45 &&
      header[10] === 0x42 &&
      header[11] === 0x50;
    return isWebp;
  } catch {
    return false;
  }
}

// ─── CLIENT-SIDE RATE LIMITER (UI defense-in-depth alongside DB/Server limits) ─
type AttemptRecord = { failures: number; lockedUntil: number };
const memoryAttempts = new Map<string, AttemptRecord>();

function readAttemptRecord(key: string): AttemptRecord {
  try {
    if (typeof sessionStorage !== "undefined") {
      const raw = sessionStorage.getItem(`ah_rl_${key}`);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<AttemptRecord>;
        return {
          failures: Number(parsed.failures) || 0,
          lockedUntil: Number(parsed.lockedUntil) || 0,
        };
      }
    }
  } catch {
    /* ignore storage errors */
  }
  return memoryAttempts.get(key) ?? { failures: 0, lockedUntil: 0 };
}

function writeAttemptRecord(key: string, rec: AttemptRecord): void {
  memoryAttempts.set(key, rec);
  try {
    if (typeof sessionStorage !== "undefined") {
      sessionStorage.setItem(`ah_rl_${key}`, JSON.stringify(rec));
    }
  } catch {
    /* ignore storage errors */
  }
}

export function getRateLimitRemainingSeconds(key: string): number {
  const rec = readAttemptRecord(key);
  const diffMs = rec.lockedUntil - Date.now();
  return diffMs > 0 ? Math.ceil(diffMs / 1000) : 0;
}

export function recordAuthFailure(
  key: string,
  maxFailures = 5,
  lockoutMs = 5 * 60_000,
): { locked: boolean; remainingSeconds: number } {
  const current = readAttemptRecord(key);
  const nextFailures = current.failures + 1;
  if (nextFailures >= maxFailures) {
    const lockedUntil = Date.now() + lockoutMs;
    writeAttemptRecord(key, { failures: nextFailures, lockedUntil });
    return { locked: true, remainingSeconds: Math.ceil(lockoutMs / 1000) };
  }
  writeAttemptRecord(key, { failures: nextFailures, lockedUntil: 0 });
  return { locked: false, remainingSeconds: 0 };
}

export function clearAuthFailures(key: string): void {
  memoryAttempts.delete(key);
  try {
    if (typeof sessionStorage !== "undefined") {
      sessionStorage.removeItem(`ah_rl_${key}`);
    }
  } catch {
    /* ignore */
  }
}
