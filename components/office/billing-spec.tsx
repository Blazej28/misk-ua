'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, ChevronDown, ChevronLeft, ChevronRight, FileText, Loader2, Settings2 } from 'lucide-react'
import { toast } from 'sonner'
import { KSEF_STATUS } from '@/components/invoicing/api'
import { ServiceFeeDialog } from '@/components/invoicing/service-fee-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { api } from '@/lib/http/client'
import { monthLabel, monthLabelLower, shiftMonth } from '@/lib/months'
import { COUNTERS, COUNTER_LABEL, type CounterKey } from '@/lib/office/counters-core'
import { PRICE_MODE_LABEL, type BillingSpec, type SpecLine, type SpecLineKind } from '@/lib/office/billing-spec-core'
import type { SpecInvoice, SpecView } from '@/lib/office/billing-spec-server'
import { formatMinutes } from '@/lib/office/time-core'
import { TimeApprovalDialog } from './time-approval-dialog'

const KIND: Record<SpecLineKind, string> = {
  package: 'Pakiet',
  overage: 'Ponad limit',
  time: 'Godziny',
  meeting: 'Spotkania',
  one_off: 'Jednorazowo',
  adjustment: 'Rabat / rozliczenie',
}
const PAID: Record<string, string> = { unpaid: 'niezapłacona', partial: 'częściowa', paid: 'zapłacona' }
const zl = (n: number) =>
  `${Number(n).toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} грн`
