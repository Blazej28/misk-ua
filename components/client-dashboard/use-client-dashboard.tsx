'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type SetStateAction } from 'react'
import { useApp } from '@/lib/context'
import { useAuth } from '@/lib/auth'
import { currentMonth } from '@/lib/months'
import { readWorkMonth, saveWorkMonth } from '@/lib/work-month'
import { createLatestLoader, forKey, type Loaded } from '@/lib/client/latest-request'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { moduleOn, useCompanyAccess } from '@/lib/use-company-access'
import { displayCompanyName } from '@/lib/company/display-name'
import { isSwitchingViewMode } from '@/lib/view-mode'
import {
  type DueRow,
  type MonthSummary,
  type TaxGroup,
  TAX_GROUPS,
  DONE_ITEM,
  left,
} from '@/components/client-dashboard/client-dashboard-model'

/** Stan i akcje pulpitu klienta (miesiąc, podsumowanie, podatki do zapłaty, potwierdzenia). */
export function useClientDashboard() {
  const { activeCompany, viewMode, setViewMode } = useApp()
  const thisMonth = useMemo(() => currentMonth(), [])
  const [month, setMonthState] = useState(thisMonth)
  // Wspólny miesiąc pracy (lib/work-month.ts): wybór zapamiętany w karcie, ten sam w Fakturach i Zakupach
  const setMonth = useCallback((value: SetStateAction<string>) => {
    setMonthState(prev => {
      const next = typeof value === 'function' ? value(prev) : value
      saveWorkMonth(next)
      return next
    })
  }, [])
  useEffect(() => {
    const saved = readWorkMonth()
    if (saved && saved !== thisMonth) setMonthState(saved)
  }, [thisMonth])
  const [confirming, setConfirming] = useState(false)
  const [paying, setPaying] = useState<string | null>(null)
  const [openPaymentModal, setOpenPaymentModal] = useState<TaxGroup | null>(null)
  const [copiedField, setCopiedField] = useState<string | null>(null)
  // Rozwinięty kafelek liczb miesiąca (Sprzedaż / Zakupy / VAT): lista faktur pod kafelkami
  const [openTile, setOpenTile] = useState<'sales' | 'purchases' | 'vat' | 'tax' | null>(null)
  const toggleTile = (t: 'sales' | 'purchases' | 'vat' | 'tax') => setOpenTile(cur => (cur === t ? null : t))
  // Lista sprzedaży / zakupów jest pod ciemnym nagłówkiem: po otwarciu przewiń do niej
  useEffect(() => {
    if (openTile !== 'sales' && openTile !== 'purchases') return
    const id = window.setTimeout(
      () => document.getElementById('lista-faktur-miesiaca')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }),
      50,
    )
    return () => window.clearTimeout(id)
  }, [openTile])

  const companyId = activeCompany?.id
  const router = useRouter()
  // Sekcje pulpitu tylko dla obszarów, do których osoba ma dostęp (np. rola Kadry nie widzi finansów)
  const access = useCompanyAccess(companyId)
  const { currentUser } = useAuth()
  const view = access?.view ?? {
    accounting: false,
    invoices: false,
    documents: false,
    finance: false,
    hr: false,
    bank: false,
    team: false,
  }
  const canAccounting = view.accounting
  const hrOn = moduleOn(access, 'hr')

  // Dane należą do pary firma + miesiąc: po przełączeniu nie widać poprzednich, a spóźniona odpowiedź przepada (UX-03)
  const key = companyId && canAccounting ? `${companyId}|${month}` : null
  const shownKey = useRef(key)
  shownKey.current = key
  const [loaded, setLoaded] = useState<Loaded<MonthSummary> | null>(null)
  const [pending, setPending] = useState<string | null>(null)
  const loader = useMemo(
    () =>
      createLatestLoader<MonthSummary>(async (k, signal) => {
        const [id, m] = k.split('|')
        const res = await fetch(`/api/client/month-summary?company_id=${encodeURIComponent(id)}&month=${m}`, {
          cache: 'no-store',
          signal,
        })
        const json = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(json.error || `Błąd ${res.status}`)
        return json as MonthSummary
      }, setLoaded),
    [],
  )
  const load = useCallback(async () => {
    if (!key) return
    setPending(key)
    if (await loader.load(key)) setPending(null)
  }, [key, loader])
  /** Po zapisie: odśwież, ale tylko gdy na ekranie jest nadal ta sama firma i miesiąc. */
  const reload = (savedFor: string | null) => {
    if (savedFor === shownKey.current) void load()
  }
  const current = forKey(loaded, key)
  const data = current?.data ?? null
  const error = current?.error ?? null
  const loading = !!key && (!current || pending === key)
  useEffect(() => () => loader.cancel(), [loader])
  // Okno „Jak zapłacić” dotyczy firmy i miesiąca, z których je otwarto
  useEffect(() => setOpenPaymentModal(null), [key])

  useEffect(() => {
    load()
  }, [load])

  // Rola bez księgowości, ale z Kadrami (np. Kadry): pulpitem są Kadry
  useEffect(() => {
    if (access && !access.view.accounting && access.view.hr && moduleOn(access, 'hr')) router.replace('/hr')
    // Pracownik widzi tylko swoje dokumenty: pulpitem jest „Moje dokumenty”
    else if (access?.ownOnly) router.replace('/client/documents')
  }, [access, router])

  // Panel klienta otwarty w trybie księgowej (np. zapamiętany tryb z innego konta na tym telefonie):
  // ten adres to zawsze widok klienta, więc przełączamy tryb sam, bez ekranu „Przełącz na widok klienta”.
  // Bez zapisu: wejście tu z linku nie może sprawić, że księgowa po następnym logowaniu dostanie Panel klienta (BUG-003).
  // Wyjątek: właśnie wybrano „Tryb księgowej” w przełączniku i trwa przejście na Panel księgowej.
  useEffect(() => {
    if (viewMode === 'accountant' && !isSwitchingViewMode('accountant')) setViewMode('client', { persist: false })
  }, [viewMode, setViewMode])

  const items = data?.items ?? []
  const checklist = data?.checklist ?? null
  const openItems = items.filter(i => !DONE_ITEM.has(i.status))
  const isCurrent = month === thisMonth

  const taxes = TAX_GROUPS.map(g => {
    const rows = (data?.taxes ?? []).filter(t => g.types.includes(t.tax_type))
    const amount = rows.reduce((s, r) => s + (Number(r.amount) || 0), 0)
    const paidAmount = rows.reduce((s, r) => s + (Number(r.paid_amount) || 0), 0)
    const due = rows.map(r => r.due_date).sort()[0] ?? null
    const paid = rows.length > 0 && rows.every(r => r.status === 'paid')
    const overdue = rows.some(r => r.status === 'overdue')
    const partial = !paid && paidAmount > 0.005
    const account = rows.find(r => r.account_number)?.account_number ?? null
    return { ...g, rows, amount, paidAmount, due, paid, partial, overdue, account, set: rows.length > 0 }
  })
  const modalTax = taxes.find(t => t.key === openPaymentModal)
  const dueRows = data?.due ?? []
  const estRows = data?.estimates ?? []
  const dueTotal = Math.round(dueRows.reduce((s, r) => s + left(r), 0) * 100) / 100

  const confirmComplete = async () => {
    const savedFor = key
    setConfirming(true)
    try {
      const res = await fetch('/api/client/month-summary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_id: activeCompany?.id, month }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error || `Błąd ${res.status}`)
      toast.success('Dziękujemy! Księgowa dostała potwierdzenie kompletu dokumentów.')
      reload(savedFor)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Nie udało się potwierdzić')
    } finally {
      setConfirming(false)
    }
  }

  // Klient potwierdza zapłatę pozycji (biuro dostaje powiadomienie; przypomnienia o niej ustają)
  const confirmPaid = async (r: DueRow, undo = false) => {
    const savedFor = key
    setPaying(r.id)
    try {
      const res = await fetch('/api/tax-obligations/confirm-paid', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_id: activeCompany?.id, ids: [r.id], undo }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error || `Błąd ${res.status}`)
      toast.success(undo ? 'Cofnięto potwierdzenie zapłaty' : 'Dziękujemy! Księgowa dostała potwierdzenie zapłaty.')
      reload(savedFor)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Nie udało się zapisać')
    } finally {
      setPaying(null)
    }
  }

  const copy = (field: string, text: string) => {
    navigator.clipboard.writeText(text)
    setCopiedField(field)
    setTimeout(() => setCopiedField(null), 2000)
  }

  const shortName = activeCompany ? displayCompanyName(activeCompany.name) : ''

  return {
    activeCompany,
    viewMode,
    setViewMode,
    thisMonth,
    month,
    setMonth,
    data,
    loading,
    error,
    confirming,
    setConfirming,
    paying,
    setPaying,
    openPaymentModal,
    setOpenPaymentModal,
    copiedField,
    setCopiedField,
    openTile,
    setOpenTile,
    toggleTile,
    companyId,
    router,
    access,
    currentUser,
    view,
    canAccounting,
    hrOn,
    load,
    items,
    checklist,
    openItems,
    isCurrent,
    taxes,
    modalTax,
    dueRows,
    estRows,
    dueTotal,
    confirmComplete,
    confirmPaid,
    copy,
    shortName,
  }
}

export type ClientDashboardState = ReturnType<typeof useClientDashboard>
