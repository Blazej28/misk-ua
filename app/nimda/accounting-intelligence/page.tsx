'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { APP_LOCALE } from '@/lib/country'
import { ArrowLeft, Loader2, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { DECISION_AREAS, DECISION_LABEL, type DecisionValue } from '@/lib/decisions/core'
import {
  CONFLICT_ACTION_LABEL,
  RESOLUTION_LABEL,
  type ConflictState,
  type DetectedConflict,
} from '@/lib/decisions/conflicts-core'
import type { ReadinessCriterion } from '@/lib/decisions/autonomy-core'
import { AccountingIntelTests } from '@/components/nimda/accounting-intel-tests'

interface ConflictEvent {
  action: string
  resolution: string | null
  chosen_decision: string | null
  condition: string | null
  note: string | null
  actor: string
  created_at: string
}
interface Conflict extends DetectedConflict {
  state: ConflictState
  events: ConflictEvent[]
}
interface Data {
  stage: number
  stages: { stage: number; name: string; text: string }[]
  areas: { area: string; ready: boolean; criteria: ReadinessCriterion[] }[]
  conflicts: Conflict[]
  log: { actor: string; action: string; target: string | null; created_at: string }[]
}

const input = 'h-8 w-full rounded-md border border-zinc-700 bg-zinc-900 px-2 text-xs'
const areaLabel = (a: string) => DECISION_AREAS[a as keyof typeof DECISION_AREAS] ?? a
const when = (s: string) => new Date(s).toLocaleString(APP_LOCALE)
const TABS = [
  ['przeglad', 'Etapy i gotowość'],
  ['konflikty', 'Konflikty decyzji'],
  ['przypadki', 'Przypadki wzorcowe i testy'],
  ['kalibracja', 'Kalibracja'],
  ['instrukcje', 'Instrukcje AI'],
  ['dziennik', 'Dziennik dostępu'],
] as const

function ConflictCard({ c, onDone }: { c: Conflict; onDone: () => void }) {
  const [mode, setMode] = useState<'' | 'note' | 'resolve' | 'reopen'>('')
  const [f, setF] = useState({
    note: '',
    resolution: 'rozne_konteksty',
    chosen_decision: '',
    condition: '',
    person: '',
  })
  const [busy, setBusy] = useState(false)
  const send = async () => {
    setBusy(true)
    const res = await fetch('/api/nimda/accounting-intelligence', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: mode, key: c.key, ...f }),
    })
    const j = await res.json().catch(() => ({}))
    setBusy(false)
    if (!res.ok) return toast.error(j.error || 'Nie udało się zapisać')
    toast.success('Zapisano')
    setMode('')
    onDone()
  }
  return (
    <div className="space-y-2 rounded-md border border-zinc-800 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="outline">{areaLabel(c.area)}</Badge>
        <span className="font-medium">{[c.rule_code, c.case_type].filter(Boolean).join(' · ')}</span>
        {c.state.open ? (
          <Badge className="bg-red-900 text-red-100">otwarty – reguła wstrzymana</Badge>
        ) : (
          <Badge className="bg-emerald-900 text-emerald-100">
            rozstrzygnięty: {RESOLUTION_LABEL[c.state.resolution ?? ''] ?? c.state.resolution}
          </Badge>
        )}
      </div>
      <p className="text-xs text-zinc-400">
        Program nie wybiera większości. Obie decyzje zostają w rejestrze; porównaj kontekst, podstawy prawne, daty i
        polityki firm.
      </p>
      <div className="grid gap-2 md:grid-cols-2">
        {c.sides.map(s => (
          <div key={s.decision} className="rounded border border-zinc-800 p-2 text-xs">
            <div className="font-medium">{DECISION_LABEL[s.decision as DecisionValue] ?? s.decision}</div>
            <div className="text-zinc-400">
              {s.decisions} decyzji w {s.companies} firmach · od {s.first_at.slice(0, 10)} do {s.last_at.slice(0, 10)}
            </div>
            <div>Podstawa prawna: {s.legal_bases.join('; ') || '—'}</div>
            <div>Stan prawny: {s.law_versions.join('; ') || '—'}</div>
            <div>Wyjątki / polityka: {s.exceptions.join('; ') || '—'}</div>
          </div>
        ))}
      </div>
      <div className="text-xs">
        Różnice w kontekście biznesowym:{' '}
        {c.context_differences.length ? c.context_differences.join(', ') : 'nie widać – sprawdź dokumenty'}
      </div>
      {c.state.condition && <div className="text-xs">Warunek rozróżniający: {c.state.condition}</div>}
      <ul className="space-y-0.5 text-xs text-zinc-400">
        {c.events.map((e, i) => (
          <li key={i}>
            {when(e.created_at)} · {CONFLICT_ACTION_LABEL[e.action] ?? e.action} · {e.actor}
            {e.chosen_decision ? ` · poprawna: ${DECISION_LABEL[e.chosen_decision as DecisionValue]}` : ''}
            {e.note ? ` – ${e.note}` : ''}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" className="border-zinc-700 bg-zinc-900" onClick={() => setMode('note')}>
          Dodaj uwagę
        </Button>
        {c.state.open ? (
          <Button
            size="sm"
            variant="outline"
            className="border-zinc-700 bg-zinc-900"
            onClick={() => setMode('resolve')}
          >
            Rozstrzygnij konflikt
          </Button>
        ) : (
          <Button size="sm" variant="outline" className="border-zinc-700 bg-zinc-900" onClick={() => setMode('reopen')}>
            Otwórz ponownie
          </Button>
        )}
      </div>
      {mode && (
        <div className="space-y-2">
          {mode === 'resolve' && (
            <>
              <select className={input} value={f.resolution} onChange={e => setF({ ...f, resolution: e.target.value })}>
                {Object.entries(RESOLUTION_LABEL).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              {f.resolution === 'jedna_poprawna' && (
                <select
                  className={input}
                  value={f.chosen_decision}
                  onChange={e => setF({ ...f, chosen_decision: e.target.value })}
                >
                  <option value="">Która decyzja jest poprawna?</option>
                  {c.sides.map(s => (
                    <option key={s.decision} value={s.decision}>
                      {DECISION_LABEL[s.decision as DecisionValue]}
                    </option>
                  ))}
                </select>
              )}
              {f.resolution === 'rozne_konteksty' && (
                <input
                  className={input}
                  placeholder="Warunek, który rozróżnia przypadki (bez danych firm)"
                  value={f.condition}
                  onChange={e => setF({ ...f, condition: e.target.value })}
                />
              )}
              <input
                className={input}
                placeholder="Specjalista: imię, nazwisko, uprawnienia"
                value={f.person}
                onChange={e => setF({ ...f, person: e.target.value })}
              />
            </>
          )}
          <textarea
            className={`${input} h-16 py-1`}
            placeholder={mode === 'resolve' ? 'Uzasadnienie i podstawa prawna' : mode === 'reopen' ? 'Powód' : 'Uwaga'}
            value={f.note}
            onChange={e => setF({ ...f, note: e.target.value })}
          />
          <Button size="sm" disabled={busy} onClick={send}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Zapisz
          </Button>
        </div>
      )}
    </div>
  )
}

export default function AccountingIntelligencePage() {
  const [data, setData] = useState<Data | null>(null)
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('przeglad')
  const load = useCallback(async () => {
    const res = await fetch('/api/nimda/accounting-intelligence')
    const j = await res.json().catch(() => ({}))
    if (!res.ok) return toast.error(j.error || 'Nie udało się wczytać')
    setData(j)
  }, [])
  useEffect(() => {
    load()
  }, [load])
  const open = data?.conflicts.filter(c => c.state.open).length ?? 0

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 text-zinc-100 md:p-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href="/nimda" className="mb-2 inline-flex items-center gap-1 text-sm text-zinc-400 hover:text-zinc-200">
            <ArrowLeft className="h-4 w-4" /> Panel superadmina
          </Link>
          <h1 className="text-2xl font-bold">Accounting Intelligence</h1>
          <p className="max-w-3xl text-sm text-zinc-400">
            Jedno miejsce silnika uczenia: etap autonomii i gotowość obszarów, konflikty decyzji księgowych, przypadki
            wzorcowe z testami regresji, kalibracja pewności, instrukcje księgowe dla AI, wiedza powiązana ze zmianami
            przepisów i dziennik dostępu. Szczegóły:{' '}
            <Link href="/nimda/skutecznosc-podpowiedzi" className="underline">
              Skuteczność podpowiedzi
            </Link>{' '}
            i{' '}
            <Link href="/nimda/wiedza-ksiegowa" className="underline">
              Wiedza księgowa
            </Link>
            .
          </p>
        </div>
        <Button variant="outline" size="sm" className="border-zinc-700 bg-zinc-900" onClick={load}>
          <RefreshCw className="mr-2 h-4 w-4" /> Odśwież
        </Button>
      </div>

      <div className="flex flex-wrap gap-2">
        {TABS.map(([k, l]) => (
          <Button
            key={k}
            size="sm"
            variant={tab === k ? 'default' : 'outline'}
            className={tab === k ? '' : 'border-zinc-700 bg-zinc-900'}
            onClick={() => setTab(k)}
          >
            {l}
            {k === 'konflikty' && open ? ` (${open})` : ''}
          </Button>
        ))}
      </div>

      {!data && <Loader2 className="h-5 w-5 animate-spin" />}

      {data && tab === 'przeglad' && (
        <>
          <Card className="border-zinc-800 bg-zinc-950 text-zinc-100">
            <CardHeader>
              <CardTitle className="text-base">Etap autonomii: {data.stage}</CardTitle>
              <CardDescription>
                Program nigdy nie przechodzi sam do kolejnego etapu. Zmiana etapu to decyzja właściciela.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              {data.stages.map(s => (
                <div key={s.stage} className={s.stage === data.stage ? 'font-medium' : 'text-zinc-400'}>
                  {s.stage}. {s.name}
                  {s.stage === data.stage ? ' (obecny)' : ''} – {s.text}
                </div>
              ))}
            </CardContent>
          </Card>
          <Card className="border-zinc-800 bg-zinc-950 text-zinc-100">
            <CardHeader>
              <CardTitle className="text-base">Gotowość obszarów (12 miesięcy)</CardTitle>
              <CardDescription>
                Spełnione kryteria nie zmieniają niczego automatycznie – pokazują tylko, który obszar można rozważyć.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {!data.areas.length && <p className="text-zinc-400">Brak decyzji w ostatnich 12 miesiącach.</p>}
              {data.areas.map(a => (
                <div key={a.area} className="rounded-md border border-zinc-800 p-2">
                  <div className="mb-1 flex items-center gap-2">
                    <span className="font-medium">{areaLabel(a.area)}</span>
                    <Badge variant="outline">{a.ready ? 'kryteria spełnione' : 'jeszcze nie'}</Badge>
                  </div>
                  <ul className="space-y-0.5 text-xs">
                    {a.criteria.map(c => (
                      <li key={c.key} className={c.met ? 'text-emerald-300' : 'text-zinc-400'}>
                        {c.met ? '✓' : '○'} {c.label}: {c.value}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </CardContent>
          </Card>
        </>
      )}

      {data && tab === 'konflikty' && (
        <Card className="border-zinc-800 bg-zinc-950 text-zinc-100">
          <CardHeader>
            <CardTitle className="text-base">Konflikty decyzji</CardTitle>
            <CardDescription>
              Różne decyzje różnych firm w tej samej regule i rodzaju przypadku. Dopóki konflikt jest otwarty, reguła
              nie może trafić do wiedzy dla wszystkich firm. Rozstrzyga specjalista.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {!data.conflicts.length && <p className="text-sm text-zinc-400">Brak konfliktów.</p>}
            {data.conflicts.map(c => (
              <ConflictCard key={c.key} c={c} onDone={load} />
            ))}
          </CardContent>
        </Card>
      )}

      {(tab === 'przypadki' || tab === 'kalibracja' || tab === 'instrukcje') && <AccountingIntelTests tab={tab} />}

      {data && tab === 'dziennik' && (
        <Card className="border-zinc-800 bg-zinc-950 text-zinc-100">
          <CardHeader>
            <CardTitle className="text-base">Dziennik dostępu</CardTitle>
            <CardDescription>
              Kto i kiedy oglądał albo zmieniał wiedzę, statystyki i konflikty (200 ostatnich).
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="space-y-0.5 text-xs">
              {data.log.map((l, i) => (
                <li key={i}>
                  {when(l.created_at)} · {l.actor} · {l.action}
                  {l.target ? ` · ${l.target}` : ''}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
