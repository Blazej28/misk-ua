/**
 * Podział dokumentu na strony A4 (podgląd, PDF i druk liczą to samo).
 * Wszystkie wartości w pikselach CSS od góry treści dokumentu.
 */

/** Tabela z nagłówkiem powtarzanym na kolejnych stronach (np. pozycje faktury). */
export type RepeatHead = {
  /** Dół nagłówka tabeli (= góra pierwszego wiersza) */
  headBottom: number
  /** Dół tabeli */
  bottom: number
  /** Wysokość nagłówka, który trzeba dorysować na górze strony */
  height: number
}

/** Strona: fragment treści od „from” do „to” i (gdy strona zaczyna się w środku tabeli) jej nagłówek u góry. */
export type PageSlice = { from: number; to: number; head: number | null }

/**
 * Strony dokumentu: każda kończy się na ostatniej dozwolonej granicy (między wierszami / blokami), która się mieści.
 * – strona zaczynająca się w środku tabeli z powtarzanym nagłówkiem dostaje ten nagłówek (mniej miejsca na treść),
 * – nie wolno przeciąć tuż pod nagłówkiem tabeli (sam nagłówek na dole strony),
 * – granica nie bliżej niż 30% strony od jej początku (bez prawie pustych kartek);
 *   gdy nic się nie mieści (bardzo wysoki blok), cięcie na pełnej wysokości strony.
 */
export function planA4Pages(
  total: number,
  pageHeight: number,
  candidates: number[],
  heads: RepeatHead[] = [],
): PageSlice[] {
  const pages: PageSlice[] = []
  if (!(pageHeight > 0) || !(total > 0)) return [{ from: 0, to: Math.max(total, 0), head: null }]
  let start = 0
  // Tolerancja zaokrągleń: treść wystająca o 1–2 px nie robi nowej strony
  while (start < total - 2 && pages.length < 200) {
    const headIdx = pages.length ? heads.findIndex(h => start > h.headBottom + 1 && start < h.bottom - 1) : -1
    const head = headIdx >= 0 ? headIdx : null
    const avail = pageHeight - (head == null ? 0 : heads[head].height)
    const limit = start + avail
    if (limit >= total - 2) {
      pages.push({ from: start, to: total, head })
      break
    }
    const fit = candidates.filter(
      y => y > start + avail * 0.3 && y <= limit && !heads.some(h => Math.abs(y - h.headBottom) <= 1),
    )
    const end = fit.length ? fit[fit.length - 1] : limit
    pages.push({ from: start, to: end, head })
    start = end
  }
  return pages.length ? pages : [{ from: 0, to: total, head: null }]
}

/**
 * Miejsca, w których wolno przeciąć stronę: granice wierszy tabel (bez wierszy nagłówka), góra elementów
 * `data-pdf-break` i granice bloków `data-pdf-block` – ale nigdy w środku bloku (np. podsumowania stawek
 * czy szczegółów płatności). Uwzględnia pomniejszenie podglądu (na telefonie kartka jest zmniejszona).
 */
export function measureBreaks(root: HTMLElement): {
  total: number
  candidates: number[]
  heads: (RepeatHead & { table: number; left: number; width: number })[]
} {
  const rect = root.getBoundingClientRect()
  const total = root.offsetHeight
  const scale = total ? rect.height / total || 1 : 1
  const y = (v: number) => (v - rect.top) / scale
  const blocks: [number, number][] = []
  root.querySelectorAll<HTMLElement>('[data-pdf-block]').forEach(n => {
    const r = n.getBoundingClientRect()
    blocks.push([y(r.top), y(r.bottom)])
  })
  const ys = new Set<number>()
  for (const [a, b] of blocks) {
    ys.add(Math.round(a))
    ys.add(Math.round(b))
  }
  root.querySelectorAll<HTMLElement>('tbody tr, [data-pdf-break]').forEach(n => {
    const r = n.getBoundingClientRect()
    ys.add(Math.round(y(r.top)))
    if (n.tagName === 'TR') ys.add(Math.round(y(r.bottom)))
  })
  const candidates = [...ys]
    .filter(v => v > 0 && !blocks.some(([a, b]) => v > a + 1 && v < b - 1))
    .sort((a, b) => a - b)
  const heads: (RepeatHead & { table: number; left: number; width: number })[] = []
  root.querySelectorAll<HTMLTableElement>('table[data-repeat-head]').forEach((t, table) => {
    if (!t.tHead) return
    const tr = t.getBoundingClientRect()
    const hr = t.tHead.getBoundingClientRect()
    heads.push({
      table,
      headBottom: y(hr.bottom),
      bottom: y(tr.bottom),
      height: hr.height / scale,
      left: (tr.left - rect.left) / scale,
      width: tr.width / scale,
    })
  })
  return { total, candidates, heads }
}
