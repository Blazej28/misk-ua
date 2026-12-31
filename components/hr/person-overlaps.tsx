'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, CheckCircle2, Loader2, RefreshCw, RotateCcw, Users } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PO } from '@/lib/hr/person-overlap/texts'
import type { MatchKind, PersonKind, Strength } from '@/lib/hr/person-overlap/core'

export interface OverlapItem {
  id: string
  kind: 'invoice_seller' | 'duplicate'
  person_kind: PersonKind
  person_id: string
  person_label: string | null
  other_key: string
  other_label: string | null
  other_nip: string | null
  other_person_kind?: PersonKind
  other_person_id?: string
  match_kinds: MatchKind[]
  strength: Strength
  invoice_count: number
  invoice_total: number
  last_invoice_date: string | null
  status: 'open' | 'ok'
  ok_note: string | null
  ok_by_name: string | null
  ok_at: string | null
  contract_type: string | null
}

/** Link do osoby w Kadrach (karta na liście obecności albo w Pracownikach). */
export const personHref = (kind: PersonKind, id: string) =>
  kind === 'attendance' ? `/hr/attendance?tab=workers&edit=${id}` : `/hr/employees/${id}`
/** Faktury tego sprzedawcy w Zakupach (wszystkie miesiące). */
export const sellerInvoicesHref = (o: Pick<OverlapItem, 'other_nip' | 'other_label'>) =>
  `/invoices?tab=purchases&m=all&q=${encodeURIComponent(o.other_nip || o.other_label || '')}`

async function post(body: Record<string, unknown>) {
  const r = await fetch('/api/hr/person-overlaps', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.error || 'Błąd')
  return j
}

/** „To w porządku – inna usługa” z krótkim opisem; po zapisie para nie jest już ostrzegana. */
function OkForm({
  companyId,
  id,
  label = PO.okButton,
  onDone,
}: {
  companyId: string
  id: string
  label?: string
  onDone: () => void
}) {
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  if (!open)
    return (
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        <CheckCircle2 className="mr-1.5 h-4 w-4" /> {label}
      </Button>
    )
  return (
    <div className="w-full space-y-2">
      <Textarea
        value={note}
        onChange={e => setNote(e.target.value)}
        placeholder={PO.okNotePlaceholder}
        rows={2}
        className="text-sm"
      />
      <div className="flex gap-2">
        <Button
          size="sm"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            try {
              await post({ companyId, action: 'ok', id, note })
              toast.success(PO.okDone)
              onDone()
            } catch (e) {
              toast.error((e as Error).message)
            } finally {
              setBusy(false)
            }
          }}
        >
          {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} {PO.okSave}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
          ✕
        </Button>
      </div>
    </div>
  )
}

/**
 * Ostrzeżenie przy fakturze zakupu (karta faktury, okno „Zapłać”): wystawca jest też w Kadrach.
 * Bez kwot z Kadr (te widzi tylko osoba z uprawnieniem Kadry na stronie „Te same osoby”).
 */
