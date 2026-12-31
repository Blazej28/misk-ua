/**
 * Wiadomości głosowe (WhatsApp i panel): rozpoznanie, czego chce osoba, wychwycenie danych, które
 * transkrypcja mogła przekręcić (kwoty, numery, kontrahenci, dane osobowe), i tekst potwierdzenia.
 *
 * Plik jest identyczny w PL, SK i UA – słowa i teksty kraju są w voice-locale.ts (jedyny plik różny).
 * Bez dostępu do bazy, żeby dało się go testować.
 */

/** Co ma zrobić nagranie. Akcje zapisujące dane (faktura, koszt projektu) wymagają potwierdzenia przy wątpliwościach. */
export type VoiceIntent = 'invoice' | 'tax' | 'project_cost' | 'purchase_notice' | 'contract' | 'accountant' | 'other'

export type FindingKind = 'amount' | 'id_number' | 'document_number' | 'personal' | 'contractor' | 'unclear'

export interface VoiceFinding {
  kind: FindingKind
  /** Etykieta do potwierdzenia, np. „Kwota”, „NIP”, „Kontrahent” */
  label: string
  value: string
}

export interface VoiceLocale {
  /** Kod języka transkrypcji (pl, sk, uk) i znacznik dla przeglądarki */
  lang: string
  bcp47: string
  /** Polecenie dla modelu transkrypcji (w języku wersji) */
  transcribePrompt: string
  /** Słowa, którymi model zgłasza brak mowy */
  silence: RegExp
  /** Kod waluty kraju i słowa waluty w mowie (po normalizacji: małe litery, bez akcentów) */
  currency: string
  currencyWords: string
  numberLocale: string
  timeZone: string
  /** Numery identyfikacyjne kraju (np. NIP 10 cyfr, PESEL 11) */
  idNumbers: { label: string; digits: number; before?: RegExp }[]
  /** Wzorce intencji na tekście znormalizowanym (router normalizeText) */
  intents: { invoice: RegExp; projectCost: RegExp; contract: RegExp; accountant: RegExp }
  /** Słowa przed nazwą kontrahenta („dla”, „od”, „na rzecz”) – na tekście oryginalnym */
  contractorBefore: RegExp
  /** Słowo „projekt” w odmianie i słowa przed opisem kosztu („za”, „na”) – na tekście znormalizowanym */
  projectWord: RegExp
  costTitleBefore: RegExp
  yes: RegExp
  no: RegExp
  labels: Record<FindingKind | 'iban' | 'email' | 'phone', string>
  texts: {
    failed: string
    header: string
    check: string
    company: string
    pickCompany: (list: string) => string
    footer: string
    cancelled: string
    forwardedVoice: (company: string) => string
    nothingToForward: string
    projectCostAdded: (amount: string, project: string, title: string) => string
    projectCostMissingAmount: string
    projectCostNoProject: (names: string) => string
    projectCostNoProjects: string
    projectCostForbidden: string
    projectCostError: string
    voiceFromWhatsApp: string
    voiceFromPanel: string
    transcriptLabel: string
    listenLabel: string
    noteLabel: string
    threadPrefix: string
    panelCheck: string
    otherCompany: (name: string) => string
    panelForwarded: string
  }
}

const WRITE_INTENTS: VoiceIntent[] = ['invoice', 'project_cost', 'purchase_notice']

/** Czy intencja zapisuje dane w programie (wtedy wątpliwe kwoty i numery trzeba potwierdzić). */
export function isWriteIntent(intent: VoiceIntent): boolean {
  return WRITE_INTENTS.includes(intent)
}

/**
 * Intencja nagrania. `known` to wyniki istniejących rozpoznań (router intencji podatkowych,
 * prośba o fakturę, prefiks „do księgowej”) – używamy ich, zamiast budować drugi router.
 */
export function detectVoiceIntent(
  normalized: string,
  L: VoiceLocale,
  known: { accountant: boolean; invoice: boolean; tax: boolean; purchaseNotice?: boolean },
): VoiceIntent {
  const t = normalized.trim()
  if (!t) return 'other'
  if (known.accountant || L.intents.accountant.test(t)) return 'accountant'
  if (L.intents.projectCost.test(t)) return 'project_cost'
  // zapowiedź zakupu po wyjściu ze sklepu (lib/purchases) – rozpoznanie z akcji WhatsApp
  if (known.purchaseNotice) return 'purchase_notice'
  if (known.invoice || L.intents.invoice.test(t)) return 'invoice'
  if (known.tax) return 'tax'
  if (L.intents.contract.test(t)) return 'contract'
  return 'other'
}

/** Liczba z mowy („1 200,50”, „1200.5”) → number. */
export function parseAmount(raw: string): number | null {
  const s = raw.replace(/[\s ]/g, '')
  if (!s) return null
  // „1.200,50” → przecinek dziesiętny; „1,200.50” → kropka dziesiętna
  let n: string
  if (/,\d{1,2}$/.test(s)) n = s.replace(/\./g, '').replace(',', '.')
  else if (/\.\d{1,2}$/.test(s)) n = s.replace(/,/g, '')
  else n = s.replace(/[.,]/g, '')
  const v = Number(n)
  return Number.isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : null
}

