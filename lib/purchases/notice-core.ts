/**
 * Zapowiedzi zakupów – czyste funkcje (bez serwera), identyczne w PL, SK i UA.
 *
 * Pracownik po wyjściu ze sklepu mówi/pisze: „byłem w Bricomanie, zakupy za 368,49 zł na budowę X, kołki ok. 95 zł na budowę Y”.
 * Zapowiedź czeka na fakturę. Faktura pasuje, gdy zgadza się sprzedawca (nazwa), kwota brutto i data:
 *  - pewne (sprzedawca + kwota co do grosza + data od dnia przed zakupem do 3 dni po, jedyna para) → faktura opisuje się sama,
 *  - prawdopodobne → podpowiedź w „Do opisu” do potwierdzenia.
 * Kraj (waluta, słowa, teksty) jest tylko w notice-texts.ts.
 */

import { round2 } from '@/lib/utils'

export interface NoticeSplit {
  item: string
  amount: number | null
  project_id: string | null
  project_text: string | null
}

export interface NoticeDraft {
  seller: string | null
  gross: number | null
  /** YYYY-MM-DD */
  date: string
  project_id: string | null
  project_text: string | null
  splits: NoticeSplit[]
}

export interface NoticeForMatch {
  id: string
  seller: string | null
  gross_amount: number | string | null
  currency: string | null
  purchase_date: string
  rejected_invoice_ids?: string[] | null
}

export interface InvoiceForMatch {
  id: string
  seller_name: string | null
  gross_amount: number | string | null
  currency: string | null
  issue_date: string | null
}

export function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000)
}

/** Słowa formy prawnej i ogólne (PL, SK, UA, EN) – pasowałyby do każdego sprzedawcy. */
const STOP = new Set([
  'sp',
  'z',
  'o',
  'oo',
  'zoo',
  'spolka',
  'spolki',
  'ograniczona',
  'ograniczona',
  'odpowiedzialnoscia',
  'akcyjna',
  'jawna',
  'komandytowa',
  'sa',
  'sk',
  'ska',
  'polska',
  'poland',
  'group',
  'grupa',
  'sklep',
  'market',
  'hurtownia',
  'firma',
  'handel',
  'uslugi',
  'w',
  'we',
  'na',
  'i',
  'the',
  'and',
  'sro',
  'spol',
  'as',
  'slovensko',
  'slovakia',
  'obchod',
  'predajna',
  'a',
  'tov',
  'тов',
  'пп',
  'фоп',
  'приватне',
  'підприємство',
  'товариство',
  'обмеженою',
  'відповідальністю',
  'україна',
  'ukraine',
  'магазин',
  'llc',
  'ltd',
  'gmbh',
  'co',
  'kg',
])

/** Słowa bez znaków diakrytycznych, małymi literami; litery dowolnego alfabetu (łacinka, cyrylica). */
export function normWords(s: string | null | undefined): string[] {
  return (s ?? '')
    .toLowerCase()
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .normalize('NFC')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(w => w && !STOP.has(w))
}

const commonPrefix = (a: string, b: string) => {
  let i = 0
  while (i < a.length && i < b.length && a[i] === b[i]) i++
  return i
}

/** Ta sama nazwa mimo odmiany („Bricomanie” = „BRICOMAN”, „Castoramie” = „Castorama”, „Епіцентрі” = „Епіцентр”). */
function wordsMatch(a: string, b: string, loose = false): boolean {
  if (a === b) return true
  const min = Math.min(a.length, b.length)
  if (min < (loose ? 4 : 3)) return false
  if (min === 3) return false
  return commonPrefix(a, b) >= Math.max(loose ? 3 : 4, min - 2)
}

/** Czy sprzedawca z faktury to sklep z zapowiedzi. */
export function sellerMatches(spoken: string | null | undefined, invoiceSeller: string | null | undefined): boolean {
  const a = normWords(spoken).filter(w => w.length >= 3)
  const b = normWords(invoiceSeller).filter(w => w.length >= 3)
  if (!a.length || !b.length) return false
  // sklep z kilku słów („Leroy Merlin”) – wystarczy jedno charakterystyczne słowo
  return a.some(x => b.some(y => wordsMatch(x, y)))
}

