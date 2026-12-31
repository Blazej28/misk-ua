'use client'

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { canUseAccountantMode } from '@/lib/view-mode'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { Textarea } from '@/components/ui/textarea'
import { StickyXScroll } from '@/components/ui/sticky-x-scroll'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ExternalLink, FileText, Loader2, MoreHorizontal, RefreshCw, Search, Sparkles } from 'lucide-react'
import { FlowStatusBadge, postFlowStatus } from '@/components/documents/flow-status'
import { FLOW_STATUSES, type FlowItem, type FlowSource, type FlowStatus } from '@/lib/documents/flow'
import {
  FLOW_CURRENCY,
  FLOW_LOCALE,
  FLOW_SOURCE_LABELS,
  FLOW_STATUS_LABELS,
  FLOW_TEXTS,
  E_INVOICE_SYSTEM,
  MANUAL_E_INVOICE_BOOKING,
  purchaseInvoiceHref,
} from '@/lib/documents/flow-texts'
import { formatDate } from '@/lib/utils'

type Counts = Record<FlowStatus, number> & { open: number; all: number }
type Filter = 'open' | 'all' | FlowStatus

const SOURCES: FlowSource[] = [
  'upload',
  'whatsapp',
  'email',
  ...(E_INVOICE_SYSTEM ? (['ksef'] as FlowSource[]) : []),
  'other',
]

const money = (v: number | null, cur: string | null) =>
  v === null
    ? '—'
    : `${v.toLocaleString(FLOW_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur || FLOW_CURRENCY}`

/**
 * „Wszystkie dokumenty” (panel księgowej): dokumenty klientów z panelu WWW, WhatsApp, e-maila i faktury
 * zakupu z KSeF z jednym statusem: Otrzymany → Do weryfikacji → (Wymaga wyjaśnienia) → Zatwierdzony → Zaksięgowany.
 */
