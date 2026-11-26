'use client'

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import {
  Building2, Download, Home, Sparkles, CheckCircle2, Lock, ExternalLink, FileSignature, FileUp, History, Info, Landmark, Loader2, Plus, Printer, RefreshCw, Save, Trash2, UserRound,
} from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { usePersonal } from '@/lib/personal/use-personal'
import { CreatePersonalDialog } from '@/components/personal/create-personal-dialog'
import { MiskaAdvisor } from '@/components/personal/miska-advisor'
import { AmountInput } from '@/components/personal/amount-input'
import { fmtAmount } from '@/lib/personal/format'
import { ADVISOR_TABS, PERSONAL_TABS, type PersonalTab } from '@/components/personal/personal-nav'
import { AccountantAccess, AdvisorClients, useAccountantData } from '@/components/personal/accountant-access'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { computeAnnual, type AnnualForm, type AnnualInput, type AnnualResult, type EmploymentSource } from '@/lib/pit/annual'
import { capitalForReturn, DOC_KIND_LABELS, DOC_KINDS, EXTRACT_VERSION, filedReturn, incomesForReturn, statementsForReturn, suggestForm, type DocExtract, type DocKind } from '@/lib/personal/docs'

type PersonalForm = 'PIT-37' | 'PIT-36' | 'PIT-38' | 'PIT-28'
const FORM_LABELS: Record<PersonalForm, string> = {
  'PIT-37': 'PIT-37: etat, emerytura, umowy zlecenia i o dzieło',
  'PIT-36': 'PIT-36: jak PIT-37 plus inne dochody (np. najem na skali, zagranica)',
  'PIT-38': 'PIT-38: giełda, fundusze, kryptowaluty',
  'PIT-28': 'PIT-28: ryczałt (najem, działalność)',
}

interface SavedReturn {
  id: string
  year: number
  form: AnnualForm
  taxpayer_name: string | null
  input: AnnualInput & { rent?: { revenue: number; advances: number; rates?: Record<string, number> | null; deducted?: number } }
  result: AnnualResult
  status: string
  upo_number: string | null
  sent_at: string | null
  updated_at: string
}
interface PersonalDoc {
  id: string
  year: number | null
  kind: DocKind
  payer_name: string | null
  file_name: string | null
  file_path: string | null
  extracted: Partial<DocExtract>
  created_at: string
}
interface Data {
  account: { first_name: string | null; last_name: string | null }
  returns: SavedReturn[]
  history: SavedReturn[]
  documents: PersonalDoc[]
}

