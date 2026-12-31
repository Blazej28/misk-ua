'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, LogOut, Orbit, Sparkles } from 'lucide-react'
import { useAuth } from '@/lib/auth'
import { ownAppPath } from '@/lib/own-app-path'
import { useUrlState } from '@/lib/use-url-state'
import { MiskLogo } from '@/components/brand/misk-logo'
import type { CompanyDetail, CompanySummary } from '@/lib/investor/server'
import { cashCoverageMonths, change } from '@/lib/investor/core'
import { INV_T } from '@/lib/investor/texts'
import {
  C,
  dateShort,
  Glass,
  Kpi,
  money,
  pct,
  Ring,
  SectionTitle,
  signalText,
  SignalList,
  Sparkline,
  Trend,
} from './investor-ui'
import { CompanyView } from './investor-company'
import { RecordDialog, type EditTarget } from './investor-forms'

interface Portfolio {
  today: string
  needsMigration: boolean
  user: { name: string }
  companies: CompanySummary[]
  totals: Record<string, number>
}

/** Panel inwestora: portfel spółek („Cały portfel”) i szczegóły wybranej spółki (?firma=). */
export function InvestorPanel() {
  const { currentUser, logout } = useAuth()
  const router = useRouter()
  const [data, setData] = useState<Portfolio | null>(null)
  const [error, setError] = useState(false)
  const [firma, setFirma] = useUrlState('firma')
  const [detail, setDetail] = useState<CompanyDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [edit, setEdit] = useState<EditTarget | null>(null)

  const loadPortfolio = useCallback(async () => {
    try {
      const res = await fetch('/api/inwestor', { cache: 'no-store' })
      if (!res.ok) throw new Error(String(res.status))
      setData(await res.json())
      setError(false)
    } catch {
      setError(true)
    }
  }, [])
  const loadDetail = useCallback(async (id: string, quiet = false) => {
    if (!quiet) setDetailLoading(true)
    try {
      const res = await fetch(`/api/inwestor/${encodeURIComponent(id)}`, { cache: 'no-store' })
      if (!res.ok) throw new Error(String(res.status))
      setDetail(await res.json())
    } catch {
      setDetail(null)
    } finally {
      setDetailLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadPortfolio()
  }, [loadPortfolio])
  useEffect(() => {
    if (firma) void loadDetail(firma)
    else setDetail(null)
  }, [firma, loadDetail])

  const selected = useMemo(() => data?.companies.find(c => c.company.id === firma) ?? null, [data, firma])
  const t = data?.totals
  const portfolioMargin = t && t.revenue > 0 ? (t.result / t.revenue) * 100 : null
  const coverage = t ? cashCoverageMonths(t.cash, t.costs) : null
  // Sygnały wszystkich spółek: najpierw najpoważniejsze
  const rank = { danger: 0, warn: 1, info: 2 } as const
  const signals = (data?.companies ?? [])
    .flatMap(c =>
      (c.signals ?? []).map(sg => ({
        key: `${c.company.id}-${sg.code}`,
        level: sg.level,
        text: signalText(sg),
        who: c.company.name,
        id: c.company.id,
      })),
    )
    .sort((a, b) => rank[a.level] - rank[b.level])
  const hasCompanies = !!currentUser?.has_companies || currentUser?.role === 'super_admin'
  const loading = !data && !error

  return (
    <div className="mx-auto max-w-[1440px] px-4 pb-16 sm:px-8">
      {/* Nagłówek: stała wysokość */}
      <header className="flex h-20 items-center gap-4">
        <MiskLogo tone="dark" subtitle={false} className="w-24 shrink-0" />
        <span className="hidden h-6 w-px bg-white/15 sm:block" />
        <span className="hidden truncate text-sm text-white/60 sm:block">{currentUser?.name}</span>
        <div className="ml-auto flex items-center gap-2">
          {hasCompanies && (
            <Link
              href={ownAppPath(currentUser)}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-white/15 px-4 text-sm text-white/75 hover:bg-white/10"
            >
              <ArrowLeft className="h-4 w-4" /> <span className="hidden sm:inline">{INV_T.backToApp}</span>
            </Link>
          )}
          <button
            type="button"
            onClick={() => {
              logout()
              router.replace('/login')
            }}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/15 text-white/70 hover:bg-white/10"
            title={INV_T.logout}
            aria-label={INV_T.logoutLabel}
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Hero: stała wysokość */}
      <section className="relative flex h-[220px] items-center justify-between gap-6 overflow-hidden">
        <div className="min-w-0">
          <div className="mb-3 inline-flex h-7 items-center gap-2 rounded-full border border-cyan-300/30 bg-cyan-300/10 px-3 text-[11px] uppercase tracking-[0.3em] text-cyan-100">
            <Orbit className="h-3.5 w-3.5" /> {INV_T.title}
          </div>
          <h1 className="bg-gradient-to-r from-white via-violet-200 to-cyan-200 bg-clip-text text-4xl font-black leading-[1.05] tracking-tight text-transparent drop-shadow-[0_0_30px_rgba(139,92,246,0.45)] sm:text-6xl lg:text-7xl">
            {INV_T.slogan}
          </h1>
          <p className="mt-3 line-clamp-1 text-sm text-white/55 sm:text-base">
            {INV_T.subtitle}
            {data && (
              <span className="text-white/55">
                {' '}
                · {INV_T.asOf} {dateShort(data.today)}
              </span>
            )}
          </p>
        </div>
        <div className="hidden shrink-0 lg:block">
          <Ring value={selected ? selected.now.margin : portfolioMargin} size={176} label={INV_T.margin} />
        </div>
      </section>

      {/* Wybór spółki: stała wysokość, przewijany w bok */}
      <nav className="mb-6 flex h-14 items-center gap-2 overflow-x-auto pb-1">
        <Pill active={!firma} onClick={() => setFirma('')}>
          <Sparkles className="h-4 w-4" /> {INV_T.portfolio}
        </Pill>
        {data?.companies.map(c => (
          <Pill key={c.company.id} active={firma === c.company.id} onClick={() => setFirma(c.company.id)}>
            <span className="max-w-[220px] truncate">{c.company.name}</span>
            <span className={`h-2 w-2 rounded-full ${c.now.result < 0 ? 'bg-rose-400' : 'bg-emerald-400'}`} />
          </Pill>
        ))}
      </nav>

      {data?.needsMigration && <Notice>{INV_T.needsMigration}</Notice>}
      {error && <Notice>{INV_T.error}</Notice>}
      {data && !data.companies.length && <Notice>{INV_T.empty}</Notice>}

      {firma ? (
        <CompanyView
          d={detail}
          loading={detailLoading}
          onEdit={setEdit}
          onChanged={() => firma && void Promise.all([loadDetail(firma, true), loadPortfolio()])}
        />
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi
              loading={loading}
              label={INV_T.revenue12}
              value={money(t?.revenue)}
              sub={t && <Trend value={change(t.revenue, t.revenueBefore)} label={INV_T.vsPrev} />}
            />
            <Kpi
              loading={loading}
              label={INV_T.result12}
              value={money(t?.result)}
              tone={t && t.result < 0 ? 'bad' : 'good'}
              sub={
                t && (
                  <>
                    {INV_T.margin} {pct(portfolioMargin == null ? null : Math.round(portfolioMargin * 10) / 10)} ·{' '}
                    <Trend value={change(t.result, t.resultBefore)} />
                  </>
                )
              }
            />
            <Kpi
              loading={loading}
              label={INV_T.cashNow}
              value={money(t?.cash)}
              sub={
                t
                  ? `${INV_T.overdue}: ${money(t.overdue)}${coverage != null ? ` · ${INV_T.coverage(coverage)}` : ''}`
                  : ''
              }
            />
            <Kpi
              loading={loading}
              label={INV_T.forecast90}
              value={money(t?.cash90Cautious)}
              tone={t && t.cash90Cautious < 0 ? 'bad' : 'default'}
              sub={t ? `${INV_T.forecastRange}: ${money(t.cash90Optimistic)}` : ''}
            />
          </div>

          {data && data.companies.length > 0 && (
            <Glass className="p-5" glow={signals.some(x => x.level === 'danger') ? 'pink' : 'violet'}>
              <SectionTitle title={INV_T.signalsTitle} hint={INV_T.signalsHint} />
              <div className="max-h-[220px] overflow-y-auto pr-1">
                <SignalList items={signals} empty={INV_T.signalsNone} />
              </div>
            </Glass>
          )}

          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
            {loading
              ? [0, 1, 2].map(i => (
                  <Glass key={i} className="h-[248px] animate-pulse p-5">
                    <div />
                  </Glass>
                ))
              : data?.companies.map(c => (
                  <button
                    key={c.company.id}
                    type="button"
                    onClick={() => setFirma(c.company.id)}
                    className="group text-left"
                  >
                    <Glass
                      className="h-[248px] p-5 transition-colors group-hover:border-cyan-300/40"
                      glow={c.now.result < 0 ? 'pink' : 'cyan'}
                    >
                      <div className="flex h-full flex-col">
                        <div className="flex h-10 items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="truncate text-lg font-semibold text-white">{c.company.name}</div>
                            <div className="h-4 truncate text-[11px] text-white/55">{c.company.nip ?? ''}</div>
                          </div>
                          <span className="inline-flex h-6 shrink-0 items-center rounded-full border border-white/15 px-2 text-[10px] uppercase tracking-wider text-white/60">
                            {c.company.mode === 'owner' ? INV_T.modeOwner : INV_T.modeInvestor}
                            {c.company.sharePct != null && ` · ${pct(c.company.sharePct)}`}
                          </span>
                        </div>
                        <div className="mt-3 flex h-[52px] items-center">
                          <Sparkline
                            values={c.months.map(m => m.result)}
                            color={c.now.result < 0 ? C.costs : C.revenue}
                            width={320}
                            height={52}
                          />
                        </div>
                        <div className="mt-auto grid grid-cols-3 gap-2">
                          <Stat label={INV_T.result12} value={money(c.now.result)} bad={c.now.result < 0} />
                          <Stat label={INV_T.cashNow} value={money(c.cash?.start)} />
                          <Stat
                            label={c.my ? INV_T.shareOfResult : INV_T.margin}
                            value={c.my ? money(c.my.shareOfResult) : pct(c.now.margin)}
                          />
                        </div>
                        <div className="mt-2 h-5">
                          <Trend value={c.revenueChange} label={`${INV_T.revenue.toLowerCase()} ${INV_T.vsPrev}`} />
                        </div>
                      </div>
                    </Glass>
                  </button>
                ))}
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <Glass className="h-[180px] p-5" glow="pink">
              <div className="mb-3 text-sm font-semibold uppercase tracking-[0.2em] text-white/80">
                {INV_T.myMoneyTitle}
              </div>
              <div className="grid grid-cols-3 gap-2">
                <Stat label={INV_T.contributed} value={money(t?.contributed)} />
                <Stat label={INV_T.paidOut} value={money(t?.paidOut)} />
                <Stat label={INV_T.shareOfResult} value={money(t?.shareOfResult)} />
              </div>
            </Glass>
            <Glass className="h-[180px] p-5" glow="violet">
              <div className="mb-3 text-sm font-semibold uppercase tracking-[0.2em] text-white/80">
                {INV_T.grantsTitle}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Stat label={INV_T.grantsPipeline} value={money(t?.grantsPipeline)} />
                <Stat label={INV_T.grantsToSpend} value={money(t?.grantsToSpend)} />
              </div>
            </Glass>
          </div>
        </div>
      )}

      {detail && (
        <RecordDialog
          companyId={detail.company.id}
          target={edit}
          stakes={detail.stakes.map(s => ({ id: s.id, name: s.name }))}
          projects={detail.projects.map(p => ({ id: p.id, name: p.name }))}
          onClose={() => setEdit(null)}
          onSaved={() => {
            setEdit(null)
            void Promise.all([loadDetail(detail.company.id, true), loadPortfolio()])
          }}
        />
      )}
    </div>
  )
}

function Pill({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`inline-flex h-10 shrink-0 items-center gap-2 rounded-full border px-4 text-sm transition-colors ${
        active
          ? 'border-cyan-300/60 bg-gradient-to-r from-cyan-400/25 to-violet-500/25 text-white shadow-[0_0_24px_-6px_rgba(34,211,238,0.8)]'
          : 'border-white/10 bg-white/[0.04] text-white/65 hover:text-white'
      }`}
    >
      {children}
    </button>
  )
}

function Stat({ label, value, bad }: { label: string; value: string; bad?: boolean }) {
  return (
    <div className="flex h-[64px] min-w-0 flex-col justify-center rounded-2xl border border-white/10 bg-white/[0.03] px-3">
      <span className="line-clamp-1 text-[10px] uppercase tracking-wider text-white/55" title={label}>
        {label}
      </span>
      <span
        className={`truncate font-mono text-sm font-semibold tabular-nums ${bad ? 'text-rose-300' : 'text-white'}`}
        title={value}
      >
        {value}
      </span>
    </div>
  )
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <div className="mb-5 rounded-2xl border border-amber-300/30 bg-amber-300/10 px-4 py-3 text-sm text-amber-100">
      {children}
    </div>
  )
}