function AllDocumentsView() {
  const { viewMode, setViewMode, currentUser, activeCompany } = useApp()
  const router = useRouter()
  const canAccountant = canUseAccountantMode(currentUser?.role, currentUser?.company_accountant)

  // Lista jest w panelu księgowej. W trybie użytkownika (np. po kliknięciu powiadomienia dla księgowej
  // albo otwarciu zapamiętanego adresu) księgowa przechodzi na ten widok bez zmiany swojego trybu domyślnego,
  // a klient trafia do „Moich dokumentów” zamiast pustej strony z komunikatem.
  useEffect(() => {
    if (viewMode !== 'client' || !currentUser) return
    if (canAccountant) setViewMode('accountant', { persist: false })
    else router.replace('/client/documents')
  }, [viewMode, currentUser, canAccountant, setViewMode, router])
  const activeCompanyId = activeCompany?.id ?? null
  const fromOffice = useSearchParams()?.get('scope') === 'mine'
  const [scope, setScope] = useState<'company' | 'mine'>('company')
  const [filter, setFilter] = useState<Filter>('open')
  const [source, setSource] = useState<string>('all')
  const [search, setSearch] = useState('')
  const [items, setItems] = useState<FlowItem[]>([])
  const [counts, setCounts] = useState<Counts | null>(null)
  const [truncated, setTruncated] = useState(false)
  const [reviewer, setReviewer] = useState(false)
  const [loading, setLoading] = useState(true)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [clarify, setClarify] = useState<FlowItem[] | null>(null)
  const [clarifyNote, setClarifyNote] = useState('')

  useEffect(() => {
    // Bez wybranej firmy albo z Panelu biura (?scope=mine) od razu wszystkie firmy księgowej
    setScope(activeCompanyId && !fromOffice ? 'company' : 'mine')
  }, [activeCompanyId, fromOffice])

  const load = useCallback(async () => {
    if (scope === 'company' && !activeCompanyId) {
      setItems([])
      setCounts(null)
      setLoading(false)
      return
    }
    setLoading(true)
    try {
      const p = new URLSearchParams({ status: filter, source })
      if (scope === 'mine') p.set('scope', 'mine')
      else p.set('companyId', activeCompanyId!)
      const res = await fetch(`/api/documents/inbox?${p.toString()}`, { cache: 'no-store' })
      const j = await res.json()
      if (!res.ok) throw new Error(j.error || FLOW_TEXTS.loadError)
      setItems(j.items ?? [])
      setCounts(j.counts ?? null)
      setTruncated(!!j.truncated)
      setReviewer(!!j.reviewer)
      setSelected(new Set())
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [scope, activeCompanyId, filter, source])

  useEffect(() => {
    load()
  }, [load])

  const keyOf = (i: FlowItem) => `${i.kind}:${i.id}`
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return items
    return items.filter(i => [i.name, i.company_name, i.status_note].some(v => v?.toLowerCase().includes(q)))
  }, [items, search])

  const change = async (targets: FlowItem[], status: FlowStatus, note?: string) => {
    if (!targets.length) return
    setBusy(true)
    try {
      const j = await postFlowStatus(
        targets.map(t => ({ kind: t.kind, id: t.id })),
        status,
        note,
      )
      toast.success(
        `${FLOW_TEXTS.saved}: ${FLOW_STATUS_LABELS[status]}${targets.length > 1 ? ` (${j.updated ?? 0})` : ''}`,
      )
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  // ⋯ → „Przeanalizuj ponownie (AI)”: nowy odczyt pliku (rodzaj, kwoty; lista płac → Kadry, faktura → Zakupy)
  const reanalyze = async (i: FlowItem) => {
    setBusy(true)
    const t = toast.loading(FLOW_TEXTS.reanalyzeBusy)
    try {
      const res = await fetch(`/api/documents/${i.id}/reanalyze`, { method: 'POST' })
      const j = await res.json().catch(() => ({}))
      toast.dismiss(t)
      if (!res.ok || !j.success) throw new Error(j.error || FLOW_TEXTS.reanalyzeError)
      if (j.read_failed) toast.error(FLOW_TEXTS.reanalyzeStillFailed, { duration: 10000 })
      else
        toast.success(j.message ? `${FLOW_TEXTS.reanalyzeDone}. ${j.message}` : FLOW_TEXTS.reanalyzeDone, {
          duration: 9000,
        })
      if (j.warning) toast.warning(j.warning, { duration: 12000 })
      await load()
    } catch (e) {
      toast.dismiss(t)
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const ask = (targets: FlowItem[], status: FlowStatus) => {
    if (status === 'to_clarify') {
      setClarifyNote('')
      setClarify(targets)
    } else change(targets, status)
  }

  const selectedItems = shown.filter(i => selected.has(keyOf(i)))
  const toggle = (i: FlowItem) =>
    setSelected(prev => {
      const next = new Set(prev)
      const k = keyOf(i)
      if (next.has(k)) next.delete(k)
      else next.add(k)
      return next
    })

  if (viewMode === 'client') {
    return (
      <div className="p-6">
        <Card>
          <CardContent className="p-6 text-center text-muted-foreground">
            {FLOW_TEXTS.onlyForAccountants}{' '}
            <Link className="underline" href="/client/documents">
              {FLOW_TEXTS.myDocuments}
            </Link>
          </CardContent>
        </Card>
      </div>
    )
  }

  const tabs: { key: Filter; label: string; count?: number }[] = [
    { key: 'open', label: FLOW_TEXTS.filterOpen, count: counts?.open },
    ...FLOW_STATUSES.map(s => ({ key: s as Filter, label: FLOW_STATUS_LABELS[s], count: counts?.[s] })),
    { key: 'all', label: FLOW_TEXTS.filterAll, count: counts?.all },
  ]

  const statusMenu = (targets: FlowItem[]) =>
    FLOW_STATUSES.filter(s => targets.length > 1 || s !== targets[0]?.status).map(s => {
      const ksefBooked =
        !MANUAL_E_INVOICE_BOOKING && s === 'booked' && targets.some(t => t.kind === 'ksef' || t.ksef_invoice_id)
      return (
        <DropdownMenuItem
          key={s}
          disabled={busy || !reviewer || ksefBooked}
          title={ksefBooked ? FLOW_TEXTS.bookedOnlyInBooks : undefined}
          onClick={() => ask(targets, s)}
        >
          {FLOW_STATUS_LABELS[s]}
        </DropdownMenuItem>
      )
    })

  return (
    <div className="space-y-4 p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-3xl">
          <h1 className="text-2xl font-bold tracking-tight">{FLOW_TEXTS.pageTitle}</h1>
          <p className="text-sm text-muted-foreground">{FLOW_TEXTS.pageIntro}</p>
        </div>
        <div className="flex gap-2">
          <Select value={scope} onValueChange={v => setScope(v as 'company' | 'mine')}>
            <SelectTrigger className="w-[220px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="company" disabled={!activeCompanyId}>
                {FLOW_TEXTS.scopeCompany}
                {activeCompany?.name ? `: ${activeCompany.name}` : ''}
              </SelectItem>
              <SelectItem value="mine">{FLOW_TEXTS.scopeMine}</SelectItem>
            </SelectContent>
          </Select>
          <Button variant="outline" size="icon" onClick={load} title={FLOW_TEXTS.refresh}>
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {tabs.map(t => (
          <Button
            key={t.key}
            size="sm"
            variant={filter === t.key ? 'default' : 'outline'}
            onClick={() => setFilter(t.key)}
          >
            {t.label}
            {t.count !== undefined && (
              <Badge variant="secondary" className="ml-2">
                {t.count}
              </Badge>
            )}
          </Button>
        ))}
      </div>

      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            className="pl-8"
            placeholder={FLOW_TEXTS.search}
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>
        <Select value={source} onValueChange={setSource}>
          <SelectTrigger className="w-[200px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{FLOW_TEXTS.allSources}</SelectItem>
            {SOURCES.map(s => (
              <SelectItem key={s} value={s}>
                {FLOW_SOURCE_LABELS[s]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {reviewer && selectedItems.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button disabled={busy}>
                {busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
                {FLOW_TEXTS.setStatus} – {FLOW_TEXTS.selected(selectedItems.length)}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">{statusMenu(selectedItems)}</DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      {scope === 'company' && !activeCompanyId ? (
        <Card>
          <CardContent className="p-6 text-center text-muted-foreground">{FLOW_TEXTS.chooseCompany}</CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="p-0">
            {/* Jedno przewijanie strony; poziomy pasek przyklejony do dołu ekranu */}
            <StickyXScroll>
              <Table containerClassName="overflow-visible">
                <TableHeader>
                  <TableRow>
                    {reviewer && (
                      <TableHead className="w-8">
                        <Checkbox
                          aria-label="Zaznacz wszystkie dokumenty"
                          checked={shown.length > 0 && selectedItems.length === shown.length}
                          onCheckedChange={v => setSelected(v ? new Set(shown.map(keyOf)) : new Set())}
                        />
                      </TableHead>
                    )}
                    <TableHead>{FLOW_TEXTS.colDate}</TableHead>
                    {scope === 'mine' && <TableHead>{FLOW_TEXTS.colCompany}</TableHead>}
                    <TableHead>{FLOW_TEXTS.colDocument}</TableHead>
                    <TableHead>{FLOW_TEXTS.colSource}</TableHead>
                    <TableHead className="text-right">{FLOW_TEXTS.colAmount}</TableHead>
                    <TableHead>{FLOW_TEXTS.colStatus}</TableHead>
                    <TableHead className="w-10" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loading ? (
                    <TableRow>
                      <TableCell colSpan={8} className="py-10 text-center">
                        <Loader2 className="mx-auto h-5 w-5 animate-spin text-muted-foreground" />
                      </TableCell>
                    </TableRow>
                  ) : shown.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={8} className="py-10 text-center text-muted-foreground">
                        {FLOW_TEXTS.empty}
                      </TableCell>
                    </TableRow>
                  ) : (
                    shown.map(i => (
                      <TableRow key={keyOf(i)}>
                        {reviewer && (
                          <TableCell>
                            <Checkbox
                              aria-label={`Zaznacz dokument ${i.name}`}
                              checked={selected.has(keyOf(i))}
                              onCheckedChange={() => toggle(i)}
                            />
                          </TableCell>
                        )}
                        <TableCell className="whitespace-nowrap text-sm">
                          {i.created_at ? formatDate(i.created_at) : '—'}
                        </TableCell>
                        {scope === 'mine' && <TableCell className="text-sm">{i.company_name ?? '—'}</TableCell>}
                        <TableCell className="max-w-[360px]">
                          <div className="flex items-start gap-2">
                            <FileText className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                            <div className="min-w-0">
                              <p className="truncate font-medium" title={i.name}>
                                {i.name}
                              </p>
                              {i.status_note && (i.status === 'to_clarify' || i.status === 'to_verify') && (
                                <p className="line-clamp-2 text-xs text-muted-foreground">
                                  {i.status === 'to_clarify'
                                    ? FLOW_TEXTS.noteFromAccountant
                                    : FLOW_TEXTS.answerFromClient}
                                  : {i.status_note}
                                </p>
                              )}
                            </div>
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline">{FLOW_SOURCE_LABELS[i.source]}</Badge>
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-right text-sm">
                          {money(i.amount, i.currency)}
                        </TableCell>
                        <TableCell>
                          <FlowStatusBadge status={i.status} />
                        </TableCell>
                        <TableCell>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button aria-label="Więcej opcji" variant="ghost" size="icon">
                                <MoreHorizontal className="h-4 w-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              {i.file_url && (
                                <DropdownMenuItem asChild>
                                  <a href={i.file_url} target="_blank" rel="noreferrer">
                                    <ExternalLink className="mr-2 h-4 w-4" /> {FLOW_TEXTS.openFile}
                                  </a>
                                </DropdownMenuItem>
                              )}
                              {i.kind === 'document' && (
                                <DropdownMenuItem asChild>
                                  <Link href={`/client/documents?doc=${i.id}`}>{FLOW_TEXTS.open}</Link>
                                </DropdownMenuItem>
                              )}
                              {i.kind === 'document' && i.file_url && (
                                <DropdownMenuItem disabled={busy} onClick={() => reanalyze(i)}>
                                  <Sparkles className="mr-2 h-4 w-4" /> {FLOW_TEXTS.reanalyze}
                                </DropdownMenuItem>
                              )}
                              {i.ksef_invoice_id && (
                                <DropdownMenuItem asChild>
                                  <Link href={purchaseInvoiceHref(i.ksef_invoice_id)}>{FLOW_TEXTS.openInvoice}</Link>
                                </DropdownMenuItem>
                              )}
                              <DropdownMenuSeparator />
                              <DropdownMenuLabel>
                                {reviewer ? FLOW_TEXTS.setStatus : FLOW_TEXTS.onlyAccountant}
                              </DropdownMenuLabel>
                              {reviewer && statusMenu([i])}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </StickyXScroll>
          </CardContent>
        </Card>
      )}
      {truncated && <p className="text-xs text-muted-foreground">{FLOW_TEXTS.truncated}</p>}

      <Dialog open={!!clarify} onOpenChange={o => !o && setClarify(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{FLOW_TEXTS.clarifyTitle}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">{FLOW_TEXTS.clarifyPrompt}</p>
          <Textarea
            value={clarifyNote}
            maxLength={2000}
            placeholder={FLOW_TEXTS.clarifyPlaceholder}
            onChange={e => setClarifyNote(e.target.value)}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setClarify(null)}>
              {FLOW_TEXTS.cancel}
            </Button>
            <Button
              disabled={busy || !clarifyNote.trim()}
              onClick={async () => {
                const t = clarify ?? []
                setClarify(null)
                await change(t, 'to_clarify', clarifyNote.trim())
              }}
            >
              {FLOW_TEXTS.send}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

export default function AllDocumentsPage() {
  return (
    <Suspense fallback={null}>
      <AllDocumentsView />
    </Suspense>
  )
}
