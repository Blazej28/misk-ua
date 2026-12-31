import { tool } from 'ai'
import { z } from 'zod'
import { assess, hiringPaths, isPath } from '@/lib/hr/legalization/assess'
import {
  AGENCY_RULES,
  COUNTRIES,
  FEES,
  GOLDEN_RULES,
  LEGAL_STATE,
  LEGAL_UPDATES,
  STAROSTA_RULES,
  STAY_TYPES,
  WAGE_RULES,
  WORK_BASES,
  WORK_KINDS,
  type WorkKind,
} from '@/lib/hr/legalization/data'
import { CHEATSHEET } from '@/lib/hr/legalization/cheatsheet'

/**
 * MiSKa: wiedza o legalizacji pobytu i pracy cudzoziemców (Kadry → Legalizacja pobytu).
 * Bez bazy – te same dane i logika co przewodnik na ekranie (lib/hr/legalization), więc MiSKa
 * odpowiada tak samo jak przewodnik i ściąga z prezentacji biura.
 */
const SCREEN =
  'Kadry → Legalizacja pobytu (/hr/legalizacja): Przewodnik, Kalkulator 90/180, Cudzoziemcy w firmie, Ściąga'

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').trim()

/** Kod państwa z nazwy („Armenia”, „ormianin” nie), kodu („AM”) albo przymiotnika z początku nazwy. */
export function findCountry(q: string | null | undefined) {
  if (!q) return null
  const n = norm(q)
  return (
    COUNTRIES.find(c => c.code.toLowerCase() === n) ??
    COUNTRIES.find(c => norm(c.name) === n) ??
    COUNTRIES.find(c => n.length >= 4 && (norm(c.name).startsWith(n.slice(0, 5)) || n.startsWith(norm(c.name)))) ??
    null
  )
}

const list = (title: string, items: string[]) => (items.length ? [`${title}:`, ...items.map(i => `- ${i}`)] : [])

/** Slajdy ściągi pasujące do słów z pytania (tytuł, nagłówki, punkty). */
export function cheatSlides(topic: string, max = 4) {
  const words = norm(topic)
    .split(/[^a-z0-9]+/)
    .filter(w => w.length >= 3)
  if (!words.length) return []
  return CHEATSHEET.map(s => {
    const hay = norm([s.title, s.subtitle ?? '', ...s.columns.flatMap(c => [c.heading, ...c.items])].join(' '))
    const score = words.reduce((n, w) => n + (hay.includes(w) ? (norm(s.title).includes(w) ? 3 : 1) : 0), 0)
    return { s, score }
  })
    .filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, max)
    .map(x => x.s)
}

