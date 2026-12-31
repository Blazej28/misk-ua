/**
 * Załącznik nr 1 do wniosku o udzielenie cudzoziemcowi zezwolenia na pobyt czasowy
 * (pobyt czasowy i praca). Od 27.04.2026 r. pracodawca wypełnia go wyłącznie online w MOS
 * (link z e-maila od cudzoziemca) i tam podpisuje profilem zaufanym, podpisem osobistym
 * albo kwalifikowanym. Urząd nie przyjmuje papierowego ani PDF załącznika.
 *
 * Tu budujemy gotowe odpowiedzi do przepisania w MOS na podstawie danych firmy i kartoteki
 * cudzoziemca. Logika bez Reacta, żeby dało się ją testować.
 */
import { integerToWords } from '@/lib/hr/attendance/words'
import { contractLabel } from '@/lib/hr/contract-types'

export const ANNEX1_TITLE = 'Załącznik nr 1 do wniosku o udzielenie cudzoziemcowi zezwolenia na pobyt czasowy'

export interface Annex1Company {
  name: string
  nip?: string | null
  regon?: string | null
  krs?: string | null
  street?: string | null
  postal_code?: string | null
  city?: string | null
  address?: string | null
  legal_form?: string | null
  pkd_main?: string | null
}

export interface Annex1Worker {
  first_name: string
  last_name: string
  position: string | null
  contract_type: string | null
  contract_start: string | null
  contract_end: string | null
  hourly_rate: number | null
  default_hours: number | null
}

export interface Annex1Field {
  key: string
  label: string
  value: string
  multiline?: boolean
  /** Podpowiedź pod polem, np. co wpisać, gdy MiSK nie zna wartości. */
  hint?: string
}

export interface Annex1Section {
  id: string
  title: string
  fields: Annex1Field[]
}

/** Typowe zakresy obowiązków. Klucz dopasowujemy do nazwy stanowiska (małe litery, fragment). */
export const DUTY_TEMPLATES: { match: RegExp; code: string; duties: string[] }[] = [
  {
    match: /robotnik budowlan|pomocnik|pomocnicz/,
    code: '931301',
    duties: [
      'noszenie cegieł i zaprawy murarskiej na budowie;',
      'wykonywanie prac pomocniczych przy wykonywaniu szalowań i rusztowań;',
      'mieszanie, wylewanie i rozpościeranie materiałów, takich jak: beton, gips i zaprawa murarska;',
      'kopanie i wypełnianie dołów i rowów przy użyciu narzędzi ręcznych;',
      'rozpościeranie piasku, ziemi, żwiru i podobnych materiałów;',
      'ładowanie i rozładowywanie materiałów budowlanych oraz sprzętu i transportowanie ich w obrębie miejsc prowadzenia prac przy użyciu taczek, nosiłek i wózków ręcznych;',
      'wykonywanie prostych prac rozbiórkowych, w tym usuwanie gruzu;',
      'sprzątanie miejsc pracy i usuwanie przeszkód według otrzymanych instrukcji;',
      'posługiwanie się prostymi narzędziami ręcznymi, takimi jak łopata, kilof, taczka;',
      'przestrzeganie zasad ergonomii oraz przepisów BHP, ochrony ppoż. i ochrony środowiska wymaganych na stanowisku pracy.',
    ],
  },
]

export function dutyTemplateFor(position: string | null | undefined) {
  const p = (position ?? '').toLowerCase()
  if (!p) return null
  return DUTY_TEMPLATES.find(t => t.match.test(p)) ?? null
}

const JDG_FORMS = new Set(['jdg'])
const KRS_FORMS = new Set([
  'spolka_jawna',
  'spolka_partnerska',
  'spolka_komandytowa',
  'spolka_komandytowo_akcyjna',
  'spolka_zoo',
  'spolka_akcyjna',
  'prosta_spolka_akcyjna',
])

