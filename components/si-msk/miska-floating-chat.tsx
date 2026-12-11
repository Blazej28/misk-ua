'use client'

import { useEffect, useRef, useState } from 'react'
import { MISKA_MAIL_COMMAND, miskaPageContext } from '@/lib/si-msk/page-context'
import Image from 'next/image'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { ArrowUp, FileSignature, Loader2, Maximize2, MessageCircle, Paperclip, RotateCcw, ShieldCheck, X } from 'lucide-react'
import { useApp } from '@/lib/context'
import { isSendEnter } from '@/lib/send-on-enter'
import { useQueuedSend } from '@/lib/use-queued-send'
import { normalizeSearchText } from '@/lib/search-text'
import { inquiryDraftSummary, looksLikeOfferRequest } from '@/lib/invoicing/offers'
import { draftOfferFromInquiry } from '@/components/invoicing/offer-inquiry-dialog'
import { addDocumentFromChat, CHAT_FILE_ACCEPT, chatFileTarget } from '@/components/si-msk/miska-chat-file'
import { useModuleEnabled } from '@/lib/use-company-access'
import { AnswerFeedback } from '@/components/si-msk/answer-feedback'
import { MiskaRichText } from '@/components/si-msk/miska-rich-text'
import { SpeakButton, stopSpeaking, useDictation, useReadAnswerAloud } from '@/components/si-msk/miska-voice'
import { VoiceNoteButton } from '@/components/si-msk/voice-note'
import { MiskaHelpBubble } from '@/components/si-msk/miska-help-bubble'
import { recentForModel, useMiskaHistory } from '@/components/si-msk/use-miska-history'
import { cn } from '@/lib/utils'
import { displayCompanyName } from '@/lib/company/display-name'

/**
 * MiSKA jako pływające okienko w aplikacji (ikonka w prawym dolnym rogu, jak na stronie dla gości).
 * Ten sam czat co strona /si-msk: dane firmy w zakresie roli, dzienny limit, oceny odpowiedzi
 * i szkice ofert z zapytań. Nie pokazuje się, gdy rola nie ma dostępu do MiSKI albo moduł jest wyłączony.
 */

interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
  at?: string
  answerId?: string | null
  offerId?: string
  error?: boolean
}
interface Status {
  enabled: boolean
  sections: string[]
  remaining: number
  limit: number
  maxQuestionChars: number
}

const SUGGESTIONS = ['Jakie mam najbliższe terminy podatkowe?', 'Ile faktur jest po terminie płatności?', 'Що ти вмієш зробити?', 'Przygotuj ofertę z zapytania klienta']
/** Strony z własnym czatem MiSKI: tam ikonka byłaby zdublowana. */
const HIDDEN_ON = ['/si-msk', '/prywatne']

