'use client'

import { useCallback, useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { APP_LOCALE } from '@/lib/country'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { DECISION_AREAS, DECISION_LABEL, type DecisionValue } from '@/lib/decisions/core'

interface RefCase {
  id: string
  area: string
  title: string
  description: string | null
  rule_code: string | null
  case_type: string | null
  input: unknown
  expected: unknown
  expected_decision: string | null
  legal_basis: string | null
  created_by: string
  created_at: string
  withdrawn_at: string | null
  withdraw_reason: string | null
}
interface Run {
  id: string
  kind: 'regresja' | 'kalibracja'
  program_version: string | null
  cases: number
  passed: number
  failed: number
  skipped: number
  ece: number | null
  results: unknown
  created_by: string
  created_at: string
}
interface Instruction {
  id: string
  area: string
  version: number
  text: string
  reason: string
  created_by: string
  created_at: string
}
interface InsEvent {
  instruction_id: string
  action: 'aktywacja' | 'wycofanie'
  actor: string
  justification: string
  created_at: string
}
interface Bin {
  from: number
  to: number
  n: number
  confirmed: number
  avgConfidence: number | null
}
interface Data {
  evaluators: { code: string; label: string; example: { input: unknown; expected: unknown } }[]
  cases: RefCase[]
  runs: Run[]
  instructions: Instruction[]
  instructionEvents: InsEvent[]
  active: { id: string; area: string; version: number }[]
  calibration: {
    n: number
    total: number
    ece: number | null
    bins: Bin[]
    byLabel: { label: string; n: number; confirmed: number }[]
  }
}

const input = 'h-8 w-full rounded-md border border-zinc-700 bg-zinc-900 px-2 text-xs'
const area = 'w-full rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1 font-mono text-xs'
const card = 'border-zinc-800 bg-zinc-950 text-zinc-100'
const btn = 'border-zinc-700 bg-zinc-900'
const areaLabel = (a: string) => DECISION_AREAS[a as keyof typeof DECISION_AREAS] ?? a
const when = (s: string) => new Date(s).toLocaleString(APP_LOCALE)
const kOfN = (k: number, n: number) => (n ? `${k} z ${n}` : '—')

export type IntelTestsTab = 'przypadki' | 'kalibracja' | 'instrukcje'

export function AccountingIntelTests({ tab }: { tab: IntelTestsTab }) {
  const [data, setData] = useState<Data | null>(null)
  const [busy, setBusy] = useState(false)
  const load = useCallback(async () => {
    const res = await fetch('/api/nimda/accounting-intelligence/testy')
    const j = await res.json().catch(() => ({}))
    if (!res.ok) return toast.error(j.error || 'Nie udało się wczytać')
    setData(j)
  }, [])
  useEffect(() => {
    load()
  }, [load])
  const post = async (payload: Record<string, unknown>, ok = 'Zapisano') => {
    setBusy(true)
    const res = await fetch('/api/nimda/accounting-intelligence/testy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    const j = await res.json().catch(() => ({}))
    setBusy(false)
    if (!res.ok) {
      toast.error(j.error || 'Nie udało się zapisać')
      return null
    }
    toast.success(ok)
    await load()
    return j
  }

  if (!data) return <Loader2 className="h-5 w-5 animate-spin" />
  if (tab === 'przypadki') return <CasesTab data={data} busy={busy} post={post} />
  if (tab === 'kalibracja') return <CalibrationTab data={data} busy={busy} post={post} />
  return <InstructionsTab data={data} busy={busy} post={post} />
}

type Post = (p: Record<string, unknown>, ok?: string) => Promise<unknown>

function CasesTab({ data, busy, post }: { data: Data; busy: boolean; post: Post }) {
  const ev0 = data.evaluators[0]
  const blank = {
    area: 'ryczalt',
    title: '',
    description: '',
    rule_code: ev0?.code ?? '',
    case_type: '',
    input: ev0 ? JSON.stringify(ev0.example.input, null, 2) : '{}',
    expected: ev0 ? JSON.stringify(ev0.example.expected, null, 2) : '{}',
    expected_decision: '',
    legal_basis: '',
  }
  const [f, setF] = useState(blank)
  const [adding, setAdding] = useState(false)
  const [withdraw, setWithdraw] = useState<{ id: string; reason: string } | null>(null)
  const regressions = data.runs.filter(r => r.kind === 'regresja')
  const last = regressions[0]
  const active = data.cases.filter(c => !c.withdrawn_at)
  const lastResults = (last?.results ?? []) as { id: string; status: string; note?: string | null }[]

  return (
    <div className="space-y-4">
      <Card className={card}>
        <CardHeader>
          <CardTitle className="text-base">Testy regresji</CardTitle>
          <CardDescription>
            Każdy przypadek wzorcowy liczony jest tą samą funkcją co w księgach i porównany z oczekiwanym wynikiem.
            Przypadki bez automatycznego sprawdzenia są pomijane i liczone osobno – nie są zaliczane na wyrost.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <Button size="sm" disabled={busy} onClick={() => post({ action: 'run_regression' }, 'Testy wykonane')}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Uruchom testy regresji
          </Button>
          {last ? (
            <div className="text-xs">
              Ostatni przebieg {when(last.created_at)} (wersja programu {last.program_version ?? '—'}):{' '}
              <span className={last.failed ? 'text-red-300' : 'text-emerald-300'}>
                {last.passed} zaliczonych, {last.failed} błędów
              </span>
              , {last.skipped} bez automatycznego sprawdzenia
            </div>
          ) : (
            <div className="text-xs text-zinc-400">Jeszcze nie uruchomiono testów.</div>
          )}
          {regressions.length > 1 && (
            <ul className="text-xs text-zinc-400">
              {regressions.slice(1, 6).map(r => (
                <li key={r.id}>
                  {when(r.created_at)} · {r.passed}/{r.cases} zaliczonych, {r.failed} błędów, {r.skipped} pominiętych
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card className={card}>
        <CardHeader>
          <CardTitle className="text-base">Przypadki wzorcowe ({active.length})</CardTitle>
          <CardDescription>
            Zanonimizowane przypadki z oczekiwanym wynikiem, zatwierdzone przez człowieka. Bez nazw firm, NIP, numerów
            dokumentów i rachunków. Przypadku nie zmienia się – można go wycofać i dodać nowy.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <Button size="sm" variant="outline" className={btn} onClick={() => setAdding(!adding)}>
            Dodaj przypadek wzorcowy
          </Button>
          {adding && (
            <div className="space-y-2 rounded-md border border-zinc-800 p-2">
              <div className="grid gap-2 md:grid-cols-3">
                <select className={input} value={f.area} onChange={e => setF({ ...f, area: e.target.value })}>
                  {Object.entries(DECISION_AREAS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
                <select
                  className={input}
                  value={f.rule_code}
                  onChange={e => {
                    const ev = data.evaluators.find(x => x.code === e.target.value)
                    setF({
                      ...f,
                      rule_code: e.target.value,
                      ...(ev
                        ? {
                            input: JSON.stringify(ev.example.input, null, 2),
                            expected: JSON.stringify(ev.example.expected, null, 2),
                          }
                        : {}),
                    })
                  }}
                >
                  {data.evaluators.map(e => (
                    <option key={e.code} value={e.code}>
                      {e.label}
                    </option>
                  ))}
                  <option value="">Bez automatycznego sprawdzenia</option>
                </select>
                <select
                  className={input}
                  value={f.expected_decision}
                  onChange={e => setF({ ...f, expected_decision: e.target.value })}
                >
                  <option value="">Oczekiwana decyzja księgowej (opcjonalnie)</option>
                  {(['zatwierdz', 'popraw', 'odrzuc'] as DecisionValue[]).map(d => (
                    <option key={d} value={d}>
                      {DECISION_LABEL[d]}
                    </option>
                  ))}
                </select>
              </div>
              <input
                className={input}
                placeholder="Tytuł (co sprawdza przypadek)"
                value={f.title}
                onChange={e => setF({ ...f, title: e.target.value })}
              />
              <input
                className={input}
                placeholder="Opis i warunki (bez danych firm)"
                value={f.description}
                onChange={e => setF({ ...f, description: e.target.value })}
              />
              <input
                className={input}
                placeholder="Podstawa prawna"
                value={f.legal_basis}
                onChange={e => setF({ ...f, legal_basis: e.target.value })}
              />
              <div className="grid gap-2 md:grid-cols-2">
                <label className="text-xs">
                  Dane wejściowe (JSON)
                  <textarea
                    className={`${area} h-40`}
                    value={f.input}
                    onChange={e => setF({ ...f, input: e.target.value })}
                  />
                </label>
                <label className="text-xs">
                  Oczekiwany wynik (JSON, sprawdzane są podane pola)
                  <textarea
                    className={`${area} h-40`}
                    value={f.expected}
                    onChange={e => setF({ ...f, expected: e.target.value })}
                  />
                </label>
              </div>
              <Button
                size="sm"
                disabled={busy}
                onClick={async () => {
                  if (await post({ action: 'add_case', ...f })) {
                    setF(blank)
                    setAdding(false)
                  }
                }}
              >
                Zapisz przypadek
              </Button>
            </div>
          )}
          {data.cases.map(c => {
            const res = lastResults.find(r => r.id === c.id)
            return (
              <div
                key={c.id}
                className={`rounded-md border border-zinc-800 p-2 text-xs ${c.withdrawn_at ? 'opacity-50' : ''}`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline">{areaLabel(c.area)}</Badge>
                  <span className="font-medium">{c.title}</span>
                  {c.rule_code && <span className="text-zinc-400">{c.rule_code}</span>}
                  {res && !c.withdrawn_at && (
                    <Badge
                      className={
                        res.status === 'zaliczony'
                          ? 'bg-emerald-900 text-emerald-100'
                          : res.status === 'blad'
                            ? 'bg-red-900 text-red-100'
                            : 'bg-zinc-800 text-zinc-200'
                      }
                    >
                      {res.status === 'zaliczony' ? 'zaliczony' : res.status === 'blad' ? 'błąd' : 'pominięty'}
                    </Badge>
                  )}
                  {c.withdrawn_at && <span>wycofany: {c.withdraw_reason}</span>}
                </div>
                {c.description && <div>{c.description}</div>}
                {c.expected_decision && (
                  <div>Oczekiwana decyzja: {DECISION_LABEL[c.expected_decision as DecisionValue]}</div>
                )}
                {res?.note && <div className="text-red-300">{res.note}</div>}
                <div className="text-zinc-400">
                  {when(c.created_at)} · {c.created_by}
                </div>
                {!c.withdrawn_at &&
                  (withdraw?.id === c.id ? (
                    <div className="mt-1 flex gap-2">
                      <input
                        className={input}
                        placeholder="Powód wycofania"
                        value={withdraw.reason}
                        onChange={e => setWithdraw({ id: c.id, reason: e.target.value })}
                      />
                      <Button
                        size="sm"
                        disabled={busy}
                        onClick={async () => {
                          if (await post({ action: 'withdraw_case', id: c.id, reason: withdraw.reason }))
                            setWithdraw(null)
                        }}
                      >
                        Wycofaj
                      </Button>
                    </div>
                  ) : (
                    <button className="mt-1 underline" onClick={() => setWithdraw({ id: c.id, reason: '' })}>
                      Wycofaj przypadek
                    </button>
                  ))}
              </div>
            )
          })}
        </CardContent>
      </Card>
    </div>
  )
}

function CalibrationTab({ data, busy, post }: { data: Data; busy: boolean; post: Post }) {
  const c = data.calibration
  const runs = data.runs.filter(r => r.kind === 'kalibracja')
  return (
    <Card className={card}>
      <CardHeader>
        <CardTitle className="text-base">Kalibracja pewności na niezależnym zbiorze</CardTitle>
        <CardDescription>
          Zbiór testowy to decyzje sprawdzone niezależnie (specjalista, kontrola urzędu, audyt, test), nie przez
          księgową. Porównujemy deklarowany poziom pewności z odsetkiem potwierdzonych. Błąd kalibracji (ECE) liczymy
          dopiero od 30 przypadków.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <div>
          Przypadków z wynikiem pewności: {c.n} (wszystkich sprawdzonych niezależnie: {c.total}). Błąd kalibracji:{' '}
          <span className="font-medium">{c.ece == null ? 'za mało przypadków' : c.ece.toFixed(3)}</span>
        </div>
        <table className="w-full text-xs">
          <thead className="text-zinc-400">
            <tr>
              <th className="text-left">Deklarowana pewność</th>
              <th className="text-right">Przypadki</th>
              <th className="text-right">Potwierdzone</th>
            </tr>
          </thead>
          <tbody>
            {c.bins.map(b => (
              <tr key={b.from} className="border-t border-zinc-800">
                <td>
                  {Math.round(b.from * 100)}–{Math.round(b.to * 100)}
                </td>
                <td className="text-right">{b.n}</td>
                <td className="text-right">{kOfN(b.confirmed, b.n)}</td>
              </tr>
            ))}
            {c.byLabel.map(l => (
              <tr key={l.label} className="border-t border-zinc-800">
                <td>poziom „{l.label}”</td>
                <td className="text-right">{l.n}</td>
                <td className="text-right">{kOfN(l.confirmed, l.n)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <Button
          size="sm"
          variant="outline"
          className={btn}
          disabled={busy}
          onClick={() => post({ action: 'save_calibration' })}
        >
          Zapisz pomiar
        </Button>
        {runs.length > 0 && (
          <ul className="text-xs text-zinc-400">
            {runs.map(r => (
              <li key={r.id}>
                {when(r.created_at)} · {r.cases} przypadków · ECE {r.ece == null ? '—' : Number(r.ece).toFixed(3)} ·{' '}
                {r.created_by}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

function InstructionsTab({ data, busy, post }: { data: Data; busy: boolean; post: Post }) {
  const [f, setF] = useState({ area: 'ryczalt', text: '', reason: '' })
  const [act, setAct] = useState<{ id: string; person: string; justification: string } | null>(null)
  const status = (id: string) => {
    const ev = data.instructionEvents.filter(e => e.instruction_id === id)
    const lastEv = ev[ev.length - 1]
    return lastEv?.action === 'aktywacja' ? 'aktywna' : lastEv?.action === 'wycofanie' ? 'wycofana' : 'projekt'
  }
  return (
    <Card className={card}>
      <CardHeader>
        <CardTitle className="text-base">Instrukcje księgowe dla AI</CardTitle>
        <CardDescription>
          Kontrolowana zmiana zachowania AI zamiast uczenia na danych klientów. Każda zmiana to nowa wersja; działa
          dopiero po aktywacji przez inną osobę niż autor i po testach regresji bez błędów. MiSKa dostaje tylko aktywną
          wersję każdego obszaru.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <div className="space-y-2 rounded-md border border-zinc-800 p-2">
          <select className={input} value={f.area} onChange={e => setF({ ...f, area: e.target.value })}>
            {Object.entries(DECISION_AREAS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <textarea
            className={`${input} h-24 py-1`}
            placeholder="Treść instrukcji (bez danych firm)"
            value={f.text}
            onChange={e => setF({ ...f, text: e.target.value })}
          />
          <input
            className={input}
            placeholder="Powód zmiany"
            value={f.reason}
            onChange={e => setF({ ...f, reason: e.target.value })}
          />
          <Button
            size="sm"
            disabled={busy}
            onClick={async () => {
              if (await post({ action: 'add_instruction', ...f })) setF({ ...f, text: '', reason: '' })
            }}
          >
            Zapisz nową wersję
          </Button>
        </div>
        {data.instructions.map(i => {
          const st = status(i.id)
          return (
            <div key={i.id} className="space-y-1 rounded-md border border-zinc-800 p-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline">{areaLabel(i.area)}</Badge>
                <span className="font-medium">wersja {i.version}</span>
                <Badge
                  className={
                    st === 'aktywna'
                      ? 'bg-emerald-900 text-emerald-100'
                      : st === 'wycofana'
                        ? 'bg-zinc-800 text-zinc-300'
                        : 'bg-amber-900 text-amber-100'
                  }
                >
                  {st}
                </Badge>
              </div>
              <div className="whitespace-pre-wrap">{i.text}</div>
              <div className="text-zinc-400">
                Powód: {i.reason} · {when(i.created_at)} · {i.created_by}
              </div>
              {data.instructionEvents
                .filter(e => e.instruction_id === i.id)
                .map((e, n) => (
                  <div key={n} className="text-zinc-400">
                    {when(e.created_at)} · {e.action} · {e.actor} – {e.justification}
                  </div>
                ))}
              {st === 'projekt' &&
                (act?.id === i.id ? (
                  <div className="space-y-1">
                    <input
                      className={input}
                      placeholder="Kto zatwierdza (imię, nazwisko) – inna osoba niż autor"
                      value={act.person}
                      onChange={e => setAct({ ...act, person: e.target.value })}
                    />
                    <input
                      className={input}
                      placeholder="Uzasadnienie"
                      value={act.justification}
                      onChange={e => setAct({ ...act, justification: e.target.value })}
                    />
                    <Button
                      size="sm"
                      disabled={busy}
                      onClick={async () => {
                        if (await post({ action: 'activate_instruction', ...act })) setAct(null)
                      }}
                    >
                      Aktywuj wersję
                    </Button>
                  </div>
                ) : (
                  <button className="underline" onClick={() => setAct({ id: i.id, person: '', justification: '' })}>
                    Aktywuj
                  </button>
                ))}
              {st === 'aktywna' && (
                <button
                  className="underline"
                  disabled={busy}
                  onClick={() =>
                    post({ action: 'withdraw_instruction', id: i.id, justification: 'wycofanie z panelu' }, 'Wycofano')
                  }
                >
                  Wycofaj
                </button>
              )}
            </div>
          )
        })}
      </CardContent>
    </Card>
  )
}