/** Czy pozycja faktury to rzecz z zapowiedzi („kołki” = „KOŁEK ROZPOROWY 8x40”). */
export function itemMatches(item: string, lineName: string): boolean {
  const a = normWords(item).filter(w => w.length >= 3 && !/^\d+$/.test(w))
  const b = normWords(lineName).filter(w => w.length >= 3 && !/^\d+$/.test(w))
  if (!a.length || !b.length) return false
  return a.some(x => b.some(y => wordsMatch(x, y, true)))
}

const num = (v: number | string | null | undefined) => (v == null || v === '' ? null : Number(v))

export interface PairEval {
  score: number
  sure: boolean
  likely: boolean
  /** Co się nie zgadza (klucze NOTICE_UI.reasons) */
  doubts: string[]
}

/** Ocena pary zapowiedź ↔ faktura. */
export function evaluatePair(n: NoticeForMatch, inv: InvoiceForMatch, defaultCurrency: string): PairEval {
  const none: PairEval = { score: 0, sure: false, likely: false, doubts: [] }
  const g = num(n.gross_amount)
  const ig = num(inv.gross_amount)
  if (g == null || ig == null || !inv.issue_date) return none
  if ((n.rejected_invoice_ids ?? []).includes(inv.id)) return none
  if ((inv.currency || defaultCurrency) !== (n.currency || defaultCurrency)) return none
  const diff = Math.abs(round2(g - ig))
  const amountExact = diff < 0.005
  const amountClose = diff <= Math.max(1, g * 0.02)
  const d = daysBetween(n.purchase_date, inv.issue_date)
  const dateOk = d >= -1 && d <= 3
  const dateClose = d >= -3 && d <= 14
  const seller = sellerMatches(n.seller, inv.seller_name)
  const likely =
    (amountExact && (dateOk || dateClose)) ||
    (seller && amountClose && dateClose) ||
    (seller && amountExact && d >= -3 && d <= 60)
  if (!likely) return none
  const score = (seller ? 3 : 0) + (amountExact ? 4 : amountClose ? 1 : 0) + (dateOk ? 2 : dateClose ? 1 : 0)
  const doubts: string[] = []
  if (!seller) doubts.push('seller')
  if (!amountExact) doubts.push('amount')
  if (!dateOk) doubts.push('date')
  return { score, sure: seller && amountExact && dateOk, likely, doubts }
}

export interface PlannedMatch {
  noticeId: string
  invoiceId: string
  kind: 'sure' | 'suggest'
  doubts: string[]
}

/**
 * Pary do połączenia. Pewna = sure i jedyna kandydatka z obu stron (dwie zapowiedzi z Bricomana na tę samą kwotę
 * albo dwie takie faktury → tylko podpowiedź). Reszta: najlepsza wolna faktura dla zapowiedzi jako podpowiedź.
 */
export function planMatches(
  notices: NoticeForMatch[],
  invoices: InvoiceForMatch[],
  defaultCurrency: string,
): PlannedMatch[] {
  const pairs: { n: NoticeForMatch; inv: InvoiceForMatch; e: PairEval }[] = []
  for (const n of notices)
    for (const inv of invoices) {
      const e = evaluatePair(n, inv, defaultCurrency)
      if (e.likely) pairs.push({ n, inv, e })
    }
  const byNotice = new Map<string, number>()
  const byInvoice = new Map<string, number>()
  for (const p of pairs) {
    byNotice.set(p.n.id, (byNotice.get(p.n.id) ?? 0) + 1)
    byInvoice.set(p.inv.id, (byInvoice.get(p.inv.id) ?? 0) + 1)
  }
  const out: PlannedMatch[] = []
  const usedN = new Set<string>()
  const usedI = new Set<string>()
  for (const p of pairs) {
    if (p.e.sure && byNotice.get(p.n.id) === 1 && byInvoice.get(p.inv.id) === 1) {
      out.push({ noticeId: p.n.id, invoiceId: p.inv.id, kind: 'sure', doubts: [] })
      usedN.add(p.n.id)
      usedI.add(p.inv.id)
    }
  }
  const rest = pairs.filter(p => !usedN.has(p.n.id) && !usedI.has(p.inv.id)).sort((a, b) => b.e.score - a.e.score)
  for (const p of rest) {
    if (usedN.has(p.n.id) || usedI.has(p.inv.id)) continue
    const many = (byNotice.get(p.n.id) ?? 0) > 1 || (byInvoice.get(p.inv.id) ?? 0) > 1
    out.push({
      noticeId: p.n.id,
      invoiceId: p.inv.id,
      kind: 'suggest',
      doubts: [...p.e.doubts, ...(many ? ['many'] : [])],
    })
    usedN.add(p.n.id)
    usedI.add(p.inv.id)
  }
  return out
}

