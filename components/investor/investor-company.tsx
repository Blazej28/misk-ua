'use client'

import Link from 'next/link'
import { PROFIT_T, REPORT_T } from '@/lib/construction/texts'
import { ExternalLink, Pencil, Plus } from 'lucide-react'
import type { CompanyDetail } from '@/lib/investor/server'
import { grantProgress } from '@/lib/investor/core'
import { FLOW_LABELS, GRANT_SOURCES, GRANT_STATUS_LABELS, INV_T, ROLE_LABELS, TAX_LABELS } from '@/lib/investor/texts'
import { Bar, C, dateShort, Glass, Kpi, money, pct, Ring, SectionTitle, Trend } from './investor-ui'
import { MoneyChart } from './investor-chart'
import { removeRecord, RemoveButton, type EditTarget } from './investor-forms'

const ADD = 'inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-cyan-300/30 bg-cyan-300/10 px-3 text-xs font-medium text-cyan-100 hover:bg-cyan-300/20'
const STATUS_TONE: Record<string, string> = {
  opportunity: 'border-white/20 text-white/70',
  applied: 'border-amber-300/40 text-amber-200',
  granted: 'border-emerald-300/40 text-emerald-200',
  settling: 'border-cyan-300/40 text-cyan-200',
  settled: 'border-violet-300/40 text-violet-200',
  rejected: 'border-rose-300/30 text-rose-300/80',
}

