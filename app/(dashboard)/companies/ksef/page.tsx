'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { APP_LOCALE } from '@/lib/country'
import { FileDown, Loader2, RefreshCw, Search, Settings2 } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useApp } from '@/lib/context'
import { KPIR_CATEGORIES } from '@/lib/ksef/inbox-types'
import { KSEF_LINK_ORDER, KSEF_VIA_LABEL, type KsefLinkState, type KsefLinkStatus } from '@/lib/ksef/office-status-core'
import type { KsefOfficeFeatures } from '@/lib/ksef/office-features'
import { KsefOfficeSettingsDialog } from '@/components/ksef-inbox/ksef-office-settings-dialog'
import { groupForBulkBooking, type UnbookedInvoice } from '@/lib/ksef/office-unbooked-core'
import { ClientsPageTabs } from '@/components/nav/page-tabs'

interface ClientRow {
  id: string
  name: string
  nip: string | null
  pelna: boolean
  status: KsefLinkStatus | null
  unbooked: number
  to_clarify: number
  client_answered: number
  client_waiting: number
  not_mine: number
}

interface Resp {
  features: KsefOfficeFeatures
  global?: KsefOfficeFeatures
  mine?: KsefOfficeFeatures
  clients: ClientRow[]
  invoices: UnbookedInvoice[]
  truncated?: boolean
  today?: string
  error?: string
}

const STATE_CLS: Record<KsefLinkState, string> = {
  none: 'bg-muted text-muted-foreground',
  expired: 'bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-200',
  error: 'bg-orange-100 text-orange-800 dark:bg-orange-500/20 dark:text-orange-200',
  expiring: 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200',
  ok: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200',
}

const money = (v: number, c: string | null) =>
  `${Number(v ?? 0).toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${c || 'PLN'}`
const datePl = (d: string | null) => (d ? d.slice(0, 10).split('-').reverse().join('.') : '—')
const catLabel = (k: string | null) => KPIR_CATEGORIES.find(c => c.key === k)?.label ?? ''

/**
 * Panel biura → „KSeF klientów”: (1) „Połączenia” – kto ma połączenie z KSeF i komu wygasa token,
 * (2) „Do zaksięgowania” – niezaksięgowane faktury zakupowe z KSeF wszystkich klientów w jednym miejscu.
 * Każdą zakładkę superadmin może wyłączyć w /nimda/funkcje-ksef.
 */