export function MiskaFloatingChat() {
  const pathname = usePathname() || ''
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const moduleOn = useModuleEnabled(companyId, 'si_msk')
  const offersOn = useModuleEnabled(companyId, 'offers')
  const [open, setOpen] = useState(false)
  const [status, setStatus] = useState<Status | null>(null)
  const [allowed, setAllowed] = useState(false)
  const [input, setInput] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  // rozmowa trzymana 24 h na serwerze (osobno dla każdej firmy): wraca po zamknięciu okna i przeładowaniu
  const { messages, setMessages, clear, reload } = useMiskaHistory<ChatMessage>(companyId, allowed)
  const askRef = useRef<(text: string) => void>(() => {})
  const { queued, queueIfBusy } = useQueuedSend(busy, text => askRef.current(text))
  const inputValue = useRef(input)
  inputValue.current = input
  const markVoiceQuestion = useReadAnswerAloud(messages, busy)
  const dictation = useDictation({
    getText: () => inputValue.current,
    setText: setInput,
    onDone: text => {
      markVoiceQuestion()
      askRef.current(text)
    },
  })

  // dostęp i limit dla wybranej firmy (403 = rola bez MiSKI → bez ikonki)
  useEffect(() => {
    setAllowed(false)
    setStatus(null)
    if (!companyId || !moduleOn) return
    let cancelled = false
    fetch(`/api/si-msk/chat?companyId=${encodeURIComponent(companyId)}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (cancelled || !d) return
        setStatus(d)
        setAllowed(true)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [companyId, moduleOn])

  // „Zapytaj MiSKĘ” z innego miejsca (np. zaznaczony tekst maila): okno otwiera się z gotowym pytaniem do uzupełnienia
  useEffect(() => {
    const h = (e: Event) => {
      const text = (e as CustomEvent<{ text?: string }>).detail?.text
      if (typeof text !== 'string') return
      setOpen(true)
      setInput(text.slice(0, 4000))
      setTimeout(() => inputRef.current?.focus(), 50)
    }
    window.addEventListener('miska:ask', h)
    return () => window.removeEventListener('miska:ask', h)
  }, [])

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' })
  }, [messages, busy, open])

  useEffect(() => {
    if (!open) return
    inputRef.current?.focus()
    reload()
  }, [open, reload])

  if (!allowed || !companyId || HIDDEN_ON.some(p => pathname === p || pathname.startsWith(`${p}/`))) return null

  const prepareOffer = async (q: string, f: File | null) => {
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
          content: 'Chętnie przygotuję ofertę. Wklej treść zapytania od klienta (np. cały e-mail) albo dodaj załącznik spinaczem: PDF, zdjęcie, Word, Excel. Dobiorę pozycje z Twojego cennika i zapiszę szkic.',
        },
      ])
      return
    }
    setBusy(true)
    try {
      const d = await draftOfferFromInquiry(companyId, q, f)
      setMessages([...next, { role: 'assistant', content: inquiryDraftSummary(d).replace(/\nSprawdź i popraw.*$/, '\nSprawdź ilości i ceny przed wysłaniem klientowi.'), offerId: d.id }])
    } catch (e) {
      setMessages([...next, { role: 'assistant', content: `Nie udało się przygotować oferty: ${(e as Error).message}`, error: true }])
    } finally {
      setBusy(false)
    }
  }

  // Файл скріпкою без прохання про пропозицію: документ фірми (як файл, надісланий у WhatsApp)
  const addDocument = async (q: string, f: File) => {
    const next: ChatMessage[] = [...messages, { role: 'user', content: `📎 ${f.name}${q ? `\n${q}` : ''}` }]
    setMessages(next)
    setInput('')
    setFile(null)
    setBusy(true)
    try {
      setMessages([...next, { role: 'assistant', content: await addDocumentFromChat(companyId, f, q) }])
    } catch (e) {
      setMessages([...next, { role: 'assistant', content: `Не вдалося додати документ: ${(e as Error).message}`, error: true }])
    } finally {
      setBusy(false)
    }
  }

  const ask = async (text: string) => {
    const q = text.trim()
    if (busy) {
      if (queueIfBusy(q)) setInput('')
      return
    }
    if (file) return chatFileTarget(q, offersOn, file.name) === 'offer' ? prepareOffer(q, file) : addDocument(q, file)
    if (offersOn && looksLikeOfferRequest(normalizeSearchText(q))) return prepareOffer(q, null)
    if (!q) return
    const history = recentForModel(messages)
    const next: ChatMessage[] = [...messages, { role: 'user', content: q }]
    setMessages(next)
    setInput('')
    setBusy(true)
    try {
      const r = await fetch('/api/si-msk/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId, page: miskaPageContext(), messages: [...history, { role: 'user', content: q }].slice(-20).map(m => ({ role: m.role, content: m.content })) }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || 'MiSKA nie odpowiedziała')
      setMessages([...next, { role: 'assistant', content: d.answer, answerId: d.answerId ?? null }])
      // polecenie dla otwartego ekranu (Poczta: załączniki → „Co z tym zrobić?”)
      if (d.clientAction?.type === 'mail-attachments') window.dispatchEvent(new CustomEvent(MISKA_MAIL_COMMAND, { detail: { action: d.clientAction.action, attIds: d.clientAction.attIds } }))
      setStatus(s => (s ? { ...s, remaining: Math.max(0, s.remaining - 1) } : s))
    } catch (e) {
      setMessages([...next, { role: 'assistant', content: (e as Error).message, error: true }])
    } finally {
      setBusy(false)
    }
  }

  askRef.current = ask

  const disabled = status?.enabled === false
  const noQuestionsLeft = !file && status?.remaining === 0

  return (
    <div className="print:hidden">
      {!open && <MiskaHelpBubble onStartChat={() => setOpen(true)} />}
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Otwórz czat z MiSKĄ"
          title="Zapytaj MiSKĘ"
          className="fixed bottom-4 right-4 z-40 h-16 w-16 max-md:hidden rounded-full bg-gradient-to-br from-primary to-emerald-500 p-[3px] shadow-xl shadow-primary/30 transition-transform hover:scale-105 sm:bottom-6 sm:right-6"
        >
          <span className="relative block h-full w-full overflow-hidden rounded-full bg-white">
            <Image src="/images/miska-avatar.webp" alt="" fill sizes="64px" className="object-cover" />
          </span>
          <span className="absolute -right-0.5 -top-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-primary text-primary-foreground ring-2 ring-background">
            <MessageCircle className="h-3 w-3" />
          </span>
        </button>
      )}

      {open && (
        <div
          role="dialog"
          aria-label="Czat z MiSKĄ"
          className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-background shadow-2xl sm:inset-auto sm:bottom-4 sm:right-4 sm:h-[min(540px,calc(100dvh-2rem))] sm:w-[340px] sm:rounded-3xl sm:border sm:border-border/60 sm:shadow-[0_20px_50px_-12px_rgba(15,23,42,0.35)] 2xl:bottom-6 2xl:right-6 2xl:h-[min(600px,calc(100dvh-3rem))] 2xl:w-[360px]"
        >
          <div className="flex items-center gap-2.5 bg-gradient-to-r from-primary to-emerald-600 px-3 py-2 text-primary-foreground">
            <span className="relative h-8 w-8 shrink-0 overflow-hidden rounded-full bg-white ring-2 ring-white/50">
              <Image src="/images/miska-avatar.webp" alt="" fill sizes="32px" className="object-cover" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold leading-tight tracking-wide">MiSKA</p>
              <p className="flex items-center gap-1.5 truncate text-[11px] leading-tight text-white/80">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-lime-300" />
                <span className="truncate" title={activeCompany?.name}>{activeCompany?.name ? displayCompanyName(activeCompany.name) : 'Twoja firma'}</span>
              </p>
            </div>
            {messages.length > 0 && (
              <button type="button" onClick={clear} aria-label="Nowa rozmowa" title="Nowa rozmowa" className="rounded-full p-1.5 hover:bg-white/15">
                <RotateCcw className="h-4 w-4" />
              </button>
            )}
            <Link href="/si-msk" onClick={() => setOpen(false)} aria-label="Otwórz MiSKĘ na całym ekranie" title="Na całym ekranie" className="rounded-full p-1.5 hover:bg-white/15">
              <Maximize2 className="h-4 w-4" />
            </Link>
            <button
              type="button"
              onClick={() => {
                dictation.stop()
                stopSpeaking()
                setOpen(false)
              }}
              aria-label="Zamknij czat"
              className="rounded-full p-1.5 hover:bg-white/15"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div ref={scrollRef} className="flex-1 space-y-2.5 overflow-y-auto bg-muted/30 px-3 py-3 text-[13px] leading-relaxed">
            <div className="max-w-[90%] rounded-2xl rounded-tl-md bg-card px-3 py-2 text-card-foreground shadow-sm ring-1 ring-border/60">
              Cześć! Jestem <strong>MiSKA</strong>. Zapytaj mnie o swoją firmę, faktury, podatki, terminy albo o to, jak coś zrobić w programie.
            </div>
            {status && (
              <div className="flex items-start gap-2 rounded-xl bg-card/60 px-2.5 py-1.5 text-[11px] leading-snug text-muted-foreground ring-1 ring-border/50">
                <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                <span>
                  Widzę tylko to, co Twoja rola: {status.sections.join(', ').toLowerCase()}. Pozostało dziś {status.remaining} z {status.limit} pytań. Rozmowę pamiętam przez 24 godziny.
                </span>
              </div>
            )}
            {messages.length === 0 && !disabled && (
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {SUGGESTIONS.filter(s => offersOn || !s.startsWith('Przygotuj ofertę')).map(s => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => ask(s)}
                    disabled={busy || status?.remaining === 0}
                    className="rounded-full border border-primary/25 bg-card px-2.5 py-1 text-left text-[11.5px] leading-snug text-primary transition-colors hover:bg-primary/10 disabled:opacity-50"
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}
            {messages.map((m, i) =>
              m.role === 'user' ? (
                <div key={i} className="flex justify-end">
                  <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-tr-md bg-gradient-to-br from-primary to-primary/85 px-3 py-1.5 text-primary-foreground shadow-sm">{m.content}</div>
                </div>
              ) : (
                <div key={i} className="max-w-[92%]">
                  <div
                    className={cn(
                      'break-words rounded-2xl rounded-tl-md px-3 py-2 shadow-sm ring-1',
                      m.error ? 'bg-destructive/5 text-destructive ring-destructive/30' : 'bg-card text-card-foreground ring-border/60',
                    )}
                  >
                    <MiskaRichText text={m.content} />
                    {m.offerId && (
                      <Link
                        href={`/invoices/offers/${m.offerId}`}
                        onClick={() => setOpen(false)}
                        className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground"
                      >
                        <FileSignature className="h-3.5 w-3.5" /> Otwórz szkic oferty
                      </Link>
                    )}
                    {m.answerId && <AnswerFeedback answerId={m.answerId} />}
                    {!m.error && <SpeakButton id={`m${i}`} text={m.content} className="mt-1 -ml-1" />}
                  </div>
                </div>
              ),
            )}
            {busy && (
              <div className="flex w-fit items-center gap-1 rounded-2xl rounded-tl-md bg-card px-3 py-2.5 shadow-sm ring-1 ring-border/60">
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-primary [animation-delay:-0.3s]" />
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-primary [animation-delay:-0.15s]" />
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-primary" />
              </div>
            )}
            {queued && (
              <div className="flex justify-end">
                <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-tr-md bg-primary/60 px-3 py-1.5 text-primary-foreground">
                  {queued}
                  <p className="mt-1 text-[10px] opacity-80">Wyślę, gdy MiSKA skończy odpowiadać</p>
                </div>
              </div>
            )}
          </div>

          <div className="border-t border-border/60 bg-background px-2.5 pb-2 pt-2.5">
            {disabled ? (
              <p className="rounded-md border border-dashed p-3 text-center text-sm text-muted-foreground">MiSKA nie jest jeszcze włączona dla tej instalacji.</p>
            ) : (
              <>
                {file && (
                  <div className="mb-2 flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs">
                    <Paperclip className="h-3.5 w-3.5 shrink-0" />
                    <span className="min-w-0 flex-1 truncate">{file.name}</span>
                    <button type="button" aria-label="Usuń załącznik" onClick={() => setFile(null)} className="rounded p-0.5 hover:bg-muted">
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
                <form
                  onSubmit={e => {
                    e.preventDefault()
                    ask(input)
                  }}
                  className="flex items-end gap-1.5"
                >
                  <>
                      <input
                        ref={fileRef}
                        type="file"
                        accept={CHAT_FILE_ACCEPT}
                        className="hidden"
                        onChange={e => {
                          setFile(e.target.files?.[0] ?? null)
                          e.target.value = ''
                        }}
                      />
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => fileRef.current?.click()}
                        aria-label="Додати файл (документ або запит на пропозицію)"
                        title="Додати файл: документ потрапить у «Мої документи», а з приміткою «przygotuj ofertę» MiSKA підготує чернетку пропозиції"
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted"
                      >
                        <Paperclip className="h-4 w-4" />
                      </button>
                  </>
                  <textarea
                    ref={inputRef}
                    value={input}
                    onChange={e => setInput(e.target.value)}
                    onKeyDown={e => {
                      if (isSendEnter(e)) {
                        e.preventDefault()
                        ask(input)
                      }
                    }}
                    rows={1}
                    maxLength={offersOn ? 20000 : status?.maxQuestionChars ?? 2000}
                    placeholder={noQuestionsLeft ? 'Limit pytań na dziś wykorzystany' : dictation.listening ? 'Słucham… mów po polsku' : 'Zapytaj MiSKĘ…'}
                    aria-label="Pytanie do MiSKI"
                    className="max-h-24 min-h-[36px] min-w-0 flex-1 resize-none rounded-2xl border border-border/70 bg-muted/40 px-3 py-1.5 text-[13px] leading-relaxed outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                  />
                  <VoiceNoteButton
                    companyId={companyId}
                    disabled={busy || noQuestionsLeft}
                    className="w-9"
                    onVoiceQuestion={markVoiceQuestion}
                    onAsk={text => askRef.current(text)}
                    onDraft={(text, hint) => {
                      setInput(text)
                      if (hint) setMessages([...messages, { role: 'assistant', content: hint }])
                      inputRef.current?.focus()
                    }}
                    onInfo={(q, a) => setMessages([...messages, { role: 'user', content: q }, { role: 'assistant', content: a }])}
                  />
                  <button
                    type="submit"
                    disabled={busy || (!input.trim() && !file) || noQuestionsLeft}
                    aria-label="Wyślij pytanie"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-sm transition-opacity disabled:opacity-40"
                  >
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-4 w-4" />}
                  </button>
                </form>
                <p className="mt-1.5 text-center text-[10px] text-muted-foreground/80">Ważne decyzje podatkowe potwierdź z księgową.</p>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
