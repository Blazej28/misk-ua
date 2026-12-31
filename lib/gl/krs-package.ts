/**
 * Zatwierdzenie sprawozdania i złożenie w KRS: kroki z terminami (art. 49, 49c, 52, 53, 68, 69 UoR)
 * oraz wzory dokumentów spółki z o.o. (uchwały, sprawozdanie z działalności, oświadczenie członka zarządu).
 * Imion i nazwisk nie zapisujemy: w dokumentach są puste linie. Funkcje czyste.
 */

import { round2 } from '@/lib/utils'

export type StepKey =
  'simplified' | 'prepared' | 'signed' | 'activity' | 'audited' | 'shared' | 'approved' | 'filed_unapproved' | 'filed'

/** Podział zysku albo pokrycie straty (kwoty dodatnie). */
export const PROFIT_USES = [
  { key: 'losses', label: 'Pokrycie strat z lat ubiegłych' },
  { key: 'reserve', label: 'Kapitał zapasowy' },
  { key: 'dividend', label: 'Dywidenda dla wspólników' },
  { key: 'retained', label: 'Zysk niepodzielony' },
] as const
export const LOSS_USES = [
  { key: 'from_reserve', label: 'Pokrycie z kapitału zapasowego' },
  { key: 'from_future', label: 'Pokrycie z zysków przyszłych lat' },
] as const

export const ACTIVITY_FIELDS = [
  { key: 'events', label: 'Zdarzenia istotnie wpływające na działalność (w roku i po jego zakończeniu)' },
  { key: 'outlook', label: 'Przewidywany rozwój' },
  { key: 'rnd', label: 'Ważniejsze osiągnięcia w badaniach i rozwoju' },
  { key: 'finance', label: 'Aktualna i przewidywana sytuacja finansowa' },
  { key: 'risks', label: 'Czynniki ryzyka i zagrożenia, w tym ryzyko finansowe' },
  { key: 'own_shares', label: 'Udziały własne' },
  { key: 'branches', label: 'Oddziały (zakłady)' },
] as const

export interface KrsData {
  /** planowana data zgromadzenia wspólników */
  meeting: string | null
  /** daty wykonanych kroków */
  steps: Partial<Record<StepKey, string>>
  /** podział wyniku: klucze z PROFIT_USES albo LOSS_USES */
  result: Record<string, number>
  /** spółka sporządza sprawozdanie z działalności (mikro i mała mogą z niego zrezygnować) */
  activity: boolean
  activityText: Record<string, string>
}

const STEP_KEYS: StepKey[] = [
  'simplified',
  'prepared',
  'signed',
  'activity',
  'audited',
  'shared',
  'approved',
  'filed_unapproved',
  'filed',
]
const isDate = (v: unknown): v is string => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v ?? ''))) return false
  const d = new Date(`${v}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v
}

export function cleanKrs(v: unknown): KrsData {
  const o = (v ?? {}) as Partial<KrsData>
  const steps: KrsData['steps'] = {}
  for (const k of STEP_KEYS) if (isDate(o.steps?.[k])) steps[k] = o.steps![k]
  const result: Record<string, number> = {}
  for (const { key } of [...PROFIT_USES, ...LOSS_USES]) {
    const n = Number(o.result?.[key])
    if (Number.isFinite(n) && n > 0 && n < 1e13) result[key] = round2(n)
  }
  const activityText: Record<string, string> = {}
  for (const { key } of ACTIVITY_FIELDS) {
    const t = o.activityText?.[key]
    if (typeof t === 'string' && t.trim()) activityText[key] = t.slice(0, 10_000)
  }
  return { meeting: isDate(o.meeting) ? o.meeting : null, steps, result, activity: !!o.activity, activityText }
}

export const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T00:00:00Z`)
  x.setUTCDate(x.getUTCDate() + n)
  return x.toISOString().slice(0, 10)
}
/** Koniec n-tego miesiąca po dniu bilansowym (dzień bilansowy to ostatni dzień miesiąca). */
export const monthsAfter = (d: string, n: number) => {
  const [y, m] = d.split('-').map(Number)
  return new Date(Date.UTC(y, m + n, 0)).toISOString().slice(0, 10)
}

export interface KrsStep {
  key: StepKey
  title: string
  text: string
  due: string | null
  done: string | null
  late: boolean
}