export default function KsefClientsPage() {
  const router = useRouter()
  const { userCompanies, setActiveCompany } = useApp()
  const [data, setData] = useState<Resp | null>(null)
  const [loading, setLoading] = useState(false)
  const [q, setQ] = useState('')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [booking, setBooking] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const r = await fetch('/api/office/ksef', { cache: 'no-store' })
      const d = (await r.json().catch(() => ({}))) as Resp
      if (!r.ok) throw new Error(d.error ?? 'Nie udało się wczytać')
      setData(d)
      setSelected(new Set())
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => {
    void load()
  }, [load])

  const openCompany = (id: string, href: string) => {
    const c = userCompanies.find(x => x.id === id)
    if (c) setActiveCompany(c)
    router.push(href)
  }

  const needle = q.trim().toLowerCase()
  const clients = useMemo(
    () =>
      [...(data?.clients ?? [])]
        .filter(c => !needle || c.name.toLowerCase().includes(needle) || (c.nip ?? '').includes(needle))
        .sort(
          (a, b) =>
            (a.status ? KSEF_LINK_ORDER[a.status.state] : 9) - (b.status ? KSEF_LINK_ORDER[b.status.state] : 9) ||
            a.name.localeCompare(b.name, 'pl'),
        ),
    [data, needle],
  )
  const invoices = useMemo(
    () =>
      (data?.invoices ?? []).filter(
        i =>
          !needle ||
          i.company_name.toLowerCase().includes(needle) ||
          (i.seller_name ?? '').toLowerCase().includes(needle) ||
          (i.invoice_number ?? '').toLowerCase().includes(needle),
      ),
    [data, needle],
  )
  const counts = useMemo(() => {
    const c: Record<KsefLinkState, number> = { none: 0, expired: 0, error: 0, expiring: 0, ok: 0 }
    for (const r of data?.clients ?? []) if (r.status) c[r.status.state]++
    return c
  }, [data])

  const plan = useMemo(() => groupForBulkBooking(invoices.filter(i => selected.has(i.id))), [invoices, selected])
  const toggle = (id: string) =>
    setSelected(s => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  const selectWithHint = () =>
    setSelected(
      new Set(
        invoices
          .filter(i => i.hint && !i.pelna && i.review_status !== 'to_clarify' && i.own_check !== 'ask')
          .map(i => i.id),
      ),
    )

  const bookSelected = async () => {
    if (!plan.groups.length) return
    setBooking(true)
    let ok = 0
    const errors: string[] = []
    try {
      for (const g of plan.groups) {
        const r = await fetch('/api/ksef/inbox/book-bulk', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ company_id: g.company_id, ids: g.ids, kpir_category: g.kpir_category }),
        })
        const d = await r.json().catch(() => ({}))
        if (r.ok) ok += Number(d.booked ?? g.ids.length)
        else errors.push(`${g.company_name}: ${d.error ?? 'błąd'}`)
      }
      if (ok) toast.success(`Zaksięgowano ${ok} faktur`)
      if (errors.length) toast.error(errors.join('\n'))
      await load()
    } finally {
      setBooking(false)
    }
  }

  const f = data?.features
  const showStatus = !!f?.status
  const showUnbooked = !!f?.unbooked

  return (
    <div className="space-y-4">
      <ClientsPageTabs />
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="flex items-center gap-2 text-2xl font-semibold">
          <FileDown className="h-6 w-6" /> KSeF klientów
        </h1>
        <div className="ml-auto flex items-center gap-2">
          <div className="relative">
            <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              className="w-56 pl-8"
              placeholder="Szukaj firmy, sprzedawcy…"
              value={q}
              onChange={e => setQ(e.target.value)}
            />
          </div>
          <Button variant="outline" size="sm" onClick={() => setSettingsOpen(true)} disabled={!data?.mine}>
            <Settings2 className="mr-1 h-4 w-4" /> Ustawienia
          </Button>
          <Button variant="outline" size="sm" onClick={load} disabled={loading}>
            {loading ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-1 h-4 w-4" />}
            Odśwież
          </Button>
        </div>
      </div>

      {data && !showStatus && !showUnbooked && (
        <Card>
          <CardContent className="py-8 text-center text-sm text-muted-foreground">
            {data.global && !data.global.status && !data.global.unbooked
              ? 'Funkcje „KSeF klientów” są tymczasowo wyłączone przez administratora MiSK.'
              : 'Obie zakładki masz wyłączone. Włączysz je przyciskiem „Ustawienia”.'}
          </CardContent>
        </Card>
      )}

      {!data && loading && <p className="text-sm text-muted-foreground">Wczytuję…</p>}

      {data && (showStatus || showUnbooked) && (
        <Tabs key={`${showStatus}-${showUnbooked}`} defaultValue={showStatus ? 'status' : 'unbooked'}>
          <TabsList>
            {showStatus && <TabsTrigger value="status">Połączenia</TabsTrigger>}
            {showUnbooked && <TabsTrigger value="unbooked">Do zaksięgowania ({data.invoices.length})</TabsTrigger>}
          </TabsList>

          {showStatus && (
            <TabsContent value="status" className="space-y-3">
              <div className="flex flex-wrap gap-2 text-xs">
                <Badge variant="outline" className={STATE_CLS.none}>
                  Brak połączenia: {counts.none}
                </Badge>
                <Badge variant="outline" className={STATE_CLS.expired}>
                  Token wygasł: {counts.expired}
                </Badge>
                <Badge variant="outline" className={STATE_CLS.error}>
                  Błąd pobierania: {counts.error}
                </Badge>
                <Badge variant="outline" className={STATE_CLS.expiring}>
                  Wygasa wkrótce: {counts.expiring}
                </Badge>
                <Badge variant="outline" className={STATE_CLS.ok}>
                  Działa: {counts.ok}
                </Badge>
              </div>
              <Card>
                <CardContent className="p-0">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Firma</TableHead>
                        <TableHead>Połączenie z KSeF</TableHead>
                        <TableHead>Ostatnie pobieranie</TableHead>
                        <TableHead className="text-right">Niezaksięgowane</TableHead>
                        <TableHead className="text-right">Do wyjaśnienia</TableHead>
                        <TableHead />
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {clients.map(c => (
                        <TableRow key={c.id}>
                          <TableCell>
                            <p className="font-medium">{c.name}</p>
                            <p className="text-xs text-muted-foreground">{c.nip ?? ''}</p>
                          </TableCell>
                          <TableCell>
                            {c.status && (
                              <>
                                <Badge variant="outline" className={STATE_CLS[c.status.state]}>
                                  {c.status.label}
                                </Badge>
                                <p className="mt-1 text-xs text-muted-foreground">
                                  {c.status.via ? KSEF_VIA_LABEL[c.status.via] : ''}
                                  {c.status.via && c.status.validUntil ? ` · do ${datePl(c.status.validUntil)}` : ''}
                                  {c.status.via && !c.status.canWrite ? ' · tylko odczyt' : ''}
                                </p>
                                {c.status.state !== 'ok' && <p className="text-xs">{c.status.next}</p>}
                              </>
                            )}
                          </TableCell>
                          <TableCell className="text-xs">
                            {c.status?.lastRunAt ? datePl(c.status.lastRunAt) : '—'}
                            {c.status?.lastRunMessage && (
                              <p
                                className="max-w-[220px] truncate text-muted-foreground"
                                title={c.status.lastRunMessage}
                              >
                                {c.status.lastRunMessage}
                              </p>
                            )}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">{c.unbooked || '—'}</TableCell>
                          <TableCell className="text-right text-xs tabular-nums">
                            {c.to_clarify || '—'}
                            {c.client_answered > 0 && (
                              <p className="text-emerald-700 dark:text-emerald-300">
                                klient odpowiedział: {c.client_answered}
                              </p>
                            )}
                            {c.client_waiting > 0 && (
                              <p className="text-rose-700 dark:text-rose-300">czeka na klienta: {c.client_waiting}</p>
                            )}
                            {c.not_mine > 0 && (
                              <button
                                type="button"
                                className="text-rose-700 underline hover:no-underline dark:text-rose-300"
                                onClick={() => openCompany(c.id, '/ksef?status=not_mine')}
                              >
                                „nie moja faktura”: {c.not_mine}
                              </button>
                            )}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-right">
                            <Button size="sm" variant="ghost" onClick={() => openCompany(c.id, '/integrations/ksef')}>
                              Ustawienia KSeF
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => openCompany(c.id, '/invoices?tab=purchases')}
                            >
                              Faktury
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                      {!clients.length && (
                        <TableRow>
                          <TableCell colSpan={6} className="py-8 text-center text-sm text-muted-foreground">
                            Brak firm
                          </TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            </TabsContent>
          )}

          {showUnbooked && (
            <TabsContent value="unbooked" className="space-y-3">
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">
                    Niezaksięgowane faktury zakupowe z KSeF wszystkich klientów
                  </CardTitle>
                  <CardDescription>
                    Zaznacz faktury z podpowiedzią i kliknij „Zaksięguj zaznaczone wg podpowiedzi” – każda trafi do
                    kategorii, w której ostatnio księgowano fakturę tego dostawcy w tej firmie. Faktury bez podpowiedzi
                    i firm z pełną księgowością otwórz i zaksięguj pojedynczo.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button size="sm" variant="outline" onClick={selectWithHint}>
                      Zaznacz wszystkie z podpowiedzią
                    </Button>
                    <Button size="sm" disabled={!plan.groups.length || booking} onClick={bookSelected}>
                      {booking && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
                      Zaksięguj zaznaczone wg podpowiedzi ({plan.bookable})
                    </Button>
                    {plan.skipped > 0 && (
                      <span className="text-xs text-muted-foreground">
                        {plan.skipped} zaznaczonych bez podpowiedzi albo czeka na odpowiedź klienta – zaksięguj je
                        pojedynczo („Otwórz”)
                      </span>
                    )}
                  </div>
                  {data.truncated && (
                    <p className="text-xs text-amber-700 dark:text-amber-300">
                      Pokazujemy 1000 najnowszych faktur. Zaksięguj je, a po „Odśwież” pojawią się kolejne.
                    </p>
                  )}
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-8" />
                        <TableHead>Firma</TableHead>
                        <TableHead>Data</TableHead>
                        <TableHead>Sprzedawca / numer</TableHead>
                        <TableHead className="text-right">Brutto</TableHead>
                        <TableHead>Podpowiedź</TableHead>
                        <TableHead />
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {invoices.map(i => (
                        <TableRow key={i.id} data-state={selected.has(i.id) ? 'selected' : undefined}>
                          <TableCell>
                            <Checkbox
                              checked={selected.has(i.id)}
                              onCheckedChange={() => toggle(i.id)}
                              aria-label="Zaznacz"
                            />
                          </TableCell>
                          <TableCell className="max-w-[180px] truncate">{i.company_name}</TableCell>
                          <TableCell className="whitespace-nowrap tabular-nums">{datePl(i.issue_date)}</TableCell>
                          <TableCell>
                            <p className="max-w-[240px] truncate">{i.seller_name ?? '—'}</p>
                            <p className="text-xs text-muted-foreground">{i.invoice_number}</p>
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-right tabular-nums">
                            {money(i.gross_amount, i.currency)}
                          </TableCell>
                          <TableCell className="text-xs">
                            {i.pelna ? (
                              <span className="text-muted-foreground">pełna księgowość – zaksięguj pojedynczo</span>
                            ) : i.hint ? (
                              <span title={`Tak zaksięgowano ${i.hint_count} faktur tego dostawcy`}>
                                {catLabel(i.hint)}
                              </span>
                            ) : (
                              <span className="text-muted-foreground">brak – nowy dostawca</span>
                            )}
                            {i.own_check === 'ask' && (
                              <Badge
                                variant="outline"
                                className="ml-1 border-rose-300 text-[10px] text-rose-700 dark:text-rose-300"
                                title="Faktura jest zapłacona, ale tej płatności nie ma na koncie firmy. Czekamy na odpowiedź klienta; możesz ją też zaksięgować pojedynczo."
                              >
                                czy to zakup firmy?
                              </Badge>
                            )}
                            {i.review_status === 'to_clarify' && (
                              <Badge variant="outline" className="ml-1 text-[10px]">
                                do wyjaśnienia
                              </Badge>
                            )}
                          </TableCell>
                          <TableCell className="text-right">
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => openCompany(i.company_id, `/ksef/${i.id}`)}
                            >
                              Otwórz
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                      {!invoices.length && (
                        <TableRow>
                          <TableCell colSpan={7} className="py-8 text-center text-sm text-muted-foreground">
                            Wszystkie faktury zakupowe z KSeF są zaksięgowane.
                          </TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            </TabsContent>
          )}
        </Tabs>
      )}
      {data?.global && data?.mine && (
        <KsefOfficeSettingsDialog
          open={settingsOpen}
          onOpenChange={setSettingsOpen}
          global={data.global}
          mine={data.mine}
          onSaved={load}
        />
      )}
    </div>
  )
}
