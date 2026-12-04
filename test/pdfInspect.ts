import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { printFonts } from "../src/report/pdfTheme.js";

/** Text, font, geometry and rendering inspection of a generated PDF, for tests. */

export interface PdfTextItem {
  page: number;
  text: string;
  font: string;
  size: number;
  /** Box in top-down page coordinates (points). */
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface InspectedPdf {
  document: pdfjs.PDFDocumentProxy;
  pages: string[];
  items: PdfTextItem[][];
  outline: Array<{ title: string; depth: number; page: number }>;
  info: Record<string, unknown>;
  pageHeight: number;
  pageWidth: number;
}

/** Whitespace-collapsed text. Nothing else is removed, so an inserted character in a URL stays visible to a test. */
export function normalized(text: string): string {
  return text.replace(/\s+/g, " ");
}

export interface PdfLink {
  page: number;
  /** Hit area in top-down page coordinates (points). */
  left: number;
  right: number;
  top: number;
  bottom: number;
  url?: string;
  /** 1-based page an internal link opens. */
  destinationPage?: number;
}

/** Every link annotation of the document, with its URI or resolved internal destination page. */
export async function pdfLinks(pdf: InspectedPdf): Promise<PdfLink[]> {
  const links: PdfLink[] = [];
  for (let index = 1; index <= pdf.pages.length; index += 1) {
    const page = await pdf.document.getPage(index);
    for (const annotation of (await page.getAnnotations()) as Array<{ subtype: string; rect: number[]; url?: string; unsafeUrl?: string; dest?: unknown }>) {
      if (annotation.subtype !== "Link") continue;
      const [x1, y1, x2, y2] = annotation.rect;
      const link: PdfLink = { page: index, left: x1, right: x2, top: pdf.pageHeight - y2, bottom: pdf.pageHeight - y1 };
      // pdf.js normalises `url` through the URL parser (lower-cased host); `unsafeUrl` is the destination exactly as written in the PDF.
      if (annotation.unsafeUrl ?? annotation.url) link.url = annotation.unsafeUrl ?? annotation.url;
      if (annotation.dest) {
        const destination = typeof annotation.dest === "string" ? await pdf.document.getDestination(annotation.dest) : (annotation.dest as unknown[]);
        if (destination) link.destinationPage = (await pdf.document.getPageIndex(destination[0] as never)) + 1;
      }
      links.push(link);
    }
  }
  return links;
}

const FONTS: Record<string, (typeof printFonts)[keyof typeof printFonts]> = {
  "Inter-Regular": printFonts.regular,
  "Inter-Medium": printFonts.medium,
  "Inter-SemiBold": printFonts.semibold,
  "Inter-Bold": printFonts.bold,
};

/**
 * The text drawn inside a link's hit area on its line. An item wholly inside
 * is taken whole; a link inside a longer line (a URL in prose) is cut from
 * the item at the glyph boundaries the font's own advances place inside the
 * hit area. Nothing is removed from the text.
 */
export function linkText(pdf: InspectedPdf, link: PdfLink): string {
  return pdf.items[link.page - 1]
    .filter((item) => (item.top + item.bottom) / 2 > link.top && (item.top + item.bottom) / 2 < link.bottom && item.right > link.left + 0.5 && item.left < link.right - 0.5)
    .sort((a, b) => a.left - b.left)
    .map((item) => {
      if (item.left >= link.left - 1 && item.right <= link.right + 1) return item.text;
      const font = FONTS[item.font];
      if (!font) return "";
      const run = font.layout(item.text);
      const scale = item.size / font.unitsPerEm;
      let x = item.left;
      let at = 0;
      let start = -1;
      let end = item.text.length;
      run.glyphs.forEach((glyph, index) => {
        if (start < 0 && x >= link.left - 1) start = at;
        if (end === item.text.length && x >= link.right - 1) end = at;
        x += run.positions[index].xAdvance * scale;
        at += String.fromCodePoint(...glyph.codePoints).length;
      });
      return start < 0 ? "" : item.text.slice(start, end);
    })
    .join("");
}

export async function inspectPdf(buffer: Buffer): Promise<InspectedPdf> {
  const document = await pdfjs.getDocument({ data: new Uint8Array(buffer), useSystemFonts: false, fontExtraProperties: true, verbosity: 0 }).promise;
  const pages: string[] = [];
  const items: PdfTextItem[][] = [];
  let pageHeight = 0;
  let pageWidth = 0;
  for (let index = 1; index <= document.numPages; index += 1) {
    const page = await document.getPage(index);
    const viewport = page.getViewport({ scale: 1 });
    pageHeight = viewport.height;
    pageWidth = viewport.width;
    await page.getOperatorList();
    const content = await page.getTextContent();
    const pageItems: PdfTextItem[] = [];
    for (const item of content.items) {
      if (!("str" in item) || item.str.trim().length === 0) continue;
      const size = Math.abs(item.transform[3]);
      const style = content.styles[item.fontName];
      const font = (page.commonObjs.get(item.fontName) as { name?: string }).name?.replace(/^[A-Z]{6}\+/, "") ?? item.fontName;
      const baseline = viewport.height - item.transform[5];
      pageItems.push({
        page: index,
        text: item.str,
        font,
        size,
        left: item.transform[4],
        right: item.transform[4] + item.width,
        top: baseline - style.ascent * size,
        bottom: baseline - style.descent * size,
      });
    }
    items.push(pageItems);
    pages.push(content.items.map((item) => ("str" in item ? item.str : "")).join(" "));
  }
  const outline: InspectedPdf["outline"] = [];
  const walk = async (entries: Awaited<ReturnType<pdfjs.PDFDocumentProxy["getOutline"]>> | null, depth: number) => {
    for (const entry of entries ?? []) {
      const destination = typeof entry.dest === "string" ? await document.getDestination(entry.dest) : entry.dest;
      const page = destination ? (await document.getPageIndex(destination[0] as never)) + 1 : 0;
      outline.push({ title: entry.title, depth, page });
      await walk(entry.items, depth + 1);
    }
  };
  await walk(await document.getOutline(), 0);
  const { info } = await document.getMetadata();
  return { document, pages, items, outline, info: info as Record<string, unknown>, pageHeight, pageWidth };
}

/** The text of the pages from the first outline entry titled `from` up to (excluding) the one titled `to`. */
export function sectionText(pdf: InspectedPdf, from: string, to?: string): string {
  const start = pdf.outline.find((entry) => entry.depth === 0 && entry.title === from)?.page;
  if (!start) throw new Error(`No bookmark ${from}`);
  const end = to ? pdf.outline.find((entry) => entry.depth === 0 && entry.title === to)?.page : pdf.pages.length + 1;
  if (!end) throw new Error(`No bookmark ${to}`);
  return normalized(pdf.pages.slice(start - 1, Math.max(start, end - 1)).join("\n"));
}

/** How often `id` occurs as a whole check ID (not as part of a longer ID). */
export function occurrences(text: string, id: string): number {
  const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return [...text.matchAll(new RegExp(`(?<![\\w.])${escaped}(?![\\w])(?!\\.\\w)`, "g"))].length;
}

/** Fill colours (lower-case hex) and drawn text of one page. */
export async function pageColours(pdf: InspectedPdf, pageNumber: number): Promise<Set<string>> {
  const page = await pdf.document.getPage(pageNumber);
  const operators = await page.getOperatorList();
  const colours = new Set<string>();
  operators.fnArray.forEach((fn, index) => {
    if (fn === pdfjs.OPS.setFillRGBColor || fn === pdfjs.OPS.setStrokeRGBColor) colours.add(String(operators.argsArray[index][0]).toLowerCase());
  });
  return colours;
}

/** Mean ink coverage (0–1) inside each text item's box, rendered at `scale`. */
export async function inkByItem(pdf: InspectedPdf, pageNumber: number, scale = 3): Promise<Array<{ item: PdfTextItem; ink: number }>> {
  const page = await pdf.document.getPage(pageNumber);
  const viewport = page.getViewport({ scale });
  const factory = (pdf.document as unknown as { canvasFactory: { create(width: number, height: number): { canvas: { width: number }; context: CanvasRenderingContext2D } } }).canvasFactory;
  const { canvas, context } = factory.create(viewport.width, viewport.height);
  await page.render({ canvasContext: context, viewport, canvas: canvas as never }).promise;
  const pixels = context.getImageData(0, 0, canvas.width, Math.floor(viewport.height)).data;
  return pdf.items[pageNumber - 1].map((item) => {
    let ink = 0;
    let count = 0;
    for (let y = Math.ceil(item.top * scale); y < Math.floor(item.bottom * scale); y += 1) {
      for (let x = Math.ceil(item.left * scale); x < Math.floor(item.right * scale); x += 1) {
        const offset = (y * canvas.width + x) * 4;
        ink += 1 - (pixels[offset] + pixels[offset + 1] + pixels[offset + 2]) / 765;
        count += 1;
      }
    }
    return { item, ink: count > 0 ? ink / count : 0 };
  });
}

export function contrast(foreground: string, background: string): number {
  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((offset) => {
      const value = parseInt(hex.slice(offset, offset + 2), 16) / 255;
      return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [light, dark] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}