export function krsSteps(input: { data: KrsData; yearEnd: string; audited: boolean; today: string }): KrsStep[] {
  const { data, yearEnd, audited, today } = input
  const prepareBy = monthsAfter(yearEnd, 3)
  const approveBy = monthsAfter(yearEnd, 6)
  const approved = data.steps.approved ?? null
  const list: (Omit<KrsStep, 'done' | 'late'> | null)[] = [
    {
      key: 'simplified',
      title: 'Uchwała o uproszczeniach',
      text: 'O układzie dla jednostki mikro lub małej i o rezygnacji ze sprawozdania z działalności decydują wspólnicy (art. 49c ustawy o rachunkowości). Jeśli podjęli już taką uchwałę na kolejne lata, wpisz jej datę.',
      due: prepareBy,
    },
    {
      key: 'prepared',
      title: 'Sprawozdanie sporządzone',
      text: 'Zamknij rok, odpowiedz na pytania w zakładce „e-Sprawozdanie” i pobierz plik XML.',
      due: prepareBy,
    },
    {
      key: 'signed',
      title: 'Plik XML podpisany',
      text: 'Podpisuje osoba prowadząca księgi oraz wszyscy członkowie zarządu. Wystarczy jeden członek zarządu, gdy pozostali złożą oświadczenia. Podpis: kwalifikowany, zaufany (ePUAP) albo osobisty.',
      due: prepareBy,
    },
    data.activity
      ? {
          key: 'activity',
          title: 'Sprawozdanie z działalności podpisane',
          text: 'Podpisuje elektronicznie zarząd, bez osoby prowadzącej księgi.',
          due: prepareBy,
        }
      : null,
    audited
      ? {
          key: 'audited',
          title: 'Badanie biegłego rewidenta',
          text: 'Sprawozdanie z badania musi być gotowe przed zatwierdzeniem. Bez niego podział wyniku jest nieważny.',
          due: approveBy,
        }
      : null,
    {
      key: 'shared',
      title: 'Udostępnione wspólnikom',
      text: 'Najpóźniej 15 dni przed zgromadzeniem wspólników.',
      due: data.meeting ? addDays(data.meeting, -15) : addDays(approveBy, -15),
    },
    {
      key: 'approved',
      title: 'Zatwierdzone przez zgromadzenie wspólników',
      text: 'Na tym samym zgromadzeniu: podział zysku albo pokrycie straty i absolutorium dla zarządu.',
      due: approveBy,
    },
    // sprawozdanie niezatwierdzone w terminie składa się dwa razy (art. 69 ust. 2)
    (approved ? approved > approveBy : today > approveBy)
      ? {
          key: 'filed_unapproved',
          title: 'Złożone w KRS bez zatwierdzenia',
          text: 'Minęło 6 miesięcy bez zatwierdzenia, więc sprawozdanie składa się dwa razy: teraz i ponownie po zatwierdzeniu.',
          due: addDays(approveBy, 15),
        }
      : null,
    {
      key: 'filed',
      title: 'Złożone w KRS',
      text: 'Bezpłatnie w systemie RDF na prs.ms.gov.pl. Dołącz: podpisany plik XML, uchwałę o zatwierdzeniu, uchwałę o podziale zysku albo pokryciu straty, a jeśli są – sprawozdanie z działalności, oświadczenia lub odmowy podpisu członków zarządu i sprawozdanie z badania. Zgłoszenie podpisuje osoba uprawniona do reprezentacji z numerem PESEL w KRS, np. członek zarządu.',
      due: addDays(approved ?? approveBy, 15),
    },
  ]
  return list
    .filter(s => s !== null)
    .map(s => {
      const done = data.steps[s.key] ?? null
      return { ...s, done, late: !done && !!s.due && today > s.due }
    })
}

/** Ile wyniku zostało do rozdysponowania (0 = podział się zgadza). */
export function resultLeft(net: number, result: Record<string, number>): number {
  const uses = net >= 0 ? PROFIT_USES : LOSS_USES
  return round2(Math.abs(net) - uses.reduce((s, u) => s + (result[u.key] ?? 0), 0))
}

export const KRS_DOCS = [
  { key: 'simplified', label: 'Uchwała o uproszczeniach' },
  { key: 'approve', label: 'Uchwała o zatwierdzeniu sprawozdania' },
  { key: 'result', label: 'Uchwała o wyniku finansowym' },
  { key: 'discharge', label: 'Uchwała o absolutorium' },
  { key: 'activity', label: 'Sprawozdanie z działalności' },
  { key: 'statement', label: 'Oświadczenie członka zarządu' },
] as const
export type KrsDoc = (typeof KRS_DOCS)[number]['key']

export interface KrsDocInput {
  company: { name: string; nip?: string | null; krs?: string | null; city?: string | null }
  from: string
  to: string
  unit: 'mikro' | 'mala'
  assets: number
  revenue: number
  net: number
  /** kwota za rok poprzedni; null = brak danych */
  previous: { assets: number; revenue: number; net: number } | null
  data: KrsData
}

const esc = (v: unknown) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
const zl = (n: number) =>
  `${round2(n)
    .toFixed(2)
    .replace('.', ',')
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} грн`
const pl = (d: string | null | undefined) => (d ? d.split('-').reverse().join('.') : '....................')
const LINE = '........................................'

