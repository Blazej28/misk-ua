'use client'

import { DEFAULT_VAT } from '@/lib/invoicing/home-currency'
import { COMPANY_REGISTRY_LOOKUP, TAX_ID_T, hasTaxIdLength } from '@/lib/country/ua/ids'
import { createEditGuard, handleEditConflict, type EditGuard } from '@/lib/edit-conflict'
import { useEffect, useMemo, useRef, useState } from 'react'
import { newRequestKey } from '@/lib/http/request-key'
import { watchUnsaved } from '@/lib/unsaved-work'
import { isWdtOnly, mppHint, rateReferenceDate } from '@/lib/invoicing/mpp-rate'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { T as TIRES_T } from '@/lib/przechowalnia/texts'
import { cleanInvoiceLanguage } from '@/lib/invoicing/bilingual'
import {
  calcInvoice,
  num,
  advanceBreakdown,
  correctionBreakdown,
  subtractBreakdown,
  sumBreakdown,
  type VatBreakdownRow,
} from '@/lib/invoicing/calc'
import { getVatRate, isOssRate, ossRateCode } from '@/lib/invoicing/vat'
import { ossCountry } from '@/lib/invoicing/oss'
import type { ModuleInvoice } from '@/lib/modules/invoice-source'
import { fieldId, invoiceFieldErrors, type InvoiceField } from '@/lib/invoicing/form-errors'
import type { KsefCopy } from '@/lib/invoicing/ksef-copy'
import { api, INVOICE_KIND_LABEL, type SalesInvoice, type SalesInvoiceItem } from '@/components/invoicing/api'
import { type BuyerSuggestion } from '@/components/invoicing/buyer-search'
import { useProductDepartments } from '@/components/invoicing/product-departments'
import { mergeSourceDocs, sourceDocsNote, type Offer } from '@/lib/invoicing/offers'
import { useModuleEnabled } from '@/lib/use-company-access'
import { paymentLinkPrefKey } from '@/lib/invoicing/payment-link'
import { seriesForSplitPayment } from '@/lib/invoicing/series-pick'
import { customerNotes } from '@/lib/invoicing/internal-notes'
import { MISTAKE_REASON, NIP_FIX_REASON } from '@/lib/invoicing/nip-fix'
import { dueDateByRule, ruleForBuyer } from '@/lib/invoicing/payment-terms'
import { PT_T } from '@/lib/invoicing/payment-terms-texts'
import { type ForeignTradeValues } from '@/components/invoicing/foreign-trade-panel'
import { FT_RATE_SOURCE } from '@/lib/invoicing/foreign-trade-country'
import { addDaysIso } from '@/lib/utils'
import {
  type Settings,
  type BankAccount,
  type Product,
  type Form,
  today,
  CORRECTION_PRESETS,
  type CorrectionMode,
  emptyItem,
  s,
  type ProjectOption,
  type AdvanceRow,
  type InvoiceEditorProps,
} from '@/components/invoicing/editor/invoice-editor-model'
import { isCorrectionKind } from '@/lib/invoicing/kinds'

const NO_ANSWER =
  'Serwer nie odpowiedział. Kliknij jeszcze raz: jeśli faktura już się zapisała, otworzymy ją zamiast tworzyć drugą'

