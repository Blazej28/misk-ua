'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, Loader2, RefreshCw } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { ANSWER_CATEGORIES, type Bucket, type QualityStats } from '@/lib/si-msk/answer-quality-core'
import type { LearningStats } from '@/lib/invoicing/supplier-rules'
import {
  AQ_LOCALE,
  AQ_UI,
  LEARNING_UI,
  CATEGORY_LABELS,
  REASON_LABELS,
  SOURCE_LABELS,
  STATUS_LABELS,
} from '@/lib/si-msk/answer-quality-texts'

interface HistoryRow {
  id: string
  created_at: string
  reviewer_name: string | null
  status: 'partial' | 'incorrect'
  previous_status: string | null
  corrected_answer: string | null
  error_reason: string | null
  error_note: string | null
  sent_to_client: boolean
  proposed_knowledge: boolean
  category: string | null
  ai_assistant_answers: { question: string; answer: string | null } | null
  companies: { name: string | null } | null
}

interface Data {
  stats: QualityStats
  history: HistoryRow[]
  companies: { id: string; name: string | null }[]
  knowledgeProposals: number
  learning?: LearningStats | null
}

const pct = (v: number | null) => (v === null ? '—' : `${v.toLocaleString(AQ_LOCALE)}%`)
const n = (v: number) => v.toLocaleString(AQ_LOCALE)
const label = <T extends string>(m: Record<T, string>, k: string | null) =>
  (k && (m as Record<string, string>)[k]) || k || '—'

/**
 * Panel superadmina → „Skuteczność MiSKi”: ile odpowiedzi AI, ile sprawdzonych, % poprawnych (tylko ze sprawdzonych),
 * % wymagających korekty, % przekazanych księgowym, najczęstsze błędy, kategorie, źródło (kod / model),
 * zmiany w czasie i historia korekt. Filtry: okres, kategoria, firma, źródło.
 */