/** Powód, dla którego dokumentu nie da się jeszcze przygotować, albo null. */
export function docProblem(doc: KrsDoc, d: KrsDocInput): string | null {
  if (doc === 'result' && Math.abs(d.net) >= 0.01 && Math.abs(resultLeft(d.net, d.data.result)) >= 0.01)
    return `Rozdziel cały wynik: zostało ${zl(resultLeft(d.net, d.data.result))}.`
  if (doc === 'activity' && !ACTIVITY_FIELDS.some(f => d.data.activityText[f.key]))
    return 'Uzupełnij treść sprawozdania z działalności.'
  return null
}

export function krsDocHtml(doc: KrsDoc, d: KrsDocInput): string {
  const period = `od ${pl(d.from)} do ${pl(d.to)}`
  const meeting = d.data.steps.approved ?? d.data.meeting
  const head = `<p class="company"><b>${esc(d.company.name)}</b>${d.company.nip ? `<br>NIP ${esc(d.company.nip)}` : ''}${d.company.krs ? `<br>KRS ${esc(d.company.krs)}` : ''}</p>`
  const resolution = (subject: string, body: string, secret = false, date: string | null = meeting) => `${head}
<h1>Uchwała nr ............<br>Zgromadzenia Wspólników spółki ${esc(d.company.name)}<br>z dnia ${pl(date)}</h1>
<h2>${subject}</h2>
${body}
<h3>Głosowanie</h3>
<p>Uchwałę podjęto w głosowaniu ${secret ? 'tajnym' : 'jawnym'}.<br>Głosy za: ............ &nbsp; przeciw: ............ &nbsp; wstrzymujące się: ............</p>
<div class="sign"><p>${LINE}<br>Przewodniczący zgromadzenia</p><p>${LINE}<br>Protokolant</p></div>`

  let title: string = KRS_DOCS.find(x => x.key === doc)!.label
  let body = ''
  if (doc === 'simplified') {
    const micro = d.unit === 'mikro'
    body = resolution(
      'w sprawie uproszczeń w sprawozdaniu finansowym',
      `<p>§ 1. Na podstawie art. 49c ustawy z dnia 29 września 1994 r. o rachunkowości Zgromadzenie Wspólników postanawia, że sprawozdanie finansowe za rok obrotowy ${period} zostanie sporządzone z zastosowaniem uproszczeń dla jednostki ${micro ? 'mikro (załącznik nr 4 do ustawy)' : 'małej (załącznik nr 5 do ustawy)'}.</p>` +
        (d.data.activity
          ? ''
          : `<p>§ 2. Spółka nie sporządza sprawozdania z działalności na podstawie art. 49 ust. ${micro ? 4 : 5} ustawy, a informacje o udziałach własnych przedstawia w ${micro ? 'informacjach uzupełniających do bilansu' : 'informacji dodatkowej'}.</p>`) +
        `<p>§ ${d.data.activity ? 2 : 3}. Uchwała wchodzi w życie z dniem podjęcia.</p>`,
      false,
      d.data.steps.simplified ?? null,
    )
  } else if (doc === 'approve') {
    body = resolution(
      'w sprawie zatwierdzenia sprawozdania finansowego',
      `<p>§ 1. Zgromadzenie Wspólników, po rozpatrzeniu, zatwierdza sprawozdanie finansowe spółki za rok obrotowy ${period}, na które składają się:</p><ul><li>${d.unit === 'mikro' ? 'informacje ogólne' : 'wprowadzenie do sprawozdania finansowego'},</li><li>bilans, który po stronie aktywów i pasywów wykazuje sumę ${zl(d.assets)},</li><li>rachunek zysków i strat, który wykazuje ${d.net < 0 ? 'stratę netto' : 'zysk netto'} w kwocie ${zl(Math.abs(d.net))},</li><li>${d.unit === 'mikro' ? 'informacje uzupełniające do bilansu' : 'dodatkowe informacje i objaśnienia'}.</li></ul>` +
        (d.data.activity
          ? `<p>§ 2. Zgromadzenie Wspólników zatwierdza sprawozdanie zarządu z działalności spółki za rok obrotowy ${period}.</p>`
          : '') +
        `<p>§ ${d.data.activity ? 3 : 2}. Uchwała wchodzi w życie z dniem podjęcia.</p>`,
    )
  } else if (doc === 'result') {
    const loss = d.net < 0
    title = loss ? 'Uchwała o pokryciu straty' : 'Uchwała o podziale zysku'
    const TEXT: Record<string, string> = {
      losses: 'na pokrycie strat z lat ubiegłych',
      reserve: 'na kapitał zapasowy',
      dividend: 'na dywidendę dla wspólników',
      retained: 'pozostaje jako zysk niepodzielony',
      from_reserve: 'z kapitału zapasowego',
      from_future: 'z zysków przyszłych lat',
    }
    const items = (loss ? LOSS_USES : PROFIT_USES)
      .filter(u => d.data.result[u.key])
      .map(u => `<li>kwota ${zl(d.data.result[u.key])} – ${TEXT[u.key]}</li>`)
      .join('')
    const dividend = !loss && d.data.result.dividend
    body = resolution(
      loss ? 'w sprawie pokrycia straty' : 'w sprawie podziału zysku',
      (Math.abs(d.net) < 0.01
        ? `<p>§ 1. Rok obrotowy ${period} zamknął się wynikiem zerowym, więc Zgromadzenie Wspólników nie dokonuje podziału zysku ani pokrycia straty.</p>`
        : `<p>§ 1. Zgromadzenie Wspólników postanawia ${loss ? 'pokryć stratę netto' : 'podzielić zysk netto'} za rok obrotowy ${period} w kwocie ${zl(Math.abs(d.net))} w następujący sposób:</p><ul>${items}</ul>`) +
        (dividend
          ? '<p>§ 2. Dzień dywidendy: .................... Termin wypłaty dywidendy: ....................</p>'
          : '') +
        `<p>§ ${dividend ? 3 : 2}. Uchwała wchodzi w życie z dniem podjęcia.</p>`,
    )
  } else if (doc === 'discharge') {
    body = resolution(
      'w sprawie udzielenia absolutorium członkowi zarządu',
      `<p>§ 1. Zgromadzenie Wspólników udziela ${LINE} (imię i nazwisko) absolutorium z wykonania obowiązków członka zarządu w roku obrotowym ${period}.</p><p>§ 2. Uchwała wchodzi w życie z dniem podjęcia.</p><p class="note">Osobna uchwała dla każdej osoby, która była w zarządzie w tym roku. Tej uchwały nie składa się w KRS.</p>`,
      true,
    )
  } else if (doc === 'activity') {
    const p = d.previous
    const row = (l: string, a: number, b?: number) =>
      `<tr><td>${l}</td><td class="n">${zl(a)}</td>${p ? `<td class="n">${zl(b ?? 0)}</td>` : ''}</tr>`
    body = `${head}<h1>Sprawozdanie zarządu z działalności spółki ${esc(d.company.name)}<br>za rok obrotowy ${period}</h1>
<h2>1. Stan majątkowy i wyniki</h2>
<table><tr><th></th><th>Rok obrotowy</th>${p ? '<th>Rok poprzedni</th>' : ''}</tr>${row('Suma bilansowa', d.assets, p?.assets)}${row('Przychody netto ze sprzedaży', d.revenue, p?.revenue)}${row('Zysk (strata) netto', d.net, p?.net)}</table>
${ACTIVITY_FIELDS.map((f, i) => `<h2>${i + 2}. ${esc(f.label)}</h2><p>${esc(d.data.activityText[f.key] ?? '[do uzupełnienia]').replace(/\n/g, '<br>')}</p>`).join('')}
<div class="sign"><p>${LINE}<br>Zarząd (podpis elektroniczny, data)</p></div>`
  } else {
    body = `${head}<h1>Oświadczenie członka zarządu</h1>
<p>Ja, ${LINE} (imię i nazwisko), członek zarządu spółki ${esc(d.company.name)}, oświadczam na podstawie art. 52 ust. 2b ustawy z dnia 29 września 1994 r. o rachunkowości, że sprawozdanie finansowe spółki za rok obrotowy ${period}, podpisane przez osobę, której powierzono prowadzenie ksiąg rachunkowych, w dniu .................... o godzinie ............, spełnia wymagania przewidziane w ustawie.</p>
<div class="sign"><p>${LINE}<br>Data i podpis</p></div>
<p class="note">Oświadczenie podpisuje się elektronicznie albo własnoręcznie (wtedy do KRS dołącza się skan).</p>`
  }
  // kwota nie łamie się między wierszami
  body = body.replace(/(\d) (?=\d{3},\d|\d{3} |zł)/g, '$1\u00a0')
  return `<!DOCTYPE html><html lang="pl"><head><meta charset="utf-8"><title>${esc(title)} – ${esc(d.company.name)}</title>
<style>body{font-family:Georgia,'Times New Roman',serif;font-size:14px;line-height:1.6;max-width:720px;margin:32px auto;padding:0 16px;color:#111}h1{font-size:17px;text-align:center;margin:28px 0 12px}h2{font-size:14px;margin:18px 0 6px}h3{font-size:14px;margin-top:24px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #999;padding:4px 8px;text-align:left}.n{text-align:right;white-space:nowrap}.sign{display:flex;justify-content:space-between;gap:24px;margin-top:56px;text-align:center}.note{font-size:12px;color:#555;margin-top:32px}@media print{.note{display:none}body{margin:0 auto}}</style></head><body>${body}</body></html>`
}
