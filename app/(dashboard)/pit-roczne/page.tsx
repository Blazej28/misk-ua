'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, FileSignature, HeartPulse, Loader2, Plus, Printer, RefreshCw, Save, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  ANNUAL_FORM_LABELS,
  EXEMPTION_LABELS,
  EXEMPTION_LIMIT,
  computeAnnual,
  reliefLimits,
  type AnnualFiling,
  type AnnualForm,
  type AnnualInput,
  type EmploymentSource,
  type IncomeKind,
  type ExemptionKind,
} from '@/lib/pit/annual'
import { InfoTip } from '@/components/personal/info-tip'
import { AnnualFilingCard, fromFilingForm, toFilingForm, type FilingForm } from '@/components/pit/annual-filing-card'
import { SendToMfDialog } from '@/components/mf/send-to-mf-dialog'
import { watchUnsaved } from '@/lib/unsaved-work'
import { canFileAnnual, type AnnualFilingForm } from '@/lib/edeklaracje/annual'

interface Business {
  revenue: number
  costs: number
  revenueByRate: Record<string, number>
  social: number
  health: number
  advancesPaid: number
  lossDeduction: number
  /** ryczałt od 2027 r.: otwarte sprawy w ewidencji (decyzja księgowej, brak stawki) */
  rateBlockers?: string[]
}
interface SavedReturn {
  id: string
  form: AnnualForm
  taxpayer_name: string | null
  input: AnnualInput
  result: { taxDue: number; toPay: number; refund: number }
  status: string
  upo_number: string | null
  updated_at: string
}
interface Data {
  ready: boolean
  returns: SavedReturn[]
  business: Business
  suggested: AnnualForm
  health: { due: number; paid: number; toPay: number; overpaid: number } | null
  company: { name: string; nip: string; tax_form: string | null }
  settings: { owner_first_name: string | null; owner_last_name: string | null }
  filing: AnnualFiling
  canEdit: boolean
}

const STATUS: Record<string, string> = {
  draft: 'Szkic',
  ready: 'Gotowe do wysyłki',
  sent: 'Wysłane',
  accepted: 'Przyjęte (UPO)',
}
const pln = (v: number) =>
  `${(v ?? 0).toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} zł`
const n = (s: string | number | undefined) => {
  const x = Number(
    String(s ?? '')
      .replace(/\s/g, '')
      .replace(',', '.'),
  )
  return Number.isFinite(x) ? x : 0
}
const selectCls = 'h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs'

type Str<T> = { [K in keyof T]: string }
type EmpRow = Str<Required<Omit<EmploymentSource, 'kind'>>> & { kind: IncomeKind }
const EMPTY_EMP: EmpRow = {
  kind: 'etat',
  payer: '',
  revenue: '',
  costs: '',
  social: '',
  advance: '',
  health: '',
}
const EMPTY_DED = {
  ikze: '',
  donations: '',
  donationsChurch: '',
  bloodLiters: '',
  internet: '',
  rehabilitation: '',
  rehabCar: '',
  rehabGuide: '',
  rehabDog: '',
  rehabMedicines: '',
  thermo: '',
  thermoCarried: '',
  thermoUsedBefore: '',
  rnd: '',
  robotics: '',
  expansion: '',
  prototype: '',
  csr: '',
  housingInterest: '',
  housingTax: '',
  otherIncome: '',
}
const EMPTY_SPOUSE = {
  name: '',
  income: '',
  social: '',
  advances: '',
  health: '',
  ikze: '',
  internet: '',
  rehabilitation: '',
  thermo: '',
  donations: '',
}
interface ChildRow {
  months: string
  share: string
  disabled: boolean
  pesel: string
}

/** Osobny formularz na firmę (key): PIT-11, dzieci i małżonek jednego klienta nie mogą trafić do zeznania drugiego. */
export default function AnnualPitPage() {
  const { activeCompany } = useApp()
  const [year, setYear] = useState(() => new Date().getFullYear() - (new Date().getMonth() < 6 ? 1 : 0))
  return <AnnualPitView key={activeCompany?.id ?? ''} year={year} setYear={setYear} />
}

