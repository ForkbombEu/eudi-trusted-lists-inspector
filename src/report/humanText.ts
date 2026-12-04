/**
 * Text helpers shared by the human PDF and Markdown reports: readable dates,
 * exact URL detection and Markdown-compatible section anchors. They never
 * insert characters into a URL; a URL is either recognised whole or left as
 * ordinary text.
 */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const pad = (value: number) => String(value).padStart(2, "0");

/** DESIGN.md date and time, `DD MMM YYYY, HH:mm UTC`. The exact recorded value stays in the JSON export. */
export function formatDateTime(value: string | undefined): string {
  if (!value) return "not recorded";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return `${pad(date.getUTCDate())} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}, ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())} UTC`;
}

/** DESIGN.md date, `DD/MM/YYYY`. */
export function formatDate(value: string | undefined): string {
  if (!value) return "not recorded";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return `${pad(date.getUTCDate())}/${pad(date.getUTCMonth() + 1)}/${date.getUTCFullYear()}`;
}

/** Whether the whole value is one absolute HTTP(S) URL that can be linked exactly as written. */
export function isHttpUrl(value: string | undefined): value is string {
  if (!value || /[\s<>"`]/.test(value) || !/^https?:\/\//i.test(value)) return false;
  try {
    const url = new URL(value);
    return (url.protocol === "http:" || url.protocol === "https:") && url.hostname.length > 0;
  } catch {
    return false;
  }
}

/** A run of text, optionally an exact HTTP(S) URL that is its own link destination. */
export interface TextSegment {
  text: string;
  url?: string;
}

/** Characters RFC 3986 never allows unencoded in a URI end a URL candidate. */
const URL_CANDIDATE = /https?:\/\/[^\s<>"'`{}|\\^]+/gi;

/**
 * Split prose into text and exact HTTP(S) URL segments. Sentence punctuation
 * after a URL, and a closing bracket without its opening one, stay text. No
 * other scheme becomes a link, and the URL text is never altered.
 */
export function linkSegments(value: string): TextSegment[] {
  const text = String(value ?? "");
  const segments: TextSegment[] = [];
  let last = 0;
  for (const match of text.matchAll(URL_CANDIDATE)) {
    let candidate = match[0];
    while (candidate.length > 0) {
      const tail = candidate.at(-1)!;
      if (/[.,;:!?'"]/.test(tail)) candidate = candidate.slice(0, -1);
      else if (tail === ")" && count(candidate, "(") < count(candidate, ")")) candidate = candidate.slice(0, -1);
      else if (tail === "]" && count(candidate, "[") < count(candidate, "]")) candidate = candidate.slice(0, -1);
      else break;
    }
    if (!isHttpUrl(candidate)) continue;
    const start = match.index ?? 0;
    if (start > last) segments.push({ text: text.slice(last, start) });
    segments.push({ text: candidate, url: candidate });
    last = start + candidate.length;
  }
  if (last < text.length) segments.push({ text: text.slice(last) });
  return segments.length > 0 ? segments : [{ text }];
}

function count(text: string, character: string): number {
  return text.split(character).length - 1;
}

/** Plain-text normalisation of untrusted text: line endings, control and invisible formatting characters, nothing else. */
export function plainText(value: unknown): string {
  return String(value ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u200B-\u200D\u2060\uFEFF\u00AD]/g, "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, " ");
}

/**
 * Markdown section anchors as GitHub, VS Code and other GFM renderers derive
 * them from a heading's text: lower case, punctuation removed, spaces turned
 * into hyphens, and a `-N` suffix for a repeated heading. Letters and digits
 * of any script are kept.
 */
export class HeadingSlugger {
  private readonly occurrences = new Map<string, number>();

  slug(heading: string): string {
    const base = heading.toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, "").replace(/ /g, "-");
    let slug = base;
    while (this.occurrences.has(slug)) {
      const next = (this.occurrences.get(base) ?? 0) + 1;
      this.occurrences.set(base, next);
      slug = `${base}-${next}`;
    }
    this.occurrences.set(slug, 0);
    return slug;
  }
}