/** Szczegóły jednej spółki. Wszystkie sekcje mają stałe wysokości (dane tylko przewijają się w środku). */
export function CompanyView({ d, loading, onEdit, onChanged }: { d: CompanyDetail | null; loading: boolean; onEdit: (t: EditTarget) => void; onChanged: () => void }) {
  const owner = d?.company.mode === 'owner'
  const h90 = d?.cash?.horizons[2]
  const companyId = d?.company.id ?? ''
  const del = (type: 'stake' | 'flow' | 'grant', id: string) => async () => {
    await removeRecord(companyId, type, id)
    onChanged()
  }
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi loading={loading || !d} label={INV_T.revenue12} value={money(d?.now.revenue)} sub={d && <Trend value={d.revenueChange} label={INV_T.vsPrev} />} />
        <Kpi
          loading={loading || !d}
          label={INV_T.result12}
          value={money(d?.now.result)}
          tone={d && d.now.result < 0 ? 'bad' : 'good'}
          sub={d && <>{INV_T.margin} {pct(d.now.margin)} · <Trend value={d.resultChange} /></>}
        />
        <Kpi loading={loading || !d} label={INV_T.cashNow} value={money(d?.cash?.start)} sub={d?.cash ? `${INV_T.overdue}: ${money(d.cash.overdue)}` : INV_T.none} />
        <Kpi
          loading={loading || !d}
          label={INV_T.forecast90}
          value={h90 ? money(h90.cautious) : INV_T.none}
          tone={h90 && h90.low.amount < 0 ? 'bad' : 'default'}
          sub={h90 ? `${INV_T.forecastRange}: ${money(h90.optimistic)}` : ''}
        />
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <Glass className="h-[380px] p-5 xl:col-span-8" glow="cyan">
          <div className="flex h-full flex-col">
            <SectionTitle title={INV_T.trendTitle} hint={INV_T.trendHint} />
            <div className="min-h-0 flex-1">{d && !loading ? <MoneyChart months={d.months} /> : <div className="h-full animate-pulse rounded-2xl bg-white/5" />}</div>
          </div>
        </Glass>

        <Glass className="h-[380px] p-5 xl:col-span-4" glow="pink">
          <div className="flex h-full flex-col">
            <SectionTitle title={INV_T.myMoneyTitle} hint={INV_T.myMoneyHint} />
            {!d || loading ? (
              <div className="flex-1 animate-pulse rounded-2xl bg-white/5" />
            ) : d.my ? (
              <div className="flex min-h-0 flex-1 flex-col gap-3">
                <div className="flex items-center gap-4">
                  <Ring value={d.company.sharePct} label={INV_T.myShare} color={C.costs} size={112} />
                  <div className="min-w-0 space-y-1 text-sm">
                    <Row label={INV_T.contributed} value={money(d.my.contributed)} />
                    <Row label={INV_T.loaned} value={money(d.my.loaned)} />
                    <Row label={INV_T.paidOut} value={money(d.my.paidOut)} />
                    <Row label={INV_T.repaid} value={money(d.my.repaid)} />
                  </div>
                </div>
                <div className="mt-auto space-y-2">
                  <Line label={INV_T.inBusiness} value={money(d.my.inBusiness)} />
                  <Line label={INV_T.cashReturn} value={pct(d.my.cashReturnPct)} />
                  <Line label={INV_T.shareOfResult} value={money(d.my.shareOfResult)} accent />
                </div>
              </div>
            ) : (
              <p className="text-sm text-white/50">{INV_T.noStake}</p>
            )}
          </div>
        </Glass>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <Glass className="h-[340px] p-5 xl:col-span-4">
          <div className="flex h-full flex-col">
            <SectionTitle title={INV_T.cashTitle} hint={INV_T.cashHint} />
            {!d || loading ? (
              <div className="flex-1 animate-pulse rounded-2xl bg-white/5" />
            ) : !d.cash ? (
              <p className="text-sm text-white/50">{INV_T.none}</p>
            ) : (
              <CashBars cash={d.cash} />
            )}
          </div>
        </Glass>

        <Glass className="h-[340px] p-5 xl:col-span-8" glow="cyan">
          <div className="flex h-full flex-col">
            <SectionTitle
              title={INV_T.projectsTitle}
              hint={INV_T.projectsHint}
              right={
                owner && (
                  <Link href="/invoices/projects" className={ADD}>
                    <ExternalLink className="h-3.5 w-3.5" /> {INV_T.openInApp}
                  </Link>
                )
              }
            />
            <div className="grid h-7 shrink-0 grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))] items-center gap-3 border-b border-white/10 text-[11px] uppercase tracking-wider text-white/40">
              <span>{INV_T.colProject}</span>
              <span className="text-right">{INV_T.colRevenue}</span>
              <span className="text-right">{INV_T.colCosts}</span>
              <span className="text-right">{INV_T.colBudget}</span>
              <span className="text-right">{INV_T.colRoi}</span>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto pr-1">
              {!d || loading ? (
                <div className="mt-2 h-full animate-pulse rounded-2xl bg-white/5" />
              ) : !d.projects.length ? (
                <p className="pt-3 text-sm text-white/50">{INV_T.projectsEmpty}</p>
              ) : (
                d.projects.map(p => (
                  <div key={p.id} className="grid h-16 grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))] items-center gap-3 border-b border-white/5 text-sm tabular-nums">
                    <div className="min-w-0">
                      <Link href={`/zestawienie-projektu/${p.id}`} target="_blank" className="block truncate text-white/90 hover:text-cyan-200 hover:underline" title={`${p.name} · ${REPORT_T.button}`}>
                        {p.name}
                      </Link>
                      <div className="mt-1 w-full max-w-[220px]">
                        <Bar value={p.budgetUsed} over={(p.budgetUsed ?? 0) > 100} />
                      </div>
                      {p.alerts.length > 0 && (
                        <div className={`mt-0.5 truncate text-[11px] ${p.alerts.some(a => a.level === 'danger') ? 'text-rose-300' : 'text-amber-300'}`} title={p.alerts.map(a => a.text).join('\n')}>
                          ⚠ {p.alerts[0].text}
                        </div>
                      )}
                    </div>
                    <span className="text-right text-white/80">{money(p.revenue)}</span>
                    <span className="text-right text-white/80">{money(p.costs)}</span>
                    <span className="text-right text-white/60" title={p.budgetUsed == null ? '' : `${pct(p.budgetUsed)} ${INV_T.budgetUsed}`}>
                      {money(p.planned)}
                    </span>
                    <span className={`text-right font-semibold ${p.roi == null ? 'text-white/40' : p.roi < 0 ? 'text-rose-300' : 'text-emerald-300'}`}>
                      {pct(p.roi)}
                      {p.roiForecast != null && (
                        <span className={`block text-[11px] font-normal ${p.roiForecast < 0 ? 'text-rose-300/80' : 'text-white/50'}`} title={PROFIT_T.roi}>
                          {PROFIT_T.colForecast.toLowerCase()} {pct(p.roiForecast)}
                        </span>
                      )}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </Glass>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <Glass className="h-[420px] p-5 xl:col-span-8" glow="violet">
          <div className="flex h-full flex-col">
            <SectionTitle
              title={INV_T.grantsTitle}
              hint={INV_T.grantsHint}
              right={
                owner && (
                  <button type="button" className={ADD} onClick={() => onEdit({ type: 'grant' })}>
                    <Plus className="h-3.5 w-3.5" /> {INV_T.addGrant}
                  </button>
                )
              }
            />
            <div className="grid h-[72px] shrink-0 grid-cols-4 gap-2">
              <Mini label={INV_T.grantsPipeline} value={money(d?.grants.pipeline)} />
              <Mini label={INV_T.grantsGranted} value={money(d?.grants.granted)} />
              <Mini label={INV_T.grantsToSpend} value={money(d?.grants.toSpend)} />
              <Mini label={INV_T.nextDeadline} value={dateShort(d?.grants.nextDeadline)} />
            </div>
            <div className="mt-3 grid min-h-0 flex-1 grid-cols-1 gap-4 md:grid-cols-[minmax(0,1fr)_220px]">
              <div className="min-h-0 overflow-y-auto pr-1">
                {!d || loading ? (
                  <div className="h-full animate-pulse rounded-2xl bg-white/5" />
                ) : !d.grantsList.length ? (
                  <p className="text-sm text-white/50">{INV_T.grantsEmpty}</p>
                ) : (
                  d.grantsList.map(g => {
                    const prog = grantProgress(g)
                    return (
                      <div key={g.id} className="flex h-[68px] items-center gap-3 border-b border-white/5">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className={`inline-flex h-5 shrink-0 items-center rounded-full border px-2 text-[10px] uppercase tracking-wider ${STATUS_TONE[g.status]}`}>{GRANT_STATUS_LABELS[g.status]}</span>
                            <span className="truncate text-sm text-white/90" title={g.name}>
                              {g.name}
                            </span>
                          </div>
                          <div className="mt-1 flex h-4 items-center gap-3 truncate text-[11px] text-white/45">
                            {g.program && <span className="truncate">{g.program}</span>}
                            <span className="tabular-nums">{money(g.amount_granted ?? g.amount_requested)}</span>
                            {g.status === 'opportunity' && g.apply_deadline && <span>{INV_T.applyBy} {dateShort(g.apply_deadline)}</span>}
                            {(g.status === 'granted' || g.status === 'settling') && g.settle_deadline && <span>{INV_T.settleBy} {dateShort(g.settle_deadline)}</span>}
                          </div>
                          <div className="mt-1 w-full max-w-[260px]">{prog != null && <Bar value={prog} color={C.result} />}</div>
                        </div>
                        {g.link && (
                          <a href={g.link} target="_blank" rel="noreferrer noopener" className="text-white/40 hover:text-white" title={INV_T.fLink}>
                            <ExternalLink className="h-4 w-4" />
                          </a>
                        )}
                        {owner && (
                          <>
                            <button type="button" className="text-white/40 hover:text-white" onClick={() => onEdit({ type: 'grant', id: g.id, values: g as unknown as Record<string, unknown> })}>
                              <Pencil className="h-4 w-4" />
                            </button>
                            <RemoveButton onConfirm={del('grant', g.id)} />
                          </>
                        )}
                      </div>
                    )
                  })
                )}
              </div>
              <div className="min-h-0 overflow-y-auto rounded-2xl border border-white/10 bg-white/[0.03] p-3">
                <div className="mb-2 text-[11px] uppercase tracking-wider text-white/50">{INV_T.grantsWhere}</div>
                {GRANT_SOURCES.map(s => (
                  <a key={s.url} href={s.url} target="_blank" rel="noreferrer noopener" className="block rounded-lg px-2 py-1.5 hover:bg-white/5">
                    <div className="flex items-center gap-1 truncate text-sm text-cyan-100">
                      {s.name} <ExternalLink className="h-3 w-3" />
                    </div>
                    <div className="line-clamp-1 text-[11px] text-white/45">{s.hint}</div>
                  </a>
                ))}
              </div>
            </div>
          </div>
        </Glass>

        <Glass className="h-[420px] p-5 xl:col-span-4" glow="pink">
          <div className="flex h-full flex-col">
            <SectionTitle
              title={INV_T.peopleTitle}
              hint={INV_T.peopleHint}
              right={
                owner && (
                  <button type="button" className={ADD} onClick={() => onEdit({ type: 'stake' })}>
                    <Plus className="h-3.5 w-3.5" /> {INV_T.addStake}
                  </button>
                )
              }
            />
            <div className="min-h-0 flex-1 overflow-y-auto pr-1">
              <div className="mb-1 text-[11px] uppercase tracking-wider text-white/40">{INV_T.stakeholders}</div>
              {!d || loading ? (
                <div className="h-24 animate-pulse rounded-2xl bg-white/5" />
              ) : !d.stakes.length ? (
                <p className="mb-3 text-sm text-white/50">{INV_T.noStakeholders}</p>
              ) : (
                d.stakes.map(s => (
                  <div key={s.id} className="flex min-h-[60px] items-center gap-3 border-b border-white/5 py-2">
                    <div className="flex h-10 w-14 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500/40 to-cyan-400/30 font-mono text-sm font-semibold tabular-nums">{s.share_pct == null ? '—' : `${s.share_pct}%`}</div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 truncate text-sm text-white/90">
                        <span className="truncate">{s.name}</span>
                        {s.mine && <span className="rounded-full bg-cyan-300/20 px-1.5 text-[10px] text-cyan-100">{INV_T.mineBadge}</span>}
                      </div>
                      <div className="line-clamp-2 text-[11px] text-white/50">{[s.role_label, s.responsibility].filter(Boolean).join(' · ') || INV_T.none}</div>
                      {owner && s.email && <div className="truncate text-[10px] text-white/35">{s.email} · {s.linked ? INV_T.stakeLinked : INV_T.stakeNotLinked}</div>}
                    </div>
                    {owner && (
                      <div className="flex shrink-0 flex-col items-end">
                        <button type="button" className="h-7 text-white/40 hover:text-white" onClick={() => onEdit({ type: 'stake', id: s.id, values: s as unknown as Record<string, unknown> })}>
                          <Pencil className="h-4 w-4" />
                        </button>
                        <RemoveButton onConfirm={del('stake', s.id)} />
                      </div>
                    )}
                  </div>
                ))
              )}
              <div className="mb-1 mt-3 text-[11px] uppercase tracking-wider text-white/40">{INV_T.team}</div>
              {d?.team.map(t => (
                <div key={t.name + t.roles.join()} className="flex h-9 items-center justify-between gap-2 border-b border-white/5 text-sm">
                  <span className="truncate text-white/80">{t.name}</span>
                  <span className="shrink-0 text-[11px] text-white/45">{t.roles.map(r => ROLE_LABELS[r] ?? r).join(', ')}</span>
                </div>
              ))}
            </div>
          </div>
        </Glass>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <Glass className="h-[340px] p-5">
          <div className="flex h-full flex-col">
            <SectionTitle title={INV_T.reportsTitle} hint={INV_T.reportsHint} />
            <div className="min-h-0 flex-1 overflow-y-auto pr-1">
              {!d || loading ? (
                <div className="h-full animate-pulse rounded-2xl bg-white/5" />
              ) : !d.taxes.length ? (
                <p className="text-sm text-white/50">{INV_T.reportsEmpty}</p>
              ) : (
                d.taxes.map(t => {
                  const left = t.amount - t.paid_amount
                  return (
                    <div key={t.id} className="flex h-11 items-center gap-3 border-b border-white/5 text-sm tabular-nums">
                      <span className="w-36 shrink-0 truncate text-white/90">{(TAX_LABELS as Record<string, string>)[t.tax_type] ?? t.tax_type}</span>
                      <span className="w-20 shrink-0 text-white/50">{t.month ?? ''}</span>
                      <span className="flex-1 text-right text-white/80">{money(t.amount)}</span>
                      <span className={`w-40 shrink-0 truncate whitespace-nowrap text-right text-xs ${left > 0.005 ? 'text-amber-200' : 'text-emerald-300'}`}>{left > 0.005 ? `${INV_T.toPay} ${dateShort(t.due_date)}` : INV_T.paid}</span>
                    </div>
                  )
                })
              )}
            </div>
          </div>
        </Glass>

        <Glass className="h-[340px] p-5" glow="cyan">
          <div className="flex h-full flex-col">
            <SectionTitle
              title={INV_T.flowsTitle}
              right={
                owner &&
                !!d?.stakes.length && (
                  <button type="button" className={ADD} onClick={() => onEdit({ type: 'flow' })}>
                    <Plus className="h-3.5 w-3.5" /> {INV_T.addFlow}
                  </button>
                )
              }
            />
            <div className="min-h-0 flex-1 overflow-y-auto pr-1">
              {!d || loading ? (
                <div className="h-full animate-pulse rounded-2xl bg-white/5" />
              ) : !d.flows.length ? (
                <p className="text-sm text-white/50">{INV_T.flowsEmpty}</p>
              ) : (
                d.flows.map(f => (
                  <div key={f.id} className="flex h-11 items-center gap-3 border-b border-white/5 text-sm tabular-nums">
                    <span className="w-28 shrink-0 truncate whitespace-nowrap text-white/50">{dateShort(f.flow_date)}</span>
                    <span className="min-w-0 flex-1 truncate text-white/85" title={f.note ?? ''}>
                      {f.stake_name} · <span className="text-white/50">{FLOW_LABELS[f.kind]}</span>
                    </span>
                    <span className={`shrink-0 text-right ${f.incoming ? 'text-cyan-200' : 'text-pink-200'}`}>
                      {f.incoming ? '+' : '−'}
                      {money(f.amount)}
                    </span>
                    {owner && <RemoveButton onConfirm={del('flow', f.id)} />}
                  </div>
                ))
              )}
            </div>
          </div>
        </Glass>
      </div>
    </div>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="truncate text-white/55">{label}</span>
      <span className="shrink-0 font-mono tabular-nums text-white">{value}</span>
    </div>
  )
}

function Line({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="flex h-11 items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.03] px-3">
      <span className="truncate text-[11px] uppercase tracking-wider text-white/50" title={label}>
        {label}
      </span>
      <span className={`shrink-0 font-mono text-base font-semibold tabular-nums ${accent ? 'text-pink-200' : 'text-white'}`}>{value}</span>
    </div>
  )
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex h-[68px] flex-col justify-center rounded-2xl border border-white/10 bg-white/[0.03] px-3">
      <span className="line-clamp-1 text-[10px] uppercase tracking-wider text-white/45" title={label}>
        {label}
      </span>
      <span className="truncate font-mono text-base font-semibold tabular-nums text-white" title={value}>
        {value}
      </span>
    </div>
  )
}

function CashBars({ cash }: { cash: NonNullable<CompanyDetail['cash']> }) {
  const all = cash.horizons.flatMap(h => [h.cautious, h.optimistic, h.low.amount]).concat(cash.start)
  const max = Math.max(1, ...all.map(v => Math.abs(v)))
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 items-end justify-around gap-3 border-b border-white/10 pb-2">
        {[{ days: 0, cautious: cash.start, optimistic: cash.start }, ...cash.horizons].map(h => (
          <div key={h.days} className="flex h-full w-14 flex-col items-center justify-end gap-1">
            <span className="h-4 font-mono text-[11px] tabular-nums text-white/70">{money(h.cautious).replace(/\s\S+$/, '')}</span>
            <div className="relative flex w-full flex-1 items-end">
              <div className="absolute bottom-0 left-1 right-1 rounded-t-md border border-dashed border-cyan-300/40" style={{ height: `${(Math.max(0, h.optimistic) / max) * 100}%` }} />
              <div
                className="relative w-full rounded-t-md"
                style={{ height: `${(Math.abs(h.cautious) / max) * 100}%`, background: h.cautious < 0 ? '#f43f5e' : 'linear-gradient(to top, #0ea5c6, #8b5cf6)', boxShadow: `0 0 16px ${h.cautious < 0 ? '#f43f5e' : '#0ea5c6'}` }}
              />
            </div>
          </div>
        ))}
      </div>
      <div className="flex h-6 shrink-0 justify-around text-[11px] text-white/50">
        {['0', ...cash.horizons.map(h => String(h.days))].map(x => (
          <span key={x} className="w-14 text-center">
            {x === '0' ? INV_T.today : `${x} ${INV_T.days}`}
          </span>
        ))}
      </div>
      {cash.horizons[2] && (
        <p className={`h-5 truncate text-xs ${cash.horizons[2].low.amount < 0 ? 'text-rose-300' : 'text-white/50'}`}>
          {INV_T.lowPoint}: {money(cash.horizons[2].low.amount)} · {dateShort(cash.horizons[2].low.date)}
          {cash.horizons[2].low.amount < 0 ? ` · ${INV_T.noCash}` : ''}
        </p>
      )}
    </div>
  )
}
