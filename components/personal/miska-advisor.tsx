'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Check, Loader2, Send, Sparkles } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Textarea } from '@/components/ui/textarea'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { isSendEnter } from '@/lib/send-on-enter'
import { useQueuedSend } from '@/lib/use-queued-send'
import { MicButton, SpeakButton, useDictation, useReadAnswerAloud } from '@/components/si-msk/miska-voice'
import type { PersonalPlan, PlanInfo } from '@/lib/personal/plans'
import { InfoTip } from '@/components/personal/info-tip'
import { PRICES_VISIBLE, PRICING_PHONE, PRICING_PHONE_HREF } from '@/lib/pricing/visibility'

interface State {
  ready: boolean
  error?: string
  plan: PersonalPlan
  limit: number
  used: number
  remaining: number
  validUntil: string | null
  requestedPlan: PersonalPlan | null
  dailyLimit: number
  plans: Record<PersonalPlan, PlanInfo>
  recent: { question: string; answer: string | null; created_at: string }[]
}
type Msg = { role: 'user' | 'assistant'; content: string; repeated?: boolean }

const SUGGESTIONS = [
  'Czy opłaca mi się rozliczenie z małżonkiem?',
  'Z jakich ulg mogę jeszcze skorzystać?',
  'Kiedy dostanę zwrot i jak go przyspieszyć?',
  'Mam dwa PIT-11. Czy wszystko jest dobrze wpisane?',
]

