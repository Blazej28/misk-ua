'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Loader2, MessageSquareHeart } from 'lucide-react'
import { toast } from 'sonner'
import { useAuth, DEMO_MODE } from '@/lib/auth'
import { useApp } from '@/lib/context'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { startSurveyTimer } from '@/lib/value-survey/timer'
import { SURVEY_TEXTS as T } from '@/lib/value-survey/texts'

interface Status {
  enabled: boolean
  due?: boolean
  industryKnown?: boolean
  usedModules?: string[]
}

const post = (body: Record<string, unknown>) =>
  fetch('/api/ankieta-wartosci', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    keepalive: true,
  })

/**
 * MISK-006 – ankieta wartości produktu po 5 godzinach aktywnego korzystania.
 * Działa tylko w koncie demo i w trybie testowym (NEXT_PUBLIC_DEMO_MODE=true), u Właściciela firmy.
 * W zwykłych kontach komponent nie wysyła żadnego zapytania i niczego nie mierzy.
 */
export function ValueSurvey() {
  const { currentUser } = useAuth()
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id ?? null
  const candidate = !!currentUser && currentUser.role !== 'super_admin' && (currentUser.is_demo === true || DEMO_MODE)
  const [status, setStatus] = useState<Status | null>(null)
  const [open, setOpen] = useState(false)

  const refresh = useCallback(async () => {
    if (!companyId) return
    try {
      const r = await fetch(`/api/ankieta-wartosci?company=${encodeURIComponent(companyId)}`, { cache: 'no-store' })
      const d = (await r.json()) as Status
      setStatus(d)
      if (d.due) setOpen(true)
    } catch {
      /* bez ankiety */
    }
  }, [companyId])

  useEffect(() => {
    setStatus(null)
    if (!candidate || !companyId) return
    void refresh()
  }, [candidate, companyId, refresh])

  // Licznik aktywnego czasu tylko po potwierdzeniu udziału przez serwer
  const enabled = !!status?.enabled && !open
  const refreshRef = useRef(refresh)
  refreshRef.current = refresh
  useEffect(() => {
    if (!enabled || !companyId) return
    return startSurveyTimer(seconds => {
      post({ company: companyId, action: 'ping', seconds })
        .then(r => r.json())
        .then((d: Status) => {
          if (!d.enabled) setStatus({ enabled: false })
          else if (d.due) void refreshRef.current()
        })
        .catch(() => {})
    })
  }, [enabled, companyId])

  useEffect(() => {
    if (open && companyId) void post({ company: companyId, action: 'shown' }).catch(() => {})
  }, [open, companyId])

  if (!candidate || !companyId || !status?.due) return null
  return (
    <SurveyDialog
      open={open}
      companyId={companyId}
      industryKnown={!!status.industryKnown}
      usedModules={status.usedModules ?? []}
      onLater={() => {
        setOpen(false)
        setStatus({ enabled: true, due: false })
        void post({ company: companyId, action: 'later' }).catch(() => {})
      }}
      onDone={() => {
        setOpen(false)
        setStatus({ enabled: false })
      }}
    />
  )
}

