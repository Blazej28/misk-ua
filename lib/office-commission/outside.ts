/**
 * Usługi księgowe fakturowane poza MiSK (od 17.12.2026) – czyste funkcje, bez bazy.
 *
 * Firma w MiSK dostaje fakturę zakupu (KSeF, zdjęcie, mail) za usługi księgowe, kadrowe albo podatkowe, która nie
 * została wystawiona w programie (brak misk_sales_invoice_id). To znak, że biuro fakturuje klienta „z boku”, więc MiSK
 * nie dostaje swojej opłaty 11%. Wykryte faktury trafiają do panelu superadmina „Opłata biur”.
 */

/** Od kiedy liczymy (data wystawienia faktury zakupu). */
export const OUTSIDE_FROM_DEFAULT = '2026-12-17'

/** Zwykłe litery bez polskich znaków, małe, pojedyncze spacje. */
export function plainText(v: unknown): string {
  return String(v ?? '')
    .toLowerCase()
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Frazy (bez polskich znaków) oznaczające usługi księgowe, kadrowe i podatkowe. */
const SERVICE_PATTERNS: { re: RegExp; label: string }[] = [
  { re: /uslug\w* (ksiegow|rachunkow|kadrow|placow|podatkow)/, label: 'usługi księgowe / kadrowe / podatkowe' },
  {
    re: /(prowadzeni\w*|obslug\w*) (ksiag|ksiegow|rachunkow|kpir|ewidencj|kadr|plac|podatkow|biura rachunk)/,
    label: 'prowadzenie / obsługa księgowości',
  },
  { re: /\bbiur\w* rachunkow/, label: 'biuro rachunkowe' },
  { re: /\bksiegowos\w*/, label: 'księgowość' },
  { re: /\brachunkowos\w*/, label: 'rachunkowość' },
  { re: /\bkpir\b|ksieg\w* przychodow/, label: 'KPiR' },
  { re: /ewidencj\w* przychodow/, label: 'ewidencja przychodów' },
  { re: /pelna? ksiegowos|ksiag\w* rachunkow|ksieg\w* handlow/, label: 'pełna księgowość' },
  { re: /kadr\w* i plac|kadrowo[- ]placow|naliczani\w* (wynagrodzen|plac)|listy? plac/, label: 'kadry i płace' },
  { re: /doradztw\w* podatkow|doradc\w* podatkow/, label: 'doradztwo podatkowe' },
  { re: /(rozliczeni\w*|sporzadzeni\w*|zeznani\w*) (pit|cit|vat|zus|roczn|deklarac)/, label: 'rozliczenia podatkowe' },
  { re: /(deklaracj\w*|jpk) (vat|pit|cit|zus)|\bjpk_v7|sprawozdani\w* finansow/, label: 'deklaracje i sprawozdania' },
  { re: /abonament\w* (ksiegow|rachunkow|biura)/, label: 'abonament księgowy' },
]

/** Pierwsza pasująca fraza z tekstu (nazwy pozycji, opis) albo null. */
export function accountingServiceMatch(texts: unknown[]): string | null {
  for (const t of texts) {
    const p = plainText(t)
    if (!p) continue
    for (const s of SERVICE_PATTERNS) if (s.re.test(p)) return s.label
  }
  return null
}

/** Nazwy pozycji z XML faktury KSeF (FA(2)/FA(3): element P_7). */
export function invoiceItemNames(xml: string | null | undefined, max = 50): string[] {
  if (!xml) return []
  const out: string[] = []
  const re = /<(?:\w+:)?P_7>([\s\S]*?)<\/(?:\w+:)?P_7>/g
  let m: RegExpExecArray | null
  while ((m = re.exec(xml)) && out.length < max) out.push(decodeXml(m[1]))
  return out
}

function decodeXml(s: string) {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .trim()
}

/**
 * Czy faktura zakupu to usługa księgowa wystawiona poza MiSK: tylko zakupy (Subject2), bez powiązania z fakturą
 * wystawioną w programie, z datą od `from`. Szukamy w nazwach pozycji, opisie i nazwie sprzedawcy.
 */
export function outsideAccountingMatch(
  inv: {
    subject_type?: string | null
    misk_sales_invoice_id?: string | null
    issue_date?: string | null
    seller_name?: string | null
    ai_description?: string | null
    notes?: string | null
    xml_content?: string | null
  },
  from: string,
): string | null {
  if (inv.subject_type && inv.subject_type !== 'Subject2') return null
  if (inv.misk_sales_invoice_id) return null
  if (!inv.issue_date || String(inv.issue_date).slice(0, 10) < from) return null
  const items = accountingServiceMatch(invoiceItemNames(inv.xml_content))
  if (items) return items
  const desc = accountingServiceMatch([inv.ai_description, inv.notes])
  if (desc) return desc
  const seller = accountingServiceMatch([inv.seller_name])
  return seller ? `sprzedawca: ${seller}` : null
}
