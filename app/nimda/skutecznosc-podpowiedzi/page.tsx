'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, Loader2, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { APP_LOCALE } from '@/lib/country'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  DECISION_AREAS,
  DECISION_LABEL,
  OUTCOME_LABEL,
  type DecisionValue,
  type OutcomeKind,
} from '@/lib/decisions/core'
import { rateText, type Bucket, type Dimension, type Stats } from '@/lib/decisions/stats-core'

interface Recent {
  id: string
  company_name: string | null
  area: string
  ai_proposal: string | null
  ai_confidence_label: string | null
  decision: DecisionValue
  justification: string | null
  decided_at: string
  outcomes: { kind: OutcomeKind; source: string; description: string; recorded_at: string }[]
}

const DIM_LABEL: Record<Dimension, string> = {
  area: 'Według obszaru księgowości',
  document_type: 'Według rodzaju dokumentu',
  model_version: 'Według wersji modelu',
  case_type: 'Według rodzaju przypadku',
  ai_confidence_label: 'Według deklarowanego poziomu pewności',
}
const SOURCES: Record<string, string> = {
  specjalista: 'Specjalista (doradca podatkowy, biegły)',
  kontrola_urzedu: 'Kontrola urzędu',
  audyt: 'Audyt',
  test_automatyczny: 'Test automatyczny',
}
const agreeText = (b: Bucket) => rateText(b.approved, b.approved + b.corrected + b.rejected)
const indepText = (b: Bucket) => rateText(b.independentConfirmed, b.independentChecked)
const keyLabel = (d: Dimension, k: string) =>
  d === 'area' ? (DECISION_AREAS[k as keyof typeof DECISION_AREAS] ?? k) : k

function Row({ b, label }: { b: Bucket; label: string }) {
  return (
    <tr className="border-t border-zinc-800">
      <td className="py-1 pr-2">{label}</td>
      <td className="px-2 text-right">{b.proposals}</td>
      <td className="px-2 text-right">{b.approved}</td>
      <td className="px-2 text-right">{b.corrected}</td>
      <td className="px-2 text-right">{b.rejected}</td>
      <td className="px-2 text-right">{b.consultation}</td>
      <td className="px-2 text-right">{b.errorsAfterApproval}</td>
      <td className="px-2 text-right font-medium">{agreeText(b)}</td>
      <td className="px-2 text-right">{indepText(b)}</td>
    </tr>
  )
}

