import { readFileSync } from "node:fs";
import { create as createFont, type Font } from "fontkit";

/**
 * The PDF's print adaptation of DESIGN.md. Colours are read from the brand
 * stylesheet the web UI loads (its runtime copy, `api/assets/style.css`), so
 * the report never keeps a second palette; sizes and spacing are the brand's
 * CSS pixel tokens converted to points at 96 dpi (1 px = 0.75 pt), which puts
 * the 14 px body at 10.5 pt and the 12 px spacing step at 9 pt. The mapping
 * from print role to brand token is `PRINT_COLOR_TOKENS` below, documented in
 * SPECS.md.
 */

const PX_TO_PT = 0.75;

/** Print role → brand custom property. Each value must be declared in `brand/style.css`. */
export const PRINT_COLOR_TOKENS = {
  ink: "--fg",
  subtle: "--fg-subtle",
  heading: "--brand-primary",
  accent: "--brand-accent",
  rule: "--border",
  ruleStrong: "--border-strong",
  surface: "--brand-secondary",
  tableHeader: "--brand-secondary-strong",
  rowAlt: "--bg-muted",
  page: "--bg",
  failMarker: "--destructive",
  failSurface: "--destructive-bg",
  warnMarker: "--warning",
  warnText: "--warning-fg",
  warnSurface: "--warning-bg",
  passMarker: "--success",
  passText: "--success-border",
  passSurface: "--success-bg",
  unresolvedMarker: "--brand-primary",
  unresolvedSurface: "--brand-secondary",
  neutralSurface: "--bg-muted",
} as const;

/** Brand type and spacing tokens, in CSS pixels as `brand/style.css` declares them. */
const PRINT_SIZE_TOKENS = {
  title: "--fs-3xl",
  section: "--fs-2xl",
  subsection: "--fs-lg",
  cardTitle: "--fs-md",
  body: "--fs-base",
  compact: "--fs-sm",
  label: "--fs-xs",
} as const;

export type PrintColor = keyof typeof PRINT_COLOR_TOKENS;

/** How a check status is shown: completed decisions and unresolved results never share a marker. */
export type PrintTone = "fail" | "warn" | "pass" | "not_applicable" | "unresolved";

export interface ToneStyle {
  marker: string;
  /** Darker outline for markers whose fill alone is below 3:1 on white (amber). */
  outline: string;
  surface: string;
  /** Label text; every pair is at least 4.5:1 on its surface. */
  text: string;
}

export interface PrintTheme {
  color: Record<PrintColor, string>;
  tone: Record<PrintTone, ToneStyle>;
  /** Font sizes in points. */
  size: Record<keyof typeof PRINT_SIZE_TOKENS, number>;
  /** Brand spacing scale (`--space-N`) in points. */
  space: (step: 1 | 2 | 3 | 4 | 5 | 6 | 8 | 10 | 12 | 14 | 16) => number;
}

/** Parse the `:root` custom properties of the brand stylesheet and resolve `var()` references. */
export function readBrandTokens(css: string): Map<string, string> {
  const root = /:root\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
  const raw = new Map<string, string>();
  for (const match of root.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)) {
    raw.set(match[1], match[2].trim());
  }
  const resolved = new Map<string, string>();
  const resolve = (name: string, seen: Set<string>): string | undefined => {
    if (resolved.has(name)) return resolved.get(name);
    const value = raw.get(name);
    if (value === undefined || seen.has(name)) return undefined;
    const reference = /^var\((--[a-z0-9-]+)\)$/i.exec(value);
    const result = reference ? resolve(reference[1], new Set([...seen, name])) : value;
    if (result !== undefined) resolved.set(name, result);
    return result;
  };
  for (const name of raw.keys()) resolve(name, new Set());
  return resolved;
}

