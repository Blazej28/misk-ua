'use client'

import { round2 } from '@/lib/utils'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import type { AnnualFilingForm } from '@/lib/edeklaracje/annual'
import type { AnnualFiling, IncomeKind } from '@/lib/pit/annual'

const MONTHS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII']

export interface FilingForm {
  firstName: string
  lastName: string
  birthDate: string
  taxOffice: string
  address: Required<NonNullable<AnnualFiling['address']>>
  due: string[]
  paid: string[]
  quarterly: boolean
  iban: string
  oppConsent: boolean
  correction: boolean
  spouse: { firstName: string; lastName: string; pesel: string; revenue: string; costs: string; kind: IncomeKind }
  /** obdarowani (PIT/O część D) */
  donees: { name: string; id: string; amount: string }[]
}

const EMPTY_ADDRESS: FilingForm['address'] = {
  voivodeship: '',
  county: '',
  commune: '',
  street: '',
  houseNo: '',
  flatNo: '',
  city: '',
  postalCode: '',
}

const amount = (s: string) => Number(s.replace(/\s/g, '').replace(',', '.')) || 0
const cell = (v: number | undefined) => (Math.round(Number(v) || 0) ? String(Math.round(Number(v))) : '')
export const wholeZl = (s: string) => Math.max(0, Math.round(Number(s.replace(/\s/g, '').replace(',', '.')) || 0))
export const sumZl = (a: string[]) => a.reduce((s, v) => s + wholeZl(v), 0)

export function toFilingForm(f?: Partial<AnnualFiling> | null): FilingForm {
  return {
    firstName: f?.firstName ?? '',
    lastName: f?.lastName ?? '',
    birthDate: f?.birthDate ?? '',
    taxOffice: f?.taxOffice ?? '',
    address: { ...EMPTY_ADDRESS, ...f?.address },
    due: MONTHS.map((_, i) => cell(f?.advancesDue?.[i])),
    paid: MONTHS.map((_, i) => cell(f?.advancesPaid?.[i])),
    quarterly: !!f?.quarterly,
    iban: f?.iban ?? '',
    oppConsent: !!f?.oppConsent,
    correction: !!f?.correction,
    spouse: {
      firstName: f?.spouse?.firstName ?? '',
      lastName: f?.spouse?.lastName ?? '',
      pesel: f?.spouse?.pesel ?? '',
      revenue: f?.spouse?.revenue ? String(f.spouse.revenue) : '',
      costs: f?.spouse?.costs ? String(f.spouse.costs) : '',
      kind: f?.spouse?.kind ?? 'etat',
    },
    donees: (f?.donees ?? []).map(g => ({ name: g.name, id: g.id, amount: g.amount ? String(g.amount) : '' })),
  }
}

export function fromFilingForm(f: FilingForm): AnnualFiling {
  const { due, paid, address, iban, spouse, donees, ...rest } = f
  const givenTo = (donees ?? [])
    .map(g => ({ name: g.name.trim(), id: g.id.replace(/\D/g, ''), amount: amount(g.amount) }))
    .filter(g => g.name || g.id || g.amount)
  const hasSpouse = Object.entries(spouse).some(([k, v]) => k !== 'kind' && v.trim())
  return {
    ...rest,
    address: Object.fromEntries(
      Object.entries(address).map(([k, v]) => [k, v.trim()]),
    ) as unknown as FilingForm['address'],
    advancesDue: due.map(wholeZl),
    advancesPaid: paid.map(wholeZl),
    iban: iban.trim() || undefined,
    spouse: hasSpouse
      ? {
          firstName: spouse.firstName.trim(),
          lastName: spouse.lastName.trim(),
          pesel: spouse.pesel.trim(),
          revenue: amount(spouse.revenue),
          costs: amount(spouse.costs),
          kind: spouse.kind,
        }
      : undefined,
    donees: givenTo.length ? givenTo : undefined,
  }
}

