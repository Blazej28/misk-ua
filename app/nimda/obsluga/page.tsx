'use client'

import { useProgramPaths } from '@/lib/platform/program-paths'
import { APP_LOCALE, HOME_CURRENCY } from '@/lib/country'
import { Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import Link from 'next/link'
import {
  ArrowLeft,
  BarChart3,
  Brain,
  Building2,
  ChevronLeft,
  ChevronRight,
  FlaskConical,
  Loader2,
  Pencil,
  Percent,
  Receipt,
  RefreshCw,
  Search,
  Trash2,
  UserPlus,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react'
import type { StorageBilling } from '@/lib/billing/storage-plan'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useAuth } from '@/lib/auth'
import { BillingAdmin } from '@/components/client-comm/billing-admin'
import { CLIENT_COMM_ENABLED } from '@/lib/client-comm/enabled'
import { prevMonthIso } from '@/lib/utils'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'

interface Usage {
  subscription: number
  sales_invoices: number
  ksef_invoices: number
  cost_invoices: number
  whatsapp_in: number
  whatsapp_out: number
  whatsapp_notification: number
  whatsapp_marketing: number
  ai_tokens: number
  storage_bytes: number
}
interface ClientRow {
  id: string
  name: string
  nip: string | null
  kind: 'firma' | 'biuro' | 'demo'
  since: string | null
  offices: { id: string; name: string }[]
  office_clients: number
  /** Biuro bez konta firmy w MiSK (księgowa zaproszona do firm klientów). */
  person?: { email_domain: string | null }
  usage: Usage
  amount: number | null
  amount_before_promo: number | null
  promotion: { code: string; free_until: string | null; discount_pct: number; discount_until: string | null } | null
  package: CompanyPackage | null
  effective: { code: string; name: string; trial_until: string | null } | null
  package_charge: {
    package: string
    monthly: number
    billed: boolean
    months: number
    gross_list: number
    discount_pct: number
    amount: number
    reasons: string[]
  } | null
  schedule: { id: string; active: boolean; next_run: string } | null
}
interface ClientsData {
  month: string
  seller: { id: string; name: string; nip: string | null } | null
  rows: ClientRow[]
}
interface MarginLine {
  key: string
  label: string
  quantity: number
  unit: string
  unit_price: number
  unit_cost: number
  revenue: number
  cost: number
  margin: number
  margin_pct: number | null
  source: string
}
interface MarginsData {
  month: string
  report: {
    lines: MarginLine[]
    fixed_pln: number
    revenue: number
    direct_cost: number
    margin: number
    margin_pct: number | null
    gb_month_cost: number
    copies: number
  }
  unit_costs: { key: string; label: string; cost: number | null; source: string }[]
  usd_pln: number
  rate_source: string
  companies: number
  totals: { ai_tokens: number; messages: number; invoices: number; stored_bytes: number; db_available: boolean }
}
interface Operator {
  user_id: string
  name: string
  email: string
  has_2fa: boolean
  requires_2fa?: boolean
  since: string
}

interface CompanyPackage {
  name: string
  package_code: string
  price_override: number | null
  discount_pct: number
  billing_period: 'month' | 'year'
  office_pays: boolean
  since: string
  note: string | null
}
interface MiskPackage {
  code: string
  name: string
  price_net: number
  yearly_months: number
  included_gb: number
  included_wa: number
  included_questions: number
  included_docs: number
  included_photos: number
  sort: number
  description: string | null
  active: boolean
}

const TABS = [
  ['clients', 'Klienci'],
  ['packages', 'Pakiety i faktury'],
  ['offices', 'Biura'],
  ['margins', 'Koszty i marże'],
  ['rates', 'Stawki i raporty'],
  ['people', 'Administratorzy MiSK'],
] as const
type Tab = (typeof TABS)[number][0]

const KIND_LABEL: Record<ClientRow['kind'], string> = { firma: 'Firma', biuro: 'Biuro', demo: 'Demo' }

const thisMonth = () => new Date().toISOString().slice(0, 7)
const shiftMonth = (m: string, delta: number) => {
  const [y, mo] = m.split('-').map(Number)
  return new Date(Date.UTC(y, mo - 1 + delta, 1)).toISOString().slice(0, 7)
}
const monthLabel = (m: string) => {
  const [y, mo] = m.split('-').map(Number)
  return new Date(Date.UTC(y, mo - 1, 15)).toLocaleDateString(APP_LOCALE, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
}
const int = (n: number) => Math.round(n).toLocaleString(APP_LOCALE)
const zl = (n: number) => n.toLocaleString(APP_LOCALE, { style: 'currency', currency: HOME_CURRENCY })
const zl4 = (n: number) => `${n.toLocaleString(APP_LOCALE, { maximumFractionDigits: 4 })} zł`
const size = (b: number) =>
  b <= 0
    ? '0'
    : b < 1024 ** 3
      ? `${(b / 1024 ** 2).toLocaleString(APP_LOCALE, { maximumFractionDigits: 1 })} MB`
      : `${(b / 1024 ** 3).toLocaleString(APP_LOCALE, { maximumFractionDigits: 2 })} GB`
/** 2027-03-15 → 15.03.2027 (daty w tabeli po polsku). */
const plDate = (d: string | null | undefined) =>
  d && /^\d{4}-\d{2}-\d{2}/.test(d) ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : (d ?? '—')
const wa = (u: Usage) => u.whatsapp_in + u.whatsapp_out + u.whatsapp_notification + u.whatsapp_marketing

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { cache: 'no-store', headers: { 'Content-Type': 'application/json' }, ...init })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.error || 'Błąd serwera')
  return j as T
}

/**
 * Obsługa programu MiSK: firma Goldfish (właściciel MiSK) fakturuje wszystkie firmy i biura.
 * Lista klientów, biura, koszty i marże, stawki i osoby z dostępem. Bez wglądu w dane firm.
 */
/** Zakładka z linku menu firmy „MiSK”, np. /misk/obsluga?tab=packages (działa też przy przejściu między zakładkami). */
function TabFromUrl({ onTab }: { onTab: (t: Tab) => void }) {
  const t = useSearchParams()?.get('tab')
  useEffect(() => {
    if (t && TABS.some(([key]) => key === t)) onTab(t as Tab)
  }, [t, onTab])
  return null
}