function SurveyDialog(props: {
  open: boolean
  companyId: string
  industryKnown: boolean
  usedModules: string[]
  onLater: () => void
  onDone: () => void
}) {
  const [step, setStep] = useState<'intro' | 'form'>('intro')
  const [industry, setIndustry] = useState<string>('')
  const [score, setScore] = useState<number | null>(null)
  const [modules, setModules] = useState<Record<string, number>>({})
  const [features, setFeatures] = useState<string[]>([])
  const [featOther, setFeatOther] = useState('')
  const [priceApp, setPriceApp] = useState('')
  const [priceAppUnknown, setPriceAppUnknown] = useState(false)
  const [priceAcc, setPriceAcc] = useState('')
  const [priceAccUnknown, setPriceAccUnknown] = useState(false)
  const [missing, setMissing] = useState('')
  const [dream, setDream] = useState('')
  const [busy, setBusy] = useState(false)

  const used = new Set(props.usedModules)
  const moduleList = [
    ...props.usedModules.map(k => T.modules.find(m => m.key === k)).filter((m): m is (typeof T.modules)[number] => !!m),
    ...T.modules.filter(m => !used.has(m.key)),
  ]

  const submit = async () => {
    if (!score) {
      toast.error(T.errors.score)
      return
    }
    setBusy(true)
    try {
      const r = await post({
        company: props.companyId,
        action: 'submit',
        answers: {
          overall_score: score,
          module_scores: modules,
          valuable_features: features,
          valuable_other: featOther,
          price_app: priceAppUnknown ? null : priceApp,
          price_with_accounting: priceAccUnknown ? null : priceAcc,
          missing,
          dream_feature: dream,
          industry_key: industry || null,
        },
      })
      const d = await r.json().catch(() => ({}))
      if (r.ok && d.success) {
        toast.success(T.thanks)
        props.onDone()
      } else if (d.completed) {
        props.onDone()
      } else {
        toast.error(d.error || T.errors.generic)
      }
    } catch {
      toast.error(T.errors.generic)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={props.open} onOpenChange={o => !o && !busy && props.onLater()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl" data-no-track>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <MessageSquareHeart className="h-5 w-5 text-primary" />
            {T.intro.title}
          </DialogTitle>
          <DialogDescription>{T.intro.disclaimer}</DialogDescription>
        </DialogHeader>

        {step === 'intro' ? (
          <div className="space-y-3 text-sm">
            <p>{T.intro.lead}</p>
            <ul className="list-disc space-y-1 pl-5">
              {T.intro.points.map(p => (
                <li key={p}>{p}</li>
              ))}
            </ul>
            <p className="rounded-md border border-amber-300/60 bg-amber-50 p-3 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
              {T.intro.disclaimer}
            </p>
          </div>
        ) : (
          <div className="space-y-6 text-sm">
            {!props.industryKnown && (
              <section className="space-y-2">
                <Label className="text-sm font-semibold">{T.questions.industry}</Label>
                <p className="text-xs text-muted-foreground">{T.questions.industryHint}</p>
                <select
                  className="w-full rounded-md border bg-background px-3 py-2"
                  value={industry}
                  onChange={e => setIndustry(e.target.value)}
                  aria-label={T.questions.industry}
                >
                  <option value="">—</option>
                  {T.industries.map(i => (
                    <option key={i.key} value={i.key}>
                      {i.label}
                    </option>
                  ))}
                </select>
              </section>
            )}

            <section className="space-y-2">
              <Label className="text-sm font-semibold">{T.questions.q1}</Label>
              <div className="flex flex-wrap gap-1.5">
                {Array.from({ length: 10 }, (_, i) => i + 1).map(n => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setScore(n)}
                    className={cn(
                      'h-9 w-9 rounded-md border text-sm font-medium transition',
                      score === n ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-muted',
                    )}
                    aria-pressed={score === n}
                  >
                    {n}
                  </button>
                ))}
              </div>
              <div className="flex justify-between text-xs text-muted-foreground" style={{ maxWidth: '26rem' }}>
                <span>1 – {T.questions.q1Low}</span>
                <span>10 – {T.questions.q1High}</span>
              </div>
            </section>

            <section className="space-y-2">
              <Label className="text-sm font-semibold">{T.questions.q2}</Label>
              <p className="text-xs text-muted-foreground">
                {T.questions.q2Hint} {props.usedModules.length > 0 && T.questions.q2Used}
              </p>
              <div className="divide-y rounded-md border">
                {moduleList.map(m => (
                  <div key={m.key} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                    <span className={cn(used.has(m.key) && 'font-medium')}>{m.label}</span>
                    <div className="flex items-center gap-1">
                      {[1, 2, 3, 4, 5].map(n => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => setModules(s => ({ ...s, [m.key]: n }))}
                          className={cn(
                            'h-7 w-7 rounded border text-xs',
                            modules[m.key] === n
                              ? 'border-primary bg-primary text-primary-foreground'
                              : 'hover:bg-muted',
                          )}
                          aria-pressed={modules[m.key] === n}
                        >
                          {n}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() =>
                          setModules(s => {
                            const c = { ...s }
                            delete c[m.key]
                            return c
                          })
                        }
                        className={cn(
                          'ml-1 rounded px-2 py-1 text-xs text-muted-foreground hover:bg-muted',
                          !modules[m.key] && 'underline',
                        )}
                      >
                        {T.questions.q2Skip}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="space-y-2">
              <Label className="text-sm font-semibold">{T.questions.q3}</Label>
              <p className="text-xs text-muted-foreground">{T.questions.q3Hint}</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {T.features.map(f => (
                  <label key={f.key} className="flex cursor-pointer items-start gap-2">
                    <Checkbox
                      checked={features.includes(f.key)}
                      onCheckedChange={v => setFeatures(s => (v ? [...s, f.key] : s.filter(x => x !== f.key)))}
                    />
                    <span>{f.label}</span>
                  </label>
                ))}
              </div>
              <Input
                value={featOther}
                onChange={e => setFeatOther(e.target.value)}
                placeholder={T.questions.q3Other}
                maxLength={500}
              />
            </section>

            <p className="rounded-md border border-amber-300/60 bg-amber-50 p-3 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
              {T.intro.disclaimer}
            </p>

            <PriceQuestion
              label={T.questions.q4}
              value={priceApp}
              setValue={setPriceApp}
              unknown={priceAppUnknown}
              setUnknown={setPriceAppUnknown}
            />
            <PriceQuestion
              label={T.questions.q5}
              value={priceAcc}
              setValue={setPriceAcc}
              unknown={priceAccUnknown}
              setUnknown={setPriceAccUnknown}
            />

            <section className="space-y-2">
              <Label className="text-sm font-semibold">{T.questions.q6}</Label>
              <Textarea
                aria-label={T.questions.q6}
                value={missing}
                onChange={e => setMissing(e.target.value)}
                placeholder={T.questions.textPlaceholder}
                maxLength={2000}
                rows={3}
              />
            </section>
            <section className="space-y-2">
              <Label className="text-sm font-semibold">{T.questions.q7}</Label>
              <Textarea
                aria-label={T.questions.q7}
                value={dream}
                onChange={e => setDream(e.target.value)}
                placeholder={T.questions.textPlaceholder}
                maxLength={2000}
                rows={3}
              />
            </section>
          </div>
        )}

        <DialogFooter className="gap-2">
          <Button variant="ghost" onClick={props.onLater} disabled={busy}>
            {T.intro.later}
          </Button>
          {step === 'intro' ? (
            <Button onClick={() => setStep('form')}>{T.intro.start}</Button>
          ) : (
            <>
              <Button variant="outline" onClick={() => setStep('intro')} disabled={busy}>
                {T.back}
              </Button>
              <Button onClick={submit} disabled={busy || !score}>
                {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {busy ? T.sending : T.submit}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Pytanie o kwotę: puste pole bez podpowiedzi kwoty (nie sugerujemy cen), waluta kraju, „Trudno powiedzieć”. */
function PriceQuestion(props: {
  label: string
  value: string
  setValue: (v: string) => void
  unknown: boolean
  setUnknown: (v: boolean) => void
}) {
  return (
    <section className="space-y-2">
      <Label className="text-sm font-semibold">{props.label}</Label>
      <p className="text-xs text-muted-foreground">{T.questions.priceHint}</p>
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2">
          <Input
            type="text"
            inputMode="decimal"
            value={props.unknown ? '' : props.value}
            onChange={e => props.setValue(e.target.value.replace(/[^0-9.,\s]/g, ''))}
            disabled={props.unknown}
            className="w-36"
            aria-label={props.label}
          />
          <span className="text-muted-foreground">{T.currencyLabel}</span>
        </div>
        <label className="flex cursor-pointer items-center gap-2 text-xs">
          <Checkbox checked={props.unknown} onCheckedChange={v => props.setUnknown(!!v)} />
          {T.questions.priceUnknown}
        </label>
      </div>
    </section>
  )
}