/** Podstawa prawna działalności: nazwa rejestru i numer wpisu. */
export function legalBasis(c: Annex1Company): string {
  const form = c.legal_form ?? ''
  if (c.krs || KRS_FORMS.has(form)) return `Krajowy Rejestr Sądowy, KRS nr ${c.krs || '…'}`
  if (form === 'spolka_cywilna') return `Umowa spółki cywilnej; wspólnicy wpisani do CEIDG (NIP spółki ${c.nip || '…'})`
  if (JDG_FORMS.has(form) || !form)
    return `Wpis do Centralnej Ewidencji i Informacji o Działalności Gospodarczej (CEIDG), NIP ${c.nip || '…'}`
  return `Rejestr właściwy dla formy prawnej, numer wpisu: …`
}

export function companyAddress(c: Annex1Company): string {
  const line = [c.street, [c.postal_code, c.city].filter(Boolean).join(' ')].filter(Boolean).join(', ')
  return `${line || c.address || ''}, Polska`.replace(/^, /, '')
}

const plMoney = (n: number) => n.toFixed(2).replace('.', ',')
const plDate = (d: string | null) => (d ? d.split('-').reverse().join('.') : '')

/** Wynagrodzenie brutto i słownie. Stawka godzinowa z kartoteki. */
export function salaryText(rate: number | null | undefined): { amount: string; words: string } {
  if (!rate || rate <= 0) return { amount: '', words: '' }
  const grosze = Math.round(rate * 100)
  const zl = Math.floor(grosze / 100)
  const gr = grosze % 100
  const zlWords = integerToWords(zl)
  const zlForm =
    zl === 1 ? 'złoty' : [2, 3, 4].includes(zl % 10) && ![12, 13, 14].includes(zl % 100) ? 'złote' : 'złotych'
  const words = `${zlWords} ${zlForm}${gr ? ` ${gr}/100` : ''} brutto za godzinę`
  return { amount: `${plMoney(rate)} zł brutto za godzinę`, words }
}

/** Wymiar czasu pracy: etat przy umowie o pracę, liczba godzin tygodniowo przy zleceniu. */
export function workingTime(w: Annex1Worker): string {
  const monthly = w.default_hours ?? 0
  const weekly = monthly > 0 ? Math.round(monthly / 4) : 0
  if (w.contract_type === 'employment_contract') {
    if (!monthly || monthly >= 160) return 'pełny etat (1/1), 40 godzin tygodniowo'
    return `część etatu, ok. ${weekly} godzin tygodniowo`
  }
  if (weekly) return `ok. ${weekly} godzin tygodniowo (${monthly} godzin miesięcznie)`
  return ''
}

