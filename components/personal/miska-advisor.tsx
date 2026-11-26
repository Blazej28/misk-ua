'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, Loader2, Send, Sparkles } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Textarea } from '@/components/ui/textarea'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { isSendEnter } from '@/lib/send-on-enter'
import type { PersonalPlan, PlanInfo } from '@/lib/personal/plans'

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
  const endRef = useRef<HTMLDivElement>(null)

  const load = useCallback(async () => {
    const res = await fetch('/api/pit-prywatny/miska', { cache: 'no-store' })
    const json = await res.json().catch(() => null)
    if (json) setState(json)
  }, [])
  useEffect(() => {
    load()
  }, [load])
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages, busy])

  const ask = async (q?: string) => {
    const question = (q ?? text).trim()
    if (!question || busy) return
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
    <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
      <Card className="flex min-h-[520px] flex-col">
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base"><Sparkles className="h-4 w-4 text-primary" /> Zapytaj MiSKĘ o swoje podatki</CardTitle>
          <CardDescription>MiSKA widzi tylko Twoje prywatne zeznania i dokumenty z tego konta, a przepisy sprawdza w oficjalnych źródłach (podatki.gov.pl, interpretacje KIS, ISAP) i podaje linki. Nie ma dostępu do danych żadnej firmy.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-1 flex-col gap-3">
          <div className="flex-1 space-y-3 overflow-y-auto rounded-xl bg-muted/40 p-3">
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
                </div>
              </div>
            ))}
            {busy && <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> MiSKA myśli…</div>}
            <div ref={endRef} />
          </div>
          <div className="flex items-end gap-2">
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
              placeholder="Napisz pytanie o swój PIT…"
              className="resize-none"
            />
            <Button onClick={() => ask()} disabled={busy || !text.trim()} size="icon" className="h-11 w-11 shrink-0"><Send className="h-4 w-4" /></Button>
          </div>
          {state && (
            <p className="text-xs text-muted-foreground">
              Pakiet {info?.name}: zostało {state.remaining} z {state.limit} pytań w tym roku. Powtórzone pytanie nie zużywa limitu.
            </p>
          )}
        </CardContent>
      </Card>

      <div className="space-y-3">
        <p className="text-sm font-semibold">Pakiety na rok rozliczeniowy</p>
        {state && (Object.keys(state.plans) as PersonalPlan[]).map(p => {
          const pl = state.plans[p]
          const current = state.plan === p
          return (
            <Card key={p} className={current ? 'border-primary' : ''}>
              <CardContent className="space-y-2 p-4">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">{pl.name}</span>
                  <span className="text-sm font-semibold">{pl.price ? `${pl.price} zł / rok` : 'bezpłatnie'}</span>
                </div>
                <ul className="space-y-1 text-xs text-muted-foreground">
                  {pl.features.map(f => <li key={f} className="flex gap-1.5"><Check className="mt-0.5 h-3 w-3 shrink-0 text-primary" /> {f}</li>)}
                </ul>
                {current ? (
                  <Badge variant="secondary">Twój pakiet{state.validUntil ? ` do ${state.validUntil}` : ''}</Badge>
                ) : p !== 'free' && (
                  state.requestedPlan === p
                    ? <Badge variant="outline">Prośba wysłana, odezwiemy się</Badge>
                    : <Button size="sm" variant="outline" className="w-full" onClick={() => requestPlan(p)}>Chcę ten pakiet</Button>
                )}
              </CardContent>
            </Card>
          )
        })}
        <p className="text-[11px] text-muted-foreground">Płatność online pojawi się wkrótce. Teraz po wybraniu pakietu odezwiemy się z danymi do wpłaty i włączymy pakiet.</p>
      </div>
    </div>
  )
}
