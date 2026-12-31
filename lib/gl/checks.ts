import { APP_LOCALE } from '@/lib/country'
import { synthetic } from './chart'
import { entryHash } from './hash'
import { round2 } from '@/lib/utils'

/**
 * Kontrole poprawności ksiąg przed zamknięciem miesiąca (UoR art. 24: księgi rzetelne, bezbłędne, sprawdzalne).
 * Błąd blokuje zamknięcie. Ostrzeżenie trzeba wyjaśnić komentarzem. „ok” pokazujemy, żeby było widać, co sprawdzono.
 */

export type CheckLevel = 'error' | 'warning' | 'ok' | 'info'

export interface CheckResult {
  code: string
  level: CheckLevel
  title: string
  detail?: string
  /** dowody albo konta, których dotyczy (numery / opisy do pokazania) */
  refs?: string[]
}

export interface CheckLine {
  account_number: string
  side: 'Wn' | 'Ma'
  amount: number
  counterparty_nip?: string | null
  counterparty_name?: string | null
}

export interface CheckEntry {
  id: string
  company_id: string
  year: number
  entry_no: number | null
  journal: string
  doc_number: string
  doc_date: string
  booking_date: string
  description: string
  counterparty_nip?: string | null
  status: 'buffer' | 'posted'
  source_key?: string | null
  hash?: string | null
  prev_hash?: string | null
  lines: CheckLine[]
}

export interface CheckAccount {
  number: string
  name: string
  type: string
  settlement: boolean
}

export interface CheckInput {
  /** YYYY-MM */
  month: string
  accounts: CheckAccount[]
  /** wszystkie dowody roku (bufor i zaksięgowane) */
  entries: CheckEntry[]
  /** statusy wcześniejszych miesięcy tego roku: '2026-01' → 'closed' | 'open' */
  periods: Record<string, string>
  /** salda kont bilansowych na koniec poprzedniego roku (po zamknięciu); null = brak ksiąg za poprzedni rok */
  prevYearClosing: Record<string, number> | null
  /** wpływy i wydatki z wyciągów bankowych w miesiącu (PLN); null = brak wyciągów */
  bank: { inflow: number; outflow: number; count: number } | null
  /** liczba różnic faktur (KSeF i wystawionych) z dziennikiem; null = nie sprawdzono */
  ksefDiffs: number | null
  /** zaksięgowane dowody miesiąca, których faktury już nie ma w tym miesiącu (anulowana, ukryta, przeniesiona) */
  orphans?: CheckEntry[]
  /** podatek należny i naliczony wg rejestru VAT; null = firma bez VAT albo nie sprawdzono */
  vat?: { due: number; deductible: number; badDebtDue?: number; badDebtDeductible?: number } | null
  /** odpis amortyzacji za miesiąc wg ewidencji; null = brak środków trwałych */
  depreciationDue: number | null
}

const fmt = (n: number) => round2(n).toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const sum = (ls: CheckLine[], side: 'Wn' | 'Ma') =>
  round2(ls.filter(l => l.side === side).reduce((s, l) => s + Number(l.amount), 0))
const label = (e: CheckEntry) => `${e.entry_no ? `poz. ${e.entry_no} ` : ''}${e.doc_number} (${e.booking_date})`

export function monthBoundsOf(month: string) {
  const [y, m] = month.split('-').map(Number)
  return { from: `${month}-01`, to: new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10), year: y, m }
}