function Table({ rows, dim }: { rows: Bucket[]; dim?: Dimension }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead className="text-zinc-400">
          <tr>
            <th className="py-1 pr-2 text-left">{dim ? '' : ' '}</th>
            <th className="px-2 text-right">Propozycje</th>
            <th className="px-2 text-right">Zatwierdzone bez zmian</th>
            <th className="px-2 text-right">Po poprawkach</th>
            <th className="px-2 text-right">Odrzucone</th>
            <th className="px-2 text-right">Do konsultacji</th>
            <th className="px-2 text-right">Błędy po zatwierdzeniu</th>
            <th className="px-2 text-right">Zgodność z księgowymi</th>
            <th className="px-2 text-right">Potwierdzone niezależnie</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(b => (
            <Row key={b.key} b={b} label={dim ? keyLabel(dim, b.key) : b.key} />
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Skuteczność podpowiedzi (silnik uczenia, etap C). Tylko superadmin. */
export default function SkutecznoscPodpowiedziPage() {
  const [days, setDays] = useState(90)
  const [data, setData] = useState<{ stats: Stats; recent: Recent[] } | null>(null)
  const [form, setForm] = useState<{ id: string; kind: OutcomeKind; source: string; description: string } | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const res = await fetch(`/api/nimda/skutecznosc-podpowiedzi?days=${days}`)
    const j = await res.json().catch(() => ({}))
    if (!res.ok) return toast.error(j.error || 'Nie udało się wczytać')
    setData(j)
  }, [days])
  useEffect(() => {
    load()
  }, [load])

  const save = async () => {
    if (!form) return
    setBusy(true)
    try {
      const res = await fetch('/api/nimda/skutecznosc-podpowiedzi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          decision_id: form.id,
          kind: form.kind,
          source: form.source,
          description: form.description,
        }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error || 'Nie udało się zapisać')
      toast.success('Wynik zapisany')
      setForm(null)
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const t = data?.stats.total
  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 text-zinc-100 md:p-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href="/nimda" className="mb-2 inline-flex items-center gap-1 text-sm text-zinc-400 hover:text-zinc-200">
            <ArrowLeft className="h-4 w-4" /> Panel superadmina
          </Link>
          <h1 className="text-2xl font-bold">Skuteczność podpowiedzi księgowych</h1>
          <p className="max-w-3xl text-sm text-zinc-400">
            Zgodność z księgowymi to nie to samo co poprawność prawna – księgowa też może się pomylić. Dlatego osobno
            pokazujemy przypadki potwierdzone niezależnie (specjalista, kontrola, audyt, test). Każdy przypadek liczy
            się raz, wg obowiązującej decyzji (po korektach).
          </p>
        </div>
        <div className="flex gap-2">
          <select
            className="h-8 rounded-md border border-zinc-700 bg-zinc-900 px-2 text-xs"
            value={days}
            onChange={e => setDays(Number(e.target.value))}
          >
            {[30, 90, 365, 730].map(d => (
              <option key={d} value={d}>
                ostatnie {d} dni
              </option>
            ))}
          </select>
          <Button variant="outline" size="sm" className="border-zinc-700 bg-zinc-900" onClick={load}>
            <RefreshCw className="mr-2 h-4 w-4" /> Odśwież
          </Button>
        </div>
      </div>

      {!data && <Loader2 className="h-5 w-5 animate-spin" />}
      {t && (
        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {[
            ['Propozycje', t.proposals],
            ['Zatwierdzone bez zmian', t.approved],
            ['Po poprawkach', t.corrected],
            ['Odrzucone', t.rejected],
            ['Do konsultacji', t.consultation],
            ['Błędy po zatwierdzeniu', t.errorsAfterApproval],
          ].map(([l, v]) => (
            <Card key={l} className="border-zinc-800 bg-zinc-950 text-zinc-100">
              <CardContent className="p-3">
                <div className="text-xs text-zinc-400">{l}</div>
                <div className="text-xl font-bold">{v}</div>
              </CardContent>
            </Card>
          ))}
          <Card className="border-zinc-800 bg-zinc-950 text-zinc-100 sm:col-span-3">
            <CardContent className="p-3">
              <div className="text-xs text-zinc-400">Zgodność z księgowymi (zatwierdzone bez zmian)</div>
              <div className="text-xl font-bold">{agreeText(t)}</div>
            </CardContent>
          </Card>
          <Card className="border-zinc-800 bg-zinc-950 text-zinc-100 sm:col-span-3">
            <CardContent className="p-3">
              <div className="text-xs text-zinc-400">Skuteczność potwierdzona niezależnie</div>
              <div className="text-xl font-bold">{indepText(t)}</div>
            </CardContent>
          </Card>
        </div>
      )}

      {data &&
        (Object.keys(DIM_LABEL) as Dimension[]).map(d => (
          <Card key={d} className="border-zinc-800 bg-zinc-950 text-zinc-100">
            <CardHeader>
              <CardTitle className="text-base">{DIM_LABEL[d]}</CardTitle>
              {d === 'ai_confidence_label' && (
                <CardDescription>
                  Kalibracja: przy dobrze ustawionej pewności „wysoki” ma wyraźnie wyższą zgodność i skuteczność niż
                  „średni” i „niski”.
                </CardDescription>
              )}
            </CardHeader>
            <CardContent>
              <Table rows={data.stats.by[d]} dim={d} />
            </CardContent>
          </Card>
        ))}

      {data && (
        <Card className="border-zinc-800 bg-zinc-950 text-zinc-100">
          <CardHeader>
            <CardTitle className="text-base">Ostatnie decyzje – wynik niezależnej kontroli</CardTitle>
            <CardDescription>
              Wpisz, gdy specjalista, kontrola urzędu, audyt albo test potwierdził lub zakwestionował decyzję. Wpisu nie
              da się zmienić – kolejny wynik dopisuje się pod spodem.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {!data.recent.length && <p className="text-zinc-400">Brak decyzji w tym okresie.</p>}
            {data.recent.map(r => (
              <div key={r.id} className="rounded-md border border-zinc-800 p-2">
                <div>
                  {new Date(r.decided_at).toLocaleString(APP_LOCALE)} · {r.company_name ?? '—'} ·{' '}
                  {DECISION_AREAS[r.area as keyof typeof DECISION_AREAS] ?? r.area} · pewność{' '}
                  {r.ai_confidence_label ?? '—'} · <b>{DECISION_LABEL[r.decision]}</b>
                </div>
                <div className="text-zinc-400">
                  {r.ai_proposal}
                  {r.justification ? ` – ${r.justification}` : ''}
                </div>
                {r.outcomes.map(o => (
                  <div key={o.recorded_at} className="text-amber-300">
                    {OUTCOME_LABEL[o.kind]} ({SOURCES[o.source] ?? 'księgowa'}): {o.description}
                  </div>
                ))}
                {form?.id === r.id ? (
                  <div className="mt-1 flex flex-wrap gap-2">
                    <select
                      className="h-8 rounded-md border border-zinc-700 bg-zinc-900 px-2"
                      value={form.kind}
                      onChange={e => setForm({ ...form, kind: e.target.value as OutcomeKind })}
                    >
                      <option value="potwierdzona">potwierdzona niezależnie</option>
                      <option value="zakwestionowana">zakwestionowana niezależnie</option>
                    </select>
                    <select
                      className="h-8 rounded-md border border-zinc-700 bg-zinc-900 px-2"
                      value={form.source}
                      onChange={e => setForm({ ...form, source: e.target.value })}
                    >
                      {Object.entries(SOURCES).map(([k, l]) => (
                        <option key={k} value={k}>
                          {l}
                        </option>
                      ))}
                    </select>
                    <input
                      className="h-8 min-w-60 flex-1 rounded-md border border-zinc-700 bg-zinc-900 px-2"
                      placeholder="Co ustalono i na jakiej podstawie"
                      value={form.description}
                      onChange={e => setForm({ ...form, description: e.target.value })}
                    />
                    <Button size="sm" disabled={busy} onClick={save}>
                      Zapisz wynik
                    </Button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="mt-1 underline"
                    onClick={() => setForm({ id: r.id, kind: 'potwierdzona', source: 'specjalista', description: '' })}
                  >
                    Wpisz wynik niezależnej kontroli
                  </button>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  )
}
