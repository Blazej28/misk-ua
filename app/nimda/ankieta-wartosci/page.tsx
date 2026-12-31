'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, Loader2, RefreshCw, Sparkles } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { SURVEY_TEXTS, surveyMoney } from '@/lib/value-survey/texts'
import type { PriceStats, ProposalGroup } from '@/lib/value-survey/core'

interface Stats {
  currency: string
  eligible: number
  shown: number
  completed: number
  waiting: number
  score: { mean: number | null; median: number | null; distribution: { score: number; count: number }[] }
  price_app: PriceStats
  price_with_accounting: PriceStats
  modules: { key: string; label: string; answers: number; mean: number | null }[]
  features: { key: string; label: string; count: number }[]
  industries: {
    key: string
    label: string
    answers: number
    score: number | null
    price_app: PriceStats
    price_with_accounting: PriceStats
  }[]
}
interface Answer {
  user_id: string
  company_name: string | null
  mode: string
  completed_at: string
  overall_score: number | null
  price_app: number | string | null
  price_with_accounting: number | string | null
  industry_key: string | null
  missing: string | null
  dream_feature: string | null
  valuable_features: string[] | null
  valuable_other: string | null
}
interface Data {
  stats: Stats
  proposals: number
  groups: { created_at: string; answers_count: number; groups: ProposalGroup[]; model: string | null } | null
  answers: Answer[]
}

const fmt = (n: number | null | undefined) =>
  n === null || n === undefined ? '–' : n.toLocaleString(SURVEY_TEXTS.locale, { maximumFractionDigits: 2 })
const money = (v: number | string | null | undefined) =>
  surveyMoney(v === null || v === undefined || v === '' ? null : Number(v))
const industryLabel = (k: string | null) =>
  SURVEY_TEXTS.industries.find(i => i.key === k)?.label ?? SURVEY_TEXTS.admin.unknownIndustry
const featureLabel = (k: string) => SURVEY_TEXTS.features.find(f => f.key === k)?.label ?? k

function Tile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card className="border-zinc-800 bg-zinc-900">
      <CardContent className="p-4">
        <p className="text-xs text-zinc-400">{label}</p>
        <p className="text-2xl font-bold text-white">{value}</p>
        {hint && <p className="text-xs text-zinc-400">{hint}</p>}
      </CardContent>
    </Card>
  )
}

function PriceCard({ title, s }: { title: string; s: PriceStats }) {
  return (
    <Card className="border-zinc-800 bg-zinc-900">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm text-zinc-200">{title}</CardTitle>
      </CardHeader>
      <CardContent className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-5">
        <div>
          <p className="text-xs text-zinc-400">Średnia</p>
          <p className="font-semibold text-white">{surveyMoney(s.mean)}</p>
        </div>
        <div>
          <p className="text-xs text-zinc-400">Mediana</p>
          <p className="font-semibold text-white">{surveyMoney(s.median)}</p>
        </div>
        <div>
          <p className="text-xs text-zinc-400">Najniższa</p>
          <p className="text-zinc-200">{surveyMoney(s.min)}</p>
        </div>
        <div>
          <p className="text-xs text-zinc-400">Najwyższa</p>
          <p className="text-zinc-200">{surveyMoney(s.max)}</p>
        </div>
        <div>
          <p className="text-xs text-zinc-400">Odpowiedzi z kwotą</p>
          <p className="text-zinc-200">{s.answers}</p>
        </div>
      </CardContent>
    </Card>
  )
}

