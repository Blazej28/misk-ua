/**
 * Firma, do której trafia wiadomość z WhatsAppa bez nazwy firmy (osoba z kilkoma firmami).
 * Kolejność: firma domyślna ustawiona przez osobę (WhatsApp → „Mój numer” → „Firma domyślna na WhatsAppie”),
 * potem firma z ostatniej wiadomości z tego numeru, na końcu pierwsza z listy.
 * Nazwa firmy w treści wiadomości wybiera firmę wcześniej (matchCompanyInText) – tu jej nie ma.
 */
export function pickDefaultCompany<C extends { id: string }>(
  companies: C[],
  preferredId: string | null | undefined,
  lastUsedId: string | null | undefined,
): C | null {
  if (!companies.length) return null
  if (companies.length === 1) return companies[0]
  return companies.find(c => c.id === preferredId) ?? companies.find(c => c.id === lastUsedId) ?? companies[0]
}

/** Lista firm z firmą domyślną na początku (lista „Która firma?” i kolejność odpowiedzi). */
export function defaultFirst<C extends { id: string }>(companies: C[], preferredId: string | null | undefined): C[] {
  const i = preferredId ? companies.findIndex(c => c.id === preferredId) : -1
  if (i <= 0) return companies
  return [companies[i], ...companies.slice(0, i), ...companies.slice(i + 1)]
}

/** MiSKa pyta o firmę domyślną najwyżej raz na tyle dni. */
export const DEFAULT_ASK_EVERY_MS = 7 * 24 * 60 * 60 * 1000

/** Czy dopisać do odpowiedzi pytanie o firmę domyślną (kilka firm, brak wyboru, nie pytała w ostatnich 7 dniach). */
export function shouldAskDefault(
  companiesCount: number,
  defaultCompanyId: string | null | undefined,
  askedAt: string | null | undefined,
  now = Date.now(),
): boolean {
  if (companiesCount < 2 || defaultCompanyId) return false
  const t = askedAt ? new Date(askedAt).getTime() : NaN
  return !(t && now - t < DEFAULT_ASK_EVERY_MS)
}

/** Pytanie dopisywane pod odpowiedzią MiSKi. */
export function askDefaultText(companies: { name: string }[]): string {
  const list = companies.map((c, i) => `${i + 1}. ${c.name}`).join('\n')
  return (
    'P.S. У вас кілька компаній. Про яку запитувати, якщо ви не вкажете назву? Дайте відповідь, напр. «ОСНОВНА 1»:\n' +
    list +
    '\nЗмінити це можна також у застосунку: WhatsApp → «Мій номер» → «Основна компанія у WhatsApp».'
  )
}

/**
 * Odpowiedź „ОСНОВНА 2” / „основна Майстер” / „компанія основна 2” (działa też polskie „DOMYŚLNA 2”).
 * null = to nie jest ta komenda; { company: null } = komenda bez poprawnego wyboru.
 */
export function parseDefaultCommand<C extends { id: string; name: string }>(
  body: string,
  companies: C[],
  matchByName: (text: string, companies: C[]) => C | null,
): { company: C | null } | null {
  const m = body
    .trim()
    .match(/^(?:(?:firma|компанія|фірма)\s+)?(?:domy(?:s|ś)ln(?:a|ą)|основна|основная)\s*[:\-–]?\s*(.*)$/i)
  if (!m) return null
  const rest = m[1].trim().replace(/[.!]+$/, '')
  if (/^\d+$/.test(rest)) {
    const n = Number(rest)
    return { company: n >= 1 && n <= companies.length ? companies[n - 1] : null }
  }
  return { company: rest ? matchByName(rest, companies) : null }
}
