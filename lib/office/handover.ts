/**
 * Protokół przekazania dokumentów między klientem a biurem rachunkowym
 * (przyjęcie na początku współpracy, wydanie po jej zakończeniu – art. 76f ustawy o rachunkowości, umowa z biurem).
 */

export type HandoverDirection = 'to_office' | 'to_client'

export interface HandoverItem {
  name: string
  period: string
  form: 'paper' | 'electronic' | 'both'
  qty: string
  included: boolean
}

export const DIRECTION_LABEL: Record<HandoverDirection, string> = {
  to_office: 'Przyjęcie dokumentów przez biuro (początek współpracy)',
  to_client: 'Wydanie dokumentów klientowi (koniec współpracy)',
}

export const FORM_LABEL: Record<HandoverItem['form'], string> = {
  paper: 'papier',
  electronic: 'elektronicznie',
  both: 'papier i elektronicznie',
}

/** Typowa lista dokumentów; księgowa odznacza, czego nie ma, i dopisuje własne pozycje. */
export function defaultItems(opts: {
  books: 'kpir' | 'ryczalt' | 'full' | 'unknown'
  employees: boolean
}): HandoverItem[] {
  const it = (name: string, form: HandoverItem['form'] = 'both'): HandoverItem => ({
    name,
    period: '',
    form,
    qty: '',
    included: true,
  })
  const books =
    opts.books === 'full'
      ? 'Księgi rachunkowe: dziennik, księga główna, księgi pomocnicze, zestawienia obrotów i sald'
      : opts.books === 'ryczalt'
        ? 'Ewidencja przychodów (ryczałt)'
        : opts.books === 'kpir'
          ? 'Podatkowa księga przychodów i rozchodów (KPiR)'
          : 'Księgi / ewidencje podatkowe (KPiR, ewidencja przychodów albo księgi rachunkowe)'
  return [
    it(books),
    it('Rejestry VAT i pliki JPK_V7 z UPO', 'electronic'),
    it('Deklaracje i zeznania (PIT, CIT, VAT-UE, IFT) z UPO', 'electronic'),
    it('Dowody księgowe: faktury sprzedaży i zakupu, rachunki, noty', 'both'),
    it('Wyciągi bankowe i raporty kasowe'),
    it('Ewidencja środków trwałych i wyposażenia, tabele amortyzacji'),
    it('Umowy: leasing, najem, kredyty, pożyczki', 'paper'),
    it('Spis z natury (remanent)'),
    ...(opts.books === 'full' ? [it('Sprawozdania finansowe, uchwały i bilans otwarcia')] : []),
    ...(opts.employees
      ? [
          it('Dokumentacja kadrowa: akta osobowe, umowy, ewidencja czasu pracy', 'paper'),
          it('Listy płac, karty wynagrodzeń, PIT-11, PIT-4R'),
          it('Deklaracje ZUS (DRA, RCA, RSA) i zgłoszenia z potwierdzeniami', 'electronic'),
        ]
      : [it('Deklaracje ZUS właściciela (DRA) z potwierdzeniami', 'electronic')]),
    it('Pełnomocnictwa (UPL-1, PEL, ZAW-FA) – do odwołania albo złożenia', 'electronic'),
    it('Uprawnienia w KSeF – do nadania albo odebrania', 'electronic'),
  ]
}

export function cleanItems(raw: unknown): HandoverItem[] {
  return (Array.isArray(raw) ? raw : [])
    .slice(0, 60)
    .map(r => {
      const o = (r ?? {}) as Record<string, unknown>
      const s = (v: unknown, n: number) => (typeof v === 'string' ? v.trim().slice(0, n) : '')
      return {
        name: s(o.name, 300),
        period: s(o.period, 100),
        form: (['paper', 'electronic', 'both'].includes(String(o.form)) ? o.form : 'both') as HandoverItem['form'],
        qty: s(o.qty, 100),
        included: o.included !== false,
      }
    })
    .filter(i => i.name)
}

/** PP/kolejny/rok */
export function nextHandoverNumber(existing: string[], year: number): string {
  let max = 0
  for (const n of existing) {
    const m = /^PP\/(\d+)\/(\d{4})$/.exec(n)
    if (m && Number(m[2]) === year) max = Math.max(max, Number(m[1]))
  }
  return `PP/${max + 1}/${year}`
}
