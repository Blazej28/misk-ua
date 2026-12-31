'use client'

import { isHomeCurrency } from '@/lib/invoicing/home-currency'
import { KSEF_ENABLED } from '@/lib/country/ua/pl-only'

import { APP_LOCALE } from '@/lib/country'
import { NIP_FIX_REASON } from '@/lib/invoicing/nip-fix'
import { ApprovalPanel } from '@/components/approvals/approval-panel'
import { RecordComments } from '@/components/comments/record-comments'
import { ModuleOnly } from '@/components/modules/module-only'
import { use, useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import {
  ArrowLeft,
  Ban,
  Check,
  CloudUpload,
  Combine,
  Copy,
  FileCheck2,
  FileCode2,
  FilePlus2,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  Trash2,
  Gavel,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { InvoicePaymentsPanel } from '@/components/invoicing/invoice-payments-panel'
import { DeliveryDateCard } from '@/components/invoicing/delivery-date-card'
import { FxSettlementCard } from '@/components/invoicing/fx-settlement-card'
import { InvoiceAttachmentsPanel } from '@/components/invoicing/invoice-attachments-panel'
import { ProtocolProjectPanel } from '@/components/invoicing/protocol-project-panel'
import { invoiceFileName, printWithFileName, safeFilePart } from '@/lib/invoicing/print-name'
import { downloadElementPdf } from '@/lib/invoicing/element-pdf'
import { PrintPdfButtons } from '@/components/invoicing/print-pdf-buttons'
import { InvoicePreview, type InvoiceLiveEdit } from '@/components/invoicing/invoice-preview'
import { CorrectionLinks } from '@/components/invoicing/correction-links'
import { correctionHref } from '@/components/invoicing/sales-invoice-row-menu'
import type { CorrectionInfo } from '@/lib/invoicing/correction-links'
import { invoiceEditable } from '@/lib/invoicing/invoice-lock'
import {
  canLiveEdit,
  draftPayload,
  editedNotes,
  emptyItem,
  mergeItems,
  recalcDraft,
  type LiveField,
} from '@/lib/invoicing/live-draft'
import { customerNotes } from '@/lib/invoicing/internal-notes'
import { toastWithUndo } from '@/lib/undo-toast'
import { conflictText, createEditGuard, handleEditConflict, type EditGuard } from '@/lib/edit-conflict'
import { useModuleEnabled } from '@/lib/use-company-access'
import { useFollowCompany } from '@/lib/use-follow-company'
import { InvoiceEmailActions } from '@/components/invoicing/invoice-email-dialog'
import { RecurringButton } from '@/components/invoicing/recurring-dialog'
import {
  CREATED_VIA_LABEL,
  api,
  INVOICE_STATUS,
  ksefBadgeProps,
  ksefStatusOf,
  type SalesInvoice,
  type SalesInvoiceItem,
} from '@/components/invoicing/api'
import { isCorrectionKind } from '@/lib/invoicing/kinds'
import { todayInCountry } from '@/lib/today'

const LOCKED = ['queued', 'sending', 'processing', 'accepted']

export default function SalesInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const docRef = useRef<HTMLDivElement>(null)
  const router = useRouter()
  // Powrót tam, skąd otwarto fakturę (np. ?back=/invoices/bank); tylko ścieżki w aplikacji
  const sp = useSearchParams()
  const backParam = sp.get('back')
  // Akcja z menu na liście faktur: ?akcja=pdf | druk | duplikat
  const action = sp.get('akcja')
  const actionDone = useRef(false)
  const [duplicateDate, setDuplicateDate] = useState<string | null>(null)
  const backHref = backParam && backParam.startsWith('/') && !backParam.startsWith('//') ? backParam : '/invoices'
  const [data, setData] = useState<{
    invoice: SalesInvoice
    items: SalesInvoiceItem[]
    corrections: { id: string; number: string | null; issue_date: string; status: string; gross_total: number }[]
    correction_of?: CorrectionInfo['correction_of']
    corrected_to_zero?: boolean
  } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const showAppFooter = useModuleEnabled(data?.invoice.company_id, 'app_footer')
  const projectsOn = useModuleEnabled(data?.invoice.company_id, 'projects')
  const { mismatch } = useFollowCompany(data?.invoice.company_id, backHref)

  // Próba wysyłki może rozpocząć akceptację: odświeżamy wtedy panel akceptacji
  const [apprKey, setApprKey] = useState(0)
  // „Ktoś zmienił to w międzyczasie”: liczymy od chwili wczytania faktury
  const guard = useRef<EditGuard>(createEditGuard('sales_invoices', id))
  const load = useCallback(async () => {
    try {
      const fresh = await api<NonNullable<typeof data>>(`/api/invoicing/invoices/${id}`)
      guard.current.reset()
      setData(fresh)
    } catch (e) {
      setError((e as Error).message)
    }
  }, [id])
  useEffect(() => {
    load()
  }, [load])

  // ── Edycja szkicu na żywo na podglądzie: zmiana → sumy od razu → autozapis po chwili ──
  type Draft = { invoice: SalesInvoice; items: SalesInvoiceItem[] }
  const [selected, setSelected] = useState<number[]>([])
  const [saveState, setSaveState] = useState<'idle' | 'pending' | 'saving' | 'saved' | 'error'>('idle')
  const [saveError, setSaveError] = useState<string | null>(null)
  const pending = useRef<Draft | null>(null)
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const saveChain = useRef<Promise<boolean>>(Promise.resolve(true))
  const saveNow = useCallback((): Promise<boolean> => {
    if (saveTimer.current) clearTimeout(saveTimer.current)
    saveChain.current = saveChain.current.then(async () => {
      const p = pending.current
      if (!p) return true
      pending.current = null
      setSaveState('saving')
      try {
        await api(`/api/invoicing/invoices/${id}/draft`, {
          method: 'PATCH',
          headers: guard.current.headers(),
          body: JSON.stringify(draftPayload(p.invoice, p.items)),
        })
        setSaveError(null)
        setSaveState(pending.current ? 'pending' : 'saved')
        return true
      } catch (e) {
        // Niezapisane zmiany wracają do kolejki (następna zmiana albo „Spróbuj ponownie”)
        if (!pending.current) pending.current = p
        const conflict = handleEditConflict(e, { guard: guard.current, onForce: () => void saveNowRef.current() })
        setSaveError(conflict ? conflictText((e as Error).message) : (e as Error).message)
        setSaveState('error')
        return false
      }
    })
    return saveChain.current
  }, [id])
  const saveNowRef = useRef(saveNow)
  saveNowRef.current = saveNow
  // Wyjście ze strony z niezapisaną zmianą: zapis w tle (keepalive)
  useEffect(() => {
    const flush = () => {
      const p = pending.current
      if (!p) return
      pending.current = null
      fetch(`/api/invoicing/invoices/${id}/draft`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...guard.current.headers() },
        body: JSON.stringify(draftPayload(p.invoice, p.items)),
        keepalive: true,
      }).catch(() => {})
    }
    window.addEventListener('pagehide', flush)
    return () => {
      window.removeEventListener('pagehide', flush)
      flush()
    }
  }, [id])
  const change = useCallback(
    (fn: (d: Draft) => Draft) => {
      setData(prev => {
        if (!prev) return prev
        const r = fn({ invoice: prev.invoice, items: prev.items })
        const next = recalcDraft(r.invoice, r.items)
        pending.current = next
        return { ...prev, ...next }
      })
      setSaveState('pending')
      if (saveTimer.current) clearTimeout(saveTimer.current)
      saveTimer.current = setTimeout(() => void saveNow(), 900)
    },
    [saveNow],
  )
  const live: InvoiceLiveEdit | undefined =
    data && canLiveEdit(data.invoice)
      ? {
          selected,
          notes: customerNotes(data.invoice.notes),
          toggle: i => setSelected(prev => (prev.includes(i) ? prev.filter(x => x !== i) : [...prev, i])),
          setItem: (i, patch) =>
            change(d => ({ ...d, items: d.items.map((it, k) => (k === i ? { ...it, ...patch } : it)) })),
          addItem: () => change(d => ({ ...d, items: [...d.items, emptyItem(d.items[d.items.length - 1])] })),
          removeItem: i => {
            const before = data.items
            setSelected([])
            change(d => ({ ...d, items: d.items.filter((_, k) => k !== i) }))
            toastWithUndo(`Usunięto pozycję ${i + 1}`, () => change(d => ({ ...d, items: before })))
          },
          setField: (f: LiveField, v: string) =>
            change(d => ({
              ...d,
              invoice: {
                ...d.invoice,
                [f]: f === 'notes' ? editedNotes(d.invoice.notes, v) : v || null,
              } as SalesInvoice,
            })),
        }
      : undefined
  const mergeSelected = () => {
    if (!data) return
    const r = mergeItems(data.items, selected)
    if ('error' in r) return toast.error(r.error)
    const before = data.items
    const n = selected.length
    setSelected([])
    change(d => ({ ...d, items: r.items }))
    toastWithUndo(`Połączono pozycje w jedną (${n})`, () => change(d => ({ ...d, items: before })))
  }
  const removeSelected = () => {
    if (!data) return
    const before = data.items
    const n = selected.length
    const drop = new Set(selected)
    setSelected([])
    change(d => ({ ...d, items: d.items.filter((_, k) => !drop.has(k)) }))
    toastWithUndo(`Usunięto pozycje: ${n}`, () => change(d => ({ ...d, items: before })))
  }

  // Gdy KSeF przetwarza fakturę, sprawdzamy status co 5 s (maks. 12 razy)
  const ksefStatus = data?.invoice.ksef_status
  useEffect(() => {
    if (ksefStatus !== 'processing' && ksefStatus !== 'sending') return
    let n = 0
    const t = setInterval(async () => {
      n++
      try {
        await api(`/api/invoicing/invoices/${id}/ksef-status`, { method: 'POST' })
        await load()
      } catch {
        /* następna próba */
      }
      if (n >= 12) clearInterval(t)
    }, 5000)
    return () => clearInterval(t)
  }, [ksefStatus, id, load])

  const sendToKsef = async () => {
    if (!data) return
    if (!window.confirm('Wysłać fakturę do KSeF? Po przyjęciu ma moc prawną i zmienić ją można już tylko korektą.'))
      return
    setBusy('ksef')
    try {
      const r = await api<{ results: { status: string; message?: string; ksef_number?: string }[] }>(
        '/api/invoicing/ksef/send',
        { method: 'POST', body: JSON.stringify({ company_id: data.invoice.company_id, invoice_ids: [id] }) },
      )
      const res = r.results[0]
      if (res?.status === 'accepted') toast.success(`Faktura przyjęta w KSeF: ${res.ksef_number}`)
      else if (res?.status === 'processing') toast.info('Wysłano. KSeF sprawdza fakturę, status odświeży się sam.')
      else toast.error(res?.message ?? 'Nie udało się wysłać')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
      setApprKey(k => k + 1)
      await load()
    }
  }

  const checkStatus = async () => {
    setBusy('status')
    try {
      const r = await api<{ status: string; message?: string }>(`/api/invoicing/invoices/${id}/ksef-status`, {
        method: 'POST',
      })
      if (r.message) toast.info(r.message)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
      await load()
    }
  }

  const act = async (name: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(name)
    try {
      await fn()
      toast.success(ok)
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const convertProforma = async () => {
    if (!data) return
    if (data.invoice.converted_invoice_id) {
      router.push(`/invoices/sales/${data.invoice.converted_invoice_id}`)
      return
    }
    setBusy('convert')
    try {
      const r = await api<{ id: string }>(`/api/invoicing/invoices/${id}/convert`, { method: 'POST' })
      toast.success('Utworzono szkic faktury VAT z proformy. Sprawdź daty i wystaw.')
      router.push(`/invoices/sales/${r.id}/edit`)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const downloadXml = async () => {
    const res = await fetch(`/api/invoicing/invoices/${id}/xml`)
    if (!res.ok) {
      const j = await res.json().catch(() => ({}))
      toast.error(j.errors?.join(' · ') || j.error || 'Nie udało się przygotować XML')
      return
    }
    const blob = await res.blob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${(data?.invoice.number ?? 'faktura').replace(/[^\w.-]+/g, '_')}.xml`
    a.click()
    URL.revokeObjectURL(url)
  }

  useEffect(() => {
    if (!data || !action || actionDone.current) return
    actionDone.current = true
    // Bez powtórki akcji po odświeżeniu strony
    const url = new URL(window.location.href)
    url.searchParams.delete('akcja')
    window.history.replaceState(null, '', url.toString())
    const inv = data.invoice
    const base = invoiceFileName(inv.number ?? 'Szkic faktury', inv.buyer_name)
    const pdf = (name: string) =>
      setTimeout(() => {
        if (!docRef.current) return
        downloadElementPdf(docRef.current, safeFilePart(name) || 'Faktura').catch(() =>
          toast.error('Nie udało się przygotować PDF – użyj „Drukuj” i wybierz „Zapisz jako PDF”.'),
        )
      }, 300)
    if (action === 'pdf') pdf(base)
    else if (action === 'druk') setTimeout(() => printWithFileName(safeFilePart(base) || 'Faktura'), 300)
    else if (action === 'duplikat') {
      if (inv.ksef_status === 'accepted') {
        toast.info('Faktura jest w KSeF: zamiast duplikatu nabywca może pobrać ją z KSeF po numerze KSeF.')
        return
      }
      setDuplicateDate(todayInCountry())
      pdf(`Duplikat ${base}`)
    }
  }, [data, action])

  if (error) return <div className="p-6 text-destructive">{error}</div>
  if (!data) {
    return (
      <div className="flex items-center gap-2 p-6 text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Wczytywanie…
      </div>
    )
  }
  const inv = data.invoice
  // Ostrzeżenie o braku projektu zastępuje panel projektu poniżej (gdy moduł Projekty jest włączony)
  const protocolWarnings = (
    (inv as { source_protocol?: { warnings?: string[] } | null }).source_protocol?.warnings ?? []
  ).filter(w => !(projectsOn && w.startsWith('Nie znalazłem projektu')))
  // Faktura wystawiona poza aplikacją i przepisana ze zdjęcia – tylko wewnętrzna informacja (bez „Uwag” na fakturze)
  const fromPhoto = (inv as { source_protocol?: { kind?: string } | null }).source_protocol?.kind === 'photo'
  const locked = LOCKED.includes(inv.ksef_status)
  const ks = ksefStatusOf(inv)
  const photoDocId = fromPhoto
    ? ((inv as { source_protocol?: { document_id?: string | null } | null }).source_protocol?.document_id ?? null)
    : null
  /** „Wystaw” / dla szkicu ze zdjęcia „Sprawdzone, zatwierdź” (to samo co na liście „Faktury i paragony ze zdjęć”). */
  const issueDraft = async () => {
    // Najpierw zapis zmian z podglądu, potem wystawienie
    if (!(await saveNow())) return toast.error('Nie udało się zapisać zmian w szkicu – popraw je i spróbuj ponownie.')
    const issue = async (vatOk = false): Promise<unknown> => {
      try {
        return await api(`/api/invoicing/invoices/${id}/issue`, {
          method: 'POST',
          body: JSON.stringify({ vat_confirm: vatOk }),
        })
      } catch (e) {
        const err = e as Error & { data?: { vat_confirmation?: boolean } }
        // Firma zwolniona z VAT: faktura z podatkiem tylko po potwierdzeniu
        if (!err.data?.vat_confirmation || !window.confirm(`${err.message}\n\nWystawić fakturę z podatkiem VAT?`))
          throw e
        return issue(true)
      }
    }
    if (!photoDocId) return act('issue', () => issue(), 'Faktura wystawiona')
    act(
      'issue',
      async () => {
        const j = (await api('/api/documents/photo-invoices/approve', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ companyId: inv.company_id, kind: 'sales', ids: [photoDocId] }),
        })) as { results?: { ok: boolean; error?: string; alert?: { month: string } | null }[] }
        const r = j.results?.[0]
        if (!r) return issue()
        if (!r.ok) throw new Error(r.error ?? 'Nie udało się zatwierdzić')
        if (r.alert)
          toast.warning(`Faktura dotyczy okresu już rozliczonego (${r.alert.month}) – księgowa dostała alarm.`)
      },
      'Zatwierdzono – faktura jest w Sprzedaży',
    )
  }
  // Faktura innej firmy niż aktywna (przełączanie w toku albo firma zmieniona w nagłówku): nie pokazujemy jej
  if (mismatch) return <p className="px-4 py-8 text-sm text-muted-foreground">Przełączam firmę…</p>

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 pt-2 pb-8 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" asChild>
            <Link href={backHref} aria-label="Wróć do listy faktur">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <div>
            <h1 className="text-2xl font-bold">{inv.number ?? 'Szkic faktury'}</h1>
            <div className="mt-1 flex flex-wrap gap-2">
              <Badge variant={inv.status === 'issued' ? 'default' : 'outline'}>{INVOICE_STATUS[inv.status]}</Badge>
              {KSEF_ENABLED && inv.status === 'issued' && inv.kind !== 'PRO' && (
                <Badge variant={ks.tone === 'bad' ? 'destructive' : ks.tone === 'ok' ? 'default' : 'secondary'}>
                  KSeF: {ks.label}
                </Badge>
              )}
              {isCorrectionKind(inv.kind) && <Badge variant="secondary">korekta</Badge>}
              {inv.kind === 'ZAL' && <Badge variant="secondary">zaliczkowa</Badge>}
              {inv.kind === 'ROZ' && <Badge variant="secondary">końcowa</Badge>}
              {inv.kind === 'PRO' && <Badge variant="secondary">proforma</Badge>}
              {fromPhoto && (
                <Badge
                  variant="outline"
                  title="Informacja tylko w aplikacji – nie trafia do KSeF ani na PDF dla nabywcy"
                >
                  przepisana ze zdjęcia
                </Badge>
              )}
            </div>
            <CorrectionLinks info={{ correction_of: data.correction_of }} className="mt-1 text-xs" />
            <InvoiceAuthorship inv={inv} />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {inv.status === 'draft' && (
            <Button onClick={issueDraft} disabled={!!busy}>
              {busy === 'issue' ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : fromPhoto ? (
                <Check className="mr-2 h-4 w-4" />
              ) : (
                <Send className="mr-2 h-4 w-4" />
              )}
              {fromPhoto ? 'Sprawdzone, zatwierdź' : 'Wystaw'}
            </Button>
          )}
          {invoiceEditable(inv) && (
            <Button variant="outline" asChild>
              <Link
                href={`/invoices/sales/${id}/edit`}
                onClick={async e => {
                  if (!pending.current) return
                  e.preventDefault()
                  await saveNow()
                  router.push(`/invoices/sales/${id}/edit`)
                }}
                title={live ? 'Pełny formularz: nabywca, płatność, waluta i pozostałe dane' : undefined}
              >
                <Pencil className="mr-2 h-4 w-4" /> {live ? 'Edytuj w formularzu' : 'Edytuj'}
              </Link>
            </Button>
          )}
          {inv.status === 'issued' && inv.kind === 'ZAL' && (
            <Button variant="outline" asChild>
              <Link href={`/invoices/new?rodzaj=ROZ&zaliczka=${id}`}>
                <FilePlus2 className="mr-2 h-4 w-4" /> Faktura końcowa
              </Link>
            </Button>
          )}
          {!isCorrectionKind(inv.kind) && (
            <Button variant="outline" asChild>
              <Link
                href={`/invoices/new?kopia=${id}`}
                title="Nowa faktura z tym samym nabywcą i pozycjami, z dzisiejszą datą"
              >
                <Copy className="mr-2 h-4 w-4" /> Wystaw ponownie
              </Link>
            </Button>
          )}
          {inv.status === 'issued' &&
            (['VAT', 'UPR', 'ZAL', 'ROZ'].includes(inv.kind) ||
              (isCorrectionKind(inv.kind) && (inv.corrected_invoice_id || inv.corrected_ksef_number))) && (
              <Button variant="outline" asChild>
                {/* Korekta korekty = kolejna korekta pierwotnej faktury (stan „przed” po ostatniej korekcie) */}
                <Link href={correctionHref({ ...inv, source: 'app' })}>
                  <FilePlus2 className="mr-2 h-4 w-4" />{' '}
                  {isCorrectionKind(inv.kind) ? 'Kolejna korekta' : 'Wystaw korektę'}
                </Link>
              </Button>
            )}
          {inv.status === 'issued' && (inv.kind === 'VAT' || inv.kind === 'UPR') && inv.buyer_id_type === 'NIP' && (
            <Button variant="outline" asChild>
              <Link
                href={`/invoices/new?korekta=${id}&blad=nip`}
                title="Коригування до нуля, потім новий рахунок із правильним кодом покупця (обидва в періоді цього рахунку)"
              >
                <FilePlus2 className="mr-2 h-4 w-4" /> Błędny NIP nabywcy
              </Link>
            </Button>
          )}
          {inv.status === 'issued' &&
            isCorrectionKind(inv.kind) &&
            inv.corrected_invoice_id &&
            inv.correction_reason === NIP_FIX_REASON && (
              <Button asChild>
                <Link href={`/invoices/new?kopia=${inv.corrected_invoice_id}&nowy_nabywca=1`}>
                  <Copy className="mr-2 h-4 w-4" /> Wystaw nową fakturę z prawidłowym NIP
                </Link>
              </Button>
            )}
          {inv.status === 'issued' && inv.kind === 'PRO' && (
            <Button onClick={convertProforma} disabled={!!busy}>
              {busy === 'convert' ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <FilePlus2 className="mr-2 h-4 w-4" />
              )}
              {inv.converted_invoice_id ? 'Przejdź do faktury' : 'Zamień na fakturę VAT'}
            </Button>
          )}
          {KSEF_ENABLED &&
            inv.status === 'issued' &&
            inv.kind !== 'PRO' &&
            !inv.oss_country &&
            ['not_sent', 'rejected', 'error'].includes(inv.ksef_status) && (
              <Button onClick={sendToKsef} disabled={!!busy}>
                {busy === 'ksef' ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <CloudUpload className="mr-2 h-4 w-4" />
                )}
                {inv.ksef_status === 'not_sent' ? 'Wyślij do KSeF' : 'Wyślij ponownie'}
              </Button>
            )}
          {KSEF_ENABLED &&
            inv.kind !== 'PRO' &&
            (['processing', 'sending'].includes(inv.ksef_status) ||
              (inv.ksef_status === 'accepted' && !inv.has_upo)) && (
              <Button variant="outline" onClick={checkStatus} disabled={!!busy}>
                {busy === 'status' ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <RefreshCw className="mr-2 h-4 w-4" />
                )}
                {inv.ksef_status === 'accepted' ? 'Pobierz UPO' : 'Sprawdź status'}
              </Button>
            )}
          {inv.has_upo && (
            <Button variant="outline" asChild>
              <a href={`/api/invoicing/invoices/${id}/upo`}>
                <FileCheck2 className="mr-2 h-4 w-4" /> UPO
              </a>
            </Button>
          )}
          {inv.status === 'issued' && inv.kind !== 'PRO' && (
            <Button variant="outline" onClick={downloadXml} disabled={!!busy}>
              <FileCode2 className="mr-2 h-4 w-4" /> XML FA(3)
            </Button>
          )}
          {inv.status === 'issued' && inv.kind === 'VAT' && (
            <ModuleOnly module="recurring">
              <RecurringButton
                invoiceId={id}
                issueDate={inv.issue_date}
                dueDate={inv.due_date}
                buyerNip={inv.buyer_nip}
              />
            </ModuleOnly>
          )}
          {inv.status === 'issued' &&
            inv.kind !== 'PRO' &&
            inv.payment_status !== 'paid' &&
            inv.due_date &&
            inv.due_date < todayInCountry() && (
              <Button variant="outline" asChild>
                <Link href={`/invoices/sales/${id}/wezwanie`}>
                  <Gavel className="mr-2 h-4 w-4" /> Wezwanie do zapłaty
                </Link>
              </Button>
            )}
          {inv.status === 'issued' && (
            <InvoiceEmailActions invoiceId={id} unpaid={inv.payment_status !== 'paid'} onSent={load} />
          )}
          <PrintPdfButtons
            target={docRef}
            fileName={`${duplicateDate ? 'Duplikat ' : ''}${invoiceFileName(inv.number ?? 'Szkic faktury', inv.buyer_name)}`}
            primary="print"
          />
          {inv.status === 'issued' && !locked && (
            <Button
              variant="ghost"
              onClick={() => {
                if (
                  !window.confirm(
                    'Anulować fakturę? Numer zostanie zwolniony tylko w ewidencji, nie będzie użyty ponownie.',
                  )
                )
                  return
                act(
                  'cancel',
                  () => api(`/api/invoicing/invoices/${id}/cancel`, { method: 'POST' }),
                  'Faktura anulowana',
                )
              }}
              disabled={!!busy}
            >
              <Ban className="mr-2 h-4 w-4" /> Anuluj
            </Button>
          )}
          {invoiceEditable(inv) && (
            <Button
              variant="ghost"
              onClick={async () => {
                const msg =
                  inv.status === 'draft'
                    ? 'Usunąć szkic?'
                    : `Usunąć fakturę ${inv.number ?? ''}? Nie była wysłana do KSeF, więc zniknie całkowicie. Jeśli to ostatni numer, następna faktura dostanie ten sam numer.`
                if (!window.confirm(msg)) return
                try {
                  await api(`/api/invoicing/invoices/${id}`, { method: 'DELETE' })
                  router.push('/invoices')
                } catch (e) {
                  toast.error((e as Error).message)
                }
              }}
            >
              <Trash2 className="mr-2 h-4 w-4" /> Usuń
            </Button>
          )}
        </div>
      </div>

      {duplicateDate && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-500/30 bg-sky-500/5 p-4 text-sm print:hidden">
          <p>
            Podgląd <b>duplikatu</b> z dnia {duplicateDate}. Wydrukuj go albo pobierz PDF; sama faktura się nie zmienia.
          </p>
          <Button variant="outline" size="sm" onClick={() => setDuplicateDate(null)}>
            Wróć do oryginału
          </Button>
        </div>
      )}

      {inv.ksef_status === 'accepted' && inv.ksef_number && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-4 text-sm print:hidden">
          <p className="font-medium">Faktura jest w KSeF</p>
          <p className="mt-1 break-all">
            Numer KSeF: <b>{inv.ksef_number}</b>
            {inv.ksef_accepted_at ? ` · przyjęta ${new Date(inv.ksef_accepted_at).toLocaleString(APP_LOCALE)}` : ''}
          </p>
          <p className="mt-1 text-muted-foreground">Zmiany są możliwe już tylko fakturą korygującą.</p>
        </div>
      )}

      {inv.ksef_error && inv.ksef_status !== 'accepted' && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm print:hidden">
          <p className="font-medium text-destructive">KSeF zgłosił błąd</p>
          <p className="mt-1 whitespace-pre-wrap">{inv.ksef_error}</p>
        </div>
      )}

      {inv.status === 'issued' && (inv.last_emailed_at || (inv.payment_status !== 'paid' && inv.buyer_email)) && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border p-3 text-sm text-muted-foreground print:hidden">
          {inv.last_emailed_at && (
            <span>Wysłano e-mailem {new Date(inv.last_emailed_at).toLocaleString(APP_LOCALE)}</span>
          )}
          {!!inv.reminders_sent && (
            <span>
              Przypomnienia: {inv.reminders_sent}
              {inv.last_reminder_at
                ? `, ostatnie ${new Date(inv.last_reminder_at).toLocaleDateString(APP_LOCALE)}`
                : ''}
            </span>
          )}
          {inv.payment_status !== 'paid' && inv.buyer_email && (
            <button
              type="button"
              className="text-primary hover:underline"
              onClick={() =>
                act(
                  'reminders',
                  () =>
                    api(`/api/invoicing/invoices/${id}/reminders`, {
                      method: 'POST',
                      body: JSON.stringify({ disabled: !inv.reminders_disabled }),
                    }),
                  inv.reminders_disabled ? 'Włączono przypomnienia' : 'Wyłączono przypomnienia dla tej faktury',
                )
              }
            >
              {inv.reminders_disabled ? 'Włącz automatyczne przypomnienia' : 'Wyłącz automatyczne przypomnienia'}
            </button>
          )}
        </div>
      )}

      {inv.status === 'draft' && (inv as { source_protocol?: { warnings?: string[] } | null }).source_protocol && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-4 text-sm print:hidden">
          <p className="font-medium">
            {fromPhoto ? 'Szkic ze zdjęcia faktury (odczyt AI)' : 'Szkic z protokołu odbioru (odczyt AI)'}
          </p>
          <p className="mt-1 text-muted-foreground">
            Sprawdź nabywcę, kwoty i stawkę VAT. Faktura zostanie wystawiona dopiero po kliknięciu „Wystaw”.
          </p>
          {protocolWarnings.length > 0 && (
            <ul className="mt-2 list-disc space-y-1 pl-5">
              {protocolWarnings.map(w => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          )}
          {projectsOn && <ProtocolProjectPanel invoiceId={id} onChange={load} />}
          {fromPhoto && data.items.some(i => i.vat_rate === 'zw') && !inv.exemption_basis && (
            <ExemptionBasisField
              onSave={async basis => {
                if (!(await saveNow())) return false
                try {
                  await api(`/api/invoicing/invoices/${id}/draft`, {
                    method: 'PATCH',
                    body: JSON.stringify({ ...draftPayload(data.invoice, data.items), exemption_basis: basis }),
                  })
                  toast.success('Zapisano podstawę zwolnienia')
                  await load()
                  return true
                } catch (e) {
                  toast.error((e as Error).message)
                  return false
                }
              }}
            />
          )}
          {fromPhoto && (
            <Button size="sm" className="mt-3" onClick={issueDraft} disabled={!!busy}>
              {busy === 'issue' ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Check className="mr-2 h-4 w-4" />
              )}
              Sprawdzone, zatwierdź
            </Button>
          )}
        </div>
      )}

      {data.corrections.length > 0 && (
        <div className="rounded-lg border p-4 text-sm print:hidden">
          <p className="font-medium">
            Korekty tej faktury{data.corrected_to_zero ? ' – skorygowana do zera, nic do zapłaty' : ''}
          </p>
          <ul className="mt-1 space-y-1">
            {data.corrections.map(c => (
              <li key={c.id}>
                <Link href={`/invoices/sales/${c.id}`} className="text-primary hover:underline">
                  {c.number ?? 'szkic'}
                </Link>{' '}
                z {c.issue_date} · {INVOICE_STATUS[c.status]} · {Number(c.gross_total).toFixed(2)}
              </li>
            ))}
          </ul>
        </div>
      )}

      {inv.status !== 'cancelled' && inv.kind !== 'PRO' && (
        <div className="print:hidden">
          <ApprovalPanel key={`appr-${apprKey}`} type="sale" id={id} onChange={load} />
        </div>
      )}

      {live && (
        <div
          className="sticky top-0 z-10 flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-50/95 px-3 py-2 text-sm backdrop-blur dark:bg-amber-950/80 print:hidden"
          data-live-edit-bar
        >
          <span className="mr-auto text-muted-foreground">
            Szkic: kliknij w pole na fakturze, żeby je zmienić. Sumy liczą się od razu, zmiany zapisują się same.
          </span>
          <span className="flex items-center gap-1 text-xs text-muted-foreground" aria-live="polite">
            {saveState === 'saving' || saveState === 'pending' ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Zapisywanie…
              </>
            ) : saveState === 'saved' ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" /> Zapisano
              </>
            ) : saveState === 'error' ? (
              <button type="button" className="text-destructive hover:underline" onClick={() => void saveNow()}>
                Nie zapisano: {saveError} · Spróbuj ponownie
              </button>
            ) : null}
          </span>
          <Button size="sm" variant="outline" onClick={live.addItem}>
            <Plus className="mr-1 h-4 w-4" /> Dodaj pozycję
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={selected.length < 2}
            onClick={mergeSelected}
            title="Zaznacz pozycje kwadracikiem przy numerze, potem połącz je w jedną (ilości albo kwoty się zsumują)"
          >
            <Combine className="mr-1 h-4 w-4" /> Połącz zaznaczone{selected.length ? ` (${selected.length})` : ''}
          </Button>
          {selected.length > 0 && (
            <>
              <Button size="sm" variant="ghost" onClick={removeSelected}>
                <Trash2 className="mr-1 h-4 w-4" /> Usuń zaznaczone ({selected.length})
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setSelected([])}>
                Odznacz
              </Button>
            </>
          )}
        </div>
      )}

      <div className="rounded-lg border bg-neutral-100 p-4 print:border-0 print:bg-white print:p-0 dark:bg-neutral-900">
        <div ref={docRef}>
          <InvoicePreview
            invoice={inv}
            items={data.items}
            showAppFooter={showAppFooter}
            duplicateDate={duplicateDate ?? undefined}
            edit={duplicateDate ? undefined : live}
          />
        </div>
      </div>
      {inv.status === 'issued' && <InvoicePaymentsPanel source="app" id={id} />}
      {inv.status === 'issued' && inv.kind === 'ZAL' && <DeliveryDateCard key={id} invoiceId={id} />}
      {inv.status === 'issued' && !isHomeCurrency(inv.currency) && (
        <FxSettlementCard invoiceId={id} reloadKey={inv.paid_amount} />
      )}
      {inv.status !== 'cancelled' && <InvoiceAttachmentsPanel source="app" id={id} />}
      <div className="print:hidden">
        <RecordComments type="sale" id={id} />
      </div>
    </div>
  )
}

const fmtDateTime = (iso: string | null | undefined) =>
  iso
    ? new Date(iso).toLocaleString(APP_LOCALE, {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : null

/** Kto utworzył szkic, jakim kanałem, i kto wystawił fakturę. */
function InvoiceAuthorship({ inv }: { inv: SalesInvoice }) {
  const via = inv.created_via
    ? `${CREATED_VIA_LABEL[inv.created_via] ?? inv.created_via}${inv.created_via === 'whatsapp' && inv.created_by_phone ? ` z numeru ${inv.created_by_phone}` : ''}`
    : null
  const created = [inv.created_by_name, via].filter(Boolean).join(', ')
  const when = fmtDateTime(inv.created_at)
  const parts: string[] = []
  if (created) parts.push(`Utworzył(a): ${created}${when ? ` · ${when}` : ''}`)
  if (inv.status !== 'draft' && inv.issued_by_name) parts.push(`Wystawił(a): ${inv.issued_by_name}`)
  if (!parts.length) return null
  return (
    <p className="mt-1.5 text-xs text-muted-foreground" data-testid="invoice-authorship">
      {parts.join(' · ')}
    </p>
  )
}

/** Szkic ze zdjęcia ze stawką „zw” bez podstawy zwolnienia: pole do wpisania (potem kolejne szkice firmy biorą ją same). */
function ExemptionBasisField({ onSave }: { onSave: (basis: string) => Promise<boolean> }) {
  const [v, setV] = useState('')
  const [saving, setSaving] = useState(false)
  return (
    <div className="mt-3 rounded-md border border-amber-500/40 bg-background p-3">
      <label htmlFor="exemption-basis" className="text-sm font-medium">
        Podstawa zwolnienia z VAT
      </label>
      <p className="mt-0.5 text-xs text-muted-foreground">
        Na fakturze jest stawka „zw”, a nie odczytaliśmy podstawy zwolnienia (zwykle stoi na dole faktury). Wpisz ją raz
        – kolejne faktury ze zdjęć tej firmy wezmą ją same przy zatwierdzaniu.
      </p>
      <div className="mt-2 flex flex-col gap-2 sm:flex-row">
        <input
          id="exemption-basis"
          className="h-9 flex-1 rounded-md border bg-background px-3 text-sm"
          placeholder="np. art. 113 ust. 1 i 9 ustawy o VAT"
          value={v}
          maxLength={256}
          onChange={e => setV(e.target.value)}
        />
        <Button
          size="sm"
          variant="outline"
          disabled={!v.trim() || saving}
          onClick={async () => {
            setSaving(true)
            await onSave(v.trim())
            setSaving(false)
          }}
        >
          {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
          Zapisz podstawę
        </Button>
      </div>
    </div>
  )
}