export interface LineForSplit {
  line_no: number
  name: string
  gross_amount: number
}

export interface SplitPlan {
  /** projekt każdej pozycji */
  projects: Map<number, string | null>
  /** wszystkie części podziału znalezione w pozycjach i kwoty się zgadzają */
  sure: boolean
  /** czy pozycje mają różne projekty (inaczej wystarczy jeden projekt na fakturze) */
  split: boolean
}

/**
 * Podział faktury według zapowiedzi: pozycje pasujące nazwą do „kołki” idą na projekt z tej części, reszta na projekt główny.
 * Pewne, gdy nazwa pasuje i suma pozycji jest blisko podanej kwoty („około 95 zł”: do 25% albo 5 jednostek waluty różnicy).
 * Bez pasującej nazwy: jedna pozycja o kwocie najbliższej (do 10%) – do sprawdzenia.
 */
export function planSplit(lines: LineForSplit[], splits: NoticeSplit[], mainProjectId: string | null): SplitPlan {
  const projects = new Map<number, string | null>(lines.map(l => [l.line_no, mainProjectId]))
  if (!splits.length) return { projects, sure: true, split: false }
  let sure = lines.length > 1 || (lines.length === 1 && splits.length === 0)
  const taken = new Set<number>()
  for (const s of splits) {
    const free = lines.filter(l => !taken.has(l.line_no))
    const named = free.filter(l => itemMatches(s.item, l.name))
    let chosen: LineForSplit[] = []
    if (named.length) {
      chosen = named
      const sum = round2(named.reduce((a, l) => a + l.gross_amount, 0))
      if (s.amount != null && Math.abs(sum - s.amount) > Math.max(5, s.amount * 0.25)) {
        // kilka pasujących nazw: wybierz jedną najbliższą kwotą
        const best = [...named].sort(
          (a, b) => Math.abs(a.gross_amount - s.amount!) - Math.abs(b.gross_amount - s.amount!),
        )[0]
        chosen = [best]
        if (Math.abs(best.gross_amount - s.amount) > Math.max(5, s.amount * 0.25)) sure = false
      }
    } else if (s.amount != null) {
      const best = [...free].sort(
        (a, b) => Math.abs(a.gross_amount - s.amount!) - Math.abs(b.gross_amount - s.amount!),
      )[0]
      if (best && Math.abs(best.gross_amount - s.amount) <= Math.max(1, s.amount * 0.1)) chosen = [best]
      sure = false
    } else {
      sure = false
    }
    if (!chosen.length) sure = false
    for (const l of chosen) {
      taken.add(l.line_no)
      projects.set(l.line_no, s.project_id)
    }
    if (!s.project_id) sure = false
  }
  // cała faktura na jeden projekt (np. podział wskazał wszystkie pozycje)
  const distinct = new Set([...projects.values()])
  return { projects, sure, split: distinct.size > 1 }
}

/** Rozpoznanie zapowiedzi w tekście (po normalizacji routera); kwota sprawdzana osobno. */
export function looksLikePurchaseNotice(normalized: string, T: { detect: RegExp; question: RegExp }): boolean {
  const t = normalized.trim()
  if (!t || T.question.test(t)) return false
  return T.detect.test(t)
}

