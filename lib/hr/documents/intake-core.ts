/**
 * Dopasowanie osoby z kartoteki do dokumentu przysłanego WhatsAppem (logika bez bazy, testowana).
 * Najpierw imię i nazwisko z podpisu wiadomości („badania Jan Kowalski”), potem odczytane z dokumentu.
 * Litery dowolnego alfabetu (PL, SK, UA – także cyrylica).
 */
export const nameTokens = (s: string | null | undefined) =>
  (s ?? '')
    .toLocaleLowerCase()
    .replace(/ł/g, 'l')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)

export interface IntakeWorker {
  id: string
  first_name: string
  last_name: string
}

const hasAll = (needle: string, hay: string[]) => {
  const t = nameTokens(needle)
  return t.length > 0 && t.every(x => hay.includes(x))
}

/** Osoba wskazana w tekście: pełne imię i nazwisko (pewne) albo jedno pasujące nazwisko. */
export function workerFromText(
  text: string | null | undefined,
  workers: IntakeWorker[],
): { worker: IntakeWorker; sure: boolean } | null {
  const hay = nameTokens(text)
  if (!hay.length) return null
  const full = workers.filter(w => hasAll(w.last_name, hay) && hasAll(w.first_name, hay))
  if (full.length === 1) return { worker: full[0], sure: true }
  if (full.length > 1) return null
  const last = workers.filter(w => hasAll(w.last_name, hay))
  if (last.length === 1) return { worker: last[0], sure: true }
  return null
}

/** Osoba dla dokumentu: podpis wiadomości ma pierwszeństwo, potem imię i nazwisko odczytane przez AI. */
export function pickWorker(
  caption: string,
  reading: { first_name: string | null; last_name: string | null },
  workers: IntakeWorker[],
) {
  return (
    workerFromText(caption, workers) ??
    workerFromText(`${reading.first_name ?? ''} ${reading.last_name ?? ''}`, workers)
  )
}

/** Imię i nazwisko z podpisu po odrzuceniu słów o rodzaju dokumentu (do odpowiedzi „nie znalazłam …”). */
export function nameFromCaption(caption: string, hint: RegExp) {
  const words = caption
    .split(/\s+/)
    .filter(w => w && !hint.test(w.toLocaleLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l')))
    .filter(w => /^\p{Lu}/u.test(w))
  return words.length ? words.join(' ') : null
}