/** MiSKA jako doradczyni podatkowa w koncie prywatnym, z pakietami i limitem pytań. */
export function MiskaAdvisor() {
  const [state, setState] = useState<State | null>(null)
  const [messages, setMessages] = useState<Msg[]>([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [showPlans, setShowPlans] = useState(false)
  const endRef = useRef<HTMLDivElement>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const [height, setHeight] = useState<number | null>(null)

  // Czat zajmuje dokładnie resztę ekranu pod nagłówkiem, więc pole pytania jest zawsze widoczne bez przewijania.
  useLayoutEffect(() => {
    const fit = () => {
      const el = cardRef.current
      if (!el) return
      const main = el.closest('main')
      const bottomPad = main ? parseFloat(getComputedStyle(main).paddingBottom) || 0 : 16
      setHeight(Math.max(380, Math.floor(window.innerHeight - el.getBoundingClientRect().top - bottomPad)))
    }
    fit()
    const t = setTimeout(fit, 300)
    window.addEventListener('resize', fit)
    return () => {
      clearTimeout(t)
      window.removeEventListener('resize', fit)
    }
  }, [state?.ready])

  const load = useCallback(async () => {
    const res = await fetch('/api/pit-prywatny/miska', { cache: 'no-store' })
    const json = await res.json().catch(() => null)
    if (json) setState(json)
  }, [])
  useEffect(() => {
    load()
  }, [load])
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [messages, busy])

  const { queued, queueIfBusy } = useQueuedSend(busy, t => ask(t))
  const askRef = useRef<(t: string) => void>(() => {})
  const textValue = useRef(text)
  textValue.current = text
  const markVoiceQuestion = useReadAnswerAloud(messages, busy)
  const dictation = useDictation({
    getText: () => textValue.current,
    setText,
    onDone: t => {
      markVoiceQuestion()
      askRef.current(t)
    },
  })

  const ask = async (q?: string) => {
    const question = (q ?? text).trim()
    if (!question) return
    if (busy) {
      if (queueIfBusy(question)) setText('')
      return
    }
    const next: Msg[] = [...messages, { role: 'user', content: question }]
    setMessages(next)
    setText('')
    setBusy(true)
    try {
      const res = await fetch('/api/pit-prywatny/miska', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: next.map(m => ({ role: m.role, content: m.content })) }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        setMessages(m => [...m, { role: 'assistant', content: json.error || 'MiSKA nie odpowiedziała.' }])
      } else {
        setMessages(m => [...m, { role: 'assistant', content: json.answer, repeated: json.repeated }])
        setState(s => (s ? { ...s, remaining: json.remaining ?? s.remaining, used: s.limit - (json.remaining ?? s.remaining) } : s))
      }
    } finally {
      setBusy(false)
    }
  }

  askRef.current = q => ask(q)

  const requestPlan = async (plan: PersonalPlan) => {
    const res = await fetch('/api/pit-prywatny/miska', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'request_plan', plan }) })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) return toast.error(json.error || 'Nie udało się')
    toast.success('Dziękujemy! Odezwiemy się z płatnością i włączymy pakiet.')
    load()
  }

  if (state && !state.ready) {
    return <Card><CardContent className="p-6 text-sm text-muted-foreground">{state.error ?? 'MiSKA włączy się za chwilę.'}</CardContent></Card>
  }
  const info = state?.plans[state.plan]

  return (
    <Card ref={cardRef} style={height ? { height } : undefined} className="flex h-[calc(100dvh-12rem)] min-h-[380px] flex-col gap-0 py-0">
      <CardHeader className="space-y-1 p-3 pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base"><Sparkles className="h-4 w-4 text-primary" /> Zapytaj MiSKĘ o swoje podatki <InfoTip>Widzi tylko Twoje prywatne zeznania i dokumenty. Przepisy sprawdza w oficjalnych źródłach (podatki.gov.pl, KIS, ISAP) i podaje linki. Powtórzone pytanie nie zużywa limitu.</InfoTip></CardTitle>
          {state && (
            <div className="flex items-center gap-2 text-xs">
              <Badge variant="secondary">Pakiet {info?.name}{state.validUntil ? ` do ${state.validUntil}` : ''}</Badge>
              <span className="text-muted-foreground">zostało {state.remaining} z {state.limit} pytań</span>
              <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setShowPlans(v => !v)}>{showPlans ? 'Ukryj pakiety' : 'Pakiety'}</Button>
            </div>
          )}
        </div>
        {showPlans && state && (
          <div className="grid gap-2 pt-1 sm:grid-cols-2 xl:grid-cols-4">
            {(Object.keys(state.plans) as PersonalPlan[]).map(p => {
              const pl = state.plans[p]
              const current = state.plan === p
              return (
                <div key={p} title={pl.features.join(' · ')} className={`flex flex-col gap-1 rounded-lg border p-2.5 text-xs ${current ? 'border-primary bg-primary/5' : 'bg-card'}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold">{pl.name}</span>
                    <span className="font-semibold">{PRICES_VISIBLE ? (pl.price ? `${pl.price} zł/rok` : '0 zł') : p === 'free' ? 'Bezpłatnie' : 'Cena indywidualna'}</span>
                  </div>
                  <p className="line-clamp-2 text-muted-foreground">{pl.features.slice(1).join(' · ')}</p>
                  <div className="mt-auto pt-1">
                    {current ? (
                      <span className="flex items-center gap-1 text-primary"><Check className="h-3 w-3" /> Twój pakiet</span>
                    ) : p !== 'free' && (
                      state.requestedPlan === p
                        ? <span className="text-muted-foreground">Prośba wysłana</span>
                        : <Button size="sm" variant="outline" className="h-7 w-full text-xs" onClick={() => requestPlan(p)}>Chcę ten pakiet</Button>
                    )}
                  </div>
                </div>
              )
            })}
            <p className="text-[11px] text-muted-foreground sm:col-span-2 xl:col-span-4">{PRICES_VISIBLE ? 'Płatność online pojawi się wkrótce. Po wybraniu pakietu odezwiemy się z danymi do wpłaty.' : <>Cenę pakietu ustalamy indywidualnie. Wybierz pakiet, a odezwiemy się z propozycją, albo zadzwoń lub napisz na WhatsApp: <a href={PRICING_PHONE_HREF} className="font-medium text-primary hover:underline">{PRICING_PHONE}</a>.</>}</p>
          </div>
        )}
      </CardHeader>
      <CardContent className="flex min-h-0 flex-1 flex-col gap-2 p-3 pt-0">
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto rounded-xl bg-muted/40 p-3">
          {messages.length === 0 && (
            <div className="space-y-2">
              <p className="text-sm text-muted-foreground">Na przykład:</p>
              <div className="flex flex-wrap gap-2">
                {SUGGESTIONS.map(s => (
                  <button key={s} type="button" onClick={() => ask(s)} className="rounded-full border bg-card px-3 py-1.5 text-left text-xs hover:border-primary hover:text-primary">{s}</button>
                ))}
              </div>
            </div>
          )}
          {messages.map((m, i) => (
            <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-3.5 py-2 text-sm ${m.role === 'user' ? 'bg-primary text-primary-foreground' : 'border bg-card'}`}>
                {m.content}
                {m.repeated && <p className="mt-1 text-[10px] opacity-70">To samo pytanie było niedawno: odpowiedź z pamięci, nie zużywa limitu.</p>}
                {m.role === 'assistant' && <SpeakButton id={`m${i}`} text={m.content} className="mt-1 -ml-1 block" />}
              </div>
            </div>
          ))}
          {busy && <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> MiSKA myśli…</div>}
          {queued && (
            <div className="flex justify-end">
              <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl bg-primary/60 px-3.5 py-2 text-sm text-primary-foreground">
                {queued}
                <p className="mt-1 text-[10px] opacity-80">Wyślę, gdy MiSKA skończy odpowiadać</p>
              </div>
            </div>
          )}
          <div ref={endRef} />
        </div>
        <div className="flex shrink-0 items-end gap-2">
          <Textarea
            value={text}
            onChange={e => setText(e.target.value)}
            onKeyDown={e => {
              if (isSendEnter(e)) {
                e.preventDefault()
                ask()
              }
            }}
            rows={2}
            maxLength={1500}
            placeholder={dictation.listening ? 'Słucham… mów po polsku' : 'Napisz pytanie o swój PIT…'}
            className="resize-none"
          />
          {dictation.supported && <MicButton listening={dictation.listening} onClick={dictation.toggle} className="h-11 w-11 rounded-md" />}
          <Button onClick={() => ask()} disabled={busy || !text.trim()} size="icon" className="h-11 w-11 shrink-0"><Send className="h-4 w-4" /></Button>
        </div>
      </CardContent>
    </Card>
  )
}
