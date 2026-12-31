'use client'

import { APP_LOCALE } from '@/lib/country'
import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Card, CardContent } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { InfoTip } from '@/components/personal/info-tip'
import { PrintPdfButtons } from '@/components/invoicing/print-pdf-buttons'
import { api } from '@/lib/http/client'
import { useApp } from '@/lib/context'
import { averagePay, fteLabel, isFemale, type PayRow } from '@/lib/hr/certificate'
import { amountInWords } from '@/lib/notes/core'
import { todayInCountry } from '@/lib/today'

interface Emp {
  id: string
  first_name: string
  last_name: string
  pesel: string | null
  position: string | null
  hire_date: string | null
  street_address: string | null
  postal_code: string | null
  city: string | null
}
interface Contract {
  contract_type: string
  start_date: string | null
  end_date: string | null
  is_permanent: boolean | null
  hours_per_week: number | null
  is_active: boolean | null
  termination_date: string | null
}
interface Employer {
  name: string
  nip: string
  address: string
  postal_code: string
  city: string
  regon: string | null
}

const fmt = (v: number) => v.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const pl = (iso: string | null | undefined) => (iso ? iso.slice(0, 10).split('-').reverse().join('.') : '')
const today = () => todayInCountry()
const PURPOSES = [
  'banku (kredyt, karta, leasing)',
  'urzędu',
  'szkoły / przedszkola',
  'najmu mieszkania',
  'ośrodka pomocy społecznej',
  'innego podmiotu',
]

