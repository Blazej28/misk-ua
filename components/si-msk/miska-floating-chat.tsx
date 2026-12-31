'use client'

import { CALENDAR_CHANGED } from '@/lib/cal-panel/core'
import { MISKA_OPEN_EVENT } from './miska-open-event'
import { useEffect, useRef, useState, type ReactElement } from 'react'
import { createPortal } from 'react-dom'
import { MISKA_MAIL_COMMAND, miskaPageContext, queueMiskaMailDraft } from '@/lib/si-msk/page-context'
import Image from 'next/image'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import {
  ArrowUp,
  Copy,
  FileSignature,
  Keyboard,
  Loader2,
  Maximize2,
  MessageCircle,
  Mic,
  Paperclip,
  PictureInPicture2,
  RotateCcw,
  History,
  ShieldCheck,
  Square,
  Volume2,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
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
import { isAnalysisRequest, setPendingAnalysis } from '@/lib/file-analysis/handoff'
import { FA_CHAT, FA_PATH } from '@/lib/file-analysis/texts'
import { refreshCompanyAccess, useCompanyAccess, useModuleEnabled } from '@/lib/use-company-access'
import { AnswerFeedback } from '@/components/si-msk/answer-feedback'
import { MiskaRichText } from '@/components/si-msk/miska-rich-text'
import {
  SpeakButton,
  SpeakingInterruptBar,
  stopSpeaking,
  useReadAnswerAloud,
  useSpeakingId,
} from '@/components/si-msk/miska-voice'
import { useMiskaScreens } from '@/components/si-msk/use-miska-screens'
import { useMiskaPip } from '@/components/si-msk/miska-pip'
import { useLanguage } from '@/components/language-provider'
import { confirmReply, type MiskaAssistantAction, type MiskaConfirmAction } from '@/lib/si-msk/assistant-actions-core'
import { cancelConfirm, MiskaConfirmCard, runConfirm, type ConfirmState } from '@/components/si-msk/miska-confirm'
import { logClientAction, markLogUndone, MiskaLogPanel, runUndo } from '@/components/si-msk/miska-log'
import { undoForConfirm } from '@/lib/si-msk/action-log-core'
import { AT, CONFIRM_NO, CONFIRM_YES } from '@/lib/si-msk/assistant-actions-texts'
import { goBackInApp } from '@/lib/nav/page-history'
import { currentStep, toggleStep, type GuidePlan } from '@/lib/si-msk/guide-steps-core'
import { isPersonalPath } from '@/components/personal/account-type-switcher'
import { normalizeText } from '@/lib/whatsapp/router'
import { VoiceNoteButton } from '@/components/si-msk/voice-note'
import { PENDING_ASK_KEY } from '@/lib/offline/queue'
import { MiskaHelpBubble } from '@/components/si-msk/miska-help-bubble'
import { recentForModel, useMiskaHistory } from '@/components/si-msk/use-miska-history'
import { cn } from '@/lib/utils'
import { displayCompanyName } from '@/lib/company/display-name'
import { miskaImageSrc, useChristmasSeason } from '@/lib/swieta'

/**
 * MiSKa jako pływające okienko w aplikacji (ikonka w prawym dolnym rogu, jak na stronie dla gości).
 * Ten sam czat co strona /si-msk: dane firmy w zakresie roli, dzienny limit, oceny odpowiedzi
 * i szkice ofert z zapytań. Nie pokazuje się, gdy rola nie ma dostępu do MiSKi albo moduł jest wyłączony.
 */

interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
  at?: string
  answerId?: string | null
  /** przepisy przytoczone w odpowiedzi (PDF z Dz.U. i treść artykułu) */
  offerId?: string
  /** „Projekt z maila”: co jest w paczce i wybór (nowy projekt / dopisz / tylko zapisz) */
  pack?: { sources: PackSourceRef[]; analysis: PackAnalysis; state?: PackCardState }
  error?: boolean
  /** Tekst skopiowany przez MiSKę (przycisk „Kopiuj”, gdy przeglądarka nie pozwoliła skopiować sama) */
  copyText?: string
  /** Zapis / wysyłka czekająca na potwierdzenie (przycisk pod odpowiedzią albo „tak” w rozmowie) */
  confirm?: MiskaConfirmAction
  confirmState?: ConfirmState
  /** Przypomnienie ustawione przez MiSKę (karta z „Cofnij”) */
  reminder?: { id: string; text: string; when: string }
  reminderState?: 'set' | 'cancelled'
  /** Prowadzenie krok po kroku: kroki i odhaczone numery */
  guide?: GuidePlan
  guideDone?: number[]
  /** zmiany zrobione od razu z „Cofnij” (poranny brief, „w porządku”, sugestia) */
  undoables?: { label: string; op: string; arg: string; companyId: string; undone?: boolean }[]
}
interface Status {
  enabled: boolean
  sections: string[]
  remaining: number
  limit: number
  maxQuestionChars: number
}

