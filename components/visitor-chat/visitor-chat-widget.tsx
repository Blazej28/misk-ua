'use client'

import { useLanguage } from '@/components/language-provider'

import { Fragment, useEffect, useRef, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { ArrowUp, BookOpen, Check, Loader2, MessageCircle, Moon, PhoneCall, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { isSendEnter } from '@/lib/send-on-enter'
import { useQueuedSend } from '@/lib/use-queued-send'
import { miskaImageSrc, useChristmasSeason } from '@/lib/swieta'

/**
 * Okienko czatu MiSKa dla niezalogowanych gości (logowanie, strona główna, rejestracja).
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
/** MiSK Україна: napisy okienka w uk (domyślnie), ru i en – bez czekania na tłumaczenie z polskiego. */
const W = {
  uk: {
    suggestions: ['Скільки коштує MiSK?', 'Що вміє програма для ФОП?', 'Що вміє AI-асистентка?', 'Як почати?'],
    sendFail: 'Не вдалося надіслати запитання.',
    offline: 'Немає з’єднання. Спробуйте ще раз.',
    nudge: 'Привіт! Я MiSKA. Запитайте мене про програму, можливості або ціни.',
    open: 'Відкрити чат з MiSKA',
    dialog: 'Чат з MiSKA',
    close: 'Закрити чат',
    afterHours: 'Бюро не працює · залиште контакт',
    online: 'AI-асистентка · відповідає одразу',
    hello1: 'Привіт! Я ',
    hello2:
      ', ваша Інтерактивна Супер Бухгалтерка. Відповім на запитання про програму, можливості та ціни. Відповідаю лише на основі інформації про програму й вказую джерело.',
    hours: 'пн–пт 9:00–17:00 (за київським часом)',
    officeWorks: 'Бюро працює ',
    leaveInfo: '. Залиште телефон або e-mail, ми зв’яжемося в найближчий робочий день.',
    leave: 'Залишити контакт',
    source: 'Джерело:',
    leaveAnswer: 'Залиште контакт, бухгалтер відповість',
    queued: 'Надішлю, коли MiSKA закінчить відповідати',
    thanks: 'Дякуємо, ваш контакт отримано!',
    replyNextDay: 'Ми зв’яжемося в найближчий робочий день.',
    replySoon: 'Бухгалтер зв’яжеться якнайшвидше.',
    workHours: 'Години роботи: ',
    back: 'Повернутися до розмови',
    ask: 'Поставте запитання про програму…',
    disabled: 'Чат тимчасово вимкнено',
    send: 'Надіслати',
    noData: 'MiSKA не бачить даних клієнтів.',
    needContact: 'Вкажіть телефон або e-mail',
    needConsent: 'Позначте згоду на контакт',
    sendFail2: 'Не вдалося надіслати',
    leadAfter: 'Зараз неробочий час. Ми передзвонимо або відповімо в найближчий робочий день.',
    leadSoon: 'Бухгалтер передзвонить або відповість якнайшвидше.',
    name: 'Ім’я (необов’язково)',
    phone: 'Телефон',
    help: 'Чим можемо допомогти? (необов’язково)',
    consent: 'Погоджуюся на контакт щодо мого запитання. Дані обробляємо відповідно до ',
    policy: 'політики конфіденційності',
    back2: 'Назад',
    send2: 'Надіслати',
  },
  ru: {
    suggestions: ['Сколько стоит MiSK?', 'Что умеет программа для ФЛП?', 'Что умеет AI-ассистентка?', 'Как начать?'],
    sendFail: 'Не удалось отправить вопрос.',
    offline: 'Нет соединения. Попробуйте ещё раз.',
    nudge: 'Привет! Я MiSKA. Спросите меня о программе, возможностях или ценах.',
    open: 'Открыть чат с MiSKA',
    dialog: 'Чат с MiSKA',
    close: 'Закрыть чат',
    afterHours: 'Бюро не работает · оставьте контакт',
    online: 'AI-ассистентка · отвечает сразу',
    hello1: 'Привет! Я ',
    hello2:
      ', ваша Интерактивная Супер Бухгалтерка. Отвечу на вопросы о программе, возможностях и ценах. Отвечаю только на основе информации о программе и указываю источник.',
    hours: 'пн–пт 9:00–17:00 (по киевскому времени)',
    officeWorks: 'Бюро работает ',
    leaveInfo: '. Оставьте телефон или e-mail, мы свяжемся в ближайший рабочий день.',
    leave: 'Оставить контакт',
    source: 'Источник:',
    leaveAnswer: 'Оставьте контакт, бухгалтер ответит',
    queued: 'Отправлю, когда MiSKA закончит отвечать',
    thanks: 'Спасибо, ваш контакт получен!',
    replyNextDay: 'Мы свяжемся в ближайший рабочий день.',
    replySoon: 'Бухгалтер свяжется как можно скорее.',
    workHours: 'Часы работы: ',
    back: 'Вернуться к разговору',
    ask: 'Задайте вопрос о программе…',
    disabled: 'Чат временно отключён',
    send: 'Отправить',
    noData: 'MiSKA не видит данных клиентов.',
    needContact: 'Укажите телефон или e-mail',
    needConsent: 'Отметьте согласие на контакт',
    sendFail2: 'Не удалось отправить',
    leadAfter: 'Сейчас нерабочее время. Мы перезвоним или ответим в ближайший рабочий день.',
    leadSoon: 'Бухгалтер перезвонит или ответит как можно скорее.',
    name: 'Имя (необязательно)',
    phone: 'Телефон',
    help: 'Чем можем помочь? (необязательно)',
    consent: 'Согласен(-на) на контакт по моему вопросу. Данные обрабатываем согласно ',
    policy: 'политике конфиденциальности',
    back2: 'Назад',
    send2: 'Отправить',
  },
  en: {
    suggestions: [
      'How much does MiSK cost?',
      'What can it do for a FOP?',
      'What can the AI assistant do?',
      'How do I start?',
    ],
    sendFail: 'Could not send the question.',
    offline: 'No connection. Please try again.',
    nudge: 'Hi! I’m MiSKA. Ask me about the app, features or pricing.',
    open: 'Open chat with MiSKA',
    dialog: 'Chat with MiSKA',
    close: 'Close chat',
    afterHours: 'Office closed · leave your contact',
    online: 'AI assistant · answers right away',
    hello1: 'Hi! I’m ',
    hello2:
      ', your Interactive Super Accountant. I answer questions about the app, features and pricing, only from information about the app, and I show my sources.',
    hours: 'Mon–Fri 9:00–17:00 (Kyiv time)',
    officeWorks: 'Office hours: ',
    leaveInfo: '. Leave your phone or e-mail and we’ll get back to you on the next working day.',
    leave: 'Leave contact',
    source: 'Source:',
    leaveAnswer: 'Leave your contact, an accountant will reply',
    queued: 'I’ll send it when MiSKA finishes answering',
    thanks: 'Thank you, we have your contact!',
    replyNextDay: 'We’ll get back to you on the next working day.',
    replySoon: 'An accountant will contact you as soon as possible.',
    workHours: 'Office hours: ',
    back: 'Back to the chat',
    ask: 'Ask a question about the app…',
    disabled: 'Chat is temporarily off',
    send: 'Send',
    noData: 'MiSKA can’t see any client data.',
    needContact: 'Enter a phone or e-mail',
    needConsent: 'Tick the consent to be contacted',
    sendFail2: 'Could not send',
    leadAfter: 'We’re outside office hours. We’ll call or write back on the next working day.',
    leadSoon: 'An accountant will call or write back as soon as possible.',
    name: 'Name (optional)',
    phone: 'Phone',
    help: 'How can we help? (optional)',
    consent: 'I agree to be contacted about my question. We process data according to the ',
    policy: 'privacy policy',
    back2: 'Back',
    send2: 'Send',
  },
} as const

function useW() {
  const { lang } = useLanguage()
  return W[lang === 'ru' || lang === 'en' ? lang : 'uk']
}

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
          {line
            .split(/(\*\*[^*]+\*\*)/g)
            .map((part, j) =>
              part.startsWith('**') && part.endsWith('**') ? (
                <strong key={j}>{part.slice(2, -2)}</strong>
              ) : (
                <Fragment key={j}>{part}</Fragment>
              ),
            )}
        </Fragment>
      ))}
    </>
  )
}