function CertificateInner() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const sp = useSearchParams()
  const docRef = useRef<HTMLDivElement>(null)
  const [employees, setEmployees] = useState<Emp[]>([])
  const [empId, setEmpId] = useState(sp.get('pracownik') ?? '')
  const [data, setData] = useState<{ employee: Emp; contracts: Contract[]; employer: Employer; pay: PayRow[] } | null>(
    null,
  )
  const [withPay, setWithPay] = useState(true)
  const [months, setMonths] = useState(3)
  const [purpose, setPurpose] = useState(PURPOSES[0])
  const [notice, setNotice] = useState(true)
  const [noSeizure, setNoSeizure] = useState(true)
  const [place, setPlace] = useState('')
  const [date, setDate] = useState(today())

  useEffect(() => {
    if (!companyId) return
    api<Emp[]>(`/api/hr/employees?companyId=${companyId}`)
      .then(r => setEmployees(Array.isArray(r) ? r : []))
      .catch(() => setEmployees([]))
  }, [companyId])

  useEffect(() => {
    if (!companyId || !empId) return
    setData(null)
    api<{ employee: Emp; contracts: Contract[]; employer: Employer; pay: PayRow[] }>(
      `/api/hr/certificate?companyId=${companyId}&employeeId=${empId}`,
    )
      .then(r => {
        setData(r)
        setPlace(p => p || r.employer.city)
      })
      .catch(e => toast.error((e as Error).message))
  }, [companyId, empId])

  const avg = useMemo(() => (data ? averagePay(data.pay, months) : null), [data, months])
  if (!companyId) return <div className="p-6 text-center text-muted-foreground">Wybierz firmę.</div>

  const e = data?.employee
  const c = data?.contracts.find(x => x.is_active) ?? data?.contracts[0]
  const female = isFemale(e?.pesel)
  const g = (m: string, f: string) => (female ? f : m)
  const isUop = c?.contract_type === 'employment_contract' || !c

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 pt-2 pb-8 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <h1 className="flex items-center gap-2 text-2xl font-bold">
          Zaświadczenie o zatrudnieniu i zarobkach
          <InfoTip icon="help" label="Co tu widać?">
            Gotowe zaświadczenie dla banku, urzędu albo wynajmującego. Dane pracownika i umowy biorą się z Kadr, a
            średnie wynagrodzenie z list płac z wybranych miesięcy. Sprawdź treść, wydrukuj albo pobierz PDF i podpisz.
          </InfoTip>
        </h1>
        {data && <PrintPdfButtons target={docRef} fileName={`Zaswiadczenie_${e?.last_name}_${date}`} />}
      </div>

      <Card className="print:hidden">
        <CardContent className="grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="space-y-1">
            <Label>Pracownik</Label>
            <Select value={empId} onValueChange={setEmpId}>
              <SelectTrigger aria-label="Pracownik">
                <SelectValue placeholder="Wybierz pracownika" />
              </SelectTrigger>
              <SelectContent>
                {employees.map(x => (
                  <SelectItem key={x.id} value={x.id}>
                    {x.last_name} {x.first_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label>Dla</Label>
            <Select value={purpose} onValueChange={setPurpose}>
              <SelectTrigger aria-label="Dla">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PURPOSES.map(p => (
                  <SelectItem key={p} value={p}>
                    {p}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label>Miejscowość</Label>
              <Input aria-label="Miejscowość" value={place} onChange={ev => setPlace(ev.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>Data</Label>
              <Input aria-label="Data" type="date" value={date} onChange={ev => setDate(ev.target.value)} />
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={withPay} onCheckedChange={setWithPay} /> Z wynagrodzeniem
          </label>
          <div className="flex items-center gap-2 text-sm">
            Średnia z
            <Select value={String(months)} onValueChange={v => setMonths(Number(v))} disabled={!withPay}>
              <SelectTrigger className="w-24">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[1, 3, 6, 12].map(m => (
                  <SelectItem key={m} value={String(m)}>
                    {m} mies.
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1 text-sm">
            <label className="flex items-center gap-2">
              <Switch checked={notice} onCheckedChange={setNotice} /> Nie jest w okresie wypowiedzenia
            </label>
            <label className="flex items-center gap-2">
              <Switch checked={noSeizure} onCheckedChange={setNoSeizure} /> Wynagrodzenie bez zajęć komorniczych
            </label>
          </div>
          {withPay && avg && avg.months.length === 0 && (
            <p className="text-sm text-amber-700 sm:col-span-3">
              Brak list płac tego pracownika z ostatniego roku: wynagrodzenia nie da się policzyć.
            </p>
          )}
        </CardContent>
      </Card>

      {empId && !data && (
        <div className="flex justify-center p-6">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      )}

      {data && e && (
        <div
          ref={docRef}
          className="invoice-sheet mx-auto max-w-[210mm] bg-white p-12 text-[14px] leading-relaxed text-neutral-900 shadow-sm print:max-w-none print:p-0 print:shadow-none"
        >
          <div className="flex justify-between">
            <div className="text-xs">
              <div className="font-semibold">{data.employer.name}</div>
              <div>{data.employer.address}</div>
              <div>
                {data.employer.postal_code} {data.employer.city}
              </div>
              <div>NIP: {data.employer.nip}</div>
              {data.employer.regon && <div>REGON: {data.employer.regon}</div>}
              <div className="mt-1 text-neutral-500">(pieczęć pracodawcy)</div>
            </div>
            <div>
              {place}, {pl(date)}
            </div>
          </div>
          <div className="mt-12 text-center text-lg font-bold tracking-wide">ZAŚWIADCZENIE</div>
          <div className="text-center">o zatrudnieniu{withPay ? ' i wynagrodzeniu' : ''}</div>
          <p className="mt-8 text-justify">
            Zaświadcza się, że {g('Pan', 'Pani')}{' '}
            <b>
              {e.first_name} {e.last_name}
            </b>
            {e.pesel ? `, PESEL ${e.pesel}` : ''}
            {e.street_address
              ? `, ${g('zamieszkały', 'zamieszkała')} ${e.street_address}, ${e.postal_code ?? ''} ${e.city ?? ''}`
              : ''}
            , jest {g('zatrudniony', 'zatrudniona')} w {data.employer.name} od dnia {pl(c?.start_date ?? e.hire_date)}{' '}
            {isUop
              ? `na podstawie umowy o pracę ${c?.is_permanent || !c?.end_date ? 'na czas nieokreślony' : `na czas określony do dnia ${pl(c.end_date)}`}, w ${fteLabel(c?.hours_per_week)}`
              : `na podstawie umowy cywilnoprawnej${c?.end_date ? ` zawartej do dnia ${pl(c.end_date)}` : ''}`}
            {e.position ? `, na stanowisku ${e.position}` : ''}.
          </p>
          {withPay && avg && avg.months.length > 0 && (
            <p className="mt-4 text-justify">
              Przeciętne miesięczne wynagrodzenie z ostatnich {avg.months.length}{' '}
              {avg.months.length === 1 ? 'miesiąca' : 'miesięcy'} (
              {avg.months.map(m => m.month.split('-').reverse().join('.')).join(', ')}) wynosi brutto{' '}
              <b>{fmt(avg.avgGross)} грн</b> (słownie: {amountInWords(avg.avgGross)}), netto{' '}
              <b>{fmt(avg.avgNet)} грн</b> (słownie: {amountInWords(avg.avgNet)}).
            </p>
          )}
          <p className="mt-4">
            {notice && `${g('Pracownik', 'Pracownica')} nie znajduje się w okresie wypowiedzenia umowy. `}
            {withPay && noSeizure && 'Wynagrodzenie nie jest obciążone zajęciami sądowymi ani administracyjnymi.'}
          </p>
          <p className="mt-4">
            Zaświadczenie wydaje się na prośbę {g('pracownika', 'pracownicy')} w celu przedstawienia w {purpose}.
          </p>
          <div className="mt-24 flex justify-end">
            <div className="w-64 border-t border-neutral-400 pt-1 text-center text-xs text-neutral-500">
              podpis i pieczęć pracodawcy lub osoby upoważnionej
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default function CertificatePage() {
  return (
    <Suspense fallback={null}>
      <CertificateInner />
    </Suspense>
  )
}