export function runChecks(input: CheckInput): CheckResult[] {
  const out: CheckResult[] = []
  const { from, to, year, m } = monthBoundsOf(input.month)
  const inMonth = input.entries.filter(e => e.booking_date >= from && e.booking_date <= to)
  const posted = input.entries.filter(e => e.status === 'posted')
  const postedToMonth = posted.filter(e => e.booking_date <= to)
  const known = new Set(input.accounts.map(a => a.number))
  const accOf = (n: string) =>
    input.accounts.find(a => a.number === n) ?? input.accounts.find(a => a.number === synthetic(n))
  const push = (r: CheckResult) => out.push(r)

  // 1. Bufor
  const buffer = inMonth.filter(e => e.status === 'buffer')
  push(
    buffer.length
      ? {
          code: 'buffer',
          level: 'error',
          title: `W buforze są dowody z tego miesiąca: ${buffer.length}`,
          detail: 'Zaksięguj je albo usuń z bufora.',
          refs: buffer.slice(0, 20).map(label),
        }
      : { code: 'buffer', level: 'ok', title: 'Bufor miesiąca jest pusty' },
  )

  // 2. Każdy dowód się bilansuje
  const unbalanced = inMonth.filter(e => sum(e.lines, 'Wn') !== sum(e.lines, 'Ma') || e.lines.length === 0)
  push(
    unbalanced.length
      ? {
          code: 'balance',
          level: 'error',
          title: `Dowody, które się nie bilansują: ${unbalanced.length}`,
          refs: unbalanced
            .slice(0, 20)
            .map(e => `${label(e)}: Wn ${fmt(sum(e.lines, 'Wn'))} ≠ Ma ${fmt(sum(e.lines, 'Ma'))}`),
        }
      : { code: 'balance', level: 'ok', title: 'Każdy dowód: suma Wn = suma Ma' },
  )

  // 3. Zestawienie obrotów i sald: obroty i salda Wn = Ma narastająco
  const lines = postedToMonth.flatMap(e => e.lines)
  const turnWn = sum(lines, 'Wn')
  const turnMa = sum(lines, 'Ma')
  const saldo = new Map<string, number>()
  for (const l of lines)
    saldo.set(l.account_number, (saldo.get(l.account_number) ?? 0) + (l.side === 'Wn' ? l.amount : -l.amount))
  const sWn = round2([...saldo.values()].filter(v => v > 0).reduce((s, v) => s + v, 0))
  const sMa = round2(-[...saldo.values()].filter(v => v < 0).reduce((s, v) => s + v, 0))
  push(
    turnWn !== turnMa || sWn !== sMa
      ? {
          code: 'trial',
          level: 'error',
          title: 'Zestawienie obrotów i sald się nie zgadza',
          detail: `Obroty narastająco Wn ${fmt(turnWn)}, Ma ${fmt(turnMa)}; salda Wn ${fmt(sWn)}, Ma ${fmt(sMa)}`,
        }
      : {
          code: 'trial',
          level: 'ok',
          title: 'Zestawienie obrotów i sald: Wn = Ma',
          detail: `Obroty narastająco ${fmt(turnWn)}, salda ${fmt(sWn)}`,
        },
  )

  // 4. Konta spoza planu kont
  const unknown = [
    ...new Set(
      inMonth.flatMap(e => e.lines.map(l => l.account_number)).filter(n => !known.has(n) && !known.has(synthetic(n))),
    ),
  ]
  push(
    unknown.length
      ? {
          code: 'accounts',
          level: 'error',
          title: `Zapisy na kontach spoza planu kont: ${unknown.join(', ')}`,
          detail: 'Dodaj konta w zakładce Plan kont albo popraw dowody (storno).',
        }
      : { code: 'accounts', level: 'ok', title: 'Wszystkie konta są w planie kont' },
  )

  // 5. Numeracja pozycji dziennika: kolejna, bez luk i powtórzeń (UoR art. 14)
  const nos = posted
    .map(e => e.entry_no)
    .filter((n): n is number => n != null)
    .sort((a, b) => a - b)
  const missingNo = posted.filter(e => e.entry_no == null)
  const gaps: string[] = []
  const dupes: number[] = []
  let expected = 1
  for (let i = 0; i < nos.length; i++) {
    if (i > 0 && nos[i] === nos[i - 1]) {
      dupes.push(nos[i])
      continue
    }
    if (nos[i] !== expected)
      gaps.push(nos[i] - 1 === expected ? `brak poz. ${expected}` : `brak poz. ${expected}–${nos[i] - 1}`)
    expected = nos[i] + 1
  }
  push(
    gaps.length || dupes.length || missingNo.length
      ? {
          code: 'numbering',
          level: 'error',
          title: 'Numeracja pozycji dziennika ma luki albo powtórzenia',
          refs: [
            ...gaps,
            ...dupes.map(d => `powtórzony numer ${d}`),
            ...missingNo.map(e => `bez numeru: ${e.doc_number}`),
          ].slice(0, 20),
        }
      : { code: 'numbering', level: 'ok', title: `Numeracja dziennika ciągła (1–${nos.at(-1) ?? 0})` },
  )

  // 6. Łańcuch sum kontrolnych (zmiany poza aplikacją)
  const chain = [...posted].filter(e => e.entry_no != null).sort((a, b) => (a.entry_no ?? 0) - (b.entry_no ?? 0))
  const broken: string[] = []
  let noHash = 0
  let prev: string | null = null
  for (const e of chain) {
    if (!e.hash) {
      noHash++
      prev = null
      continue
    }
    const expect = entryHash({ ...e, lines: e.lines }, e.prev_hash ?? null)
    if (expect !== e.hash || (prev !== null && (e.prev_hash ?? null) !== prev)) broken.push(label(e))
    prev = e.hash
  }
  if (broken.length)
    push({
      code: 'hash',
      level: 'error',
      title: `Sumy kontrolne nie zgadzają się dla dowodów: ${broken.length}`,
      detail: 'Dowód zmieniono poza aplikacją albo usunięto dowód z łańcucha. Sprawdź Historię zmian.',
      refs: broken.slice(0, 20),
    })
  else if (noHash)
    push({
      code: 'hash',
      level: 'info',
      title: `Dowody bez sumy kontrolnej: ${noHash}`,
      detail: 'Zaksięgowane przed wprowadzeniem sum kontrolnych. Nowe dowody już ją mają.',
    })
  else push({ code: 'hash', level: 'ok', title: 'Sumy kontrolne dowodów są nienaruszone' })

  // 7. Daty dowodów w miesiącu
  const wrongYear = inMonth.filter(e => Number(e.booking_date.slice(0, 4)) !== e.year)
  if (wrongYear.length)
    push({
      code: 'year',
      level: 'error',
      title: 'Dowody z datą księgowania spoza roku obrotowego',
      refs: wrongYear.map(label),
    })
  const late = inMonth.filter(e => e.doc_date > to)
  push(
    late.length
      ? {
          code: 'doc_date',
          level: 'warning',
          title: `Dowody z datą dokumentu po końcu miesiąca: ${late.length}`,
          detail: 'Data dokumentu jest późniejsza niż koniec okresu, w którym go zaksięgowano.',
          refs: late.slice(0, 20).map(label),
        }
      : { code: 'doc_date', level: 'ok', title: 'Daty dokumentów mieszczą się w okresie' },
  )

  // 8. Wcześniejsze miesiące zamknięte
  const earlier = Array.from({ length: m - 1 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`)
  const earlierWithEntries = earlier.filter(
    p => posted.some(e => e.booking_date.startsWith(p)) || input.entries.some(e => e.booking_date.startsWith(p)),
  )
  const openEarlier = earlierWithEntries.filter(p => input.periods[p] !== 'closed')
  push(
    openEarlier.length
      ? {
          code: 'order',
          level: 'warning',
          title: `Wcześniejsze miesiące nie są zamknięte: ${openEarlier.join(', ')}`,
          detail: 'Zwykle zamyka się miesiące po kolei.',
        }
      : { code: 'order', level: 'ok', title: 'Wcześniejsze miesiące z zapisami są zamknięte' },
  )

  // 9. Bilans otwarcia = bilans zamknięcia poprzedniego roku (UoR art. 5 ust. 1)
  if (input.prevYearClosing) {
    const bo = new Map<string, number>()
    for (const e of posted.filter(e => e.journal === 'BO'))
      for (const l of e.lines)
        bo.set(
          synthetic(l.account_number),
          (bo.get(synthetic(l.account_number)) ?? 0) + (l.side === 'Wn' ? l.amount : -l.amount),
        )
    if (!bo.size)
      push({
        code: 'bo',
        level: 'warning',
        title: 'Brak zaksięgowanego bilansu otwarcia',
        detail: 'Poprzedni rok ma księgi w programie. Wygeneruj „Bilans otwarcia” w Sprawozdaniach i zaksięguj go.',
      })
    else {
      const diff: string[] = []
      const keys = new Set([...bo.keys(), ...Object.keys(input.prevYearClosing)])
      for (const k of keys) {
        const a = round2(bo.get(k) ?? 0)
        const b = round2(input.prevYearClosing[k] ?? 0)
        // BO wyrównuje groszowe różnice z rozbicia rozrachunków na 820
        if (Math.abs(a - b) > (k === '820' ? 0.05 : 0.004)) diff.push(`${k}: BO ${fmt(a)} ≠ BZ ${fmt(b)}`)
      }
      push(
        diff.length
          ? {
              code: 'bo',
              level: 'error',
              title: 'Bilans otwarcia różni się od bilansu zamknięcia poprzedniego roku',
              refs: diff.slice(0, 20),
            }
          : { code: 'bo', level: 'ok', title: 'Bilans otwarcia = bilans zamknięcia poprzedniego roku' },
      )
    }
  }

  // 10. Kasa bez salda Ma
  const cash = [...saldo.entries()].filter(([k, v]) => synthetic(k) === '100' && v < -0.004)
  push(
    cash.length
      ? {
          code: 'cash',
          level: 'error',
          title: 'Kasa ma saldo Ma (więcej wypłat niż gotówki)',
          refs: cash.map(([k, v]) => `${k}: ${fmt(-v)} Ma`),
        }
      : { code: 'cash', level: 'ok', title: 'Kasa nie ma salda Ma' },
  )

  // 11. Konta aktywne / pasywne z saldem po złej stronie (np. środki trwałe na Ma)
  const wrongSide: string[] = []
  for (const [k, v] of saldo) {
    const a = accOf(k)
    if (!a) continue
    if (a.type === 'aktywne' && v < -0.004 && !['071', '072'].includes(synthetic(k)))
      wrongSide.push(`${k} ${a.name}: saldo Ma ${fmt(-v)}`)
    if (a.type === 'pasywne' && v > 0.004 && !['221'].includes(synthetic(k)))
      wrongSide.push(`${k} ${a.name}: saldo Wn ${fmt(v)}`)
  }
  push(
    wrongSide.length
      ? { code: 'side', level: 'warning', title: 'Konta z saldem po nietypowej stronie', refs: wrongSide.slice(0, 20) }
      : { code: 'side', level: 'ok', title: 'Konta aktywne i pasywne mają salda po właściwej stronie' },
  )

  // 12. Konta rozrachunkowe z kontrahentem
  const settle = new Set(input.accounts.filter(a => a.settlement).map(a => a.number))
  const isSettle = (n: string) => settle.has(n) || settle.has(synthetic(n))
  const noParty = inMonth.filter(
    e =>
      e.status === 'posted' &&
      e.lines.some(
        l => isSettle(l.account_number) && !l.counterparty_nip && !l.counterparty_name && !e.counterparty_nip,
      ),
  )
  push(
    noParty.length
      ? {
          code: 'counterparty',
          level: 'warning',
          title: `Zapisy na kontach rozrachunkowych bez kontrahenta: ${noParty.length}`,
          detail: 'Bez kontrahenta rozrachunki i potwierdzenia sald będą niepełne.',
          refs: noParty.slice(0, 20).map(label),
        }
      : { code: 'counterparty', level: 'ok', title: 'Zapisy rozrachunkowe mają kontrahenta' },
  )

  // 13. Bank: obroty konta 130 a wyciągi
  if (input.bank && input.bank.count) {
    const bankLines = inMonth
      .filter(e => e.status === 'posted')
      .flatMap(e => e.lines)
      .filter(l => synthetic(l.account_number) === '130')
    const wn = sum(bankLines, 'Wn')
    const ma = sum(bankLines, 'Ma')
    const ok = round2(wn - input.bank.inflow) === 0 && round2(ma - input.bank.outflow) === 0
    push(
      ok
        ? { code: 'bank', level: 'ok', title: 'Obroty konta 130 = wyciągi bankowe miesiąca' }
        : {
            code: 'bank',
            level: 'warning',
            title: 'Obroty konta 130 różnią się od wyciągów bankowych',
            detail: `Wyciągi: wpływy ${fmt(input.bank.inflow)}, wydatki ${fmt(input.bank.outflow)} (${input.bank.count} operacji). Konto 130: Wn ${fmt(wn)}, Ma ${fmt(ma)}.`,
          },
    )
  }

  // 14. Faktury KSeF i wystawione a dziennik
  if (input.ksefDiffs != null) {
    push(
      input.ksefDiffs
        ? {
            code: 'ksef',
            level: 'warning',
            title: `Różnice faktur z dziennikiem: ${input.ksefDiffs}`,
            detail: 'Szczegóły i przycisk „Popraw” są w zakładce „Różnice z KSeF”.',
          }
        : { code: 'ksef', level: 'ok', title: 'Faktury z KSeF i wystawione mają dowody w księgach' },
    )
  }

  if (input.orphans?.length)
    push({
      code: 'orphans',
      level: 'warning',
      title: `Zaksięgowane faktury, których już nie ma w tym miesiącu: ${input.orphans.length}`,
      detail:
        'Faktura została anulowana albo ukryta, cofnięto jej księgowanie albo zmieniono miesiąc. Zrób storno dowodu w Dzienniku.',
      refs: input.orphans.slice(0, 20).map(label),
    })

  // Konta VAT a rejestr VAT. Wpłata podatku (BANK, KAS) i rozliczenie 222 z 221 nie są obrotem z faktur
  if (input.vat) {
    const isVat = (l: CheckLine) => ['221', '222'].includes(synthetic(l.account_number))
    const vatLines = inMonth
      .filter(
        e =>
          e.status === 'posted' && !['BO', 'BANK', 'KAS', 'ZAM'].includes(e.journal) && !e.lines.every(l => isVat(l)),
      )
      .flatMap(e => e.lines)
    const turnover = (account: string, side: 'Wn' | 'Ma') =>
      round2(
        vatLines
          .filter(l => synthetic(l.account_number) === account)
          .reduce((s, l) => s + (l.side === side ? l.amount : -l.amount), 0),
      )
    const due = turnover('222', 'Ma')
    const deductible = turnover('221', 'Wn')
    const same = Math.abs(due - input.vat.due) < 0.05 && Math.abs(deductible - input.vat.deductible) < 0.05
    const zdDue = input.vat.badDebtDue ?? 0
    const zdDeductible = input.vat.badDebtDeductible ?? 0
    // Różnica to dokładnie korekty złych długów, których program sam nie dekretuje
    const onlyBadDebts =
      !same &&
      Math.abs(due - (input.vat.due - zdDue)) < 0.05 &&
      Math.abs(deductible - (input.vat.deductible - zdDeductible)) < 0.05
    push(
      same
        ? { code: 'vat', level: 'ok', title: 'Konta 221 i 222 zgodne z rejestrem VAT' }
        : onlyBadDebts
          ? {
              code: 'vat',
              level: 'warning',
              title: 'Korekty złych długów nie są jeszcze w księgach',
              detail: `Rejestr VAT ma zatwierdzone korekty z art. 89a / 89b: VAT należny ${fmt(zdDue)}, naliczony ${fmt(zdDeductible)}. Zaksięguj je poleceniem księgowania na kontach 222 i 221.`,
            }
          : {
              code: 'vat',
              level: 'warning',
              title: 'Konta VAT różnią się od rejestru VAT',
              detail: `Należny: konto 222 ${fmt(due)}, rejestr ${fmt(input.vat.due)}. Naliczony: konto 221 ${fmt(deductible)}, rejestr ${fmt(input.vat.deductible)}. Różnica jest prawidłowa, gdy faktura ma VAT w innym miesiącu niż księgowanie (data sprzedaży, data otrzymania z KSeF).`,
            },
    )
  }

  // 15. Amortyzacja miesiąca
  if (input.depreciationDue != null && input.depreciationDue > 0) {
    const am = inMonth.filter(e => e.status === 'posted' && e.journal === 'AM')
    const booked = round2(
      am
        .flatMap(e => e.lines)
        .filter(l => ['071', '072'].includes(synthetic(l.account_number)))
        .reduce((s, l) => s + (l.side === 'Ma' ? l.amount : -l.amount), 0),
    )
    push(
      !am.length
        ? {
            code: 'depreciation',
            level: 'warning',
            title: `Brak zaksięgowanej amortyzacji za miesiąc (wg ewidencji ${fmt(input.depreciationDue)})`,
            detail: 'Użyj „Dekretuj dokumenty z …” – dekret AM powstaje z ewidencji środków trwałych.',
          }
        : booked !== round2(input.depreciationDue)
          ? {
              code: 'depreciation',
              level: 'warning',
              title: 'Amortyzacja w księgach różni się od ewidencji',
              detail: `Księgi (071/072): ${fmt(booked)}, ewidencja: ${fmt(input.depreciationDue)}`,
            }
          : { code: 'depreciation', level: 'ok', title: 'Amortyzacja zgodna z ewidencją środków trwałych' },
    )
  }

  // 16. Wynik finansowy narastająco (informacja): minus suma sald kont wynikowych
  let result = 0
  for (const [k, v] of saldo) if (accOf(k)?.type === 'wynikowe' && synthetic(k) !== '860') result -= v
  push({
    code: 'result',
    level: 'info',
    title: `Wynik narastająco do końca miesiąca: ${fmt(result)} (${result >= 0 ? 'zysk' : 'strata'})`,
    detail: 'Z sald kont wynikowych, przed zamknięciem roku.',
  })

  return out
}

export const blocking = (rs: CheckResult[]) => rs.filter(r => r.level === 'error')
export const warnings = (rs: CheckResult[]) => rs.filter(r => r.level === 'warning')