/** nudgeText: dymek zachęty (np. na stronie faktury z linku: reklama programu dla odbiorcy). */
export function VisitorChatWidget({ nudgeText }: { nudgeText?: string } = {}) {
  const xmas = useChristmasSeason()
  const pathname = usePathname()
  const w = useW()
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
      window.sessionStorage.setItem(
        STORE_KEY,
        JSON.stringify({ sessionId, messages: messages.slice(-30), leadSent: view === 'thanks' }),
      )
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
        body: JSON.stringify({
          sessionId,
          page: pageForLog,
          messages: next.map(m => ({ role: m.role, content: m.content })),
        }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok || !d.success) {
        setMessages([
          ...next,
          { role: 'assistant', content: d.error || 'Nie udało się wysłać pytania.', unanswered: true },
        ])
      } else {
        if (typeof d.afterHours === 'boolean') setOfficeHours(!d.afterHours)
        setMessages([...next, { role: 'assistant', content: d.answer, sources: d.sources, unanswered: !d.answered }])
      }
    } catch {
      setError(w.offline)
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
        <div data-no-i18n className="fixed bottom-4 right-4 z-50 flex items-end gap-2 sm:bottom-6 sm:right-6">
          {nudge && messages.length === 0 && (
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="mb-2 hidden max-w-[220px] rounded-2xl rounded-br-sm border bg-card px-3 py-2 text-left text-sm text-card-foreground shadow-lg animate-in fade-in slide-in-from-bottom-2 sm:block"
            >
              {nudgeText ?? w.nudge}
            </button>
          )}
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-label={w.open}
            className="group relative h-16 w-16 rounded-full bg-gradient-to-br from-primary to-emerald-500 p-[3px] shadow-xl shadow-primary/30 transition-transform hover:scale-105"
          >
            <span className="relative block h-full w-full overflow-hidden rounded-full bg-white">
              <Image src={miskaImageSrc('miska-avatar.webp', xmas)} alt="" fill sizes="64px" className="object-cover" />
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
          data-no-i18n
          aria-label={w.dialog}
          className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-background shadow-2xl sm:inset-auto sm:bottom-6 sm:right-6 sm:h-[min(600px,calc(100vh-3rem))] sm:w-[380px] sm:rounded-2xl sm:border"
        >
          {/* nagłówek */}
          <div className="flex items-center gap-3 bg-gradient-to-r from-primary to-emerald-600 px-4 py-3 text-primary-foreground">
            <span className="relative h-10 w-10 shrink-0 overflow-hidden rounded-full bg-white ring-2 ring-white/60">
              <Image src={miskaImageSrc('miska-avatar.webp', xmas)} alt="" fill sizes="40px" className="object-cover" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-semibold leading-tight">MiSKA</p>
              <p className="flex items-center gap-1.5 text-xs text-white/85">
                <span className={cn('h-2 w-2 rounded-full', afterHours ? 'bg-amber-300' : 'bg-lime-300')} />
                {afterHours ? w.afterHours : w.online}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label={w.close}
              className="rounded-full p-1.5 hover:bg-white/15"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto bg-muted/30 px-4 py-4">
            {view === 'chat' && (
              <>
                <div className="flex gap-2">
                  <div className="max-w-[85%] rounded-2xl rounded-tl-sm border bg-card px-3 py-2 text-sm text-card-foreground">
                    {w.hello1}
                    <strong>MiSKA</strong>
                    {w.hello2}
                  </div>
                </div>
                {afterHours && (
                  <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
                    <Moon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>
                      {w.officeWorks}
                      {w.hours}
                      {w.leaveInfo}{' '}
                      <button type="button" onClick={() => setView('lead')} className="font-medium underline">
                        {w.leave}
                      </button>
                    </span>
                  </div>
                )}
                {messages.length === 0 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {w.suggestions.map(s => (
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
                      <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-tr-sm bg-primary px-3 py-2 text-sm text-primary-foreground">
                        {m.content}
                      </div>
                    </div>
                  ) : (
                    <div key={i} className="space-y-1.5">
                      <div className="max-w-[90%] rounded-2xl rounded-tl-sm border bg-card px-3 py-2 text-sm text-card-foreground">
                        <RichText text={m.content} />
                      </div>
                      {m.sources && m.sources.length > 0 && (
                        <div className="flex max-w-[90%] flex-wrap items-center gap-1.5 pl-1 text-[11px] text-muted-foreground">
                          <BookOpen className="h-3 w-3" />
                          <span>{w.source}</span>
                          {m.sources.map(s =>
                            s.url && s.url !== pathname ? (
                              <Link
                                key={s.id}
                                href={s.url}
                                className="rounded-full border border-primary/20 bg-card px-2 py-0.5 text-primary hover:underline"
                              >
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
                          <PhoneCall className="h-3.5 w-3.5" /> {w.leaveAnswer}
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
                      <p className="mt-1 text-[10px] opacity-80">{w.queued}</p>
                    </div>
                  </div>
                )}
                {error && <p className="text-center text-xs text-destructive">{error}</p>}
              </>
            )}

            {view === 'lead' && (
              <LeadForm
                sessionId={sessionId}
                page={pageForLog ?? ''}
                afterHours={afterHours}
                onCancel={() => setView('chat')}
                onSent={() => setView('thanks')}
              />
            )}

            {view === 'thanks' && (
              <div className="flex flex-col items-center gap-3 px-2 py-8 text-center">
                <span className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
                  <Check className="h-6 w-6" />
                </span>
                <p className="font-semibold">{w.thanks}</p>
                <p className="text-sm text-muted-foreground">
                  {afterHours
                    ? 'Odezwiemy się w najbliższy dzień roboczy.'
                    : 'Księgowa odezwie się najszybciej, jak to możliwe.'}{' '}
                  Godziny pracy: {hoursLabel}.
                </p>
                <button
                  type="button"
                  onClick={() => setView('chat')}
                  className="text-sm font-medium text-primary hover:underline"
                >
                  {w.back}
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
                  placeholder={enabled ? w.ask : w.disabled}
                  disabled={!enabled}
                  aria-label="Pytanie do MiSKI"
                  className="max-h-28 min-h-[40px] flex-1 resize-none rounded-xl border bg-muted/40 px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
                <button
                  type="submit"
                  disabled={!input.trim() || sending || !enabled}
                  aria-label={w.send}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground transition-opacity disabled:opacity-40"
                >
                  {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-4 w-4" />}
                </button>
              </form>
              <div className="mt-2 flex items-center justify-between text-[11px] text-muted-foreground">
                <span>{w.noData}</span>
                <button
                  type="button"
                  onClick={() => setView('lead')}
                  className="font-medium text-primary hover:underline"
                >
                  {w.leave}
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
  const w = useW()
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
    if (!phone.trim() && !email.trim()) return setError(w.needContact)
    if (!consent) return setError(w.needConsent)
    setBusy(true)
    try {
      const r = await fetch('/api/visitor-chat/lead', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId, page, name, phone, email, message, consent }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok || !d.success) setError(d.error || w.sendFail2)
      else onSent()
    } catch {
      setError(w.offline)
    } finally {
      setBusy(false)
    }
  }

  const field =
    'w-full rounded-lg border bg-background px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20'

  return (
    <form onSubmit={submit} className="space-y-3 rounded-2xl border bg-card p-4 text-sm text-card-foreground">
      <div>
        <p className="font-semibold">Zostaw kontakt</p>
        <p className="text-xs text-muted-foreground">
          {afterHours
            ? 'Jesteśmy po godzinach pracy. Oddzwonimy lub odpiszemy w najbliższy dzień roboczy.'
            : 'Księgowa oddzwoni lub odpisze najszybciej, jak to możliwe.'}
        </p>
      </div>
      <input
        className={field}
        placeholder={w.name}
        value={name}
        onChange={e => setName(e.target.value)}
        maxLength={120}
        autoComplete="name"
      />
      <input
        className={field}
        placeholder={w.phone}
        value={phone}
        onChange={e => setPhone(e.target.value)}
        maxLength={40}
        inputMode="tel"
        autoComplete="tel"
      />
      <input
        className={field}
        placeholder="E-mail"
        type="email"
        value={email}
        onChange={e => setEmail(e.target.value)}
        maxLength={200}
        autoComplete="email"
      />
      <textarea
        className={cn(field, 'resize-none')}
        rows={3}
        placeholder={w.help}
        value={message}
        onChange={e => setMessage(e.target.value)}
        maxLength={1000}
      />
      <label className="flex items-start gap-2 text-xs text-muted-foreground">
        <input
          type="checkbox"
          checked={consent}
          onChange={e => setConsent(e.target.checked)}
          className="mt-0.5 accent-primary"
        />
        <span>
          {w.consent}
          <Link href="/polityka-prywatnosci" target="_blank" className="text-primary hover:underline">
            {w.policy}
          </Link>
          .
        </span>
      </label>
      {error && <p className="text-xs text-destructive">{error}</p>}
      <div className="flex gap-2">
        <button type="button" onClick={onCancel} className="flex-1 rounded-lg border px-3 py-2 text-sm hover:bg-muted">
          {w.back2}
        </button>
        <button
          type="submit"
          disabled={busy}
          className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground disabled:opacity-60"
        >
          {busy && <Loader2 className="h-4 w-4 animate-spin" />} {w.send2}
        </button>
      </div>
    </form>
  )
}