export function legalizationAnswer(input: {
  obywatelstwo?: string | null
  pobyt?: string | null
  praca?: string | null
  karta_polaka?: boolean | null
  temat?: string | null
  today?: string
}): string {
  const out: string[] = [`Stan prawny na ${LEGAL_STATE.date.split('-').reverse().join('.')} r. Ekran: ${SCREEN}.`]
  const c = findCountry(input.obywatelstwo)
  if (input.obywatelstwo && !c)
    out.push(
      `Nie znam państwa „${input.obywatelstwo}” na liście – traktuj jak „Inne państwo spoza UE” (zezwolenie na pracę, sprawdź ruch bezwizowy).`,
    )
  const country = c ?? (input.obywatelstwo ? findCountry('XX') : null)

  if (country) {
    for (const path of hiringPaths(country.code)) out.push('', ...list(path.title, path.items))
  }

  if (country && input.pobyt) {
    const work = (WORK_KINDS.some(k => k.key === input.praca) ? input.praca : 'standard') as WorkKind
    const r = assess({
      country: country.code,
      stay: input.pobyt,
      work,
      kartaPolaka: !!input.karta_polaka,
      today: input.today,
    })
    out.push('', `Wynik przewodnika (${r.verdict}): ${r.headline}`)
    if (r.stay) out.push(...list(`Pobyt – ${r.stay.label}`, r.stay.points))
    out.push(...list('Na co uważać', r.warnings))
    for (const o of r.options) {
      const b = WORK_BASES[o.basis]
      out.push(
        '',
        `${o.recommended ? 'ZALECANE' : 'Możliwe'}${o.blocked ? ' (NIEDOSTĘPNE)' : ''}: ${b.title}`,
        ...(o.blocked ? [`- ${o.blocked}`] : []),
        ...(o.note ? [`- ${o.note}`] : []),
        `- Kto składa: ${b.who}`,
        `- Gdzie: ${b.where}`,
        `- Opłata: ${b.fee}`,
        `- Ile trwa: ${b.timing}`,
        `- Na jak długo: ${b.duration}`,
        ...list('Dokumenty', b.documents),
        ...list('Kroki', b.steps),
        ...list('Terminy', b.deadlines),
      )
    }
    for (const s of r.sections.filter(x => !isPath(x))) out.push('', ...list(s.title, s.items))
  } else if (country) {
    out.push(
      '',
      `Podstawy pobytu do wyboru (pole „pobyt”): ${STAY_TYPES.filter(s => s.key !== 'eu')
        .map(s => `${s.key} = ${s.label}`)
        .join('; ')}.`,
    )
  }

  const topic = input.temat ?? ''
  const t = norm(topic)
  if (/krazu?|agencj|tymczas/.test(t))
    out.push('', ...list('Agencja pracy tymczasowej: KRAZ i obowiązki', AGENCY_RULES))
  if (/staros|pup|urzad pracy|oplat/.test(t)) out.push('', ...list('Rozliczenie ze starostą (PUP)', STAROSTA_RULES))
  if (/wynagr|stawk|plac|minimal|pensj/.test(t)) out.push('', ...list('Wynagrodzenie: obowiązkowe minimum', WAGE_RULES))
  if (/oplat|koszt|ile kosztuje/.test(t))
    out.push(
      '',
      `Opłaty za legalizację pracy: oświadczenie ${FEES.statement} грн; zezwolenie ${FEES.permitUpTo3m} грн do 3 mies., ${FEES.permitOver3m} грн powyżej; delegowanie ${FEES.posting} грн; sezonowe ${FEES.seasonal} грн; CUKR ${FEES.cukrPermit} + ${FEES.cukrCard} грн. Opłaty pobytowe są osobne.`,
    )
  for (const s of cheatSlides(topic)) {
    out.push('', `Ściąga, slajd ${s.slide}: ${s.title}${s.subtitle ? ` – ${s.subtitle}` : ''}`)
    for (const col of s.columns) out.push(...list(col.heading, col.items))
    if (s.basis) out.push(`Podstawa prawna: ${s.basis}`)
  }
  if (/zmian|nowo|rozporzadz|gruzj|kolumbi|wenezuel/.test(t))
    for (const u of LEGAL_UPDATES)
      out.push('', ...list(`Zmiana od ${u.effective.split('-').reverse().join('.')} r.: ${u.title}`, u.summary))

  if (!country && !topic) {
    out.push(
      '',
      ...list('Zasady', GOLDEN_RULES),
      'Grupy: UE/EOG/Szwajcaria – bez zezwolenia; Armenia, Białoruś, Mołdawia, Ukraina – oświadczenie (Ukraina: powiadomienie); pozostałe państwa – zezwolenie na pracę od wojewody.',
      `Tematy ściągi: ${CHEATSHEET.map(s => s.title).join('; ')}.`,
    )
  }
  out.push(
    '',
    'Odpowiadaj na podstawie powyższego, prostym językiem; wskaż ekran Kadry → Legalizacja pobytu. W nietypowej sprawie poradź potwierdzenie w urzędzie wojewódzkim albo PUP.',
  )
  return out.join('\n')
}

export function legalizationTool() {
  return tool({
    description:
      'Legalizacja pobytu i pracy cudzoziemców w Polsce (wiedza z przewodnika i ściągi biura w Kadrach → Legalizacja pobytu). ' +
      'Użyj przy każdym pytaniu o zatrudnienie cudzoziemca: „jak zatrudnić Ormianina”, „czy Gruzin na paszporcie może pracować”, ' +
      '„Karta Polaka a praca”, „wiza turystyczna”, „oświadczenie czy zezwolenie”, „ile kosztuje”, „KRAZ”, „starosta”, „wojewoda”, ' +
      '„minimalne wynagrodzenie cudzoziemca”, „90/180”, „CUKR / UKR”, „delegowanie”, „praca sezonowa”.',
    inputSchema: z.object({
      obywatelstwo: z
        .string()
        .optional()
        .nullable()
        .describe('Państwo po polsku albo kod ISO, np. „Armenia”, „GE”. Puste, gdy pytanie ogólne.'),
      pobyt: z
        .enum(STAY_TYPES.map(s => s.key) as [string, ...string[]])
        .optional()
        .nullable()
        .describe(
          'Podstawa pobytu, jeśli wiadomo: abroad (jest jeszcze w swoim kraju, chcemy sprowadzić), visa_free (paszport biometryczny, ruch bezwizowy), visa_c, visa_d, visa_tourist (wiza turystyczna/odwiedziny), pending (złożony wniosek, stempel), single_permit, blue_card, temp_other, permanent, ltr, ukr, cukr, protection, humanitarian, other_schengen, none.',
        ),
      praca: z
        .enum(WORK_KINDS.map(k => k.key) as [string, ...string[]])
        .optional()
        .nullable()
        .describe(
          'standard, agency (agencja pracy tymczasowej), seasonal, function (zarząd/prokura), posting (delegowanie).',
        ),
      karta_polaka: z.boolean().optional().nullable().describe('Czy ma ważną Kartę Polaka.'),
      temat: z
        .string()
        .optional()
        .nullable()
        .describe('Słowa kluczowe pytania, np. „KRAZ”, „opłaty”, „wynagrodzenie”.'),
    }),
    execute: async input => legalizationAnswer(input),
  })
}