export function formatAmount(v: number, L: VoiceLocale): string {
  return v.toLocaleString(L.numberLocale, { style: 'currency', currency: L.currency })
}

const NUM = String.raw`\d{1,3}(?:[  ]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?`

/** Kwoty z walutą („500 zł”, „1 200,50 PLN”, „€ 30”). */
export function findAmounts(normalized: string, L: VoiceLocale): { value: number; text: string }[] {
  const re = new RegExp(
    String.raw`(?:^|[^\d])(${NUM})\s*(?:${L.currencyWords})(?![\p{L}])|(?:${L.currencyWords})\s*(${NUM})`,
    'gu',
  )
  const out: { value: number; text: string }[] = []
  for (const m of normalized.matchAll(re)) {
    const raw = m[1] ?? m[2]
    const v = parseAmount(raw)
    if (v !== null && !out.some(o => o.value === v)) out.push({ value: v, text: formatAmount(v, L) })
  }
  return out
}

/**
 * Dane, które transkrypcja mogła przekręcić, a od których zależy wynik: kwoty, numery identyfikacyjne
 * (NIP, PESEL, IČO, ЄДРПОУ…), numery dokumentów, rachunki, e-maile, telefony, kontrahenci i fragmenty
 * oznaczone przez model jako niewyraźne („[?]”).
 */
export function findSensitive(text: string, normalized: string, L: VoiceLocale): VoiceFinding[] {
  const out: VoiceFinding[] = []
  const add = (kind: FindingKind, label: string, value: string) => {
    const v = value.trim()
    if (v && !out.some(f => f.kind === kind && f.value === v)) out.push({ kind, label, value: v })
  }
  for (const a of findAmounts(normalized, L)) add('amount', L.labels.amount, a.text)

  // rachunek bankowy (IBAN albo 26 cyfr)
  for (const m of text.matchAll(/\b(?:[A-Z]{2}\s?)?\d{2}(?:[ ]?\d{4}){4,7}\b/g)) {
    if (m[0].replace(/\D/g, '').length >= 20) add('personal', L.labels.iban, m[0])
  }
  for (const m of text.matchAll(/[\w.+-]+@[\w-]+\.[\w.-]+/g)) add('personal', L.labels.email, m[0])

  // ciągi cyfr (ze spacjami lub myślnikami w środku): numery identyfikacyjne i telefony
  const withoutIban = text.replace(/\b(?:[A-Z]{2}\s?)?\d{2}(?:[ ]?\d{4}){4,7}\b/g, ' ')
  for (const m of withoutIban.matchAll(/(\+?\d[\d \-]{6,16}\d)/g)) {
    const raw = m[1]
    const digits = raw.replace(/\D/g, '')
    if (raw.startsWith('+')) {
      add('personal', L.labels.phone, raw.trim())
      continue
    }
    const id = L.idNumbers.find(
      n =>
        n.digits === digits.length &&
        (!n.before || n.before.test(withoutIban.slice(Math.max(0, (m.index ?? 0) - 30), m.index))),
    )
    if (id) add('id_number', id.label, digits)
    else if (digits.length === 9) add('personal', L.labels.phone, raw.trim())
  }
  // numery dokumentów: FV/12/2026, 12/11/2026, F-2026-0012, nr 145
  for (const m of text.matchAll(
    /\b(?:[A-Za-zА-Яа-яІіЇїЄєҐґ]{1,6}[ ]?[\/-][ ]?)?\d{1,6}(?:[ ]?[\/-][ ]?[A-Za-z0-9]{1,6}){1,3}\b/g,
  )) {
    if (/^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}$/.test(m[0]) && !/\//.test(m[0])) continue
    add('document_number', L.labels.document_number, m[0].replace(/\s+/g, ''))
  }
  // kontrahent: 1–4 słowa z wielkiej litery po „dla”, „od”, „na rzecz”…
  const cre = new RegExp(
    String.raw`(?:^|\s)(?:${L.contractorBefore.source})\s+((?:[\p{Lu}][\p{L}\-.&]*\.?(?:\s+|$)){1,4})`,
    'gu',
  )
  for (const m of text.matchAll(cre)) {
    // bez etykiet numerów, które stoją zaraz po nazwie („Kowalski Budownictwo NIP …”)
    const words = m[1]
      .trim()
      .replace(/[.,;:]$/, '')
      .split(/\s+/)
    const labels = new Set([...L.idNumbers.map(n => n.label.toLowerCase()), 'iban', 'nr'])
    while (words.length && labels.has(words[words.length - 1].toLowerCase().replace(/[.:]$/, ''))) words.pop()
    const name = words.join(' ')
    if (name.length >= 2) add('contractor', L.labels.contractor, name)
  }
  if (/\[\?\]|\(\?\)/.test(text))
    add('unclear', L.labels.unclear, text.match(/[^.?!\n]*\[\?\][^.?!\n]*/)?.[0]?.trim() || '[?]')
  return out
}

export interface VoiceAssessment {
  intent: VoiceIntent
  findings: VoiceFinding[]
  /** Pytamy o potwierdzenie przed wykonaniem */
  needsConfirmation: boolean
}

