'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, Bot, CheckCircle2, Loader2, RefreshCw, XCircle, AlertTriangle } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Textarea } from '@/components/ui/textarea'
import { Checkbox } from '@/components/ui/checkbox'
import { useApp } from '@/lib/context'
import {
  ANSWER_CATEGORIES,
  ERROR_REASONS,
  type ReviewStatus,
  type VerificationStatus,
} from '@/lib/si-msk/answer-quality-core'
import {
  AQ_LOCALE,
  AQ_UI,
  CATEGORY_LABELS,
  REASON_LABELS,
  SOURCE_LABELS,
  STATUS_LABELS,
} from '@/lib/si-msk/answer-quality-texts'

interface Item {
  id: string
  company_id: string
  question: string
  answer: string
  created_at: string
  channel: string | null
  category: string | null
  answer_source: 'code' | 'model' | null
  verification_status: VerificationStatus
  verified_at: string | null
  corrected_answer: string | null
  error_reason: string | null
  error_note: string | null
  knowledge_state: 'proposed' | 'published' | 'rejected' | null
  companies: { name: string | null } | null
  users: { name: string | null } | null
}

interface Summary {
  total: number
  verified: number
  pending: number
  pctCorrect: number | null
  pctNeedsCorrection: number | null
  pctForwarded: number | null
}

const TABS: (VerificationStatus | 'all')[] = ['pending', 'correct', 'partial', 'incorrect', 'forwarded', 'all']

const STATUS_STYLE: Record<VerificationStatus, string> = {
  correct: 'border-emerald-600/50 text-emerald-700 dark:text-emerald-400',
  partial: 'border-amber-500/50 text-amber-700 dark:text-amber-400',
  incorrect: 'border-red-500/50 text-red-600',
  forwarded: 'border-sky-500/50 text-sky-700 dark:text-sky-400',
  pending: 'border-zinc-400/50 text-muted-foreground',
}

const fmtPct = (v: number | null) => (v === null ? '—' : `${v.toLocaleString(AQ_LOCALE)}%`)

type Form = { status: ReviewStatus; corrected: string; reason: string; note: string; send: boolean; propose: boolean }

/**
 * Centrum AI → „Weryfikacja odpowiedzi MiSKi”: księgowa ocenia odpowiedzi MiSKi w swoich firmach
 * (Poprawna / Częściowo poprawna / Niepoprawna), przy błędzie wskazuje przyczynę i wpisuje poprawkę,
 * może wysłać poprawkę klientowi i zaproponować ją do bazy wiedzy (administracja sprawdza i anonimizuje).
 */
