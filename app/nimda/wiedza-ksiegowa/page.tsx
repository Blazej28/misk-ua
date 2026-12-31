'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { APP_LOCALE } from '@/lib/country'
import { ArrowLeft, Loader2, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { DECISION_AREAS, DECISION_LABEL, type DecisionValue } from '@/lib/decisions/core'
import {
  COMPANY_ONLY_KINDS,
  KNOWLEDGE_KINDS,
  KNOWLEDGE_LEVELS,
  nextLevels,
  type KnowledgeItem,
  type KnowledgeKind,
  type KnowledgeLevel,
} from '@/lib/decisions/knowledge-core'

interface Item extends KnowledgeItem {
  source_ref: string | null
  law_version: string | null
  created_at: string
}
interface Event {
  knowledge_id: string
  from_level: string | null
  to_level: KnowledgeLevel
  actor: string
  actor_role: string
  justification: string
  created_at: string
}
interface Candidate {
  area: string
  rule_code: string | null
  case_type: string | null
  decision: DecisionValue
  proposal: string | null
  companies: number
  decision_ids: string[]
  ok: boolean
  reason: string | null
  conflict?: 'otwarty' | 'rozstrzygniety' | null
  condition?: string | null
}

const input = 'h-8 w-full rounded-md border border-zinc-700 bg-zinc-900 px-2 text-xs'
const LEVEL_CLS: Record<KnowledgeLevel, string> = {
  do_ustalenia: 'border-zinc-500 text-zinc-300',
  regula_firmy: 'border-sky-500 text-sky-300',
  propozycja_ogolna: 'border-amber-500 text-amber-300',
  zweryfikowana_niezaleznie: 'border-violet-500 text-violet-300',
  zatwierdzona_specjalista: 'border-emerald-500 text-emerald-300',
  wycofana: 'border-red-500 text-red-300',
}

/**
 * Wiedza księgowa (silnik uczenia, etap B): rodzaje wiedzy, poziomy zatwierdzenia i kandydaci na reguły ogólne
 * z decyzji księgowych. Tylko superadmin. Reguły przejść pilnuje baza.
 */
export default function WiedzaKsiegowaPage() {
  const [data, setData] = useState<{ items: Item[]; events: Event[]; candidates: Candidate[] } | null>(null)
  const [area, setArea] = useState('')
  const [level, setLevel] = useState('')
  const [busy, setBusy] = useState(false)
  const [add, setAdd] = useState({
    area: 'vat',
    kind: 'przepis' as KnowledgeKind,
    company_id: '',
    title: '',
    statement: '',
    exceptions: '',
    legal_basis: '',
    source_ref: '',
    law_version: '',
    valid_from: '',
    valid_to: '',
  })
  const [move, setMove] = useState<{ id: string; to: KnowledgeLevel; justification: string; person: string } | null>(
    null,
  )
  const [propose, setPropose] = useState<{
    c: Candidate
    title: string
    statement: string
    justification: string
  } | null>(null)

  const load = useCallback(async () => {
    const sp = new URLSearchParams()
    if (area) sp.set('area', area)
    if (level) sp.set('level', level)
    const res = await fetch(`/api/nimda/wiedza-ksiegowa?${sp}`)
    const j = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(j.error || 'Nie udało się wczytać')
      return
    }
    setData(j)
  }, [area, level])
  useEffect(() => {
    load()
  }, [load])

  const send = async (payload: Record<string, unknown>, ok: string) => {
    setBusy(true)
    try {
      const res = await fetch('/api/nimda/wiedza-ksiegowa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error || 'Nie udało się zapisać')
      toast.success(ok)
      await load()
      return true
    } catch (e) {
      toast.error((e as Error).message)
      return false
    } finally {
      setBusy(false)
    }
  }

  const eventsBy = useMemo(() => {
    const m = new Map<string, Event[]>()
    for (const e of data?.events ?? []) m.set(e.knowledge_id, [...(m.get(e.knowledge_id) ?? []), e])
    return m
  }, [data])

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 text-zinc-100 md:p-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href="/nimda" className="mb-2 inline-flex items-center gap-1 text-sm text-zinc-400 hover:text-zinc-200">
            <ArrowLeft className="h-4 w-4" /> Panel superadmina
          </Link>
          <h1 className="text-2xl font-bold">Wiedza księgowa</h1>
          <p className="max-w-3xl text-sm text-zinc-400">
            Rodzaje wiedzy nie są równoważne: przepis i stanowisko organu ważą więcej niż decyzja księgowej czy robocza
            interpretacja AI. Automatycznie działa tylko reguła firmy (dla tej firmy) i reguła zatwierdzona przez
            specjalistę (dla wszystkich). Interpretacja indywidualna, polityka rachunkowości i preferencja klienta nigdy
            nie wychodzą poza swoją firmę.
          </p>
        </div>
        <Button variant="outline" size="sm" className="border-zinc-700 bg-zinc-900" onClick={load}>
          <RefreshCw className="mr-2 h-4 w-4" /> Odśwież
        </Button>
      </div>

      <Card className="border-zinc-800 bg-zinc-950 text-zinc-100">
        <CardHeader>
          <CardTitle className="text-base">Kandydaci na reguły ogólne</CardTitle>
          <CardDescription>
            Zgodne decyzje księgowych (ta sama reguła i rodzaj przypadku) z co najmniej 2 firm, z ostatnich 12 miesięcy.
            Z kandydata powstaje dopiero propozycja – potem niezależna weryfikacja i zatwierdzenie przez specjalistę.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {!data && <Loader2 className="h-4 w-4 animate-spin" />}
          {data && !data.candidates.length && <p className="text-zinc-400">Na razie brak kandydatów.</p>}
          {data?.candidates.map(c => (
            <div key={c.decision_ids[0]} className="rounded-md border border-zinc-800 p-2">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline">{DECISION_AREAS[c.area as keyof typeof DECISION_AREAS] ?? c.area}</Badge>
                <span>{c.proposal ?? c.rule_code}</span>
                <span className="text-xs text-zinc-400">
                  {DECISION_LABEL[c.decision]} · {c.decision_ids.length} decyzji z {c.companies} firm
                  {c.rule_code ? ` · reguła ${c.rule_code}` : ''}
                </span>
                {c.ok ? (
                  <Button
                    size="sm"
                    variant="outline"
                    className="border-zinc-700 bg-zinc-900"
                    onClick={() =>
                      setPropose({
                        c,
                        // bez treści z dokumentów firm: tytuł z kodu reguły, treść pisze specjalista (anonimizacja)
                        title: [c.rule_code, c.case_type].filter(Boolean).join(' · '),
                        statement: '',
                        justification: '',
                      })
                    }
                  >
                    Zaproponuj regułę ogólną
                  </Button>
                ) : (
                  <span className="text-xs text-red-300">
                    {c.reason}
                    {c.conflict === 'otwarty' && (
                      <>
                        {' '}
                        <Link href="/nimda/accounting-intelligence" className="underline">
                          Konflikty decyzji
                        </Link>
                      </>
                    )}
                  </span>
                )}
                {c.condition && (
                  <span className="text-xs text-amber-300">Warunek z rozstrzygnięcia konfliktu: {c.condition}</span>
                )}
              </div>
              {propose?.c === c && (
                <div className="mt-2 space-y-2">
                  <input
                    className={input}
                    placeholder="Tytuł reguły"
                    value={propose.title}
                    onChange={e => setPropose({ ...propose, title: e.target.value })}
                  />
                  <textarea
                    className={`${input} h-16 py-1`}
                    placeholder="Treść reguły: kiedy i jak księgować (bez nazw firm, numerów, dokładnych kwot i dat)"
                    value={propose.statement}
                    onChange={e => setPropose({ ...propose, statement: e.target.value })}
                  />
                  <input
                    className={input}
                    placeholder="Uzasadnienie propozycji"
                    value={propose.justification}
                    onChange={e => setPropose({ ...propose, justification: e.target.value })}
                  />
                  <Button
                    size="sm"
                    disabled={busy}
                    onClick={async () => {
                      if (
                        await send(
                          {
                            action: 'propose',
                            area: c.area,
                            title: propose.title,
                            statement: propose.statement,
                            justification: propose.justification,
                            decision_ids: c.decision_ids,
                          },
                          'Propozycja reguły ogólnej zapisana',
                        )
                      )
                        setPropose(null)
                    }}
                  >
                    Zapisz propozycję
                  </Button>
                </div>
              )}
            </div>
          ))}
        </CardContent>
      </Card>

      <Card className="border-zinc-800 bg-zinc-950 text-zinc-100">
        <CardHeader>
          <CardTitle className="text-base">Dodaj wiedzę</CardTitle>
          <CardDescription>
            Nowa pozycja zaczyna jako „Do ustalenia”; poziom nadaje się niżej. Zmiana treści = nowa pozycja, a starą się
            wycofuje (historia zostaje).
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-2 text-sm md:grid-cols-2">
          <select className={input} value={add.area} onChange={e => setAdd({ ...add, area: e.target.value })}>
            {Object.entries(DECISION_AREAS).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
          <select
            className={input}
            value={add.kind}
            onChange={e => setAdd({ ...add, kind: e.target.value as KnowledgeKind })}
          >
            {Object.entries(KNOWLEDGE_KINDS).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
          <input
            className={input}
            placeholder={
              COMPANY_ONLY_KINDS.includes(add.kind) ? 'ID firmy (wymagane)' : 'ID firmy (puste = wiedza ogólna)'
            }
            value={add.company_id}
            onChange={e => setAdd({ ...add, company_id: e.target.value })}
          />
          <input
            className={input}
            placeholder="Tytuł"
            value={add.title}
            onChange={e => setAdd({ ...add, title: e.target.value })}
          />
          <textarea
            className={`${input} h-16 py-1 md:col-span-2`}
            placeholder="Treść"
            value={add.statement}
            onChange={e => setAdd({ ...add, statement: e.target.value })}
          />
          <input
            className={input}
            placeholder="Wyjątki"
            value={add.exceptions}
            onChange={e => setAdd({ ...add, exceptions: e.target.value })}
          />
          <input
            className={input}
            placeholder="Podstawa prawna"
            value={add.legal_basis}
            onChange={e => setAdd({ ...add, legal_basis: e.target.value })}
          />
          <input
            className={input}
            placeholder="Źródło (sygnatura, link)"
            value={add.source_ref}
            onChange={e => setAdd({ ...add, source_ref: e.target.value })}
          />
          <input
            className={input}
            placeholder="Wersja przepisów (np. stan prawny na 2027-01-01)"
            value={add.law_version}
            onChange={e => setAdd({ ...add, law_version: e.target.value })}
          />
          <label className="flex items-center gap-2 text-xs text-zinc-400">
            Obowiązuje od
            <input
              type="date"
              className={input}
              value={add.valid_from}
              onChange={e => setAdd({ ...add, valid_from: e.target.value })}
            />
          </label>
          <label className="flex items-center gap-2 text-xs text-zinc-400">
            do
            <input
              type="date"
              className={input}
              value={add.valid_to}
              onChange={e => setAdd({ ...add, valid_to: e.target.value })}
            />
          </label>
          <div className="md:col-span-2">
            <Button
              size="sm"
              disabled={busy}
              onClick={async () => {
                if (await send({ action: 'add', ...add }, 'Wiedza dodana'))
                  setAdd({ ...add, title: '', statement: '', exceptions: '', source_ref: '' })
              }}
            >
              Dodaj wiedzę
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card className="border-zinc-800 bg-zinc-950 text-zinc-100">
        <CardHeader>
          <CardTitle className="text-base">Rejestr wiedzy</CardTitle>
          <div className="flex flex-wrap gap-2">
            <select className={`${input} w-auto`} value={area} onChange={e => setArea(e.target.value)}>
              <option value="">Wszystkie obszary</option>
              {Object.entries(DECISION_AREAS).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
            <select className={`${input} w-auto`} value={level} onChange={e => setLevel(e.target.value)}>
              <option value="">Wszystkie poziomy</option>
              {Object.entries(KNOWLEDGE_LEVELS).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          </div>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {data && !data.items.length && <p className="text-zinc-400">Brak wiedzy dla tych filtrów.</p>}
          {data?.items.map(k => (
            <div key={k.id} className="rounded-md border border-zinc-800 p-2">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline" className={LEVEL_CLS[k.level]}>
                  {KNOWLEDGE_LEVELS[k.level]}
                </Badge>
                <Badge variant="outline">{KNOWLEDGE_KINDS[k.kind]}</Badge>
                <Badge variant="outline">{DECISION_AREAS[k.area as keyof typeof DECISION_AREAS] ?? k.area}</Badge>
                {k.company_id && <span className="text-xs text-zinc-400">firma {k.company_id}</span>}
                <span className="font-medium">{k.title}</span>
              </div>
              <p className="mt-1 text-xs text-zinc-300">{k.statement}</p>
              <p className="text-xs text-zinc-400">
                {[
                  k.legal_basis && `Podstawa: ${k.legal_basis}`,
                  k.source_ref && `Źródło: ${k.source_ref}`,
                  k.law_version && `Przepisy: ${k.law_version}`,
                  k.exceptions && `Wyjątki: ${k.exceptions}`,
                  (k.valid_from || k.valid_to) && `Obowiązuje: ${k.valid_from ?? '…'} – ${k.valid_to ?? '…'}`,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              <ul className="mt-1 text-xs text-zinc-400">
                {(eventsBy.get(k.id) ?? []).map(e => (
                  <li key={e.created_at}>
                    {new Date(e.created_at).toLocaleString(APP_LOCALE)} – {KNOWLEDGE_LEVELS[e.to_level]} ({e.actor_role}
                    {e.actor.includes(':') ? `, ${e.actor}` : ''}): {e.justification}
                  </li>
                ))}
              </ul>
              <div className="mt-1 flex flex-wrap gap-2">
                {nextLevels(k).map(to => (
                  <Button
                    key={to}
                    size="sm"
                    variant="outline"
                    className="h-7 border-zinc-700 bg-zinc-900 text-xs"
                    onClick={() => setMove({ id: k.id, to, justification: '', person: '' })}
                  >
                    → {KNOWLEDGE_LEVELS[to]}
                  </Button>
                ))}
              </div>
              {move?.id === k.id && (
                <div className="mt-2 grid gap-2 md:grid-cols-2">
                  <input
                    className={input}
                    placeholder="Uzasadnienie"
                    value={move.justification}
                    onChange={e => setMove({ ...move, justification: e.target.value })}
                  />
                  {(move.to === 'zatwierdzona_specjalista' || move.to === 'zweryfikowana_niezaleznie') && (
                    <input
                      className={input}
                      placeholder={
                        move.to === 'zatwierdzona_specjalista'
                          ? 'Specjalista: imię, nazwisko, uprawnienia (wymagane)'
                          : 'Weryfikujący (gdy to inna osoba niż Ty)'
                      }
                      value={move.person}
                      onChange={e => setMove({ ...move, person: e.target.value })}
                    />
                  )}
                  <Button
                    size="sm"
                    disabled={busy}
                    onClick={async () => {
                      if (
                        await send(
                          {
                            action: 'transition',
                            id: k.id,
                            to_level: move.to,
                            justification: move.justification,
                            person: move.person,
                          },
                          'Poziom zmieniony',
                        )
                      )
                        setMove(null)
                    }}
                  >
                    Zapisz: {KNOWLEDGE_LEVELS[move.to]}
                  </Button>
                </div>
              )}
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  )
}