const STATUS: Record<string, string> = { draft: 'Szkic', ready: 'Gotowe do wysyłki', sent: 'Wysłane', accepted: 'Przyjęte (UPO)' }
const pln = (v: number | null | undefined) => `${fmtAmount(v ?? 0)}\u00a0zł`
const n = (s: string | number | undefined) => {
  const x = Number(String(s ?? '').replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(x) ? x : 0
}
const selectCls = 'h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs'
type Str<T> = { [K in keyof T]: string }
const EMPTY_EMP: Str<EmploymentSource> = { payer: '', revenue: '', costs: '', social: '', advance: '' }
const defaultYear = () => new Date().getFullYear() - 1

export default function PersonalTaxesPage() {
  return (
    <Suspense fallback={<div className="flex h-[40vh] items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>}>
      <PersonalTaxes />
    </Suspense>
  )
}

function PersonalTaxes() {
  const router = useRouter()
  const params = useSearchParams()
  /** Księgowa otwiera konto klienta, który dał jej dostęp. */
  const klient = params?.get('klient') || null
  const rawTab = (params?.get('tab') ?? 'zeznanie') as PersonalTab
  const tab = klient && !ADVISOR_TABS.includes(rawTab) ? 'zeznanie' : rawTab
  const setTab = (t: PersonalTab) => router.replace(`/prywatne?tab=${t}${klient ? `&klient=${encodeURIComponent(klient)}` : ''}`)
  const { currentUser } = useApp()
  const personal = usePersonal()
  const [createOpen, setCreateOpen] = useState(false)
  const [year, setYear] = useState(defaultYear)
  const [data, setData] = useState<Data | null>(null)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [uploading, setUploading] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  // Formularz zeznania
  const [editId, setEditId] = useState<string | null>(null)
  const [form, setForm] = useState<PersonalForm>('PIT-37')
  const [name, setName] = useState('')
  const [emp, setEmp] = useState<Str<EmploymentSource>[]>([])
  const [ded, setDed] = useState({ ikze: '', donations: '', internet: '', rehabilitation: '', thermo: '', otherIncome: '' })
  const [children, setChildren] = useState<string[]>([])
  const [joint, setJoint] = useState(false)
  const [spouse, setSpouse] = useState({ income: '', social: '', advances: '' })
  const EMPTY_CAP = { revenue: '', costs: '', foreignTaxPaid: '', cryptoRevenue: '', cryptoCosts: '', cryptoLossFromPrevYears: '', dividends: '', dividendsTaxPaid: '' }
  const [capital, setCapital] = useState(EMPTY_CAP)
  const EMPTY_RENT = { revenue: '', advances: '', deducted: '', rates: null as Record<string, number> | null }
  const [rent, setRent] = useState(EMPTY_RENT)
  const [opp, setOpp] = useState('')
  /** Skąd pochodzą kwoty sekcji (pobrane z dokumentu = tylko do odczytu, dopóki ktoś nie kliknie „Edytuj”). */
  const [src, setSrc] = useState<{ rent: string | null; capital: string | null; emp: string | null; ded: string | null }>({ rent: null, capital: null, emp: null, ded: null })

  const hasAccount = !!personal.account || !!klient
  const ownerQ = klient ? `&owner=${encodeURIComponent(klient)}` : ''

  const load = useCallback(async () => {
    if (!hasAccount) return
    setLoading(true)
    try {
      const res = await fetch(`/api/pit-prywatny?year=${year}${ownerQ}`, { cache: 'no-store' })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Nie udało się wczytać danych')
      setData(json)
      setName(prev => prev || [json.account.first_name, json.account.last_name].filter(Boolean).join(' '))
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [hasAccount, year, ownerQ])
  useEffect(() => {
    load()
  }, [load])

  const resetForm = () => {
    setEditId(null)
    setEmp([])
    setDed({ ikze: '', donations: '', internet: '', rehabilitation: '', thermo: '', otherIncome: '' })
    setChildren([])
    setJoint(false)
    setSpouse({ income: '', social: '', advances: '' })
    setCapital(EMPTY_CAP)
    setRent(EMPTY_RENT)
    setSrc({ rent: null, capital: null, emp: null, ded: null })
    autoFilled.current = null
    setOpp('')
  }

  const input: AnnualInput & { rent?: { revenue: number; advances: number; rates?: Record<string, number> | null; deducted?: number } } = useMemo(() => {
    const rentRev = n(rent.revenue)
    return {
      form,
      year,
      business: form === 'PIT-28'
        ? {
            revenue: rentRev,
            costs: 0,
            revenueByRate: rent.rates ?? { '8.5': Math.min(rentRev, 100_000), ...(rentRev > 100_000 ? { '12.5': rentRev - 100_000 } : {}) },
            social: n(rent.deducted),
            health: 0,
            advancesPaid: n(rent.advances),
          }
        : undefined,
      rent: form === 'PIT-28' ? { revenue: rentRev, advances: n(rent.advances), rates: rent.rates, deducted: n(rent.deducted) } : undefined,
      employment: form === 'PIT-36' || form === 'PIT-37' ? emp.map(e => ({ payer: e.payer, revenue: n(e.revenue), costs: n(e.costs), social: n(e.social), advance: n(e.advance) })) : [],
      capital: form === 'PIT-38' ? (Object.fromEntries(Object.entries(capital).map(([k, v]) => [k, n(v)])) as AnnualInput['capital']) : undefined,
      deductions: Object.fromEntries(Object.entries(ded).map(([k, v]) => [k, form === 'PIT-37' && k === 'otherIncome' ? 0 : n(v)])),
      children: form === 'PIT-36' || form === 'PIT-37' ? children.map(m => ({ months: n(m) || 12 })) : [],
      spouse: joint && (form === 'PIT-36' || form === 'PIT-37') ? { income: n(spouse.income), social: n(spouse.social), advances: n(spouse.advances) } : null,
      oppKrs: opp.trim() || null,
    }
  }, [form, year, emp, capital, ded, children, joint, spouse, rent, opp])

  const result = useMemo(() => {
    try {
      return { ok: computeAnnual(input) }
    } catch (e) {
      return { err: (e as Error).message }
    }
  }, [input])

  const post = async (payload: Record<string, unknown>, ok: string) => {
    setBusy(true)
    try {
      const res = await fetch('/api/pit-prywatny', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...payload, owner: klient ?? undefined }) })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Nie udało się')
      toast.success(ok)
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
    setTab('zeznanie')
    if (r.year !== year) setYear(r.year)
    setEditId(r.id)
    setSrc({ rent: null, capital: null, emp: null, ded: null })
    setForm((['PIT-37', 'PIT-36', 'PIT-38', 'PIT-28'].includes(r.form) ? r.form : 'PIT-37') as PersonalForm)
    setName(r.taxpayer_name ?? '')
    const i = r.input
    setEmp((i.employment ?? []).map(e => ({ payer: e.payer, revenue: String(e.revenue), costs: String(e.costs), social: String(e.social), advance: String(e.advance) })))
    setDed({ ikze: '', donations: '', internet: '', rehabilitation: '', thermo: '', otherIncome: '', ...Object.fromEntries(Object.entries(i.deductions ?? {}).map(([k, v]) => [k, v ? String(v) : ''])) })
    setChildren((i.children ?? []).map(c => String(c.months)))
    setJoint(!!i.spouse)
    if (i.spouse) setSpouse({ income: String(i.spouse.income), social: String(i.spouse.social), advances: String(i.spouse.advances) })
    setCapital(i.capital ? { ...EMPTY_CAP, ...(Object.fromEntries(Object.entries(i.capital).map(([k, v]) => [k, v ? String(v) : ''])) as Partial<typeof capital>) } : EMPTY_CAP)
    setRent(i.rent ? { revenue: String(i.rent.revenue), advances: String(i.rent.advances), deducted: i.rent.deducted ? String(i.rent.deducted) : '', rates: i.rent.rates ?? null } : EMPTY_RENT)
    setOpp(i.oppKrs ?? '')
  }

  const docsForYear = (data?.documents ?? []).filter(d => d.year === year)
  const suggestion = useMemo(() => suggestForm(data?.documents ?? [], year), [data, year])
  const autoApplied = useRef<string | null>(null)
  useEffect(() => {
    // Nowe zeznanie bez zapisanych: sami ustawiamy formę podpowiedzianą z dokumentów (raz na rok/formę).
    if (!data || editId || data.returns.length || !suggestion.form) return
    const key = `${year}:${suggestion.form}`
    if (autoApplied.current === key) return
    autoApplied.current = key
    setForm(suggestion.form)
  }, [data, editId, suggestion.form, year])
  const ryczaltDoc = filedReturn(data?.documents ?? [], year, 'PIT-28')
  const pit38Doc = filedReturn(data?.documents ?? [], year, 'PIT-38')
  const rentFromDoc = (doc: PersonalDoc | null) => {
    const r = doc?.extracted.ryczalt
    if (!r) return false
    setRent({ revenue: String(r.revenue), advances: String(r.advances), deducted: (r.social ?? 0) + (r.health ?? 0) ? String(Math.round(((r.social ?? 0) + (r.health ?? 0)) * 100) / 100) : '', rates: r.byRate ?? null })
    setSrc(x => ({ ...x, rent: `PIT-28${doc?.extracted.correction ? ' (korekta)' : ''} za ${doc?.year}` }))
    return true
  }
  const r2s = (v: number) => (v ? String(Math.round(v * 100) / 100) : '')
  /** PIT-8C + zestawienia od brokerów/banków (PLN) danego roku → pola PIT-38 */
  const fillCapitalFromSources = () => {
    const st = statementsForReturn(data?.documents ?? [], year)
    const rev = pit8c.revenue + st.revenue
    const cost = pit8c.costs + st.costs
    if (!rev && !cost && !st.cryptoRevenue && !st.dividends) return false
    setSrc(x => ({ ...x, capital: [pit8c.revenue || pit8c.costs ? 'PIT-8C' : '', st.count ? 'zestawień od brokera' : ''].filter(Boolean).join(' i ') + ` za ${year}` }))
    setCapital(x => ({
      ...x,
      revenue: r2s(rev),
      costs: r2s(cost),
      cryptoRevenue: st.cryptoRevenue ? r2s(st.cryptoRevenue) : x.cryptoRevenue,
      cryptoCosts: st.cryptoCosts ? r2s(st.cryptoCosts) : x.cryptoCosts,
      dividends: st.dividends ? r2s(st.dividends) : x.dividends,
      dividendsTaxPaid: st.dividendsTaxPaid ? r2s(st.dividendsTaxPaid) : x.dividendsTaxPaid,
    }))
    return true
  }
  const capitalFromDocs = () => {
    const c = pit38Doc?.extracted.capital
    if (c) {
      setCapital(x => ({ ...x, revenue: r2s(c.revenue), costs: r2s(c.costs) }))
      setSrc(x => ({ ...x, capital: `PIT-38${pit38Doc?.extracted.correction ? ' (korekta)' : ''} za ${year}` }))
      return true
    }
    return fillCapitalFromSources()
  }
  const fillFromRyczalt = () => {
    if (rentFromDoc(ryczaltDoc)) toast.success('Podstawiono kwoty z wgranego PIT-28')
  }
  /** KRS dla OPP i odliczenia z wgranego zeznania tego roku i formularza (np. IKZE w PIT-28). */
  const dedFromDoc = (doc: PersonalDoc | null) => {
    if (!doc) return
    const x = doc.extracted
    if (x.opp_krs) setOpp(x.opp_krs)
    if (x.deductions) {
      const d = x.deductions
      setDed(s => ({ ...s, ikze: r2s(d.ikze), donations: r2s(d.donations), internet: r2s(d.internet), rehabilitation: r2s(d.rehabilitation), thermo: r2s(d.thermo) }))
    }
    if (x.opp_krs || x.deductions) setSrc(v => ({ ...v, ded: `${x.form ?? 'zeznania'}${x.correction ? ' (korekta)' : ''} za ${doc.year}` }))
  }
  // Same z siebie: nowe zeznanie (bez edycji zapisanego) wypełniamy kwotami z wgranych dokumentów tego roku, raz na rok i formularz.
  const autoFilled = useRef<string | null>(null)
  useEffect(() => {
    if (!data || editId) return
    const fd = filedReturn(data.documents, year, form)?.extracted
    const key = `${year}:${form}:${data.documents.length}:${JSON.stringify([fd?.ryczalt, fd?.capital, fd?.deductions, fd?.opp_krs, pit11.length])}`
    if (autoFilled.current === key) return
    autoFilled.current = key
    let ok = false
    if (form === 'PIT-28' && (!n(rent.revenue) || src.rent)) ok = rentFromDoc(ryczaltDoc)
    else if (form === 'PIT-38' && (!n(capital.revenue) || src.capital)) ok = capitalFromDocs()
    else if ((form === 'PIT-37' || form === 'PIT-36') && (!emp.length || src.emp) && pit11.length) {
      setEmp(pit11.map(e => ({ payer: e.payer, revenue: String(e.revenue), costs: String(e.costs), social: String(e.social), advance: String(e.advance) })))
      setSrc(x => ({ ...x, emp: `PIT-11 za ${year}` }))
      ok = true
    }
    const filedDoc = filedReturn(data.documents, year, form)
    if (filedDoc && (src.ded || (!opp.trim() && !Object.values(ded).some(v => n(v))))) dedFromDoc(filedDoc)
    if (ok) toast.success(`Podstawiliśmy kwoty z Twoich dokumentów za ${year}. Sprawdź je.`)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, editId, year, form])
  // Starsze odczyty bez kwot (PIT-38 bez przychodu/kosztów, PIT-28 bez stawek): odczytaj plik jeszcze raz, raz na dokument.
  const rereadTried = useRef(new Set<string>())
  useEffect(() => {
    if (!data) return
    const todo = data.documents.filter(d => d.kind === 'ZEZNANIE' && d.file_path && Number(d.extracted.extract_v ?? 0) < EXTRACT_VERSION && !rereadTried.current.has(d.id))
    if (!todo.length) return
    todo.forEach(d => rereadTried.current.add(d.id))
    ;(async () => {
      let changed = false
      for (const d of todo.slice(0, 6)) {
        const res = await fetch('/api/pit-prywatny/dokumenty', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: d.id, reread: true, owner: klient ?? undefined }) }).catch(() => null)
        if (res?.ok) changed = true
      }
      if (changed) {
        autoFilled.current = null
        load()
      }
    })()
  }, [data, klient, load])
  const newcomer = !!data && !data.documents.length && !data.history.length
  /** Rok z już złożonym zeznaniem tego formularza: pokazujemy je tylko do odczytu, dopóki ktoś nie zacznie korekty. */
  const [correcting, setCorrecting] = useState(false)
  useEffect(() => setCorrecting(false), [year, form])
  const filedDocForForm = filedReturn(data?.documents ?? [], year, form)
  const filedUpo = (data?.documents ?? []).find(d => d.kind === 'UPO' && d.year === year && (!d.extracted?.form || d.extracted.form === form))
  const ro = !!filedDocForForm && !correcting && !klient
  const patchDoc = async (id: string, patch: Record<string, unknown>) => {
    const res = await fetch('/api/pit-prywatny/dokumenty', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, ...patch, owner: klient ?? undefined }) })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) return toast.error(json.error || 'Nie udało się zapisać')
    toast.success('Zapisano')
    load()
  }
  const pit11 = incomesForReturn(data?.documents ?? [], year)
  const pit8c = capitalForReturn(data?.documents ?? [], year)
  const fillFromPit11 = () => {
    if (!pit11.length) {
      toast.info(`Brak wgranych PIT-11 za ${year}. Wgraj je w zakładce „Dokumenty i UPO”.`)
      return
    }
    setEmp(pit11.map(e => ({ payer: e.payer, revenue: String(e.revenue), costs: String(e.costs), social: String(e.social), advance: String(e.advance) })))
    setSrc(x => ({ ...x, emp: `PIT-11 za ${year}` }))
    toast.success(`Podstawiono ${pit11.length} ${pit11.length === 1 ? 'źródło' : 'źródła'} z PIT-11`)
  }
  const fillFromPit8c = () => {
    if (!fillCapitalFromSources()) {
      toast.info(`Brak PIT-8C i zestawień od brokera za ${year}. Wgraj je w zakładce „Dokumenty i UPO”.`)
      return
    }
    toast.success('Podstawiono kwoty z PIT-8C i zestawień od brokera')
  }


  const upload = async (files: FileList | null) => {
    if (!files?.length) return
    setUploading(true)
    try {
      for (const file of Array.from(files)) {
        const fd = new FormData()
        fd.append('file', file)
        fd.append('year', String(year))
        if (klient) fd.append('owner', klient)
        const res = await fetch('/api/pit-prywatny/dokumenty', { method: 'POST', body: fd })
        const json = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(json.error || `Nie udało się wgrać ${file.name}`)
        if (json.warning) toast.warning(json.warning)
        else {
          const d = json.document as PersonalDoc
          const x = d.extracted ?? {}
          const what = d.kind === 'ZEZNANIE' ? (x.form ?? 'zeznanie') : d.kind === 'UPO' ? `UPO${x.form ? ` do ${x.form}` : ''}` : d.kind === 'INNE' ? 'nie rozpoznano, wybierz rodzaj z listy' : d.kind
          toast.success(`${file.name}: ${what}${x.correction ? ' (korekta)' : ''}${d.year ? ` za ${d.year}` : ''}${d.payer_name ? `, ${d.payer_name}` : ''}${x.to_pay ? `, do zapłaty ${pln(x.to_pay)}` : x.refund ? `, zwrot ${pln(x.refund)}` : ''}`)
        }
      }
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }
  const removeDoc = async (id: string) => {
    if (!confirm('Usunąć dokument?')) return
    const res = await fetch(`/api/pit-prywatny/dokumenty?id=${id}`, { method: 'DELETE' })
    if (res.ok) {
      toast.success('Usunięto')
      load()
    } else toast.error('Nie udało się usunąć')
  }

  // Bez konta prywatnego: zaproszenie do założenia
  if (personal.loaded && !hasAccount) {
    return (
      <div className="mx-auto max-w-xl py-10">
        <Card>
          <CardContent className="space-y-4 p-6">
            <div className="flex items-center gap-3">
              <div className="rounded-xl bg-primary/10 p-2.5"><UserRound className="h-6 w-6 text-primary" /></div>
              <div>
                <p className="text-lg font-semibold">Rozlicz własne podatki</p>
                <p className="text-sm text-muted-foreground">Konto prywatne, niezwiązane z żadną firmą.</p>
              </div>
            </div>
            <p className="text-sm text-muted-foreground">
              PIT-37, PIT-36, PIT-38 i PIT-28 z policzonym zwrotem albo dopłatą, odczyt PIT-11 przez MiSKĘ i historia Twoich zeznań.
              {!personal.ready && ' Funkcja włączy się za chwilę (trwa aktualizacja bazy).'}
            </p>
            <Button onClick={() => setCreateOpen(true)} disabled={!personal.ready}><Plus className="mr-2 h-4 w-4" /> Załóż konto prywatne</Button>
          </CardContent>
        </Card>
        <div className="mt-4"><ClientsForAdvisor /></div>
        <CreatePersonalDialog open={createOpen} onOpenChange={setCreateOpen} defaultName={currentUser?.name} onCreated={() => window.location.reload()} />
      </div>
    )
  }

  const field = (label: string, value: string, onChange: (v: string) => void, hint?: string, locked?: boolean) => (
    <div className="space-y-1">
      <Label className="text-xs">{label}</Label>
      <AmountInput value={value} onChange={onChange} locked={locked || ro} />
      {hint && <p className="text-[10px] text-muted-foreground">{hint}</p>}
    </div>
  )
  /** Znaczek „Pobrane z …” z przyciskiem odblokowania. */
  const sourceBadge = (key: 'rent' | 'capital' | 'emp' | 'ded') => src[key] && !ro && (
    <span className="flex items-center gap-2 text-xs font-normal">
      <Badge variant="secondary"><Lock className="mr-1 h-3 w-3" />Pobrane z {src[key]}</Badge>
      <button type="button" className="text-primary hover:underline" onClick={() => setSrc(x => ({ ...x, [key]: null }))}>Edytuj</button>
    </span>
  )
  const historyYears = Array.from(new Set([...(data?.history ?? []).map(r => r.year), ...(data?.documents ?? []).filter(d => d.kind === 'ZEZNANIE' || d.kind === 'UPO').map(d => d.year ?? 0)])).filter(Boolean).sort((a, b) => b - a)

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between print:hidden">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/12 text-primary"><Home className="h-5 w-5" /></span>
            {klient
              ? `Rozliczenie klienta${data ? `: ${[data.account.first_name, data.account.last_name].filter(Boolean).join(' ')}` : ''}`
              : `Dzień dobry${data?.account.first_name ? `, ${data.account.first_name}` : ''}`}
          </h1>
          {klient ? (
            <p className="mt-1 flex flex-wrap items-center gap-1.5 text-muted-foreground">
              <Lock className="h-3.5 w-3.5" /> Masz dostęp, bo ta osoba Ci go dała. Widzisz tylko jej prywatne dokumenty i zeznania.
              <Link href="/prywatne?tab=ksiegowa" className="text-primary hover:underline">Wróć do listy klientów</Link>
            </p>
          ) : (
            <p className="mt-1 flex items-center gap-1.5 text-muted-foreground">
              <Lock className="h-3.5 w-3.5" /> Twoja prywatna przestrzeń. Widzisz ją tylko Ty i księgowa, której sam dasz dostęp.
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1"><Label className="text-xs">Rok podatkowy</Label><Input type="number" className="w-24" value={year} onChange={e => { resetForm(); setYear(Number(e.target.value) || year) }} /></div>
          <Button variant="outline" size="icon" onClick={load} disabled={loading} title="Odśwież"><RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /></Button>
        </div>
      </div>

      {/* Zakładki (na telefonie menu boczne jest schowane) */}
      <div className="flex gap-1 overflow-x-auto rounded-xl border bg-muted/40 p-1 print:hidden">
        {PERSONAL_TABS.filter(t => !klient || ADVISOR_TABS.includes(t.id)).map(t => (
          <button key={t.id} type="button" onClick={() => setTab(t.id)}
            className={`flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium ${tab === t.id ? 'bg-card shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}>
            <t.icon className="h-4 w-4" /> {t.title}
          </button>
        ))}
      </div>

      {newcomer && !klient && tab !== 'urzad' && tab !== 'ksiegowa' && (
        <Card className="border-primary/30 bg-primary/5 print:hidden">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base"><Sparkles className="h-4 w-4 text-primary" /> Zacznijmy od Twoich dokumentów</CardTitle>
            <CardDescription>Nie musisz wiedzieć, jaki PIT składasz. Rozpoznamy to sami z tego, co wgrasz.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <ol className="grid gap-2 sm:grid-cols-3">
              <li className="rounded-lg border bg-card p-3"><strong>1. Pobierz z Twój e-PIT</strong><br /><span className="text-muted-foreground">zeznania z ostatnich lat <strong>razem z UPO</strong> oraz PIT-11 i inne informacje od płatników.</span></li>
              <li className="rounded-lg border bg-card p-3"><strong>2. Wgraj wszystko tutaj</strong><br /><span className="text-muted-foreground">PDF, XML albo zdjęcie. Każdy PIT, także korekty.</span></li>
              <li className="rounded-lg border bg-card p-3"><strong>3. Podpowiemy rozliczenie</strong><br /><span className="text-muted-foreground">MiSKA rozpozna formularz, odczyta kwoty i zaproponuje tę samą formę na ten rok.</span></li>
            </ol>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => setTab('urzad')}><Landmark className="mr-2 h-4 w-4" /> Jak pobrać dokumenty i UPO</Button>
              <Button size="sm" variant="outline" onClick={() => setTab('dokumenty')}><FileUp className="mr-2 h-4 w-4" /> Wgraj dokumenty</Button>
            </div>
          </CardContent>
        </Card>
      )}

      {tab === 'zeznanie' && (
        <>
          {data && !newcomer && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary/5 p-3 text-sm print:hidden">
              <p className="flex items-start gap-2">
                <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <span>{suggestion.reason}{suggestion.form && form !== suggestion.form ? ` Teraz wybrany jest ${form}.` : ''}</span>
              </p>
              <div className="flex flex-wrap gap-2">
                {suggestion.forms.map(f => f === form
                  ? <span key={f} className="flex items-center gap-1 text-xs text-primary"><CheckCircle2 className="h-4 w-4" /> {f} wybrany</span>
                  : <Button key={f} size="sm" variant={suggestion.forms.length > 1 ? 'outline' : 'default'} onClick={() => { if (!editId) resetForm(); setForm(f) }}>Licz {f}</Button>)}
              </div>
            </div>
          )}

          {(() => {
            const filed = docsForYear.filter(d => d.kind === 'ZEZNANIE')
            if (!filed.length) return null
            const upos = docsForYear.filter(d => d.kind === 'UPO')
            return (
              <Card className="print:hidden">
                <CardHeader className="p-4 pb-2">
                  <CardTitle className="flex items-center gap-2 text-base"><Landmark className="h-4 w-4" /> Złożone w urzędzie za {year}</CardTitle>
                  <CardDescription>Odczytane z wgranych zeznań. Pełne pliki znajdziesz w „Dokumenty i UPO”.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-2 p-4 pt-0">
                  {filed.map(d => {
                    const x = d.extracted ?? {}
                    const hasUpo = upos.some(u => !u.extracted?.form || u.extracted.form === x.form)
                    const rev = x.ryczalt?.revenue ?? x.capital?.revenue ?? x.total_revenue
                    return (
                      <div key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded border p-2 text-sm">
                        <span className="flex flex-wrap items-center gap-1.5">
                          <strong>{x.form ?? 'Zeznanie'}</strong>
                          {x.correction && <Badge variant="outline">korekta</Badge>}
                          {x.filed_at && <span className="text-xs text-muted-foreground">złożone {x.filed_at}</span>}
                          {rev ? <span className="text-muted-foreground">· przychód {pln(rev)}</span> : null}
                          {x.capital?.costs ? <span className="text-muted-foreground">· koszty {pln(x.capital.costs)}</span> : null}
                          {x.tax_due != null && <span className="text-muted-foreground">· podatek {pln(x.tax_due)}</span>}
                          {x.to_pay ? <span className="font-medium text-red-600 dark:text-red-400">· do zapłaty {pln(x.to_pay)}</span> : x.refund ? <span className="font-medium text-emerald-700 dark:text-emerald-400">· zwrot {pln(x.refund)}</span> : null}
                        </span>
                        <span className="flex items-center gap-2 text-xs">
                          {hasUpo ? <span className="flex items-center gap-1 text-primary"><CheckCircle2 className="h-3.5 w-3.5" /> UPO</span> : <span className="text-amber-700 dark:text-amber-400">brak UPO</span>}
                          {d.file_path && <a className="text-primary hover:underline" href={`/api/files/${d.file_path}`} target="_blank" rel="noreferrer">Otwórz</a>}
                          {(x.form === 'PIT-28' || x.form === 'PIT-38') && x.form !== form && (
                            <button type="button" className="text-primary hover:underline" onClick={() => { if (!editId) resetForm(); setForm(x.form as PersonalForm) }}>Pokaż w kalkulatorze</button>
                          )}
                        </span>
                      </div>
                    )
                  })}
                </CardContent>
              </Card>
            )
          })()}
          {data && data.returns.length > 0 && !ro && (
            <Card className="print:hidden">
              <CardHeader className="p-4 pb-2"><CardTitle className="text-base">Zapisane zeznania za {year}</CardTitle></CardHeader>
              <CardContent className="space-y-2 p-4 pt-0">
                {data.returns.map(r => (
                  <div key={r.id} className={`flex flex-wrap items-center justify-between gap-2 rounded border p-2 text-sm ${editId === r.id ? 'border-primary' : ''}`}>
                    <button type="button" className="rounded text-left hover:text-primary hover:underline" onClick={() => openSaved(r)}>
                      <strong>{r.form}</strong> · {r.result.toPay ? `do zapłaty ${pln(r.result.toPay)}` : `zwrot ${pln(r.result.refund)}`}
                    </button>
                    <div className="flex items-center gap-2">
                      <select className="h-8 rounded border bg-transparent px-2 text-xs" value={r.status}
                        onChange={e => {
                          const status = e.target.value
                          const upo = status === 'accepted' ? prompt('Numer UPO (opcjonalnie)', r.upo_number ?? '') ?? r.upo_number : r.upo_number
                          post({ action: 'status', id: r.id, status, upo_number: upo }, 'Status zmieniony')
                        }}>
                        {Object.entries(STATUS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                      </select>
                      {!klient && <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => confirm('Usunąć zapisane zeznanie?') && post({ action: 'delete', id: r.id }, 'Usunięto')}><Trash2 className="h-3.5 w-3.5" /></Button>}
                    </div>
                  </div>
                ))}
                {editId && <Button size="sm" variant="outline" onClick={resetForm}><Plus className="mr-2 h-4 w-4" /> Nowe zeznanie</Button>}
              </CardContent>
            </Card>
          )}

          <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
            <div className="space-y-3">
              <Card>
                <CardContent className="grid items-end gap-3 p-3 sm:grid-cols-[1.4fr_1fr_auto]">
                  <div className="space-y-1">
                    <Label className="text-xs">Formularz</Label>
                    <select className={selectCls} value={form} onChange={e => setForm(e.target.value as PersonalForm)}>
                      {(Object.keys(FORM_LABELS) as PersonalForm[]).map(f => <option key={f} value={f}>{FORM_LABELS[f]}</option>)}
                    </select>
                  </div>
                  <div className="space-y-1"><Label className="text-xs">Podatnik</Label><Input value={name} onChange={e => setName(e.target.value)} /></div>
                  {form === 'PIT-28' && ryczaltDoc && !ro ? (
                    <Button size="sm" variant="outline" className="h-9" onClick={fillFromRyczalt}>Podstaw z PIT-28 za {year}</Button>
                  ) : <span />}
                </CardContent>
              </Card>

              {(form === 'PIT-36' || form === 'PIT-37') && (
                <Card>
                  <CardHeader className="p-4 pb-2">
                    <CardTitle className="flex flex-wrap items-center justify-between gap-2 text-base">
                      <span className="flex flex-wrap items-center gap-2">Etat, emerytura, zlecenia, dzieło (PIT-11) {sourceBadge('emp')}</span>
                      <Button size="sm" variant="outline" onClick={fillFromPit11}><Download className="mr-1.5 h-3.5 w-3.5" /> Podstaw z PIT-11 ({pit11.length})</Button>
                    </CardTitle>
                    <CardDescription>Kwoty przepisz z PIT-11 albo wgraj PIT-11 w zakładce „Dokumenty i UPO”, a MiSKA je odczyta.</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {emp.map((e, i) => (
                      <div key={i} className="grid gap-2 rounded border p-2 sm:grid-cols-6">
                        <div className="space-y-1 sm:col-span-2"><Label className="text-xs">Płatnik</Label><Input value={e.payer} onChange={ev => setEmp(a => a.map((x, j) => (j === i ? { ...x, payer: ev.target.value } : x)))} /></div>
                        {(['revenue', 'costs', 'social', 'advance'] as const).map(k => (
                          <div key={k} className="space-y-1">
                            <Label className="text-xs">{{ revenue: 'Przychód', costs: 'Koszty', social: 'Składki społ.', advance: 'Zaliczka' }[k]}</Label>
                            <AmountInput value={e[k]} locked={!!src.emp || ro} onChange={v => setEmp(a => a.map((x, j) => (j === i ? { ...x, [k]: v } : x)))} />
                          </div>
                        ))}
                        <Button size="sm" variant="ghost" className="sm:col-span-6 sm:w-fit" onClick={() => setEmp(a => a.filter((_, j) => j !== i))}><Trash2 className="mr-1 h-3.5 w-3.5" /> Usuń</Button>
                      </div>
                    ))}
                    <Button size="sm" variant="outline" onClick={() => setEmp(a => [...a, { ...EMPTY_EMP }])}><Plus className="mr-2 h-4 w-4" /> Dodaj ręcznie</Button>
                  </CardContent>
                </Card>
              )}

              {form === 'PIT-38' && (
                <Card>
                  <CardHeader className="p-4 pb-2">
                    <CardTitle className="flex flex-wrap items-center justify-between gap-2 text-base">
                      <span className="flex flex-wrap items-center gap-2">Giełda, dywidendy i kryptowaluty {sourceBadge('capital')}</span>
                      <Button size="sm" variant="outline" onClick={fillFromPit8c}><Download className="mr-1.5 h-3.5 w-3.5" /> Podstaw z PIT-8C i zestawień</Button>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="grid gap-3 sm:grid-cols-3 p-4 pt-0">
                    {field('Przychód z papierów', capital.revenue, v => setCapital(s => ({ ...s, revenue: v })), undefined, !!src.capital)}
                    {field('Koszty', capital.costs, v => setCapital(s => ({ ...s, costs: v })), undefined, !!src.capital)}
                    {field('Podatek zapłacony za granicą', capital.foreignTaxPaid, v => setCapital(s => ({ ...s, foreignTaxPaid: v })))}
                    {field('Przychód z kryptowalut', capital.cryptoRevenue, v => setCapital(s => ({ ...s, cryptoRevenue: v })), undefined, !!src.capital)}
                    {field('Koszty kryptowalut', capital.cryptoCosts, v => setCapital(s => ({ ...s, cryptoCosts: v })), undefined, !!src.capital)}
                    {field('Nadwyżka kosztów krypto z lat ubiegłych', capital.cryptoLossFromPrevYears, v => setCapital(s => ({ ...s, cryptoLossFromPrevYears: v })))}
                    {field('Dywidendy i odsetki z zagranicy (brutto)', capital.dividends, v => setCapital(s => ({ ...s, dividends: v })), 'polskie rozlicza płatnik', !!src.capital)}
                    {field('Podatek od nich pobrany za granicą', capital.dividendsTaxPaid, v => setCapital(s => ({ ...s, dividendsTaxPaid: v })), undefined, !!src.capital)}
                    {(() => {
                      const st = statementsForReturn(data?.documents ?? [], year)
                      return (
                        <div className="space-y-1 text-[11px] text-muted-foreground sm:col-span-3">
                          {st.otherCurrency.length > 0 && (
                            <p className="rounded bg-amber-500/10 px-2 py-1 text-amber-800 dark:text-amber-300">
                              {st.otherCurrency.join(', ')}: kwoty nie są w złotych. Przelicz je kursem NBP z dnia roboczego przed każdą transakcją (albo poproś brokera o raport w PLN) i wpisz tutaj. MiSKA pomoże w zakładce „Zapytaj MiSKĘ”.
                            </p>
                          )}
                          <p>
                            Gdzie wpisać w PIT-38: papiery i pochodne w części C (PIT-8C albo „Inne przychody”, gdy broker jest zagraniczny), kryptowaluty w części E, dywidendy i odsetki z zagranicy w części G.
                            {st.foreign ? ' Przy zagranicznym brokerze może być potrzebny załącznik PIT/ZG (zapytaj MiSKĘ).' : ''}
                          </p>
                        </div>
                      )
                    })()}
                  </CardContent>
                </Card>
              )}

              {form === 'PIT-28' && (
                <Card>
                  <CardHeader className="p-4 pb-2">
                    <CardTitle className="flex flex-wrap items-center gap-2 text-base">Ryczałt: najem albo działalność {sourceBadge('rent')}</CardTitle>
                    <CardDescription>
                      {rent.rates
                        ? `Stawki z Twojego zeznania: ${Object.entries(rent.rates).map(([r, v]) => `${r.replace('.', ',')}% od ${pln(v)}`).join(', ')}.`
                        : 'Najem prywatny: 8,5% do 100 000 zł przychodu, 12,5% od nadwyżki. Przy wspólności majątkowej każdy z małżonków rozlicza swoją część.'}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="grid gap-3 sm:grid-cols-2 p-4 pt-0">
                    {field('Przychód za rok', rent.revenue, v => setRent(s => ({ ...s, revenue: v, rates: null })), rent.rates && !src.rent ? 'Zmiana kwoty wyłączy stawki z zeznania (liczymy wtedy jak najem 8,5% / 12,5%).' : undefined, !!src.rent)}
                    {field('Ryczałt wpłacony w ciągu roku', rent.advances, v => setRent(s => ({ ...s, advances: v })), undefined, !!src.rent)}
                    {(rent.rates || n(rent.deducted) > 0) && field('Odliczone składki (społeczne i zdrowotna)', rent.deducted, v => setRent(s => ({ ...s, deducted: v })), undefined, !!src.rent)}
                  </CardContent>
                </Card>
              )}

              <details className="group rounded-xl border bg-card" open={(Object.values(ded).some(v => n(v)) || children.length > 0 || joint || !!opp.trim())}>
                <summary className="flex cursor-pointer items-center justify-between px-4 py-2.5 text-sm font-medium">
                  <span>Odliczenia, ulgi{form === 'PIT-36' || form === 'PIT-37' ? ', małżonek' : ''} i 1,5% dla OPP <span className="font-normal text-muted-foreground">(opcjonalnie)</span></span>
                  <span className="text-xs text-primary group-open:hidden">Rozwiń</span>
                  <span className="hidden text-xs text-primary group-open:inline">Zwiń</span>
                </summary>
                <div className="space-y-3 border-t p-3">
              {form !== 'PIT-38' && (
                <Card>
                  <CardHeader className="p-3 pb-1"><CardTitle className="flex flex-wrap items-center gap-2 text-sm">Odliczenia i ulgi {sourceBadge('ded')}</CardTitle></CardHeader>
                  <CardContent className="grid gap-3 p-3 pt-0 sm:grid-cols-3">
                    {field('IKZE', ded.ikze, v => setDed(s => ({ ...s, ikze: v })), undefined, !!src.ded)}
                    {(form === 'PIT-36' || form === 'PIT-37') && (
                      <>
                        {field('Darowizny', ded.donations, v => setDed(s => ({ ...s, donations: v })), 'do 6% dochodu', !!src.ded)}
                        {field('Internet', ded.internet, v => setDed(s => ({ ...s, internet: v })), 'do 760 zł', !!src.ded)}
                        {field('Ulga rehabilitacyjna', ded.rehabilitation, v => setDed(s => ({ ...s, rehabilitation: v })), undefined, !!src.ded)}
                        {field('Termomodernizacja', ded.thermo, v => setDed(s => ({ ...s, thermo: v })), 'do 53 000 zł', !!src.ded)}
                        {form === 'PIT-36' && field('Inne dochody (np. najem na skali, zagranica)', ded.otherIncome, v => setDed(s => ({ ...s, otherIncome: v })))}
                      </>
                    )}
                    {(form === 'PIT-36' || form === 'PIT-37') && (
                      <div className="space-y-2 sm:col-span-3">
                        <Label className="text-xs">Ulga na dzieci (miesiące w roku dla każdego dziecka)</Label>
                        <div className="flex flex-wrap items-center gap-2">
                          {children.map((m, i) => (
                            <div key={i} className="flex items-center gap-1">
                              <Input className="w-16" value={m} onChange={e => setChildren(a => a.map((x, j) => (j === i ? e.target.value : x)))} />
                              <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => setChildren(a => a.filter((_, j) => j !== i))}><Trash2 className="h-3.5 w-3.5" /></Button>
                            </div>
                          ))}
                          <Button size="sm" variant="outline" onClick={() => setChildren(a => [...a, '12'])}><Plus className="mr-1 h-3.5 w-3.5" /> Dziecko</Button>
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>
              )}

              {(form === 'PIT-36' || form === 'PIT-37') && (
                <Card>
                  <CardHeader className="p-4 pb-2">
                    <CardTitle className="flex items-center justify-between text-base">
                      Wspólne rozliczenie z małżonkiem
                      <Switch checked={joint} onCheckedChange={setJoint} />
                    </CardTitle>
                  </CardHeader>
                  {joint && (
                    <CardContent className="grid gap-3 sm:grid-cols-3 p-4 pt-0">
                      {field('Dochód małżonka', spouse.income, v => setSpouse(s => ({ ...s, income: v })))}
                      {field('Składki społeczne małżonka', spouse.social, v => setSpouse(s => ({ ...s, social: v })))}
                      {field('Zaliczki małżonka', spouse.advances, v => setSpouse(s => ({ ...s, advances: v })))}
                    </CardContent>
                  )}
                </Card>
              )}

              <Card>
                <CardContent className="grid gap-3 p-4 sm:grid-cols-2">
                  <div className="space-y-1"><Label className="text-xs">KRS organizacji (1,5% podatku)</Label><Input value={opp} readOnly={ro || (!!src.ded && !!opp)} onChange={e => setOpp(e.target.value.replace(/\D/g, '').slice(0, 10))} placeholder="0000000000" className={src.ded && opp ? 'cursor-not-allowed bg-muted/60 font-medium tabular-nums' : 'tabular-nums'} /></div>
                </CardContent>
              </Card>
                </div>
              </details>
            </div>

            <div className="space-y-3 lg:sticky lg:top-4 lg:self-start">
              <Card>
                <CardHeader className="p-4 pb-2">
                  <CardTitle className="flex flex-wrap items-center gap-2 text-base">{form} za {year} {ro && <Badge variant="secondary">złożone</Badge>}{correcting && <Badge variant="outline">korekta</Badge>}</CardTitle>
                  <CardDescription>{name}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-1 text-sm p-4 pt-0">
                  {'err' in result && <p className="text-destructive">{result.err}</p>}
                  {'ok' in result && result.ok && (
                    <>
                      {result.ok.lines.map(l => (
                        <div key={l.label} className={`flex justify-between gap-3 py-0.5 ${l.strong ? 'font-semibold' : ''}`}>
                          <span className="text-muted-foreground">{l.label}</span>
                          <span className="whitespace-nowrap text-right tabular-nums text-foreground">{pln(l.value)}</span>
                        </div>
                      ))}
                      {result.ok.notes.map(x => <p key={x} className="pt-1 text-xs text-muted-foreground">{x}</p>)}
                    </>
                  )}
                  {ro ? (
                    <div className="space-y-2 pt-3 print:hidden">
                      <div className="flex flex-wrap items-center gap-2 rounded-lg bg-emerald-500/10 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-300">
                        <CheckCircle2 className="h-4 w-4" />
                        <span>Złożone{filedDocForForm?.extracted.correction ? ' (korekta)' : ''}{filedDocForForm?.extracted.filed_at ? ` ${filedDocForForm.extracted.filed_at}` : ''}{filedUpo ? ' · UPO jest' : ' · brak UPO'}{filedUpo?.extracted.upo_number ? ` (${filedUpo.extracted.upo_number.slice(0, 12)}…)` : ''}</span>
                      </div>
                      <div className="flex gap-2">
                        <Button variant="outline" className="flex-1" onClick={() => { setCorrecting(true); setEditId(null); setSrc({ rent: null, capital: null, emp: null, ded: null }) }}>
                          <FileSignature className="mr-2 h-4 w-4" /> Przygotuj korektę
                        </Button>
                        <Button variant="outline" onClick={() => window.print()} title="Drukuj"><Printer className="h-4 w-4" /></Button>
                      </div>
                      <p className="text-[11px] text-muted-foreground">To zeznanie jest już w urzędzie, dlatego kwoty są tylko do odczytu. Korektę przygotujesz, gdy coś się zmieniło albo był błąd.</p>
                    </div>
                  ) : (
                    <>
                      <div className="flex gap-2 pt-3 print:hidden">
                        <Button className="flex-1" disabled={busy || 'err' in result} onClick={async () => {
                          const r = await post({ action: 'save', id: editId, year, form, taxpayer_name: name, input }, correcting ? 'Korekta zapisana' : 'Zeznanie zapisane')
                          if (r?.id) setEditId(r.id)
                        }}>
                          {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />} {correcting ? 'Zapisz korektę (wersja robocza)' : editId ? 'Zapisz zmiany' : 'Zapisz wersję roboczą'}
                        </Button>
                        <Button variant="outline" onClick={() => window.print()} title="Drukuj"><Printer className="h-4 w-4" /></Button>
                      </div>
                      {correcting && <button type="button" className="text-xs text-primary hover:underline print:hidden" onClick={() => { setCorrecting(false); resetForm() }}>Anuluj korektę</button>}
                      <p className="pt-2 text-[11px] text-muted-foreground print:hidden">
                        <strong>Zapisz</strong> zachowuje to wyliczenie w „Historii zeznań”, żebyś mógł do niego wrócić. Nic nie wysyła do urzędu. Termin złożenia: 30 kwietnia {year + 1}. Do czasu wysyłki z aplikacji przepisz kwoty w Twoim e-PIT i zapisz tu numer UPO.
                      </p>
                    </>
                  )}
                </CardContent>
              </Card>
              <p className="flex gap-2 px-1 text-xs text-muted-foreground print:hidden">
                <Building2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>Firma (PIT-36L, PIT-28 z działalności, CIT-8) jest w koncie firmowym: <Link href="/ksiegowosc/sprawozdania" className="text-primary hover:underline">Sprawozdania, CIT</Link>.</span>
              </p>
            </div>
          </div>
        </>
      )}

      {tab === 'miska' && <MiskaAdvisor />}

      {tab === 'ksiegowa' && <AccountantAccess />}

      {tab === 'dokumenty' && (
        <div className="space-y-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-base"><FileUp className="h-4 w-4" /> Wgraj dowolny PIT, UPO, informacje od płatników i zestawienia od brokera lub banku</CardTitle>
              <CardDescription>PDF, XML albo zdjęcie: PIT-37, PIT-36, PIT-28, PIT-38, korekty, PIT-11, PIT-8C, roczne raporty podatkowe od brokera (np. zagranicznego) i zestawienia odsetek z banku. MiSKA sama rozpozna, co to za dokument i za który rok, odczyta kwoty i podpowie formę rozliczenia.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap items-center gap-3">
              <input ref={fileRef} type="file" multiple accept=".pdf,.xml,application/pdf,application/xml,text/xml,image/png,image/jpeg,image/webp" className="hidden" onChange={e => upload(e.target.files)} />
              <Button onClick={() => fileRef.current?.click()} disabled={uploading}>
                {uploading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileUp className="mr-2 h-4 w-4" />} {uploading ? 'Odczytuję…' : 'Wybierz pliki'}
              </Button>
              <Button variant="link" className="px-0" onClick={() => setTab('urzad')}>Skąd wziąć dokumenty z urzędu skarbowego?</Button>
              <p className="w-full rounded-md bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
                Do każdego zeznania dołącz jego <strong>UPO</strong> (urzędowe poświadczenie odbioru). To dowód, że zeznanie dotarło do urzędu, a jego dane będą potrzebne przy wysyłce kolejnego zeznania.
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-base">Moje dokumenty</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              {!data?.documents.length && <p className="text-sm text-muted-foreground">Nie masz jeszcze wgranych dokumentów.</p>}
              {data?.documents.map(d => {
                const x = d.extracted ?? {}
                const inc = (x.incomes ?? []).reduce((s, i) => ({ revenue: s.revenue + i.revenue, advance: s.advance + i.advance }), { revenue: 0, advance: 0 })
                return (
                  <div key={d.id} className="flex flex-wrap items-start justify-between gap-2 rounded border p-3 text-sm">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="secondary">{d.kind === 'ZEZNANIE' && x.form ? x.form : d.kind}</Badge>
                        {d.kind === 'UPO' && x.form && <Badge variant="outline">do {x.form}</Badge>}
                        {x.correction && <Badge variant="outline">korekta</Badge>}
                        {d.year && <span className="font-medium">{d.year}</span>}
                        {d.payer_name && <span className="truncate">{d.payer_name}</span>}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {x.summary ?? DOC_KIND_LABELS[d.kind]}
                        {inc.revenue ? ` · przychód ${pln(inc.revenue)}, zaliczki ${pln(inc.advance)}` : ''}
                        {x.capital ? ` · przychód ${pln(x.capital.revenue)}, koszty ${pln(x.capital.costs)}` : ''}
                        {x.statement ? ` · ${x.statement.institution ?? 'broker'}${x.statement.currency !== 'PLN' ? ` (${x.statement.currency})` : ''}: sprzedaż ${fmtAmount(x.statement.securities.revenue)}, koszty ${fmtAmount(x.statement.securities.costs)}${x.statement.dividends.gross ? `, dywidendy ${fmtAmount(x.statement.dividends.gross)}` : ''}${x.statement.interest.gross ? `, odsetki ${fmtAmount(x.statement.interest.gross)}` : ''}${x.statement.crypto.revenue ? `, krypto ${fmtAmount(x.statement.crypto.revenue)}` : ''}` : ''}
                        {x.upo_number ? ` · UPO ${x.upo_number}` : ''}
                        {x.refund ? ` · zwrot ${pln(x.refund)}` : x.to_pay ? ` · do zapłaty ${pln(x.to_pay)}` : ''}
                      </p>
                      {d.file_name && <p className="truncate text-[11px] text-muted-foreground">{d.file_name}</p>}
                      <details className="text-[11px] text-muted-foreground">
                        <summary className="cursor-pointer hover:text-foreground">{d.kind === 'INNE' ? 'Nie rozpoznaliśmy dokumentu, wybierz z listy' : 'Źle rozpoznane? Popraw'}</summary>
                        <div className="mt-1 flex flex-wrap items-center gap-2">
                          <select className="h-7 rounded border bg-transparent px-1" value={d.kind} onChange={e => patchDoc(d.id, { kind: e.target.value })}>
                            {DOC_KINDS.map(k => <option key={k} value={k}>{DOC_KIND_LABELS[k]}</option>)}
                          </select>
                          {(d.kind === 'ZEZNANIE' || d.kind === 'UPO') && (
                            <select className="h-7 rounded border bg-transparent px-1" value={x.form ?? ''} onChange={e => patchDoc(d.id, { form: e.target.value || null })}>
                              <option value="">Formularz…</option>
                              {['PIT-37', 'PIT-36', 'PIT-36L', 'PIT-28', 'PIT-38', 'PIT-39', 'PIT-DZ', 'PIT-OP'].map(f => <option key={f} value={f}>{f}</option>)}
                            </select>
                          )}
                          <input type="number" className="h-7 w-20 rounded border bg-transparent px-1" defaultValue={d.year ?? ''} placeholder="Rok"
                            onBlur={e => { const v = e.target.value ? Number(e.target.value) : null; if (v !== d.year) patchDoc(d.id, { year: v }) }} />
                        </div>
                      </details>
                    </div>
                    <div className="flex items-center gap-1">
                      {d.file_path && (
                        <Button asChild size="icon" variant="ghost" className="h-8 w-8" title="Otwórz plik">
                          <a href={`/api/files/${d.file_path}`} target="_blank" rel="noreferrer"><ExternalLink className="h-4 w-4" /></a>
                        </Button>
                      )}
                      {!klient && <Button size="icon" variant="ghost" className="h-8 w-8" title="Usuń" onClick={() => removeDoc(d.id)}><Trash2 className="h-4 w-4" /></Button>}
                    </div>
                  </div>
                )
              })}
              {docsForYear.length > 0 && (
                <Button size="sm" variant="outline" onClick={() => { setTab('zeznanie'); setTimeout(() => (form === 'PIT-38' ? fillFromPit8c() : fillFromPit11()), 0) }}>
                  Przejdź do zeznania za {year} i podstaw kwoty
                </Button>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === 'historia' && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base"><History className="h-4 w-4" /> Historia zeznań</CardTitle>
            <CardDescription>Zeznania zapisane tutaj oraz wgrane zeznania i UPO z poprzednich lat (np. pobrane z e-Urzędu Skarbowego).</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {historyYears.length === 0 && <p className="text-sm text-muted-foreground">Brak zeznań. Zacznij od zakładki „Moje zeznanie” albo wgraj poprzednie zeznania w „Dokumenty i UPO”.</p>}
            {historyYears.map(y => (
              <div key={y} className="space-y-2">
                <p className="text-sm font-semibold">{y}</p>
                {(data?.history ?? []).filter(r => r.year === y).map(r => (
                  <button key={r.id} type="button" onClick={() => openSaved(r)} className="flex w-full flex-wrap items-center justify-between gap-2 rounded border p-2 text-left text-sm hover:border-primary">
                    <span><FileSignature className="mr-1.5 inline h-4 w-4 text-primary" /><strong>{r.form}</strong> · {r.result.toPay ? `do zapłaty ${pln(r.result.toPay)}` : `zwrot ${pln(r.result.refund)}`}</span>
                    <span className="flex items-center gap-2 text-xs text-muted-foreground">{r.upo_number && `UPO ${r.upo_number}`}<Badge variant="outline">{STATUS[r.status]}</Badge></span>
                  </button>
                ))}
                {(data?.documents ?? []).filter(d => d.year === y && (d.kind === 'ZEZNANIE' || d.kind === 'UPO')).map(d => (
                  <div key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-dashed p-2 text-sm">
                    <span><Badge variant="secondary" className="mr-1.5">{d.kind === 'UPO' ? `UPO${d.extracted?.form ? ` ${d.extracted.form}` : ''}` : d.extracted?.form ?? 'Zeznanie'}</Badge>
                      {d.extracted?.correction ? 'korekta · ' : ''}wgrane{d.extracted?.filed_at ? ` (złożone ${d.extracted.filed_at})` : ''}{d.extracted?.refund ? ` · zwrot ${pln(d.extracted.refund)}` : d.extracted?.to_pay ? ` · do zapłaty ${pln(d.extracted.to_pay)}` : ''}
                      {d.extracted?.upo_number ? ` · UPO ${d.extracted.upo_number}` : ''}</span>
                    {d.file_path && <a className="text-xs text-primary hover:underline" href={`/api/files/${d.file_path}`} target="_blank" rel="noreferrer">Otwórz</a>}
                  </div>
                ))}
                {(data?.documents ?? []).some(d => d.year === y && d.kind === 'ZEZNANIE') && !(data?.documents ?? []).some(d => d.year === y && d.kind === 'UPO') && (
                  <p className="rounded-md bg-amber-500/10 px-3 py-1.5 text-xs text-amber-800 dark:text-amber-300">
                    Brakuje UPO do zeznania za {y}. Pobierz je w Twój e-PIT: Złożone dokumenty → {y} → Podgląd → UPO, i <button type="button" className="underline" onClick={() => setTab('dokumenty')}>wgraj tutaj</button>.
                  </p>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {tab === 'urzad' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-base"><Landmark className="h-4 w-4" /> Jak pobrać zeznania, UPO i PIT-11 z e-Urzędu Skarbowego</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <ol className="list-decimal space-y-2 pl-5">
                <li>Wejdź na <a className="text-primary hover:underline" href="https://www.podatki.gov.pl/e-urzad-skarbowy/" target="_blank" rel="noreferrer">e-Urząd Skarbowy</a> i zaloguj się profilem zaufanym, e-dowodem albo bankowością. Wybierz kafelek <strong>Twój e-PIT</strong>.</li>
                <li>
                  Po lewej stronie zobaczysz menu z trzema pozycjami:
                  <div className="my-2 overflow-hidden rounded-lg border bg-card text-xs">
                    <div className="border-b px-3 py-2 text-muted-foreground">Złóż PIT <span className="ml-1">– tu urząd składa zeznanie za Ciebie (nie musisz tu wchodzić)</span></div>
                    <div className="border-b bg-primary/5 px-3 py-2"><strong>Złożone dokumenty</strong> <span className="text-muted-foreground">– Twoje zeznania (każdy rodzaj PIT, także korekty) i UPO</span></div>
                    <div className="bg-primary/5 px-3 py-2"><strong>Dane źródłowe</strong> <span className="text-muted-foreground">– PIT-11 od pracodawców, PIT-11A z ZUS, PIT-8C z giełdy</span></div>
                  </div>
                </li>
                <li>
                  Kliknij <strong>Złożone dokumenty</strong>. U góry są zakładki z latami (np. 2025, 2024, 2023… i Archiwum). Dla każdego roku:
                  <div className="my-2 space-y-1.5 rounded-lg border bg-card p-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span><strong>PIT-28</strong> <span className="ml-1 rounded bg-muted px-1.5 py-0.5">Korekta zeznania</span></span>
                      <span className="text-muted-foreground">Z zeznania wynika kwota do zapłaty…</span>
                    </div>
                    <p className="text-muted-foreground">rozwiń strzałką po prawej, potem:</p>
                    <div className="flex flex-wrap gap-1.5">
                      <span className="rounded border px-2 py-1 text-muted-foreground">Zapłać online</span>
                      <span className="rounded border-2 border-primary px-2 py-1 font-semibold text-primary">Podgląd ▾</span>
                      <span className="rounded border px-2 py-1 text-muted-foreground">Złóż korektę</span>
                    </div>
                  </div>
                  W menu <strong>Podgląd</strong> pobierz <strong>zeznanie</strong> oraz <strong>UPO</strong>. Zrób to dla każdego zeznania i każdego roku, także dla korekt.
                </li>
                <li className="font-medium">Pamiętaj o UPO. To dowód, że zeznanie dotarło do urzędu, a dane z niego przydadzą się przy wysyłce kolejnego zeznania.</li>
                <li>Kliknij <strong>Dane źródłowe</strong>, wybierz rok i przy każdej informacji (PIT-11, PIT-11A, PIT-8C) kliknij „Pobierz”.</li>
                <li>Wgraj wszystkie pliki w zakładce <button type="button" className="text-primary hover:underline" onClick={() => setTab('dokumenty')}>Dokumenty</button>. Nie musisz ich opisywać: MiSKA sama rozpozna rodzaj PIT-u, rok, korektę i kwotę do zapłaty albo zwrotu, a zeznania z UPO trafią do historii.</li>
                <li>W „Moje zeznanie” zobaczysz podpowiedź, jaki formularz złożyć w tym roku (zwykle ten sam co rok temu). Jeśli nic nie rozpoznamy, wybierz formularz z listy.</li>
              </ol>
              <Button asChild variant="outline" size="sm">
                <a href="https://www.podatki.gov.pl/e-urzad-skarbowy/" target="_blank" rel="noreferrer"><ExternalLink className="mr-2 h-4 w-4" /> Otwórz e-Urząd Skarbowy</a>
              </Button>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-base"><Info className="h-4 w-4" /> Dlaczego nie pobieramy tego automatycznie?</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm text-muted-foreground">
              <p>Ministerstwo Finansów nie udostępnia programom takim jak nasz dostępu do Twojego konta w e-Urzędzie Skarbowym. PIT-11 i poprzednie zeznania może pobrać tylko osoba zalogowana swoim profilem zaufanym, dlatego robisz to sam, a my odczytujemy pliki.</p>
              <p>Wysyłanie gotowych zeznań przez programy jest możliwe (bramka e-Deklaracje). Taką wysyłkę z UPO przygotowujemy. Do jej podpisania potrzebna będzie kwota przychodu z Twojego zeznania za poprzedni rok, więc warto wgrać poprzednie zeznanie już teraz.</p>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  )
}

/** Ekran bez konta prywatnego: księgowa i tak widzi klientów, którzy dali jej dostęp. */
function ClientsForAdvisor() {
  const { data } = useAccountantData()
  return <AdvisorClients clients={data?.clients ?? []} />
}