const qty = (n: number) => Number(n).toLocaleString(APP_LOCALE, { maximumFractionDigits: 4 })
const day = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`
const localDay = (iso: string) => new Date(iso).toLocaleDateString(APP_LOCALE)
const vatLabel = (rate: string) => (/^\d+$/.test(rate) ? `VAT ${rate}%` : `VAT ${rate}`)
const invoiceName = (i: { status: string; number: string | null }) =>
  i.status === 'draft' ? 'Szkic' : (i.number ?? 'bez numeru')

const WARN =
  'rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200'

/** Fakturowanie biura → „Specyfikacja”: skąd bierze się każda kwota na fakturze biura dla klienta za okres. */
export function BillingSpecScreen({
  office,
  client,
  month,
  service,
  onNavigate,
  onOpenInvoice,
}: {
  office: { id: string; name: string; nip: string | null }
  client: { id: string; name: string; nip: string | null }
  month: string | null
  service: string | null
  onNavigate: (p: { month: string; service: string | null }) => void
  onOpenInvoice: (id: string) => void
}) {
  const officeId = office.id
  const [view, setView] = useState<SpecView | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [priceOpen, setPriceOpen] = useState(false)
  const [approving, setApproving] = useState<string | null>(null)
  // Odpowiedź dla poprzednio wybranego okresu nie może nadpisać nowszej
  const seq = useRef(0)

  const load = useCallback(async () => {
    const n = ++seq.current
    setView(null)
    setError('')
    const q = new URLSearchParams({ office: officeId, client: client.id })
    if (month) q.set('month', month)
    if (service) q.set('service', service)
    try {
      const v = await api<SpecView>(`/api/office/invoicing/spec?${q}`)
      if (n === seq.current) setView(v)
    } catch (e) {
      if (n === seq.current) setError((e as Error).message)
    }
  }, [officeId, client.id, month, service])
  useEffect(() => {
    load()
  }, [load])

  const create = async (decision?: 'skip' | 'separate') => {
    if (!view?.hash || !view.service) return
    setBusy(true)
    try {
      const r = await api<{ invoiceId?: string; existing?: boolean; skipped?: boolean }>('/api/office/invoicing/spec', {
        method: 'POST',
        body: JSON.stringify({
          office: officeId,
          client: client.id,
          service: view.service,
          month: view.month,
          hash: view.hash,
          decision,
        }),
      })
      if (r.existing) toast.info('Faktura za ten okres już jest. Druga nie powstała.')
      else if (r.skipped) toast.success('Okres oznaczony jako rozliczony')
      else toast.success('Utworzono szkic faktury. Nic nie zostało wysłane.')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
      load()
    }
  }

  const go = (delta: number) =>
    view && onNavigate({ month: shiftMonth(view.month, delta * Math.max(1, view.months.length)), service })
  const spec = view?.spec ?? null

  return (
    <div className="space-y-4">
      <Link href="/biuro/faktury" className="inline-flex items-center gap-1 text-sm text-primary hover:underline">
        <ArrowLeft className="h-4 w-4" /> Fakturowanie biura
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold">Specyfikacja faktury</h1>
          <p className="break-words text-muted-foreground">
            Wystawca: <b className="text-foreground">{office.name}</b>
            {office.nip ? ` · NIP ${office.nip}` : ''}
          </p>
          <p className="break-words text-muted-foreground">
            Nabywca: <b className="text-foreground">{client.name}</b>
            {client.nip ? ` · NIP ${client.nip}` : ''}
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => setPriceOpen(true)}>
          <Settings2 className="mr-1.5 h-4 w-4" /> Cennik klienta
        </Button>
      </div>

      {error ? (
        <div role="alert" className="space-y-2 rounded-md border border-rose-300 p-3 text-sm text-rose-700">
          <p>Nie udało się policzyć specyfikacji: {error}</p>
          <Button size="sm" variant="outline" onClick={load}>
            Spróbuj ponownie
          </Button>
        </div>
      ) : !view ? (
        <Loader2 className="mx-auto mt-10 h-6 w-6 animate-spin text-muted-foreground" aria-label="Wczytywanie" />
      ) : !view.service ? (
        <Card>
          <CardContent className="space-y-3 p-5">
            <p className="font-semibold">Ten klient nie ma jeszcze cennika</p>
            <p className="text-sm text-muted-foreground">
              Specyfikacja liczy fakturę z ustalonych stawek: opłaty stałej, limitu dokumentów i ceny ponad limit,
              stawek za godziny. Ustaw je raz, a program policzy każdy okres.
            </p>
            <Button size="sm" onClick={() => setPriceOpen(true)}>
              Ustaw cennik
            </Button>
          </CardContent>
        </Card>
      ) : (
        <>
          <Card>
            <CardContent className="flex flex-wrap items-center gap-x-6 gap-y-3 p-4 text-sm">
              <div className="flex items-center gap-1">
                <Button size="icon" variant="ghost" aria-label="Poprzedni okres" onClick={() => go(-1)}>
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <b className="min-w-[9rem] text-center">
                  {(view.months.length ? view.months : [view.month]).map(monthLabel).join(', ')}
                </b>
                <Button size="icon" variant="ghost" aria-label="Następny okres" onClick={() => go(1)}>
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
              {view.services.length > 1 && (
                <Select value={view.service} onValueChange={v => onNavigate({ month: view.month, service: v })}>
                  <SelectTrigger className="w-64 max-w-full" aria-label="Usługa">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {view.services.map(s => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name}
                        {s.active ? '' : ' (wstrzymana)'}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              {spec && (
                <>
                  <span>
                    Ceny: <b>{PRICE_MODE_LABEL[spec.price.mode]}</b>
                  </span>
                  <span>
                    Cennik:{' '}
                    <b>
                      {spec.price.version
                        ? `wersja ${spec.price.version} z ${localDay(spec.price.since!)}`
                        : 'bez numeru wersji'}
                    </b>
                  </span>
                </>
              )}
              <Badge variant={view.invoice ? 'secondary' : 'outline'} className="ml-auto">
                {view.invoice ? invoiceName(view.invoice) : 'Podgląd, bez faktury'}
              </Badge>
            </CardContent>
          </Card>

          <Notices view={view} onApprove={setApproving} onDecide={create} busy={busy} onOpenInvoice={onOpenInvoice} />

          {spec && (
            <Card>
              <CardContent className="p-0">
                <ul className="divide-y">
                  {spec.lines.map((l, i) => (
                    <Line key={i} line={l} spec={spec} entries={view.entries} />
                  ))}
                </ul>
                <Totals spec={spec} />
              </CardContent>
            </Card>
          )}

          {view.invoice ? (
            <div className="flex flex-wrap items-center gap-3">
              <Button onClick={() => onOpenInvoice(view.invoice!.id)}>
                <FileText className="mr-1.5 h-4 w-4" />
                {view.invoice.status === 'draft' ? 'Otwórz szkic' : 'Otwórz fakturę'}
              </Button>
              <span className="text-sm text-muted-foreground">
                {view.invoice.status !== 'draft' && (
                  <span className="mr-1">
                    KSeF: <b>{KSEF_STATUS[view.invoice.ksef_status ?? 'not_sent']?.label}</b>, zapłata:{' '}
                    <b>{PAID[view.invoice.payment_status ?? 'unpaid']}</b>.
                  </span>
                )}
                PDF, XML i wysyłka są na ekranie faktury.
              </span>
            </div>
          ) : (
            spec &&
            !view.conflict && (
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  onClick={() => create()}
                  disabled={busy || !!view.blocked || view.pending.length > 0 || !!view.period_status}
                >
                  {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Utwórz szkic faktury
                </Button>
                <span className="text-sm text-muted-foreground">
                  Powstanie tylko szkic do sprawdzenia. Nic nie zostanie wystawione ani wysłane.
                </span>
              </div>
            )
          )}

          {view.corrections.length > 0 && (
            <Corrections invoice={view.invoice!} list={view.corrections} onOpenInvoice={onOpenInvoice} />
          )}
          <History view={view} onNavigate={m => onNavigate({ month: m, service: view.service })} />
          <p className="text-xs text-muted-foreground">
            Tu są tylko faktury biura dla klienta. Opłatę biura za MiSK i jej faktury znajdziesz osobno: Panel księgowej
            → „Twoja opłata za MiSK”.
          </p>
        </>
      )}

      {priceOpen && (
        <ServiceFeeDialog
          client={client}
          open
          onOpenChange={o => {
            if (!o) {
              setPriceOpen(false)
              load()
            }
          }}
        />
      )}
      {approving && (
        <TimeApprovalDialog
          officeId={officeId}
          client={{ id: client.id }}
          month={approving}
          onClose={() => setApproving(null)}
          onSaved={load}
        />
      )}
    </div>
  )
}

function Notices({
  view,
  busy,
  onApprove,
  onDecide,
  onOpenInvoice,
}: {
  view: SpecView
  busy: boolean
  onApprove: (month: string) => void
  onDecide: (d: 'skip' | 'separate') => void
  onOpenInvoice: (id: string) => void
}) {
  const last = view.months[view.months.length - 1]
  return (
    <>
      {view.blocked === 'weekly' && (
        <p className={WARN}>
          Usługa fakturowana co tydzień nie ma specyfikacji za miesiąc. Jej faktury są w „Cykliczne”.
        </p>
      )}
      {!view.run_date && view.blocked !== 'weekly' && <p className={WARN}>Ta usługa nie rozlicza wybranego okresu.</p>}
      {view.blocked === 'early' && (
        <p className={WARN}>
          {monthLabel(last)} jeszcze trwa. Kwoty pokazują stan na dziś, a szkic utworzysz po zakończeniu miesiąca.
        </p>
      )}
      {view.run_date && view.blocked === 'later' && (
        <p className={WARN}>Najpierw rozlicz wcześniejszy okres tej usługi.</p>
      )}
      {view.blocked === 'zero' && (
        <p className={WARN}>W tym okresie nic nie wychodzi do zapłaty, więc faktura nie powstanie.</p>
      )}
      {view.period_status === 'covered' && (
        <p className={WARN}>Biuro oznaczyło ten okres jako rozliczony inną fakturą.</p>
      )}
      {view.period_status === 'skipped_zero' && <p className={WARN}>Ten okres został zamknięty bez opłaty.</p>}
      {view.pending.map(p => (
        <div key={p.month} className={`${WARN} flex flex-wrap items-center gap-3`}>
          <span>
            Czas w programie za {monthLabelLower(p.month)} ({formatMinutes(p.minutes)}) czeka na zatwierdzenie.
          </span>
          <Button size="sm" variant="outline" onClick={() => onApprove(p.month)}>
            Zatwierdź do faktury
          </Button>
        </div>
      ))}
      {view.conflict && (
        <div className={`${WARN} space-y-2`}>
          <p>
            Za ten okres jest już inna faktura biura dla tego klienta:{' '}
            {view.conflict.invoices.map(i => (
              <button
                key={i.id}
                type="button"
                className="mr-2 font-medium underline"
                onClick={() => onOpenInvoice(i.id)}
              >
                {invoiceName(i)}
              </button>
            ))}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" disabled={busy} onClick={() => onDecide('skip')}>
              Okres już rozliczony
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy || !!view.blocked || view.pending.length > 0}
              onClick={() => onDecide('separate')}
            >
              To osobna usługa, utwórz szkic
            </Button>
          </div>
        </div>
      )}
      {view.not_billed.map(n => (
        <p key={n.source} className={WARN}>
          Poza fakturą: {n.label.replace(/ \(h\)$/, '')} {qty(n.hours)} godz. Cennik klienta nie ma stawki za ten czas,
          więc program go nie dolicza.
        </p>
      ))}
      {!!view.spec?.evidence?.unassigned_minutes && (
        <p className={WARN}>
          Poza fakturą: {formatMinutes(view.spec.evidence.unassigned_minutes)}. Tego klienta obsługuje więcej niż jedno
          biuro i nie wiadomo, dla którego była ta praca.
        </p>
      )}
      {view.invoice && !view.spec && (
        <p className={WARN}>Ta faktura powstała, zanim program zaczął zapisywać specyfikacje. Kwoty są na fakturze.</p>
      )}
      {view.invoice_differs && (
        <p className={WARN}>
          Faktura ma inne kwoty niż specyfikacja ({zl(view.invoice!.net_total)} netto, {zl(view.invoice!.gross_total)}{' '}
          brutto), bo zmieniono ją ręcznie.
        </p>
      )}
      {view.replay_ok === false && (
        <p className={WARN}>
          Ponowne przeliczenie tej specyfikacji daje inną kwotę. Zapisane kwoty zostały bez zmian; zgłoś to do obsługi.
        </p>
      )}
    </>
  )
}

function Line({ line: l, spec, entries }: { line: SpecLine; spec: BillingSpec; entries: SpecView['entries'] }) {
  const [open, setOpen] = useState(false)
  const off = l.quantity <= 0
  return (
    <li className={off ? 'text-muted-foreground' : ''}>
      <button
        type="button"
        className="flex w-full flex-wrap items-start gap-x-4 gap-y-1 p-4 text-left hover:bg-muted/40"
        onClick={() => setOpen(v => !v)}
        aria-expanded={open}
      >
        <span className="min-w-0 flex-1 basis-56">
          <span className="flex flex-wrap items-center gap-2">
            <Badge variant="outline">{KIND[l.kind]}</Badge>
            <span className="break-words font-medium">{l.name}</span>
          </span>
          {l.measured != null && (
            <span className="mt-1 block text-sm text-muted-foreground">
              W okresie {qty(l.measured)} {l.unit}, w pakiecie {qty(l.included ?? 0)}, na fakturę {qty(l.quantity)}
            </span>
          )}
        </span>
        <span className="tabular-nums sm:text-right">
          <span className="block font-semibold">{off ? 'bez opłaty' : `${zl(l.net)} netto`}</span>
          <span className="block text-sm text-muted-foreground">
            {qty(l.quantity)} {l.unit} × {zl(l.unit_price)} {spec.price.mode === 'gross' ? 'brutto' : 'netto'} ·{' '}
            {vatLabel(l.vat_rate)}
          </span>
        </span>
        <span className="flex items-center gap-1 text-sm text-primary">
          Dowód <ChevronDown className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} />
        </span>
      </button>
      {open && (
        <div className="border-t bg-muted/30 px-4 py-3 text-sm text-foreground">
          <Evidence line={l} spec={spec} entries={entries} />
        </div>
      )}
    </li>
  )
}

function Evidence({ line: l, spec, entries }: { line: SpecLine; spec: BillingSpec; entries: SpecView['entries'] }) {
  const price = spec.price.version
    ? `Stawka z cennika klienta, wersja ${spec.price.version} z ${localDay(spec.price.since!)}.`
    : 'Stawka z cennika klienta.'
  if (l.kind === 'one_off') return <p>Pozycja dopisana przez biuro jednorazowo do tej faktury.</p>
  if (l.kind === 'adjustment') return <p>Pozycja doliczona przez program polecający.</p>
  if (l.kind === 'package') return <p>{price}</p>
  if (l.source === 'program_time')
    return (
      <div className="space-y-1">
        <p>{price}</p>
        {(spec.evidence?.approvals ?? []).map(a => (
          <p key={a.month}>
            {monthLabel(a.month)}: zatwierdzono {formatMinutes(a.minutes)} z {formatMinutes(a.tracked_minutes)} z
            licznika ({localDay(a.approved_at)}).
          </p>
        ))}
        <p className="text-muted-foreground">Suma jest zaokrąglona w górę do 15 minut.</p>
      </div>
    )
  if (l.source === 'extra_time' || l.source === 'meetings') {
    const kind = l.source === 'meetings' ? 'meeting' : 'extra'
    const list = (spec.evidence?.time ?? []).filter(t => t.kind === kind)
    return (
      <div className="space-y-2">
        <p>{price}</p>
        <ul className="space-y-1">
          {list.map(t => (
            <li key={t.id} className="break-words">
              {day(t.date)} · {formatMinutes(t.minutes)} · {entries[t.id]?.person ?? 'wpis usunięty'}
              {entries[t.id]?.note ? ` · ${entries[t.id].note}` : ''}
            </li>
          ))}
        </ul>
        <p className="text-muted-foreground">
          Razem {formatMinutes(list.reduce((a, t) => a + t.minutes, 0))}, po zaokrągleniu w górę do 15 minut{' '}
          {qty(l.measured ?? 0)} godz.
        </p>
      </div>
    )
  }
  const keys = l.source === 'documents' ? COUNTERS.filter(c => c.document).map(c => c.key) : [l.source as CounterKey]
  return (
    <div className="space-y-1">
      <p>{price}</p>
      {Object.entries(spec.evidence?.counters ?? {}).map(([m, c]) => (
        <p key={m}>
          {monthLabel(m)}: {keys.map(k => `${COUNTER_LABEL[k]} ${qty(c[k] ?? 0)}`).join(', ')}.
        </p>
      ))}
      <Link href="/companies/czas-pracy?tab=counters" className="text-primary hover:underline">
        Liczniki dokumentów
      </Link>
    </div>
  )
}

function Totals({ spec }: { spec: BillingSpec }) {
  const row = (label: string, value: string, strong = false) => (
    <div className={`flex justify-between gap-6 ${strong ? 'text-base font-bold' : ''}`}>
      <dt>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  )
  return (
    <dl className="ml-auto max-w-sm space-y-1 border-t p-4 text-sm">
      {row('Netto', zl(spec.totals.net))}
      {spec.totals.rates.map(r => (
        <div key={r.rate}>{row(vatLabel(r.rate), zl(r.vat))}</div>
      ))}
      {row('Brutto', zl(spec.totals.gross), true)}
    </dl>
  )
}

function Corrections({
  invoice,
  list,
  onOpenInvoice,
}: {
  invoice: SpecInvoice
  list: SpecInvoice[]
  onOpenInvoice: (id: string) => void
}) {
  const sum = (k: 'net_total' | 'gross_total') =>
    [invoice, ...list.filter(c => c.status === 'issued')].reduce((a, i) => a + Number(i[k]), 0)
  return (
    <Card>
      <CardContent className="space-y-2 p-4 text-sm">
        <h2 className="font-semibold">Korekty</h2>
        {list.map(c => (
          <div key={c.id} className="flex flex-wrap justify-between gap-2">
            <button type="button" className="text-primary hover:underline" onClick={() => onOpenInvoice(c.id)}>
              {invoiceName(c)}
              {c.issue_date ? ` z ${day(c.issue_date)}` : ''}
            </button>
            <span className="tabular-nums">
              {zl(c.net_total)} netto, {zl(c.gross_total)} brutto
            </span>
          </div>
        ))}
        <p className="border-t pt-2 text-right font-medium tabular-nums">
          Po wystawionych korektach: {zl(sum('net_total'))} netto, {zl(sum('gross_total'))} brutto
        </p>
      </CardContent>
    </Card>
  )
}

function History({ view, onNavigate }: { view: SpecView; onNavigate: (month: string) => void }) {
  if (!view.history.length && view.price_versions.length < 2) return null
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {view.history.length > 0 && (
        <Card>
          <CardContent className="space-y-2 p-4 text-sm">
            <h2 className="font-semibold">Historia specyfikacji</h2>
            {view.history.map(h => (
              <div key={h.id} className="flex flex-wrap justify-between gap-x-4 gap-y-1 border-t pt-2">
                <button
                  type="button"
                  className="text-left text-primary hover:underline"
                  onClick={() => onNavigate(h.months[h.months.length - 1])}
                >
                  {h.months.map(monthLabel).join(', ')}
                </button>
                <span className="text-muted-foreground">
                  {h.price_version ? `cennik ${h.price_version} · ` : ''}
                  {h.invoice ? invoiceName(h.invoice) : 'szkic usunięty'}
                </span>
                <span className="tabular-nums">
                  {zl(h.net)} netto, {zl(h.gross)} brutto
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
      <Card>
        <CardContent className="space-y-2 p-4 text-sm">
          <h2 className="font-semibold">Wersje cennika</h2>
          {view.price_versions.map(v => (
            <details key={v.version} className="border-t pt-2">
              <summary className="cursor-pointer">
                Wersja {v.version} z {localDay(v.created_at)}, ceny {PRICE_MODE_LABEL[v.price_mode]}
              </summary>
              <ul className="mt-1 space-y-0.5 pl-4 text-muted-foreground">
                {v.items.map((i, n) => (
                  <li key={n} className="break-words">
                    {i.name.replace(/ ?[–-]? ?(za )?\{okres\}/gi, '')}: {zl(i.unit_price)} / {i.unit}
                    {i.included ? `, w pakiecie ${qty(i.included)}` : ''}
                  </li>
                ))}
              </ul>
            </details>
          ))}
        </CardContent>
      </Card>
    </div>
  )
}
