'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { AudioLines, FileSignature, Loader2, Paperclip, Send, ShieldCheck, Sparkles, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useApp } from '@/lib/context'
import { isSendEnter } from '@/lib/send-on-enter'
import { useQueuedSend } from '@/lib/use-queued-send'
import { normalizeSearchText } from '@/lib/search-text'
import { inquiryDraftSummary, looksLikeOfferRequest } from '@/lib/invoicing/offers'
import { draftOfferFromInquiry } from '@/components/invoicing/offer-inquiry-dialog'
import { addDocumentFromChatDetailed, CHAT_FILE_ACCEPT, chatFileTarget } from '@/components/si-msk/miska-chat-file'
import { ProjectPackCard, type PackCardState } from '@/components/projects/project-pack-card'
import { analyzePackFiles, type PackSourceRef } from '@/components/projects/project-pack-client'
import { packReply, type PackAnalysis } from '@/lib/projects/file-pack-core'
import { fileQuestionPrompt, isFileQuestion } from '@/lib/si-msk/file-question'
import { useModuleEnabled } from '@/lib/use-company-access'
import { AnswerFeedback } from '@/components/si-msk/answer-feedback'
import { MiskaRichText } from '@/components/si-msk/miska-rich-text'
import {
  MicButton,
  SpeakButton,
  SpeakingInterruptBar,
  useDictation,
  useReadAnswerAloud,
} from '@/components/si-msk/miska-voice'
import { VoiceNoteButton } from '@/components/si-msk/voice-note'
import { InfoTip } from '@/components/personal/info-tip'
import { recentForModel, useMiskaHistory } from '@/components/si-msk/use-miska-history'

interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
  at?: string
  answerId?: string | null
  /** przepisy przytoczone w odpowiedzi (PDF z Dz.U. i treść artykułu) */
  /** Szkic oferty przygotowany z zapytania (link do otwarcia) */
  offerId?: string
  /** „Projekt z maila”: co jest w paczce i wybór (nowy projekt / dopisz / tylko zapisz) */
  pack?: { sources: PackSourceRef[]; analysis: PackAnalysis; state?: PackCardState }
}
interface Status {
  enabled: boolean
  sections: string[]
  remaining: number
  limit: number
  maxQuestionChars: number
}

const SUGGESTIONS = [
  'Що ти вмієш зробити?',
  'Przygotuj ofertę z zapytania klienta',
  'Jak mogę płacić mniej podatków?',
  'Jakie mam najbliższe terminy podatkowe?',
  'Ile faktur jest po terminie płatności?',
  'Jak wystawić fakturę korygującą w KSeF?',
  'Jak wysłać komuś dokument do podpisu?',
]