function AnnualPitView({ year, setYear }: { year: number; setYear: (y: number) => void }) {
  const { activeCompany } = useApp()
  const [data, setData] = useState<Data | null>(null)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [editId, setEditId] = useState<string | null>(null)
  const [form, setForm] = useState<AnnualForm>('PIT-36')
  const [name, setName] = useState('')
  const [useBusiness, setUseBusiness] = useState(true)
  const [biz, setBiz] = useState<Str<Omit<Business, 'revenueByRate'>>>({
    revenue: '',
    costs: '',
    social: '',
    health: '',
    advancesPaid: '',
    lossDeduction: '',
  })
  const [byRate, setByRate] = useState<Record<string, number>>({})
  const [emp, setEmp] = useState<EmpRow[]>([])
  const [ded, setDed] = useState(EMPTY_DED)
  const [children, setChildren] = useState<ChildRow[]>([])
  const [joint, setJoint] = useState(false)
  const [singleParent, setSingleParent] = useState(false)
  const [spouse, setSpouse] = useState(EMPTY_SPOUSE)
  const [exKind, setExKind] = useState<ExemptionKind | ''>('')
  const [exEligible, setExEligible] = useState('')
  const [capital, setCapital] = useState({
    revenue: '',
    costs: '',
    foreignTaxPaid: '',
    cryptoRevenue: '',
    cryptoCosts: '',
    cryptoLossFromPrevYears: '',
  })
  const [opp, setOpp] = useState('')
  const [filing, setFiling] = useState<FilingForm>(() => toFilingForm())
  const cid = activeCompany?.id

  const fillBusiness = (b: Business) => {
    setBiz({
      revenue: String(b.revenue),
      costs: String(b.costs),
      social: String(b.social),
      health: String(b.health),
      advancesPaid: String(b.advancesPaid),
      lossDeduction: String(b.lossDeduction),
    })
    setByRate(b.revenueByRate)
  }

  const loadSeq = useRef(0)
  // Treść formularza po wczytaniu lub zapisie; różnica = niezapisane zmiany (pytanie przy zmianie firmy)
  const cleanRef = useRef<string | null>(null)
  const markClean = useRef(false)

  const load = useCallback(async () => {
    if (!cid) return
    const seq = ++loadSeq.current
    setLoading(true)
    try {
      const res = await fetch(`/api/pit-roczne?company_id=${cid}&year=${year}`, { cache: 'no-store' })
      const json = await res.json()
      if (seq !== loadSeq.current) return
      if (!res.ok) throw new Error(json.error || 'Nie udało się wczytać danych')
      if (cleanRef.current === null) markClean.current = true
      setData(json)
      if (!editId) {
        setForm(json.suggested)
        fillBusiness(json.business)
        setFiling(toFilingForm(json.filing))
        setName(
          [json.settings.owner_first_name, json.settings.owner_last_name].filter(Boolean).join(' ') ||
            json.company.name,
        )
      }
    } catch (e) {
      if (seq === loadSeq.current) toast.error((e as Error).message)
    } finally {
      if (seq === loadSeq.current) setLoading(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cid, year])
  useEffect(() => {
    load()
  }, [load])

  const input: AnnualInput = useMemo(
    () => ({
      form,
      year,
      business:
        useBusiness && form !== 'PIT-37' && form !== 'PIT-38'
          ? {
              revenue: n(biz.revenue),
              costs: n(biz.costs),
              revenueByRate: byRate,
              rateBlockers: form === 'PIT-28' ? (data?.business?.rateBlockers ?? []) : [],
              social: n(biz.social),
              health: n(biz.health),
              advancesPaid: n(biz.advancesPaid),
              lossDeduction: n(biz.lossDeduction),
            }
          : undefined,
      employment:
        form === 'PIT-36' || form === 'PIT-37'
          ? emp.map(e => ({
              kind: e.kind,
              payer: e.payer,
              revenue: n(e.revenue),
              costs: n(e.costs),
              social: n(e.social),
              advance: n(e.advance),
              health: n(e.health),
            }))
          : [],
      capital:
        form === 'PIT-38'
          ? (Object.fromEntries(Object.entries(capital).map(([k, v]) => [k, n(v)])) as AnnualInput['capital'])
          : undefined,
      deductions: Object.fromEntries(
        Object.entries(ded)
          .filter(([, v]) => n(v))
          .map(([k, v]) => [k, n(v)]),
      ),
      children: children.map(c => ({
        months: n(c.months) || 12,
        share: c.share.trim() ? n(c.share) : 100,
        disabled: c.disabled,
        pesel: (form === 'PIT-36' && c.pesel.trim()) || undefined,
      })),
      spouse:
        joint && (form === 'PIT-36' || form === 'PIT-37')
          ? {
              name: spouse.name.trim() || undefined,
              income: n(spouse.income),
              social: n(spouse.social),
              advances: n(spouse.advances),
              health: n(spouse.health),
              deductions: {
                ikze: n(spouse.ikze),
                internet: n(spouse.internet),
                rehabilitation: n(spouse.rehabilitation),
                thermo: n(spouse.thermo),
                donations: n(spouse.donations),
              },
            }
          : null,
      singleParent: !joint && singleParent && (form === 'PIT-36' || form === 'PIT-37'),
      exemption: exKind && form !== 'PIT-38' ? { kind: exKind, eligibleRevenue: n(exEligible) || undefined } : null,
      oppKrs: opp.trim() || null,
      // dane małżonka zapisujemy tylko przy wspólnym rozliczeniu
      filing: canFileAnnual(form, year)
        ? { ...fromFilingForm(filing), ...(joint && form === 'PIT-36' ? {} : { spouse: undefined }) }
        : null,
    }),
    [
      form,
      year,
      useBusiness,
      biz,
      byRate,
      emp,
      capital,
      ded,
      children,
      joint,
      singleParent,
      spouse,
      exKind,
      exEligible,
      opp,
      filing,
    ],
  )

  const content = JSON.stringify([name, input])
  const contentRef = useRef(content)
  contentRef.current = content
  useEffect(() => {
    if (!markClean.current) return
    markClean.current = false
    cleanRef.current = content
  })
  useEffect(
    () =>
      watchUnsaved(
        () => cleanRef.current !== null && contentRef.current !== cleanRef.current,
        'Masz niezapisane zeznanie tej firmy. Po zmianie firmy wpisane dane przepadną.\n\nZmienić firmę?',
      ),
    [],
  )

  const result = useMemo(() => {
    try {
      return { ok: computeAnnual(input) }
    } catch (e) {
      return { err: (e as Error).message }
    }
  }, [input])

  const post = async (payload: Record<string, unknown>, ok: string) => {
    if (!cid) return null
    const saved = contentRef.current
    setBusy(true)
    try {
      const res = await fetch('/api/pit-roczne', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_id: cid, ...payload }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Nie udało się')
      toast.success(ok)
      if (payload.action === 'save') cleanRef.current = saved
      await load()
      return json
    } catch (e) {
      toast.error((e as Error).message)
      return null
    } finally {
      setBusy(false)
    }
  }

  const openSaved = (r: SavedReturn) => {
    markClean.current = true
    setEditId(r.id)
    setForm(r.form)
    setName(r.taxpayer_name ?? '')
    const i = r.input
    setUseBusiness(!!i.business)
    if (i.business) fillBusiness({ revenueByRate: {}, lossDeduction: 0, ...i.business } as Business)
    setEmp(
      (i.employment ?? []).map(e => ({
        kind: e.kind ?? 'etat',
        payer: e.payer,
        revenue: String(e.revenue),
        costs: String(e.costs),
        social: String(e.social),
        advance: String(e.advance),
        health: e.health ? String(e.health) : '',
      })),
    )
    setDed({
      ...EMPTY_DED,
      ...Object.fromEntries(Object.entries(i.deductions ?? {}).map(([k, v]) => [k, v ? String(v) : ''])),
    })
    setChildren(
      (i.children ?? []).map(c => ({
        months: String(c.months),
        share: c.share != null && c.share !== 100 ? String(c.share) : '',
        disabled: !!c.disabled,
        pesel: c.pesel ?? '',
      })),
    )
    setJoint(!!i.spouse)
    setSingleParent(!!i.singleParent)
    setExKind(i.exemption?.kind ?? '')
    setExEligible(i.exemption?.eligibleRevenue ? String(i.exemption.eligibleRevenue) : '')
    const sd = i.spouse?.deductions ?? {}
    setSpouse(
      i.spouse
        ? {
            name: i.spouse.name ?? '',
            income: String(i.spouse.income),
            social: String(i.spouse.social),
            advances: String(i.spouse.advances),
            health: i.spouse.health ? String(i.spouse.health) : '',
            ikze: sd.ikze ? String(sd.ikze) : '',
            internet: sd.internet ? String(sd.internet) : '',
            rehabilitation: sd.rehabilitation ? String(sd.rehabilitation) : '',
            thermo: sd.thermo ? String(sd.thermo) : '',
            donations: sd.donations ? String(sd.donations) : '',
          }
        : EMPTY_SPOUSE,
    )
    if (i.capital)
      setCapital(Object.fromEntries(Object.entries(i.capital).map(([k, v]) => [k, String(v)])) as typeof capital)
    setOpp(i.oppKrs ?? '')
    setFiling(toFilingForm(i.filing ?? data?.filing))
  }

  if (!activeCompany)
    return (
      <div className="flex h-[50vh] items-center justify-center text-muted-foreground">Wybierz klienta u góry.</div>
    )
  const field = (label: string, value: string, onChange: (v: string) => void, hint?: string) => (
    <div className="space-y-1">
      <Label className="text-xs">{label}</Label>
      <Input
        aria-label={label}
        inputMode="decimal"
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder="0,00"
      />
      {hint && <p className="text-[10px] text-muted-foreground">{hint}</p>}
    </div>
  )
  const hasBusiness = form === 'PIT-36' || form === 'PIT-36L' || form === 'PIT-28'
  const limits = reliefLimits(year)

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between print:hidden">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <FileSignature className="h-6 w-6 text-primary" /> Roczne PIT{' '}
            <InfoTip icon="help" label="Co tu widać?">
              Zeznanie roczne z danymi z KPiR, PIT-11, ulgami i wspólnym rozliczeniem, plus roczna składka zdrowotna.
            </InfoTip>
          </h1>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1">
            <Label className="text-xs">Rok podatkowy</Label>
            <Input
              aria-label="Rok podatkowy"
              type="number"
              className="w-24"
              value={year}
              onChange={e => {
                setEditId(null)
                setYear(Number(e.target.value) || year)
              }}
            />
          </div>
          <Button aria-label="Odśwież" variant="outline" size="icon" onClick={load} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </Button>
          <Button variant="outline" onClick={() => window.print()}>
            <Printer className="mr-2 h-4 w-4" /> Drukuj
          </Button>
        </div>
      </div>

      {data && !data.ready && (
        <Card className="border-amber-500/40 print:hidden">
          <CardContent className="flex gap-2 p-4 text-sm">
            <AlertTriangle className="h-4 w-4 text-amber-700 dark:text-amber-400" /> Liczenie działa już teraz.
            Zapisywanie zeznań zacznie działać po uruchomieniu skryptu SQL 043-zeznania-roczne.sql.
          </CardContent>
        </Card>
      )}

      {data && data.returns.length > 0 && (
        <Card className="print:hidden">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Zapisane zeznania za {year}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {data.returns.map(r => (
              <div
                key={r.id}
                className={`flex flex-wrap items-center justify-between gap-2 rounded border p-2 text-sm ${editId === r.id ? 'border-primary' : ''}`}
              >
                <button
                  type="button"
                  className="rounded text-left hover:text-primary hover:underline"
                  onClick={() => openSaved(r)}
                >
                  <strong>{r.form}</strong> · {r.taxpayer_name} ·{' '}
                  {r.result.toPay ? `do zapłaty ${pln(r.result.toPay)}` : `zwrot ${pln(r.result.refund)}`}
                </button>
                <div className="flex flex-wrap items-center gap-2">
                  {data.canEdit && canFileAnnual(r.form, year) && cid && (
                    <SendToMfDialog
                      key={r.updated_at}
                      companyId={cid}
                      source="pit_roczny"
                      sourceId={r.id}
                      gateway="edek"
                      title={`${r.form} za ${year}`}
                      triggerLabel="Wyślij do urzędu"
                      note="Do urzędu idzie ostatnio zapisana wersja zeznania. Przed prawdziwą wysyłką sprawdź je w środowisku testowym MF."
                      owner={{
                        nip: data.company.nip,
                        firstName: r.input.filing?.firstName,
                        lastName: r.input.filing?.lastName,
                        birthDate: r.input.filing?.birthDate,
                      }}
                      onChanged={load}
                    />
                  )}
                  {data.canEdit ? (
                    <select
                      className="h-8 rounded border bg-transparent px-2 text-xs"
                      value={r.status}
                      onChange={e =>
                        post(
                          { action: 'status', id: r.id, status: e.target.value, upo_number: r.upo_number },
                          'Status zmieniony',
                        )
                      }
                    >
                      {Object.entries(STATUS).map(([k, l]) => (
                        <option key={k} value={k}>
                          {l}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <Badge variant="outline">{STATUS[r.status]}</Badge>
                  )}
                  {data.canEdit && (
                    <Button
                      aria-label="Usuń"
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7"
                      onClick={() =>
                        confirm('Usunąć zapisane zeznanie?') && post({ action: 'delete', id: r.id }, 'Usunięto')
                      }
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              </div>
            ))}
            {editId && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setEditId(null)
                  if (data) {
                    fillBusiness(data.business)
                    setFiling(toFilingForm(data.filing))
                  }
                }}
              >
                <Plus className="mr-2 h-4 w-4" /> Nowe zeznanie
              </Button>
            )}
          </CardContent>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <div className="space-y-4">
          <Card>
            <CardContent className="grid gap-3 p-4 sm:grid-cols-2">
              <div className="space-y-1">
                <Label className="text-xs">Formularz</Label>
                <select
                  aria-label="Formularz"
                  className={selectCls}
                  value={form}
                  onChange={e => setForm(e.target.value as AnnualForm)}
                >
                  {(Object.keys(ANNUAL_FORM_LABELS) as AnnualForm[]).map(f => (
                    <option key={f} value={f}>
                      {ANNUAL_FORM_LABELS[f]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Podatnik</Label>
                <Input aria-label="Podatnik" value={name} onChange={e => setName(e.target.value)} />
              </div>
            </CardContent>
          </Card>

          {hasBusiness && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center justify-between text-base">
                  Działalność gospodarcza
                  <label className="flex items-center gap-2 text-xs font-normal">
                    <Switch checked={useBusiness} onCheckedChange={setUseBusiness} /> uwzględnij
                  </label>
                </CardTitle>
                <CardDescription>
                  Podstawione z KPiR / ewidencji i ustawień PIT za {year} (z udziałem w spółce i remanentem). Możesz
                  poprawić.
                </CardDescription>
              </CardHeader>
              {useBusiness && (
                <CardContent className="grid gap-3 sm:grid-cols-3">
                  {field('Przychód', biz.revenue, v => setBiz(s => ({ ...s, revenue: v })))}
                  {form !== 'PIT-28' && field('Koszty', biz.costs, v => setBiz(s => ({ ...s, costs: v })))}
                  {field('Składki społeczne zapłacone', biz.social, v => setBiz(s => ({ ...s, social: v })))}
                  {field('Składka zdrowotna zapłacona', biz.health, v => setBiz(s => ({ ...s, health: v })))}
                  {field('Zaliczki wpłacone', biz.advancesPaid, v => setBiz(s => ({ ...s, advancesPaid: v })))}
                  {field('Strata z lat ubiegłych', biz.lossDeduction, v => setBiz(s => ({ ...s, lossDeduction: v })))}
                  {form === 'PIT-28' && Object.keys(byRate).length > 0 && (
                    <p className="text-xs text-muted-foreground sm:col-span-3">
                      Przychód wg stawek:{' '}
                      {Object.entries(byRate)
                        .map(([k, v]) => `${k.replace('.', ',')}%: ${pln(v)}`)
                        .join(' · ')}
                    </p>
                  )}
                  {data && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="sm:col-span-3 sm:w-fit"
                      onClick={() => fillBusiness(data.business)}
                    >
                      Podstaw ponownie z KPiR
                    </Button>
                  )}
                </CardContent>
              )}
            </Card>
          )}

          {(form === 'PIT-36' || form === 'PIT-37') && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Etat, zlecenia, dzieło (PIT-11)</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {emp.map((e, i) => (
                  <div key={i} className="grid gap-2 rounded border p-2 sm:grid-cols-8">
                    <div className="space-y-1 sm:col-span-2">
                      <Label className="text-xs">Płatnik</Label>
                      <Input
                        aria-label="Płatnik"
                        value={e.payer}
                        onChange={ev => setEmp(a => a.map((x, j) => (j === i ? { ...x, payer: ev.target.value } : x)))}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Rodzaj</Label>
                      <select
                        aria-label="Rodzaj przychodu z PIT-11"
                        className={selectCls}
                        value={e.kind}
                        onChange={ev =>
                          setEmp(a => a.map((x, j) => (j === i ? { ...x, kind: ev.target.value as IncomeKind } : x)))
                        }
                      >
                        <option value="etat">Etat</option>
                        <option value="zlecenie">Zlecenie, dzieło</option>
                      </select>
                    </div>
                    {(['revenue', 'costs', 'social', 'health', 'advance'] as const).map(k => (
                      <div key={k} className="space-y-1">
                        <Label className="text-xs">
                          {
                            {
                              revenue: 'Przychód',
                              costs: 'Koszty',
                              social: 'Składki społ.',
                              health: 'Składka zdrow.',
                              advance: 'Zaliczka',
                            }[k]
                          }
                        </Label>
                        <Input
                          aria-label={
                            {
                              revenue: 'Przychód',
                              costs: 'Koszty',
                              social: 'Składki społ.',
                              health: 'Składka zdrow.',
                              advance: 'Zaliczka',
                            }[k]
                          }
                          inputMode="decimal"
                          value={e[k]}
                          onChange={ev => setEmp(a => a.map((x, j) => (j === i ? { ...x, [k]: ev.target.value } : x)))}
                        />
                      </div>
                    ))}
                    <Button
                      size="sm"
                      variant="ghost"
                      className="sm:col-span-8 sm:w-fit"
                      onClick={() => setEmp(a => a.filter((_, j) => j !== i))}
                    >
                      <Trash2 className="mr-1 h-3.5 w-3.5" /> Usuń
                    </Button>
                  </div>
                ))}
                <Button size="sm" variant="outline" onClick={() => setEmp(a => [...a, { ...EMPTY_EMP }])}>
                  <Plus className="mr-2 h-4 w-4" /> Dodaj PIT-11
                </Button>
              </CardContent>
            </Card>
          )}

          {form === 'PIT-38' && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Kapitały (PIT-8C) i kryptowaluty</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-3 sm:grid-cols-3">
                {field('Przychód z papierów', capital.revenue, v => setCapital(s => ({ ...s, revenue: v })))}
                {field('Koszty', capital.costs, v => setCapital(s => ({ ...s, costs: v })))}
                {field('Podatek zapłacony za granicą', capital.foreignTaxPaid, v =>
                  setCapital(s => ({ ...s, foreignTaxPaid: v })),
                )}
                {field('Przychód z kryptowalut', capital.cryptoRevenue, v =>
                  setCapital(s => ({ ...s, cryptoRevenue: v })),
                )}
                {field('Koszty kryptowalut', capital.cryptoCosts, v => setCapital(s => ({ ...s, cryptoCosts: v })))}
                {field('Nadwyżka kosztów krypto z lat ubiegłych', capital.cryptoLossFromPrevYears, v =>
                  setCapital(s => ({ ...s, cryptoLossFromPrevYears: v })),
                )}
              </CardContent>
            </Card>
          )}

          {form !== 'PIT-38' && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">
                  Zwolnienie przychodu do {EXEMPTION_LIMIT.toLocaleString(APP_LOCALE)} zł
                </CardTitle>
                <CardDescription>
                  Ulga dla młodych, na powrót, dla rodzin 4+ i dla seniorów mają jeden wspólny limit. Ulga dla młodych
                  obejmuje tylko etat i zlecenia, pozostałe także działalność.
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label className="text-xs">Rodzaj zwolnienia</Label>
                  <select
                    aria-label="Rodzaj zwolnienia"
                    className={selectCls}
                    value={exKind}
                    onChange={e => setExKind(e.target.value as ExemptionKind | '')}
                  >
                    <option value="">Bez zwolnienia</option>
                    {(Object.keys(EXEMPTION_LABELS) as ExemptionKind[]).map(k => (
                      <option key={k} value={k}>
                        {EXEMPTION_LABELS[k]}
                      </option>
                    ))}
                  </select>
                </div>
                {exKind &&
                  field(
                    'Przychód objęty zwolnieniem (gdy tylko część roku)',
                    exEligible,
                    setExEligible,
                    'puste = cały przychód do limitu',
                  )}
              </CardContent>
            </Card>
          )}

          {form !== 'PIT-38' && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  Odliczenia i ulgi <Badge variant="outline">PIT/O</Badge>
                  {(form === 'PIT-36' || form === 'PIT-37') && <Badge variant="outline">PIT/D</Badge>}
                </CardTitle>
                <CardDescription>
                  {form === 'PIT-36L'
                    ? 'Na podatku liniowym: IKZE, termomodernizacja i ulgi dla firm.'
                    : form === 'PIT-28'
                      ? 'Na ryczałcie odliczasz od przychodu: IKZE, internet, rehabilitację, termomodernizację i darowizny.'
                      : 'Limity pilnujemy sami: przekroczenie zostanie obcięte i opisane w podsumowaniu.'}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <p className="text-xs font-semibold">Oszczędzanie i dom</p>
                  <div className="grid gap-3 sm:grid-cols-3">
                    {field(
                      'IKZE',
                      ded.ikze,
                      v => setDed(s => ({ ...s, ikze: v })),
                      `limit ${limits.ikze.toLocaleString(APP_LOCALE)} zł, z firmą ${limits.ikzeBusiness.toLocaleString(APP_LOCALE)} zł`,
                    )}
                    {field(
                      'Termomodernizacja: wydatki w roku',
                      ded.thermo,
                      v => setDed(s => ({ ...s, thermo: v })),
                      'do 53 000 zł na osobę (łącznie)',
                    )}
                    {field(
                      'Termomodernizacja: nieodliczone z lat poprzednich',
                      ded.thermoCarried,
                      v => setDed(s => ({ ...s, thermoCarried: v })),
                      'do 6 lat od roku wydatku',
                    )}
                    {field(
                      'Termomodernizacja: odliczone już wcześniej',
                      ded.thermoUsedBefore,
                      v => setDed(s => ({ ...s, thermoUsedBefore: v })),
                      'zmniejsza limit 53 000 zł',
                    )}
                    {form !== 'PIT-36L' &&
                      field(
                        'Internet',
                        ded.internet,
                        v => setDed(s => ({ ...s, internet: v })),
                        year >= 2027
                          ? 'tylko gdy pierwszy raz odliczono ją za 2026 r.'
                          : 'do 760 zł, w dwóch kolejnych latach',
                      )}
                  </div>
                </div>
                {form !== 'PIT-36L' && (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold">Ulga rehabilitacyjna</p>
                    <div className="grid gap-3 sm:grid-cols-3">
                      {field(
                        'Wydatki bez limitu',
                        ded.rehabilitation,
                        v => setDed(s => ({ ...s, rehabilitation: v })),
                        'np. turnus, sprzęt, przystosowanie mieszkania',
                      )}
                      {field('Samochód', ded.rehabCar, v => setDed(s => ({ ...s, rehabCar: v })), 'do 2280 zł')}
                      {field(
                        'Opiekun / przewodnik',
                        ded.rehabGuide,
                        v => setDed(s => ({ ...s, rehabGuide: v })),
                        'do 2280 zł',
                      )}
                      {field('Pies asystujący', ded.rehabDog, v => setDed(s => ({ ...s, rehabDog: v })), 'do 2280 zł')}
                      {field('Leki: nadwyżka ponad 100 zł/mies.', ded.rehabMedicines, v =>
                        setDed(s => ({ ...s, rehabMedicines: v })),
                      )}
                    </div>
                  </div>
                )}
                {form !== 'PIT-36L' && (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold">Darowizny</p>
                    <div className="grid gap-3 sm:grid-cols-3">
                      {field(
                        'Pożytek publiczny, cele religijne',
                        ded.donations,
                        v => setDed(s => ({ ...s, donations: v })),
                        'razem z krwiodawstwem do 6%',
                      )}
                      {field(
                        'Honorowe krwiodawstwo (litry)',
                        ded.bloodLiters,
                        v => setDed(s => ({ ...s, bloodLiters: v })),
                        `${limits.bloodPerLiter} zł za litr`,
                      )}
                      {field(
                        'Kościelna działalność charytatywna',
                        ded.donationsChurch,
                        v => setDed(s => ({ ...s, donationsChurch: v })),
                        'bez limitu',
                      )}
                    </div>
                  </div>
                )}
                {(form === 'PIT-36L' || (form === 'PIT-36' && useBusiness)) && (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold">Ulgi dla firm (od dochodu z działalności)</p>
                    <div className="grid gap-3 sm:grid-cols-3">
                      {field('B+R (PIT/BR)', ded.rnd, v => setDed(s => ({ ...s, rnd: v })))}
                      {field('Robotyzacja', ded.robotics, v => setDed(s => ({ ...s, robotics: v })))}
                      {field('Ekspansja', ded.expansion, v => setDed(s => ({ ...s, expansion: v })))}
                      {field('Prototyp', ded.prototype, v => setDed(s => ({ ...s, prototype: v })))}
                      {field('Sponsoring: sport, kultura, edukacja', ded.csr, v => setDed(s => ({ ...s, csr: v })))}
                    </div>
                  </div>
                )}
                {(form === 'PIT-36' || form === 'PIT-37') && (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold">Ulgi mieszkaniowe – prawa nabyte (PIT/D) i inne dochody</p>
                    <div className="grid gap-3 sm:grid-cols-3">
                      {field('Ulga odsetkowa (od dochodu)', ded.housingInterest, v =>
                        setDed(s => ({ ...s, housingInterest: v })),
                      )}
                      {field('Ulga budowlana / remontowa (od podatku)', ded.housingTax, v =>
                        setDed(s => ({ ...s, housingTax: v })),
                      )}
                      {field('Inne dochody (np. najem na skali)', ded.otherIncome, v =>
                        setDed(s => ({ ...s, otherIncome: v })),
                      )}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {(form === 'PIT-36' || form === 'PIT-37') && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Ulga na dzieci</CardTitle>
                <CardDescription>
                  1112,04 zł rocznie na 1. i 2. dziecko, 2000,04 zł na 3., 2700 zł na 4. i kolejne. Przy jednym dziecku
                  limit dochodu 112 000 zł (małżonkowie, samotny rodzic) albo 56 000 zł. Niewykorzystana ulga wraca w
                  zwrocie do wysokości składek.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {children.map((c, i) => (
                  <div key={i} className="flex flex-wrap items-end gap-2 rounded border p-2">
                    <div className="space-y-1">
                      <Label className="text-xs">Dziecko {i + 1}: miesiące</Label>
                      <Input
                        aria-label={`Dziecko ${i + 1}: miesiące`}
                        className="w-20"
                        inputMode="numeric"
                        value={c.months}
                        onChange={e =>
                          setChildren(a => a.map((x, j) => (j === i ? { ...x, months: e.target.value } : x)))
                        }
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Udział w uldze %</Label>
                      <Input
                        aria-label="Udział w uldze %"
                        className="w-20"
                        inputMode="numeric"
                        placeholder="100"
                        value={c.share}
                        onChange={e =>
                          setChildren(a => a.map((x, j) => (j === i ? { ...x, share: e.target.value } : x)))
                        }
                      />
                    </div>
                    {form === 'PIT-36' && (
                      <div className="space-y-1">
                        <Label className="text-xs">PESEL dziecka</Label>
                        <Input
                          aria-label={`PESEL dziecka ${i + 1}`}
                          className="w-32"
                          inputMode="numeric"
                          maxLength={11}
                          value={c.pesel}
                          onChange={e =>
                            setChildren(a => a.map((x, j) => (j === i ? { ...x, pesel: e.target.value } : x)))
                          }
                        />
                      </div>
                    )}
                    <label className="flex h-9 items-center gap-2 text-xs">
                      <Switch
                        checked={c.disabled}
                        onCheckedChange={v => setChildren(a => a.map((x, j) => (j === i ? { ...x, disabled: v } : x)))}
                      />{' '}
                      z niepełnosprawnością
                    </label>
                    <Button
                      aria-label="Usuń"
                      size="icon"
                      variant="ghost"
                      className="h-8 w-8"
                      onClick={() => setChildren(a => a.filter((_, j) => j !== i))}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ))}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setChildren(a => [...a, { months: '12', share: '', disabled: false, pesel: '' }])}
                >
                  <Plus className="mr-1 h-3.5 w-3.5" /> Dodaj dziecko
                </Button>
              </CardContent>
            </Card>
          )}

          {(form === 'PIT-36' || form === 'PIT-37') && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center justify-between text-base">
                  Wspólne rozliczenie z małżonkiem
                  <Switch
                    aria-label="Wspólne rozliczenie z małżonkiem"
                    checked={joint}
                    onCheckedChange={v => {
                      setJoint(v)
                      if (v) setSingleParent(false)
                    }}
                  />
                </CardTitle>
                <CardDescription>
                  Gdy małżeństwo trwało do końca roku i jest wspólność majątkowa. Nie można, jeśli któreś z małżonków ma
                  działalność na liniowym albo ryczałcie (ryczałt z najmu prywatnego nie przeszkadza).
                </CardDescription>
              </CardHeader>
              {joint && (
                <CardContent className="space-y-3">
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="space-y-1">
                      <Label className="text-xs">Imię i nazwisko małżonka</Label>
                      <Input
                        aria-label="Imię i nazwisko małżonka"
                        value={spouse.name}
                        onChange={e => setSpouse(s => ({ ...s, name: e.target.value }))}
                      />
                    </div>
                    {field('Dochód małżonka (przychód minus koszty)', spouse.income, v =>
                      setSpouse(s => ({ ...s, income: v })),
                    )}
                    {field('Składki społeczne małżonka', spouse.social, v => setSpouse(s => ({ ...s, social: v })))}
                    {field(
                      'Składka zdrowotna małżonka',
                      spouse.health,
                      v => setSpouse(s => ({ ...s, health: v })),
                      'do zwrotu ulgi na dzieci',
                    )}
                    {field('Zaliczki małżonka', spouse.advances, v => setSpouse(s => ({ ...s, advances: v })))}
                  </div>
                  <p className="text-xs font-semibold">Ulgi małżonka (własne limity)</p>
                  <div className="grid gap-3 sm:grid-cols-3">
                    {field('IKZE małżonka', spouse.ikze, v => setSpouse(s => ({ ...s, ikze: v })))}
                    {field(
                      'Termomodernizacja małżonka',
                      spouse.thermo,
                      v => setSpouse(s => ({ ...s, thermo: v })),
                      'osobny limit 53 000 zł',
                    )}
                    {field(
                      'Internet małżonka',
                      spouse.internet,
                      v => setSpouse(s => ({ ...s, internet: v })),
                      'do 760 zł',
                    )}
                    {field('Rehabilitacja małżonka', spouse.rehabilitation, v =>
                      setSpouse(s => ({ ...s, rehabilitation: v })),
                    )}
                    {field(
                      'Darowizny małżonka',
                      spouse.donations,
                      v => setSpouse(s => ({ ...s, donations: v })),
                      'do 6% dochodu małżonka',
                    )}
                  </div>
                </CardContent>
              )}
              <CardContent className={joint ? 'border-t pt-3' : 'pt-0'}>
                <label className="flex items-center gap-2 text-sm">
                  <Switch checked={singleParent && !joint} disabled={joint} onCheckedChange={setSingleParent} /> Osoba
                  samotnie wychowująca dziecko
                </label>
                <p className="pt-1 text-[10px] text-muted-foreground">
                  Podatek liczony jak przy wspólnym rozliczeniu (2 × podatek od połowy dochodu). Dla rodzica
                  panny/kawalera, rozwiedzionego, wdowy/wdowca lub w separacji, z dzieckiem małoletnim, z zasiłkiem
                  pielęgnacyjnym albo uczącym się do 25 lat.
                </p>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardContent className="grid gap-3 p-4 sm:grid-cols-2">
              <div className="space-y-1">
                <Label className="text-xs">KRS organizacji (1,5% podatku)</Label>
                <Input
                  aria-label="KRS organizacji (1,5% podatku)"
                  value={opp}
                  onChange={e => setOpp(e.target.value)}
                  placeholder="0000000000"
                />
              </div>
            </CardContent>
          </Card>

          {canFileAnnual(form, year) && useBusiness && (
            <AnnualFilingCard
              form={form as AnnualFilingForm}
              joint={form === 'PIT-36' && joint}
              onSpouseIncome={income => setSpouse(s => ({ ...s, income: String(income) }))}
              spouseIncome={n(spouse.income)}
              value={filing}
              onChange={setFiling}
              onPaid={total => setBiz(b => ({ ...b, advancesPaid: String(total) }))}
              declaredPaid={n(biz.advancesPaid)}
              hasOpp={!!opp.trim()}
              donations={form === 'PIT-36' ? n(ded.donations) + n(ded.donationsChurch) : 0}
            />
          )}
        </div>

        <div className="space-y-4 lg:sticky lg:top-4 lg:self-start">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">
                {form} za {year}
              </CardTitle>
              <CardDescription>{name}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              {'err' in result && <p className="text-destructive">{result.err}</p>}
              {'ok' in result && result.ok && (
                <>
                  {result.ok.lines.map(l => (
                    <div
                      key={l.label}
                      className={`flex justify-between gap-3 py-0.5 ${l.strong ? 'font-semibold' : ''}`}
                    >
                      <span className="text-muted-foreground">{l.label}</span>
                      <span className="tabular-nums">{pln(l.value)}</span>
                    </div>
                  ))}
                  {result.ok.jointComparison && result.ok.jointComparison.saving > 0 && (
                    <div className="mt-2 rounded-md border border-emerald-500/40 bg-emerald-500/5 p-2 text-xs">
                      <p className="font-semibold text-emerald-700 dark:text-emerald-400">
                        Oszczędność: {pln(result.ok.jointComparison.saving)}
                      </p>
                      <p className="text-muted-foreground">
                        {result.ok.jointComparison.mode === 'spouse' ? 'Osobno' : 'Bez preferencji'}: podatek{' '}
                        {pln(result.ok.jointComparison.separate)} ·{' '}
                        {result.ok.jointComparison.mode === 'spouse' ? 'wspólnie' : 'jako samotny rodzic'}:{' '}
                        {pln(result.ok.jointComparison.joint)}
                      </p>
                    </div>
                  )}
                  {result.ok.jointComparison && result.ok.jointComparison.saving <= 0 && (
                    <p className="mt-2 text-xs text-muted-foreground">
                      Wspólne rozliczenie nie obniża podatku przy tych dochodach (osobno:{' '}
                      {pln(result.ok.jointComparison.separate)}).
                    </p>
                  )}
                  {!!result.ok.reliefItems?.length && (
                    <div className="mt-2 space-y-0.5 border-t pt-2">
                      <p className="text-xs font-semibold">Ulgi i odliczenia</p>
                      {result.ok.reliefItems.map((it, i) => (
                        <div key={i} className="flex justify-between gap-3 text-xs">
                          <span className="text-muted-foreground">
                            {it.label}
                            {it.attachment ? ` · ${it.attachment}` : ''}
                            {it.from === 'tax' ? ' (od podatku)' : ''}
                          </span>
                          <span className="tabular-nums">{pln(it.amount)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  {!!result.ok.attachments?.length && (
                    <div className="flex flex-wrap items-center gap-1 pt-2 text-xs">
                      <span className="text-muted-foreground">Załączniki:</span>
                      {result.ok.attachments.map(a => (
                        <Badge key={a} variant="secondary">
                          {a}
                        </Badge>
                      ))}
                    </div>
                  )}
                  {result.ok.notes.map(x => (
                    <p key={x} className="pt-1 text-xs text-muted-foreground">
                      {x}
                    </p>
                  ))}
                </>
              )}
              {data?.canEdit && (
                <Button
                  className="mt-3 w-full print:hidden"
                  disabled={busy || 'err' in result}
                  onClick={async () => {
                    const r = await post(
                      { action: 'save', id: editId, year, form, taxpayer_name: name, input },
                      'Zeznanie zapisane',
                    )
                    if (r?.id) setEditId(r.id)
                  }}
                >
                  {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />} Zapisz
                  zeznanie
                </Button>
              )}
              <p className="pt-2 text-[10px] text-muted-foreground">
                Termin złożenia: 30 kwietnia {year + 1}.{' '}
                {canFileAnnual(form, year) && useBusiness
                  ? 'Po zapisaniu użyj przycisku „Wyślij do urzędu” przy zeznaniu na górze strony.'
                  : 'Tego zeznania program jeszcze nie wysyła: przepisz kwoty do e-Urzędu Skarbowego.'}
              </p>
            </CardContent>
          </Card>
          {data?.health && hasBusiness && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <HeartPulse className="h-4 w-4" /> Roczna składka zdrowotna
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-1 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Należna za rok</span>
                  <span className="tabular-nums">{pln(data.health.due)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Zapłacona (wg ustawień)</span>
                  <span className="tabular-nums">{pln(data.health.paid)}</span>
                </div>
                <div className="flex justify-between font-semibold">
                  <span>{data.health.toPay ? 'Dopłata' : 'Nadpłata'}</span>
                  <span className="tabular-nums">{pln(data.health.toPay || data.health.overpaid)}</span>
                </div>
                <p className="pt-1 text-[10px] text-muted-foreground">
                  Rozliczenie w ZUS DRA za kwiecień {year + 1} (do 20 maja).{' '}
                  {data.suggested === 'PIT-28'
                    ? `Okres składkowy: rok kalendarzowy ${year}.`
                    : `Okres składkowy luty ${year}–styczeń ${year + 1}.`}
                </p>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  )
}
