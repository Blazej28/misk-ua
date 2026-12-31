'use client'
import { APP_LOCALE } from '@/lib/country'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import type { DecisionValue, RyczaltProposal, RyczaltSplitResult } from '@/lib/ryczalt/pkt4'
import { factorWord, type Calibration } from '@/lib/decisions/calibration'

import {
  DECISION_LABEL,
  DECISION_SCOPE_LABEL,
  OUTCOME_LABEL,
  type DecisionScope,
  type OutcomeKind,
} from '@/lib/decisions/core'

export { DECISION_LABEL }

export interface DecisionHistoryRow {
  id: string
  proposal_key: string
  decision: DecisionValue
  correction: { order?: string } | null
  justification: string | null
  scope?: DecisionScope | null
  exceptions?: string | null
  supersedes_id?: string | null
  /** zastąpiona późniejszą korektą (zostaje w historii) */
  superseded?: boolean
  outcomes?: { kind: OutcomeKind; description: string; recorded_at: string }[]
  decided_by: string
  decided_at: string
}

type FormState = {
  decision: DecisionValue | null
  order: string
  text: string
  scope: DecisionScope
  exceptions: string
}
const EMPTY: FormState = { decision: null, order: '', text: '', scope: 'dokument', exceptions: '' }

const ORDER_LABEL: Record<string, string> = {
  powiazane_najpierw: 'najpierw przychód od podmiotu powiązanego',
  niepowiazane_najpierw: 'najpierw przychód od niepowiązanego',
}

const CONF_CLS: Record<string, string> = {
  wysoki: 'border-emerald-400 text-emerald-800 dark:text-emerald-300',
  średni: 'border-amber-400 text-amber-800 dark:text-amber-300',
  niski: 'border-red-400 text-red-800 dark:text-red-300',
}

/**
 * Ryczałt od 2027 r.: braki, które wstrzymują zamknięcie miesiąca i wysyłkę ewidencji, oraz propozycje programu do
 * decyzji księgowej (etap 1: AI uczy się od księgowych). Poziom pewności wynika ze statusu reguł i kompletności
 * danych, nie z deklaracji modelu. Księgowanie działa dalej – wstrzymane jest tylko zamknięcie i eksport.
 */
