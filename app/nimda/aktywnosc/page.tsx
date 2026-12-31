'use client'

import { APP_LOCALE } from '@/lib/country'
import { Fragment, useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import {
  ArrowLeft,
  Building2,
  ChevronDown,
  ChevronRight,
  Clock,
  Loader2,
  MousePointerClick,
  RefreshCw,
  Users,
  X,
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { ActionsList, Coverage, formatDuration, type ActionItem, type CatalogData } from './coverage'
import { GroupsSection } from './groups'

interface PanelTop {
  path: string
  label: string
  visits: number
  seconds: number
}
interface CompanyRow {
  id: string | null
  name: string
  visits: number
  seconds: number
  users: number
  last_at: string
  top: PanelTop[]
}
interface UserRow {
  id: string
  name: string
  email: string | null
  role: string | null
  companies: string[]
  visits: number
  seconds: number
  last_at: string
  top: PanelTop | null
}
interface PanelRow {
  path: string
  label: string
  visits: number
  seconds: number
  users: number
  companies: number
  tabs: { tab: string; visits: number; seconds: number }[]
}
interface Data {
  totals: { visits: number; tab_visits: number; seconds: number; users: number; companies: number }
  daily: { day: string; visits: number; seconds: number }[]
  companies: CompanyRow[]
  users: UserRow[]
  panels: PanelRow[]
  perUser: { user_id: string; panels: PanelRow[]; actions: ActionItem[]; moves?: UserMove[] }[]
  actions: ActionItem[]
  catalog: CatalogData
}

interface UserMove {
  from: string
  from_label: string
  to: string
  to_label: string
  moves: number
  via: Record<string, number>
}

const VIA_SHORT: Record<string, string> = {
  menu: 'menu',
  strona: 'przycisk na stronie',
  naglowek: 'nagłówek',
  wstecz: 'wstecz',
  inne: 'inaczej',
}

/** Ścieżki jednej osoby: najczęstsze przejścia między panelami i którędy. */
function UserMoves({ moves }: { moves: UserMove[] | undefined }) {
  if (!moves?.length) return <p className="text-xs text-zinc-400">Brak zapisanych przejść (zapis od 15.12.2026).</p>
  const max = Math.max(1, ...moves.map(m => m.moves))
  return (
    <div className="space-y-1.5">
      {moves.map(m => (
        <div key={`${m.from}|${m.to}`} className="text-sm">
          <div className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 truncate">
              <span className="text-zinc-400">{m.from_label}</span>
              <span className="mx-1 text-zinc-400">→</span>
              <span className="font-medium">{m.to_label}</span>
            </span>
            <span className="shrink-0 text-xs text-zinc-400">
              <span className="font-semibold text-zinc-100">{m.moves}</span> ×
            </span>
          </div>
          <div className="text-[11px] text-zinc-400">
            {Object.entries(m.via)
              .sort((a, b) => b[1] - a[1])
              .map(([v, n]) => `${VIA_SHORT[v] ?? v} ${n}`)
              .join(' · ')}
          </div>
          <div className="mt-0.5 h-1 overflow-hidden rounded-full bg-zinc-800">
            <div
              className="h-full rounded-full bg-emerald-500"
              style={{ width: `${Math.max(2, (m.moves / max) * 100)}%` }}
            />
          </div>
        </div>
      ))}
    </div>
  )
}

const ROLE: Record<string, string> = {
  company_owner: 'właściciel',
  company_admin: 'administrator',
  accountant: 'księgowa',
  hr: 'kadry',
  invoicer: 'fakturzysta',
  viewer: 'podgląd',
  client: 'klient',
}

function PanelList({
  panels,
  open,
  toggle,
  keyPrefix = '',
  showCompanies = false,
  showUsers = true,
}: {
  panels: PanelRow[]
  open: Record<string, boolean>
  toggle: (key: string) => void
  keyPrefix?: string
  showCompanies?: boolean
  showUsers?: boolean
}) {
  const max = Math.max(1, ...panels.map(p => p.seconds))
  return (
    <>
      {panels.map((p, i) => {
        const isOpen = !!open[keyPrefix + p.path]
        return (
          <div key={p.path} className="rounded-md hover:bg-zinc-800/40">
            <button
              type="button"
              className="flex w-full items-center gap-3 px-2 py-2 text-left"
              onClick={() => toggle(keyPrefix + p.path)}
              disabled={!p.tabs.length}
            >
              <span className="w-6 shrink-0 text-right text-xs text-zinc-400">{i + 1}.</span>
              {p.tabs.length ? (
                isOpen ? (
                  <ChevronDown className="h-4 w-4 shrink-0 text-zinc-400" />
                ) : (
                  <ChevronRight className="h-4 w-4 shrink-0 text-zinc-400" />
                )
              ) : (
                <span className="w-4 shrink-0" />
              )}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="truncate text-sm font-medium">
                    {p.label}
                    {p.label !== p.path && <span className="ml-2 text-xs font-normal text-zinc-400">{p.path}</span>}
                  </span>
                  <span className="shrink-0 text-xs text-zinc-400">
                    <span className="font-semibold text-zinc-100">{formatDuration(p.seconds)}</span> · {p.visits} wejść
                    {showUsers ? ` · ${p.users} os.` : ''}
                    {showCompanies && p.companies ? ` · ${p.companies} firm` : ''}
                  </span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-zinc-800">
                  <div
                    className="h-full rounded-full bg-amber-500"
                    style={{ width: `${Math.max(2, (p.seconds / max) * 100)}%` }}
                  />
                </div>
              </div>
            </button>
            {isOpen && p.tabs.length > 0 && (
              <div className="mb-2 ml-14 mr-2 space-y-1 border-l border-zinc-800 pl-3">
                {p.tabs.map(t => (
                  <div key={t.tab} className="flex items-center justify-between gap-3 text-xs">
                    <span className="truncate text-zinc-300">{t.tab}</span>
                    <span className="shrink-0 text-zinc-400">
                      <span className="text-zinc-100">{formatDuration(t.seconds)}</span> · {t.visits} wejść
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )
      })}
    </>
  )
}

function UserDetails({
  detail,
  open,
  toggle,
  onFilter,
  filtered,
}: {
  detail: { user_id: string; panels: PanelRow[]; actions: ActionItem[]; moves?: UserMove[] } | undefined
  open: Record<string, boolean>
  toggle: (key: string) => void
  onFilter: () => void
  filtered: boolean
}) {
  if (!detail || (!detail.panels.length && !detail.actions.length && !detail.moves?.length)) {
    return <p className="text-xs text-zinc-400">Brak szczegółów w tym okresie.</p>
  }
  // „Najczęściej otwiera”: panele i zakładki po liczbie wejść
  const opened = [
    ...detail.panels.map(p => ({ key: p.path, name: p.label, visits: p.visits, seconds: p.seconds })),
    ...detail.panels.flatMap(p =>
      p.tabs.map(t => ({
        key: `${p.path}|${t.tab}`,
        name: `${p.label} › ${t.tab}`,
        visits: t.visits,
        seconds: t.seconds,
      })),
    ),
  ]
    .filter(x => x.visits > 0)
    .sort((a, b) => b.visits - a.visits || b.seconds - a.seconds)
    .slice(0, 12)
  const maxVisits = Math.max(1, ...opened.map(o => o.visits))
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="min-w-0">
        <div className="mb-1 text-xs font-semibold text-zinc-400">Na co spędza najwięcej czasu</div>
        <PanelList
          panels={detail.panels}
          open={open}
          toggle={toggle}
          keyPrefix={`d:${detail.user_id}:`}
          showUsers={false}
        />
      </div>
      <div className="min-w-0">
        <div className="mb-2 text-xs font-semibold text-zinc-400">Co otwiera najczęściej</div>
        {opened.length === 0 && <p className="text-xs text-zinc-400">Brak wejść w tym okresie.</p>}
        <div className="space-y-1.5">
          {opened.map((o, i) => (
            <div key={o.key} className="text-sm">
              <div className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 truncate">
                  <span className="mr-1 text-xs text-zinc-400">{i + 1}.</span>
                  {o.name}
                </span>
                <span className="shrink-0 text-xs text-zinc-400">
                  <span className="font-semibold text-zinc-100">{o.visits}</span> wejść · {formatDuration(o.seconds)}
                </span>
              </div>
              <div className="mt-0.5 h-1 overflow-hidden rounded-full bg-zinc-800">
                <div
                  className="h-full rounded-full bg-cyan-500"
                  style={{ width: `${Math.max(2, (o.visits / maxVisits) * 100)}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="min-w-0">
        <div className="mb-2 text-xs font-semibold text-zinc-400">W co klika najczęściej</div>
        <ActionsList actions={detail.actions} showUsers={false} />
        <div className="mb-2 mt-4 text-xs font-semibold text-zinc-400">Jak się porusza (skąd → dokąd)</div>
        <UserMoves moves={detail.moves} />
        {!filtered && (
          <button type="button" className="mt-3 text-xs text-cyan-300 hover:underline" onClick={onFilter}>
            Pokaż w rankingach i liście „Co jest używane” tylko tę osobę
          </button>
        )}
      </div>
    </div>
  )
}

const when = (iso: string) =>
  iso
    ? new Date(iso).toLocaleString(APP_LOCALE, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
    : '–'

export default function AktywnoscPage() {
  const [days, setDays] = useState(30)
  const [company, setCompany] = useState<string>('')
  const [user, setUser] = useState<string>('')
  const [data, setData] = useState<Data | null>(null)
  const [companies, setCompanies] = useState<CompanyRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState<Record<string, boolean>>({})

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const p = new URLSearchParams({ days: String(days) })
      if (company) p.set('company', company)
      if (user) p.set('user', user)
      const r = await fetch(`/api/nimda/aktywnosc?${p}`, { cache: 'no-store' })
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || 'Błąd')
      setData(d)
      setCompanies(d.companies)
      setError(null)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [days, company, user])

  useEffect(() => {
    load()
  }, [load])

  const companyLabel = company ? (companies.find(c => (c.id ?? 'none') === company)?.name ?? 'wybrana firma') : null
  const userLabel = user ? (data?.users.find(u => u.id === user)?.name ?? 'wybrana osoba') : null
  const toggle = (key: string) => setOpen(o => ({ ...o, [key]: !o[key] }))

  return (
    <div className="mx-auto max-w-6xl space-y-6 text-zinc-100">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <Link href="/nimda" className="mb-2 inline-flex items-center gap-1 text-sm text-zinc-400 hover:text-zinc-200">
            <ArrowLeft className="h-4 w-4" /> Panel
          </Link>
          <h1 className="text-2xl font-bold">Aktywność użytkowników</h1>
          <p className="text-sm text-zinc-400">
            Wejścia i łączny czas na panelach i zakładkach. Liczy się tylko faktyczna praca: każde kliknięcie, pisanie
            lub przewinięcie daje najwyżej minutę, i tylko gdy okno programu jest na wierzchu. Strona otwarta w tle albo
            bez ruchu nie nabija czasu (od 26.11.2026; wcześniejsze dane liczone były luźniej). Od 15.12.2026 zapisujemy
            też przejścia między panelami (skąd → dokąd i którędy) – porównanie grup jest w karcie „Grupy użytkowników”.
            Twoje wizyty superadmina są pomijane. Dane trzymamy 24 miesiące.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={company}
            onChange={e => {
              setCompany(e.target.value)
              setUser('')
            }}
            className="h-9 max-w-[16rem] rounded-md border border-zinc-700 bg-zinc-900 px-2 text-sm"
            aria-label="Firma"
          >
            <option value="">Wszystkie firmy</option>
            {companies.map(c => (
              <option key={c.id ?? 'none'} value={c.id ?? 'none'}>
                {c.name}
              </option>
            ))}
          </select>
          <select
            value={days}
            onChange={e => setDays(Number(e.target.value))}
            className="h-9 rounded-md border border-zinc-700 bg-zinc-900 px-2 text-sm"
            aria-label="Okres"
          >
            <option value={1}>dziś</option>
            <option value={7}>7 dni</option>
            <option value={30}>30 dni</option>
            <option value={90}>90 dni</option>
            <option value={365}>rok</option>
          </select>
          <Button variant="outline" size="sm" onClick={load} className="border-zinc-700 bg-zinc-900">
            <RefreshCw className="mr-2 h-4 w-4" /> Odśwież
          </Button>
        </div>
      </div>

      {(companyLabel || userLabel) && (
        <div className="flex flex-wrap gap-2">
          {companyLabel && (
            <Badge
              variant="outline"
              className="cursor-pointer border-amber-500/50 text-amber-300"
              onClick={() => {
                setCompany('')
                setUser('')
              }}
            >
              Firma: {companyLabel} <X className="ml-1 h-3 w-3" />
            </Badge>
          )}
          {userLabel && (
            <Badge
              variant="outline"
              className="cursor-pointer border-cyan-500/50 text-cyan-300"
              onClick={() => setUser('')}
            >
              Osoba: {userLabel} <X className="ml-1 h-3 w-3" />
            </Badge>
          )}
        </div>
      )}

      {loading && !data ? (
        <div className="flex justify-center py-10">
          <Loader2 className="h-6 w-6 animate-spin text-zinc-400" />
        </div>
      ) : error ? (
        <p className="py-8 text-center text-sm text-zinc-400">{error}</p>
      ) : data ? (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {[
              {
                label: 'Wejścia na panele',
                value: data.totals.visits.toLocaleString(APP_LOCALE),
                sub: `+ ${data.totals.tab_visits.toLocaleString(APP_LOCALE)} przełączeń zakładek`,
                icon: MousePointerClick,
              },
              { label: 'Łączny czas', value: formatDuration(data.totals.seconds), icon: Clock },
              { label: 'Aktywne osoby', value: data.totals.users, icon: Users },
              { label: 'Aktywne firmy', value: data.totals.companies, icon: Building2 },
            ].map(k => (
              <Card key={k.label} className="border-zinc-800 bg-zinc-900">
                <CardContent className="flex items-center gap-3 p-4">
                  <k.icon className="h-5 w-5 shrink-0 text-amber-400" />
                  <div className="min-w-0">
                    <div className="text-2xl font-bold">{k.value}</div>
                    <div className="text-xs text-zinc-400">{k.label}</div>
                    {k.sub && <div className="text-[11px] text-zinc-400">{k.sub}</div>}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          <Card className="border-zinc-800 bg-zinc-900">
            <CardHeader className="pb-2">
              <CardTitle className="text-base text-zinc-100">
                {company && !user ? 'Łącznie dla firmy' : 'Ranking paneli'}
                {companyLabel ? ` · ${companyLabel}` : ''}
                {userLabel ? ` · ${userLabel}` : ''}
              </CardTitle>
              <p className="text-xs text-zinc-400">
                Od panelu, na którym spędzono najwięcej czasu. Kliknij panel, żeby zobaczyć jego zakładki.
              </p>
            </CardHeader>
            <CardContent className="space-y-1 p-2 sm:p-4">
              {data.panels.length === 0 && (
                <p className="py-6 text-center text-sm text-zinc-400">
                  Brak danych w tym okresie. Statystyki zbierają się od wdrożenia tej funkcji.
                </p>
              )}
              <PanelList panels={data.panels} open={open} toggle={toggle} showCompanies={!company} />
            </CardContent>
          </Card>

          <Card className="border-zinc-800 bg-zinc-900">
            <CardHeader className="pb-2">
              <CardTitle className="text-base text-zinc-100">
                Co jest używane, a co nie{companyLabel ? ` · ${companyLabel}` : ''}
                {userLabel ? ` · ${userLabel}` : ''}
              </CardTitle>
              <p className="text-xs text-zinc-400">
                Wszystkie panele z menu i ich zakładki, także te, na które nikt nie wszedł. Na czerwono to, czego w
                wybranym okresie nie użyto.
              </p>
            </CardHeader>
            <CardContent className="p-3 sm:p-4">
              <Coverage panels={data.panels} catalog={data.catalog} />
            </CardContent>
          </Card>

          <Card className="border-zinc-800 bg-zinc-900">
            <CardHeader className="pb-2">
              <CardTitle className="text-base text-zinc-100">
                Najczęściej klikane przyciski{companyLabel ? ` · ${companyLabel}` : ''}
                {userLabel ? ` · ${userLabel}` : ''}
              </CardTitle>
              <p className="text-xs text-zinc-400">
                Które funkcje na panelach są faktycznie uruchamiane (np. „Dodaj fakturę”, „Eksport JPK”). Napisy z
                kwotami, datami i numerami nie są zapisywane.
              </p>
            </CardHeader>
            <CardContent className="p-3 sm:p-4">
              <ActionsList actions={data.actions} />
            </CardContent>
          </Card>

          <GroupsSection
            days={days}
            company={company}
            user={user}
            scopeLabel={[companyLabel, userLabel].filter(Boolean).join(' · ')}
          />

          {!company && (
            <Card className="border-zinc-800 bg-zinc-900">
              <CardHeader className="pb-2">
                <CardTitle className="text-base text-zinc-100">Firmy</CardTitle>
                <p className="text-xs text-zinc-400">Kliknij firmę, żeby zobaczyć jej ranking paneli i osoby.</p>
              </CardHeader>
              <CardContent className="overflow-x-auto p-0">
                <table className="w-full min-w-[640px] text-sm">
                  <thead className="text-left text-xs text-zinc-400">
                    <tr className="border-b border-zinc-800">
                      <th className="px-4 py-2 font-medium">Firma</th>
                      <th className="px-2 py-2 text-right font-medium">Osoby</th>
                      <th className="px-2 py-2 text-right font-medium">Wejścia</th>
                      <th className="px-2 py-2 text-right font-medium">Czas</th>
                      <th className="px-4 py-2 font-medium">Najczęściej używane</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.companies.map(c => (
                      <tr
                        key={c.id ?? 'none'}
                        className="cursor-pointer border-b border-zinc-800/60 hover:bg-zinc-800/40"
                        onClick={() => setCompany(c.id ?? 'none')}
                      >
                        <td className="px-4 py-2 font-medium">{c.name}</td>
                        <td className="px-2 py-2 text-right">{c.users}</td>
                        <td className="px-2 py-2 text-right">{c.visits}</td>
                        <td className="px-2 py-2 text-right">{formatDuration(c.seconds)}</td>
                        <td className="px-4 py-2 text-xs text-zinc-400">{c.top.map(t => t.label).join(', ')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          )}

          <Card className="border-zinc-800 bg-zinc-900">
            <CardHeader className="pb-2">
              <CardTitle className="text-base text-zinc-100">
                Użytkownicy{companyLabel ? ` · ${companyLabel}` : ''}
              </CardTitle>
              <p className="text-xs text-zinc-400">
                Kliknij osobę, żeby rozwinąć pod nią, gdzie spędza czas (panele i zakładki), w co klika i jak przechodzi
                między panelami.
              </p>
            </CardHeader>
            <CardContent className="overflow-x-auto p-0">
              <table className="w-full min-w-[720px] text-sm">
                <thead className="text-left text-xs text-zinc-400">
                  <tr className="border-b border-zinc-800">
                    <th className="px-4 py-2 font-medium">Osoba</th>
                    <th className="px-2 py-2 font-medium">Firma</th>
                    <th className="px-2 py-2 text-right font-medium">Wejścia</th>
                    <th className="px-2 py-2 text-right font-medium">Czas</th>
                    <th className="px-2 py-2 font-medium">Najdłużej na</th>
                    <th className="px-4 py-2 font-medium">Ostatnio</th>
                  </tr>
                </thead>
                <tbody>
                  {data.users.map(u => (
                    <Fragment key={u.id}>
                      <tr
                        className={`cursor-pointer border-b border-zinc-800/60 hover:bg-zinc-800/40 ${open[`row:${u.id}`] ? 'bg-cyan-500/10' : ''}`}
                        onClick={() => toggle(`row:${u.id}`)}
                        aria-expanded={!!open[`row:${u.id}`]}
                      >
                        <td className="px-4 py-2">
                          <div className="flex items-center gap-1 font-medium">
                            {open[`row:${u.id}`] ? (
                              <ChevronDown className="h-4 w-4 shrink-0 text-zinc-400" />
                            ) : (
                              <ChevronRight className="h-4 w-4 shrink-0 text-zinc-400" />
                            )}
                            {u.name}
                          </div>
                          <div className="text-xs text-zinc-400">
                            {u.email}
                            {u.role && ROLE[u.role] ? ` · ${ROLE[u.role]}` : ''}
                          </div>
                        </td>
                        <td className="px-2 py-2 text-xs text-zinc-400">{u.companies.join(', ')}</td>
                        <td className="px-2 py-2 text-right">{u.visits}</td>
                        <td className="px-2 py-2 text-right">{formatDuration(u.seconds)}</td>
                        <td className="px-2 py-2 text-xs text-zinc-400">{u.top?.label ?? '–'}</td>
                        <td className="px-4 py-2 text-xs text-zinc-400">{when(u.last_at)}</td>
                      </tr>
                      {open[`row:${u.id}`] && (
                        <tr className="border-b border-zinc-800/60 bg-zinc-950/40">
                          <td colSpan={6} className="px-3 py-3 sm:px-6">
                            <UserDetails
                              detail={data.perUser.find(p => p.user_id === u.id)}
                              open={open}
                              toggle={toggle}
                              onFilter={() => setUser(u.id)}
                              filtered={user === u.id}
                            />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  ))}
                  {data.users.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-6 text-center text-sm text-zinc-400">
                        Brak danych.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </CardContent>
          </Card>
          {company && !user && data.perUser.length > 0 && (
            <div className="space-y-3">
              <div>
                <h2 className="text-base font-semibold">Każdy pracownik osobno</h2>
                <p className="text-xs text-zinc-400">
                  Panele i zakładki każdej osoby w tej firmie, od najdłuższego czasu. Kliknij panel, żeby zobaczyć
                  zakładki.
                </p>
              </div>
              {data.perUser.map(pu => {
                const u = data.users.find(x => x.id === pu.user_id)
                if (!u) return null
                return (
                  <Card key={pu.user_id} className="border-zinc-800 bg-zinc-900">
                    <CardHeader className="pb-2">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <div className="min-w-0">
                          <CardTitle className="text-base text-zinc-100">{u.name}</CardTitle>
                          <p className="text-xs text-zinc-400">
                            {u.email}
                            {u.role && ROLE[u.role] ? ` · ${ROLE[u.role]}` : ''}
                          </p>
                        </div>
                        <div className="text-xs text-zinc-400">
                          <span className="font-semibold text-zinc-100">{formatDuration(u.seconds)}</span> · {u.visits}{' '}
                          wejść · ostatnio {when(u.last_at)}
                        </div>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-1 p-2 sm:p-4">
                      <PanelList
                        panels={pu.panels}
                        open={open}
                        toggle={toggle}
                        keyPrefix={`${pu.user_id}:`}
                        showUsers={false}
                      />
                      {pu.actions.length > 0 && (
                        <div className="mt-3 border-t border-zinc-800 pt-3">
                          <div className="mb-2 text-xs font-semibold text-zinc-400">Najczęściej klikane przyciski</div>
                          <ActionsList actions={pu.actions} showUsers={false} />
                        </div>
                      )}
                      {!!pu.moves?.length && (
                        <div className="mt-3 border-t border-zinc-800 pt-3">
                          <div className="mb-2 text-xs font-semibold text-zinc-400">Jak się porusza (skąd → dokąd)</div>
                          <UserMoves moves={pu.moves} />
                        </div>
                      )}
                      <div className="mt-3 border-t border-zinc-800 pt-3">
                        <button
                          type="button"
                          className="flex items-center gap-1 text-xs font-semibold text-zinc-400 hover:text-zinc-200"
                          onClick={() => toggle(`unused:${pu.user_id}`)}
                        >
                          {open[`unused:${pu.user_id}`] ? (
                            <ChevronDown className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5" />
                          )}
                          Czego ta osoba nie używa
                        </button>
                        {open[`unused:${pu.user_id}`] && (
                          <div className="mt-2">
                            <Coverage panels={pu.panels} catalog={data.catalog} compact />
                          </div>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                )
              })}
            </div>
          )}
        </>
      ) : null}
    </div>
  )
}
