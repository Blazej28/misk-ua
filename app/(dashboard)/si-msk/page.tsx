'use client'

import { useEffect, useRef, useState } from 'react'
import { Loader2, Send, ShieldCheck, Sparkles, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useApp } from '@/lib/context'

interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
}
interface Status {
  enabled: boolean
  sections: string[]
  remaining: number
  limit: number
  maxQuestionChars: number
}

const SUGGESTIONS = [
  'Jakie mam najbliższe terminy podatkowe?',
  'Ile faktur jest po terminie płatności?',
  'Jak wystawić fakturę korygującą w KSeF?',
  'Jak wysłać komuś dokument do podpisu?',
]

export default function SiMskPage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const [status, setStatus] = useState<Status | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const endRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setMessages([])
    if (!companyId) return
    fetch(`/api/si-msk/chat?companyId=${encodeURIComponent(companyId)}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => d && setStatus(d))
      .catch(() => {})
  }, [companyId])

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [messages.length, busy])

  const ask = async (text: string) => {
    const q = text.trim()
    if (!q || !companyId || busy) return
    const next: ChatMessage[] = [...messages, { role: 'user', content: q }]
    setMessages(next)
    setInput('')
    setBusy(true)
    try {
      const r = await fetch('/api/si-msk/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId, messages: next.slice(-12) }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || 'SI MSK nie odpowiedziała')
      setMessages([...next, { role: 'assistant', content: d.answer }])
      setStatus(s => (s ? { ...s, remaining: Math.max(0, s.remaining - 1) } : s))
    } catch (e) {
      toast.error((e as Error).message)
      setMessages(messages)
      setInput(q)
    } finally {
      setBusy(false)
    }
  }

  if (!activeCompany) {
    return (
      <div className="flex h-[50vh] items-center justify-center">
        <p className="text-muted-foreground">Wybierz firmę, aby porozmawiać z SI MSK</p>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <Sparkles className="h-6 w-6 text-primary" />
            SI MSK
          </h1>
          <p className="text-muted-foreground">Sztuczna inteligencja Moja Super Księgowa: pytania o firmę, podatki, kadry i aplikację.</p>
        </div>
        {messages.length > 0 && (
          <Button variant="outline" size="sm" onClick={() => setMessages([])}>
            <Trash2 className="mr-2 h-4 w-4" />
            Nowa rozmowa
          </Button>
        )}
      </div>

      {status && (
        <Card className="bg-muted/40">
          <CardContent className="flex gap-3 py-3 text-xs text-muted-foreground">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            <div>
              <div>
                SI MSK widzi tylko to, co Twoja rola: {status.sections.join(', ').toLowerCase()}. Nie zmienia danych w aplikacji.
              </div>
              <div className="mt-0.5">
                Pozostało dziś: {status.remaining} z {status.limit} pytań. Ważne decyzje podatkowe potwierdź z księgową.
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="space-y-4 py-4">
          {messages.length === 0 ? (
            <div className="py-6 text-center">
              <p className="mb-4 text-sm text-muted-foreground">Zadaj pytanie albo wybierz przykład:</p>
              <div className="flex flex-wrap justify-center gap-2">
                {SUGGESTIONS.map(s => (
                  <Button key={s} variant="outline" size="sm" className="h-auto whitespace-normal py-1.5 text-left" onClick={() => ask(s)} disabled={busy || status?.enabled === false}>
                    {s}
                  </Button>
                ))}
              </div>
            </div>
          ) : (
            <div className="max-h-[60vh] space-y-3 overflow-y-auto">
              {messages.map((m, i) => (
                <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                  <div
                    className={`max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-4 py-2.5 text-sm ${
                      m.role === 'user' ? 'bg-primary text-primary-foreground' : 'bg-muted'
                    }`}
                  >
                    {m.content}
                  </div>
                </div>
              ))}
              {busy && (
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  SI MSK pisze…
                </div>
              )}
              <div ref={endRef} />
            </div>
          )}

          {status?.enabled === false ? (
            <p className="rounded-md border border-dashed p-3 text-center text-sm text-muted-foreground">
              SI MSK nie jest jeszcze włączona dla tej instalacji.
            </p>
          ) : (
            <form
              className="flex items-end gap-2"
              onSubmit={e => {
                e.preventDefault()
                ask(input)
              }}
            >
              <Textarea
                value={input}
                onChange={e => setInput(e.target.value)}
                placeholder="Zapytaj SI MSK…"
                rows={2}
                maxLength={status?.maxQuestionChars ?? 2000}
                onKeyDown={e => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    ask(input)
                  }
                }}
              />
              <Button type="submit" disabled={busy || !input.trim() || status?.remaining === 0} aria-label="Wyślij pytanie">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