export function createPrintTheme(tokens: Map<string, string>): PrintTheme {
  const hex = (token: string): string => {
    const value = tokens.get(token);
    if (!value || !/^#[0-9a-f]{6}$/i.test(value)) {
      throw new Error(`The brand stylesheet does not declare ${token} as a hex colour; the PDF palette cannot be derived.`);
    }
    return value.toUpperCase();
  };
  const px = (token: string): number => {
    const value = /^(\d+(?:\.\d+)?)px$/.exec(tokens.get(token) ?? "");
    if (!value) throw new Error(`The brand stylesheet does not declare ${token} in px; the PDF scale cannot be derived.`);
    return Number(value[1]) * PX_TO_PT;
  };
  const color = Object.fromEntries(
    Object.entries(PRINT_COLOR_TOKENS).map(([role, token]) => [role, hex(token)]),
  ) as Record<PrintColor, string>;
  const size = Object.fromEntries(
    Object.entries(PRINT_SIZE_TOKENS).map(([role, token]) => [role, px(token)]),
  ) as PrintTheme["size"];
  const spaces = new Map([1, 2, 3, 4, 5, 6, 8, 10, 12, 14, 16].map((step) => [step, px(`--space-${step}`)]));
  return {
    color,
    size,
    space: (step) => spaces.get(step)!,
    tone: {
      fail: { marker: color.failMarker, outline: color.failMarker, surface: color.failSurface, text: color.ink },
      warn: { marker: color.warnMarker, outline: color.warnText, surface: color.warnSurface, text: color.warnText },
      pass: { marker: color.passMarker, outline: color.passText, surface: color.passSurface, text: color.passText },
      not_applicable: { marker: color.subtle, outline: color.subtle, surface: color.neutralSurface, text: color.subtle },
      unresolved: { marker: color.unresolvedMarker, outline: color.unresolvedMarker, surface: color.unresolvedSurface, text: color.heading },
    },
  };
}

export const printTheme = createPrintTheme(readBrandTokens(readFileSync(new URL("../api/assets/style.css", import.meta.url), "utf8")));

/** Registered font names: genuine Inter weight instances, plus Inter with the brand data features for identifiers. */
export type PrintFont = "regular" | "medium" | "semibold" | "bold" | "data" | "dataSemibold";

/** `--font-data-features`: tabular digits, slashed zero and disambiguated I/l/1, for IDs, dates, hashes and versions. */
const DATA_FEATURES = ["tnum", "zero", "ss02"] as const;

/** The `wght` axis value of each of Inter's named instances used by the report. */
const INSTANCE_WEIGHTS = { Regular: 400, Medium: 500, SemiBold: 600, Bold: 700 } as const;

const PRINT_FONTS: Record<PrintFont, { instance: keyof typeof INSTANCE_WEIGHTS; data: boolean }> = {
  regular: { instance: "Regular", data: false },
  medium: { instance: "Medium", data: false },
  semibold: { instance: "SemiBold", data: false },
  bold: { instance: "Bold", data: false },
  data: { instance: "Regular", data: true },
  dataSemibold: { instance: "SemiBold", data: true },
};

/**
 * Inter's weight instances, each a real fontkit variation of the bundled
 * variable font at its named instance's `wght` value (glyph outlines and
 * advances change with the weight), parsed once per process. The PostScript
 * name is set to the named instance's, since fontkit reports the default
 * instance's name for every variation. Every instance is shaped without
 * contextual alternates (`calt`):
 * on report text dense with identifiers, hashes and URLs, Inter's `calt`
 * lookups took about half of the render time while only restyling arrows and
 * punctuation next to capitals; kerning, ligatures, composition and mark
 * positioning still apply. Features are fixed per instance, so PDFKit keeps
 * its per-word layout cache, which it bypasses for text drawn with explicit
 * `features`.
 */
function loadPrintFonts(): Record<PrintFont, Font> {
  const variable = createFont(readFileSync(new URL("../api/assets/fonts/InterVariable.ttf", import.meta.url))) as Font;
  const family = variable.postscriptName.replace(/-.*$/, "");
  const fonts = {} as Record<PrintFont, Font>;
  for (const [name, { instance, data }] of Object.entries(PRINT_FONTS) as Array<[PrintFont, (typeof PRINT_FONTS)[PrintFont]]>) {
    const font = variable.getVariation({ wght: INSTANCE_WEIGHTS[instance] });
    Object.defineProperty(font, "postscriptName", { value: `${family}-${instance}` });
    const defaults: Record<string, boolean> = { calt: false, ...(data ? Object.fromEntries(DATA_FEATURES.map((tag) => [tag, true])) : {}) };
    const layout = font.layout.bind(font);
    font.layout = (text, features, script, language, direction) =>
      layout(text, features ? { ...defaults, ...(Array.isArray(features) ? Object.fromEntries(features.map((tag) => [tag, true])) : features) } : defaults, script, language, direction);
    fonts[name] = font;
  }
  return fonts;
}

export const printFonts = loadPrintFonts();

/** Inter's line height (ascender − descender, no line gap) as a fraction of the font size. */
export const INTER_LINE_HEIGHT = (() => {
  const font = printFonts.regular;
  return (font.ascent - font.descent + font.lineGap) / font.unitsPerEm;
})();