/** Polecenie dla AI: odczytaj zapowiedź i wybierz projekty z listy firmy. */
export function buildNoticePrompt(o: {
  transcript: string
  today: string
  currency: string
  language: string
  example: string
  projects: { id: string; name: string; hint?: string | null }[]
}): string {
  return [
    `Pracownik firmy budowlanej/usługowej zgłasza zakupy zaraz po wyjściu ze sklepu (język: ${o.language}). Odczytaj z wiadomości:`,
    '- seller: nazwa sklepu / sprzedawcy w mianowniku (np. „Bricoman”, „Castorama”), null gdy brak,',
    `- gross: łączna kwota zakupów brutto (liczba, ${o.currency}), null gdy brak,`,
    `- date: dzień zakupu YYYY-MM-DD (dzisiaj = ${o.today}; „wczoraj” = dzień wcześniej),`,
    '- project: id projektu z listy, na który są zakupy (główny), null gdy nie pasuje żaden; project_text: jak pracownik nazwał budowę/projekt,',
    '- splits: część zakupów na INNY projekt: [{item: rzecz w mianowniku l.mn. lub l.poj., amount: kwota (liczba lub null), project: id z listy lub null, project_text}]; pusta lista, gdy wszystko na jeden projekt.',
    'Projekt dobieraj po nazwie, nazwisku klienta albo adresie budowy. Nie zgaduj – gdy żaden nie pasuje, project = null.',
    '',
    'PROJEKTY FIRMY:',
    ...(o.projects.length
      ? o.projects.slice(0, 200).map(p => `- id=${p.id} | ${p.name}${p.hint ? ` | ${p.hint}` : ''}`)
      : ['(brak)']),
    '',
    `Przykład: ${o.example}`,
    '',
    'WIADOMOŚĆ:',
    o.transcript.slice(0, 2000),
    '',
    'Odpowiedz wyłącznie JSON: {"seller":…,"gross":…,"date":"YYYY-MM-DD","project":…,"project_text":…,"splits":[…]}',
  ].join('\n')
}

const str = (v: unknown, max = 200) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
const amount = (v: unknown) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.replace(/\s/g, '').replace(',', '.')) : NaN
  return Number.isFinite(n) && n > 0 && n < 10_000_000 ? round2(n) : null
}

/** Odpowiedź AI → zapowiedź (tylko projekty z listy firmy, data najwyżej 7 dni wstecz). */
export function parseNoticeAnswer(text: string, projectIds: Set<string>, today: string): NoticeDraft | null {
  const m = text.match(/\{[\s\S]*\}/)
  if (!m) return null
  try {
    const raw = JSON.parse(m[0]) as Record<string, unknown>
    let date = str(raw.date, 10)
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today || daysBetween(date, today) > 7) date = today
    const pid = (v: unknown) => (typeof v === 'string' && projectIds.has(v) ? v : null)
    const splits = Array.isArray(raw.splits)
      ? (raw.splits as Record<string, unknown>[])
          .filter(s => s && typeof s === 'object' && str(s.item))
          .slice(0, 10)
          .map(s => ({
            item: str(s.item, 120)!,
            amount: amount(s.amount),
            project_id: pid(s.project),
            project_text: str(s.project_text),
          }))
      : []
    return {
      seller: str(raw.seller, 120),
      gross: amount(raw.gross),
      date,
      project_id: pid(raw.project),
      project_text: str(raw.project_text),
      splits,
    }
  } catch {
    return null
  }
}

/** Bez AI (awaria): sklep po „w …”, kwota = pierwsza z wiadomości, projekt z dopasowania nazwy. */
export function fallbackDraft(
  text: string,
  amounts: number[],
  today: string,
  sellerAfter: RegExp,
  project: { id: string; name: string } | null,
): NoticeDraft {
  const s = text.match(sellerAfter)
  return {
    seller: s ? s[1].replace(/[.,]+$/, '') : null,
    gross: amounts[0] ?? null,
    date: today,
    project_id: project?.id ?? null,
    project_text: project?.name ?? null,
    splits: [],
  }
}

/** Kwota w zapowiedzi musi być jedną z kwot w wypowiedzi (AI nie może jej wymyślić); części podziału są mniejsze niż całość. */
export function sanitizeDraft(d: NoticeDraft, spokenAmounts: number[]): NoticeDraft {
  let gross = d.gross
  if (spokenAmounts.length && (gross == null || !spokenAmounts.some(a => Math.abs(a - gross!) < 0.005))) {
    gross = [...spokenAmounts].sort((a, b) => b - a)[0]
  }
  const splits = d.splits.filter(s => gross == null || s.amount == null || s.amount < gross)
  return { ...d, gross, splits }
}