export default function AnswerReviewPage() {
  const { activeCompany } = useApp()
  const [status, setStatus] = useState<VerificationStatus | 'all'>('pending')
  const [category, setCategory] = useState('')
  const [source, setSource] = useState('')
  const [days, setDays] = useState('30')
  const [items, setItems] = useState<Item[]>([])
  const [tabs, setTabs] = useState<Record<string, number>>({})
  const [summary, setSummary] = useState<Summary | null>(null)
  const [loading, setLoading] = useState(true)
  const [forms, setForms] = useState<Record<string, Form>>({})
  const [saving, setSaving] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const p = new URLSearchParams({ status, days })
      if (activeCompany?.id) p.set('company_id', activeCompany.id)
      if (category) p.set('category', category)
      if (source) p.set('source', source)
      const [r, s] = await Promise.all([
        fetch(`/api/ai-center/weryfikacja?${p}`, { cache: 'no-store' }),
        fetch(`/api/ai-center/skutecznosc?${p}`, { cache: 'no-store' }),
      ])
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || 'Błąd')
      setItems(d.items ?? [])
      setTabs(d.tabs ?? {})
      const sd = await s.json().catch(() => null)
      setSummary(s.ok && sd?.stats ? sd.stats : null)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [status, days, category, source, activeCompany?.id])

  useEffect(() => {
    load()
  }, [load])

  const open = (it: Item, st: ReviewStatus) =>
    setForms(p => ({
      ...p,
      [it.id]: {
        status: st,
        corrected: it.corrected_answer ?? (st === 'correct' ? '' : it.answer),
        reason: it.error_reason ?? '',
        note: it.error_note ?? '',
        send: false,
        propose: false,
      },
    }))
  const close = (id: string) =>
    setForms(p => {
      const { [id]: _drop, ...rest } = p
      return rest
    })

  const save = async (it: Item, f: Form) => {
    setSaving(it.id)
    try {
      const changed = f.corrected.trim() && f.corrected.trim() !== it.answer.trim()
      const r = await fetch('/api/ai-center/weryfikacja', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: it.id,
          status: f.status,
          corrected_answer: f.status === 'correct' || !changed ? null : f.corrected,
          error_reason: f.status === 'correct' ? null : f.reason || null,
          error_note: f.note || null,
          send_to_client: f.status !== 'correct' && !!changed && f.send,
          propose_knowledge: f.propose,
        }),
      })
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || 'Błąd')
      toast.success(d.delivery ? AQ_UI.savedSent : AQ_UI.saved)
      close(it.id)
      load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(null)
    }
  }

  const sel = 'h-9 rounded-md border bg-background px-2 text-sm'

  return (
    <div className="mx-auto max-w-4xl space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="icon" asChild aria-label={AQ_UI.back}>
            <Link href="/ai-center">
              <ArrowLeft className="h-5 w-5" />
            </Link>
          </Button>
          <div>
            <h1 className="text-xl font-bold md:text-2xl">{AQ_UI.reviewTitle}</h1>
            <p className="text-sm text-muted-foreground">{AQ_UI.reviewIntro}</p>
          </div>
        </div>
        <Button variant="outline" size="sm" onClick={load}>
          <RefreshCw className="mr-2 h-4 w-4" /> {AQ_UI.refresh}
        </Button>
      </div>

      {summary && (
        <Card>
          <CardContent className="grid grid-cols-2 gap-3 p-4 text-sm sm:grid-cols-5">
            <div className="col-span-2 text-xs text-muted-foreground sm:col-span-5">{AQ_UI.summary}</div>
            <Stat label={AQ_UI.total} value={summary.total.toLocaleString(AQ_LOCALE)} />
            <Stat label={AQ_UI.verified} value={summary.verified.toLocaleString(AQ_LOCALE)} />
            <Stat label={AQ_UI.pctCorrect} value={fmtPct(summary.pctCorrect)} />
            <Stat label={AQ_UI.pctNeedsCorrection} value={fmtPct(summary.pctNeedsCorrection)} />
            <Stat label={AQ_UI.pctForwarded} value={fmtPct(summary.pctForwarded)} />
          </CardContent>
        </Card>
      )}

      <div className="flex flex-wrap gap-2">
        {TABS.map(t => (
          <Button key={t} size="sm" variant={status === t ? 'default' : 'outline'} onClick={() => setStatus(t)}>
            {t === 'all' ? AQ_UI.all : STATUS_LABELS[t]}
            {tabs[t] !== undefined ? ` (${tabs[t]})` : ''}
          </Button>
        ))}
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
        <select className={sel} value={source} onChange={e => setSource(e.target.value)} aria-label={AQ_UI.source}>
          <option value="">{AQ_UI.allSources}</option>
          <option value="model">{SOURCE_LABELS.model}</option>
          <option value="code">{SOURCE_LABELS.code}</option>
        </select>
      </div>

      {loading ? (
        <div className="flex justify-center py-10">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : items.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">{AQ_UI.empty}</p>
      ) : (
        <div className="space-y-3">
          {items.map(it => {
            const f = forms[it.id]
            return (
              <Card key={it.id}>
                <CardContent className="space-y-3 p-4 text-sm">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span>{new Date(it.created_at).toLocaleString(AQ_LOCALE)}</span>
                    <span>·</span>
                    <span className="font-medium text-foreground">{it.companies?.name ?? '—'}</span>
                    {it.users?.name && (
                      <>
                        <span>·</span>
                        <span>{it.users.name}</span>
                      </>
                    )}
                    <Badge variant="outline">{it.channel === 'whatsapp' ? AQ_UI.whatsapp : AQ_UI.app}</Badge>
                    {it.category && (
                      <Badge variant="outline">
                        {CATEGORY_LABELS[it.category as keyof typeof CATEGORY_LABELS] ?? it.category}
                      </Badge>
                    )}
                    {it.answer_source && <Badge variant="outline">{SOURCE_LABELS[it.answer_source]}</Badge>}
                    <Badge variant="outline" className={STATUS_STYLE[it.verification_status] ?? ''}>
                      {STATUS_LABELS[it.verification_status] ?? it.verification_status}
                    </Badge>
                  </div>
                  <div>
                    <span className="text-muted-foreground">{AQ_UI.client}: </span>
                    <span className="whitespace-pre-wrap">{it.question}</span>
                  </div>
                  <div className="rounded-md border bg-muted/40 p-3">
                    <div className="mb-1 flex items-center gap-1 text-xs text-muted-foreground">
                      <Bot className="h-3.5 w-3.5" /> {AQ_UI.miska}
                    </div>
                    <div className="whitespace-pre-wrap">{it.answer}</div>
                  </div>

                  {it.verified_at && !f && (
                    <div className="space-y-1 text-xs text-muted-foreground">
                      <div>
                        {AQ_UI.verifiedBy}: {new Date(it.verified_at).toLocaleString(AQ_LOCALE)}
                        {it.error_reason &&
                          ` · ${REASON_LABELS[it.error_reason as keyof typeof REASON_LABELS] ?? it.error_reason}`}
                        {it.knowledge_state === 'proposed' && ` · ${AQ_UI.knowledgeProposed}`}
                        {it.knowledge_state === 'published' && ` · ${AQ_UI.knowledgePublished}`}
                        {it.knowledge_state === 'rejected' && ` · ${AQ_UI.knowledgeRejected}`}
                      </div>
                      {it.corrected_answer && (
                        <div className="rounded-md border border-emerald-600/30 p-2 text-sm text-foreground">
                          <div className="text-xs text-muted-foreground">{AQ_UI.correctedLabel}:</div>
                          <div className="whitespace-pre-wrap">{it.corrected_answer}</div>
                        </div>
                      )}
                      {it.error_note && <div>{it.error_note}</div>}
                    </div>
                  )}

                  {it.verification_status === 'forwarded' ? (
                    <p className="text-xs text-muted-foreground">
                      {AQ_UI.forwardedInfo}{' '}
                      <Link href="/ai-center/pytania" className="underline">
                        →
                      </Link>
                    </p>
                  ) : f ? (
                    <div className="space-y-2 rounded-md border p-3">
                      <div className="text-xs font-medium">{STATUS_LABELS[f.status]}</div>
                      {f.status !== 'correct' && (
                        <>
                          <select
                            className={`${sel} w-full`}
                            value={f.reason}
                            onChange={e => setForms(p => ({ ...p, [it.id]: { ...f, reason: e.target.value } }))}
                            aria-label={AQ_UI.reasonLabel}
                          >
                            <option value="">{AQ_UI.reasonPlaceholder}</option>
                            {ERROR_REASONS.map(r => (
                              <option key={r} value={r}>
                                {REASON_LABELS[r]}
                              </option>
                            ))}
                          </select>
                          <div className="text-xs text-muted-foreground">{AQ_UI.correctedLabel}</div>
                          <Textarea
                            value={f.corrected}
                            onChange={e => setForms(p => ({ ...p, [it.id]: { ...f, corrected: e.target.value } }))}
                            rows={4}
                            maxLength={4000}
                            placeholder={AQ_UI.correctedPlaceholder}
                            aria-label={AQ_UI.correctedLabel}
                          />
                        </>
                      )}
                      <Textarea
                        value={f.note}
                        onChange={e => setForms(p => ({ ...p, [it.id]: { ...f, note: e.target.value } }))}
                        rows={2}
                        maxLength={4000}
                        placeholder={AQ_UI.noteLabel}
                        aria-label={AQ_UI.noteLabel}
                      />
                      <div className="flex flex-col gap-2 text-xs">
                        {f.status !== 'correct' && (
                          <label className="flex items-center gap-2">
                            <Checkbox
                              checked={f.send}
                              onCheckedChange={v => setForms(p => ({ ...p, [it.id]: { ...f, send: v === true } }))}
                            />
                            {AQ_UI.sendToClient}
                          </label>
                        )}
                        <label className="flex items-center gap-2">
                          <Checkbox
                            checked={f.propose}
                            onCheckedChange={v => setForms(p => ({ ...p, [it.id]: { ...f, propose: v === true } }))}
                          />
                          {AQ_UI.proposeKnowledge}
                        </label>
                      </div>
                      <div className="flex justify-end gap-2">
                        <Button size="sm" variant="ghost" onClick={() => close(it.id)}>
                          {AQ_UI.cancel}
                        </Button>
                        <Button size="sm" onClick={() => save(it, f)} disabled={saving === it.id}>
                          {saving === it.id && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
                          {AQ_UI.save}
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap justify-end gap-2">
                      {it.verified_at && (
                        <span className="mr-auto self-center text-xs text-muted-foreground">{AQ_UI.changeReview}:</span>
                      )}
                      <Button
                        size="sm"
                        variant="outline"
                        className="border-emerald-600/50 text-emerald-700"
                        onClick={() => open(it, 'correct')}
                      >
                        <CheckCircle2 className="mr-1 h-4 w-4" /> {AQ_UI.approve}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="border-amber-500/50 text-amber-700"
                        onClick={() => open(it, 'partial')}
                      >
                        <AlertTriangle className="mr-1 h-4 w-4" /> {AQ_UI.partial}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="border-red-500/50 text-red-700"
                        onClick={() => open(it, 'incorrect')}
                      >
                        <XCircle className="mr-1 h-4 w-4" /> {AQ_UI.incorrect}
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-lg font-semibold">{value}</div>
      <div className="text-xs text-muted-foreground">{label}</div>
    </div>
  )
}
