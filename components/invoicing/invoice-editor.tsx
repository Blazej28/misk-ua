'use client'

import { COMPANY_REGISTRY_LOOKUP, TAX_ID_T, hasTaxIdLength } from '@/lib/country/ua/ids'
import { createEditGuard, handleEditConflict, type EditGuard } from '@/lib/edit-conflict'
import { AddressAutocomplete } from '@/components/ui/address-autocomplete'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft, CloudUpload, Loader2, Plus, Printer, RefreshCw, RotateCcw, Save, Search, Send, Trash2, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { T as TIRES_T } from '@/lib/przechowalnia/texts'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { INVOICE_LANGUAGES, cleanInvoiceLanguage } from '@/lib/invoicing/bilingual'
import { ProjectSelect } from './project-select'
import { createCompanyProject } from './purchase-project-picker'
import { Checkbox } from '@/components/ui/checkbox'
import { calcInvoice, advanceBreakdown, subtractBreakdown, sumBreakdown, amountInWords, formatMoney, type CalcFrom, type VatBreakdownRow } from '@/lib/invoicing/calc'
import { COMMON_VAT_RATES, VAT_RATES, EXEMPTION_PRESETS, getVatRate, isOssRate, ossRateCode } from '@/lib/invoicing/vat'
import { OSS_COUNTRIES, OSS_RATES_AS_OF, ossCountry } from '@/lib/invoicing/oss'
import { CURRENCIES } from '@/lib/invoicing/nbu'
import { PAYMENT_METHODS } from '@/lib/invoicing/labels'
import type { KsefCopy } from '@/lib/invoicing/ksef-copy'
import { formatAccount } from '@/lib/invoicing/validators'
import { api, INVOICE_KIND_LABEL, type AdvanceRef, type SalesInvoice, type SalesInvoiceItem, type SalesInvoiceListRow } from './api'
import { BuyerSearch, type BuyerSuggestion } from './buyer-search'
import { ThirdPartiesEditor } from './third-parties-editor'
import type { ThirdParty } from '@/lib/invoicing/third-parties'
import { CatalogPicker } from './catalog-picker'
import { useProductDepartments } from './product-departments'
import { mergeSourceDocs, sourceDocsNote, type Offer } from '@/lib/invoicing/offers'
import { useModuleEnabled } from '@/lib/use-company-access'
import { paymentLinkPrefKey } from '@/lib/invoicing/payment-link'
import { customerNotes } from '@/lib/invoicing/internal-notes'
import { NIP_FIX_REASON } from '@/lib/invoicing/nip-fix'
import { ForeignTradePanel, type ForeignTradeValues } from './foreign-trade-panel'
import { FT_RATE_SOURCE, FT_UI } from '@/lib/invoicing/foreign-trade-country'
import { dueDateByRule, ruleForBuyer } from '@/lib/invoicing/payment-terms'
import { PT_T } from '@/lib/invoicing/payment-terms-texts'

const daysFrom = (a: string, b: string) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86_400_000)
import { DEFAULT_VAT } from '@/lib/invoicing/home-currency'
import { KSEF_ENABLED } from '@/lib/country/ua/pl-only'

interface Settings {
  default_payment_days: number
  default_payment_method: string
  default_place_of_issue: string | null
  default_calc_from: CalcFrom
  default_notes: string | null
  invoice_language?: string | null
}
interface BankAccount {
  id: string
  name: string | null
  account_number: string
  bank_name: string | null
  currency: string
  is_default: boolean
}
interface Product {
  id: string
  name: string
  unit: string
  net_price: number
  vat_rate: string
  pkwiu: string | null
  gtu: string | null
  currency: string
  category?: string | null
  description?: string | null
  department_id?: string | null
}

type Form = {
  issue_date: string
  sale_date: string
  due_date: string
  place_of_issue: string
  contract_number: string
  contract_date: string
  order_number: string
  order_date: string
  buyer_eori: string
  third_parties: ThirdParty[]
  payment_method: string
  payment_status: 'unpaid' | 'paid'
  bank_account_id: string
  currency: string
  exchange_rate: string
  exchange_rate_date: string
  exchange_rate_table: string
  /** Skąd kurs: 'nbp' (pobrany), 'manual' (wpisany), 'original' (korekta) */
  exchange_rate_source: string
  /** Sprzedaż zagraniczna: rodzaj transakcji i wynik VIES (foreign-trade-panel.tsx) */
  transaction_type: string
  vies_status: string
  vies_checked_at: string
  vies_request_id: string
  vies_name: string
  vies_address: string
  calc_from: CalcFrom
  buyer_id_type: 'NIP' | 'UE' | 'OTHER' | 'NONE'
  buyer_nip: string
  buyer_eu_code: string
  buyer_tax_id: string
  buyer_name: string
  buyer_address: string
  buyer_postal_code: string
  buyer_city: string
  buyer_country: string
  buyer_email: string
  exemption_type: string
  exemption_basis: string
  split_payment: boolean
  /** Link „Zapłać” i kod QR do przelewu na fakturze */
  payment_link: boolean
  cash_method: boolean
  self_billing: boolean
  margin_procedure: string
  /** Procedura OSS: 'services' (usługi) albo 'goods' (towary wysyłane do konsumenta) */
  oss_supply: string
  notes: string
  correction_type: 'amount' | 'non_amount'
  correction_reason: string
  /** Seria numeracji (wzór); pusty = główna */
  number_pattern: string
  /** Język faktury: 'pl', 'en', 'de' albo dwujęzyczna 'pl-de' / 'pl-en' / 'pl-cs' */
  doc_language: string
}

