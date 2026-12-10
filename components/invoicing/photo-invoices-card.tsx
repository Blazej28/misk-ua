'use client'

import { notifyListChanged, PURCHASES_CHANGED, SALES_CHANGED, useLiveList } from '@/lib/live-list'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { AlertTriangle, Camera, CheckCheck, CheckCircle2, ExternalLink, FilePen, Loader2, RotateCw, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { SPOT_METHOD_LABEL, type SpotMethod } from '@/lib/invoicing/paid-on-spot-core'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { LateDocumentAlerts } from './late-document-alerts'

type Status = 'waiting' | 'reading' | 'error' | 'to_review' | 'approved'

interface PhotoInvoiceRow {
  id: string
  created_at: string
  source: string | null
  file_url: string | null
  document_type: string | null
  payment_method?: string | null
  number: string | null
  counterparty: string | null
  issue_date: string | null
  sale_date: string | null
  gross: number | string | null
  currency: string | null
  status: Status
  invoice_id: string | null
  error: string | null
  doubts: string[] | null
  month: string | null
  uploaded_by_name: string | null
  reviewed_at: string | null
  reviewed_by_name: string | null
  settled: { code: string; label: string }[]
}

/** Błąd odczytu: AI uznało, że dokument nie jest zakupem tej firmy (np. faktura innego podmiotu) */
const notPurchase = (e: string | null | undefined) => !!e && e.startsWith('AI uznało, że to nie jest zakup firmy')

const fmtDate = (d: string | null) => (d ? new Date(d.length === 10 ? d + 'T12:00:00' : d).toLocaleDateString('pl-PL') : '—')
const fmtDateTime = (d: string) => new Date(d).toLocaleString('pl-PL', { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const money = (v: number | string | null, c: string | null) =>
  v === null || v === '' ? '—' : new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(v)) + ' ' + (c || 'UAH')
const monthLabel = (m: string) => `${m.slice(5, 7)}.${m.slice(0, 4)}`
const monthName = (m: string) =>
  `${new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1, 1)).toLocaleDateString('uk-UA', { month: 'long', timeZone: 'UTC' })} ${m.slice(0, 4)}`
const SOURCE: Record<string, string> = { whatsapp: 'WhatsApp', email: 'e-mail' }

const STATUS: Record<Status, { label: string; cls: string }> = {
  waiting: { label: 'czeka na odczyt', cls: 'border-muted-foreground/30 text-muted-foreground' },
  reading: { label: 'AI odczytuje…', cls: 'border-sky-400 text-sky-700 dark:text-sky-300' },
  error: { label: 'błąd odczytu', cls: 'border-destructive text-destructive' },
  to_review: { label: 'do sprawdzenia', cls: 'border-amber-500 text-amber-700 dark:text-amber-300' },
  approved: { label: 'zatwierdzony', cls: 'border-emerald-500 text-emerald-700 dark:text-emerald-300' },
}

/**
 * Przegląd dokumentów ze zdjęć (WhatsApp, „Moje dokumenty”, e-mail): AI czyta je od razu po dodaniu.
 * Pewny odczyt trafia od razu do miesiąca (sprzedaż wystawiona bez KSeF, zakup w kosztach i VAT).
 * Wątpliwy czeka tu jako szkic: kto dodał, skąd, kiedy, co odczytano, co budzi wątpliwość i do którego miesiąca trafi.
 * „Sprawdzone, zatwierdź” (także masowo) przypisuje dokument do miesiąca; okres już rozliczony podnosi alarm.
 */
export function PhotoInvoicesCard({ companyId, kind }: { companyId: string; kind: 'sales' | 'cost' }) {
  const router = useRouter()
  const [rows, setRows] = useState<PhotoInvoiceRow[]>([])
  const [canInvoice, setCanInvoice] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [showApproved, setShowApproved] = useState(false)
  const [alertsKey, setAlertsKey] = useState(0)
  const sales = kind === 'sales'

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/documents/photo-invoices?companyId=${encodeURIComponent(companyId)}&kind=${kind}${showApproved ? '&recent=1' : ''}`, { cache: 'no-store' })
      if (!res.ok) return setRows([])
      const j = (await res.json()) as { documents: PhotoInvoiceRow[]; canInvoice?: boolean }
      setRows(j.documents ?? [])
      setCanInvoice(!!j.canInvoice)
    } catch {
      setRows([])
    }
  }, [companyId, kind, showApproved])
  useEffect(() => {
    load()
  }, [load])
  // Nowe zdjęcia z WhatsAppa / e-maila pojawiają się bez przeładowania strony
  useLiveList({ refresh: () => load() })
  // AI czyta w tle – odświeżamy, dopóki coś czeka na odczyt (najwyżej kilka razy)
  const [polls, setPolls] = useState(0)
  useEffect(() => {
    if (polls >= 8 || !rows.some(r => r.status === 'waiting' || r.status === 'reading')) return
    const t = setTimeout(() => {
      setPolls(n => n + 1)
      load()
    }, 20_000)
    return () => clearTimeout(t)
  }, [rows, polls, load])

  const reviewable = useMemo(() => rows.filter(r => r.status === 'to_review' && (!sales || canInvoice)), [rows, sales, canInvoice])
  const pending = rows.filter(r => r.status !== 'approved')
  const failed = rows.filter(r => r.status === 'error').length
  const chosen = reviewable.filter(r => selected.has(r.id))

  const toggle = (id: string, on: boolean) =>
    setSelected(s => {
      const n = new Set(s)
      if (on) n.add(id)
      else n.delete(id)
      return n
    })

  const approve = async (ids: string[]) => {
    if (!ids.length) return
    setBusy('bulk')
    try {
      const res = await fetch('/api/documents/photo-invoices/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId, kind, ids }),
      })
      const j = (await res.json().catch(() => ({}))) as { results?: { id: string; ok: boolean; error?: string; alert?: { month: string } | null }[]; error?: string }
      if (!res.ok || !j.results) {
        toast.error(j.error ?? 'Nie udało się zatwierdzić')
        return
      }
      const ok = j.results.filter(r => r.ok).length
      const bad = j.results.filter(r => !r.ok)
      const alerts = j.results.filter(r => r.alert)
      // Lista poniżej od razu pokazuje zatwierdzone faktury (przejście na ich miesiąc i podświetlenie)
      const done = rows.filter(r => j.results!.some(x => x.ok && x.id === r.id) && r.invoice_id)
      const months = [...new Set(done.map(r => r.month).filter((m): m is string => !!m))].sort()
      if (ok) toast.success(`${sales ? 'Додано до Продажів' : 'Додано до Покупок'}${months.length ? ` – ${months.map(monthName).join(', ')}` : ''}${ok > 1 ? ` (документів: ${ok})` : ''}`)
      if (done.length)
        notifyListChanged(sales ? SALES_CHANGED : PURCHASES_CHANGED, {
          ids: done.map(r => (sales ? `app-${r.invoice_id}` : r.invoice_id!)),
          month: months[months.length - 1] ?? null,
        })
      if (bad.length) toast.error(`Nie zatwierdzono ${bad.length}: ${bad[0].error ?? 'błąd'}`)
      if (alerts.length)
        toast.warning(`Uwaga: ${alerts.length === 1 ? 'dokument dotyczy' : `${alerts.length} dokumenty dotyczą`} okresu już rozliczonego (${[...new Set(alerts.map(a => monthLabel(a.alert!.month)))].join(', ')}). Zobacz alarm nad listą.`)
      setSelected(new Set())
      setAlertsKey(k => k + 1)
      await load()
    } finally {
      setBusy(null)
    }
  }

  const toPurchase = async (r: PhotoInvoiceRow, acceptNotPurchase = false) => {
    setBusy(r.id)
    try {
      const res = await fetch(`/api/documents/${r.id}/to-purchase`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ acceptNotPurchase }),
      })
      const j = (await res.json().catch(() => ({}))) as { invoiceId?: string; error?: string }
      if (!res.ok || !j.invoiceId) toast.error(j.error ?? 'Nie udało się odczytać dokumentu')
      await load()
    } finally {
      setBusy(null)
    }
  }

  const [removing, setRemoving] = useState<PhotoInvoiceRow | null>(null)
  /** „Usuń / to nie nasz dokument”: keep = plik zostaje w „Moje dokumenty” jako nieksięgowy, inaczej usuwamy całkiem */
  const remove = async (r: PhotoInvoiceRow, keep: boolean) => {
    setBusy(`${r.id}:${keep ? 'keep' : 'all'}`)
    try {
      const res = keep
        ? await fetch(`/api/documents/${r.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ document_type: 'non_accounting' }),
          })
        : await fetch(`/api/documents/${r.id}`, { method: 'DELETE' })
      const j = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) {
        toast.error(j.error ?? 'Не вдалося видалити документ')
        return
      }
      toast.success(keep ? 'Видалено з рахунків – файл залишився в «Мої документи» як необліковий' : 'Документ видалено')
      setRemoving(null)
      setRows(rs => rs.filter(x => x.id !== r.id))
    } finally {
      setBusy(null)
    }
  }

  const toDraft = async (r: PhotoInvoiceRow) => {
    if (r.invoice_id) return router.push(`/invoices/sales/${r.invoice_id}`)
    setBusy(r.id)
    try {
      const res = await fetch(`/api/documents/${r.id}/to-invoice`, { method: 'POST' })
      const j = (await res.json().catch(() => ({}))) as { invoiceId?: string; error?: string; warnings?: string[] }
      if (!res.ok || !j.invoiceId) {
        toast.error(j.error ?? 'Nie udało się przygotować szkicu')
        await load()
        return
      }
      router.push(`/invoices/sales/${j.invoiceId}`)
    } finally {
      setBusy(null)
    }
  }

  const open = (r: PhotoInvoiceRow) => {
    if (!r.invoice_id) return
    router.push(sales ? `/invoices/sales/${r.invoice_id}` : `/ksef/${r.invoice_id}?from=invoices`)
  }

  if (!rows.length && !showApproved) return <LateDocumentAlerts key={alertsKey} companyId={companyId} kind={sales ? 'sale' : 'purchase'} />
  return (
    <>
      <LateDocumentAlerts key={alertsKey} companyId={companyId} kind={sales ? 'sale' : 'purchase'} />
      <div className="mb-6 rounded-lg border border-amber-300 bg-amber-50/60 p-4 dark:border-amber-500/40 dark:bg-amber-500/10">
        <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
          <div className="max-w-3xl">
            <h3 className="flex items-center gap-2 font-semibold">
              <Camera className="h-4 w-4" />
              {sales ? 'Ze zdjęć – faktury sprzedaży spoza KSeF' : 'Faktury i paragony ze zdjęć'}
              <Badge variant="secondary">{pending.length}</Badge>
            </h3>
            <p className="text-sm text-muted-foreground">
              {sales
                ? 'AI czyta każdą fakturę zaraz po dodaniu (WhatsApp, „Moje dokumenty”). Pewny odczyt jest od razu wystawiany z oryginalnym numerem (bez wysyłki do KSeF) i trafia do miesiąca sprzedaży. Gdy coś budzi wątpliwość, faktura czeka tu jako szkic – sprawdź ją i zatwierdź.'
                : 'AI czyta każdą fakturę i paragon zaraz po dodaniu: pozycje, płatność, kategorię i projekt. Pewny odczyt trafia od razu do kosztów i VAT miesiąca wystawienia. Gdy coś budzi wątpliwość (np. słabo czytelny paragon, brak NIP-u, niezgodne kwoty, możliwy dubel), dokument czeka tu jako szkic – sprawdź go i zatwierdź.'}{' '}
              Do miesiąca trafia dopiero po zatwierdzeniu.
            </p>
            {failed > 0 && (
              <p role="alert" className="mt-2 flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  Nie udało się odczytać {failed === 1 ? '1 dokumentu' : `${failed} dokumentów`}. Przyczyna jest przy pozycji na czerwono –
                  {sales ? ' kliknij „Przygotuj szkic”, żeby spróbować jeszcze raz.' : ' kliknij „Odczytaj ponownie”, a gdy to nie jest dokument tej firmy – „Видалити / це не наш документ”.'}
                </span>
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="ghost" onClick={() => setShowApproved(v => !v)}>
              {showApproved ? 'Ukryj zatwierdzone' : 'Pokaż zatwierdzone (30 dni)'}
            </Button>
            {reviewable.length > 0 && (
              <Button size="sm" disabled={busy === 'bulk' || !chosen.length} onClick={() => approve(chosen.map(r => r.id))}>
                {busy === 'bulk' ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <CheckCheck className="mr-1 h-4 w-4" />}
                Sprawdzone, zatwierdź{chosen.length ? ` (${chosen.length})` : ''}
              </Button>
            )}
          </div>
        </div>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-8">
                  {reviewable.length > 0 && (
                    <Checkbox
                      aria-label="Zaznacz wszystkie do sprawdzenia"
                      checked={chosen.length === reviewable.length}
                      onCheckedChange={v => setSelected(v ? new Set(reviewable.map(r => r.id)) : new Set())}
                    />
                  )}
                </TableHead>
                <TableHead>Dokument</TableHead>
                <TableHead>Data → miesiąc</TableHead>
                <TableHead className="text-right">Brutto</TableHead>
                <TableHead>Dodał · skąd · kiedy</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map(r => (
                <TableRow key={r.id}>
                  <TableCell>
                    {r.status === 'to_review' && (!sales || canInvoice) && (
                      <Checkbox aria-label="Zaznacz do zatwierdzenia" checked={selected.has(r.id)} onCheckedChange={v => toggle(r.id, !!v)} />
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="max-w-[170px] truncate font-medium" title={r.number ?? undefined}>
                      {r.number ?? '—'}
                    </div>
                    <div className="max-w-[170px] truncate text-xs text-muted-foreground">{r.counterparty ?? (sales ? 'nabywca nieodczytany' : 'sprzedawca nieodczytany')}</div>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <div>{fmtDate(r.sale_date ?? r.issue_date ?? r.created_at)}</div>
                    {r.month && <div className="text-xs text-muted-foreground">→ {monthLabel(r.month)}</div>}
                    {r.settled.length > 0 && (
                      <Badge variant="outline" className="mt-1 border-destructive text-destructive" title={r.settled.map(s => s.label).join('\n')}>
                        okres rozliczony
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {money(r.gross, r.currency)}
                    {r.payment_method && r.payment_method in SPOT_METHOD_LABEL && (
                      <div className="text-xs text-muted-foreground">zapłacono: {SPOT_METHOD_LABEL[r.payment_method as SpotMethod]}</div>
                    )}
                  </TableCell>
                  <TableCell className="text-sm">
                    <div className="max-w-[160px] truncate">{r.uploaded_by_name ?? '—'}</div>
                    <div className="flex items-center gap-1 text-xs text-muted-foreground">
                      <Camera className="h-3 w-3 shrink-0" />
                      {r.document_type === 'receipt' ? 'paragon' : 'zdjęcie'} · {SOURCE[r.source ?? ''] ?? 'Moje dokumenty'}
                    </div>
                    <div className="text-xs text-muted-foreground">{fmtDateTime(r.created_at)}</div>
                  </TableCell>
                  <TableCell className="min-w-[200px] max-w-[300px] whitespace-normal align-top">
                    <Badge variant="outline" className={`whitespace-nowrap font-normal ${STATUS[r.status].cls}`}>
                      {STATUS[r.status].label}
                    </Badge>
                    {r.status === 'approved' && r.reviewed_by_name && (
                      <div className="mt-1 text-xs text-muted-foreground">
                        {r.reviewed_by_name}
                        {r.reviewed_at ? `, ${fmtDateTime(r.reviewed_at)}` : ''}
                      </div>
                    )}
                    {r.status === 'error' && r.error && <div className="mt-1 whitespace-normal break-words text-xs text-destructive">{r.error}</div>}
                    {r.status === 'to_review' && r.doubts && r.doubts.length > 0 && (
                      <ul className="mt-1 list-disc space-y-0.5 whitespace-normal break-words pl-4 text-xs text-amber-800 dark:text-amber-200">
                        {r.doubts.map(d => (
                          <li key={d}>{d}</li>
                        ))}
                      </ul>
                    )}
                    {!sales && r.status === 'error' && (
                      <div className="mt-2 flex flex-wrap gap-2">
                        <Button size="sm" variant="outline" disabled={busy === r.id} onClick={() => toPurchase(r)}>
                          {busy === r.id ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <RotateCw className="mr-1 h-4 w-4" />}
                          Odczytaj ponownie
                        </Button>
                        {notPurchase(r.error) && (
                          <Button size="sm" variant="outline" disabled={busy === r.id} onClick={() => toPurchase(r, true)}>
                            <CheckCircle2 className="mr-1 h-4 w-4" />
                            To jednak nasz zakup – dodaj mimo to
                          </Button>
                        )}
                        <Button size="sm" variant="outline" className="text-destructive" disabled={!!busy && busy.startsWith(r.id)} onClick={() => setRemoving(r)}>
                          <Trash2 className="mr-1 h-4 w-4" />
                          Видалити / це не наш документ
                        </Button>
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="w-[1%] text-right">
                    <div className="flex flex-col items-end gap-1">
                      {r.file_url && (
                        <Button asChild size="sm" variant="ghost" className="h-7 px-2 text-xs" title="Zdjęcie dokumentu">
                          <a href={r.file_url} target="_blank" rel="noreferrer">
                            <ExternalLink className="mr-1 h-3.5 w-3.5" />
                            Zdjęcie
                          </a>
                        </Button>
                      )}
                      {r.invoice_id && (
                        <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => open(r)}>
                          <FilePen className="mr-1 h-3.5 w-3.5" />
                          {r.status === 'approved' ? 'Otwórz' : 'Sprawdź'}
                        </Button>
                      )}
                      {r.status === 'to_review' && (!sales || canInvoice) && (
                        <Button size="sm" className="h-7 px-2 text-xs" disabled={busy === 'bulk'} onClick={() => approve([r.id])}>
                          <CheckCircle2 className="mr-1 h-3.5 w-3.5" />
                          Zatwierdź
                        </Button>
                      )}
                      {sales && canInvoice && !r.invoice_id && r.status === 'error' && (
                        <Button size="sm" variant="outline" className="h-7 px-2 text-xs" disabled={busy === r.id} onClick={() => toDraft(r)}>
                          {busy === r.id ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <FilePen className="mr-1 h-3.5 w-3.5" />}
                          Przygotuj szkic
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
              {!rows.length && (
                <TableRow>
                  <TableCell colSpan={7} className="py-6 text-center text-sm text-muted-foreground">
                    Nic nie czeka na sprawdzenie.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
        <AlertDialog open={!!removing} onOpenChange={o => !o && setRemoving(null)}>
          <AlertDialogContent className="sm:max-w-md">
            <AlertDialogHeader>
              <AlertDialogTitle>Видалити цей документ із Закупівель?</AlertDialogTitle>
              <AlertDialogDescription className="break-words">
                {removing?.counterparty ? `${removing.counterparty} · ` : ''}
                {removing ? `${fmtDate(removing.issue_date ?? removing.created_at)} · ${money(removing.gross, removing.currency)}. ` : ''}
                Документ не потрапить до витрат компанії. Можна залишити файл у «Мої документи» (позначений як необліковий) або видалити його повністю.
              </AlertDialogDescription>
            </AlertDialogHeader>
            {/* Przyciski jeden pod drugim (pełna szerokość, tekst się zawija) – w jednym rzędzie nie mieściły się w oknie */}
            <AlertDialogFooter className="gap-2 sm:flex-col-reverse sm:justify-start sm:gap-2">
              <AlertDialogCancel className="w-full" disabled={!!busy}>
                Скасувати
              </AlertDialogCancel>
              <Button variant="destructive" className="h-auto min-h-9 w-full whitespace-normal" disabled={!!busy} onClick={() => removing && remove(removing, false)}>
                {busy === `${removing?.id}:all` ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null}
                Видалити повністю (з файлом)
              </Button>
              <Button className="h-auto min-h-9 w-full whitespace-normal" disabled={!!busy} onClick={() => removing && remove(removing, true)}>
                {busy === `${removing?.id}:keep` ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null}
                Видалити із Закупівель, файл залишити
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </>
  )
}