export function PersonOverlapBanner({
  companyId,
  invoiceId,
  pay = false,
}: {
  companyId: string | null | undefined
  invoiceId: string
  pay?: boolean
}) {
  const [items, setItems] = useState<
    {
      id: string
      person_label: string | null
      contract_type: string | null
      match_kinds: MatchKind[]
      strength: Strength
    }[]
  >([])
  const [canDecide, setCanDecide] = useState(false)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (!companyId || !invoiceId) return
    let off = false
    fetch(`/api/hr/person-overlaps?companyId=${encodeURIComponent(companyId)}&invoiceId=${invoiceId}`, {
      cache: 'no-store',
    })
      .then(r => (r.ok ? r.json() : { overlaps: [] }))
      .then(d => {
        if (off) return
        setItems(d.overlaps ?? [])
        setCanDecide(!!d.canDecide)
      })
      .catch(() => undefined)
    return () => {
      off = true
    }
  }, [companyId, invoiceId, tick])
  if (!items.length || !companyId) return null
  return (
    <div className="space-y-2 print:hidden">
      {items.map(o => (
        <div
          key={o.id}
          className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm dark:border-red-900 dark:bg-red-950/30"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
            <div className="min-w-0 flex-1 space-y-1">
              <p className="font-medium text-red-800 dark:text-red-300">
                {PO.bannerTitle(o.person_label ?? '', PO.contract(o.contract_type))}
              </p>
              <p className="text-red-900/80 dark:text-red-200/80">{pay ? PO.bannerPay : PO.bannerBody}</p>
              <p className="text-xs text-muted-foreground">
                {PO.matchedBy(o.match_kinds)} · {PO.strength[o.strength]}
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {canDecide && <OkForm companyId={companyId} id={o.id} onDone={() => setTick(t => t + 1)} />}
                <Button size="sm" variant="ghost" asChild>
                  <Link href={`${PO.pageLink}?id=${o.id}`}>{PO.showSummary}</Link>
                </Button>
              </div>
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}

/** Przy karcie osoby w Kadrach: „Ta osoba wystawia firmie faktury” (i ewentualny duplikat). */
export function WorkerOverlapNote({ companyId, kind, id }: { companyId: string; kind: PersonKind; id: string }) {
  const [items, setItems] = useState<OverlapItem[]>([])
  useEffect(() => {
    let off = false
    fetch(`/api/hr/person-overlaps?companyId=${encodeURIComponent(companyId)}&personKind=${kind}&personId=${id}`, {
      cache: 'no-store',
    })
      .then(r => (r.ok ? r.json() : { overlaps: [] }))
      .then(d => !off && setItems(d.overlaps ?? []))
      .catch(() => undefined)
    return () => {
      off = true
    }
  }, [companyId, kind, id])
  const inv = items.filter(o => o.kind === 'invoice_seller')
  const dup = items.filter(o => o.kind === 'duplicate')
  if (!items.length) return null
  const n = inv.reduce((s, o) => s + o.invoice_count, 0)
  const total = inv.reduce((s, o) => s + o.invoice_total, 0)
  return (
    <div className="space-y-1 rounded-lg border border-red-300 bg-red-50 p-3 text-sm dark:border-red-900 dark:bg-red-950/30">
      {inv.length > 0 && (
        <>
          <p className="flex items-center gap-2 font-medium text-red-800 dark:text-red-300">
            <AlertTriangle className="h-4 w-4 shrink-0" /> {PO.workerTitle(n, total)}
          </p>
          <p className="text-red-900/80 dark:text-red-200/80">{PO.workerBody}</p>
        </>
      )}
      {dup.map(o => (
        <p key={o.id} className="flex items-center gap-2 text-red-800 dark:text-red-300">
          <Users className="h-4 w-4 shrink-0" /> {PO.sectionDuplicates}: {o.person_label} / {o.other_label}
        </p>
      ))}
      <Link href={PO.pageLink} className="text-xs font-medium underline">
        {PO.pageTitle}
      </Link>
    </div>
  )
}

/** Pasek nad Kadrami: ile osób czeka na sprawdzenie (link do strony „Te same osoby”). */
export function PersonOverlapAlert({ companyId }: { companyId: string | null | undefined }) {
  const [n, setN] = useState(0)
  useEffect(() => {
    if (!companyId) return
    let off = false
    fetch(`/api/hr/person-overlaps?companyId=${encodeURIComponent(companyId)}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : { overlaps: [] }))
      .then(d => !off && setN((d.overlaps ?? []).length))
      .catch(() => undefined)
    return () => {
      off = true
    }
  }, [companyId])
  if (!n) return null
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-300 bg-red-50 p-3 text-sm dark:border-red-900 dark:bg-red-950/30">
      <span className="flex items-center gap-2 text-red-800 dark:text-red-300">
        <AlertTriangle className="h-4 w-4 shrink-0" /> {PO.notifyTitle(n)}
      </span>
      <Button size="sm" variant="outline" asChild>
        <Link href={PO.pageLink}>{PO.notifyButton}</Link>
      </Button>
    </div>
  )
}

interface Summary {
  person: { kind: PersonKind; id: string; name: string; contract_type: string | null } | null
  seller: string | null
  months: { period: string; hr: number; invoices: number; bank: number }[]
  totals: { hr: number; invoices: number; invoicesPaid: number; bank: number; bankCount: number }
  invoices: {
    id: string
    number: string | null
    date: string | null
    gross: number
    currency: string | null
    paid: boolean
  }[]
}

/** Zestawienie kwot zapłaconych tej osobie z obu źródeł (Kadry i faktury) oraz przelewów z wyciągu, miesiąc po miesiącu. */
function SummaryDialog({ companyId, item, onClose }: { companyId: string; item: OverlapItem; onClose: () => void }) {
  const [data, setData] = useState<Summary | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    fetch(`/api/hr/person-overlaps/${item.id}?companyId=${encodeURIComponent(companyId)}`, { cache: 'no-store' })
      .then(async r => {
        const j = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(r.status === 403 ? PO.noAccess : j.error || 'Błąd')
        setData(j)
      })
      .catch(e => setError((e as Error).message))
  }, [companyId, item.id])
  const m = PO.money
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{PO.summaryTitle(item.person_label ?? '')}</DialogTitle>
        </DialogHeader>
        {error ? (
          <p className="text-sm text-muted-foreground">{error}</p>
        ) : !data ? (
          <div className="flex justify-center p-8">
            <Loader2 className="h-6 w-6 animate-spin" />
          </div>
        ) : (
          <div className="space-y-4 text-sm">
            <div className="grid gap-2 sm:grid-cols-3">
              <div className="rounded-lg border p-3">
                <div className="text-xs text-muted-foreground">{PO.summaryHr}</div>
                <div className="text-lg font-semibold">{m(data.totals.hr)}</div>
              </div>
              <div className="rounded-lg border p-3">
                <div className="text-xs text-muted-foreground">{PO.summaryInvoices}</div>
                <div className="text-lg font-semibold">{m(data.totals.invoices)}</div>
                <div className="text-xs text-muted-foreground">
                  {PO.summaryPaidInvoices}: {m(data.totals.invoicesPaid)}
                </div>
              </div>
              <div className="rounded-lg border p-3">
                <div className="text-xs text-muted-foreground">{PO.summaryBank}</div>
                <div className="text-lg font-semibold">{m(data.totals.bank)}</div>
                <div className="text-xs text-muted-foreground">{data.totals.bankCount} ×</div>
              </div>
            </div>
            {data.months.length > 0 && (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{PO.summaryMonth}</TableHead>
                    <TableHead className="text-right">{PO.summaryHr}</TableHead>
                    <TableHead className="text-right">{PO.summaryInvoices}</TableHead>
                    <TableHead className="text-right">{PO.summaryBank}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.months.map(r => {
                    const both = r.hr > 0 && r.invoices > 0
                    return (
                      <TableRow
                        key={r.period}
                        className={both ? 'bg-red-50 dark:bg-red-950/30' : ''}
                        title={both ? PO.summaryBoth : undefined}
                      >
                        <TableCell className="whitespace-nowrap">
                          {r.period.slice(5, 7)}.{r.period.slice(0, 4)}
                          {both && <AlertTriangle className="ml-1 inline h-3.5 w-3.5 text-red-600" />}
                        </TableCell>
                        <TableCell className="text-right">{r.hr ? m(r.hr) : '—'}</TableCell>
                        <TableCell className="text-right">{r.invoices ? m(r.invoices) : '—'}</TableCell>
                        <TableCell className="text-right">{r.bank ? m(r.bank) : '—'}</TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            )}
            <p className="text-xs text-muted-foreground">{PO.summaryHrNote}</p>
            {data.invoices.length > 0 && (
              <div className="space-y-1">
                <div className="font-medium">{PO.summaryInvoiceList}</div>
                <ul className="divide-y rounded-lg border">
                  {data.invoices.map(i => (
                    <li key={i.id} className="flex items-center justify-between gap-2 px-3 py-1.5">
                      <Link href={`/ksef/${i.id}`} className="truncate underline-offset-2 hover:underline">
                        {i.number || '—'} · {PO.date(i.date)}
                      </Link>
                      <span className="whitespace-nowrap">
                        {i.gross.toLocaleString(PO.locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}{' '}
                        {i.currency || ''}
                        {i.paid && (
                          <CheckCircle2 className="ml-1 inline h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

/** Strona w Kadrach „Te same osoby: Kadry i faktury”. */
export function PersonOverlapsPanel({ companyId, focusId }: { companyId: string; focusId?: string | null }) {
  const [items, setItems] = useState<OverlapItem[] | null>(null)
  const [showOk, setShowOk] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [summary, setSummary] = useState<OverlapItem | null>(null)
  const load = useCallback(() => {
    fetch(`/api/hr/person-overlaps?companyId=${encodeURIComponent(companyId)}&includeOk=1`, { cache: 'no-store' })
      .then(async r => {
        const j = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(j.error || 'Błąd')
        setItems(j.overlaps ?? [])
      })
      .catch(e => {
        toast.error((e as Error).message)
        setItems([])
      })
  }, [companyId])
  useEffect(load, [load])
  useEffect(() => {
    if (!focusId || !items) return
    const it = items.find(i => i.id === focusId)
    if (it?.kind === 'invoice_seller') setSummary(it)
  }, [focusId, items])

  const scan = async () => {
    setScanning(true)
    try {
      const r = await post({ companyId, action: 'scan' })
      toast.success(PO.scanDone(r.fresh ?? 0))
      load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setScanning(false)
    }
  }
  const reopen = async (id: string) => {
    try {
      await post({ companyId, action: 'reopen', id })
      load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const open = (items ?? []).filter(i => i.status === 'open')
  const ok = (items ?? []).filter(i => i.status === 'ok')
  const inv = open.filter(i => i.kind === 'invoice_seller')
  const dup = open.filter(i => i.kind === 'duplicate')

  const row = (o: OverlapItem) => (
    <li key={o.id} className={`space-y-2 p-3 ${o.id === focusId ? 'bg-amber-50 dark:bg-amber-950/20' : ''}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-0.5">
          <div className="font-medium">
            {o.kind === 'duplicate' ? PO.duplicateTitle(o.person_label ?? '', o.other_label ?? '') : o.person_label}
            <span className="ml-2 text-xs font-normal text-muted-foreground">{PO.contract(o.contract_type)}</span>
          </div>
          {o.kind === 'invoice_seller' ? (
            <div className="text-sm">
              „{o.other_label}”{o.other_nip ? ` (${o.other_nip})` : ''} – {o.invoice_count} ×{' '}
              {PO.money(o.invoice_total)}
              {o.last_invoice_date ? ` · ${PO.date(o.last_invoice_date)}` : ''}
            </div>
          ) : (
            <div className="text-sm text-muted-foreground">{PO.duplicateBody}</div>
          )}
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            <Badge
              variant={o.strength === 'sure' ? 'destructive' : 'outline'}
              className="px-1.5 py-0 text-[10px] font-normal"
            >
              {PO.strength[o.strength]}
            </Badge>
            {PO.matchedBy(o.match_kinds)}
          </div>
          {o.status === 'ok' && o.ok_at && (
            <div className="text-xs text-emerald-700 dark:text-emerald-400">
              {PO.okBy(o.ok_by_name ?? '', o.ok_at, o.ok_note)}
            </div>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {o.kind === 'invoice_seller' && (
          <>
            <Button size="sm" variant="outline" onClick={() => setSummary(o)}>
              {PO.showSummary}
            </Button>
            <Button size="sm" variant="ghost" asChild>
              <Link href={sellerInvoicesHref(o)}>{PO.showInvoices}</Link>
            </Button>
          </>
        )}
        <Button size="sm" variant="ghost" asChild>
          <Link href={personHref(o.person_kind, o.person_id)}>{PO.openPerson}</Link>
        </Button>
        {o.kind === 'duplicate' && o.other_person_kind && o.other_person_id && (
          <Button size="sm" variant="ghost" asChild>
            <Link href={personHref(o.other_person_kind, o.other_person_id)}>{o.other_label}</Link>
          </Button>
        )}
        {o.status === 'open' ? (
          <OkForm
            companyId={companyId}
            id={o.id}
            label={o.kind === 'duplicate' ? PO.duplicateOk : PO.okButton}
            onDone={load}
          />
        ) : (
          <Button size="sm" variant="ghost" onClick={() => reopen(o.id)}>
            <RotateCcw className="mr-1.5 h-4 w-4" /> {PO.reopen}
          </Button>
        )}
      </div>
    </li>
  )

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-3xl space-y-1">
          <h1 className="text-2xl font-semibold">{PO.pageTitle}</h1>
          <p className="text-sm text-muted-foreground">{PO.pageIntro}</p>
        </div>
        <Button onClick={scan} disabled={scanning}>
          {scanning ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
          {scanning ? PO.scanning : PO.scanNow}
        </Button>
      </div>
      {items === null ? (
        <div className="flex justify-center p-10">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : (
        <>
          {!open.length && <p className="rounded-lg border p-4 text-sm text-muted-foreground">{PO.emptyOpen}</p>}
          {inv.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <AlertTriangle className="h-5 w-5 text-red-600" /> {PO.sectionInvoices} ({inv.length})
                </CardTitle>
                <CardDescription>{PO.bannerBody}</CardDescription>
              </CardHeader>
              <CardContent>
                <ul className="divide-y rounded-lg border">{inv.map(row)}</ul>
              </CardContent>
            </Card>
          )}
          {dup.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <Users className="h-5 w-5 text-amber-700 dark:text-amber-400" /> {PO.sectionDuplicates} ({dup.length})
                </CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="divide-y rounded-lg border">{dup.map(row)}</ul>
              </CardContent>
            </Card>
          )}
          {ok.length > 0 && (
            <div>
              <Button variant="ghost" size="sm" onClick={() => setShowOk(v => !v)}>
                {PO.showChecked(ok.length)}
              </Button>
              {showOk && <ul className="mt-2 divide-y rounded-lg border">{ok.map(row)}</ul>}
            </div>
          )}
        </>
      )}
      {summary && <SummaryDialog companyId={companyId} item={summary} onClose={() => setSummary(null)} />}
    </div>
  )
}