const today = () => new Date().toISOString().slice(0, 10)
const addDays = (iso: string, n: number) => {
  const d = new Date(iso + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
/** Najczęstsze przyczyny korekty: jedno kliknięcie ustawia przyczynę, rodzaj i (przy zwrocie) pozycje. */
const CORRECTION_PRESETS: { label: string; reason: string; type: 'amount' | 'non_amount'; zero?: boolean }[] = [
  { label: 'Zwrot całości', reason: 'Zwrot całości towaru/usługi', type: 'amount', zero: true },
  { label: 'Zwrot części', reason: 'Zwrot części towaru', type: 'amount' },
  { label: 'Rabat', reason: 'Rabat udzielony po wystawieniu faktury', type: 'amount' },
  { label: 'Błędna cena', reason: 'Pomyłka w cenie', type: 'amount' },
  { label: 'Błędna ilość', reason: 'Pomyłka w ilości', type: 'amount' },
  { label: 'Błędna stawka VAT', reason: 'Pomyłka w stawce VAT', type: 'amount' },
  { label: 'Nazwa / adres nabywcy', reason: 'Pomyłka w nazwie lub adresie nabywcy', type: 'non_amount' },
  { label: 'Błędny NIP nabywcy', reason: NIP_FIX_REASON, type: 'amount', zero: true },
]

const emptyItem = (): SalesInvoiceItem => ({
  name: '',
  unit: 'szt.',
  quantity: '1',
  unit_price: '',
  discount_pct: '0',
  vat_rate: DEFAULT_VAT,
})
const s = (v: unknown) => (v === null || v === undefined ? '' : String(v))

interface ProjectOption {
  id: string
  name: string
  contract_number: string | null
  status: string
}
const PROJECT_LINE = /^Projekt: .*$/m
/** Uwagi z wpisem „Projekt: …” (zastępuje poprzedni wpis albo go usuwa). */
export function notesWithProject(notes: string, project: ProjectOption | null) {
  const line = project ? `Projekt: ${project.name}${project.contract_number ? ` (umowa ${project.contract_number})` : ''}` : ''
  if (PROJECT_LINE.test(notes)) {
    return notes
      .replace(PROJECT_LINE, line)
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  }
  if (!line) return notes
  return notes.trim() ? `${notes.trimEnd()}\n${line}` : line
}

export interface InvoiceEditorProps {
  companyId: string
  /** Edycja istniejącej faktury */
  invoiceId?: string
  /** Nowa korekta tej faktury */
  correctId?: string
  /** Rodzaj nowej faktury (VAT, ZAL – zaliczkowa, ROZ – końcowa) */
  initialKind?: string
  /** Faktura końcowa do tej zaliczki: kopiuje nabywcę i zamówienie */
  fromAdvanceId?: string
  /** Nowa faktura dla nabywcy o tym NIP (np. abonament z „Rozliczeń aplikacji”) */
  initialBuyerNip?: string
  /** Nowa faktura z oferty albo z jednej lub kilku видаткових накладних (identyfikatory po przecinku): kopiuje nabywcę, pozycje i projekt */
  fromOfferId?: string
  /** „Wystaw ponownie”: nowy szkic z nabywcą, pozycjami i ustawieniami tej faktury (daty dzisiejsze) */
  copyFromId?: string
  /** copyFromId wskazuje fakturę sprzedaży pobraną z KSeF (wystawioną poza aplikacją) */
  copyFromKsef?: boolean
  /** Korekta: od razu „Błędny NIP nabywcy” (korekta do zera) */
  nipFix?: boolean
  /** Kopia w miejsce faktury z błędnym NIP: data sprzedaży i kurs jak w oryginale, nabywca do wpisania od nowa */
  replaceBuyer?: boolean
  /** Faktura z opłat Przechowalni opon (identyfikatory opłat po przecinku): nabywca i pozycje brutto */
  fromTireChargeIds?: string
  /** Faktura biura za obsługę klienta (Fakturowanie biura): pozycje wyliczone za miesiąc z cennika klienta */
  fromOfficeService?: { clientId: string; month?: string }
}

type AdvanceRow = SalesInvoiceListRow & { vat_breakdown: AdvanceRef['vat_breakdown']; order_total: number | null }

export function InvoiceEditor({ companyId, invoiceId, correctId, initialKind, fromAdvanceId, initialBuyerNip, fromOfferId, copyFromId, copyFromKsef, nipFix, replaceBuyer, fromTireChargeIds, fromOfficeService }: InvoiceEditorProps) {
  const router = useRouter()
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState<'draft' | 'issue' | 'ksef' | 'print' | null>(null)
  const [errors, setErrors] = useState<string[]>([])
  /** Oferta albo WZ, z których powstaje ta faktura (wiązane z fakturą przy pierwszym zapisie) */
  const [sourceDocIds, setSourceDocIds] = useState<string[]>([])
  /** Opłaty Przechowalni opon, z których powstaje ta faktura (dostają powiązanie przy pierwszym zapisie) */
  const [tireChargeIds, setTireChargeIds] = useState<string[]>([])
  const [accounts, setAccounts] = useState<BankAccount[]>([])
  const [products, setProducts] = useState<Product[]>([])
  const [projects, setProjects] = useState<ProjectOption[]>([])
  const [projectId, setProjectId] = useState('')
  // Moduł „Projekty” wyłączony w firmie: pole znika (zapisany projekt faktury zostaje bez zmian)
  const projectsOn = useModuleEnabled(companyId, 'projects')
  const retentionOn = useModuleEnabled(companyId, 'retention')
  const { departments } = useProductDepartments(companyId)
  const [existing, setExisting] = useState<SalesInvoice | null>(null)
  // „Ktoś zmienił to w międzyczasie”: liczymy od wczytania faktury do edycji
  const editGuard = useRef<EditGuard | null>(null)
  const [original, setOriginal] = useState<SalesInvoice | null>(null)
  const [items, setItems] = useState<SalesInvoiceItem[]>([emptyItem()])
  const [before, setBefore] = useState<SalesInvoiceItem[]>([])
  const [baseNote, setBaseNote] = useState('')
  const [paymentDays, setPaymentDays] = useState(14)
  const [nipLoading, setNipLoading] = useState(false)
  const [rateLoading, setRateLoading] = useState(false)
  const [f, setF] = useState<Form>({
    issue_date: today(),
    sale_date: today(),
    due_date: addDays(today(), 14),
    place_of_issue: '',
    contract_number: '',
    contract_date: '',
    order_number: '',
    order_date: '',
    buyer_eori: '',
    third_parties: [],
    payment_method: 'transfer',
    payment_status: 'unpaid',
    bank_account_id: '',
    currency: 'UAH',
    exchange_rate: '',
    exchange_rate_date: '',
    exchange_rate_table: '',
    exchange_rate_source: '',
    transaction_type: '',
    vies_status: '',
    vies_checked_at: '',
    vies_request_id: '',
    vies_name: '',
    vies_address: '',
    calc_from: 'net',
    buyer_id_type: 'NIP',
    buyer_nip: '',
    buyer_eu_code: '',
    buyer_tax_id: '',
    buyer_name: '',
    buyer_address: '',
    buyer_postal_code: '',
    buyer_city: '',
    buyer_country: 'UA',
    buyer_email: '',
    exemption_type: 'ustawa',
    exemption_basis: '',
    split_payment: false,
    payment_link: false,
    cash_method: false,
    self_billing: false,
    margin_procedure: '',
    oss_supply: 'services',
    notes: '',
    correction_type: 'amount',
    correction_reason: '',
    number_pattern: '',
    doc_language: 'pl',
  })
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF(p => ({ ...p, [k]: v }))
  // „Dodaj link do płatności”: zapamiętany ostatni wybór (osobno dla firmy) dla nowych faktur
  const setPaymentLink = (on: boolean) => {
    set('payment_link', on)
    try {
      localStorage.setItem(paymentLinkPrefKey(companyId), on ? '1' : '0')
    } catch {}
  }
  useEffect(() => {
    if (invoiceId) return
    try {
      if (localStorage.getItem(paymentLinkPrefKey(companyId)) === '1') setF(p => ({ ...p, payment_link: true }))
    } catch {}
  }, [companyId, invoiceId])
  // Procedura OSS: sprzedaż konsumentowi z innego kraju UE ze stawką VAT jego kraju (kraj = „Kraj” nabywcy)
  const [ossMode, setOssMode] = useState(false)
  const ossC = ossMode ? ossCountry(f.buyer_country) : null
  const newItem = (): SalesInvoiceItem => (ossC ? { ...emptyItem(), vat_rate: ossRateCode(ossC.rates[0]) } : emptyItem())
  const setOssCountry = (code: string) => {
    const c = ossCountry(code)
    set('buyer_country', code)
    if (c) {
      const allowed = c.rates.map(r => ossRateCode(r))
      setItems(prev => prev.map(it => (allowed.includes(it.vat_rate as never) ? it : { ...it, vat_rate: ossRateCode(c.rates[0]) })))
    }
  }
  const toggleOss = (on: boolean) => {
    setOssMode(on)
    if (on) {
      setF(p => ({ ...p, buyer_id_type: p.buyer_id_type === 'NIP' ? 'NONE' : p.buyer_id_type, buyer_country: ossCountry(p.buyer_country) ? p.buyer_country : '' }))
      const c = ossCountry(f.buyer_country)
      if (c) setItems(prev => prev.map(it => (isOssRate(it.vat_rate) ? it : { ...it, vat_rate: ossRateCode(c.rates[0]) })))
    } else {
      setItems(prev => prev.map(it => (isOssRate(it.vat_rate) ? { ...it, vat_rate: DEFAULT_VAT } : it)))
    }
  }
  const isCorrection = !!correctId || existing?.kind === 'KOR'
  const [kind, setKind] = useState<'VAT' | 'ZAL' | 'ROZ' | 'PRO' | 'UPR'>(
    initialKind === 'ZAL' || initialKind === 'ROZ' || initialKind === 'PRO' || initialKind === 'UPR' ? initialKind : fromAdvanceId ? 'ROZ' : 'VAT',
  )
  const [advanceAmount, setAdvanceAmount] = useState('')
  const [advanceOptions, setAdvanceOptions] = useState<AdvanceRow[]>([])
  const [advanceIds, setAdvanceIds] = useState<string[]>(fromAdvanceId ? [fromAdvanceId] : [])
  const isAdvance = !isCorrection && kind === 'ZAL'
  const isFinal = !isCorrection && kind === 'ROZ'

  // Termin płatności wg umowy z kontrahentem (Kontrahenci → kartoteka → „Opcje dodatkowe”): tylko nowe faktury
  const [paymentTerms, setPaymentTerms] = useState<{ contractor_key: string; rule: unknown }[]>([])
  useEffect(() => {
    if (!companyId) return
    let off = false
    fetch(`/api/invoicing/payment-terms?company_id=${encodeURIComponent(companyId)}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : { terms: [] }))
      .then(j => !off && setPaymentTerms(j.terms ?? []))
      .catch(() => undefined)
    return () => {
      off = true
    }
  }, [companyId])
  const buyerTerm = useMemo(
    () => (invoiceId || isCorrection || !paymentTerms.length ? null : ruleForBuyer(paymentTerms, { nip: f.buyer_nip, tax_id: f.buyer_tax_id, name: f.buyer_name })),
    [paymentTerms, invoiceId, isCorrection, f.buyer_nip, f.buyer_tax_id, f.buyer_name],
  )
  const buyerTermDesc = buyerTerm ? PT_T.describe(buyerTerm.rule) : null
  const termApplied = useRef<string | null>(null)
  useEffect(() => {
    if (loading || invoiceId || isCorrection || !f.issue_date) return
    const k = buyerTerm ? `${buyerTerm.contractor_key}|${JSON.stringify(buyerTerm.rule)}|${f.issue_date}` : null
    if (k === termApplied.current) return
    if (buyerTerm) setF(p => ({ ...p, due_date: dueDateByRule(p.issue_date, buyerTerm.rule) }))
    // Inny nabywca bez reguły: wracamy do zwykłego „X dni”
    else if (termApplied.current) setF(p => ({ ...p, due_date: addDays(p.issue_date, paymentDays) }))
    termApplied.current = k
  }, [buyerTerm, f.issue_date, loading, invoiceId, isCorrection, paymentDays])

  // Serie numeracji (np. FMPP/…, OBE/…, …/MM/RRRR): podpowiedź wg ostatniej faktury dla nabywcy
  const [seriesList, setSeriesList] = useState<{ pattern: string; main: boolean; next: string; last: string | null }[]>([])
  const [seriesTouched, setSeriesTouched] = useState(false)
  useEffect(() => {
    if (isCorrection || kind === 'PRO') return
    let off = false
    const t = setTimeout(() => {
      const nip = f.buyer_id_type === 'NIP' ? f.buyer_nip.replace(/\D/g, '') : ''
      api<{ series: { pattern: string; main: boolean; next: string; last: string | null }[]; suggested: string | null }>(
        `/api/invoicing/numbering?company_id=${companyId}&issue_date=${f.issue_date}${hasTaxIdLength(nip) ? `&buyer_nip=${nip}` : ''}`,
      )
        .then(r => {
          if (off) return
          setSeriesList(r.series)
          if (!seriesTouched && !invoiceId) setF(p => ({ ...p, number_pattern: r.suggested ?? '' }))
        })
        .catch(() => {})
    }, 400)
    return () => {
      off = true
      clearTimeout(t)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, f.buyer_nip, f.buyer_id_type, f.issue_date, isCorrection, kind])

  // Wczytanie ustawień, kont, katalogu i (opcjonalnie) faktury
  useEffect(() => {
    let off = false
    ;(async () => {
      try {
        const [st, pr] = await Promise.all([
          api<{
            settings: Settings
            bank_accounts: BankAccount[]
            last_place_of_issue?: string | null
            company?: { city?: string | null }
          }>(`/api/invoicing/settings?company_id=${companyId}`),
          api<{ products: Product[] }>(`/api/invoicing/products?company_id=${companyId}`),
        ])
        // Projekty są opcjonalne: błąd nie blokuje edytora
        api<{ projects: ProjectOption[] }>(`/api/projects?company_id=${companyId}`)
          .then(r => {
            if (!off) setProjects(r.projects)
          })
          .catch(() => {})
        if (off) return
        // Rachunek VAT nie trafia na fakturę (wpłaty przyjmuje rachunek główny lub dodatkowy)
        const invoiceAccounts = st.bank_accounts.filter(a => (a as { kind?: string }).kind !== 'vat')
        setAccounts(invoiceAccounts)
        setProducts(pr.products)
        const def = invoiceAccounts.find(a => a.is_default) ?? invoiceAccounts[0]

        const fromInvoice = (inv: SalesInvoice): Partial<Form> => ({
          number_pattern: s((inv as { number_pattern?: string | null }).number_pattern),
          doc_language: cleanInvoiceLanguage(inv.doc_language),
          sale_date: s(inv.sale_date),
          place_of_issue: s(inv.place_of_issue),
          contract_number: s(inv.contract_number),
          contract_date: s(inv.contract_date),
          order_number: s(inv.order_number),
          order_date: s(inv.order_date),
          buyer_eori: s(inv.buyer_eori),
          third_parties: Array.isArray(inv.third_parties) ? inv.third_parties : [],
          payment_method: inv.payment_method,
          bank_account_id: s(inv.bank_account_id),
          currency: inv.currency,
          exchange_rate: s(inv.exchange_rate),
          exchange_rate_date: s(inv.exchange_rate_date),
          exchange_rate_table: s(inv.exchange_rate_table),
          exchange_rate_source: s(inv.exchange_rate_source),
          transaction_type: s(inv.transaction_type),
          vies_status: s(inv.vies_status),
          vies_checked_at: s(inv.vies_checked_at),
          vies_request_id: s(inv.vies_request_id),
          vies_name: s(inv.vies_name),
          vies_address: s(inv.vies_address),
          calc_from: inv.calc_from,
          buyer_id_type: inv.buyer_id_type,
          buyer_nip: s(inv.buyer_nip),
          buyer_eu_code: s(inv.buyer_eu_code),
          buyer_tax_id: s(inv.buyer_tax_id),
          buyer_name: s(inv.buyer_name),
          buyer_address: s(inv.buyer_address),
          buyer_postal_code: s(inv.buyer_postal_code),
          buyer_city: s(inv.buyer_city),
          buyer_country: inv.buyer_country || 'UA',
          buyer_email: s(inv.buyer_email),
          exemption_type: inv.exemption_type || 'ustawa',
          exemption_basis: s(inv.exemption_basis),
          split_payment: !!inv.split_payment,
          cash_method: !!inv.cash_method,
          self_billing: !!inv.self_billing,
          margin_procedure: s(inv.margin_procedure),
          oss_supply: inv.oss_supply === 'goods' ? 'goods' : 'services',
          notes: customerNotes(inv.notes),
        })

        if (invoiceId) {
          const r = await api<{ invoice: SalesInvoice; items: SalesInvoiceItem[] }>(`/api/invoicing/invoices/${invoiceId}`)
          if (off) return
          editGuard.current = createEditGuard('sales_invoices', invoiceId)
          setExisting(r.invoice)
          setProjectId(r.invoice.project_id ?? '')
          if (r.invoice.kind === 'ZAL' || r.invoice.kind === 'ROZ' || r.invoice.kind === 'PRO' || r.invoice.kind === 'UPR') setKind(r.invoice.kind)
          setAdvanceAmount(s(r.invoice.advance_amount))
          setAdvanceIds((r.invoice.advance_invoices ?? []).map(a => a.id))
          setF(p => ({
            ...p,
            ...fromInvoice(r.invoice),
            issue_date: r.invoice.issue_date,
            due_date: s(r.invoice.due_date),
            payment_status: r.invoice.payment_status === 'paid' ? 'paid' : 'unpaid',
            correction_type: r.invoice.correction_type ?? 'amount',
            correction_reason: s(r.invoice.correction_reason),
            payment_link: !!r.invoice.payment_link,
          }))
          const after = r.items.filter(i => !i.is_before).map(i => ({ ...i, quantity: s(i.quantity), unit_price: s(i.unit_price), discount_pct: s(i.discount_pct) }))
          setItems(after.length ? after : [emptyItem()])
          setBefore(r.items.filter(i => i.is_before))
          if (r.invoice.corrected_invoice_id) {
            const o = await api<{ invoice: SalesInvoice }>(`/api/invoicing/invoices/${r.invoice.corrected_invoice_id}`)
            if (!off) setOriginal(o.invoice)
          }
        } else if (correctId) {
          const o = await api<{
            invoice: SalesInvoice
            items: SalesInvoiceItem[]
            corrections?: { id: string; number: string | null; status: string }[]
          }>(`/api/invoicing/invoices/${correctId}`)
          if (off) return
          setOriginal(o.invoice)
          // Kolejna korekta: stan „przed” to stan po ostatniej wystawionej korekcie, nie pierwotna faktura
          let baseItems = o.items
          const lastKor = [...(o.corrections ?? [])].reverse().find(c => c.status === 'issued')
          if (lastKor) {
            const k = await api<{ items: SalesInvoiceItem[] }>(`/api/invoicing/invoices/${lastKor.id}`)
            if (off) return
            baseItems = k.items
            setBaseNote(`Stan „przed” uwzględnia wcześniejszą korektę ${lastKor.number ?? ''}.`)
          }
          setProjectId(o.invoice.project_id ?? '')
          setF(p => ({
            ...p,
            ...fromInvoice(o.invoice),
            issue_date: today(),
            due_date: s(o.invoice.due_date),
          }))
          const orig = baseItems.filter(i => !i.is_before)
          setBefore(orig.map(i => ({ ...i, id: undefined, is_before: true })))
          setItems(
            orig.map(i => ({ ...i, id: undefined, is_before: false, quantity: nipFix ? '0' : s(i.quantity), unit_price: s(i.unit_price), discount_pct: s(i.discount_pct) })),
          )
          if (nipFix) setF(p => ({ ...p, correction_reason: NIP_FIX_REASON, correction_type: 'amount' }))
        } else {
          if (fromAdvanceId) {
            // Faktura końcowa do zaliczki: nabywca i pozycje zamówienia z faktury zaliczkowej
            const a = await api<{ invoice: SalesInvoice; items: SalesInvoiceItem[] }>(`/api/invoicing/invoices/${fromAdvanceId}`)
            if (off) return
            setProjectId(a.invoice.project_id ?? '')
            setF(p => ({ ...p, ...fromInvoice(a.invoice), sale_date: today() }))
            const orderItems = a.items.filter(i => !i.is_before)
            if (orderItems.length)
              setItems(orderItems.map(i => ({ ...i, id: undefined, quantity: s(i.quantity), unit_price: s(i.unit_price), discount_pct: s(i.discount_pct) })))
          }
          // „Wystaw ponownie”: kopia faktury jako nowy szkic (nowy numer i dzisiejsze daty, bez KSeF i wpłat)
          let copied: SalesInvoice | null = null
          let copyDays: number | null = null
          if (copyFromId && !fromAdvanceId) {
            const c = copyFromKsef
              ? await api<{ copy: KsefCopy & { project_id: string | null } }>(`/api/invoicing/invoices/ksef-copy/${copyFromId}`).then(r => {
                  const { items: its, ...inv } = r.copy
                  return {
                    invoice: { ...inv, bank_account_id: null, doc_language: 'pl', exchange_rate: null, exchange_rate_date: null, exchange_rate_table: null } as unknown as SalesInvoice,
                    items: its as SalesInvoiceItem[],
                  }
                })
              : await api<{ invoice: SalesInvoice; items: SalesInvoiceItem[] }>(`/api/invoicing/invoices/${copyFromId}`)
            if (off) return
            copied = c.invoice
            if (c.invoice.kind === 'PRO' || c.invoice.kind === 'UPR') setKind(c.invoice.kind)
            setProjectId(c.invoice.project_id ?? '')
            if (c.invoice.due_date && c.invoice.issue_date) {
              const d = Math.round((Date.parse(c.invoice.due_date) - Date.parse(c.invoice.issue_date)) / 86400000)
              if (d >= 0 && d <= 365) copyDays = d
            }
            const foreign = (c.invoice.currency || 'UAH') !== 'UAH'
            setF(p => ({
              ...p,
              ...fromInvoice(c.invoice),
              sale_date: today(),
              // Kurs waluty z dnia poprzedzającego nową datę: do pobrania od nowa
              exchange_rate: foreign ? '' : p.exchange_rate,
              exchange_rate_date: foreign ? '' : p.exchange_rate_date,
              exchange_rate_table: foreign ? '' : p.exchange_rate_table,
              // W miejsce faktury z błędnym NIP: ta sama data sprzedaży i kurs (VAT w tym samym okresie), nabywca od nowa
              ...(replaceBuyer
                ? {
                    sale_date: s(c.invoice.sale_date || c.invoice.issue_date),
                    exchange_rate: s(c.invoice.exchange_rate),
                    exchange_rate_date: s(c.invoice.exchange_rate_date),
                    exchange_rate_table: s(c.invoice.exchange_rate_table),
                    buyer_id_type: 'NIP' as const,
                    buyer_nip: '',
                    buyer_name: '',
                    buyer_address: '',
                    buyer_postal_code: '',
                    buyer_city: '',
                    buyer_email: '',
                    notes: [customerNotes(c.invoice.notes), `Faktura wystawiona w miejsce faktury ${c.invoice.number ?? ''} z błędnym NIP nabywcy (skorygowanej do zera).`]
                      .filter(Boolean)
                      .join('\n'),
                  }
                : {}),
            }))
            const its = c.items.filter(i => !i.is_before)
            if (its.length)
              setItems(its.map(i => ({ ...i, id: undefined, is_before: false, quantity: s(i.quantity), unit_price: s(i.unit_price), discount_pct: s(i.discount_pct) })))
          }
          let offerNote = ''
          let keepCalcFrom = false
          if (fromOfferId && !fromAdvanceId && !copied) {
            // Faktura z oferty albo z видаткових накладних (jednej lub kilku): nabywca, pozycje (ceny netto) i projekt
            const ids = fromOfferId.split(',').filter(Boolean)
            const docs = (await Promise.all(ids.map(id => api<{ offer: Offer }>(`/api/invoicing/offers/${id}`)))).map(r => r.offer)
            if (off) return
            const merged = mergeSourceDocs(docs)
            if (merged.error) toast.error(merged.error)
            if (merged.alreadyInvoiced.length) toast.warning(`За цими документами вже виставлено рахунок: ${merged.alreadyInvoiced.join(', ')}`)
            const of = docs[0]
            const nip = (of.buyer_nip ?? '').replace(/\D/g, '')
            setProjectId(docs.find(d => d.project_id)?.project_id ?? '')
            setF(p => ({
              ...p,
              calc_from: 'net',
              currency: of.currency || 'UAH',
              buyer_id_type: hasTaxIdLength(nip) ? 'NIP' : 'NONE',
              buyer_nip: hasTaxIdLength(nip) ? nip : '',
              buyer_name: s(of.buyer_name),
              buyer_address: s(of.buyer_address),
              buyer_postal_code: s(of.buyer_postal_code),
              buyer_city: s(of.buyer_city),
              buyer_email: s(of.buyer_email),
            }))
            const its = merged.error ? of.items : merged.items
            if (its.length)
              setItems(
                its.map(i => ({
                  ...emptyItem(),
                  product_id: i.product_id ?? null,
                  name: i.name,
                  unit: i.unit,
                  quantity: i.quantity,
                  unit_price: i.unit_price,
                  discount_pct: i.discount_pct,
                  vat_rate: i.vat_rate,
                })),
              )
            offerNote = sourceDocsNote(merged.error ? [of] : docs)
            setSourceDocIds(merged.error ? [of.id] : docs.map(d => d.id))
          }
          if (fromTireChargeIds && !fromOfferId && !fromAdvanceId && !copied) {
            // Faktura z opłat Przechowalni opon: nabywca z kartoteki klienta, pozycje w kwotach brutto
            const t = await api<{
              buyer: { name: string; tax_id: string; address: string; postal_code: string; city: string; email: string }
              items: { name: string; unit: string; quantity: string; unit_price: string; vat_rate: string }[]
              charge_ids: string[]
              already_invoiced: number
            }>(`/api/przechowalnia/charges/prefill?company_id=${companyId}&ids=${encodeURIComponent(fromTireChargeIds)}`)
            if (off) return
            if (t.already_invoiced) toast.warning(TIRES_T.charges.alreadyInvoiced)
            const nip = (t.buyer.tax_id ?? '').replace(/\D/g, '')
            setF(p => ({
              ...p,
              calc_from: 'gross',
              buyer_id_type: hasTaxIdLength(nip) ? 'NIP' : 'NONE',
              buyer_nip: hasTaxIdLength(nip) ? nip : '',
              buyer_name: s(t.buyer.name),
              buyer_address: s(t.buyer.address),
              buyer_postal_code: s(t.buyer.postal_code),
              buyer_city: s(t.buyer.city),
              buyer_email: s(t.buyer.email),
            }))
            if (t.items.length) setItems(t.items.map(i => ({ ...emptyItem(), name: i.name, unit: i.unit, quantity: i.quantity, unit_price: i.unit_price, vat_rate: i.vat_rate })))
            setTireChargeIds(t.charge_ids)
            keepCalcFrom = true
          }
          if (fromOfficeService && !fromOfferId && !fromAdvanceId && !copied && !fromTireChargeIds) {
            // Fakturowanie biura → „Wystaw fakturę”: usługi księgowe za miesiąc (cennik klienta, dokumenty, czas pracy)
            const q = new URLSearchParams({ office: companyId, client: fromOfficeService.clientId })
            if (fromOfficeService.month) q.set('month', fromOfficeService.month)
            const d = await api<{ items: { name: string; unit: string; quantity: string; unit_price: string; vat_rate: string }[] }>(`/api/office/invoicing/draft?${q}`)
            if (off) return
            if (d.items.length) setItems(d.items.map(i => ({ ...emptyItem(), name: i.name, unit: i.unit, quantity: i.quantity, unit_price: i.unit_price, vat_rate: i.vat_rate })))
          }
          const days = copyDays ?? st.settings.default_payment_days
          setPaymentDays(days)
          if (copied) {
            setF(p => ({ ...p, due_date: addDays(p.issue_date, days), bank_account_id: p.bank_account_id || def?.id || '' }))
            return
          }
          setF(p => ({
            ...p,
            due_date: addDays(p.issue_date, st.settings.default_payment_days),
            payment_method: st.settings.default_payment_method,
            // Ostatnio wpisane miejsce (z poprzedniej faktury), potem domyślne z ustawień, potem miasto firmy
            place_of_issue: st.last_place_of_issue || st.settings.default_place_of_issue || st.company?.city || '',
            calc_from: fromAdvanceId || offerNote || keepCalcFrom ? p.calc_from : st.settings.default_calc_from,
            notes: fromAdvanceId ? p.notes : [st.settings.default_notes ?? '', offerNote].filter(Boolean).join('\n'),
            doc_language: fromAdvanceId ? p.doc_language : cleanInvoiceLanguage(st.settings.invoice_language),
            bank_account_id: fromAdvanceId && p.bank_account_id ? p.bank_account_id : def?.id ?? '',
          }))
        }
      } catch (e) {
        toast.error((e as Error).message)
      } finally {
        if (!off) setLoading(false)
      }
    })()
    return () => {
      off = true
    }
  }, [companyId, invoiceId, correctId, fromAdvanceId, fromOfferId, copyFromId, copyFromKsef, nipFix, replaceBuyer, fromTireChargeIds, fromOfficeService?.clientId, fromOfficeService?.month])

  // Faktura końcowa: lista zaliczek do rozliczenia
  useEffect(() => {
    if (!isFinal) return
    let off = false
    api<{ invoices: AdvanceRow[] }>(
      `/api/invoicing/invoices?company_id=${companyId}&kind=ZAL&status=issued&unsettled=1${invoiceId ? `&except=${invoiceId}` : ''}`,
    )
      .then(r => {
        if (!off) setAdvanceOptions(r.invoices)
      })
      .catch(e => toast.error((e as Error).message))
    return () => {
      off = true
    }
  }, [isFinal, companyId, invoiceId])

  const rateNum = f.currency === 'UAH' ? null : parseFloat(f.exchange_rate.replace(',', '.')) || null
  const calc = useMemo(() => calcInvoice(items, f.calc_from, rateNum), [items, f.calc_from, rateNum])
  const calcBefore = useMemo(() => calcInvoice(before, f.calc_from, rateNum), [before, f.calc_from, rateNum])
  const diff = {
    net: calc.net_total - (isCorrection ? calcBefore.net_total : 0),
    vat: calc.vat_total - (isCorrection ? calcBefore.vat_total : 0),
    gross: calc.gross_total - (isCorrection ? calcBefore.gross_total : 0),
  }
  const usesZw = items.some(i => i.vat_rate === 'zw')

  // Zaliczkowa: zaliczka rozłożona na stawki; końcowa: zamówienie minus wybrane zaliczki
  const chosenAdvances = advanceOptions.filter(a => advanceIds.includes(a.id))
  const special: VatBreakdownRow[] | null = isAdvance
    ? advanceBreakdown(calc.breakdown, parseFloat(advanceAmount.replace(',', '.')) || 0, rateNum)
    : isFinal
      ? subtractBreakdown(calc.breakdown, chosenAdvances.flatMap(a => a.vat_breakdown as VatBreakdownRow[]), !!rateNum)
      : null
  if (special) {
    const t = sumBreakdown(special)
    diff.net = t.net
    diff.vat = t.vat
    diff.gross = t.gross
  }

  const updateItem = (i: number, patch: Partial<SalesInvoiceItem>) =>
    setItems(prev => prev.map((it, k) => (k === i ? { ...it, ...patch } : it)))
  // Korekta: pozycje jak przed korektą / wszystko do zera (zwrot całości)
  const resetItems = () =>
    setItems(before.map(b => ({ ...b, id: undefined, is_before: false, quantity: s(b.quantity), unit_price: s(b.unit_price), discount_pct: s(b.discount_pct) })))
  const zeroAll = () =>
    setItems(before.map(b => ({ ...b, id: undefined, is_before: false, quantity: '0', unit_price: s(b.unit_price), discount_pct: s(b.discount_pct) })))
  const applyPreset = (p: (typeof CORRECTION_PRESETS)[number]) => {
    setF(prev => ({ ...prev, correction_reason: p.reason, correction_type: p.type }))
    if (p.zero) zeroAll()
  }

  const pickProduct = (i: number, productId: string) => {
    const p = products.find(x => x.id === productId)
    if (!p) return
    const ossRate = ossMode && isOssRate(items[i]?.vat_rate) ? items[i].vat_rate : null
    const rate = getVatRate(ossRate ?? p.vat_rate)
    const price =
      f.calc_from === 'gross'
        ? Math.round(Number(p.net_price) * (1 + (rate.taxed ? rate.percent : 0) / 100) * 100) / 100
        : Number(p.net_price)
    updateItem(i, {
      product_id: p.id,
      name: p.name,
      unit: p.unit,
      unit_price: String(price),
      vat_rate: ossRate ?? p.vat_rate,
      pkwiu: p.pkwiu,
      gtu: p.gtu,
    })
  }

  const pickBuyer = (b: BuyerSuggestion) => {
    setF(p => ({
      ...p,
      buyer_id_type: b.id_type,
      buyer_nip: b.nip ?? '',
      buyer_eu_code: b.eu_code ?? '',
      buyer_tax_id: b.tax_id ?? '',
      buyer_name: b.name,
      buyer_address: b.address ?? '',
      buyer_postal_code: b.postal_code ?? '',
      buyer_city: b.city ?? '',
      buyer_country: b.country || 'UA',
      buyer_email: b.email ?? '',
    }))
    toast.success(`Wybrano: ${b.name}`)
    // Faktury z KSeF nie mają adresu w historii — uzupełniamy go z rejestru po NIP
    if (b.id_type === 'NIP' && b.nip && !b.address) void lookupNip(b.nip, true)
  }

  // Nabywca z adresu (?nabywca=NIP): wpisujemy NIP i pobieramy dane z rejestru po wczytaniu formularza
  const prefilledNip = useRef(false)
  useEffect(() => {
    const nip = (initialBuyerNip ?? '').replace(/\D/g, '')
    if (loading || prefilledNip.current || invoiceId || correctId || !hasTaxIdLength(nip)) return
    prefilledNip.current = true
    setF(p => ({ ...p, buyer_id_type: 'NIP', buyer_nip: nip }))
    void lookupNip(nip)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, initialBuyerNip, invoiceId, correctId])

  const lookupNip = async (nipArg?: string, onlyMissing = false) => {
    const nip = (nipArg ?? f.buyer_nip).replace(/\D/g, '')
    if (!COMPANY_REGISTRY_LOOKUP) return
    if (!hasTaxIdLength(nip)) return toast.error(TAX_ID_T.format)
    setNipLoading(true)
    try {
      const d = await api<{ name: string; street?: string; city?: string; postalCode?: string }>(
        `/api/company-by-nip?nip=${nip}`,
      )
      setF(p =>
        onlyMissing
          ? {
              ...p,
              buyer_name: p.buyer_name || d.name,
              buyer_address: p.buyer_address || d.street || '',
              buyer_city: p.buyer_city || d.city || '',
              buyer_postal_code: p.buyer_postal_code || d.postalCode || '',
            }
          : {
              ...p,
              buyer_name: d.name || p.buyer_name,
              buyer_address: d.street || p.buyer_address,
              buyer_city: d.city || p.buyer_city,
              buyer_postal_code: d.postalCode || p.buyer_postal_code,
            },
      )
      if (!onlyMissing) toast.success('Uzupełniono dane nabywcy')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setNipLoading(false)
    }
  }

  const fetchRate = async (currency = f.currency, date = f.sale_date || f.issue_date) => {
    if (currency === 'UAH') return
    setRateLoading(true)
    try {
      const r = await api<{ rate: number; date: string; table: string }>(
        `/api/invoicing/exchange-rate?currency=${currency}&date=${date}`,
      )
      setF(p => ({ ...p, exchange_rate: String(r.rate), exchange_rate_date: r.date, exchange_rate_table: r.table, exchange_rate_source: FT_RATE_SOURCE.code }))
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setRateLoading(false)
    }
  }

  // Sprzedaż zagraniczna: potwierdzenie klasyfikacji (księgowa) i prośba o nie (pozostali)
  const [classConfirm, setClassConfirm] = useState(false)
  const requestRef = useRef(false)
  const productKinds = useMemo(() => new Map(products.map(p => [p.id, String((p as { kind?: string }).kind ?? '')])), [products])
  const ftValues: ForeignTradeValues = {
    buyer_country: f.buyer_country,
    buyer_id_type: f.buyer_id_type,
    buyer_eu_code: f.buyer_eu_code,
    buyer_tax_id: f.buyer_tax_id,
    transaction_type: f.transaction_type,
    vies_status: f.vies_status,
    vies_checked_at: f.vies_checked_at,
    vies_request_id: f.vies_request_id,
    vies_name: f.vies_name,
    vies_address: f.vies_address,
  }
  const requestClassification = async () => {
    requestRef.current = true
    try {
      await submit(false)
    } finally {
      requestRef.current = false
    }
  }

  const submit = async (issue: boolean, sendKsef = false, print = false) => {
    if (sendKsef && !window.confirm('Wystawić korektę i od razu wysłać ją do KSeF? Po przyjęciu ma moc prawną.')) return
    setSaving(sendKsef ? 'ksef' : print ? 'print' : issue ? 'issue' : 'draft')
    setErrors([])
    const body = {
      ...f,
      company_id: companyId,
      kind: isCorrection ? 'KOR' : kind,
      advance_amount: isAdvance ? advanceAmount.replace(',', '.') : null,
      advance_invoice_ids: isFinal ? advanceIds : [],
      corrected_invoice_id: correctId ?? existing?.corrected_invoice_id ?? null,
      exchange_rate: rateNum,
      classification_confirm: classConfirm,
      classification_request: requestRef.current,
      project_id: projectId || null,
      items: [...items, ...(isCorrection ? before.map(b => ({ ...b, is_before: true })) : [])],
      // Oferta / WZ, z których powstaje faktura: serwer wiąże je z fakturą przed wystawieniem
      ...(!invoiceId && sourceDocIds.length ? { source_doc_ids: sourceDocIds } : {}),
      ...(!invoiceId && tireChargeIds.length ? { tire_charge_ids: tireChargeIds } : {}),
      issue,
    }
    try {
      const r = invoiceId
        ? await api<{ id: string; number?: string }>(`/api/invoicing/invoices/${invoiceId}`, {
            method: 'PUT',
            headers: editGuard.current?.headers(),
            body: JSON.stringify(body),
          })
        : await api<{ id: string; number?: string }>('/api/invoicing/invoices', {
            method: 'POST',
            body: JSON.stringify(body),
          })
      toast.success(r.number ? `Wystawiono ${isCorrection ? 'korektę' : 'fakturę'} ${r.number}` : 'Zapisano szkic')
      if (sendKsef && r.number) {
        try {
          const k = await api<{ results: { status: string; message?: string; ksef_number?: string }[] }>('/api/invoicing/ksef/send', {
            method: 'POST',
            body: JSON.stringify({ company_id: companyId, invoice_ids: [r.id] }),
          })
          const res = k.results[0]
          if (res?.status === 'accepted') toast.success(`Korekta przyjęta w KSeF: ${res.ksef_number}`)
          else if (res?.status === 'processing') toast.info('Wysłano do KSeF. Status odświeży się sam.')
          else toast.error(res?.message ?? 'Korekta wystawiona, ale nie udało się wysłać do KSeF. Spróbuj ponownie z podglądu.')
        } catch (e) {
          toast.error(`Korekta wystawiona, ale wysyłka do KSeF nie powiodła się: ${(e as Error).message}`)
        }
      }
      // „Wystaw i drukuj”: podgląd faktury sam otwiera systemowe okno drukowania (wybór drukarki, też sieciowej)
      router.push(`/invoices/sales/${r.id}${print && r.number ? '?akcja=druk' : ''}`)
    } catch (e) {
      const err = e as Error & { data?: { errors?: string[]; id?: string } }
      if (handleEditConflict(e, { guard: editGuard.current ?? undefined, onForce: () => void submit(issue, sendKsef, print) })) return
      setErrors(err.data?.errors ?? [err.message])
      toast.error(err.message)
      // Szkic zapisany, ale nie wystawiony: przejdź do edycji, żeby nie dublować
      if (!invoiceId && err.data?.id) router.replace(`/invoices/sales/${err.data.id}/edit`)
    } finally {
      setSaving(null)
    }
  }

  // Faktura OSS wczytana do edycji, korekty lub kopii: włącz tryb OSS
  useEffect(() => {
    if (!loading && items.some(i => isOssRate(i.vat_rate))) setOssMode(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading])

  if (loading) {
    return (
      <div className="flex items-center gap-2 p-6 text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Wczytywanie…
      </div>
    )
  }

  const issued = existing?.status === 'issued'
  const title = isCorrection
    ? invoiceId
      ? `Korekta ${existing?.number ?? '(szkic)'}`
      : `Korekta faktury ${original?.number ?? ''}`
    : invoiceId
      ? `${INVOICE_KIND_LABEL[kind] ?? 'Faktura'} ${existing?.number ?? '(szkic)'}`
      : kind === 'VAT'
        ? 'Nowa faktura'
        : `Nowa ${INVOICE_KIND_LABEL[kind].toLowerCase()}`

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" asChild>
            <Link href={invoiceId ? `/invoices/sales/${invoiceId}` : '/invoices'}>
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <h1 className="text-2xl font-bold">{title}</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          {!issued && (
            <Button variant="outline" onClick={() => submit(false)} disabled={!!saving}>
              {saving === 'draft' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
              Zapisz szkic
            </Button>
          )}
          <Button variant={isCorrection && !issued ? 'outline' : 'default'} onClick={() => submit(true)} disabled={!!saving}>
            {saving === 'issue' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
            {issued ? 'Zapisz zmiany' : isCorrection ? 'Wystaw korektę' : 'Wystaw fakturę'}
          </Button>
          {!issued && (
            <Button variant="outline" onClick={() => submit(true, false, true)} disabled={!!saving} title="Виставляє документ і одразу відкриває вікно друку">
              {saving === 'print' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Printer className="mr-2 h-4 w-4" />}
              Виставити і друкувати
            </Button>
          )}
          {KSEF_ENABLED && isCorrection && !issued && (
            <Button onClick={() => submit(true, true)} disabled={!!saving}>
              {saving === 'ksef' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CloudUpload className="mr-2 h-4 w-4" />}
              Wystaw i wyślij do KSeF
            </Button>
          )}
        </div>
      </div>

      {errors.length > 0 && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm">
          <p className="font-medium text-destructive">Popraw przed wystawieniem:</p>
          <ul className="mt-1 list-disc pl-5">
            {errors.map(e => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </div>
      )}

      {!isCorrection && !issued && (
        <Card>
          <CardContent className="grid gap-4 pt-6 sm:grid-cols-[260px_1fr] sm:items-start">
            <div className="space-y-1.5">
              <Label>Rodzaj faktury</Label>
              <Select value={kind} onValueChange={v => setKind(v as typeof kind)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="VAT">Faktura VAT</SelectItem>
                  <SelectItem value="ZAL">Faktura zaliczkowa</SelectItem>
                  <SelectItem value="ROZ">Faktura końcowa (rozlicza zaliczki)</SelectItem>
                  <SelectItem value="PRO">Faktura proforma</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <p className="text-sm text-muted-foreground sm:pt-7">
              {kind === 'ZAL' &&
                'Wpisz pozycje całego zamówienia i kwotę otrzymanej zaliczki. VAT od zaliczki rozłożymy na stawki proporcjonalnie.'}
              {kind === 'ROZ' &&
                'Wpisz pozycje całego zamówienia i zaznacz zaliczki. Faktura pokaże kwotę pozostałą do zapłaty.'}
              {kind === 'VAT' && 'Zwykła faktura sprzedaży.'}
              {kind === 'UPR' && 'Faktura do 450 zł brutto (100 EUR), wymaga NIP nabywcy.'}
              {kind === 'PRO' && 'Dokument do zapłaty z góry. Nie jest fakturą VAT, nie trafia do KSeF ani do rejestrów VAT. Po wpłacie zamienisz ją na fakturę jednym kliknięciem.'}
            </p>
            {isAdvance && (
              <div className="space-y-1.5">
                <Label>Otrzymana zaliczka brutto ({f.currency})</Label>
                <Input inputMode="decimal" value={advanceAmount} onChange={e => setAdvanceAmount(e.target.value)} />
              </div>
            )}
            {isFinal && (
              <div className="space-y-2 sm:col-span-2">
                <Label>Rozliczane faktury zaliczkowe</Label>
                {advanceOptions.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Brak wystawionych, nierozliczonych faktur zaliczkowych.</p>
                ) : (
                  <div className="space-y-1.5">
                    {advanceOptions.map(a => (
                      <label key={a.id} className="flex items-center gap-2 text-sm">
                        <Checkbox
                          checked={advanceIds.includes(a.id)}
                          onCheckedChange={v =>
                            setAdvanceIds(prev => (v ? [...prev, a.id] : prev.filter(x => x !== a.id)))
                          }
                        />
                        <span>
                          {a.number} z {a.issue_date} · {a.buyer_name} · zaliczka {formatMoney(Number(a.gross_total), a.currency)}
                          {a.ksef_number ? '' : ' · bez numeru KSeF'}
                        </span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {isCorrection && original && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Korygowana faktura {original.number}</CardTitle>
            <CardDescription>
              z dnia {original.issue_date}
              {original.ksef_number ? ` · KSeF ${original.ksef_number}` : ' · bez numeru KSeF'}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Rodzaj korekty</Label>
              <Select value={f.correction_type} onValueChange={v => set('correction_type', v as Form['correction_type'])}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="amount">kwotowa (zmiana ilości, cen, stawek)</SelectItem>
                  <SelectItem value="non_amount">niekwotowa (np. dane nabywcy, opis)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Przyczyna korekty</Label>
              <Input
                value={f.correction_reason}
                placeholder="np. rabat potransakcyjny, zwrot towaru, błąd w nazwie"
                onChange={e => set('correction_reason', e.target.value)}
              />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label className="text-xs text-muted-foreground">Szybki wybór</Label>
              <div className="flex flex-wrap gap-2">
                {CORRECTION_PRESETS.map(p => (
                  <Button
                    key={p.reason}
                    type="button"
                    size="sm"
                    variant={f.correction_reason === p.reason ? 'default' : 'outline'}
                    onClick={() => applyPreset(p)}
                  >
                    {p.label}
                  </Button>
                ))}
              </div>
              {baseNote && <p className="text-xs text-muted-foreground">{baseNote}</p>}
              {original && (original.buyer_nip ?? '').replace(/\D/g, '') !== (f.buyer_nip ?? '').replace(/\D/g, '') && f.correction_reason !== NIP_FIX_REASON && (
                <p className="text-xs text-red-600">
                  NIP nabywcy różni się od faktury korygowanej. KSeF nie pozwala poprawić NIP korektą: wybierz „Błędny NIP nabywcy” (korekta do zera z
                  NIP z oryginału), a potem wystaw nową fakturę z prawidłowym NIP.
                </p>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Daty i płatność</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Data wystawienia</Label>
              <Input
                type="date"
                value={f.issue_date}
                onChange={e => {
                  const v = e.target.value
                  setF(p => ({ ...p, issue_date: v, due_date: !invoiceId && v ? addDays(v, paymentDays) : p.due_date }))
                }}
              />
            </div>
            <div className="space-y-1.5">
              <Label>{isAdvance ? 'Data otrzymania zaliczki' : 'Data sprzedaży'}</Label>
              <Input type="date" value={f.sale_date} onChange={e => set('sale_date', e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Termin płatności</Label>
              <Input type="date" value={f.due_date} onChange={e => set('due_date', e.target.value)} />
              {buyerTermDesc && <p className="text-xs text-muted-foreground">{PT_T.editorHint(buyerTermDesc)}</p>}
              {buyerTermDesc && PT_T.editorOver60 && f.issue_date && f.due_date && daysFrom(f.issue_date, f.due_date) > 60 && (
                <p className="text-xs text-amber-700 dark:text-amber-400">{PT_T.editorOver60(daysFrom(f.issue_date, f.due_date))}</p>
              )}
            </div>
            {!isCorrection && kind !== 'PRO' && !existing?.number && seriesList.length > 1 && (
              <div className="min-w-0 space-y-1.5">
                <Label>Numeracja</Label>
                <Select
                  value={seriesList.find(x => x.pattern === f.number_pattern) ? f.number_pattern : seriesList.find(x => x.main)?.pattern ?? ''}
                  onValueChange={v => {
                    setSeriesTouched(true)
                    set('number_pattern', seriesList.find(x => x.pattern === v)?.main ? '' : v)
                  }}
                >
                  {/* Długi tekst („… · ostatnia …”) przycinamy w polu, pełny widać na liście */}
                  <SelectTrigger className="w-full min-w-0 *:data-[slot=select-value]:block *:data-[slot=select-value]:min-w-0 *:data-[slot=select-value]:truncate">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {seriesList.map(x => (
                      <SelectItem key={x.pattern} value={x.pattern}>
                        {x.next}
                        {x.main ? ' (główna)' : ''}
                        {x.last ? ` · ostatnia ${x.last}` : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">Podpowiadamy serię, w której ten nabywca dostał ostatnią fakturę.</p>
              </div>
            )}
            <div className="space-y-1.5">
              <Label>Miejsce wystawienia</Label>
              <Input value={f.place_of_issue} onChange={e => set('place_of_issue', e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Sposób płatności</Label>
              <Select value={f.payment_method} onValueChange={v => set('payment_method', v)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(PAYMENT_METHODS).map(([k, v]) => (
                    <SelectItem key={k} value={k}>
                      {v}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {!isAdvance && <div className="space-y-1.5">
              <Label>Status płatności</Label>
              <Select value={f.payment_status} onValueChange={v => set('payment_status', v as Form['payment_status'])}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="unpaid">do zapłaty</SelectItem>
                  <SelectItem value="paid">zapłacono</SelectItem>
                </SelectContent>
              </Select>
            </div>}
            {f.payment_method === 'transfer' && (
              <div className="space-y-1.5 sm:col-span-2">
                <Label>Konto bankowe</Label>
                {accounts.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    Brak kont.{' '}
                    <Link href="/settings/invoices" className="text-primary hover:underline">
                      Dodaj w ustawieniach faktur
                    </Link>
                  </p>
                ) : (
                  <Select value={f.bank_account_id || 'none'} onValueChange={v => set('bank_account_id', v === 'none' ? '' : v)}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">bez konta</SelectItem>
                      {accounts.map(a => (
                        <SelectItem key={a.id} value={a.id}>
                          {(a.name || a.bank_name || 'Konto') + ' · ' + a.currency + ' · ' + formatAccount(a.account_number)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>
            )}
            <label className="flex items-start gap-2 text-sm sm:col-span-2">
              <Checkbox className="mt-0.5" checked={f.payment_link} onCheckedChange={v => setPaymentLink(!!v)} />
              <span>
                Dodaj link do płatności
                <span className="block text-xs text-muted-foreground">
                  Na fakturze, w PDF i w e-mailu do klienta pojawi się link „Zapłać” i kod QR do przelewu (wymaga numeru konta). Program zapamięta wybór dla kolejnych faktur.
                </span>
              </span>
            </label>
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <Checkbox checked={f.split_payment} onCheckedChange={v => set('split_payment', !!v)} />
              Mechanizm podzielonej płatności
            </label>
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <Checkbox checked={f.cash_method} onCheckedChange={v => set('cash_method', !!v)} />
              Metoda kasowa (rozliczenie VAT po otrzymaniu zapłaty)
            </label>
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <Checkbox checked={f.self_billing} onCheckedChange={v => set('self_billing', !!v)} />
              Samofakturowanie (fakturę wystawia nabywca)
            </label>
            <div className="space-y-1.5 sm:col-span-2">
              <Label>Język faktury</Label>
              <Select value={cleanInvoiceLanguage(f.doc_language)} onValueChange={v => set('doc_language', v)}>
                <SelectTrigger className="max-w-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {INVOICE_LANGUAGES.map(l => (
                    <SelectItem key={l.code} value={l.code}>
                      {l.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Język wydruku i PDF dla nabywcy – niezależny od języka aplikacji. Dwujęzyczna ma etykiety po polsku i w drugim języku („Sprzedawca / Seller”);
                „tylko po angielsku / niemiecku” – cała faktura w tym języku, z kwotą słownie. Faktura w KSeF zawsze jest ustrukturyzowana po polsku.
              </p>
            </div>
            {items.some(i => i.vat_rate === 'marza') && (
              <div className="space-y-1.5 sm:col-span-2">
                <Label>Procedura marży</Label>
                <Select value={f.margin_procedure || undefined} onValueChange={v => set('margin_procedure', v)}>
                  <SelectTrigger className="max-w-sm">
                    <SelectValue placeholder="Wybierz procedurę" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="travel">biura podróży</SelectItem>
                    <SelectItem value="used">towary używane</SelectItem>
                    <SelectItem value="art">dzieła sztuki</SelectItem>
                    <SelectItem value="antiques">przedmioty kolekcjonerskie i antyki</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}
            {!isCorrection && kind !== 'UPR' && kind !== 'PRO' && (
              <label className="flex items-center gap-2 text-sm sm:col-span-2">
                <Checkbox checked={ossMode} onCheckedChange={v => toggleOss(!!v)} />
                Procedura OSS: sprzedaż konsumentowi z innego kraju UE, VAT jego kraju (poza KSeF, rozliczana w VIU-DO)
              </label>
            )}
            {ossMode && (
              <div className="grid gap-3 rounded-md border border-dashed p-3 sm:col-span-2 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Kraj konsumenta</Label>
                  <Select value={ossC?.code || undefined} onValueChange={setOssCountry}>
                    <SelectTrigger>
                      <SelectValue placeholder="Wybierz kraj UE" />
                    </SelectTrigger>
                    <SelectContent>
                      {OSS_COUNTRIES.map(c => (
                        <SelectItem key={c.code} value={c.code}>
                          {c.name} ({c.code}) · {c.rates.map(r => `${String(r).replace('.', ',')}%`).join(', ')}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>Rodzaj sprzedaży (do VIU-DO)</Label>
                  <Select value={f.oss_supply} onValueChange={v => set('oss_supply', v)}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="services">usługi</SelectItem>
                      <SelectItem value="goods">towary wysyłane z Polski (sprzedaż na odległość)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <p className="text-xs text-muted-foreground sm:col-span-2">
                  Pozycje dostają stawki kraju konsumenta (stan na {OSS_RATES_AS_OF}, sprawdź przed wystawieniem). Faktura nie trafia do KSeF ani do JPK_V7: VAT wpłacasz kwartalnie w deklaracji VIU-DO (Rejestry VAT i JPK → VAT-UE, VAT-27 → zakładka „VIU-DO (OSS)”).
                </p>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Nabywca</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <BuyerSearch companyId={companyId} onPick={pickBuyer} />
            </div>
            <div className="space-y-1.5">
              <Label>Identyfikator</Label>
              <Select value={f.buyer_id_type} onValueChange={v => set('buyer_id_type', v as Form['buyer_id_type'])}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="NIP">Код ЄДРПОУ, РНОКПП або ІПН (Україна)</SelectItem>
                  <SelectItem value="UE">VAT UE (firma z UE)</SelectItem>
                  <SelectItem value="OTHER">inny numer (spoza UE)</SelectItem>
                  <SelectItem value="NONE">brak (osoba prywatna)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {f.buyer_id_type === 'NIP' && (
              <div className="space-y-1.5">
                <Label>Код покупця</Label>
                <div className="flex gap-2">
                  <Input value={f.buyer_nip} inputMode="numeric" placeholder="ЄДРПОУ, РНОКПП або ІПН" onChange={e => set('buyer_nip', e.target.value)} />
                  {COMPANY_REGISTRY_LOOKUP && (
                    <Button type="button" variant="outline" size="icon" onClick={() => lookupNip()} disabled={nipLoading} title="Pobierz dane z rejestrów">
                      {nipLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                    </Button>
                  )}
                </div>
              </div>
            )}
            {f.buyer_id_type === 'UE' && (
              <div className="grid grid-cols-[80px_1fr] gap-2">
                <div className="space-y-1.5">
                  <Label>Kraj</Label>
                  <Input value={f.buyer_eu_code} placeholder="DE" maxLength={2} onChange={e => setF(p => ({ ...p, buyer_eu_code: e.target.value.toUpperCase(), vies_status: '' }))} />
                </div>
                <div className="space-y-1.5">
                  <Label>Numer VAT UE</Label>
                  <Input value={f.buyer_tax_id} onChange={e => setF(p => ({ ...p, buyer_tax_id: e.target.value, vies_status: '' }))} />
                </div>
              </div>
            )}
            {f.buyer_id_type === 'OTHER' && (
              <div className="space-y-1.5">
                <Label>Numer identyfikacyjny</Label>
                <Input value={f.buyer_tax_id} onChange={e => set('buyer_tax_id', e.target.value)} />
              </div>
            )}
            <div className="space-y-1.5 sm:col-span-2">
              <Label>Nazwa</Label>
              <Input value={f.buyer_name} onChange={e => set('buyer_name', e.target.value)} />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label>Ulica i numer</Label>
              <AddressAutocomplete
                value={f.buyer_address}
                onChange={v => set('buyer_address', v)}
                fill="line1"
                onPick={s => {
                  set('buyer_address', s.line1 || s.city)
                  if (s.postalCode) set('buyer_postal_code', s.postalCode)
                  if (s.city) set('buyer_city', s.city)
                }}
              />
            </div>
            <div className="grid grid-cols-[110px_1fr_70px] gap-2 sm:col-span-2">
              <div className="space-y-1.5">
                <Label>Kod</Label>
                <Input value={f.buyer_postal_code} onChange={e => set('buyer_postal_code', e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>Miasto</Label>
                <Input value={f.buyer_city} onChange={e => set('buyer_city', e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>Kraj</Label>
                <Input value={f.buyer_country} maxLength={2} onChange={e => set('buyer_country', e.target.value.toUpperCase())} />
              </div>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label>E-mail (do wysyłki faktury)</Label>
              <Input type="email" value={f.buyer_email} onChange={e => set('buyer_email', e.target.value)} />
            </div>
            <ThirdPartiesEditor value={f.third_parties} onChange={v => set('third_parties', v)} />
          </CardContent>
        </Card>
      </div>

      <ForeignTradePanel
        companyId={companyId}
        invoiceId={invoiceId}
        values={ftValues}
        items={items}
        productKinds={productKinds}
        stored={existing ?? null}
        confirm={classConfirm}
        onConfirm={setClassConfirm}
        onChange={patch =>
          setF(p => ({
            ...p,
            ...(patch as Partial<Form>),
            // Inny numer VAT UE = wynik VIES nieaktualny
            ...(patch.buyer_tax_id !== undefined || patch.buyer_eu_code !== undefined ? { vies_status: '', vies_checked_at: '', vies_request_id: '' } : {}),
          }))
        }
        onRequest={requestClassification}
        requesting={saving === 'draft'}
      />

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-end justify-between gap-4 space-y-0">
          <div>
            <CardTitle className="text-base">
              {isCorrection ? 'Pozycje po korekcie' : isAdvance || isFinal ? 'Pozycje zamówienia' : 'Pozycje'}
            </CardTitle>
            {isCorrection && (
              <CardDescription>Wpisz pozycje tak, jak powinny wyglądać. Różnicę wyliczymy sami.</CardDescription>
            )}
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs">Ceny</Label>
              <Select value={f.calc_from} onValueChange={v => set('calc_from', v as CalcFrom)}>
                <SelectTrigger className="w-[130px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="net">netto</SelectItem>
                  <SelectItem value="gross">brutto</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Waluta</Label>
              <Select
                value={f.currency}
                disabled={isCorrection}
                onValueChange={v => {
                  setF(p => ({ ...p, currency: v, exchange_rate: v === 'UAH' ? '' : p.exchange_rate }))
                  if (v !== 'UAH') fetchRate(v)
                }}
              >
                <SelectTrigger className="w-[100px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CURRENCIES.map(c => (
                    <SelectItem key={c} value={c}>
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {f.currency !== 'UAH' && (
              <div className="space-y-1.5">
                <Label className="text-xs" title={isCorrection ? FT_UI.correctionRate : undefined}>
                  {isCorrection ? FT_UI.rateSource.original : (FT_UI.rateSource[f.exchange_rate_source] ?? FT_UI.rateSource.nbu)}{' '}
                  {f.exchange_rate_date ? `(${f.exchange_rate_date})` : ''}
                </Label>
                <div className="flex gap-1">
                  <Input
                    className="w-[110px]"
                    value={f.exchange_rate}
                    disabled={isCorrection}
                    onChange={e => setF(p => ({ ...p, exchange_rate: e.target.value, exchange_rate_source: 'manual', exchange_rate_table: '', exchange_rate_date: '' }))}
                  />
                  <Button type="button" variant="outline" size="icon" onClick={() => fetchRate()} disabled={rateLoading || isCorrection} title="Завантажити курс НБУ на дату продажу">
                    {rateLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                  </Button>
                </div>
              </div>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {isCorrection && before.length > 0 && (
            <div className="space-y-2 rounded-lg border p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">Przed i po korekcie</span>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" variant="outline" onClick={zeroAll} title="Ilości na 0: korekta do zera (zwrot całości)">
                    <RotateCcw className="mr-1.5 h-3.5 w-3.5" /> Zwrot całości
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={resetItems} title="Przywróć pozycje jak przed korektą">
                    <Undo2 className="mr-1.5 h-3.5 w-3.5" /> Cofnij zmiany
                  </Button>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[28rem] text-sm">
                  <thead className="text-xs text-muted-foreground">
                    <tr className="border-b">
                      <th className="py-1 pr-2 text-left font-normal">Pozycja</th>
                      <th className="px-2 py-1 text-right font-normal">Przed</th>
                      <th className="px-2 py-1 text-right font-normal">Po</th>
                      <th className="py-1 pl-2 text-right font-normal">Różnica</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Array.from({ length: Math.max(before.length, items.length) }, (_, i) => {
                      const b = before[i]
                      const a = items[i]
                      const gb = b ? calcBefore.items[i]?.gross ?? 0 : 0
                      const ga = a ? calc.items[i]?.gross ?? 0 : 0
                      const d = Math.round((ga - gb) * 100) / 100
                      if (!b && !(a && (a.name || Number(String(a.unit_price).replace(',', '.'))))) return null
                      return (
                        <tr key={i} className="border-b last:border-0">
                          <td className="max-w-[16rem] truncate py-1 pr-2">
                            {a?.name || b?.name}
                            <span className="ml-1 text-xs text-muted-foreground">
                              {b ? `${s(b.quantity)} × ${s(b.unit_price)}` : 'nowa'}
                              {a ? ` → ${s(a.quantity)} × ${s(a.unit_price)}` : ' → usunięta'}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-2 py-1 text-right text-muted-foreground">{formatMoney(gb, f.currency)}</td>
                          <td className="whitespace-nowrap px-2 py-1 text-right">{formatMoney(ga, f.currency)}</td>
                          <td
                            className={`whitespace-nowrap py-1 pl-2 text-right font-medium ${
                              d < 0 ? 'text-red-600 dark:text-red-400' : d > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-muted-foreground'
                            }`}
                          >
                            {d > 0 ? '+' : ''}
                            {formatMoney(d, f.currency)}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              <p className="text-xs text-muted-foreground">Zmień ilość lub cenę w pozycjach poniżej. Różnicę liczymy na bieżąco.</p>
            </div>
          )}

          {items.map((it, i) => (
            <div key={i} className="grid gap-2 rounded-lg border p-3 md:grid-cols-12">
              <div className="space-y-1 md:col-span-4">
                <div className="flex items-center justify-between">
                  <Label className="text-xs">Nazwa</Label>
                  {products.length > 0 && <CatalogPicker products={products} departments={departments} onPick={p => pickProduct(i, p.id)} />}
                </div>
                <Input value={it.name} onChange={e => updateItem(i, { name: e.target.value })} />
              </div>
              <div className="space-y-1 md:col-span-1">
                <Label className="text-xs">Ilość</Label>
                <Input inputMode="decimal" value={s(it.quantity)} onChange={e => updateItem(i, { quantity: e.target.value })} />
              </div>
              <div className="space-y-1 md:col-span-1">
                <Label className="text-xs">J.m.</Label>
                <Input value={it.unit} onChange={e => updateItem(i, { unit: e.target.value })} />
              </div>
              <div className="space-y-1 md:col-span-2">
                <Label className="text-xs">Cena {f.calc_from === 'gross' ? 'brutto' : 'netto'}</Label>
                <Input inputMode="decimal" value={s(it.unit_price)} onChange={e => updateItem(i, { unit_price: e.target.value })} />
              </div>
              <div className="space-y-1 md:col-span-1">
                <Label className="text-xs">Rabat %</Label>
                <Input inputMode="decimal" value={s(it.discount_pct)} onChange={e => updateItem(i, { discount_pct: e.target.value })} />
              </div>
              <div className="space-y-1 md:col-span-2">
                <Label className="text-xs">VAT</Label>
                <Select value={it.vat_rate} onValueChange={v => updateItem(i, { vat_rate: v })}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(ossMode && isOssRate(it.vat_rate)
                      ? [...new Set([...(ossC?.rates ?? []).map(r => ossRateCode(r)), it.vat_rate])].map(c => getVatRate(c))
                      : COMMON_VAT_RATES.some(r => r.code === it.vat_rate)
                        ? COMMON_VAT_RATES
                        : VAT_RATES
                    ).map(r => (
                      <SelectItem key={r.code} value={r.code}>
                        {r.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex items-end justify-between gap-2 md:col-span-1 md:flex-col md:items-end">
                <span className="whitespace-nowrap text-sm font-medium">{(calc.items[i]?.gross ?? 0).toFixed(2)}</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => setItems(prev => (prev.length > 1 ? prev.filter((_, k) => k !== i) : [newItem()]))}
                  title="Usuń pozycję"
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </div>
          ))}
          <Button type="button" variant="outline" size="sm" onClick={() => setItems(prev => [...prev, newItem()])}>
            <Plus className="mr-1.5 h-4 w-4" /> Dodaj pozycję
          </Button>

          {usesZw && (
            <div className="grid gap-3 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 sm:grid-cols-[1fr_2fr]">
              <div className="space-y-1.5">
                <Label>Podstawa zwolnienia</Label>
                <Select
                  value=""
                  onValueChange={v => {
                    const p = EXEMPTION_PRESETS[Number(v)]
                    if (p) setF(prev => ({ ...prev, exemption_type: p.type, exemption_basis: p.basis }))
                  }}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="wybierz z listy…" />
                  </SelectTrigger>
                  <SelectContent>
                    {EXEMPTION_PRESETS.map((p, k) => (
                      <SelectItem key={k} value={String(k)}>
                        {p.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Przepis (trafi na fakturę)</Label>
                <Input value={f.exemption_basis} onChange={e => set('exemption_basis', e.target.value)} placeholder="np. art. 113 ust. 1 ustawy o VAT" />
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Uwagi</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {projectsOn && (
            <div className="space-y-1.5">
              <Label>Projekt</Label>
              <ProjectSelect
                projects={projects}
                value={projectId || null}
                emptyLabel="Bez projektu"
                showContract
                isPickable={p => p.status !== 'settled'}
                onChange={v => {
                  const id = v ?? ''
                  setProjectId(id)
                  set('notes', notesWithProject(f.notes, projects.find(p => p.id === id) ?? null))
                }}
                onCreate={async name => {
                  try {
                    const p = (await createCompanyProject(companyId, name)) as ProjectOption
                    setProjects(prev => [p, ...prev])
                    setProjectId(p.id)
                    set('notes', notesWithProject(f.notes, p))
                    toast.success(`Utworzono projekt „${p.name}”`)
                  } catch (e) {
                    toast.error((e as Error).message)
                    throw e
                  }
                }}
              />
              <p className="text-xs text-muted-foreground">
                {projects.length === 0 ? (
                  <>
                    Brak projektów.{' '}
                    <Link href="/invoices?tab=projects" className="text-primary hover:underline">
                      Utwórz projekt
                    </Link>
                    {retentionOn ? ', żeby śledzić kaucje i zaległe płatności.' : ', żeby śledzić zaległe płatności.'}
                  </>
                ) : (
                  `Faktura trafi do projektu, a nazwa projektu do uwag.${retentionOn ? ' Kaucja liczy się wg procentu z projektu.' : ''}`
                )}
              </p>
            </div>
            )}
            <Textarea rows={4} value={f.notes} onChange={e => set('notes', e.target.value)} />
            <details
              className="rounded-md border px-3 py-2"
              open={!!(f.contract_number || f.contract_date || f.order_number || f.order_date || f.buyer_eori)}
            >
              <summary className="cursor-pointer text-sm font-medium">Umowa, zamówienie, EORI nabywcy</summary>
              <p className="mt-1 text-xs text-muted-foreground">Opcjonalnie. Trafia do KSeF (warunki transakcji) i na wydruk faktury.</p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Numer umowy</Label>
                  <Input value={f.contract_number} onChange={e => set('contract_number', e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label>Data umowy</Label>
                  <Input type="date" value={f.contract_date} onChange={e => set('contract_date', e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label>Numer zamówienia</Label>
                  <Input value={f.order_number} onChange={e => set('order_number', e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label>Data zamówienia</Label>
                  <Input type="date" value={f.order_date} onChange={e => set('order_date', e.target.value)} />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label>Numer EORI nabywcy</Label>
                  <Input value={f.buyer_eori} maxLength={17} placeholder="np. DE1234567890" onChange={e => set('buyer_eori', e.target.value.toUpperCase())} />
                </div>
              </div>
            </details>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              {isCorrection ? 'Różnica po korekcie' : isAdvance ? 'Zaliczka' : isFinal ? 'Pozostało do zapłaty' : 'Podsumowanie'}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {(isAdvance || isFinal) && (
              <div className="flex justify-between text-muted-foreground">
                <span>Wartość zamówienia brutto</span>
                <span>{formatMoney(calc.gross_total, f.currency)}</span>
              </div>
            )}
            {isFinal && chosenAdvances.length > 0 && (
              <div className="flex justify-between text-muted-foreground">
                <span>Zaliczki ({chosenAdvances.length})</span>
                <span>−{formatMoney(chosenAdvances.reduce((t, a) => t + Number(a.gross_total), 0), f.currency)}</span>
              </div>
            )}
            {special &&
              special.map(r => (
                <div key={r.rate} className="flex justify-between text-muted-foreground">
                  <span>{getVatRate(r.rate).label}</span>
                  <span>
                    {r.net.toFixed(2)} + {r.vat.toFixed(2)} = {r.gross.toFixed(2)}
                  </span>
                </div>
              ))}
            {!isCorrection && !special &&
              calc.breakdown.map(r => (
                <div key={r.rate} className="flex justify-between text-muted-foreground">
                  <span>{getVatRate(r.rate).label}</span>
                  <span>
                    {r.net.toFixed(2)} + {r.vat.toFixed(2)} = {r.gross.toFixed(2)}
                  </span>
                </div>
              ))}
            <div className="flex justify-between border-t pt-2">
              <span>Netto</span>
              <span>{formatMoney(diff.net, f.currency)}</span>
            </div>
            <div className="flex justify-between">
              <span>VAT</span>
              <span>{formatMoney(diff.vat, f.currency)}</span>
            </div>
            {rateNum && (
              <div className="flex justify-between text-muted-foreground">
                <span>ПДВ у гривнях (курс {rateNum})</span>
                <span>{formatMoney(Math.round(diff.vat * rateNum * 100) / 100)}</span>
              </div>
            )}
            <div className="flex justify-between text-base font-semibold">
              <span>
                {isCorrection ? (diff.gross < 0 ? 'Do zwrotu' : 'Do zapłaty') : isAdvance ? 'Zaliczka brutto' : isFinal ? 'Do zapłaty' : 'Brutto'}
              </span>
              <span>{formatMoney(Math.abs(diff.gross), f.currency)}</span>
            </div>
            <p className="text-xs text-muted-foreground">Słownie: {amountInWords(Math.abs(diff.gross), f.currency)}</p>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