/** MISK-006 – wyniki ankiety wartości produktu (tylko konta demo i tryb testowy). */
export default function ValueSurveyAdminPage() {
  const [data, setData] = useState<Data | null>(null)
  const [loading, setLoading] = useState(true)
  const [grouping, setGrouping] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const r = await fetch('/api/nimda/ankieta-wartosci', { cache: 'no-store' })
      const d = await r.json()
      if (!d.success) throw new Error(d.error || 'Błąd')
      setData(d)
    } catch (e) {
      toast.error(`Nie udało się wczytać wyników: ${(e as Error).message}`)
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => {
    void load()
  }, [load])

  const group = async () => {
    setGrouping(true)
    try {
      const r = await fetch('/api/nimda/ankieta-wartosci', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'group' }),
      })
      const d = await r.json()
      if (!d.success) throw new Error(d.error || 'Błąd')
      setData(prev => (prev ? { ...prev, groups: d.groups } : prev))
      toast.success('Propozycje pogrupowane')
    } catch (e) {
      toast.error(`Grupowanie AI nie powiodło się: ${(e as Error).message}`)
    } finally {
      setGrouping(false)
    }
  }

  const s = data?.stats
  const maxDist = Math.max(1, ...(s?.score.distribution.map(d => d.count) ?? [1]))

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link href="/nimda" className="text-zinc-400 hover:text-white" aria-label="Wróć">
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <div>
            <h1 className="text-xl font-bold text-white">Ankieta wartości produktu</h1>
            <p className="text-sm text-zinc-400">
              Odpowiedzi właścicieli firm po 5 h aktywnego korzystania (tylko konta demo i tryb testowy). Kwoty w{' '}
              {SURVEY_TEXTS.currency}; deklaracje są statystyczne, nie są zamówieniem.
            </p>
          </div>
        </div>
        <Button variant="outline" className="border-zinc-700" onClick={() => void load()} disabled={loading}>
          {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />} Odśwież
        </Button>
      </div>

      {!s ? (
        loading ? (
          <Loader2 className="h-6 w-6 animate-spin text-zinc-400" />
        ) : (
          <p className="text-zinc-400">Brak danych.</p>
        )
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <Tile label="Mierzone konta" value={String(s.eligible)} hint="demo i tryb testowy" />
            <Tile label="Ankieta pokazana" value={String(s.shown)} />
            <Tile
              label="Wypełnione"
              value={String(s.completed)}
              hint={s.waiting ? `${s.waiting} odłożonych („Później”)` : undefined}
            />
            <Tile label="Średnia ocena (1–10)" value={fmt(s.score.mean)} />
            <Tile label="Mediana oceny" value={fmt(s.score.median)} />
          </div>

          <div className="grid gap-3 lg:grid-cols-2">
            <PriceCard title="Pyt. 4: aplikacja – miesięcznie" s={s.price_app} />
            <PriceCard title="Pyt. 5: aplikacja z obsługą księgową – miesięcznie" s={s.price_with_accounting} />
          </div>

          <div className="grid gap-3 lg:grid-cols-2">
            <Card className="border-zinc-800 bg-zinc-900">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm text-zinc-200">Pyt. 1: rozkład ocen</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1">
                {s.score.distribution.map(d => (
                  <div key={d.score} className="flex items-center gap-2 text-xs">
                    <span className="w-5 text-right text-zinc-400">{d.score}</span>
                    <div
                      className="h-3 rounded bg-emerald-500/70"
                      style={{ width: `${(d.count / maxDist) * 100}%`, minWidth: d.count ? 4 : 0 }}
                    />
                    <span className="text-zinc-300">{d.count}</span>
                  </div>
                ))}
              </CardContent>
            </Card>
            <Card className="border-zinc-800 bg-zinc-900">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm text-zinc-200">Pyt. 2: ocena modułów (1–5)</CardTitle>
              </CardHeader>
              <CardContent>
                {s.modules.length === 0 ? (
                  <p className="text-sm text-zinc-400">Brak ocen.</p>
                ) : (
                  <table className="w-full text-sm">
                    <tbody>
                      {s.modules.map(m => (
                        <tr key={m.key} className="border-b border-zinc-800 last:border-0">
                          <td className="py-1 text-zinc-200">{m.label}</td>
                          <td className="py-1 text-right font-semibold text-white">{fmt(m.mean)}</td>
                          <td className="py-1 pl-3 text-right text-xs text-zinc-400">{m.answers} ocen</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-3 lg:grid-cols-2">
            <Card className="border-zinc-800 bg-zinc-900">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm text-zinc-200">Pyt. 3: najbardziej wartościowe funkcje</CardTitle>
              </CardHeader>
              <CardContent>
                {s.features.length === 0 ? (
                  <p className="text-sm text-zinc-400">Brak odpowiedzi.</p>
                ) : (
                  <ol className="space-y-1 text-sm">
                    {s.features.map((f, i) => (
                      <li key={f.key} className="flex justify-between gap-2">
                        <span className="text-zinc-200">
                          {i + 1}. {f.label}
                        </span>
                        <span className="text-zinc-400">
                          {f.count} ({Math.round((f.count / Math.max(1, s.completed)) * 100)}%)
                        </span>
                      </li>
                    ))}
                  </ol>
                )}
              </CardContent>
            </Card>

            <Card className="border-zinc-800 bg-zinc-900">
              <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
                <CardTitle className="text-sm text-zinc-200">Ranking potrzeb (pyt. 6 i 7, grupy AI)</CardTitle>
                <Button
                  size="sm"
                  variant="outline"
                  className="border-zinc-700"
                  onClick={group}
                  disabled={grouping || !data.proposals}
                >
                  {grouping ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Sparkles className="mr-2 h-4 w-4" />}{' '}
                  Pogrupuj propozycje (AI)
                </Button>
              </CardHeader>
              <CardContent className="space-y-2">
                <p className="text-xs text-zinc-400">
                  Propozycji: {data.proposals}.{' '}
                  {data.groups
                    ? `Ostatnie grupowanie: ${new Date(data.groups.created_at).toLocaleString(APP_LOCALE)} (${data.groups.answers_count} propozycji).`
                    : 'Jeszcze nie grupowano.'}
                  {data.groups &&
                    data.groups.answers_count !== data.proposals &&
                    ' Są nowe odpowiedzi – pogrupuj ponownie.'}
                </p>
                {data.groups?.groups.length ? (
                  <ol className="space-y-2 text-sm">
                    {data.groups.groups.map((g, i) => (
                      <li key={`${g.label}-${i}`} className="rounded border border-zinc-800 p-2">
                        <div className="flex justify-between gap-2">
                          <span className="font-medium text-white">
                            {i + 1}. {g.label}
                          </span>
                          <span className="shrink-0 text-xs text-zinc-400">
                            {g.users} os. · {g.ids.length} prop.
                          </span>
                        </div>
                        {g.summary && <p className="text-xs text-zinc-400">{g.summary}</p>}
                        {g.examples.map(e => (
                          <p key={e} className="mt-1 border-l-2 border-zinc-700 pl-2 text-xs italic text-zinc-400">
                            {e}
                          </p>
                        ))}
                      </li>
                    ))}
                  </ol>
                ) : null}
              </CardContent>
            </Card>
          </div>

          <Card className="border-zinc-800 bg-zinc-900">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm text-zinc-200">
                Wyniki według branż (branża z PKD firmy albo z odpowiedzi)
              </CardTitle>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              {s.industries.length === 0 ? (
                <p className="text-sm text-zinc-400">Brak odpowiedzi.</p>
              ) : (
                <table className="w-full min-w-[720px] text-sm">
                  <thead className="text-xs text-zinc-400">
                    <tr className="border-b border-zinc-800">
                      <th className="py-1 text-left">Branża</th>
                      <th className="py-1 text-right">Odpowiedzi</th>
                      <th className="py-1 text-right">Ocena</th>
                      <th className="py-1 text-right">Aplikacja: średnia / mediana</th>
                      <th className="py-1 text-right">Z księgową: średnia / mediana</th>
                    </tr>
                  </thead>
                  <tbody>
                    {s.industries.map(r => (
                      <tr key={r.key} className="border-b border-zinc-800 last:border-0">
                        <td className="py-1 text-zinc-200">{r.label}</td>
                        <td className="py-1 text-right text-zinc-300">{r.answers}</td>
                        <td className="py-1 text-right text-white">{fmt(r.score)}</td>
                        <td className="py-1 text-right text-zinc-300">
                          {surveyMoney(r.price_app.mean)} / {surveyMoney(r.price_app.median)}
                        </td>
                        <td className="py-1 text-right text-zinc-300">
                          {surveyMoney(r.price_with_accounting.mean)} / {surveyMoney(r.price_with_accounting.median)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </CardContent>
          </Card>

          <Card className="border-zinc-800 bg-zinc-900">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm text-zinc-200">Odpowiedzi ({data.answers.length})</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {data.answers.length === 0 && <p className="text-sm text-zinc-400">Nikt jeszcze nie wypełnił ankiety.</p>}
              {data.answers.map(a => (
                <div key={a.user_id} className="rounded border border-zinc-800 p-3 text-sm">
                  <div className="flex flex-wrap justify-between gap-2 text-xs text-zinc-400">
                    <span>
                      {a.company_name ?? '—'} · {industryLabel(a.industry_key)} ·{' '}
                      {a.mode === 'demo' ? 'demo' : 'tryb testowy'}
                    </span>
                    <span>{new Date(a.completed_at).toLocaleString(APP_LOCALE)}</span>
                  </div>
                  <p className="mt-1 text-zinc-200">
                    Ocena: <b>{a.overall_score ?? '–'}</b> · Aplikacja: <b>{money(a.price_app)}</b> · Z księgową:{' '}
                    <b>{money(a.price_with_accounting)}</b>
                  </p>
                  {!!a.valuable_features?.length && (
                    <p className="text-xs text-zinc-400">
                      Wartościowe: {a.valuable_features.map(featureLabel).join(', ')}
                      {a.valuable_other ? `, ${a.valuable_other}` : ''}
                    </p>
                  )}
                  {a.missing && (
                    <p className="mt-1 text-xs text-zinc-300">
                      <span className="text-zinc-400">Brakuje: </span>
                      {a.missing}
                    </p>
                  )}
                  {a.dream_feature && (
                    <p className="mt-1 text-xs text-zinc-300">
                      <span className="text-zinc-400">Wymarzony moduł: </span>
                      {a.dream_feature}
                    </p>
                  )}
                </div>
              ))}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  )
}
