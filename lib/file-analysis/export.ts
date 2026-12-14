import { buildXlsxBook, type XCell } from "@/lib/export/xlsx-write";
import type { ResultSheet, Value } from "./types";
import { isEmpty, text, toNum } from "./values";
import { numericColumns } from "./engine";

/** Eksport wyniku analizy: Excel (arkusz na część), CSV (pierwszy arkusz albo wszystkie jeden pod drugim), PDF. */

function widths(s: ResultSheet): number[] {
  return s.columns.map((c, i) => {
    let w = c.length;
    for (const r of s.rows.slice(0, 300)) w = Math.max(w, text(r[i]).length);
    return Math.min(60, Math.max(8, w + 2));
  });
}

export function resultToXlsx(sheets: ResultSheet[]): Uint8Array {
  return buildXlsxBook(
    sheets.map((s) => {
      const last = s.rows.length - 1;
      const rows: XCell[][] = [
        s.columns.map((c) => ({ v: c, bold: true })),
        ...s.rows.map((r, ri) =>
          r.map((v): XCell => {
            const cell = typeof v === "boolean" ? (v ? "ТАК" : "НІ") : v;
            return s.totalRow && ri === last && cell !== null
              ? { v: cell, bold: true }
              : cell;
          }),
        ),
      ];
      return { name: s.name, rows, widths: widths(s) };
    }),
  );
}

const csvCell = (v: Value, decimalComma: boolean) => {
  if (v === null || v === undefined) return "";
  let s =
    typeof v === "number" && decimalComma
      ? String(v).replace(".", ",")
      : String(v);
  if (/[";\n\r]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
};

/** CSV dla Excela: średnik, przecinek dziesiętny, BOM (polskie znaki). Kilka arkuszy = jeden pod drugim z nazwą. */
export function resultToCsv(
  sheets: ResultSheet[],
  decimalComma = true,
): Uint8Array {
  const lines: string[] = [];
  sheets.forEach((s, i) => {
    if (sheets.length > 1) {
      if (i) lines.push("");
      lines.push(csvCell(s.name, decimalComma));
    }
    lines.push(s.columns.map((c) => csvCell(c, decimalComma)).join(";"));
    for (const r of s.rows)
      lines.push(r.map((v) => csvCell(v, decimalComma)).join(";"));
  });
  return new TextEncoder().encode(`﻿${lines.join("\r\n")}`);
}

export interface PdfTexts {
  page: (n: number, of: number) => string;
  generated: string;
}

/** PDF A4 poziomo: tytuł, tabela z powtarzanym nagłówkiem, kwoty do prawej, wiersz „Razem” pogrubiony. */
export async function resultToPdf(
  sheets: ResultSheet[],
  title: string,
  fonts: { regular: Uint8Array; bold: Uint8Array },
  t: PdfTexts,
  locale: string,
): Promise<Uint8Array> {
  const { PDFDocument, rgb } = await import("pdf-lib");
  const fontkit = (await import("@pdf-lib/fontkit")).default;
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const regular = await doc.embedFont(fonts.regular, { subset: true });
  const bold = await doc.embedFont(fonts.bold, { subset: true });
  doc.setTitle(title);
  const W = 841.89;
  const H = 595.28;
  const M = 32;
  const size = 8;
  const lineH = 12;
  const fmt = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const pages: ReturnType<typeof doc.addPage>[] = [];

  const fit = (s: string, font: typeof regular, width: number) => {
    if (font.widthOfTextAtSize(s, size) <= width) return s;
    let k = s.length;
    while (k > 1 && font.widthOfTextAtSize(`${s.slice(0, k)}…`, size) > width)
      k--;
    return `${s.slice(0, k)}…`;
  };

  for (const s of sheets) {
    const nums = new Set(numericColumns(s));
    const cellText = (v: Value, i: number) => {
      if (isEmpty(v)) return "";
      if (typeof v === "boolean") return v ? "X" : "";
      const n = nums.has(i) ? toNum(v) : null;
      return n !== null && typeof v === "number" ? fmt.format(n) : text(v);
    };
    // szerokości kolumn proporcjonalnie do treści
    const natural = s.columns.map((c, i) => {
      let w = bold.widthOfTextAtSize(c, size);
      for (const r of s.rows.slice(0, 200))
        w = Math.max(w, regular.widthOfTextAtSize(cellText(r[i], i), size));
      return Math.min(220, w + 8);
    });
    const total = natural.reduce((a, b) => a + b, 0);
    const scale = Math.min(1, (W - 2 * M) / total);
    const cw = natural.map((w) => w * scale);

    let page = doc.addPage([W, H]);
    pages.push(page);
    let y = H - M;
    const head = () => {
      page.drawText(
        fit(
          sheets.length > 1 ? `${title} – ${s.name}` : title,
          bold,
          W - 2 * M,
        ),
        {
          x: M,
          y: y - 12,
          size: 12,
          font: bold,
        },
      );
      y -= 28;
      let x = M;
      page.drawRectangle({
        x: M,
        y: y - 3,
        width: W - 2 * M,
        height: lineH + 2,
        color: rgb(0.92, 0.93, 0.96),
      });
      s.columns.forEach((c, i) => {
        page.drawText(fit(c, bold, cw[i] - 4), {
          x: x + 2,
          y,
          size,
          font: bold,
        });
        x += cw[i];
      });
      y -= lineH + 2;
    };
    head();
    s.rows.forEach((r, ri) => {
      if (y < M + 20) {
        page = doc.addPage([W, H]);
        pages.push(page);
        y = H - M;
        head();
      }
      const isTotal = s.totalRow && ri === s.rows.length - 1;
      const font = isTotal ? bold : regular;
      if (isTotal)
        page.drawLine({
          start: { x: M, y: y + lineH - 2 },
          end: { x: W - M, y: y + lineH - 2 },
          thickness: 0.6,
        });
      else if (ri % 2 === 1)
        page.drawRectangle({
          x: M,
          y: y - 3,
          width: W - 2 * M,
          height: lineH,
          color: rgb(0.97, 0.97, 0.98),
        });
      let x = M;
      r.forEach((v, i) => {
        const s2 = fit(cellText(v, i), font, cw[i] - 4);
        const right = nums.has(i) && typeof v === "number";
        const tx = right
          ? x + cw[i] - 2 - font.widthOfTextAtSize(s2, size)
          : x + 2;
        page.drawText(s2, { x: tx, y, size, font });
        x += cw[i];
      });
      y -= lineH;
    });
  }
  pages.forEach((p, i) => {
    p.drawText(t.generated, {
      x: M,
      y: 16,
      size: 7,
      font: regular,
      color: rgb(0.45, 0.45, 0.5),
    });
    const label = t.page(i + 1, pages.length);
    p.drawText(label, {
      x: W - M - regular.widthOfTextAtSize(label, 7),
      y: 16,
      size: 7,
      font: regular,
      color: rgb(0.45, 0.45, 0.5),
    });
  });
  return doc.save();
}

export function downloadBytes(bytes: Uint8Array, name: string, mime: string) {
  const blob = new Blob([bytes as BlobPart], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export const safeName = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ł/g, "l")
    .replace(/Ł/g, "L")
    .replace(/[^\w.-]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 80) || "rezultat";