const SUGGESTIONS = [
  'Jak mogę płacić mniej podatków?',
  'Jakie mam najbliższe terminy podatkowe?',
  'Ile faktur jest po terminie płatności?',
  'Що ти вмієш зробити?',
  'Przygotuj ofertę z zapytania klienta',
]
/** Okno zostaje otwarte po przeładowaniu strony w tej karcie (MiSKa jako asystentka „na wierzchu”). */
const OPEN_KEY = 'miska:open'
/** Tryb MiSKi w tej przeglądarce: 'voice' (domyślnie) albo 'text' (tylko pisanie i czytanie). */
const MODE_KEY = 'miska:mode'
const isPhone = () => typeof window !== 'undefined' && window.matchMedia('(max-width: 639px)').matches
/** Strony z własnym czatem MiSKI: tam ikonka byłaby zdublowana. */
const HIDDEN_ON = ['/si-msk']

export function MiskaFloatingChat() {
  const xmas = useChristmasSeason()
  const pathname = usePathname() || ''
  const { activeCompany, userCompanies, setActiveCompany, viewMode } = useApp()
  const companyId = activeCompany?.id
  const moduleOn = useModuleEnabled(companyId, 'si_msk')
  // Osoba schowała MiSKę u siebie: nie ma ikonki, a okno otwiera się dalej z „Zapytaj MiSKę” i dolnego paska
  const iconHidden = !!useCompanyAccess(companyId)?.hiddenModules?.includes('si_msk')
  const offersOn = useModuleEnabled(companyId, 'offers')
  const router = useRouter()
  const screens = useMiskaScreens()
  const { lang: uiLang } = useLanguage()
  const screensRef = useRef(screens)
  screensRef.current = screens
  const [open, setOpenState] = useState(false)
  const setOpen = (v: boolean) => {
    setOpenState(v)
    try {
      if (v) sessionStorage.setItem(OPEN_KEY, '1')
      else sessionStorage.removeItem(OPEN_KEY)
    } catch {
      /* bez sessionStorage */
    }
  }
  // bez trybu rozmowy (wycofany 12.2026: mikrofon był stale włączony i MiSKa słyszała samą siebie):
  // do MiSKi piszemy albo nagrywamy głosówkę; mikrofon działa tylko w czasie nagrywania głosówki
  const speakingId = useSpeakingId()
  /** etap 10: dziennik działań zamiast listy wiadomości */
  const [logOpen, setLogOpen] = useState(false)
  const [status, setStatus] = useState<Status | null>(null)
  const [allowed, setAllowed] = useState(false)
  const [input, setInput] = useState('')
  const [file, setFile] = useState<File | null>(null)
  // pytanie dopisane do pliku („jak to zaksięgować?”): po zapisie dokumentu idzie do MiSKi z opisem dokumentu
  const [fileQuestion, setFileQuestion] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  // rozmowa trzymana 24 h na serwerze (osobno dla każdej firmy): wraca po zamknięciu okna i przeładowaniu
  const { messages, setMessages, clear, reload } = useMiskaHistory<ChatMessage>(companyId, allowed)
  const messagesRef = useRef(messages)
  messagesRef.current = messages
  const setMessagesRef = useRef(setMessages)
  setMessagesRef.current = setMessages
  const askRef = useRef<(text: string, silent?: boolean) => void>(() => {})
  const { queued, queueIfBusy } = useQueuedSend(busy, text => askRef.current(text))
  const inputValue = useRef(input)
  inputValue.current = input
  const markVoiceQuestion = useReadAnswerAloud(messages, busy)
  // tryb „Tylko tekst”: MiSKa nie mówi i nie słucha (np. w biurze, w tramwaju) – zapamiętany w tej przeglądarce
  const [textOnly, setTextOnlyState] = useState(false)
  useEffect(() => {
    try {
      setTextOnlyState(localStorage.getItem(MODE_KEY) === 'text')
    } catch {
      /* bez localStorage */
    }
  }, [])
  // okno na wierzchu (Chrome, Edge): czat w osobnym oknie nad innymi programami
  const pip = useMiskaPip()
  const closePip = pip.close
  useEffect(() => {
    if (!open) closePip()
  }, [open, closePip])
  const wrapPip = (el: ReactElement) => (pip.container ? createPortal(el, pip.container) : el)

  const setTextOnly = (on: boolean) => {
    if (on) stopSpeaking()
    setTextOnlyState(on)
    try {
      localStorage.setItem(MODE_KEY, on ? 'text' : 'voice')
    } catch {
      /* bez localStorage */
    }
  }

  // przypomnienia, których czas minął: raz w czacie (serwer oznacza je jako widziane)
  useEffect(() => {
    if (!open || !allowed) return
    let off = false
    fetch('/api/si-msk/przypomnienia', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then((d: { due?: { text: string; kind?: string }[] } | null) => {
        if (off || !d?.due?.length) return
        const show = (r: { text: string; kind?: string }) =>
          r.kind === 'brief' ? AT.briefDue(r.text) : r.kind === 'info' ? r.text : AT.reminderDue(r.text)
        setMessagesRef.current([
          ...messagesRef.current,
          ...d.due.map(r => ({ role: 'assistant' as const, content: show(r) })),
        ])
      })
      .catch(() => {})
    return () => {
      off = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, allowed])

  // okno było otwarte przed przeładowaniem strony – otwórz znowu (komputer)
  useEffect(() => {
    try {
      if (sessionStorage.getItem(OPEN_KEY) === '1' && !isPhone()) setOpenState(true)
    } catch {
      /* bez sessionStorage */
    }
  }, [])

  /** Akcje asystentki z odpowiedzi: otwórz ekran, skopiuj, szkic maila w Poczcie. Zwraca tekst do skopiowania (przycisk „Kopiuj”). */
  const runActions = async (
    actions: MiskaAssistantAction[] | undefined,
  ): Promise<{
    copyText?: string
    confirm?: MiskaConfirmAction
    reminder?: ChatMessage['reminder']
    guide?: GuidePlan
    undoables?: ChatMessage['undoables']
  }> => {
    let copyText: string | undefined
    const undoables: NonNullable<ChatMessage['undoables']> = []
    let confirm: MiskaConfirmAction | undefined
    let reminder: ChatMessage['reminder']
    let guide: GuidePlan | undefined
    for (const a of actions ?? []) {
      if (a.type === 'navigate') {
        // na telefonie okno zasłania cały ekran – chowamy je, żeby było widać otwartą stronę
        if (isPhone()) {
          setOpen(false)
        }
        router.push(a.href)
      } else if (a.type === 'back') {
        if (isPhone()) setOpen(false)
        // wspólna historia stron z logo: bez poprzedniej strony programu – strona główna panelu, nigdy poza program
        goBackInApp(router, isPersonalPath(pathname) ? '/prywatne' : viewMode === 'client' ? '/client' : '/')
      } else if (a.type === 'copy') {
        copyText = a.text
        try {
          await navigator.clipboard.writeText(a.text)
          toast.success(AT.copied(a.label))
        } catch {
          toast.info(AT.copyFailed)
        }
      } else if (a.type === 'mail-draft') {
        queueMiskaMailDraft({ to: a.to, subject: a.subject, text: a.text, reply: a.reply })
        if (!(pathname === '/poczta' || pathname.startsWith('/poczta/'))) router.push('/poczta')
        toast.success(AT.mailOpened)
      } else if (a.type === 'confirm') {
        confirm = a
      } else if (a.type === 'switch-company') {
        const c = userCompanies.find(x => String(x.id) === a.companyId)
        if (c) {
          if (String(activeCompany?.id) !== String(c.id)) setActiveCompany(c)
          toast.success(AT.switchedCompany(c.name))
          if (a.href) router.push(a.href)
        } else toast.info(AT.switchFailed)
      } else if (a.type === 'modules-changed') {
        // MiSKa włączyła albo wyłączyła moduł – menu odświeża się od razu
        refreshCompanyAccess(a.companyId)
      } else if (a.type === 'log-undo') {
        const r = await runUndo(a.undo)
        if (r.ok) {
          markLogUndone({ id: a.id })
          toast.success(r.text)
        } else toast.error(r.text)
      } else if (a.type === 'guide') {
        guide = { title: a.title, steps: a.steps }
      } else if (a.type === 'reminder') {
        reminder = { id: a.id, text: a.text, when: a.when }
        // nowe zadanie widać od razu w panelu kalendarza
        window.dispatchEvent(new Event(CALENDAR_CHANGED))
      } else if (a.type === 'undoable') {
        undoables.push({ label: a.label, op: a.op, arg: a.arg, companyId: a.companyId })
      }
    }
    return { copyText, confirm, reminder, guide, ...(undoables.length ? { undoables } : {}) }
  }

  /** „Cofnij” po wykonanej akcji (np. zapłacona → niezapłacona): odwrotna zmiana bez pytania, bo to powrót do stanu sprzed chwili. */
  const undo = async (idx: number) => {
    const m = messagesRef.current[idx]
    const c = m?.confirm
    if (!c || m.confirmState !== 'done' || c.op === 'invoice-email' || c.op === 'calendar-add' || c.op === 'tool-write')
      return
    const r =
      c.op === 'dunning-plan'
        ? await runConfirm({ ...c, plan: c.prev, prev: c.plan })
        : await runConfirm({ ...c, paid: !c.paid })
    const l = messagesRef.current.map((x, i) => (i === idx && r.ok ? { ...x, confirmState: 'undone' as const } : x))
    const done = c.op === 'dunning-plan' ? AT.undoneDunning : AT.undoneText(c.number)
    const back = undoForConfirm(c)
    if (r.ok && back) markLogUndone({ match: back })
    setMessages([...l, { role: 'assistant', content: r.ok ? done : r.text, ...(r.ok ? {} : { error: true }) }])
  }

  /** „Cofnij” przy zmianie zrobionej od razu (brief, „w porządku”, sugestia) */
  const undoChange = async (idx: number, j: number) => {
    const u = messagesRef.current[idx]?.undoables?.[j]
    if (!u || u.undone) return
    const r = await fetch('/api/si-msk/cofnij', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ op: u.op, arg: u.arg, companyId: u.companyId }),
    }).catch(() => null)
    if (!r?.ok)
      return toast.error(
        AT.confirmFailed(r ? ((await r.json().catch(() => ({}))).error ?? `HTTP ${r.status}`) : 'offline'),
      )
    setMessages(
      messagesRef.current.map((x, i) =>
        i === idx ? { ...x, undoables: x.undoables?.map((y, k) => (k === j ? { ...y, undone: true } : y)) } : x,
      ),
    )
    markLogUndone({ match: { kind: 'change', op: u.op, arg: u.arg, companyId: u.companyId } })
    toast.success(AT.undoDone)
  }

  /** „Cofnij” przy przypomnieniu ustawionym przez MiSKę */
  // Prowadzenie krok po kroku: odhaczenie kroku (karta zostaje w rozmowie, okienko jest na każdym ekranie)
  const toggleGuideStep = (idx: number, step: number) => {
    setMessages(
      messagesRef.current.map((x, i) => (i === idx ? { ...x, guideDone: toggleStep(x.guideDone ?? [], step) } : x)),
    )
  }
  const openGuideStep = (href: string) => {
    if (isPhone()) setOpen(false)
    router.push(href)
  }

  const cancelReminder = async (idx: number) => {
    const m = messagesRef.current[idx]
    if (!m?.reminder || m.reminderState === 'cancelled') return
    const r = await fetch(`/api/si-msk/przypomnienia?id=${encodeURIComponent(m.reminder.id)}`, {
      method: 'DELETE',
    }).catch(() => null)
    if (!r?.ok)
      return toast.error(
        AT.confirmFailed(r ? ((await r.json().catch(() => ({}))).error ?? `HTTP ${r.status}`) : 'offline'),
      )
    setMessages(messagesRef.current.map((x, i) => (i === idx ? { ...x, reminderState: 'cancelled' as const } : x)))
    markLogUndone({ match: { kind: 'reminder', id: m.reminder.id } })
    toast.success(AT.reminderCancelled)
  }

  /** Potwierdzenie albo anulowanie akcji z odpowiedzi nr `idx` (przycisk albo „tak” / „nie”). `base` = lista wiadomości, do której dopisać wynik. */
  const decide = async (idx: number, yes: boolean, base?: ChatMessage[]) => {
    const list = base ?? messagesRef.current
    const m = list[idx]
    if (!m?.confirm || (m.confirmState && m.confirmState !== 'pending')) return
    const withState = (l: ChatMessage[], st: ConfirmState) =>
      l.map((x, i) => (i === idx ? { ...x, confirmState: st } : x))
    if (!yes) {
      cancelConfirm(m.confirm)
      setMessages([...withState(list, 'cancelled'), { role: 'assistant', content: AT.confirmCancelled }])
      return
    }
    setMessages(withState(list, 'running'))
    const r = await runConfirm(m.confirm)
    // zapis MiSKi po „Zapisz”: serwer oddaje „Cofnij” (przypomnienie, brief, pamięć…) i sam wpisuje go do dziennika
    const extra = r.ok && r.actions?.length ? await runActions(r.actions) : null
    setMessages([
      ...withState(messagesRef.current, r.ok ? 'done' : 'error'),
      {
        role: 'assistant',
        content: r.text,
        ...(r.ok ? {} : { error: true }),
        ...(extra?.reminder ? { reminder: extra.reminder } : {}),
        ...(extra?.undoables ? { undoables: extra.undoables } : {}),
      },
    ])
    if (r.ok) {
      toast.success(r.text)
      if (m.confirm.op !== 'tool-write') logClientAction(companyId, r.text, undoForConfirm(m.confirm))
    }
  }

  // dostęp i limit dla wybranej firmy (403 = rola bez MiSKi → bez ikonki)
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
    // Notatka z trybu offline („Zapytaj MiSKę”): okno otwiera się z tym tekstem do wysłania
    try {
      const pending = sessionStorage.getItem(PENDING_ASK_KEY)
      if (pending) {
        sessionStorage.removeItem(PENDING_ASK_KEY)
        h(new CustomEvent('miska:ask', { detail: { text: pending } }))
      }
    } catch {
      /* prywatne okno */
    }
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

  // pytanie dopisane do pliku: gdy dokument zapisany (busy = false), MiSKa odpowiada na nie
  useEffect(() => {
    if (busy || !fileQuestion) return
    setFileQuestion(null)
    void askRef.current(fileQuestion, true)
  }, [busy, fileQuestion])

  const hidden = !allowed || !companyId || HIDDEN_ON.some(p => pathname === p || pathname.startsWith(`${p}/`))

  // Telefon: zakładka „MiSKa” w dolnym pasku otwiera to okno nad bieżącym ekranem (zamiast przejścia do /si-msk)
  useEffect(() => {
    if (hidden) return
    const h = (e: Event) => {
      e.preventDefault()
      setOpen(true)
    }
    window.addEventListener(MISKA_OPEN_EVENT, h)
    return () => window.removeEventListener(MISKA_OPEN_EVENT, h)
  }, [hidden])

  if (hidden) return null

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
        { role: 'assistant', content: `Nie udało się przygotować oferty: ${(e as Error).message}`, error: true },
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
      setMessages([
        ...next,
        { role: 'assistant', content: `Nie udało się otworzyć paczki: ${(e as Error).message}`, error: true },
      ])
    } finally {
      setBusy(false)
    }
  }
  const packDone = (i: number, r: { state: PackCardState }) =>
    setMessages(messages.map((m, k) => (k === i && m.pack ? { ...m, pack: { ...m.pack, state: r.state } } : m)))
  // Plik spinaczem bez prośby o ofertę: dokument firmy (jak plik wysłany na WhatsApp)
  const addDocument = async (q: string, f: File) => {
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
      setMessages([
        ...next,
        { role: 'assistant', content: `Не вдалося додати документ: ${(e as Error).message}`, error: true },
      ])
    } finally {
      setBusy(false)
    }
  }

  /** silent: pytanie do dokumentu z czatu – dymek z pytaniem już jest (📎 plik + pytanie), więc bez drugiego. */
  const ask = async (text: string, silent = false) => {
    const q = text.trim()
    if (busy) {
      if (queueIfBusy(q)) setInput('')
      return
    }
    // Arkusz z poleceniem „porównaj / zsumuj / posortuj…” → ekran Analiza plików (plik zostaje w przeglądarce)
    if (!silent && file && isAnalysisRequest(file.name, q)) {
      setPendingAnalysis([file], q)
      setMessages([
        ...messages,
        { role: 'user', content: `📎 ${file.name}\n${q}` },
        { role: 'assistant', content: FA_CHAT.opening },
      ])
      setFile(null)
      setInput('')
      router.push(`${FA_PATH}?z=miska`)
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
    // „tak” / „nie” na czekający przycisk potwierdzenia: bez modelu, od razu wykonuje albo anuluje
    const pendingIdx = messages.findLastIndex(m => m.confirm && (!m.confirmState || m.confirmState === 'pending'))
    if (!silent && pendingIdx >= 0 && pendingIdx === messages.length - 1) {
      const answer = confirmReply(normalizeText(q), CONFIRM_YES, CONFIRM_NO)
      if (answer) {
        setInput('')
        return decide(pendingIdx, answer === 'yes', [...messages, { role: 'user', content: q }])
      }
    }
    const history = recentForModel(messages)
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
          page: miskaPageContext(),
          // sama ścieżka otwartego ekranu – MiSKa wie, o który ekran chodzi w „co tutaj wpisać?”
          path: pathname,
          screens: screensRef.current,
          assistant: true,
          lang: uiLang,
          messages: [...history, { role: 'user', content: q }]
            .slice(-20)
            .map(m => ({ role: m.role, content: m.content })),
        }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || 'MiSKa nie odpowiedziała')
      const { copyText, confirm, reminder, guide, undoables } = await runActions(
        Array.isArray(d.actions) ? d.actions : [],
      )
      setMessages([
        ...next,
        {
          role: 'assistant',
          content: d.answer,
          answerId: d.answerId ?? null,
          ...(copyText ? { copyText } : {}),
          ...(confirm ? { confirm, confirmState: 'pending' as const } : {}),
          ...(reminder ? { reminder, reminderState: 'set' as const } : {}),
          ...(guide ? { guide, guideDone: [] } : {}),
          ...(undoables ? { undoables } : {}),
        },
      ])
      // polecenie dla otwartego ekranu (Poczta: załączniki → „Co z tym zrobić?”)
      if (d.clientAction?.type === 'mail-attachments')
        window.dispatchEvent(
          new CustomEvent(MISKA_MAIL_COMMAND, {
            detail: { action: d.clientAction.action, attIds: d.clientAction.attIds },
          }),
        )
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
      {!open && !iconHidden && <MiskaHelpBubble onStartChat={() => setOpen(true)} />}
      {!open && !iconHidden && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Otwórz czat z MiSKą"
          title="Zapytaj MiSKę"
          data-tour="miska-chat"
          className="fixed bottom-4 right-4 z-40 h-16 w-16 max-md:hidden rounded-full bg-gradient-to-br from-primary to-emerald-500 p-[3px] shadow-xl shadow-primary/30 transition-transform hover:scale-105 sm:bottom-6 sm:right-6"
        >
          <span className="relative block h-full w-full overflow-hidden rounded-full bg-white">
            <Image src={miskaImageSrc('miska-avatar.webp', xmas)} alt="" fill sizes="64px" className="object-cover" />
          </span>
          <span className="absolute -right-0.5 -top-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-primary text-primary-foreground ring-2 ring-background">
            <MessageCircle className="h-3 w-3" />
          </span>
        </button>
      )}

      {open &&
        wrapPip(
          <div
            role="dialog"
            aria-label="Czat z MiSKĄ"
            className={
              pip.active
                ? 'flex h-full w-full flex-col overflow-hidden bg-background'
                : 'fixed inset-0 z-50 flex flex-col overflow-hidden bg-background shadow-2xl sm:inset-auto sm:bottom-4 sm:right-4 sm:h-[min(540px,calc(100dvh-2rem))] sm:w-[340px] sm:rounded-3xl sm:border sm:border-border/60 sm:shadow-[0_20px_50px_-12px_rgba(15,23,42,0.35)] 2xl:bottom-6 2xl:right-6 2xl:h-[min(600px,calc(100dvh-3rem))] 2xl:w-[360px]'
            }
          >
            <div className="flex items-center gap-2.5 bg-gradient-to-r from-primary to-emerald-600 px-3 py-2 text-primary-foreground">
              <span className="relative h-8 w-8 shrink-0 overflow-hidden rounded-full bg-white ring-2 ring-white/50">
                <Image
                  src={miskaImageSrc('miska-avatar.webp', xmas)}
                  alt=""
                  fill
                  sizes="32px"
                  className="object-cover"
                />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold leading-tight tracking-wide">MiSKA</p>
                <p className="flex items-center gap-1.5 truncate text-[11px] leading-tight text-white/80">
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-lime-300" />
                  <span className="truncate" title={activeCompany?.name}>
                    {activeCompany?.name ? displayCompanyName(activeCompany.name) : 'Twoja firma'}
                  </span>
                </p>
              </div>
              {pip.supported && (
                <button
                  type="button"
                  onClick={() => (pip.active ? pip.close() : void pip.open('MiSKa'))}
                  aria-pressed={pip.active}
                  aria-label={pip.active ? AT.pipBack : AT.pipOpen}
                  title={pip.active ? AT.pipBack : AT.pipHint}
                  className={cn(
                    'rounded-full p-1.5 hover:bg-white/15',
                    pip.active && 'bg-white text-primary hover:bg-white/90',
                  )}
                >
                  <PictureInPicture2 className="h-4 w-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setLogOpen(v => !v)}
                aria-pressed={logOpen}
                aria-label={AT.logOpen}
                title={AT.logOpen}
                className={cn(
                  'rounded-full p-1.5 hover:bg-white/15',
                  logOpen && 'bg-white text-primary hover:bg-white/90',
                )}
              >
                <History className="h-4 w-4" />
              </button>
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={clear}
                  aria-label="Nowa rozmowa"
                  title="Nowa rozmowa"
                  className="rounded-full p-1.5 hover:bg-white/15"
                >
                  <RotateCcw className="h-4 w-4" />
                </button>
              )}
              <Link
                href="/si-msk"
                onClick={() => setOpen(false)}
                aria-label="Otwórz MiSKĘ na całym ekranie"
                title="Na całym ekranie"
                className="rounded-full p-1.5 hover:bg-white/15"
              >
                <Maximize2 className="h-4 w-4" />
              </Link>
              <button
                type="button"
                onClick={() => {
                  stopSpeaking()
                  setOpen(false)
                }}
                aria-label="Zamknij czat"
                className="rounded-full p-1.5 hover:bg-white/15"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {logOpen && <MiskaLogPanel onClose={() => setLogOpen(false)} />}
            <div
              ref={scrollRef}
              className={cn(
                'flex-1 space-y-2.5 overflow-y-auto bg-muted/30 px-3 py-3 text-[13px] leading-relaxed',
                logOpen && 'hidden',
              )}
            >
              <div className="max-w-[90%] rounded-2xl rounded-tl-md bg-card px-3 py-2 text-card-foreground shadow-sm ring-1 ring-border/60">
                Cześć! Jestem <strong>MiSKA</strong>. Zapytaj mnie o swoją firmę, faktury, podatki, terminy albo o to,
                jak coś zrobić w programie.
              </div>
              {status && (
                <div className="flex items-start gap-2 rounded-xl bg-card/60 px-2.5 py-1.5 text-[11px] leading-snug text-muted-foreground ring-1 ring-border/50">
                  <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700 dark:text-emerald-400" />
                  <span>
                    Widzę tylko to, co Twoja rola: {status.sections.join(', ').toLowerCase()}. Pozostało dziś{' '}
                    {status.remaining} z {status.limit} pytań. Rozmowę pamiętam przez 24 godziny.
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
                    <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-tr-md bg-gradient-to-br from-primary to-primary/85 px-3 py-1.5 text-primary-foreground shadow-sm">
                      {m.content}
                    </div>
                  </div>
                ) : (
                  <div key={i} className="max-w-[92%]">
                    <div
                      className={cn(
                        'break-words rounded-2xl rounded-tl-md px-3 py-2 shadow-sm ring-1',
                        m.error
                          ? 'bg-destructive/5 text-destructive ring-destructive/30'
                          : 'bg-card text-card-foreground ring-border/60',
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
                      {m.pack && companyId && (
                        <ProjectPackCard
                          companyId={companyId}
                          sources={m.pack.sources}
                          analysis={m.pack.analysis}
                          state={m.pack.state}
                          onDone={r => packDone(i, r)}
                          onNavigate={() => setOpen(false)}
                        />
                      )}
                      {m.answerId && <AnswerFeedback answerId={m.answerId} />}
                      {m.confirm && (
                        <MiskaConfirmCard
                          action={m.confirm}
                          state={m.confirmState ?? 'pending'}
                          onConfirm={() => void decide(i, true)}
                          onCancel={() => void decide(i, false)}
                          onUndo={() => void undo(i)}
                          onOpen={href => router.push(href)}
                        />
                      )}
                      {m.undoables?.map((u, j) => (
                        <div
                          key={j}
                          className="mt-2 flex items-center gap-2 rounded-xl border border-primary/30 bg-primary/5 px-2.5 py-1.5 text-xs"
                        >
                          <span className={cn('min-w-0 flex-1 font-medium', u.undone && 'line-through opacity-60')}>
                            ✓ {u.label}
                          </span>
                          {!u.undone && (
                            <button
                              type="button"
                              onClick={() => void undoChange(i, j)}
                              className="shrink-0 rounded-md border px-2 py-0.5 text-[11px] hover:bg-muted"
                            >
                              {AT.undoButton}
                            </button>
                          )}
                        </div>
                      ))}
                      {m.guide && (
                        <div className="mt-2 rounded-xl border border-primary/30 bg-primary/5 px-2.5 py-2 text-xs">
                          <div className="mb-1.5 flex items-center justify-between gap-2 font-medium">
                            <span>{AT.guideTitle(m.guide.title)}</span>
                            <span className="shrink-0 text-muted-foreground">
                              {AT.guideProgress((m.guideDone ?? []).length, m.guide.steps.length)}
                            </span>
                          </div>
                          <ol className="space-y-1">
                            {m.guide.steps.map((st, j) => {
                              const done = (m.guideDone ?? []).includes(j)
                              const now = currentStep(m.guide!, m.guideDone ?? []) === j
                              return (
                                <li
                                  key={j}
                                  className={cn(
                                    'flex items-start gap-2 rounded-md px-1 py-0.5',
                                    now && 'bg-background ring-1 ring-primary/40',
                                  )}
                                >
                                  <button
                                    type="button"
                                    role="checkbox"
                                    aria-checked={done}
                                    aria-label={`Krok ${j + 1}`}
                                    onClick={() => toggleGuideStep(i, j)}
                                    className={cn(
                                      'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[10px]',
                                      done
                                        ? 'border-primary bg-primary text-primary-foreground'
                                        : 'border-muted-foreground/50',
                                    )}
                                  >
                                    {done ? '✓' : ''}
                                  </button>
                                  <span className={cn('min-w-0 flex-1', done && 'text-muted-foreground line-through')}>
                                    {j + 1}. {st.text}
                                  </span>
                                  {st.href && !done && (
                                    <button
                                      type="button"
                                      onClick={() => openGuideStep(st.href!)}
                                      className="shrink-0 rounded-md border px-2 py-0.5 text-[11px] hover:bg-muted"
                                    >
                                      {AT.guideOpen}
                                    </button>
                                  )}
                                </li>
                              )
                            })}
                          </ol>
                          {currentStep(m.guide, m.guideDone ?? []) === -1 && (
                            <p className="mt-1.5 text-muted-foreground">{AT.guideDone}</p>
                          )}
                        </div>
                      )}
                      {m.reminder && (
                        <div className="mt-2 flex items-center gap-2 rounded-xl border border-primary/30 bg-primary/5 px-2.5 py-1.5 text-xs">
                          <span className="min-w-0 flex-1">
                            <span
                              className={cn(
                                'font-medium',
                                m.reminderState === 'cancelled' && 'line-through opacity-60',
                              )}
                            >
                              ⏰ {AT.reminderSaved(m.reminder.when)}
                            </span>
                            <span className="block truncate text-muted-foreground">{m.reminder.text}</span>
                          </span>
                          {m.reminderState !== 'cancelled' && (
                            <button
                              type="button"
                              onClick={() => void cancelReminder(i)}
                              className="shrink-0 rounded-md border px-2 py-0.5 text-[11px] hover:bg-muted"
                            >
                              {AT.undoButton}
                            </button>
                          )}
                        </div>
                      )}
                      {m.copyText && (
                        <button
                          type="button"
                          onClick={() =>
                            navigator.clipboard
                              .writeText(m.copyText!)
                              .then(() => toast.success(AT.copiedShort))
                              .catch(() => toast.error(AT.copyFailed))
                          }
                          className="mt-1.5 inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-muted"
                        >
                          <Copy className="h-3 w-3" /> {AT.copyButton}
                        </button>
                      )}
                      {!m.error && !textOnly && <SpeakButton id={`m${i}`} text={m.content} className="mt-1 -ml-1" />}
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
                <p className="rounded-md border border-dashed p-3 text-center text-sm text-muted-foreground">
                  MiSKA nie jest jeszcze włączona dla tej instalacji.
                </p>
              ) : (
                <>
                  {file && (
                    <div className="mb-2 flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs">
                      <Paperclip className="h-3.5 w-3.5 shrink-0" />
                      <span className="min-w-0 flex-1 truncate">{file.name}</span>
                      <button
                        type="button"
                        aria-label="Usuń załącznik"
                        onClick={() => setFile(null)}
                        className="rounded p-0.5 hover:bg-muted"
                      >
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
                      maxLength={offersOn ? 20000 : (status?.maxQuestionChars ?? 2000)}
                      placeholder={noQuestionsLeft ? 'Limit pytań na dziś wykorzystany' : 'Zapytaj MiSKę…'}
                      aria-label="Pytanie do MiSKi"
                      className="max-h-24 min-h-[36px] min-w-0 flex-1 resize-none rounded-2xl border border-border/70 bg-muted/40 px-3 py-1.5 text-[13px] leading-relaxed outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                    />
                    {/* głosówka działa w obu trybach; w trybie „Tekst” MiSKa odpowiada tylko tekstem (bez czytania) */}
                    <VoiceNoteButton
                      companyId={companyId}
                      disabled={busy || noQuestionsLeft}
                      className="w-9"
                      onVoiceQuestion={textOnly ? undefined : markVoiceQuestion}
                      onAsk={text => askRef.current(text)}
                      onDraft={(text, hint) => {
                        setInput(text)
                        if (hint) setMessages([...messages, { role: 'assistant', content: hint }])
                        inputRef.current?.focus()
                      }}
                      onInfo={(q, a) =>
                        setMessages([...messages, { role: 'user', content: q }, { role: 'assistant', content: a }])
                      }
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
                  {speakingId ? (
                    // MiSKa czyta odpowiedź na głosówkę: „Przerwij” ucisza ją (mikrofon jest wtedy wyłączony)
                    <SpeakingInterruptBar className="mt-2" />
                  ) : (
                    <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
                      <span className="min-w-0 truncate">Ważne decyzje podatkowe potwierdź z księgową.</span>
                      <span
                        role="group"
                        aria-label={AT.modeHint}
                        title={AT.modeHint}
                        className="flex shrink-0 items-center rounded-full border border-border/70 p-0.5"
                      >
                        <button
                          type="button"
                          aria-pressed={!textOnly}
                          onClick={() => setTextOnly(false)}
                          className={cn(
                            'inline-flex items-center gap-1 rounded-full px-2 py-0.5',
                            !textOnly && 'bg-primary text-primary-foreground',
                          )}
                        >
                          <Volume2 className="h-3 w-3" /> {AT.modeVoice}
                        </button>
                        <button
                          type="button"
                          aria-pressed={textOnly}
                          onClick={() => setTextOnly(true)}
                          className={cn(
                            'inline-flex items-center gap-1 rounded-full px-2 py-0.5',
                            textOnly && 'bg-primary text-primary-foreground',
                          )}
                        >
                          <Keyboard className="h-3 w-3" /> {AT.modeText}
                        </button>
                      </span>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>,
        )}
    </div>
  )
}