export default function ServicePanelPage() {
  const P = useProgramPaths()
  const { currentUser } = useAuth()
  const isSuperAdmin = currentUser?.role === 'super_admin'
  const [tab, setTab] = useState<Tab>('clients')
  const [month, setMonth] = useState(thisMonth())

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 text-foreground md:p-8">
      <Suspense fallback={null}>
        <TabFromUrl onTab={setTab} />
      </Suspense>
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          {isSuperAdmin && !P.inMisk && (
            <Link
              href={P.href('/nimda')}
              className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="h-4 w-4" /> Panel
            </Link>
          )}
          <h1 className="text-2xl font-bold">Obsługa programu MiSK</h1>
          <p className="text-sm text-muted-foreground">
            Wszyscy klienci i biura, koszty i marże, stawki. Bez wglądu w dane firm (faktury, dokumenty, bank).
          </p>
        </div>
        {(tab === 'clients' || tab === 'offices' || tab === 'margins' || tab === 'packages') && (
          <div className="flex flex-wrap items-center gap-2">
            <div
              className="flex h-9 items-center rounded-md border border-border bg-card"
              role="group"
              aria-label="Miesiąc"
            >
              <Button
                variant="ghost"
                size="icon"
                className="h-9 w-9 text-foreground/85 hover:text-foreground"
                onClick={() => setMonth(shiftMonth(month, -1))}
                aria-label="Poprzedni miesiąc"
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <span className="min-w-[9.5rem] px-1 text-center text-sm font-medium capitalize text-foreground tabular-nums">
                {monthLabel(month)}
              </span>
              <Button
                variant="ghost"
                size="icon"
                className="h-9 w-9 text-foreground/85 hover:text-foreground disabled:opacity-30"
                onClick={() => setMonth(shiftMonth(month, 1))}
                disabled={month >= thisMonth()}
                aria-label="Następny miesiąc"
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setMonth(month === thisMonth() ? prevMonthIso() : thisMonth())}
              className="border-border bg-card"
            >
              {month === thisMonth() ? 'Poprzedni miesiąc' : 'Bieżący miesiąc'}
            </Button>
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-1 border-b border-border" role="tablist">
        {TABS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={`-mb-px border-b-2 px-3 py-2 text-sm ${
              tab === key
                ? 'border-emerald-500 dark:border-emerald-500 text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {(tab === 'clients' || tab === 'offices') && <ClientsTab month={month} offices={tab === 'offices'} />}
      {tab === 'margins' && <MarginsTab month={month} />}
      {tab === 'packages' && <PackagesTab month={month} />}
      {tab === 'rates' && <RatesTab />}
      {tab === 'people' && <PeopleTab />}
    </div>
  )
}

function ClientsTab({ month, offices }: { month: string; offices: boolean }) {
  const P = useProgramPaths()
  const [data, setData] = useState<ClientsData | null>(null)
  const [loading, setLoading] = useState(false)
  const [q, setQ] = useState('')
  const [kind, setKind] = useState<'all' | ClientRow['kind']>('all')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      setData(await api<ClientsData>(`/api/obsluga/klienci?month=${month}`))
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [month])
  useEffect(() => {
    load()
  }, [load])

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase()
    return (data?.rows ?? []).filter(
      r =>
        (offices ? r.kind === 'biuro' : kind === 'all' || r.kind === kind) &&
        (!s || r.name.toLowerCase().includes(s) || (r.nip ?? '').includes(s)),
    )
  }, [data, q, kind, offices])
  const counts = useMemo(() => {
    const c = { firma: 0, biuro: 0, demo: 0 }
    for (const r of data?.rows ?? []) c[r.kind]++
    return c
  }, [data])
  const total = rows.reduce((a, r) => a + (r.amount ?? 0), 0)

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat icon={Building2} tone="emerald" label="Firmy" value={int(counts.firma)} />
        <Stat icon={Users} tone="sky" label="Biura rachunkowe" value={int(counts.biuro)} />
        <Stat icon={FlaskConical} tone="violet" label="Konta demo" value={int(counts.demo)} />
        <Stat
          icon={Wallet}
          tone="amber"
          label="Wg cennika w miesiącu"
          value={zl((data?.rows ?? []).reduce((a, r) => a + (r.amount ?? 0), 0))}
        />
      </div>
      {data && (
        <p className="text-xs leading-relaxed text-muted-foreground">
          Wystawca faktur za program:{' '}
          <span className="font-medium text-foreground">{data.seller?.name ?? 'nie znaleziono'}</span>
          {data.seller?.nip ? ` · NIP ${data.seller.nip}` : ''}. Kwota „Wg cennika” liczy się z cennika zużycia; pakiety
          firm ustawia się przyciskiem „Zmień pakiet” i w zakładce „Pakiety i faktury”.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={e => setQ(e.target.value)}
            placeholder="Szukaj firmy lub NIP…"
            className="h-9 w-64 border-border bg-card pl-8"
          />
        </div>
        {!offices && (
          <div
            className="flex items-center rounded-lg border border-border bg-card p-0.5"
            role="group"
            aria-label="Rodzaj"
          >
            {(['all', 'firma', 'biuro', 'demo'] as const).map(k => (
              <button
                key={k}
                type="button"
                aria-pressed={kind === k}
                onClick={() => setKind(k)}
                className={`rounded-md px-3 py-1.5 text-sm transition-colors ${
                  kind === k
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                }`}
              >
                {k === 'all' ? 'Wszystkie' : k === 'firma' ? 'Firmy' : k === 'biuro' ? 'Biura' : 'Demo'}
                {data && (
                  <span className="ml-1.5 text-xs tabular-nums opacity-70">
                    {k === 'all' ? data.rows.length : counts[k]}
                  </span>
                )}
              </button>
            ))}
          </div>
        )}
        <Button variant="outline" size="sm" onClick={load} className="border-border bg-card">
          {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />} Odśwież
        </Button>
        {offices && (
          <Button variant="outline" size="sm" asChild className="border-border bg-card">
            <Link href={P.href('/nimda/prowizja-biur')}>
              <Percent className="mr-2 h-4 w-4" /> Opłata biur (11%)
            </Link>
          </Button>
        )}
      </div>

      <div className="max-h-[calc(100vh-14rem)] overflow-auto rounded-xl border border-border bg-card shadow-sm">
        <table className="w-full min-w-[1020px] border-separate border-spacing-0 text-sm">
          <thead className="text-left text-xs text-muted-foreground [&_th]:sticky [&_th]:top-0 [&_th]:z-10 [&_th]:whitespace-nowrap [&_th]:border-b [&_th]:border-border [&_th]:bg-muted [&_th]:px-3 [&_th]:py-2.5 [&_th]:font-medium">
            <tr>
              <th className={`${STICKY} left-0 !z-20 min-w-[220px] max-w-[250px]`}>{offices ? 'Biuro' : 'Firma'}</th>
              {offices ? <th className="text-right">Klienci w MiSK</th> : <th className="min-w-[170px]">Pakiet</th>}
              <th className="min-w-[130px]">W MiSK od</th>
              <th className="text-right" title="Faktury sprzedaży wystawione w MiSK w miesiącu">
                Sprzedaż
              </th>
              <th className="text-right" title="Faktury pobrane z KSeF w miesiącu">
                Z KSeF
              </th>
              <th className="text-right" title="Koszty odczytane przez OCR w miesiącu">
                OCR
              </th>
              <th
                className="text-right"
                title="Wiadomości WhatsApp (przychodzące, wychodzące, powiadomienia, marketing)"
              >
                WhatsApp
              </th>
              <th className="text-right">Tokeny AI</th>
              <th className="text-right">Dane</th>
              <th className="text-right" title="Kwota wg cennika i faktura cykliczna za program">
                Wg cennika
              </th>
            </tr>
          </thead>
          <tbody className="[&_td]:border-b [&_td]:border-border/70 [&_td]:px-3 [&_td]:py-2.5 [&_tr:last-child_td]:border-b-0">
            {!data && loading && (
              <tr>
                <td colSpan={10} className="py-10 text-center text-muted-foreground">
                  <Loader2 className="mx-auto h-5 w-5 animate-spin" />
                </td>
              </tr>
            )}
            {data && rows.length === 0 && (
              <tr>
                <td colSpan={10} className="py-10 text-center text-muted-foreground">
                  {offices
                    ? 'Żadne biuro nie ma jeszcze klientów w MiSK.'
                    : q
                      ? 'Nic nie pasuje do wyszukiwania.'
                      : 'Brak firm.'}
                </td>
              </tr>
            )}
            {rows.map(r => (
              <tr key={r.id} className="group align-top">
                <td className={`${STICKY} left-0 z-[5] min-w-[220px] max-w-[250px] bg-card group-hover:bg-muted`}>
                  <div className="flex items-start gap-2">
                    <span
                      className={`mt-0.5 shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${KIND_TONE[r.kind]}`}
                    >
                      {KIND_LABEL[r.kind]}
                    </span>
                    <div className="min-w-0">
                      <div className="line-clamp-2 font-medium leading-snug" title={r.name}>
                        {r.name}
                      </div>
                      <div
                        className="truncate text-xs text-muted-foreground"
                        title={r.offices.map(o => o.name).join(', ') || undefined}
                      >
                        {r.nip && <span className="tabular-nums">NIP {r.nip}</span>}
                        {r.person && <span>księgowa, biuro bez konta firmy w MiSK</span>}
                        {!offices && (
                          <>
                            {(r.nip || r.person) && ' · '}
                            {r.kind === 'biuro'
                              ? `klienci: ${int(r.office_clients)}`
                              : r.offices.length
                                ? `biuro: ${r.offices.map(o => o.name).join(', ')}`
                                : 'bez biura'}
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                </td>
                {offices ? (
                  <td className="text-right tabular-nums group-hover:bg-muted/50">{int(r.office_clients)}</td>
                ) : (
                  <td className="group-hover:bg-muted/50">
                    {r.kind === 'firma' ? (
                      <PackageCell row={r} month={month} onSaved={load} />
                    ) : (
                      <span className="text-xs text-muted-foreground">—</span>
                    )}
                  </td>
                )}
                <td className="group-hover:bg-muted/50">
                  <span className="whitespace-nowrap tabular-nums text-foreground/85">{plDate(r.since)}</span>
                  {r.promotion && (
                    <div
                      className="mt-1 inline-flex flex-col rounded-md bg-amber-50 px-2 py-1 text-[11px] leading-tight text-amber-800 dark:bg-amber-500/10 dark:text-amber-300"
                      title={`Promocja ${r.promotion.code}: 0 zł do ${plDate(r.promotion.free_until)}, potem −${r.promotion.discount_pct}% do ${plDate(r.promotion.discount_until)}`}
                    >
                      <span className="whitespace-nowrap font-medium">0 zł do {plDate(r.promotion.free_until)}</span>
                      {r.promotion.discount_pct > 0 ? (
                        <span className="whitespace-nowrap">
                          −{r.promotion.discount_pct}% do {plDate(r.promotion.discount_until)}
                        </span>
                      ) : (
                        <span className="whitespace-nowrap">14 dni za darmo</span>
                      )}
                    </div>
                  )}
                </td>
                <Num v={r.usage.sales_invoices} />
                <Num v={r.usage.ksef_invoices} />
                <Num v={r.usage.cost_invoices} />
                <Num v={wa(r.usage)} />
                <Num v={r.usage.ai_tokens} />
                <Num v={r.usage.storage_bytes} text={size(r.usage.storage_bytes)} />
                <td className="whitespace-nowrap text-right group-hover:bg-muted/50">
                  <div className="font-medium tabular-nums">
                    {r.amount == null ? <span className="text-muted-foreground">—</span> : zl(r.amount)}
                  </div>
                  {r.amount_before_promo != null && (
                    <div className="text-xs text-muted-foreground line-through tabular-nums">
                      {zl(r.amount_before_promo)}
                    </div>
                  )}
                  <div
                    className={`mt-0.5 inline-flex items-center gap-1.5 text-[11px] ${
                      r.schedule?.active ? 'text-emerald-700 dark:text-emerald-400' : 'text-muted-foreground'
                    }`}
                    title="Faktura cykliczna za program"
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        r.schedule?.active
                          ? 'bg-emerald-500'
                          : r.schedule
                            ? 'bg-muted-foreground/50'
                            : 'bg-transparent ring-1 ring-muted-foreground/40'
                      }`}
                    />
                    {r.schedule
                      ? r.schedule.active
                        ? `cykliczna: ${plDate(r.schedule.next_run)}`
                        : 'cykliczna wstrzymana'
                      : 'bez cyklicznej'}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
          {rows.length > 0 && (
            <tfoot className="text-sm font-semibold [&_td]:sticky [&_td]:bottom-0 [&_td]:border-t [&_td]:border-border [&_td]:bg-muted [&_td]:px-3 [&_td]:py-2.5">
              <tr>
                <td className={`${STICKY} left-0 !z-20`}>Razem ({rows.length})</td>
                <td />
                <td />
                <td className="whitespace-nowrap text-right tabular-nums">
                  {int(rows.reduce((a, r) => a + r.usage.sales_invoices, 0))}
                </td>
                <td className="whitespace-nowrap text-right tabular-nums">
                  {int(rows.reduce((a, r) => a + r.usage.ksef_invoices, 0))}
                </td>
                <td className="whitespace-nowrap text-right tabular-nums">
                  {int(rows.reduce((a, r) => a + r.usage.cost_invoices, 0))}
                </td>
                <td className="whitespace-nowrap text-right tabular-nums">
                  {int(rows.reduce((a, r) => a + wa(r.usage), 0))}
                </td>
                <td className="whitespace-nowrap text-right tabular-nums">
                  {int(rows.reduce((a, r) => a + r.usage.ai_tokens, 0))}
                </td>
                <td className="whitespace-nowrap text-right tabular-nums">
                  {size(rows.reduce((a, r) => a + r.usage.storage_bytes, 0))}
                </td>
                <td className="whitespace-nowrap text-right tabular-nums">{zl(total)}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  )
}

/** Pierwsza kolumna tabeli klientów zostaje na miejscu przy przewijaniu w bok – nazwa firmy nigdy się nie ucina. */
const STICKY = 'sticky shadow-[inset_-1px_0_0_var(--border)]'

const KIND_TONE: Record<ClientRow['kind'], string> = {
  firma: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300',
  biuro: 'bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300',
  demo: 'bg-violet-100 text-violet-800 dark:bg-violet-500/15 dark:text-violet-300',
}

/** Liczba w tabeli: zero wyszarzone, żeby niezerowe wartości było widać od razu. */
function Num({ v, text }: { v: number; text?: string }) {
  return (
    <td
      className={`whitespace-nowrap text-right tabular-nums group-hover:bg-muted/50 ${
        v > 0 ? 'text-foreground' : 'text-muted-foreground/50'
      }`}
    >
      {text ?? int(v)}
    </td>
  )
}

function MarginsTab({ month }: { month: string }) {
  const P = useProgramPaths()
  const [data, setData] = useState<MarginsData | null>(null)
  const [loading, setLoading] = useState(false)
  const load = useCallback(async () => {
    setLoading(true)
    try {
      setData(await api<MarginsData>(`/api/obsluga/marze?month=${month}`))
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [month])
  useEffect(() => {
    load()
  }, [load])

  if (!data)
    return (
      <div className="py-10 text-center text-muted-foreground">
        {loading ? <Loader2 className="mx-auto h-5 w-5 animate-spin" /> : 'Brak danych'}
      </div>
    )
  const r = data.report
  const tone = (n: number) => (n < 0 ? 'text-red-700 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400')
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <Stat label="Tokeny AI" value={int(data.totals.ai_tokens)} />
        <Stat label="Wiadomości" value={int(data.totals.messages)} />
        <Stat label="Faktury i dokumenty" value={int(data.totals.invoices)} />
        <Stat label="Dane na serwerach" value={size(data.totals.stored_bytes)} hint={`× ${r.copies} kopie`} />
        <Stat label="1 GB miesięcznie" value={zl4(r.gb_month_cost)} hint="ze wszystkimi kopiami" />
      </div>
      <p className="text-xs text-muted-foreground">
        {data.companies} firm bez kont demo. Kurs USD {data.usd_pln.toLocaleString(APP_LOCALE)} zł (
        {data.rate_source === 'nbp' ? 'NBP' : 'zapasowy'}). Koszt AI to rzeczywiste tokeny × ceny modeli, wiadomości do
        klientów firm – koszt operatora zapisany przy każdej wiadomości, dane – miejsce × liczba kopii. Założenia (cena
        GB, kopie zapasowe, serwery z danymi, opłata Meta, koszty stałe) zmieniasz w{' '}
        <Link href={P.href('/nimda/rozliczenia')} className="text-emerald-700 dark:text-emerald-400 underline">
          Rozliczenia aplikacji → Kalkulator cennika z kosztów aplikacji
        </Link>
        , a ceny dla klientów w tym samym miejscu w „Cennik aplikacji”.
        {!data.totals.db_available && ' Rozmiar bazy na firmę jest niedostępny, liczone są same pliki.'}
      </p>
      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full min-w-[560px] text-sm">
          <thead className="bg-card text-left text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2">Ile nas kosztuje jednostka</th>
              <th className="whitespace-nowrap px-3 py-2 text-right">Koszt netto</th>
              <th className="px-3 py-2">Skąd koszt</th>
            </tr>
          </thead>
          <tbody>
            {data.unit_costs.map(u => (
              <tr key={u.key} className="border-t border-border">
                <td className="px-3 py-2 font-medium">{u.label}</td>
                <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                  {u.cost == null ? '—' : zl4(u.cost)}
                </td>
                <td className="px-3 py-2 text-xs text-muted-foreground">{u.source}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex justify-end">
        <Button variant="outline" size="sm" onClick={load} className="border-border bg-card">
          {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />} Odśwież
        </Button>
      </div>
      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full min-w-[900px] text-sm">
          <thead className="bg-card text-left text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2">Pozycja</th>
              <th className="whitespace-nowrap px-3 py-2 text-right">Ilość</th>
              <th className="whitespace-nowrap px-3 py-2 text-right">Cena jedn.</th>
              <th className="whitespace-nowrap px-3 py-2 text-right">Koszt jedn.</th>
              <th className="whitespace-nowrap px-3 py-2 text-right">Przychód</th>
              <th className="whitespace-nowrap px-3 py-2 text-right">Koszt</th>
              <th className="whitespace-nowrap px-3 py-2 text-right">Marża</th>
              <th className="whitespace-nowrap px-3 py-2 text-right">Marża %</th>
              <th className="px-3 py-2">Skąd koszt</th>
            </tr>
          </thead>
          <tbody>
            {r.lines.map(l => (
              <tr key={l.key} className="border-t border-border">
                <td className="px-3 py-2 font-medium">{l.label}</td>
                <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                  {l.quantity.toLocaleString(APP_LOCALE, { maximumFractionDigits: 2 })} {l.unit}
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{zl4(l.unit_price)}</td>
                <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{zl4(l.unit_cost)}</td>
                <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{zl(l.revenue)}</td>
                <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{zl(l.cost)}</td>
                <td className={`whitespace-nowrap px-3 py-2 text-right tabular-nums ${tone(l.margin)}`}>
                  {zl(l.margin)}
                </td>
                <td className={`whitespace-nowrap px-3 py-2 text-right tabular-nums ${tone(l.margin)}`}>
                  {l.margin_pct == null ? '—' : `${l.margin_pct.toLocaleString(APP_LOCALE)}%`}
                </td>
                <td className="px-3 py-2 text-xs text-muted-foreground">{l.source}</td>
              </tr>
            ))}
            <tr className="border-t border-border">
              <td className="px-3 py-2 font-medium">Koszty stałe (serwery, praca, inne)</td>
              <td colSpan={4} />
              <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{zl(r.fixed_pln)}</td>
              <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-red-700 dark:text-red-400">
                {zl(-r.fixed_pln)}
              </td>
              <td />
              <td className="px-3 py-2 text-xs text-muted-foreground">
                Vercel, Supabase, AI poza licznikiem, praca – z kalkulatora
              </td>
            </tr>
          </tbody>
          <tfoot className="border-t border-border bg-card font-medium">
            <tr>
              <td className="px-3 py-2">Razem w miesiącu</td>
              <td colSpan={3} />
              <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{zl(r.revenue)}</td>
              <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{zl(r.direct_cost + r.fixed_pln)}</td>
              <td className={`whitespace-nowrap px-3 py-2 text-right tabular-nums ${tone(r.margin)}`}>
                {zl(r.margin)}
              </td>
              <td className={`whitespace-nowrap px-3 py-2 text-right tabular-nums ${tone(r.margin)}`}>
                {r.margin_pct == null ? '—' : `${r.margin_pct.toLocaleString(APP_LOCALE)}%`}
              </td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  )
}

function RatesTab() {
  const P = useProgramPaths()
  const links = [
    {
      href: P.href('/nimda/rozliczenia'),
      title: 'Rozliczenia aplikacji',
      desc: 'Cennik dla klientów (abonament, faktury, KSeF, WhatsApp, tokeny, GB), kalkulator kosztów i faktury cykliczne wystawcy',
      icon: Receipt,
    },
    {
      href: P.href('/nimda/zuzycie-firm'),
      title: 'Zużycie firm',
      desc: 'AI, pliki, baza danych, pobrane pliki i wiadomości każdej firmy, nasz koszt i kwota wg cennika, CSV',
      icon: BarChart3,
    },
    {
      href: P.href('/nimda/koszt-miski'),
      title: 'Koszt MiSKi',
      desc: 'Pytania i tokeny każdego modelu AI na firmę, koszt w USD i zł (kurs NBP), CSV',
      icon: Brain,
    },
    {
      href: P.href('/nimda/prowizja-biur'),
      title: 'Opłata biur (11%)',
      desc: 'Biuro płaci 11% netto od każdej swojej faktury dla klienta prowadzonego w MiSK: włączenie, biura, wystawione faktury',
      icon: Building2,
    },
  ]
  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2">
        {links.map(l => (
          <Link
            key={l.href}
            href={l.href}
            className="flex gap-3 rounded-lg border border-border bg-card p-4 hover:border-emerald-300 dark:hover:border-emerald-700"
          >
            <l.icon className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700 dark:text-emerald-400" />
            <span>
              <span className="block font-medium">{l.title}</span>
              <span className="block text-sm text-muted-foreground">{l.desc}</span>
            </span>
          </Link>
        ))}
      </div>
      {CLIENT_COMM_ENABLED && (
        <div className="rounded-lg border border-border bg-card p-4">
          <p className="mb-3 text-sm font-medium">Stawki wiadomości firm do ich klientów (WhatsApp, SMS)</p>
          <BillingAdmin />
        </div>
      )}
    </div>
  )
}

function PeopleTab() {
  const [list, setList] = useState<Operator[] | null>(null)
  const [canManage, setCanManage] = useState(false)
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const load = useCallback(async () => {
    try {
      const r = await api<{ operators: Operator[]; can_manage: boolean }>('/api/obsluga/operatorzy')
      setList(r.operators)
      setCanManage(r.can_manage)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }, [])
  useEffect(() => {
    load()
  }, [load])

  const add = async () => {
    setBusy(true)
    try {
      await api('/api/obsluga/operatorzy', { method: 'POST', body: JSON.stringify({ email }) })
      toast.success('Dostęp nadany')
      setEmail('')
      load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const remove = async (o: Operator) => {
    try {
      await api(`/api/obsluga/operatorzy?user_id=${encodeURIComponent(o.user_id)}`, { method: 'DELETE' })
      toast.success('Dostęp odebrany')
      load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Osoby z obsługi programu (np. z firmy wystawiającej faktury za MiSK) widzą ten panel: listę firm i biur z
        licznikami, koszty, marże i stawki. Nie widzą faktur, dokumentów, banku ani pracowników firm i nie mają „Widoku
        jako”. Muszą mieć włączoną weryfikację dwuetapową. Superadmin ma ten panel zawsze.
      </p>
      {canManage && (
        <div className="flex flex-wrap gap-2">
          <Input
            value={email}
            onChange={e => setEmail(e.target.value)}
            placeholder="Adres e-mail konta w MiSK"
            className="h-9 w-72 border-border bg-card"
            onKeyDown={e => e.key === 'Enter' && email && add()}
          />
          <Button size="sm" onClick={add} disabled={!email || busy}>
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <UserPlus className="mr-2 h-4 w-4" />} Daj
            dostęp
          </Button>
        </div>
      )}
      <div className="rounded-lg border border-border">
        {list === null ? (
          <div className="py-6 text-center text-muted-foreground">
            <Loader2 className="mx-auto h-5 w-5 animate-spin" />
          </div>
        ) : list.length === 0 ? (
          <p className="p-4 text-sm text-muted-foreground">Nikt poza superadminem nie ma jeszcze dostępu.</p>
        ) : (
          list.map(o => (
            <div
              key={o.user_id}
              className="flex items-center justify-between gap-3 border-t border-border p-3 first:border-t-0"
            >
              <div>
                <p className="font-medium">{o.name || o.email}</p>
                <p className="text-xs text-muted-foreground">
                  {o.email} · od {o.since} ·{' '}
                  {o.has_2fa ? (
                    <span className="text-emerald-700 dark:text-emerald-400">2FA włączone</span>
                  ) : o.requires_2fa ? (
                    <span className="text-amber-700 dark:text-amber-400">bez 2FA – panel się nie otworzy</span>
                  ) : (
                    <span>bez 2FA</span>
                  )}
                </p>
              </div>
              {canManage && (
                <Button variant="ghost" size="sm" onClick={() => remove(o)} aria-label={`Odbierz dostęp: ${o.email}`}>
                  <Trash2 className="mr-1 h-4 w-4" /> Odbierz dostęp
                </Button>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  )
}

const STAT_TONE = {
  emerald: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
  sky: 'bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300',
  violet: 'bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300',
  amber: 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300',
} as const

function Stat({
  label,
  value,
  hint,
  icon: Icon,
  tone = 'emerald',
}: {
  label: string
  value: string
  hint?: string
  icon?: LucideIcon
  tone?: keyof typeof STAT_TONE
}) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-border bg-card p-3 shadow-sm">
      {Icon && (
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${STAT_TONE[tone]}`}>
          <Icon className="h-5 w-5" />
        </span>
      )}
      <div className="min-w-0">
        <p className="truncate text-xs text-muted-foreground">{label}</p>
        <p className="text-xl font-semibold leading-tight tabular-nums">{value}</p>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
    </div>
  )
}

const PERIOD_LABEL = { month: 'miesięcznie', year: 'rocznie' } as const

/** Pakiet firmy w tabeli klientów: nazwa, kwota za miesiąc i „Zmień pakiet” (karta z historią). */
function PackageCell({ row, month, onSaved }: { row: ClientRow; month: string; onSaved: () => void }) {
  const [open, setOpen] = useState(false)
  const ch = row.package_charge
  return (
    <div className="space-y-0.5 text-xs">
      {row.effective && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-sm font-medium text-foreground">{row.effective.name}</span>
          {row.effective.trial_until && (
            <span className="whitespace-nowrap rounded-full bg-sky-100 px-2 py-0.5 text-[11px] text-sky-800 dark:bg-sky-500/15 dark:text-sky-300">
              próbny do {plDate(row.effective.trial_until)}
            </span>
          )}
        </div>
      )}
      {row.package ? (
        <div className="text-foreground/85">
          {row.effective ? 'pakiet: ' : ''}
          {row.package.name}
          {ch && (
            <span className="text-muted-foreground">
              {' · '}
              {ch.billed ? zl(ch.amount) : 'bez faktury w tym miesiącu'}
              {ch.billed && ch.amount !== ch.gross_list && (
                <span className="ml-1 text-muted-foreground line-through">{zl(ch.gross_list)}</span>
              )}
            </span>
          )}
        </div>
      ) : (
        <div
          className="text-amber-700 dark:text-amber-300"
          title="Po okresie próbnym firma nie ma przypisanego pakietu – opłata 0 zł"
        >
          po próbnym: bez pakietu
        </div>
      )}
      <button
        type="button"
        className="inline-flex items-center gap-1 font-medium text-emerald-700 hover:underline dark:text-emerald-400"
        onClick={() => setOpen(true)}
      >
        <Pencil className="h-3 w-3" /> Zmień pakiet
      </button>
      {open && (
        <PackageDialog
          row={row}
          month={month}
          onClose={() => setOpen(false)}
          onSaved={() => {
            setOpen(false)
            onSaved()
          }}
        />
      )}
    </div>
  )
}

interface PackageHistory {
  changes: { at: string; by: string; change: Record<string, unknown> }[]
  invoices: { month: string; amount: number; number: string | null; status: string; paid: boolean }[]
}

function PackageDialog({
  row,
  month,
  onClose,
  onSaved,
}: {
  row: ClientRow
  month: string
  onClose: () => void
  onSaved: () => void
}) {
  const [packages, setPackages] = useState<MiskPackage[]>([])
  const [hist, setHist] = useState<PackageHistory | null>(null)
  const [busy, setBusy] = useState(false)
  const cp = row.package
  const [form, setForm] = useState({
    package_code: cp?.package_code ?? '',
    since: cp?.since || `${month}-01`,
    price_override: cp?.price_override == null ? '' : String(cp.price_override),
    discount_pct: String(cp?.discount_pct ?? 0),
    office_pays: cp?.office_pays ?? false,
    note: cp?.note ?? '',
  })
  useEffect(() => {
    api<{ packages: MiskPackage[] }>('/api/obsluga/pakiety')
      .then(r => {
        setPackages(r.packages)
        setForm(f => (f.package_code ? f : { ...f, package_code: r.packages.find(p => p.active)?.code ?? '' }))
      })
      .catch(e => toast.error((e as Error).message))
    api<PackageHistory>(`/api/obsluga/klienci/${encodeURIComponent(row.id)}/pakiet`)
      .then(setHist)
      .catch(() => setHist({ changes: [], invoices: [] }))
  }, [row.id])

  const save = async () => {
    setBusy(true)
    try {
      await api(`/api/obsluga/klienci/${encodeURIComponent(row.id)}/pakiet`, {
        method: 'PUT',
        body: JSON.stringify({ ...form, discount_pct: Number(form.discount_pct || 0) }),
      })
      toast.success('Zapisano pakiet')
      onSaved()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const nameOf = (code: unknown) => packages.find(p => p.code === code)?.name ?? String(code ?? '')

  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-w-lg border-border bg-background text-foreground">
        <DialogHeader>
          <DialogTitle>Pakiet: {row.name}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-3 text-sm sm:grid-cols-2">
          <label className="space-y-1 sm:col-span-2">
            <span className="text-muted-foreground">Pakiet</span>
            <select
              className="h-9 w-full rounded-md border border-border bg-card px-2"
              value={form.package_code}
              onChange={e => setForm({ ...form, package_code: e.target.value })}
            >
              {packages.map(p => (
                <option key={p.code} value={p.code} disabled={!p.active}>
                  {p.name} – {zl(p.price_net)} / mies.
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-muted-foreground">Od kiedy</span>
            <Input type="date" value={form.since} onChange={e => setForm({ ...form, since: e.target.value })} />
          </label>
          <label className="space-y-1">
            <span className="text-muted-foreground">Cena indywidualna (zł netto / mies.)</span>
            <Input
              inputMode="decimal"
              placeholder="z cennika"
              value={form.price_override}
              onChange={e => setForm({ ...form, price_override: e.target.value.replace(',', '.') })}
            />
          </label>
          <label className="space-y-1">
            <span className="text-muted-foreground">Rabat %</span>
            <Input
              inputMode="decimal"
              value={form.discount_pct}
              onChange={e => setForm({ ...form, discount_pct: e.target.value.replace(',', '.') })}
            />
          </label>
          <label className="space-y-1 sm:col-span-2">
            <span className="text-muted-foreground">Notatka</span>
            <Input value={form.note} onChange={e => setForm({ ...form, note: e.target.value })} />
          </label>
        </div>
        {row.promotion && (
          <p className="text-xs text-amber-700 dark:text-amber-300">
            {row.promotion.discount_pct > 0 ? (
              <>
                Promocja na start: 0 zł do {row.promotion.free_until ?? '—'}, potem −{row.promotion.discount_pct}% do{' '}
                {row.promotion.discount_until ?? '—'}. Łączy się z rabatem powyżej.
              </>
            ) : (
              <>Okres próbny (14 dni od rejestracji): 0 zł do {row.promotion.free_until ?? '—'}.</>
            )}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Anuluj
          </Button>
          <Button onClick={save} disabled={busy || !form.package_code}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Zapisz pakiet
          </Button>
        </div>
        <div className="space-y-2 border-t border-border pt-3 text-xs">
          <p className="font-medium text-foreground/85">Historia</p>
          {!hist && <Loader2 className="h-4 w-4 animate-spin" />}
          {hist && hist.changes.length === 0 && hist.invoices.length === 0 && (
            <p className="text-muted-foreground">Brak zmian i faktur za pakiet.</p>
          )}
          {hist?.invoices.map(i => (
            <div key={i.month} className="text-muted-foreground">
              Faktura za {monthLabel(i.month)}: {i.number ?? 'szkic'} · {zl(i.amount)} ·{' '}
              {i.paid ? 'opłacona' : i.status === 'usunięta' ? 'usunięta' : 'nieopłacona'}
            </div>
          ))}
          {hist?.changes.map((c, idx) => (
            <div key={idx} className="text-muted-foreground">
              {new Date(c.at).toLocaleDateString(APP_LOCALE)} {c.by && `· ${c.by}`}: {nameOf(c.change.package_code)} od{' '}
              {String(c.change.since ?? '')}
              {c.change.price_override != null && `, cena ${zl(Number(c.change.price_override))}`}
              {Number(c.change.discount_pct) > 0 && `, rabat ${c.change.discount_pct}%`}
              {c.change.billing_period === 'year' && ', rocznie'}
              {c.change.office_pays === true && ', płaci biuro'}
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  )
}

interface PrepareResult {
  created: { company: string; amount: number; note?: string }[]
  skipped: { company: string; reason: string }[]
}

/** Formularz dopłaty: liczby jako tekst, żeby dało się wpisać przecinek. */
type StorageForm = Pick<StorageBilling, 'enabled' | 'from_month'> &
  Record<
    'pack_gb' | 'pack_price' | 'wa_price' | 'wa_marketing_price' | 'question_price' | 'doc_price' | 'photo_price',
    string
  >
const storageForm = (s: StorageBilling): StorageForm => ({
  ...s,
  pack_gb: String(s.pack_gb),
  pack_price: String(s.pack_price).replace('.', ','),
  wa_price: String(s.wa_price).replace('.', ','),
  wa_marketing_price: String(s.wa_marketing_price).replace('.', ','),
  question_price: String(s.question_price).replace('.', ','),
  doc_price: String(s.doc_price).replace('.', ','),
  photo_price: String(s.photo_price).replace('.', ','),
})

/** Pakiety i faktury: cennik pakietów (edycja) i „Przygotuj faktury za miesiąc” (szkice w Fakturach Goldfish). */
function PackagesTab({ month }: { month: string }) {
  const [packages, setPackages] = useState<MiskPackage[] | null>(null)
  const [storage, setStorage] = useState<StorageForm | null>(null)
  const [saving, setSaving] = useState(false)
  const [preparing, setPreparing] = useState(false)
  const [result, setResult] = useState<PrepareResult | null>(null)
  // Podwyżkę zapowiada się z wyprzedzeniem, więc domyślnie następny miesiąc
  const [priceMonth, setPriceMonth] = useState(() => {
    const d = new Date()
    return new Date(Date.UTC(d.getFullYear(), d.getMonth() + 1, 1)).toISOString().slice(0, 7)
  })
  useEffect(() => {
    api<{ packages: MiskPackage[]; storage: StorageBilling }>('/api/obsluga/pakiety')
      .then(r => {
        setPackages(r.packages)
        setStorage(storageForm(r.storage))
      })
      .catch(e => toast.error((e as Error).message))
  }, [])
  useEffect(() => setResult(null), [month])

  const set = (code: string, patch: Partial<MiskPackage>) =>
    setPackages(ps => (ps ?? []).map(p => (p.code === code ? { ...p, ...patch } : p)))
  const save = async () => {
    setSaving(true)
    try {
      const r = await api<{ packages: MiskPackage[] }>('/api/obsluga/pakiety', {
        method: 'PUT',
        body: JSON.stringify({ packages, price_month: priceMonth }),
      })
      setPackages(r.packages)
      toast.success('Zapisano cennik pakietów')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }
  const saveStorage = async () => {
    setSaving(true)
    try {
      const r = await api<{ storage: StorageBilling }>('/api/obsluga/pakiety', {
        method: 'PUT',
        body: JSON.stringify({ storage }),
      })
      setStorage(storageForm(r.storage))
      toast.success('Zapisano dopłaty')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }
  const prepare = async () => {
    setPreparing(true)
    try {
      const r = await api<PrepareResult>('/api/obsluga/faktury', { method: 'POST', body: JSON.stringify({ month }) })
      setResult(r)
      toast.success(`Przygotowano ${r.created.length} szkiców faktur`)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setPreparing(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="rounded-lg border border-border bg-card p-4">
        <p className="mb-3 font-medium">Cennik pakietów (zł netto za miesiąc)</p>
        {!packages && <Loader2 className="h-5 w-5 animate-spin" />}
        {packages && packages.length === 0 && (
          <p className="text-sm text-muted-foreground">Tabela pakietów jeszcze nie powstała w bazie.</p>
        )}
        {packages && packages.length > 0 && (
          <div className="space-y-2">
            {packages.map(p => (
              <div
                key={p.code}
                className="grid gap-2 sm:grid-cols-[1fr_80px_70px_80px_80px_80px_80px_1fr_auto] sm:items-center"
              >
                <Input value={p.name} onChange={e => set(p.code, { name: e.target.value })} aria-label="Nazwa" />
                <Input
                  inputMode="decimal"
                  value={String(p.price_net)}
                  onChange={e => set(p.code, { price_net: Number(e.target.value.replace(',', '.')) || 0 })}
                  aria-label="Cena za miesiąc"
                />
                <Input
                  inputMode="decimal"
                  value={String(p.included_gb)}
                  onChange={e => set(p.code, { included_gb: Number(e.target.value.replace(',', '.')) || 0 })}
                  aria-label="GB na dokumenty w cenie"
                  title="Miejsce na dokumenty w cenie pakietu, GB"
                />
                <Input
                  inputMode="numeric"
                  value={String(p.included_wa)}
                  onChange={e => set(p.code, { included_wa: Number(e.target.value) || 0 })}
                  aria-label="Wiadomości WhatsApp w cenie"
                  title="Wiadomości WhatsApp od MiSKi w miesiącu w cenie pakietu"
                />
                <Input
                  inputMode="numeric"
                  value={String(p.included_questions)}
                  onChange={e => set(p.code, { included_questions: Number(e.target.value) || 0 })}
                  aria-label="Pytania do MiSKi w cenie"
                  title="Pytania do MiSKi w miesiącu w cenie pakietu"
                />
                <Input
                  inputMode="numeric"
                  value={String(p.included_docs)}
                  onChange={e => set(p.code, { included_docs: Number(e.target.value) || 0 })}
                  aria-label="Dokumenty w cenie"
                  title="Dokumenty w miesiącu w cenie pakietu"
                />
                <Input
                  inputMode="numeric"
                  value={String(p.included_photos)}
                  onChange={e => set(p.code, { included_photos: Number(e.target.value) || 0 })}
                  aria-label="Zdjęcia w cenie"
                  title="Zdjęcia w miesiącu w cenie pakietu"
                />
                <Input
                  value={p.description ?? ''}
                  onChange={e => set(p.code, { description: e.target.value })}
                  aria-label="Opis"
                />
                <label className="flex items-center gap-1 text-xs text-muted-foreground">
                  <input type="checkbox" checked={p.active} onChange={e => set(p.code, { active: e.target.checked })} />
                  aktywny
                </label>
              </div>
            ))}
            <p className="text-xs text-muted-foreground">
              Kolumny: nazwa, cena za miesiąc, GB na dokumenty w cenie, opis. Firmom z ceną indywidualną zmiana cennika
              nie zmienia kwoty.
            </p>
            <label className="flex flex-wrap items-center gap-2 text-sm">
              Zmienione ceny obowiązują od
              <Input type="month" className="w-44" value={priceMonth} onChange={e => setPriceMonth(e.target.value)} />
              <span className="text-xs text-muted-foreground">
                Faktury za wcześniejsze miesiące liczą się po starej cenie, także gdy przygotujesz je później.
              </span>
            </label>
            <Button onClick={save} disabled={saving}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Zapisz cennik
            </Button>
          </div>
        )}
      </div>

      {storage && (
        <div className="rounded-lg border border-border bg-card p-4">
          <p className="mb-1 font-medium">Dopłaty: przestrzeń, WhatsApp, pytania, dokumenty i zdjęcia</p>
          <p className="mb-3 text-sm text-muted-foreground">
            Firma, która na koniec miesiąca trzyma więcej GB niż ma w pakiecie, płaci za każdą rozpoczętą paczkę ponad
            limit. Wiadomości WhatsApp od MiSKi, pytania do MiSKi, dokumenty i zdjęcia są płatne ponad limit pakietu,
            marketing od pierwszej wiadomości. Dopłaty trafiają jako osobne pozycje do szkicu faktury z „Przygotuj
            faktury”. W okresie próbnym i dla biur dopłat nie ma. O zmianie cen firmy trzeba poinformować co najmniej 30
            dni wcześniej (regulamin).
          </p>
          <div className="flex flex-wrap items-end gap-3 text-sm">
            <label className="flex items-center gap-2 pb-2">
              <input
                type="checkbox"
                checked={storage.enabled}
                onChange={e => setStorage({ ...storage, enabled: e.target.checked })}
              />
              Doliczaj dopłaty
            </label>
            <label className="space-y-1">
              <span className="block text-xs text-muted-foreground">Od miesiąca</span>
              <Input
                type="month"
                className="w-40"
                value={storage.from_month}
                onChange={e => setStorage({ ...storage, from_month: e.target.value })}
              />
            </label>
            <label className="space-y-1">
              <span className="block text-xs text-muted-foreground">Paczka, GB</span>
              <Input
                inputMode="decimal"
                className="w-24"
                value={storage.pack_gb}
                onChange={e => setStorage({ ...storage, pack_gb: e.target.value })}
              />
            </label>
            <label className="space-y-1">
              <span className="block text-xs text-muted-foreground">Cena paczki, zł netto / mies.</span>
              <Input
                inputMode="decimal"
                className="w-32"
                value={storage.pack_price}
                onChange={e => setStorage({ ...storage, pack_price: e.target.value })}
              />
            </label>
            <label className="space-y-1">
              <span className="block text-xs text-muted-foreground">WhatsApp ponad limit, zł</span>
              <Input
                inputMode="decimal"
                className="w-32"
                value={storage.wa_price}
                onChange={e => setStorage({ ...storage, wa_price: e.target.value })}
              />
            </label>
            <label className="space-y-1">
              <span className="block text-xs text-muted-foreground">Marketing WhatsApp, zł</span>
              <Input
                inputMode="decimal"
                className="w-32"
                value={storage.wa_marketing_price}
                onChange={e => setStorage({ ...storage, wa_marketing_price: e.target.value })}
              />
            </label>
            <label className="space-y-1">
              <span className="block text-xs text-muted-foreground">Pytanie do MiSKi ponad limit, zł</span>
              <Input
                inputMode="decimal"
                className="w-32"
                value={storage.question_price}
                onChange={e => setStorage({ ...storage, question_price: e.target.value })}
              />
            </label>
            <label className="space-y-1">
              <span className="block text-xs text-muted-foreground">Dokument ponad limit, zł</span>
              <Input
                inputMode="decimal"
                className="w-32"
                value={storage.doc_price}
                onChange={e => setStorage({ ...storage, doc_price: e.target.value })}
              />
            </label>
            <label className="space-y-1">
              <span className="block text-xs text-muted-foreground">Zdjęcie ponad limit, zł</span>
              <Input
                inputMode="decimal"
                className="w-32"
                value={storage.photo_price}
                onChange={e => setStorage({ ...storage, photo_price: e.target.value })}
              />
            </label>
            <Button onClick={saveStorage} disabled={saving}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Zapisz dopłaty
            </Button>
          </div>
        </div>
      )}

      <div className="rounded-lg border border-border bg-card p-4">
        <p className="mb-1 font-medium">Faktury za pakiety</p>
        <p className="mb-3 text-sm text-muted-foreground">
          Tworzy szkice faktur w Fakturach sprzedaży Goldfish dla firm z ustawionym pakietem, które w tym miesiącu mają
          coś do zapłaty (po promocji i rabatach). Szkice sprawdzasz i wystawiasz w Fakturach sprzedaży. Ponowne
          kliknięcie nie dubluje faktur. Biura płacą osobno 11% od swoich faktur.
        </p>
        <Button onClick={prepare} disabled={preparing}>
          {preparing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Receipt className="mr-2 h-4 w-4" />}
          Przygotuj faktury za {monthLabel(month)}
        </Button>
        {result && (
          <div className="mt-4 space-y-2 text-sm">
            <p>
              Przygotowano: {result.created.length} (razem {zl(result.created.reduce((a, c) => a + c.amount, 0))}),
              pominięto: {result.skipped.length}.
            </p>
            {result.created.map(c => (
              <div key={c.company} className="text-emerald-700 dark:text-emerald-300">
                {c.company}: {zl(c.amount)}
                {c.note && <span className="text-amber-700 dark:text-amber-400"> – {c.note}</span>}
              </div>
            ))}
            {result.skipped.map(c => (
              <div key={c.company} className="text-muted-foreground">
                {c.company}: {c.reason}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