/**
 * Potwierdzenie przed wykonaniem: akcja zapisująca dane i w nagraniu są kwoty, numery, kontrahent,
 * dane osobowe albo niewyraźny fragment; także gdy osoba ma kilka firm i nie powiedziała której.
 */
export function assessVoice(opts: {
  intent: VoiceIntent
  findings: VoiceFinding[]
  companiesCount: number
  companyNamed: boolean
}): VoiceAssessment {
  const write = isWriteIntent(opts.intent)
  const doubtful = opts.findings.length > 0
  const companyUnclear = opts.companiesCount > 1 && !opts.companyNamed
  return { intent: opts.intent, findings: opts.findings, needsConfirmation: write && (doubtful || companyUnclear) }
}

/** Treść prośby o potwierdzenie (WhatsApp). `companies[0]` to firma domyślna (TAK). */
export function confirmationText(
  opts: { transcript: string; findings: VoiceFinding[]; companies: { name: string }[]; companyNamed: boolean },
  L: VoiceLocale,
): string {
  const lines = [L.texts.header, `„${opts.transcript.trim()}”`]
  if (opts.findings.length) {
    lines.push('', L.texts.check)
    for (const f of opts.findings.slice(0, 8)) lines.push(`• ${f.label}: ${f.value}`)
  }
  if (opts.companies.length > 1 && !opts.companyNamed) {
    lines.push(
      '',
      L.texts.pickCompany(
        opts.companies
          .slice(0, 9)
          .map((c, i) => `${i + 1} – ${c.name}`)
          .join('\n'),
      ),
    )
  } else if (opts.companies[0]) {
    lines.push('', `${L.texts.company} ${opts.companies[0].name}`)
  }
  lines.push('', L.texts.footer)
  return lines.join('\n')
}

/** Podpowiedź w czacie panelu: transkrypcja jest w polu pytania, co sprawdzić przed wysłaniem. */
export function panelHint(findings: VoiceFinding[], otherCompany: string | null, L: VoiceLocale): string {
  const lines = [L.texts.panelCheck, ...findings.slice(0, 8).map(f => `• ${f.label}: ${f.value}`)]
  if (otherCompany) lines.push('', L.texts.otherCompany(otherCompany))
  return lines.join('\n')
}

export type ConfirmationReply = { kind: 'yes' } | { kind: 'no' } | { kind: 'company'; index: number }

/** Odpowiedź na prośbę o potwierdzenie: TAK, NIE albo numer firmy z listy; null = nowa wiadomość (poprawka). */
export function parseConfirmationReply(
  normalized: string,
  L: VoiceLocale,
  companiesCount: number,
): ConfirmationReply | null {
  const t = normalized.trim().replace(/[.!👍✅\s]+$/u, '')
  if (!t) return null
  const num = t.match(/^(\d{1,2})$/)
  if (num) {
    const i = Number(num[1]) - 1
    return i >= 0 && i < companiesCount ? { kind: 'company', index: i } : null
  }
  if (L.yes.test(t)) return { kind: 'yes' }
  if (L.no.test(t)) return { kind: 'no' }
  return null
}

/** Koszt do projektu z polecenia („dodaj koszt 500 zł do projektu Remont za farby”). */
export function parseProjectCost(
  text: string,
  normalized: string,
  L: VoiceLocale,
): { amount: number | null; title: string } {
  const amounts = findAmounts(normalized, L)
  let amount: number | null = amounts[0]?.value ?? null
  if (amount === null) {
    // bez waluty: pierwsza liczba, która nie jest datą ani numerem
    const m = normalized.match(/(?:^|\s)(\d+(?:[.,]\d{1,2})?)(?=\s|$)/)
    amount = m ? parseAmount(m[1]) : null
  }
  const tm = normalized.match(new RegExp(String.raw`(?:^|\s)(?:${L.costTitleBefore.source})\s+(.{3,})$`, 'u'))
  let title = tm ? tm[1] : ''
  // tytuł z oryginalnego tekstu (z wielkimi literami i znakami), ta sama długość od końca
  if (title && text.length === normalized.length) title = text.slice(text.length - title.length)
  title = title
    .replace(new RegExp(String.raw`\s*(?:${NUM})\s*(?:${L.currencyWords})?\s*$`, 'u'), '')
    .replace(/[.!]+$/, '')
    .trim()
  if (!title || L.projectWord.test(title.toLowerCase())) title = text.trim().slice(0, 120)
  return { amount, title: title.slice(0, 300) }
}

/** Ile dni trzymamy nagrania (transkrypcja zostaje w historii rozmowy). */
export const VOICE_RETENTION_DAYS = 90
/** Ile minut czekamy na odpowiedź TAK / NIE / numer firmy. */
export const VOICE_CONFIRM_MINUTES = 30
/** Nagranie z panelu: najwyżej 4 MB (limit treści żądania w Vercel), ok. 15 minut przy 32 kb/s. */
export const PANEL_VOICE_MAX_BYTES = 4 * 1024 * 1024
export const PANEL_VOICE_MAX_SECONDS = 300
