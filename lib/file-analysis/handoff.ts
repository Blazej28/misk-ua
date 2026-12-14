"use client";

import { normalizeSearchText } from "@/lib/search-text";
import { FA_INTENT } from "./texts";

/**
 * Przekazanie pliku z czatu MiSKI do ekranu „Analiza plików” (w pamięci karty – plik nigdzie nie jest wysyłany).
 */
let pending: { files: File[]; instruction: string } | null = null;

export function setPendingAnalysis(files: File[], instruction: string) {
  pending = { files, instruction };
}

export function takePendingAnalysis() {
  const p = pending;
  pending = null;
  return p;
}

/** Arkusz + polecenie typu „porównaj / zsumuj / posortuj…” → to zadanie dla Analizy plików, nie nowy dokument. */
export function isAnalysisRequest(fileName: string, text: string): boolean {
  if (!/\.(xlsx|xlsm|csv|tsv)$/i.test(fileName)) return false;
  return FA_INTENT.test(normalizeSearchText(text));
}