/** Stan i akcje edytora faktury sprzedaży (wczytanie, pozycje, kontrahent, kursy, zapis i wystawienie). */
export function useInvoiceEditor({
  companyId,
  invoiceId,
  correctId,
  correctFromKsef,
  initialKind,
  fromAdvanceId,
  initialBuyerNip,
  fromOfferId,
  copyFromId,
  copyFromKsef,
  nipFix,
  replaceBuyer,
  fromTireChargeIds,
  fromModule,
  fromOfficeService,
}: InvoiceEditorProps) {
  const router = useRouter()
  const [loading, setLoading] = useState(true)
  // Miesiąc obsługi, za który jest faktura biura (Fakturowanie biura → „Wystaw fakturę”)
  const [serviceMonth, setServiceMonth] = useState<string | null>(null)
  const [saving, setSaving] = useState<'draft' | 'issue' | 'ksef' | 'print' | null>(null)
  const [errors, setErrors] = useState<string[]>([])
  /** Po nieudanym „Wystaw” braki stoją przy polach i znikają w trakcie wpisywania */
  const [showFieldErrors, setShowFieldErrors] = useState(false)
  /** Oferta albo WZ, z których powstaje ta faktura (wiązane z fakturą przy pierwszym zapisie) */
  const [sourceDocIds, setSourceDocIds] = useState<string[]>([])
  /** Opłaty Przechowalni opon, z których powstaje ta faktura (dostają powiązanie przy pierwszym zapisie) */
  const [tireChargeIds, setTireChargeIds] = useState<string[]>([])
  /** Rekordy modułu branżowego (np. zlecenie serwisowe), z których powstaje ta faktura */
  const [moduleIds, setModuleIds] = useState<string[]>([])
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
  // Korekta faktury pobranej z KSeF: kwoty „przed” z jej podsumowania (mogą się różnić zaokrągleniem)
  const [booked, setBooked] = useState<VatBreakdownRow[] | null>(null)
  const [paymentDays, setPaymentDays] = useState(14)
  const [nipLoading, setNipLoading] = useState(false)
  const [rateLoading, setRateLoading] = useState(false)
  const [f, setF] = useState<Form>({
    issue_date: today(),
    sale_date: today(),
    due_date: addDaysIso(today(), 14),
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
    vies_sig: '',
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
  const newItem = (): SalesInvoiceItem =>
    ossC ? { ...emptyItem(), vat_rate: ossRateCode(ossC.rates[0]) } : emptyItem()
  const setOssCountry = (code: string) => {
    const c = ossCountry(code)
    set('buyer_country', code)
    if (c) {
      const allowed = c.rates.map(r => ossRateCode(r))
      setItems(prev =>
        prev.map(it => (allowed.includes(it.vat_rate as never) ? it : { ...it, vat_rate: ossRateCode(c.rates[0]) })),
      )
    }
  }
  const toggleOss = (on: boolean) => {
    setOssMode(on)
    if (on) {
      setF(p => ({
        ...p,
        buyer_id_type: p.buyer_id_type === 'NIP' ? 'NONE' : p.buyer_id_type,
        buyer_country: ossCountry(p.buyer_country) ? p.buyer_country : '',
      }))
      const c = ossCountry(f.buyer_country)
      if (c)
        setItems(prev => prev.map(it => (isOssRate(it.vat_rate) ? it : { ...it, vat_rate: ossRateCode(c.rates[0]) })))
    } else {
      setItems(prev => prev.map(it => (isOssRate(it.vat_rate) ? { ...it, vat_rate: DEFAULT_VAT } : it)))
    }
  }
  const isCorrection = !!correctId || isCorrectionKind(existing?.kind)
  const [kind, setKind] = useState<'VAT' | 'ZAL' | 'ROZ' | 'PRO' | 'UPR'>(
    initialKind === 'ZAL' || initialKind === 'ROZ' || initialKind === 'PRO' || initialKind === 'UPR'
      ? initialKind
      : fromAdvanceId
        ? 'ROZ'
        : 'VAT',
  )
  const [advanceAmount, setAdvanceAmount] = useState('')
  const [advanceOptions, setAdvanceOptions] = useState<AdvanceRow[]>([])
  const [advanceIds, setAdvanceIds] = useState<string[]>(fromAdvanceId ? [fromAdvanceId] : [])
  const isAdvance = !isCorrection && kind === 'ZAL'
  const isFinal = !isCorrection && kind === 'ROZ'
  // Korekta faktury zaliczkowej: obok zamówienia zmienia się kwota zaliczki (stan po wcześniejszych korektach)
  const [advanceBefore, setAdvanceBefore] = useState<SalesInvoice['advance_state']>(null)
  const isAdvanceCorrection = isCorrection && !!advanceBefore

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
    () =>
      invoiceId || isCorrection || !paymentTerms.length
        ? null
        : ruleForBuyer(paymentTerms, { nip: f.buyer_nip, tax_id: f.buyer_tax_id, name: f.buyer_name }),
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
    else if (termApplied.current) setF(p => ({ ...p, due_date: addDaysIso(p.issue_date, paymentDays) }))
    termApplied.current = k
  }, [buyerTerm, f.issue_date, loading, invoiceId, isCorrection, paymentDays])

  // Serie numeracji (np. FMPP/…, OBE/…, …/MM/RRRR): podpowiedź wg ostatniej faktury dla nabywcy
  const [seriesList, setSeriesList] = useState<{ pattern: string; main: boolean; next: string; last: string | null }[]>(
    [],
  )
  const [seriesTouched, setSeriesTouched] = useState(false)
  const [seriesSuggested, setSeriesSuggested] = useState<string | null>(null)
  useEffect(() => {
    if (isCorrection || kind === 'PRO') return
    let off = false
    const t = setTimeout(() => {
      const nip = f.buyer_id_type === 'NIP' ? f.buyer_nip.replace(/\D/g, '') : ''
      api<{
        series: { pattern: string; main: boolean; next: string; last: string | null }[]
        suggested: string | null
      }>(
        `/api/invoicing/numbering?company_id=${companyId}&issue_date=${f.issue_date}${hasTaxIdLength(nip) ? `&buyer_nip=${nip}` : ''}`,
      )
        .then(r => {
          if (off) return
          setSeriesList(r.series)
          setSeriesSuggested(r.suggested)
        })
        .catch(() => {})
    }, 400)
    return () => {
      off = true
      clearTimeout(t)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, f.buyer_nip, f.buyer_id_type, f.issue_date, isCorrection, kind])
  // Seria FMPP/… tylko z „Mechanizm podzielonej płatności”, bez MPP zwykła seria VAT (np. …/MM/RRRR)
  useEffect(() => {
    if (seriesTouched || invoiceId || !seriesList.length) return
    const pick = seriesForSplitPayment(seriesList, seriesSuggested, f.split_payment)
    setF(p => (p.number_pattern === (pick?.pattern ?? '') ? p : { ...p, number_pattern: pick?.pattern ?? '' }))
  }, [seriesList, seriesSuggested, f.split_payment, seriesTouched, invoiceId])
  const setSplitPayment = (on: boolean) =>
    setF(p => {
      if (isCorrection || kind === 'PRO' || existing?.number || !seriesList.length) return { ...p, split_payment: on }
      const current = p.number_pattern || seriesList.find(x => x.main)?.pattern || null
      const pick = seriesForSplitPayment(seriesList, current, on)
      return { ...p, split_payment: on, number_pattern: pick?.pattern ?? p.number_pattern }
    })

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
          vies_sig: '',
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

        const loadKsefOriginal = (ref: string, except?: string) =>
          api<{
            invoice: SalesInvoice
            items: SalesInvoiceItem[]
            corrections?: undefined
            booked: VatBreakdownRow[]
            last_correction: { number: string | null } | null
          }>(
            `/api/invoicing/invoices/ksef-correction?company_id=${encodeURIComponent(companyId)}&ref=${encodeURIComponent(ref)}${except ? `&except=${except}` : ''}`,
          )

        if (invoiceId) {
          const r = await api<{ invoice: SalesInvoice; items: SalesInvoiceItem[] }>(
            `/api/invoicing/invoices/${invoiceId}`,
          )
          if (off) return
          editGuard.current = createEditGuard('sales_invoices', invoiceId)
          setExisting(r.invoice)
          setProjectId(r.invoice.project_id ?? '')
          if (
            r.invoice.kind === 'ZAL' ||
            r.invoice.kind === 'ROZ' ||
            r.invoice.kind === 'PRO' ||
            r.invoice.kind === 'UPR'
          )
            setKind(r.invoice.kind)
          setAdvanceAmount(s(r.invoice.advance_amount))
          setAdvanceIds((r.invoice.advance_invoices ?? []).map(a => a.id))
          setAdvanceBefore(r.invoice.kind === 'KOR_ZAL' ? (r.invoice.advance_state ?? null) : null)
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
          const after = r.items
            .filter(i => !i.is_before)
            .map(i => ({ ...i, quantity: s(i.quantity), unit_price: s(i.unit_price), discount_pct: s(i.discount_pct) }))
          setItems(after.length ? after : [emptyItem()])
          setBefore(r.items.filter(i => i.is_before))
          if (r.invoice.corrected_invoice_id) {
            const o = await api<{ invoice: SalesInvoice }>(`/api/invoicing/invoices/${r.invoice.corrected_invoice_id}`)
            if (!off) setOriginal(o.invoice)
          } else if (isCorrectionKind(r.invoice.kind) && r.invoice.corrected_ksef_number) {
            const o = await loadKsefOriginal(r.invoice.corrected_ksef_number, invoiceId)
            if (off) return
            setOriginal(o.invoice)
            setBooked(o.booked)
          }
        } else if (correctId) {
          const fromKsef = correctFromKsef ? await loadKsefOriginal(correctId) : null
          const o: {
            invoice: SalesInvoice
            items: SalesInvoiceItem[]
            corrections?: { id: string; number: string | null; status: string }[]
          } = fromKsef ?? (await api(`/api/invoicing/invoices/${correctId}`))
          if (off) return
          setOriginal(o.invoice)
          // Kolejna korekta: stan „przed” to stan po ostatniej wystawionej korekcie, nie pierwotna faktura
          let baseItems = o.items
          if (fromKsef) {
            setBooked(fromKsef.booked)
            if (fromKsef.last_correction)
              setBaseNote(`Stan „przed” uwzględnia wcześniejszą korektę ${fromKsef.last_correction.number ?? ''}.`)
          }
          const lastKor = [...(o.corrections ?? [])].reverse().find(c => c.status === 'issued')
          if (lastKor) {
            const k = await api<{ items: SalesInvoiceItem[] }>(`/api/invoicing/invoices/${lastKor.id}`)
            if (off) return
            baseItems = k.items
            setBaseNote(`Stan „przed” uwzględnia wcześniejszą korektę ${lastKor.number ?? ''}.`)
          }
          if (o.invoice.kind === 'ZAL' && o.invoice.advance_state) {
            setAdvanceBefore(o.invoice.advance_state)
            setAdvanceAmount(nipFix ? '0' : s(o.invoice.advance_state.gross))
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
            orig.map(i => ({
              ...i,
              id: undefined,
              is_before: false,
              quantity: nipFix ? '0' : s(i.quantity),
              unit_price: s(i.unit_price),
              discount_pct: s(i.discount_pct),
            })),
          )
          if (nipFix) setF(p => ({ ...p, correction_reason: NIP_FIX_REASON, correction_type: 'amount' }))
        } else {
          if (fromAdvanceId) {
            // Faktura końcowa do zaliczki: nabywca i pozycje zamówienia z faktury zaliczkowej
            const a = await api<{ invoice: SalesInvoice; items: SalesInvoiceItem[] }>(
              `/api/invoicing/invoices/${fromAdvanceId}`,
            )
            if (off) return
            setProjectId(a.invoice.project_id ?? '')
            setF(p => ({ ...p, ...fromInvoice(a.invoice), sale_date: today() }))
            const orderItems = a.items.filter(i => !i.is_before)
            if (orderItems.length)
              setItems(
                orderItems.map(i => ({
                  ...i,
                  id: undefined,
                  quantity: s(i.quantity),
                  unit_price: s(i.unit_price),
                  discount_pct: s(i.discount_pct),
                })),
              )
          }
          // „Wystaw ponownie”: kopia faktury jako nowy szkic (nowy numer i dzisiejsze daty, bez KSeF i wpłat)
          let copied: SalesInvoice | null = null
          let copyDays: number | null = null
          if (copyFromId && !fromAdvanceId) {
            const c = copyFromKsef
              ? await api<{ copy: KsefCopy & { project_id: string | null } }>(
                  `/api/invoicing/invoices/ksef-copy/${copyFromId}`,
                ).then(r => {
                  const { items: its, ...inv } = r.copy
                  return {
                    invoice: {
                      ...inv,
                      bank_account_id: null,
                      doc_language: 'pl',
                      exchange_rate: null,
                      exchange_rate_date: null,
                      exchange_rate_table: null,
                    } as unknown as SalesInvoice,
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
                    notes: [
                      customerNotes(c.invoice.notes),
                      `Faktura wystawiona w miejsce faktury ${c.invoice.number ?? ''} z błędnym NIP nabywcy (skorygowanej do zera).`,
                    ]
                      .filter(Boolean)
                      .join('\n'),
                  }
                : {}),
            }))
            const its = c.items.filter(i => !i.is_before)
            if (its.length)
              setItems(
                its.map(i => ({
                  ...i,
                  id: undefined,
                  is_before: false,
                  quantity: s(i.quantity),
                  unit_price: s(i.unit_price),
                  discount_pct: s(i.discount_pct),
                })),
              )
          }
          let offerNote = ''
          let keepCalcFrom = false
          if (fromOfferId && !fromAdvanceId && !copied) {
            // Faktura z oferty albo z WZ (jednej lub kilku): nabywca, pozycje (ceny netto) i projekt
            const ids = fromOfferId.split(',').filter(Boolean)
            const docs = (await Promise.all(ids.map(id => api<{ offer: Offer }>(`/api/invoicing/offers/${id}`)))).map(
              r => r.offer,
            )
            if (off) return
            const merged = mergeSourceDocs(docs)
            if (merged.error) toast.error(merged.error)
            if (merged.alreadyInvoiced.length)
              toast.warning(`За цими документами вже виставлено рахунок: ${merged.alreadyInvoiced.join(', ')}`)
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
            }>(
              `/api/przechowalnia/charges/prefill?company_id=${companyId}&ids=${encodeURIComponent(fromTireChargeIds)}`,
            )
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
            if (t.items.length)
              setItems(
                t.items.map(i => ({
                  ...emptyItem(),
                  name: i.name,
                  unit: i.unit,
                  quantity: i.quantity,
                  unit_price: i.unit_price,
                  vat_rate: i.vat_rate,
                })),
              )
            setTireChargeIds(t.charge_ids)
            keepCalcFrom = true
          }
          if (fromModule && !fromOfferId && !fromAdvanceId && !copied) {
            // Faktura z modułu branżowego: nabywca, pozycje i uwagi z /api/moduly/faktura
            const m = await api<ModuleInvoice>(
              `/api/moduly/faktura?company_id=${companyId}&modul=${fromModule.source}&ids=${encodeURIComponent(fromModule.ids)}`,
            )
            if (off) return
            if (m.already_invoiced)
              toast.warning('Część wybranych pozycji jest już na fakturze. Pominęliśmy je w powiązaniu z tą fakturą.')
            if (m.paid_on)
              toast.info(`Klient już zapłacił (${m.paid_on.split('-').reverse().join('.')})`, {
                description:
                  'Wybierz sposób zapłaty, np. gotówka albo karta. Przy przelewie oznacz wystawioną fakturę jako zapłaconą.',
              })
            const hasNip = hasTaxIdLength(m.buyer.nip)
            setF(p => ({
              ...p,
              calc_from: m.calc_from,
              buyer_id_type: hasNip ? 'NIP' : 'NONE',
              buyer_nip: hasNip ? m.buyer.nip : '',
              buyer_name: m.buyer.name,
              buyer_address: m.buyer.address,
              buyer_postal_code: m.buyer.postal_code,
              buyer_city: m.buyer.city,
              buyer_email: m.buyer.email,
            }))
            if (m.items.length)
              setItems(
                m.items.map(i => ({
                  ...emptyItem(),
                  name: i.name,
                  unit: i.unit,
                  quantity: String(i.quantity),
                  unit_price: String(i.unit_price),
                  vat_rate: i.vat_rate,
                })),
              )
            setModuleIds(m.ids)
            if (m.project_id) setProjectId(m.project_id)
            // Termin z umowy (najem); miniony zostawiamy domyślny, bo faktura nie może być od razu po terminie
            if (m.due_date) {
              const d = Math.round((Date.parse(m.due_date) - Date.parse(today())) / 86_400_000)
              if (d >= 0) copyDays = d
            }
            offerNote = m.notes
            keepCalcFrom = true
          }
          if (fromOfficeService && !fromOfferId && !fromAdvanceId && !copied && !fromTireChargeIds) {
            // Fakturowanie biura → „Wystaw fakturę”: usługi księgowe za miesiąc (dokumenty × stawka, czas pracy)
            const q = new URLSearchParams({ office: companyId, client: fromOfficeService.clientId })
            if (fromOfficeService.month) q.set('month', fromOfficeService.month)
            const d = await api<{
              month: string
              price_mode: 'net' | 'gross'
              items: { name: string; unit: string; quantity: string; unit_price: string; vat_rate: string }[]
            }>(`/api/office/invoicing/draft?${q}`)
            if (off) return
            // Tryb cen z cennika klienta, nie z ustawień firmy: „ceny brutto” zrobiłyby z 990 netto 990 brutto (BIL-03)
            setF(p => ({ ...p, calc_from: d.price_mode }))
            keepCalcFrom = true
            setServiceMonth(d.month)
            if (d.items.length)
              setItems(
                d.items.map(i => ({
                  ...emptyItem(),
                  name: i.name,
                  unit: i.unit,
                  quantity: i.quantity,
                  unit_price: i.unit_price,
                  vat_rate: i.vat_rate,
                })),
              )
          }
          const days = copyDays ?? st.settings.default_payment_days
          setPaymentDays(days)
          if (copied) {
            setF(p => ({
              ...p,
              due_date: addDaysIso(p.issue_date, days),
              bank_account_id: p.bank_account_id || def?.id || '',
            }))
            return
          }
          setF(p => ({
            ...p,
            due_date: addDaysIso(p.issue_date, days),
            payment_method: st.settings.default_payment_method,
            // Ostatnio wpisane miejsce (z poprzedniej faktury), potem domyślne z ustawień, potem miasto firmy
            place_of_issue: st.last_place_of_issue || st.settings.default_place_of_issue || st.company?.city || '',
            calc_from: fromAdvanceId || offerNote || keepCalcFrom ? p.calc_from : st.settings.default_calc_from,
            notes: fromAdvanceId ? p.notes : [st.settings.default_notes ?? '', offerNote].filter(Boolean).join('\n'),
            doc_language: fromAdvanceId ? p.doc_language : cleanInvoiceLanguage(st.settings.invoice_language),
            bank_account_id: fromAdvanceId && p.bank_account_id ? p.bank_account_id : (def?.id ?? ''),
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
  }, [
    companyId,
    invoiceId,
    correctId,
    fromAdvanceId,
    fromOfferId,
    copyFromId,
    copyFromKsef,
    nipFix,
    replaceBuyer,
    fromTireChargeIds,
    fromModule?.source,
    fromModule?.ids,
    fromOfficeService?.clientId,
    fromOfficeService?.month,
  ])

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
  // podpowiedź MPP przy fakturze dla firmy powyżej 15 000 zł brutto
  const mppWarning = isCorrection
    ? null
    : mppHint({
        gross: calc.gross_total,
        currency: f.currency,
        rate: rateNum,
        buyerIdType: f.buyer_id_type,
        buyerNip: f.buyer_nip,
        splitPayment: f.split_payment,
      })

  // Zaliczkowa: zaliczka rozłożona na stawki; końcowa: zamówienie minus wybrane zaliczki
  const chosenAdvances = advanceOptions.filter(a => advanceIds.includes(a.id))
  const advanceNum = parseFloat(advanceAmount.replace(',', '.')) || 0
  const special: VatBreakdownRow[] | null = booked
    ? correctionBreakdown(calc.breakdown, calcBefore.breakdown, booked, !!rateNum)
    : isAdvanceCorrection
      ? subtractBreakdown(
          advanceBreakdown(calc.breakdown, advanceNum, rateNum),
          advanceBefore!.breakdown as VatBreakdownRow[],
          !!rateNum,
        )
      : isAdvance
        ? advanceBreakdown(calc.breakdown, advanceNum, rateNum)
        : isFinal
          ? subtractBreakdown(
              calc.breakdown,
              chosenAdvances.flatMap(a => a.vat_breakdown as VatBreakdownRow[]),
              !!rateNum,
            )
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
  const resetItems = () => {
    if (advanceBefore) setAdvanceAmount(s(advanceBefore.gross))
    setItems(
      before.map(b => ({
        ...b,
        id: undefined,
        is_before: false,
        quantity: s(b.quantity),
        unit_price: s(b.unit_price),
        discount_pct: s(b.discount_pct),
      })),
    )
  }
  const zeroAll = () => {
    if (advanceBefore) setAdvanceAmount('0')
    setItems(
      before.map(b => ({
        ...b,
        id: undefined,
        is_before: false,
        quantity: '0',
        unit_price: s(b.unit_price),
        discount_pct: s(b.discount_pct),
      })),
    )
  }
  const applyPreset = (p: (typeof CORRECTION_PRESETS)[number]) => {
    setF(prev => ({ ...prev, correction_reason: p.reason, correction_type: p.type }))
    if (p.zero) zeroAll()
    // Po „Do zera” inna przyczyna zaczyna od pozycji sprzed korekty (setItems bez niej zostawiałby same zera)
    else if (correctionMode === 'zero') resetItems()
  }

  const correctionMode: CorrectionMode =
    f.correction_type === 'non_amount'
      ? 'data'
      : items.length && items.every(i => !num(i.quantity)) && before.some(b => num(b.quantity))
        ? 'zero'
        : 'amount'
  const setCorrectionMode = (m: CorrectionMode) => {
    if (m === correctionMode) return
    // Wyjście z „Do zera” i korekta danych zaczynają od pozycji sprzed korekty
    if (m === 'zero') zeroAll()
    else if (m === 'data' || correctionMode === 'zero') resetItems()
    setF(p => {
      const auto = CORRECTION_PRESETS.some(x => x.reason === p.correction_reason)
      return {
        ...p,
        correction_type: m === 'data' ? 'non_amount' : 'amount',
        correction_reason:
          m === 'zero' && (auto || !p.correction_reason.trim()) ? MISTAKE_REASON : auto ? '' : p.correction_reason,
      }
    })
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

  // kurs sprzed dnia obowiązku podatkowego albo sprzed wystawienia, gdy faktura wyprzedza dostawę
  // (art. 31a ust. 2); przy WDT obowiązek z wystawieniem faktury, najpóźniej 15. dnia następnego miesiąca
  const rateDateFor = (d: { issue_date: string; sale_date: string }) =>
    rateReferenceDate({
      issueDate: d.issue_date,
      saleDate: d.sale_date,
      wdt: isWdtOnly(items.filter(i => i.name || Number(i.unit_price)).map(i => getVatRate(i.vat_rate).group)),
    })

  const fetchRate = async (currency = f.currency, date = rateDateFor(f)) => {
    if (currency === 'UAH') return
    setRateLoading(true)
    try {
      const r = await api<{ rate: number; date: string; table: string }>(
        `/api/invoicing/exchange-rate?currency=${currency}&date=${date}`,
      )
      setF(p => ({
        ...p,
        exchange_rate: String(r.rate),
        exchange_rate_date: r.date,
        exchange_rate_table: r.table,
        exchange_rate_source: FT_RATE_SOURCE.code,
      }))
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setRateLoading(false)
    }
  }

  // po zmianie daty sprzedaży / wystawienia (przez użytkownika) kurs НБУ pobiera się ponownie –
  // kurs ma być z dnia operacji. Korekta zostaje przy kursie faktury pierwotnej.
  const refreshRateForDate = (next: { issue_date?: string; sale_date?: string }) => {
    if (isCorrection || f.currency === 'UAH' || f.exchange_rate_source !== FT_RATE_SOURCE.code) return
    const issue = next.issue_date ?? f.issue_date
    if (!/^\d{4}-\d{2}-\d{2}$/.test(issue)) return
    const date = rateDateFor({ issue_date: issue, sale_date: next.sale_date ?? f.sale_date })
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return
    void fetchRate(f.currency, date)
  }

  // Sprzedaż zagraniczna: potwierdzenie klasyfikacji (księgowa) i prośba o nie (pozostali)
  const [classConfirm, setClassConfirm] = useState(false)
  const requestRef = useRef(false)
  const productKinds = useMemo(
    () => new Map(products.map(p => [p.id, String((p as { kind?: string }).kind ?? '')])),
    [products],
  )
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
    vies_sig: f.vies_sig,
  }
  const requestClassification = async () => {
    requestRef.current = true
    try {
      await submit(false)
    } finally {
      requestRef.current = false
    }
  }

  // Jeden klucz na otwarty formularz: ponowienie po zerwanym połączeniu oddaje tę samą fakturę zamiast drugiej
  const requestKey = useRef(newRequestKey())
  const similarOk = useRef(false)

  // Zmiana firmy u góry otwiera pusty formularz drugiej firmy, więc najpierw pytamy o niezapisane dane
  const savedRef = useRef(false)
  const content = JSON.stringify([
    f.buyer_nip,
    f.buyer_tax_id,
    f.buyer_name,
    f.notes,
    items.map(i => [i.name, i.quantity, i.unit_price, i.vat_rate]),
  ])
  const contentRef = useRef(content)
  contentRef.current = content
  useEffect(() => {
    if (loading) return
    const start = contentRef.current
    savedRef.current = false
    return watchUnsaved(
      () => !savedRef.current && contentRef.current !== start,
      'Masz niezapisaną fakturę tej firmy. Po zmianie firmy wpisane dane przepadną.\n\nZmienić firmę?',
    )
  }, [loading])

  const submit = async (issue: boolean, sendKsef = false, print = false, samePeriodOk = false, vatOk = false) => {
    if (sendKsef && !window.confirm('Wystawić korektę i od razu wysłać ją do KSeF? Po przyjęciu ma moc prawną.')) return
    if (issue && !isCorrection) {
      const missing = invoiceFieldErrors(f, items)
      setShowFieldErrors(missing.length > 0)
      if (missing.length) {
        setErrors([])
        toast.error('Uzupełnij pola zaznaczone na czerwono')
        requestAnimationFrame(() => document.getElementById(fieldId(missing[0][0]))?.focus())
        return
      }
    }
    setSaving(sendKsef ? 'ksef' : print ? 'print' : issue ? 'issue' : 'draft')
    setErrors([])
    const body = {
      ...f,
      company_id: companyId,
      kind: isCorrection ? 'KOR' : kind,
      advance_amount: isAdvance || isAdvanceCorrection ? advanceAmount.replace(',', '.') : null,
      advance_invoice_ids: isFinal ? advanceIds : [],
      corrected_invoice_id: (correctFromKsef ? null : correctId) ?? existing?.corrected_invoice_id ?? null,
      corrected_ksef_number:
        isCorrection && correctFromKsef ? (original?.ksef_number ?? null) : (existing?.corrected_ksef_number ?? null),
      exchange_rate: rateNum,
      classification_confirm: classConfirm,
      vat_confirm: vatOk,
      classification_request: requestRef.current,
      project_id: projectId || null,
      items: [...items, ...(isCorrection ? before.map(b => ({ ...b, is_before: true })) : [])],
      // Oferta / WZ, z których powstaje faktura: serwer wiąże je z fakturą przed wystawieniem
      ...(!invoiceId && sourceDocIds.length ? { source_doc_ids: sourceDocIds } : {}),
      ...(!invoiceId && tireChargeIds.length ? { tire_charge_ids: tireChargeIds } : {}),
      ...(!invoiceId && fromModule && moduleIds.length
        ? { module_source: { source: fromModule.source, ids: moduleIds } }
        : {}),
      // Faktura biura za obsługę: który miesiąc rozlicza (serwer pilnuje drugiej faktury za ten sam okres)
      ...(!invoiceId && serviceMonth && fromOfficeService
        ? { office_service: { client_id: fromOfficeService.clientId, month: serviceMonth, confirm: samePeriodOk } }
        : {}),
      issue,
      ...(!invoiceId ? { request_key: requestKey.current, similar_confirm: similarOk.current } : {}),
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
      savedRef.current = true
      toast.success(
        r.number
          ? photoDraft
            ? `Zatwierdzono – faktura ${r.number} jest w Sprzedaży`
            : `Wystawiono ${isCorrection ? 'korektę' : 'fakturę'} ${r.number}`
          : 'Zapisano szkic',
      )
      if (sendKsef && r.number) {
        try {
          const k = await api<{ results: { status: string; message?: string; ksef_number?: string }[] }>(
            '/api/invoicing/ksef/send',
            {
              method: 'POST',
              body: JSON.stringify({ company_id: companyId, invoice_ids: [r.id] }),
            },
          )
          const res = k.results[0]
          if (res?.status === 'accepted') toast.success(`Korekta przyjęta w KSeF: ${res.ksef_number}`)
          else if (res?.status === 'processing') toast.info('Wysłano do KSeF. Status odświeży się sam.')
          else
            toast.error(
              res?.message ?? 'Korekta wystawiona, ale nie udało się wysłać do KSeF. Spróbuj ponownie z podglądu.',
            )
        } catch (e) {
          toast.error(`Korekta wystawiona, ale wysyłka do KSeF nie powiodła się: ${(e as Error).message}`)
        }
      }
      // „Wystaw i drukuj”: podgląd faktury sam otwiera systemowe okno drukowania (wybór drukarki, też sieciowej)
      router.push(`/invoices/sales/${r.id}${print && r.number ? '?akcja=druk' : ''}`)
    } catch (e) {
      const err = e as Error & {
        data?: {
          errors?: string[]
          id?: string
          issued?: boolean
          service_period_conflict?: boolean
          vat_confirmation?: boolean
          similar_invoice?: boolean
        }
      }
      if (err.data?.service_period_conflict) {
        if (window.confirm(`${err.message}\n\nCzy to osobna usługa i zapisać drugą fakturę za ten okres?`))
          return void (await submit(issue, sendKsef, print, true, vatOk))
        setErrors([err.message])
        return
      }
      if (err.data?.similar_invoice) {
        if (window.confirm(`${err.message}\n\nCzy to osobna sprzedaż i wystawić jeszcze jedną fakturę?`)) {
          similarOk.current = true
          return void (await submit(issue, sendKsef, print, samePeriodOk, vatOk))
        }
        setErrors([err.message])
        return
      }
      // Firma zwolniona z VAT wystawia fakturę z podatkiem: tylko po świadomym potwierdzeniu
      if (err.data?.vat_confirmation) {
        if (window.confirm(`${err.message}\n\nWystawić fakturę z podatkiem VAT?`))
          return void (await submit(issue, sendKsef, print, samePeriodOk, true))
        setErrors([err.message])
        return
      }
      if (
        handleEditConflict(e, {
          guard: editGuard.current ?? undefined,
          onForce: () => void submit(issue, sendKsef, print, samePeriodOk, vatOk),
        })
      )
        return
      // Brak odpowiedzi serwera: faktura mogła się zapisać, a ponowne kliknięcie odda tę samą
      const text = !invoiceId && e instanceof TypeError ? NO_ANSWER : err.message
      setErrors(err.data?.errors ?? [text])
      toast.error(text)
      // Szkic zapisany, ale nie wystawiony: przejdź do edycji, żeby nie dublować
      if (!invoiceId && err.data?.id) {
        savedRef.current = true
        router.replace(`/invoices/sales/${err.data.id}${err.data.issued ? '' : '/edit'}`)
      }
    } finally {
      setSaving(null)
    }
  }

  // Faktura OSS wczytana do edycji, korekty lub kopii: włącz tryb OSS
  useEffect(() => {
    if (!loading && items.some(i => isOssRate(i.vat_rate))) setOssMode(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading])

  const issued = existing?.status === 'issued'
  const fieldErrors: Partial<Record<InvoiceField, string>> = showFieldErrors
    ? Object.fromEntries(invoiceFieldErrors(f, items))
    : {}

  // Rachunek dodany w drugiej karcie pojawia się w formularzu po powrocie do niego
  const noAccounts = !loading && accounts.length === 0
  useEffect(() => {
    if (!noAccounts) return
    const reload = () => {
      api<{ bank_accounts: BankAccount[] }>(`/api/invoicing/settings?company_id=${companyId}`)
        .then(st => {
          const list = st.bank_accounts.filter(a => (a as { kind?: string }).kind !== 'vat')
          if (!list.length) return
          setAccounts(list)
          setF(p => ({ ...p, bank_account_id: p.bank_account_id || (list.find(a => a.is_default) ?? list[0]).id }))
        })
        .catch(() => undefined)
    }
    window.addEventListener('focus', reload)
    return () => window.removeEventListener('focus', reload)
  }, [noAccounts, companyId])
  // Szkic faktury sprzedaży ze zdjęcia (wystawionej w innym programie): „Wystaw” = zatwierdzenie do Sprzedaży, bez KSeF
  const photoDraft =
    !issued && (existing as { source_protocol?: { kind?: string } | null } | null)?.source_protocol?.kind === 'photo'
  const missingBasis = usesZw && !f.exemption_basis.trim()
  const title = isCorrection
    ? invoiceId
      ? `Korekta ${existing?.number ?? '(szkic)'}`
      : `Korekta faktury ${original?.number ?? ''}`
    : invoiceId
      ? `${INVOICE_KIND_LABEL[kind] ?? 'Faktura'} ${existing?.number ?? '(szkic)'}`
      : kind === 'VAT'
        ? 'Nowa faktura'
        : `Nowa ${INVOICE_KIND_LABEL[kind].toLowerCase()}`

  return {
    mppWarning,
    refreshRateForDate,
    companyId,
    invoiceId,
    correctId,
    initialKind,
    fromAdvanceId,
    initialBuyerNip,
    fromOfferId,
    copyFromId,
    copyFromKsef,
    nipFix,
    replaceBuyer,
    fromTireChargeIds,
    fromOfficeService,
    router,
    loading,
    setLoading,
    saving,
    setSaving,
    errors,
    fieldErrors,
    setErrors,
    sourceDocIds,
    setSourceDocIds,
    tireChargeIds,
    setTireChargeIds,
    accounts,
    setAccounts,
    products,
    setProducts,
    projects,
    setProjects,
    projectId,
    setProjectId,
    projectsOn,
    retentionOn,
    departments,
    existing,
    setExisting,
    editGuard,
    original,
    setOriginal,
    items,
    setItems,
    before,
    setBefore,
    baseNote,
    setBaseNote,
    advanceBefore,
    isAdvanceCorrection,
    paymentDays,
    setPaymentDays,
    nipLoading,
    setNipLoading,
    rateLoading,
    setRateLoading,
    f,
    setF,
    set,
    setPaymentLink,
    ossMode,
    setOssMode,
    ossC,
    newItem,
    setOssCountry,
    toggleOss,
    isCorrection,
    // Ceny „przed” są zapisane tak jak na fakturze z KSeF, więc netto/brutto nie zmienia się w korekcie
    lockCalcFrom: !!booked,
    kind,
    setKind,
    advanceAmount,
    setAdvanceAmount,
    advanceOptions,
    setAdvanceOptions,
    advanceIds,
    setAdvanceIds,
    isAdvance,
    isFinal,
    paymentTerms,
    setPaymentTerms,
    buyerTerm,
    buyerTermDesc,
    termApplied,
    seriesList,
    setSeriesList,
    seriesTouched,
    setSeriesTouched,
    seriesSuggested,
    setSeriesSuggested,
    setSplitPayment,
    rateNum,
    calc,
    calcBefore,
    diff,
    usesZw,
    chosenAdvances,
    special,
    updateItem,
    resetItems,
    zeroAll,
    applyPreset,
    correctionMode,
    setCorrectionMode,
    pickProduct,
    pickBuyer,
    prefilledNip,
    lookupNip,
    fetchRate,
    classConfirm,
    setClassConfirm,
    requestRef,
    productKinds,
    ftValues,
    requestClassification,
    submit,
    issued,
    photoDraft,
    missingBasis,
    title,
  }
}

export type InvoiceEditorState = ReturnType<typeof useInvoiceEditor>