export default function MiskaEffectivenessPage() {
  const [days, setDays] = useState('30')
  const [category, setCategory] = useState('')
  const [company, setCompany] = useState('')
  const [source, setSource] = useState('')
  const [data, setData] = useState<Data | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const p = new URLSearchParams({ days })
      if (category) p.set('category', category)
      if (company) p.set('company_id', company)
      if (source) p.set('source', source)
      const r = await fetch(`/api/ai-center/skutecznosc?${p}`, { cache: 'no-store' })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || 'Błąd')
      setData(d)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [days, category, company, source])

  useEffect(() => {
    load()
  }, [load])

  const s = data?.stats
  const sel = 'h-9 rounded-md border border-zinc-700 bg-zinc-900 px-2 text-sm text-zinc-100'

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 text-zinc-100 md:p-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href="/nimda" className="mb-2 inline-flex items-center gap-1 text-sm text-zinc-400 hover:text-zinc-200">
            <ArrowLeft className="h-4 w-4" /> {AQ_UI.superadminPanel}
          </Link>
          <h1 className="text-2xl font-bold">{AQ_UI.statsTitle}</h1>
          <p className="max-w-3xl text-sm text-zinc-400">{AQ_UI.statsIntro}</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" className="border-zinc-700 bg-zinc-900" asChild>
            <Link href="/ai-center/weryfikacja">{AQ_UI.reviewInCenter}</Link>
          </Button>
          <Button variant="outline" size="sm" className="border-zinc-700 bg-zinc-900" onClick={load}>
            <RefreshCw className="mr-2 h-4 w-4" /> {AQ_UI.refresh}
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <select className={sel} value={days} onChange={e => setDays(e.target.value)} aria-label={AQ_UI.period}>
          {Object.entries(AQ_UI.periods).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
        <select
          className={sel}
          value={category}
          onChange={e => setCategory(e.target.value)}
          aria-label={AQ_UI.category}
        >
          <option value="">{AQ_UI.allCategories}</option>
          {ANSWER_CATEGORIES.map(c => (
            <option key={c} value={c}>
              {CATEGORY_LABELS[c]}
            </option>
          ))}
        </select>
        <select className={sel} value={company} onChange={e => setCompany(e.target.value)} aria-label={AQ_UI.company}>
          <option value="">{AQ_UI.allCompanies}</option>
          {(data?.companies ?? []).map(c => (
            <option key={c.id} value={c.id}>
              {c.name ?? c.id}
            </option>
          ))}
        </select>
        <select className={sel} value={source} onChange={e => setSource(e.target.value)} aria-label={AQ_UI.source}>
          <option value="">{AQ_UI.allSources}</option>
          <option value="model">{SOURCE_LABELS.model}</option>
          <option value="code">{SOURCE_LABELS.code}</option>
        </select>
      </div>

      {loading && !data ? (
        <div className="flex justify-center p-10">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : error ? (
        <p className="text-red-400">{error}</p>
      ) : !s || s.total === 0 ? (
        <p className="text-zinc-400">{AQ_UI.noData}</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
            <Tile label={AQ_UI.total} value={n(s.total)} />
            <Tile
              label={AQ_UI.verified}
              value={n(s.verified)}
              hint={s.total ? `${pct(Math.round((s.verified / s.total) * 1000) / 10)}` : undefined}
            />
            <Tile
              label={AQ_UI.pctCorrect}
              value={pct(s.pctCorrect)}
              hint={s.verified ? `${n(s.correct)} / ${n(s.verified)}` : AQ_UI.noVerified}
            />
            <Tile
              label={AQ_UI.pctNeedsCorrection}
              value={pct(s.pctNeedsCorrection)}
              hint={s.verified ? `${n(s.partial + s.incorrect)} / ${n(s.verified)}` : AQ_UI.noVerified}
            />
            <Tile label={AQ_UI.pctForwarded} value={pct(s.pctForwarded)} hint={`${n(s.forwarded)} / ${n(s.total)}`} />
            <Tile label={AQ_UI.pending} value={n(s.pending)} />
          </div>

          {data!.knowledgeProposals > 0 && (
            <Card className="border-amber-700/50 bg-zinc-900">
              <CardContent className="flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
                <span>
                  {AQ_UI.knowledgeProposals}: <b>{data!.knowledgeProposals}</b>
                </span>
                <Link href="/nimda/si-msk/wiedza" className="text-amber-400 underline">
                  {AQ_UI.knowledgeLink}
                </Link>
              </CardContent>
            </Card>
          )}
          <p className="text-xs text-zinc-400">{AQ_UI.knowledgeNote}</p>

          {data!.learning && (
            <Section title={LEARNING_UI.title}>
              <p className="text-xs text-zinc-400">{LEARNING_UI.intro}</p>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
                <Tile
                  label={LEARNING_UI.accuracy}
                  value={pct(data!.learning.pctAccurate)}
                  hint={`${n(data!.learning.proposed - data!.learning.corrected)} / ${n(data!.learning.proposed)}`}
                />
                <Tile
                  label={LEARNING_UI.proposed}
                  value={n(data!.learning.proposed)}
                  hint={`${LEARNING_UI.byRule}: ${n(data!.learning.proposedByRule)}`}
                />
                <Tile label={LEARNING_UI.confirmed} value={n(data!.learning.confirmed)} />
                <Tile label={LEARNING_UI.corrected} value={n(data!.learning.corrected)} />
                <Tile label={LEARNING_UI.manual} value={n(data!.learning.manual)} />
              </div>
            </Section>
          )}

          <div className="grid gap-4 lg:grid-cols-2">
            <Section title={AQ_UI.topErrors}>
              {s.topErrors.length === 0 ? (
                <p className="text-sm text-zinc-400">—</p>
              ) : (
                <ul className="space-y-2 text-sm">
                  {s.topErrors.map(e => (
                    <li key={e.reason} className="space-y-1">
                      <div className="flex justify-between gap-2">
                        <span>{label(REASON_LABELS, e.reason)}</span>
                        <span className="tabular-nums text-zinc-300">{n(e.count)}</span>
                      </div>
                      <div className="h-2 rounded bg-zinc-800">
                        <div
                          className="h-2 rounded bg-zinc-300"
                          style={{ width: `${(e.count / s.topErrors[0].count) * 100}%` }}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
            <Section title={AQ_UI.bySource}>
              <BucketTable
                rows={s.bySource.map(b => ({ key: b.source, name: label(SOURCE_LABELS, b.source), b }))}
                head={AQ_UI.colSource}
              />
            </Section>
          </div>

          <Section title={AQ_UI.byCategory}>
            <BucketTable
              rows={s.byCategory.map(b => ({ key: b.category, name: label(CATEGORY_LABELS, b.category), b }))}
              head={AQ_UI.colCategory}
            />
          </Section>

          <Section title={AQ_UI.timeline}>
            <Timeline rows={s.timeline} />
            <div className="mt-3">
              <BucketTable rows={s.timeline.map(b => ({ key: b.period, name: b.period, b }))} head={AQ_UI.colPeriod} />
            </div>
          </Section>

          <Section title={AQ_UI.history}>
            {data!.history.length === 0 ? (
              <p className="text-sm text-zinc-400">—</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[900px] text-left text-xs">
                  <thead className="text-zinc-400">
                    <tr>
                      <th className="p-2">{AQ_UI.colWhen}</th>
                      <th className="p-2">{AQ_UI.colWho}</th>
                      <th className="p-2">{AQ_UI.company}</th>
                      <th className="p-2">{AQ_UI.colQuestion}</th>
                      <th className="p-2">{AQ_UI.colOriginal}</th>
                      <th className="p-2">{AQ_UI.colCorrected}</th>
                      <th className="p-2">{AQ_UI.colReason}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data!.history.map(h => (
                      <tr key={h.id} className="border-t border-zinc-800 align-top">
                        <td className="whitespace-nowrap p-2">{new Date(h.created_at).toLocaleString(AQ_LOCALE)}</td>
                        <td className="p-2">{h.reviewer_name ?? '—'}</td>
                        <td className="p-2">{h.companies?.name ?? '—'}</td>
                        <td className="max-w-[220px] whitespace-pre-wrap p-2">
                          {h.ai_assistant_answers?.question ?? '—'}
                        </td>
                        <td className="max-w-[260px] whitespace-pre-wrap p-2 text-zinc-400">
                          {h.ai_assistant_answers?.answer ?? '—'}
                        </td>
                        <td className="max-w-[260px] whitespace-pre-wrap p-2">{h.corrected_answer ?? '—'}</td>
                        <td className="p-2">
                          <div>{STATUS_LABELS[h.status]}</div>
                          <div className="text-zinc-400">{label(REASON_LABELS, h.error_reason)}</div>
                          {h.error_note && <div className="text-zinc-400">{h.error_note}</div>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Section>
        </>
      )}
    </div>
  )
}

function Tile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card className="border-zinc-800 bg-zinc-900">
      <CardContent className="p-4">
        <div className="text-2xl font-semibold tabular-nums">{value}</div>
        <div className="text-xs text-zinc-400">{label}</div>
        {hint && <div className="mt-1 text-xs text-zinc-400">{hint}</div>}
      </CardContent>
    </Card>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card className="border-zinc-800 bg-zinc-900">
      <CardContent className="space-y-3 p-4">
        <h2 className="text-sm font-semibold">{title}</h2>
        {children}
      </CardContent>
    </Card>
  )
}

function BucketTable({ rows, head }: { rows: { key: string; name: string; b: Bucket }[]; head: string }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-left text-xs">
        <thead className="text-zinc-400">
          <tr>
            <th className="p-2">{head}</th>
            <th className="p-2 text-right">{AQ_UI.colTotal}</th>
            <th className="p-2 text-right">{AQ_UI.colVerified}</th>
            <th className="p-2 text-right">{AQ_UI.colCorrect}</th>
            <th className="p-2 text-right">{AQ_UI.colPartial}</th>
            <th className="p-2 text-right">{AQ_UI.colIncorrect}</th>
            <th className="p-2 text-right">{AQ_UI.colForwarded}</th>
            <th className="p-2 text-right">{AQ_UI.pctCorrect}</th>
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {rows.map(({ key, name, b }) => (
            <tr key={key} className="border-t border-zinc-800">
              <td className="p-2">{name}</td>
              <td className="p-2 text-right">{n(b.total)}</td>
              <td className="p-2 text-right">{n(b.verified)}</td>
              <td className="p-2 text-right">{n(b.correct)}</td>
              <td className="p-2 text-right">{n(b.partial)}</td>
              <td className="p-2 text-right">{n(b.incorrect)}</td>
              <td className="p-2 text-right">{n(b.forwarded)}</td>
              <td className="p-2 text-right font-medium">{pct(b.pctCorrect)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Słupki: % poprawnych ze sprawdzonych w każdym okresie (pusty słupek = brak sprawdzonych, nie 0 %). */
function Timeline({ rows }: { rows: ({ period: string } & Bucket)[] }) {
  return (
    <div className="flex h-40 items-end gap-[2px] border-b border-zinc-700" role="img" aria-label={AQ_UI.timeline}>
      {rows.map(r => (
        <div
          key={r.period}
          className="group relative flex h-full flex-1 items-end"
          title={`${r.period}: ${AQ_UI.pctCorrect} ${pct(r.pctCorrect)} · ${AQ_UI.colVerified} ${r.verified}/${r.total} · ${AQ_UI.colForwarded} ${r.forwarded}`}
        >
          {r.pctCorrect === null ? (
            <div className="h-1 w-full rounded-t bg-zinc-800" />
          ) : (
            <div
              className="w-full rounded-t-[4px] bg-emerald-500"
              style={{ height: `${Math.max(2, r.pctCorrect)}%` }}
            />
          )}
        </div>
      ))}
    </div>
  )
}
