'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { FileSignature, Loader2, MessageSquareText, Paperclip, Send, ShieldCheck, Sparkles, ThumbsDown, ThumbsUp, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useApp } from '@/lib/context'
import { isSendEnter } from '@/lib/send-on-enter'
import { normalizeSearchText } from '@/lib/search-text'
import { inquiryDraftSummary, looksLikeOfferRequest } from '@/lib/invoicing/offers'
import { draftOfferFromInquiry } from '@/components/invoicing/offer-inquiry-dialog'
import { useModuleEnabled } from '@/lib/use-company-access'

interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
  answerId?: string | null
  /** Szkic oferty przygotowany z zapytania (link do otwarcia) */
  offerId?: string
}
interface Status {
  enabled: boolean
  sections: string[]
  remaining: number
  limit: number
  maxQuestionChars: number
}

const OFFER_ACCEPT = '.pdf,.jpg,.jpeg,.png,.webp,.docx,.xlsx,.txt,.csv,.eml,.html'

const SUGGESTIONS = [
  'Przygotuj ofertę z zapytania klienta',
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
  const [forbidden, setForbidden] = useState<string | null>(null)
  const endRef = useRef<HTMLDivElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const offersOn = useModuleEnabled(companyId, 'offers')

  /** Oferta z zapytania: załącznik albo „przygotuj ofertę …” z treścią zapytania. Robi to moduł Ofert (bez limitu pytań MiSKI). */
  const prepareOffer = async (q: string, f: File | null) => {
    if (!companyId) return
    const label = f ? `📎 ${f.name}${q ? `\n${q}` : ''}` : q
    const next: ChatMessage[] = [...messages, { role: 'user', content: label }]
    setMessages(next)
    setInput('')
    setFile(null)
    if (!f && q.length < 60) {
      setMessages([
        ...next,
        {
          role: 'assistant',
          content:
            'Chętnie przygotuję ofertę. Wklej treść zapytania od klienta (np. cały e-mail) albo dodaj załącznik spinaczem: PDF, zdjęcie, Word, Excel. Dobiorę pozycje z Twojego cennika i zapiszę szkic.',
        },
      ])
      return
    }
    setBusy(true)
    try {
      const d = await draftOfferFromInquiry(companyId, q, f)
      setMessages([...next, { role: 'assistant', content: inquiryDraftSummary(d).replace(/\nSprawdź i popraw.*$/, '\nSprawdź ilości i ceny przed wysłaniem klientowi.'), offerId: d.id }])
    } catch (e) {
      setMessages([...next, { role: 'assistant', content: `Nie udało się przygotować oferty: ${(e as Error).message}` }])
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    setMessages([])
    setForbidden(null)
    if (!companyId) return
    fetch(`/api/si-msk/chat?companyId=${encodeURIComponent(companyId)}`, { cache: 'no-store' })
      .then(async r => {
        if (r.status === 403) return setForbidden((await r.json().catch(() => ({}))).error || 'Brak dostępu do MiSKI')
        const d = r.ok ? await r.json() : null
        if (d) setStatus(d)
      })
      .catch(() => {})
  }, [companyId])

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [messages.length, busy])

  const ask = async (text: string) => {
    const q = text.trim()
    if (busy || !companyId) return
    if (offersOn && (file || looksLikeOfferRequest(normalizeSearchText(q)))) return prepareOffer(q, file)
    if (!q) return
    const next: ChatMessage[] = [...messages, { role: 'user', content: q }]
    setMessages(next)
    setInput('')
    setBusy(true)
    try {
      const r = await fetch('/api/si-msk/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId, messages: next.slice(-12).map(m => ({ role: m.role, content: m.content })) }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || 'MiSKA nie odpowiedziała')
      setMessages([...next, { role: 'assistant', content: d.answer, answerId: d.answerId ?? null }])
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
        <p className="text-muted-foreground">Wybierz firmę, aby porozmawiać z MiSKĄ</p>
      </div>
    )
  }

  if (forbidden) {
    return (
      <div className="flex h-[50vh] items-center justify-center px-4 text-center">
        <p className="text-muted-foreground">{forbidden}.</p>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <Sparkles className="h-6 w-6 text-primary" />
            MiSKA
          </h1>
          <p className="text-muted-foreground">Osobista asystentka Twojej firmy: pytania o firmę, podatki, kadry i aplikację.</p>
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
                MiSKA widzi tylko to, co Twoja rola: {status.sections.join(', ').toLowerCase()}. Nie zmienia danych w aplikacji, poza szkicami ofert, gdy o nie poprosisz.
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
                    {m.offerId && (
                      <div className="mt-2">
                        <Button size="sm" asChild>
                          <Link href={`/invoices/offers/${m.offerId}`}>
                            <FileSignature className="mr-1.5 h-4 w-4" /> Otwórz szkic oferty
                          </Link>
                        </Button>
                      </div>
                    )}
                    {m.role === 'assistant' && m.answerId && <AnswerFeedback answerId={m.answerId} />}
                  </div>
                </div>
              ))}
              {busy && (
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  MiSKA pracuje…
                </div>
              )}
              <div ref={endRef} />
            </div>
          )}

          {status?.enabled === false ? (
            <p className="rounded-md border border-dashed p-3 text-center text-sm text-muted-foreground">
              MiSKA nie jest jeszcze włączona dla tej instalacji.
            </p>
          ) : (
            <>
            {file && (
              <div className="flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm">
                <Paperclip className="h-4 w-4 shrink-0" />
                <span className="min-w-0 flex-1 truncate">{file.name}</span>
                <span className="hidden text-xs text-muted-foreground sm:inline">MiSKA przygotuje z niego szkic oferty</span>
                <Button type="button" size="sm" variant="ghost" aria-label="Usuń załącznik" onClick={() => setFile(null)}>
                  <X className="h-4 w-4" />
                </Button>
              </div>
            )}
            <form
              className="flex items-end gap-2"
              onSubmit={e => {
                e.preventDefault()
                ask(input)
              }}
            >
              {offersOn && (
                <>
                  <input ref={fileRef} type="file" accept={OFFER_ACCEPT} className="hidden" onChange={e => {
                    setFile(e.target.files?.[0] ?? null)
                    e.target.value = ''
                  }} />
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    aria-label="Dodaj zapytanie ofertowe (plik)"
                    title="Dodaj zapytanie ofertowe: MiSKA przygotuje szkic oferty"
                    onClick={() => fileRef.current?.click()}
                  >
                    <Paperclip className="h-4 w-4" />
                  </Button>
                </>
              )}
              <Textarea
                value={input}
                onChange={e => setInput(e.target.value)}
                placeholder="Zapytaj MiSKĘ…"
                rows={2}
                maxLength={offersOn ? 20000 : status?.maxQuestionChars ?? 2000}
                onKeyDown={e => {
                  if (isSendEnter(e)) {
                    e.preventDefault()
                    ask(input)
                  }
                }}
              />
              <Button type="submit" disabled={busy || (!input.trim() && !file) || (!file && status?.remaining === 0)} aria-label="Wyślij pytanie">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              </Button>
            </form>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

function AnswerFeedback({ answerId }: { answerId: string }) {
  const [rating, setRating] = useState<1 | -1 | null>(null)
  const [open, setOpen] = useState(false)
  const [comment, setComment] = useState('')
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)

  const send = async (patch: { rating?: 1 | -1 | null; comment?: string }) => {
    setBusy(true)
    try {
      const r = await fetch('/api/si-msk/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answerId, ...patch }),
      })
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Nie udało się zapisać oceny')
      return true
    } catch (e) {
      toast.error((e as Error).message)
      return false
    } finally {
      setBusy(false)
    }
  }

  const rate = async (v: 1 | -1) => {
    const next = rating === v ? null : v
    if (await send({ rating: next })) {
      setRating(next)
      if (next === -1) {
        setOpen(true)
        toast.success('Oznaczono jako błędną. Napisz, co było nie tak – to pomoże poprawić MiSKĘ.')
      }
    }
  }

  return (
    <div className="mt-2 border-t border-foreground/10 pt-2 text-xs text-muted-foreground">
      <div className="flex items-center gap-1">
        <span className="mr-1">Czy odpowiedź jest dobra?</span>
        <button
          type="button"
          onClick={() => rate(1)}
          disabled={busy}
          aria-label="Dobra odpowiedź"
          title="Dobra odpowiedź"
          aria-pressed={rating === 1}
          className={`rounded p-1 hover:bg-background ${rating === 1 ? 'text-emerald-600' : ''}`}
        >
          <ThumbsUp className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => rate(-1)}
          disabled={busy}
          aria-label="Błędna odpowiedź"
          title="Błędna odpowiedź"
          aria-pressed={rating === -1}
          className={`rounded p-1 hover:bg-background ${rating === -1 ? 'text-red-600' : ''}`}
        >
          <ThumbsDown className="h-3.5 w-3.5" />
        </button>
        <button type="button" onClick={() => setOpen(o => !o)} className="ml-1 flex items-center gap-1 rounded px-1 py-0.5 hover:bg-background">
          <MessageSquareText className="h-3.5 w-3.5" />
          {saved ? 'Komentarz zapisany' : rating === -1 ? 'Opisz błąd' : 'Komentarz'}
        </button>
      </div>
      {open && (
        <div className="mt-2 flex items-end gap-2">
          <Textarea
            value={comment}
            onChange={e => setComment(e.target.value)}
            rows={2}
            maxLength={2000}
            placeholder="Co było nie tak? Np. zła kwota, zły termin, odpowiedź nie na temat…"
            className="bg-background text-xs"
          />
          <Button
            size="sm"
            disabled={busy || !comment.trim()}
            onClick={async () => {
              if (await send({ comment })) {
                setSaved(true)
                setOpen(false)
                toast.success('Dziękujemy, komentarz trafi do zespołu')
              }
            }}
          >
            Wyślij
          </Button>
        </div>
      )}
    </div>
  )
}