export default function SiMskPage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const [status, setStatus] = useState<Status | null>(null)
  // rozmowa trzymana 24 h na serwerze: wraca po przeładowaniu, zamknięciu okna i w okienku MiSKI
  const { messages, setMessages, clear } = useMiskaHistory<ChatMessage>(companyId)
  const [input, setInput] = useState('')
  // pytanie z linku (np. alert o zmianie w przepisach: /si-msk?pytanie=…) – wpisane w pole, do wysłania jednym kliknięciem
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get('pytanie')
    if (q) setInput(q.slice(0, 500))
  }, [])
  const [busy, setBusy] = useState(false)
  const [forbidden, setForbidden] = useState<string | null>(null)
  const endRef = useRef<HTMLDivElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  // pytanie dopisane do pliku („jak to zaksięgować?”): po zapisie dokumentu idzie do MiSKi z opisem dokumentu
  const [fileQuestion, setFileQuestion] = useState<string | null>(null)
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
      setMessages([
        ...next,
        {
          role: 'assistant',
          content: inquiryDraftSummary(d).replace(
            /\nSprawdź i popraw.*$/,
            '\nSprawdź ilości i ceny przed wysłaniem klientowi.',
          ),
          offerId: d.id,
        },
      ])
    } catch (e) {
      setMessages([
        ...next,
        { role: 'assistant', content: `Nie udało się przygotować oferty: ${(e as Error).message}` },
      ])
    } finally {
      setBusy(false)
    }
  }

  // winmail.dat / e-mail z dokumentami albo „załóż projekt z tego”: MiSKa opisuje paczkę i pyta, co zrobić (nic nie zapisuje sama)
  const projectPack = async (q: string, f: File) => {
    if (!companyId) return
    const next: ChatMessage[] = [...messages, { role: 'user', content: `📎 ${f.name}${q ? `\n${q}` : ''}` }]
    setMessages(next)
    setInput('')
    setFile(null)
    setBusy(true)
    try {
      const { sources, analysis } = await analyzePackFiles(companyId, [f], q)
      setMessages([...next, { role: 'assistant', content: packReply(analysis), pack: { sources, analysis } }])
    } catch (e) {
      setMessages([...next, { role: 'assistant', content: `Nie udało się otworzyć paczki: ${(e as Error).message}` }])
    } finally {
      setBusy(false)
    }
  }
  const packDone = (i: number, r: { state: PackCardState }) =>
    setMessages(messages.map((m, k) => (k === i && m.pack ? { ...m, pack: { ...m.pack, state: r.state } } : m)))
  /** Plik spinaczem bez prośby o ofertę: dokument firmy w „Moje dokumenty” (jak plik wysłany na WhatsApp). */
  const addDocument = async (q: string, f: File) => {
    if (!companyId) return
    const next: ChatMessage[] = [...messages, { role: 'user', content: `📎 ${f.name}${q ? `\n${q}` : ''}` }]
    setMessages(next)
    setInput('')
    setFile(null)
    setBusy(true)
    try {
      const added = await addDocumentFromChatDetailed(companyId, f, q)
      setMessages([...next, { role: 'assistant', content: added.reply }])
      if (isFileQuestion(q)) setFileQuestion(fileQuestionPrompt(q, added.about))
    } catch (e) {
      setMessages([...next, { role: 'assistant', content: `Не вдалося додати документ: ${(e as Error).message}` }])
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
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

  const { queued, queueIfBusy } = useQueuedSend(busy, text => ask(text))
  const askRef = useRef<(text: string, silent?: boolean) => void>(() => {})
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
    manualStop: true,
  })

  /** silent: pytanie do dokumentu z czatu – dymek z pytaniem już jest (📎 plik + pytanie), więc bez drugiego. */
  const ask = async (text: string, silent = false) => {
    const q = text.trim()
    if (!companyId) return
    if (busy) {
      if (queueIfBusy(q)) setInput('')
      return
    }
    if (!silent && file) {
      const target = chatFileTarget(q, offersOn, file.name)
      return target === 'offer'
        ? prepareOffer(q, file)
        : target === 'project'
          ? projectPack(q, file)
          : addDocument(q, file)
    }
    if (!silent && offersOn && looksLikeOfferRequest(normalizeSearchText(q))) return prepareOffer(q, null)
    if (!q) return
    const next: ChatMessage[] = silent ? messages : [...messages, { role: 'user', content: q }]
    setMessages(next)
    if (!silent) setInput('')
    setBusy(true)
    try {
      const r = await fetch('/api/si-msk/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          companyId,
          messages: (silent ? [...recentForModel(next), { role: 'user' as const, content: q }] : recentForModel(next))
            .slice(-20)
            .map(m => ({ role: m.role, content: m.content })),
        }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || 'MiSKa nie odpowiedziała')
      setMessages([
        ...next,
        {
          role: 'assistant',
          content: d.answer,
          answerId: d.answerId ?? null,
        },
      ])
      setStatus(s => (s ? { ...s, remaining: Math.max(0, s.remaining - 1) } : s))
    } catch (e) {
      toast.error((e as Error).message)
      setMessages(messages)
      if (!silent) setInput(q)
    } finally {
      setBusy(false)
    }
  }

  askRef.current = ask

  useEffect(() => {
    if (busy || !fileQuestion) return
    setFileQuestion(null)
    void askRef.current(fileQuestion, true)
  }, [busy, fileQuestion])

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
            <InfoTip icon="help" label="Co tu widać?">
              Osobista asystentka Twojej firmy: pytania o firmę, podatki, kadry i aplikację.
            </InfoTip>
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            asChild
            variant="outline"
            size="sm"
            title="Записи, надіслані MiSKA (WhatsApp і застосунок): прослуховування, розшифровка, передача бухгалтеру"
          >
            <Link href="/wiadomosci-glosowe">
              <AudioLines className="mr-2 h-4 w-4" />
              Голосові повідомлення
            </Link>
          </Button>
          {messages.length > 0 && (
            <Button variant="outline" size="sm" onClick={clear} title="Czyści rozmowę zapamiętaną na 24 godziny">
              <Trash2 className="mr-2 h-4 w-4" />
              Nowa rozmowa
            </Button>
          )}
        </div>
      </div>

      {status && (
        // Jedna linia zamiast ramki z tekstem; pełny opis zakresu po dotknięciu
        <details className="group rounded-xl border border-border/70 bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          <summary className="flex cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden">
            <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
            <span className="min-w-0 flex-1 truncate">
              Tylko dane Twojej roli · dziś {status.remaining}/{status.limit} pytań
            </span>
            <span className="shrink-0 font-medium text-primary group-open:hidden">Szczegóły</span>
            <span className="hidden shrink-0 font-medium text-primary group-open:inline">Zwiń</span>
          </summary>
          <div className="mt-2 space-y-1 pl-6">
            <p>MiSKA widzi: {status.sections.join(', ').toLowerCase()}.</p>
            <p>
              MiSKA pamięta rozmowę przez 24 godziny (także po zamknięciu okna i w okienku MiSKI); „Nowa rozmowa” ją
              czyści.
            </p>
            <p>
              Nie zmienia danych w aplikacji, poza szkicami ofert, gdy o nie poprosisz. Ważne decyzje podatkowe
              potwierdź z księgową.
            </p>
          </div>
        </details>
      )}

      <Card>
        <CardContent className="space-y-4 py-4">
          {messages.length === 0 ? (
            <div className="py-1 sm:py-4 sm:text-center">
              <p className="mb-2 text-xs font-medium text-muted-foreground sm:mb-3 sm:text-sm">Na przykład:</p>
              <div className="flex flex-wrap gap-2 sm:justify-center">
                {SUGGESTIONS.map(s => (
                  <Button
                    key={s}
                    variant="outline"
                    size="sm"
                    className="h-auto whitespace-normal py-1.5 text-left"
                    onClick={() => ask(s)}
                    disabled={busy || status?.enabled === false}
                  >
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
                    {m.role === 'assistant' ? <MiskaRichText text={m.content} /> : m.content}
                    {m.offerId && (
                      <div className="mt-2">
                        <Button size="sm" asChild>
                          <Link href={`/invoices/offers/${m.offerId}`}>
                            <FileSignature className="mr-1.5 h-4 w-4" /> Otwórz szkic oferty
                          </Link>
                        </Button>
                      </div>
                    )}
                    {m.pack && companyId && (
                      <ProjectPackCard
                        companyId={companyId}
                        sources={m.pack.sources}
                        analysis={m.pack.analysis}
                        state={m.pack.state}
                        onDone={r => packDone(i, r)}
                      />
                    )}
                    {m.role === 'assistant' && m.answerId && <AnswerFeedback answerId={m.answerId} />}
                    {m.role === 'assistant' && <SpeakButton id={`m${i}`} text={m.content} className="mt-1 -ml-1" />}
                  </div>
                </div>
              ))}
              {busy && (
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  MiSKA pracuje…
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
                  <span className="hidden text-xs text-muted-foreground sm:inline">
                    MiSKA przygotuje z niego szkic oferty
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-label="Usuń załącznik"
                    onClick={() => setFile(null)}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              )}
              <SpeakingInterruptBar className="mb-2" />
              <form
                className="flex items-end gap-2"
                onSubmit={e => {
                  e.preventDefault()
                  ask(input)
                }}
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
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    aria-label="Додати файл (документ або запит на пропозицію)"
                    title="Додати файл: документ потрапить у «Мої документи», а з приміткою «przygotuj ofertę» MiSKA підготує чернетку пропозиції"
                    onClick={() => fileRef.current?.click()}
                  >
                    <Paperclip className="h-4 w-4" />
                  </Button>
                </>
                <Textarea
                  value={input}
                  onChange={e => setInput(e.target.value)}
                  placeholder={dictation.listening ? 'Słucham…' : 'Zapytaj MiSKĘ…'}
                  rows={2}
                  maxLength={offersOn ? 20000 : (status?.maxQuestionChars ?? 2000)}
                  onKeyDown={e => {
                    if (isSendEnter(e)) {
                      e.preventDefault()
                      ask(input)
                    }
                  }}
                />
                {/* Jeden przycisk głosowy: nagranie (gdy jest firma), bez firmy – dyktowanie w przeglądarce */}
                {!companyId && dictation.supported && (
                  <MicButton
                    listening={dictation.listening}
                    onClick={dictation.toggle}
                    className="h-9 w-9 rounded-md"
                  />
                )}
                {companyId && (
                  <VoiceNoteButton
                    companyId={companyId}
                    disabled={busy}
                    className="w-9 rounded-md"
                    onVoiceQuestion={markVoiceQuestion}
                    onAsk={text => askRef.current(text)}
                    onDraft={(text, hint) => {
                      setInput(text)
                      if (hint) setMessages([...messages, { role: 'assistant', content: hint }])
                    }}
                    onInfo={(q, a) =>
                      setMessages([...messages, { role: 'user', content: q }, { role: 'assistant', content: a }])
                    }
                  />
                )}
                <Button
                  type="submit"
                  disabled={busy || (!input.trim() && !file) || (!file && status?.remaining === 0)}
                  aria-label="Wyślij pytanie"
                >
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
