'use client'

import { Fragment, useEffect, useRef, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { ArrowUp, BookOpen, Check, Loader2, MessageCircle, Moon, PhoneCall, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { isSendEnter } from '@/lib/send-on-enter'
import { useQueuedSend } from '@/lib/use-queued-send'

/**
 * Okienko czatu MiSKA dla niezalogowanych gości (logowanie, strona główna, rejestracja).
 * Odpowiada tylko z wiedzy o programie i pokazuje źródła; gdy nie zna odpowiedzi
 * albo biuro nie pracuje, proponuje zostawienie telefonu lub e-maila.
 */

interface Source {
  id: string
  title: string
  url: string | null
}
interface Msg {
  role: 'user' | 'assistant'
  content: string
  sources?: Source[]
  unanswered?: boolean
}

const SUGGESTIONS = ['Ile kosztuje MiSKA?', 'Jak działa pobieranie faktur z KSeF?', 'Co potrafi asystentka AI?', 'Jak zacząć?']
const STORE_KEY = 'miska_visitor_chat'

function newSessionId(): string {
  try {
    return crypto.randomUUID()
  } catch {
    return `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
  }
}

/** **pogrubienie** i podział na linie, bez wstawiania HTML. */
function RichText({ text }: { text: string }) {
  return (
    <>
      {text.split('\n').map((line, i) => (
        <Fragment key={i}>
          {i > 0 && <br />}
          {line.split(/(\*\*[^*]+\*\*)/g).map((part, j) =>
            part.startsWith('**') && part.endsWith('**') ? <strong key={j}>{part.slice(2, -2)}</strong> : <Fragment key={j}>{part}</Fragment>,
          )}
        </Fragment>
      ))}
    </>
  )
}

/** nudgeText: dymek zachęty (np. na stronie faktury z linku: reklama programu dla odbiorcy). */
export function VisitorChatWidget({ nudgeText }: { nudgeText?: string } = {}) {
  const pathname = usePathname()
  // Link do faktury zawiera tajny token: do logów czatu zapisujemy tylko, że to strona faktury
  const pageForLog = pathname?.startsWith('/f/') ? '/f' : pathname
  const [open, setOpen] = useState(false)
  const [sessionId, setSessionId] = useState('')
  const [messages, setMessages] = useState<Msg[]>([])
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [officeHours, setOfficeHours] = useState<boolean | null>(null)
  const [hoursLabel, setHoursLabel] = useState('pon.–pt. 8:00–16:00')
  const [enabled, setEnabled] = useState(true)
  const [view, setView] = useState<'chat' | 'lead' | 'thanks'>('chat')
  const [nudge, setNudge] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  // rozmowa przetrwa przejście między stronami w tej samej karcie
  useEffect(() => {
    let sid = ''
    try {
      const saved = JSON.parse(window.sessionStorage.getItem(STORE_KEY) || 'null')
      if (saved?.sessionId) {
        sid = saved.sessionId
        if (Array.isArray(saved.messages)) setMessages(saved.messages.slice(-30))
        if (saved.leadSent) setView('thanks')
      }
    } catch {
      /* brak storage */
    }
    setSessionId(sid || newSessionId())
    const t = window.setTimeout(() => setNudge(true), 6000)
    return () => window.clearTimeout(t)
  }, [])

  useEffect(() => {
    if (!sessionId) return
    try {
      window.sessionStorage.setItem(STORE_KEY, JSON.stringify({ sessionId, messages: messages.slice(-30), leadSent: view === 'thanks' }))
    } catch {
      /* brak storage */
    }
  }, [sessionId, messages, view])

  useEffect(() => {
    if (!open || officeHours !== null) return
    fetch('/api/visitor-chat', { cache: 'no-store' })
      .then(r => r.json())
      .then(d => {
        setOfficeHours(!!d.officeHours)
        if (d.hoursLabel) setHoursLabel(d.hoursLabel)
        setEnabled(d.enabled !== false)
      })
      .catch(() => setOfficeHours(true))
  }, [open, officeHours])

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' })
  }, [messages, sending, view])

  useEffect(() => {
    if (open && view === 'chat') inputRef.current?.focus()
  }, [open, view])

  const { queued, queueIfBusy } = useQueuedSend(sending, t => send(t))

  const send = async (text: string) => {
    const q = text.trim()
    if (!q || !sessionId) return
    if (sending) {
      if (queueIfBusy(q)) setInput('')
      return
    }
    const next: Msg[] = [...messages, { role: 'user', content: q }]
    setMessages(next)
    setInput('')
    setError(null)
    setSending(true)
    try {
      const r = await fetch('/api/visitor-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId, page: pageForLog, messages: next.map(m => ({ role: m.role, content: m.content })) }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok || !d.success) {
        setMessages([...next, { role: 'assistant', content: d.error || 'Nie udało się wysłać pytania.', unanswered: true }])
      } else {
        if (typeof d.afterHours === 'boolean') setOfficeHours(!d.afterHours)
        setMessages([...next, { role: 'assistant', content: d.answer, sources: d.sources, unanswered: !d.answered }])
      }
    } catch {
      setError('Brak połączenia. Spróbuj ponownie.')
      setMessages(messages)
      setInput(q)
    } finally {
      setSending(false)
    }
  }

  const afterHours = officeHours === false

  return (
    <>
      {/* przycisk otwierający */}
      {!open && (
        <div className="fixed bottom-4 right-4 z-50 flex items-end gap-2 sm:bottom-6 sm:right-6">
          {nudge && messages.length === 0 && (
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="mb-2 hidden max-w-[220px] rounded-2xl rounded-br-sm border bg-card px-3 py-2 text-left text-sm text-card-foreground shadow-lg animate-in fade-in slide-in-from-bottom-2 sm:block"
            >
              {nudgeText ?? 'Cześć! Jestem MiSKA. Zapytaj mnie o program, funkcje albo ceny.'}
            </button>
          )}
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-label="Otwórz czat z MiSKĄ"
            className="group relative h-16 w-16 rounded-full bg-gradient-to-br from-primary to-emerald-500 p-[3px] shadow-xl shadow-primary/30 transition-transform hover:scale-105"
          >
            <span className="relative block h-full w-full overflow-hidden rounded-full bg-white">
              <Image src="/images/miska-avatar.webp" alt="" fill sizes="64px" className="object-cover" />
            </span>
            <span className="absolute -right-0.5 -top-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-primary text-primary-foreground ring-2 ring-background">
              <MessageCircle className="h-3 w-3" />
            </span>
          </button>
        </div>
      )}

      {open && (
        <div
          role="dialog"
          aria-label="Czat z MiSKĄ"
          className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-background shadow-2xl sm:inset-auto sm:bottom-6 sm:right-6 sm:h-[min(600px,calc(100vh-3rem))] sm:w-[380px] sm:rounded-2xl sm:border"
        >
          {/* nagłówek */}
          <div className="flex items-center gap-3 bg-gradient-to-r from-primary to-emerald-600 px-4 py-3 text-primary-foreground">
            <span className="relative h-10 w-10 shrink-0 overflow-hidden rounded-full bg-white ring-2 ring-white/60">
              <Image src="/images/miska-avatar.webp" alt="" fill sizes="40px" className="object-cover" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-semibold leading-tight">MiSKA</p>
              <p className="flex items-center gap-1.5 text-xs text-white/85">
                <span className={cn('h-2 w-2 rounded-full', afterHours ? 'bg-amber-300' : 'bg-lime-300')} />
                {afterHours ? 'Biuro po godzinach · zostaw kontakt' : 'Asystentka AI · odpowiada od razu'}
              </p>
            </div>
            <button type="button" onClick={() => setOpen(false)} aria-label="Zamknij czat" className="rounded-full p-1.5 hover:bg-white/15">
              <X className="h-5 w-5" />
            </button>
          </div>

          <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto bg-muted/30 px-4 py-4">
            {view === 'chat' && (
              <>
                <div className="flex gap-2">
                  <div className="max-w-[85%] rounded-2xl rounded-tl-sm border bg-card px-3 py-2 text-sm text-card-foreground">
                    Cześć! Jestem <strong>MiSKA</strong>, Twoja Interaktywna Super Księgowa. Odpowiem na pytania o program, funkcje i pakiety. Odpowiadam tylko na podstawie informacji o programie i podaję, skąd je wzięłam.
                  </div>
                </div>
                {afterHours && (
                  <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
                    <Moon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>
                      Biuro pracuje {hoursLabel}. Zostaw telefon lub e-mail, oddzwonimy w najbliższy dzień roboczy.{' '}
                      <button type="button" onClick={() => setView('lead')} className="font-medium underline">
                        Zostaw kontakt
                      </button>
                    </span>
                  </div>
                )}
                {messages.length === 0 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {SUGGESTIONS.map(s => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => send(s)}
                        disabled={!enabled}
                        className="rounded-full border border-primary/30 bg-card px-3 py-1.5 text-xs text-primary transition-colors hover:bg-primary/10"
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                )}
                {messages.map((m, i) =>
                  m.role === 'user' ? (
                    <div key={i} className="flex justify-end">
                      <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-tr-sm bg-primary px-3 py-2 text-sm text-primary-foreground">{m.content}</div>
                    </div>
                  ) : (
                    <div key={i} className="space-y-1.5">
                      <div className="max-w-[90%] rounded-2xl rounded-tl-sm border bg-card px-3 py-2 text-sm text-card-foreground">
                        <RichText text={m.content} />
                      </div>
                      {m.sources && m.sources.length > 0 && (
                        <div className="flex max-w-[90%] flex-wrap items-center gap-1.5 pl-1 text-[11px] text-muted-foreground">
                          <BookOpen className="h-3 w-3" />
                          <span>Źródło:</span>
                          {m.sources.map(s =>
                            s.url && s.url !== pathname ? (
                              <Link key={s.id} href={s.url} className="rounded-full border border-primary/20 bg-card px-2 py-0.5 text-primary hover:underline">
                                {s.title}
                              </Link>
                            ) : (
                              <span key={s.id} className="rounded-full border bg-card px-2 py-0.5 text-foreground/80">
                                {s.title}
                              </span>
                            ),
                          )}
                        </div>
                      )}
                      {m.unanswered && (
                        <button
                          type="button"
                          onClick={() => setView('lead')}
                          className="ml-1 inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1.5 text-xs font-medium text-primary hover:bg-primary/15"
                        >
                          <PhoneCall className="h-3.5 w-3.5" /> Zostaw kontakt, księgowa odpowie
                        </button>
                      )}
                    </div>
                  ),
                )}
                {sending && (
                  <div className="flex w-fit items-center gap-1 rounded-2xl rounded-tl-sm border bg-card px-3 py-3">
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-primary [animation-delay:-0.3s]" />
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-primary [animation-delay:-0.15s]" />
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-primary" />
                  </div>
                )}
                {queued && (
                  <div className="flex justify-end">
                    <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl bg-primary/60 px-3.5 py-2 text-sm text-primary-foreground">
                      {queued}
                      <p className="mt-1 text-[10px] opacity-80">Wyślę, gdy MiSKA skończy odpowiadać</p>
                    </div>
                  </div>
                )}
                {error && <p className="text-center text-xs text-destructive">{error}</p>}
              </>
            )}

            {view === 'lead' && <LeadForm sessionId={sessionId} page={pageForLog ?? ''} afterHours={afterHours} onCancel={() => setView('chat')} onSent={() => setView('thanks')} />}

            {view === 'thanks' && (
              <div className="flex flex-col items-center gap-3 px-2 py-8 text-center">
                <span className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600">
                  <Check className="h-6 w-6" />
                </span>
                <p className="font-semibold">Dziękujemy, mamy Twój kontakt!</p>
                <p className="text-sm text-muted-foreground">
                  {afterHours ? 'Odezwiemy się w najbliższy dzień roboczy.' : 'Księgowa odezwie się najszybciej, jak to możliwe.'} Godziny pracy: {hoursLabel}.
                </p>
                <button type="button" onClick={() => setView('chat')} className="text-sm font-medium text-primary hover:underline">
                  Wróć do rozmowy
                </button>
              </div>
            )}
          </div>

          {view === 'chat' && (
            <div className="border-t bg-background p-3">
              <form
                onSubmit={e => {
                  e.preventDefault()
                  send(input)
                }}
                className="flex items-end gap-2"
              >
                <textarea
                  ref={inputRef}
                  value={input}
                  onChange={e => setInput(e.target.value.slice(0, 500))}
                  onKeyDown={e => {
                    if (isSendEnter(e)) {
                      e.preventDefault()
                      send(input)
                    }
                  }}
                  rows={1}
                  placeholder={enabled ? 'Zadaj pytanie o program…' : 'Czat jest chwilowo wyłączony'}
                  disabled={!enabled}
                  aria-label="Pytanie do MiSKI"
                  className="max-h-28 min-h-[40px] flex-1 resize-none rounded-xl border bg-muted/40 px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
                <button
                  type="submit"
                  disabled={!input.trim() || sending || !enabled}
                  aria-label="Wyślij"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground transition-opacity disabled:opacity-40"
                >
                  {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-4 w-4" />}
                </button>
              </form>
              <div className="mt-2 flex items-center justify-between text-[11px] text-muted-foreground">
                <span>MiSKA nie widzi danych klientów.</span>
                <button type="button" onClick={() => setView('lead')} className="font-medium text-primary hover:underline">
                  Zostaw kontakt
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </>
  )
}

function LeadForm({
  sessionId,
  page,
  afterHours,
  onCancel,
  onSent,
}: {
  sessionId: string
  page: string
  afterHours: boolean
  onCancel: () => void
  onSent: () => void
}) {
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [message, setMessage] = useState('')
  const [consent, setConsent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!phone.trim() && !email.trim()) return setError('Podaj telefon lub e-mail')
    if (!consent) return setError('Zaznacz zgodę na kontakt')
    setBusy(true)
    try {
      const r = await fetch('/api/visitor-chat/lead', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId, page, name, phone, email, message, consent }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok || !d.success) setError(d.error || 'Nie udało się wysłać')
      else onSent()
    } catch {
      setError('Brak połączenia. Spróbuj ponownie.')
    } finally {
      setBusy(false)
    }
  }

  const field = 'w-full rounded-lg border bg-background px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20'

  return (
    <form onSubmit={submit} className="space-y-3 rounded-2xl border bg-card p-4 text-sm text-card-foreground">
      <div>
        <p className="font-semibold">Zostaw kontakt</p>
        <p className="text-xs text-muted-foreground">
          {afterHours ? 'Jesteśmy po godzinach pracy. Oddzwonimy lub odpiszemy w najbliższy dzień roboczy.' : 'Księgowa oddzwoni lub odpisze najszybciej, jak to możliwe.'}
        </p>
      </div>
      <input className={field} placeholder="Imię (opcjonalnie)" value={name} onChange={e => setName(e.target.value)} maxLength={120} autoComplete="name" />
      <input className={field} placeholder="Telefon" value={phone} onChange={e => setPhone(e.target.value)} maxLength={40} inputMode="tel" autoComplete="tel" />
      <input className={field} placeholder="E-mail" type="email" value={email} onChange={e => setEmail(e.target.value)} maxLength={200} autoComplete="email" />
      <textarea className={cn(field, 'resize-none')} rows={3} placeholder="W czym możemy pomóc? (opcjonalnie)" value={message} onChange={e => setMessage(e.target.value)} maxLength={1000} />
      <label className="flex items-start gap-2 text-xs text-muted-foreground">
        <input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} className="mt-0.5 accent-primary" />
        <span>
          Zgadzam się na kontakt w sprawie mojego pytania. Dane przetwarzamy zgodnie z{' '}
          <Link href="/polityka-prywatnosci" target="_blank" className="text-primary hover:underline">
            polityką prywatności
          </Link>
          .
        </span>
      </label>
      {error && <p className="text-xs text-destructive">{error}</p>}
      <div className="flex gap-2">
        <button type="button" onClick={onCancel} className="flex-1 rounded-lg border px-3 py-2 text-sm hover:bg-muted">
          Wróć
        </button>
        <button type="submit" disabled={busy} className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground disabled:opacity-60">
          {busy && <Loader2 className="h-4 w-4 animate-spin" />} Wyślij
        </button>
      </div>
    </form>
  )
}