export function buildAnnex1(company: Annex1Company, worker: Annex1Worker): Annex1Section[] {
  const tpl = dutyTemplateFor(worker.position)
  const salary = salaryText(worker.hourly_rate)
  const isJdg = (company.legal_form ?? 'jdg') === 'jdg'
  return [
    {
      id: 'employer',
      title: 'Dane podmiotu powierzającego wykonywanie pracy',
      fields: [
        { key: 'name', label: 'Nazwa / imię i nazwisko', value: company.name ?? '' },
        { key: 'address', label: 'Adres siedziby / miejsce zamieszkania (z krajem)', value: companyAddress(company) },
        { key: 'basis', label: 'Podstawa prawna działalności (rejestr i numer wpisu)', value: legalBasis(company) },
        { key: 'nip', label: 'NIP', value: company.nip ?? '' },
        { key: 'regon', label: 'REGON', value: company.regon ?? '' },
        {
          key: 'pesel',
          label: 'PESEL (tylko osoba fizyczna)',
          value: '',
          hint: isJdg ? 'Przy JDG wpisz PESEL właściciela.' : 'Przy spółce zostaw puste.',
        },
        {
          key: 'pkd',
          label: 'Podklasa PKD 2025 działalności związanej z pracą cudzoziemca',
          value: company.pkd_main ?? '',
          hint: 'MOS pyta o PKD 2025. Sprawdź kod w Ustawieniach firmy → PKD.',
        },
        { key: 'phone', label: 'Telefon', value: '' },
        { key: 'email', label: 'E-mail', value: '' },
      ],
    },
    {
      id: 'work',
      title: 'Informacje o pracy powierzanej cudzoziemcowi',
      fields: [
        { key: 'position', label: 'Stanowisko / rodzaj pracy', value: worker.position ?? '' },
        {
          key: 'code',
          label: 'Kod zawodu (Klasyfikacja zawodów i specjalności)',
          value: tpl?.code ?? '',
          hint: 'Sześć cyfr, np. 931301 Robotnik budowlany. Gdy nazwy nie ma na liście w MOS, wybierz „inne” i wpisz ręcznie.',
        },
        {
          key: 'place',
          label: 'Miejsce wykonywania pracy',
          value: company.city ?? '',
          hint: 'Przy kilku budowach wpisz miasta albo „teren województwa …”.',
        },
        {
          key: 'contract',
          label: 'Podstawa prawna wykonywania pracy (rodzaj umowy)',
          value: contractLabel(worker.contract_type),
        },
        { key: 'time', label: 'Wymiar czasu pracy (etat) / liczba godzin w tygodniu', value: workingTime(worker) },
        {
          key: 'salary',
          label: 'Proponowane wynagrodzenie brutto (zł)',
          value: salary.amount,
          hint: 'Nie niższe niż płaca minimalna i niż u Polaków na tym samym stanowisku.',
        },
        { key: 'salary_words', label: 'Wynagrodzenie słownie', value: salary.words },
        {
          key: 'duties',
          label: 'Zakres podstawowych obowiązków',
          value: tpl ? tpl.duties.map(d => `• ${d}`).join('\n') : '',
          multiline: true,
        },
        { key: 'from', label: 'Okres powierzenia pracy: od', value: plDate(worker.contract_start) },
        {
          key: 'to',
          label: 'Okres powierzenia pracy: do',
          value: plDate(worker.contract_end),
          hint: 'Przy pobycie czasowym zwykle do 3 lat.',
        },
      ],
    },
  ]
}

/** Oświadczenia o niekaralności (część z odpowiedziami a/b). Pkt 1–6 osoba fizyczna, pkt 7 spółka. */
export const ANNEX1_STATEMENTS = [
  'nie zostałem prawomocnie ukarany za wykroczenie z art. 120 ust. 1 ustawy o promocji zatrudnienia / warunkach powierzania pracy cudzoziemcom (ani ponownie w ciągu 2 lat)',
  'nie zostałem prawomocnie ukarany za wykroczenie z art. 120 ust. 3–5 tej ustawy',
  'nie zostałem skazany za przestępstwo z art. 218–221 Kodeksu karnego',
  'nie zostałem skazany za przestępstwo z art. 270–275 Kodeksu karnego popełnione w związku z postępowaniem o zezwolenie na pracę',
  'nie zostałem skazany za przestępstwo z art. 9 lub 10 ustawy z 15.06.2012 r. o skutkach powierzania pracy cudzoziemcom przebywającym nielegalnie',
  'nie zostałem prawomocnie ukarany za wykroczenie z art. 11 tej ustawy z 15.06.2012 r.',
  'podmiot, w imieniu którego składam oświadczenie, nie jest zarządzany ani kontrolowany przez osobę ukaraną lub skazaną za powyższe czyny',
]

export function annex1PlainText(sections: Annex1Section[], workerName: string): string {
  const out = [ANNEX1_TITLE, `Cudzoziemiec: ${workerName}`, '']
  for (const s of sections) {
    out.push(s.title.toUpperCase())
    for (const f of s.fields) out.push(`${f.label}: ${f.value || '—'}`)
    out.push('')
  }
  return out.join('\n')
}