export function RyczaltDecisions({
  blockers,
  proposals,
  history,
  canEdit,
  busy,
  onDecide,
  onReportError,
}: {
  blockers: RyczaltSplitResult['blockers']
  proposals: (RyczaltProposal & { calibration?: Calibration })[]
  history: DecisionHistoryRow[]
  canEdit: boolean
  busy: boolean
  onDecide: (p: {
    proposal_key: string
    fingerprint: string
    decision: DecisionValue
    order?: string | null
    justification: string
    scope: DecisionScope
    exceptions: string
  }) => Promise<boolean>
  /** „Zgłoś błąd” przy decyzji już zatwierdzonej – późniejsze ustalenie, decyzja zostaje w historii */
  onReportError?: (decisionId: string, description: string) => Promise<boolean>
}) {
  const [form, setForm] = useState<Record<string, FormState>>({})
  const [report, setReport] = useState<{ id: string; text: string } | null>(null)
  const f = (k: string) => form[k] ?? EMPTY
  const set = (k: string, v: Partial<FormState>) => setForm(s => ({ ...s, [k]: { ...f(k), ...v } }))
  // propozycje mają własne karty; pozostałe braki (brak stawki, przedmiot do weryfikacji) – zawsze na liście
  const others = blockers.filter(b => b.type !== 'proposal')
  if (!blockers.length && !proposals.length && !history.length) return null
  return (
    <Card className={blockers.length ? 'border-amber-400' : ''}>
      <CardHeader>
        <CardTitle className="text-base">Ryczałt 2027 – do decyzji i uzupełnienia</CardTitle>
        <CardDescription>
          Dopóki sprawy z tej listy są otwarte, nie zamkniesz miesiąca i nie wyślesz ewidencji (JPK_EWP). Księgowanie i
          podgląd działają normalnie.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {others.map(b => (
          <div
            key={b.text}
            className="rounded-md border border-amber-300 bg-amber-50 p-2 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
          >
            {b.text}
          </div>
        ))}
        {proposals.map(p => {
          const v = f(p.key)
          return (
            <div key={p.key} className="space-y-2 rounded-md border p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">Propozycja: {p.proposal}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <Badge variant="outline" className={CONF_CLS[p.confidence]}>
                  Poziom pewności: {p.confidence}
                </Badge>
                {p.decision ? (
                  <Badge variant="outline">
                    Decyzja: {DECISION_LABEL[p.decision.decision]}
                    {p.decision.order ? ` (${ORDER_LABEL[p.decision.order]})` : ''}
                  </Badge>
                ) : (
                  <Badge variant="outline" className="border-amber-400 text-amber-800 dark:text-amber-300">
                    czeka na decyzję
                  </Badge>
                )}
              </div>
              {p.calibration && (
                <details className="text-xs">
                  <summary className="cursor-pointer text-muted-foreground">
                    Skąd ten poziom pewności? ({p.calibration.display})
                  </summary>
                  <ul className="mt-1 space-y-0.5">
                    {p.calibration.factors.map(f => (
                      <li key={f.key}>
                        {f.label}: {factorWord(f.value)} – {f.note}
                      </li>
                    ))}
                    {p.calibration.caps.map(c => (
                      <li key={c} className="text-amber-800 dark:text-amber-300">
                        Ograniczenie: {c}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              <div className="text-xs">
                <span className="font-medium">Argumentacja:</span> {p.argument}
              </div>
              <div className="text-xs">
                <span className="font-medium">Podstawa prawna:</span> {p.legalBasis}
              </div>
              <div className="text-xs">
                <span className="font-medium">Wątpliwości:</span> {p.doubts}
              </div>
              {canEdit && (
                <div className="space-y-2 pt-1">
                  <div className="flex flex-wrap gap-2">
                    {(Object.keys(DECISION_LABEL) as DecisionValue[]).map(d => (
                      <Button
                        key={d}
                        size="sm"
                        variant={v.decision === d ? 'default' : 'outline'}
                        disabled={busy}
                        onClick={() => set(p.key, { decision: d })}
                      >
                        {DECISION_LABEL[d]}
                      </Button>
                    ))}
                  </div>
                  {v.decision && (
                    <div className="space-y-2">
                      {v.decision === 'popraw' && (
                        <select
                          className="h-8 w-full rounded-md border bg-transparent px-2 text-xs"
                          value={v.order}
                          onChange={e => set(p.key, { order: e.target.value })}
                        >
                          <option value="">Która grupa była pierwsza?</option>
                          {Object.entries(ORDER_LABEL).map(([k, l]) => (
                            <option key={k} value={k}>
                              {l}
                            </option>
                          ))}
                        </select>
                      )}
                      <select
                        className="h-8 w-full rounded-md border bg-transparent px-2 text-xs"
                        aria-label="Zakres decyzji"
                        value={v.scope}
                        onChange={e => set(p.key, { scope: e.target.value as DecisionScope })}
                      >
                        {(Object.keys(DECISION_SCOPE_LABEL) as DecisionScope[]).map(k => (
                          <option key={k} value={k}>
                            Zakres: {DECISION_SCOPE_LABEL[k]}
                          </option>
                        ))}
                      </select>
                      <textarea
                        className="min-h-16 w-full rounded-md border bg-transparent p-2 text-xs"
                        placeholder={
                          v.decision === 'zatwierdz' && v.scope === 'dokument'
                            ? 'Uzasadnienie (nieobowiązkowe)'
                            : 'Uzasadnienie (obowiązkowe): np. kolejność wpłat z wyciągu, o co zapytać doradcę'
                        }
                        value={v.text}
                        onChange={e => set(p.key, { text: e.target.value })}
                      />
                      <input
                        className="h-8 w-full rounded-md border bg-transparent px-2 text-xs"
                        placeholder="Wyjątki (nieobowiązkowe): kiedy ta decyzja nie ma zastosowania"
                        value={v.exceptions}
                        onChange={e => set(p.key, { exceptions: e.target.value })}
                      />
                      <Button
                        size="sm"
                        disabled={busy}
                        onClick={async () => {
                          const ok = await onDecide({
                            proposal_key: p.key,
                            fingerprint: p.fingerprint,
                            decision: v.decision!,
                            order: v.decision === 'popraw' ? v.order || null : null,
                            justification: v.text,
                            scope: v.scope,
                            exceptions: v.exceptions,
                          })
                          if (ok) set(p.key, EMPTY)
                        }}
                      >
                        Zapisz decyzję
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )
        })}
        {history.length > 0 && (
          <details className="rounded-md border p-2">
            <summary className="cursor-pointer font-medium">Historia decyzji ({history.length})</summary>
            <ul className="mt-2 space-y-1 text-xs">
              {history.map(h => (
                <li key={h.id} className={h.superseded ? 'text-muted-foreground' : ''}>
                  {new Date(h.decided_at).toLocaleString(APP_LOCALE)} – {DECISION_LABEL[h.decision]}
                  {h.correction?.order ? ` (${ORDER_LABEL[h.correction.order] ?? h.correction.order})` : ''} ·{' '}
                  {h.proposal_key.replace(/^jednoczesne:\w+:/, 'przychody z ')}
                  {h.scope === 'firma' ? ` · zakres: ${DECISION_SCOPE_LABEL.firma}` : ''}
                  {h.justification ? ` – ${h.justification}` : ''}
                  {h.exceptions ? ` · wyjątki: ${h.exceptions}` : ''}
                  {h.supersedes_id ? ' · korekta wcześniejszej decyzji' : ''}
                  {h.superseded ? ' · zastąpiona późniejszą decyzją' : ''}
                  {(h.outcomes ?? []).map(o => (
                    <div key={o.recorded_at} className="ml-3 text-red-800 dark:text-red-300">
                      {new Date(o.recorded_at).toLocaleDateString(APP_LOCALE)} – {OUTCOME_LABEL[o.kind]}:{' '}
                      {o.description}
                    </div>
                  ))}
                  {canEdit &&
                    onReportError &&
                    !h.superseded &&
                    (h.decision === 'zatwierdz' || h.decision === 'popraw') && (
                      <>
                        {' '}
                        <button
                          type="button"
                          className="underline"
                          onClick={() => setReport(r => (r?.id === h.id ? null : { id: h.id, text: '' }))}
                        >
                          Zgłoś błąd
                        </button>
                        {report?.id === h.id && (
                          <div className="mt-1 flex flex-wrap gap-2">
                            <input
                              className="h-8 min-w-60 flex-1 rounded-md border bg-transparent px-2 text-xs"
                              placeholder="Co okazało się błędne (np. wyciąg pokazał inną kolejność wpłat)"
                              value={report.text}
                              onChange={e => setReport({ id: h.id, text: e.target.value })}
                            />
                            <Button
                              size="sm"
                              disabled={busy}
                              onClick={async () => {
                                if (await onReportError(h.id, report.text)) setReport(null)
                              }}
                            >
                              Zapisz zgłoszenie
                            </Button>
                          </div>
                        )}
                      </>
                    )}
                </li>
              ))}
            </ul>
          </details>
        )}
      </CardContent>
    </Card>
  )
}