/** Dane, których wymaga plik zeznania dla urzędu, a które nie zmieniają kwoty podatku. */
export function AnnualFilingCard({
  form,
  value,
  onChange,
  onPaid,
  declaredPaid,
  hasOpp,
  joint,
  spouseIncome,
  onSpouseIncome,
  monthly = true,
  donations = 0,
  hint = 'Potrzebne tylko do pliku zeznania. Podpowiedzi pochodzą z ustawień firmy, więc sprawdź je przed wysyłką.',
}: {
  hint?: string
  /** wpłaty za miesiące (nie ma ich w PIT-37) */
  monthly?: boolean
  /** suma darowizn z karty ulg – gdy większa od zera, urząd potrzebuje listy obdarowanych */
  donations?: number
  form: AnnualFilingForm | 'PIT-37'
  value: FilingForm
  onChange: (f: FilingForm) => void
  /** zmiana wpłat za miesiące: nowa suma do pola „Zaliczki wpłacone” */
  onPaid: (total: number) => void
  declaredPaid: number
  hasOpp: boolean
  /** wspólne rozliczenie: urząd dostaje też dane małżonka */
  joint: boolean
  spouseIncome: number
  /** przychód minus koszty małżonka – trafia do pola „Dochód małżonka” */
  onSpouseIncome: (income: number) => void
}) {
  const set = (p: Partial<FilingForm>) => onChange({ ...value, ...p })
  const net = (s: FilingForm['spouse']) => Math.max(0, round2(amount(s.revenue) - amount(s.costs)))
  const spouseNet = net(value.spouse)
  const setSpouse = (p: Partial<FilingForm['spouse']>) => {
    const next = { ...value.spouse, ...p }
    set({ spouse: next })
    if ('revenue' in p || 'costs' in p) onSpouseIncome(net(next))
  }
  const text = (
    label: string,
    v: string,
    on: (v: string) => void,
    extra?: { type?: string; placeholder?: string; className?: string },
  ) => (
    <div className={`space-y-1 ${extra?.className ?? ''}`}>
      <Label className="text-xs">{label}</Label>
      <Input
        aria-label={label}
        type={extra?.type}
        placeholder={extra?.placeholder}
        value={v}
        onChange={e => on(e.target.value)}
      />
    </div>
  )
  const addr = (label: string, k: keyof FilingForm['address'], placeholder?: string) =>
    text(label, value.address[k], v => set({ address: { ...value.address, [k]: v } }), { placeholder })
  const paidTotal = sumZl(value.paid)
  const what = form === 'PIT-28' ? 'Ryczałt' : 'Zaliczki'
  const last = (i: number) => !value.quarterly || i % 3 === 2

  return (
    <Card className="print:hidden">
      <CardHeader className="pb-2">
        <CardTitle className="text-base">Dane do wysyłki do urzędu</CardTitle>
        <CardDescription>{hint}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          {text('Pierwsze imię podatnika', value.firstName, v => set({ firstName: v }))}
          {text('Nazwisko podatnika', value.lastName, v => set({ lastName: v }))}
          {text('Data urodzenia', value.birthDate, v => set({ birthDate: v }), { type: 'date' })}
          {text('Kod urzędu skarbowego (miejsce zamieszkania)', value.taxOffice, v => set({ taxOffice: v }), {
            placeholder: '0000',
          })}
        </div>
        {joint && (
          <div className="space-y-2">
            <p className="text-xs font-semibold">Małżonek</p>
            <div className="grid gap-3 sm:grid-cols-3">
              {text('Pierwsze imię małżonka', value.spouse.firstName, v => setSpouse({ firstName: v }))}
              {text('Nazwisko małżonka', value.spouse.lastName, v => setSpouse({ lastName: v }))}
              {text('PESEL małżonka', value.spouse.pesel, v => setSpouse({ pesel: v }))}
              {text('Przychód małżonka', value.spouse.revenue, v => setSpouse({ revenue: v }))}
              {text('Koszty małżonka', value.spouse.costs, v => setSpouse({ costs: v }))}
              <div className="space-y-1">
                <Label className="text-xs">Źródło przychodu małżonka</Label>
                <select
                  aria-label="Źródło przychodu małżonka"
                  className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs"
                  value={value.spouse.kind}
                  onChange={e => setSpouse({ kind: e.target.value as IncomeKind })}
                >
                  <option value="etat">Etat</option>
                  <option value="zlecenie">Zlecenie, dzieło</option>
                </select>
              </div>
            </div>
            {spouseNet !== spouseIncome && (
              <p className="text-xs text-destructive">
                Przychód minus koszty małżonka ({spouseNet} грн) różni się od pola „Dochód małżonka” ({spouseIncome}{' '}
                грн).
              </p>
            )}
          </div>
        )}
        {form !== 'PIT-36L' && (
          <div className="space-y-2">
            <p className="text-xs font-semibold">Adres zamieszkania podatnika</p>
            <div className="grid gap-3 sm:grid-cols-3">
              {addr('Województwo', 'voivodeship')}
              {addr('Powiat', 'county')}
              {addr('Gmina', 'commune')}
              {addr('Ulica', 'street')}
              {addr('Nr domu', 'houseNo')}
              {addr('Nr lokalu', 'flatNo')}
              {addr('Miejscowość', 'city')}
              {addr('Kod pocztowy', 'postalCode', '00-000')}
            </div>
          </div>
        )}
        {monthly && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold">{what} za okresy (pełne złote)</p>
              <label className="flex items-center gap-2 text-xs">
                <Switch checked={value.quarterly} onCheckedChange={v => set({ quarterly: v })} /> rozliczenie kwartalne
              </label>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {MONTHS.map((m, i) =>
                last(i) ? (
                  <div key={m} className="flex items-center gap-2 text-xs">
                    <span className="w-14 shrink-0 text-muted-foreground">
                      {value.quarterly ? `${MONTHS[(i - 2) / 3]} kw.` : m}
                    </span>
                    {(['due', 'paid'] as const).map(k => {
                      const label = `${what} ${k === 'due' ? 'należne' : 'wpłacone'} za ${m}`
                      return (
                        <Input
                          key={k}
                          aria-label={label}
                          title={label}
                          placeholder={k === 'due' ? 'należne' : 'wpłacone'}
                          inputMode="numeric"
                          className="h-8"
                          value={value[k][i]}
                          onChange={e => {
                            const row = value[k].map((v, j) => (j === i ? e.target.value : v))
                            set({ [k]: row })
                            if (k === 'paid') onPaid(sumZl(row))
                          }}
                        />
                      )
                    })}
                  </div>
                ) : null,
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              Razem należne {sumZl(value.due)} грн, wpłacone {paidTotal} грн.
            </p>
            {paidTotal !== Math.round(declaredPaid) && (
              <p className="text-xs text-destructive">
                Wpłaty za okresy ({paidTotal} грн) różnią się od pola „Zaliczki wpłacone” ({Math.round(declaredPaid)}{' '}
                грн). Popraw je, bo urząd dostaje obie kwoty.
              </p>
            )}
          </div>
        )}
        {donations > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-semibold">Obdarowani (załącznik PIT/O)</p>
            <p className="text-xs text-muted-foreground">
              Każda organizacja albo parafia, której przekazano darowiznę: pełna nazwa, numer KRS albo NIP i kwota. Krwi
              oddanej honorowo tu nie wpisuj.
            </p>
            {(value.donees ?? []).map((g, i) => {
              const setG = (p: Partial<FilingForm['donees'][number]>) =>
                set({ donees: value.donees.map((x, j) => (j === i ? { ...x, ...p } : x)) })
              return (
                <div key={i} className="grid items-end gap-2 sm:grid-cols-[2fr_1fr_1fr_auto]">
                  {text('Nazwa obdarowanego', g.name, v => setG({ name: v }))}
                  {text('KRS albo NIP', g.id, v => setG({ id: v }), { placeholder: '0000000000' })}
                  {text('Kwota darowizny', g.amount, v => setG({ amount: v }))}
                  <button
                    type="button"
                    className="h-9 px-2 text-xs text-muted-foreground hover:text-destructive"
                    onClick={() => set({ donees: value.donees.filter((_, j) => j !== i) })}
                  >
                    Usuń
                  </button>
                </div>
              )
            })}
            <button
              type="button"
              className="text-xs font-medium text-primary hover:underline"
              onClick={() => set({ donees: [...(value.donees ?? []), { name: '', id: '', amount: '' }] })}
            >
              + Dodaj obdarowanego
            </button>
            {Math.abs((value.donees ?? []).reduce((s, g) => s + amount(g.amount), 0) - donations) >= 0.01 && (
              <p className="text-xs text-destructive">
                Suma kwot obdarowanych ({round2((value.donees ?? []).reduce((s, g) => s + amount(g.amount), 0))} грн)
                różni się od darowizn w karcie ulg ({round2(donations)} грн).
              </p>
            )}
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          {text('Rachunek do zwrotu nadpłaty (nieobowiązkowy)', value.iban, v => set({ iban: v }), {
            placeholder: 'PL00 0000 0000 0000 0000 0000 0000',
            className: 'sm:col-span-2',
          })}
          {hasOpp && (
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <Switch checked={value.oppConsent} onCheckedChange={v => set({ oppConsent: v })} /> zgoda na przekazanie
              organizacji imienia, nazwiska i adresu
            </label>
          )}
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <Switch checked={value.correction} onCheckedChange={v => set({ correction: v })} /> Korekta zeznania
          </label>
        </div>
      </CardContent>
    </Card>
  )
}
