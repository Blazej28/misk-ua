'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, Loader2, Maximize2, Minimize2, Minus, Paperclip, Send, Trash2, Undo2, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { applyTemplate } from '@/lib/mail/compose-core'
import { MT } from '@/lib/mail/texts'
import { AiMenu, SlotsMenu, TemplatesMenu } from './compose-tools'
import { MicButton, useDictation } from '@/components/si-msk/miska-voice'
import { RecipientField } from './recipient-field'

export interface ComposeFields {
  to: string
  cc: string
  bcc: string
  subject: string
  text: string
}

type Mode = 'normal' | 'min' | 'max'

/** Tyle sekund można jeszcze kliknąć „Cofnij” po „Wyślij”. */
const UNDO_SECONDS = 5

const fileSize = (n: number) =>
  n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`

// ---------- Szkic w przeglądarce ----------

const draftStoreKey = (key: string) => `mail-compose-draft-${key}`

export function clearSavedDraft(key: string | null | undefined) {
  if (!key) return
  try {
    localStorage.removeItem(draftStoreKey(key))
  } catch {
    /* pomijamy */
  }
}

function readSavedDraft(key: string): ComposeFields | null {
  try {
    const v = JSON.parse(localStorage.getItem(draftStoreKey(key)) ?? 'null') as ComposeFields | null
    return v && typeof v.text === 'string' ? v : null
  } catch {
    return null
  }
}

/**
 * Okno „Nowa wiadomość” w Poczcie – pływające w prawym dolnym rogu (jak w Gmailu): można je zwinąć, rozwinąć na
 * pełny ekran i dalej czytać pocztę obok. Odbiorcy jako kafelki z podpowiedziami, szablony, „Napisz z MiSKą”,
 * „Wstaw wolne terminy” z kalendarza, załączniki przeciągane myszką, szkic zapisywany sam, Ctrl+Enter wysyła.
 * Samo wysłanie robi rodzic (onSend) – okno służy skrzynkom IMAP/Microsoft i adresowi kontakt@ firmy MiSK.
 */
/** rozmiar okna „Nowa wiadomość” ustawiony myszką */
const SIZE_KEY = 'mail-compose-size'

export function ComposeWindow({
  title,
  fields,
  onChange,
  from,
  fixedHeader,
  showCc = true,
  initialCcOpen = false,
  maxRecipients,
  quote,
  files,
  onFiles,
  attachDisabledReason,
  notes,
  footerExtra,
  signatureTail = '',
  companyId,
  templatesCompanyId = null,
  userKey,
  autosaveKey,
  busy,
  error,
  onSend,
  onClose,
  onDiscard,
}: {
  title: string
  fields: ComposeFields
  onChange: (p: Partial<ComposeFields>) => void
  /** wiersz „Od”: wybór skrzynki albo stały nadawca */
  from?: ReactNode
  /** stali adresat i temat (np. odpowiedź w skrzynce adresu MiSK) – zamiast pól „Do”, „DW/UDW” i „Temat” */
  fixedHeader?: ReactNode
  showCc?: boolean
  initialCcOpen?: boolean
  maxRecipients?: number
  quote?: string
  /** undefined = bez załączników (np. kontakt@) */
  files?: File[]
  onFiles?: (f: File[]) => void
  attachDisabledReason?: string | null
  notes?: ReactNode
  /** np. wybór stopki */
  footerExtra?: ReactNode
  /** stopka ze skrzynki doklejona na końcu treści – MiSKa jej nie przerabia */
  signatureTail?: string
  companyId: string | null
  /** firma szablonów firmowych (null = poczta prywatna – tylko własne szablony) */
  templatesCompanyId?: string | null
  /** osoba (szkic w przeglądarce osobno dla każdej osoby) */
  userKey: string
  /** klucz szkicu w przeglądarce (null = bez zapisu, np. odpowiedź) */
  autosaveKey?: string | null
  busy: boolean
  error: string | null
  onSend: () => void
  onClose: () => void
  onDiscard: () => void
}) {
  const [mode, setMode] = useState<Mode>('normal')
  /** przesunięcie okna myszką (od prawego dolnego rogu), tylko na komputerze w zwykłym trybie */
  const [shift, setShift] = useState({ x: 0, y: 0 })
  const frameRef = useRef<HTMLDivElement>(null)
  /** rozmiar okna ustawiony myszką (pamiętany w przeglądarce), null = domyślny */
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)
  useEffect(() => {
    try {
      const v = JSON.parse(localStorage.getItem(SIZE_KEY) ?? 'null') as { w?: number; h?: number } | null
      if (v && typeof v.w === 'number' && typeof v.h === 'number') setSize({ w: v.w, h: v.h })
    } catch {
      /* pomijamy */
    }
  }, [])
  const saveSize = (v: { w: number; h: number } | null) => {
    try {
      if (v) localStorage.setItem(SIZE_KEY, JSON.stringify(v))
      else localStorage.removeItem(SIZE_KEY)
    } catch {
      /* pomijamy */
    }
  }
  const resetSize = () => {
    setSize(null)
    saveSize(null)
  }
  const startResize = (e: React.PointerEvent, horiz: boolean, vert: boolean) => {
    const el = frameRef.current?.querySelector('section')
    if (!el || e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    const r = el.getBoundingClientRect()
    const start = { x: e.clientX, y: e.clientY, w: r.width, h: r.height }
    let last = { w: Math.round(r.width), h: Math.round(r.height) }
    const move = (ev: PointerEvent) => {
      last = {
        w: horiz
          ? Math.round(Math.min(window.innerWidth - 16, Math.max(420, start.w - (ev.clientX - start.x))))
          : last.w,
        h: vert
          ? Math.round(Math.min(window.innerHeight - 16, Math.max(340, start.h - (ev.clientY - start.y))))
          : last.h,
      }
      setSize(last)
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      document.body.style.userSelect = ''
      document.body.style.cursor = ''
      saveSize(last)
    }
    document.body.style.userSelect = 'none'
    document.body.style.cursor = horiz && vert ? 'nwse-resize' : horiz ? 'ew-resize' : 'ns-resize'
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
  const startDrag = (e: React.PointerEvent) => {
    if (mode !== 'normal' || e.button !== 0 || window.innerWidth < 768) return
    if ((e.target as HTMLElement).closest('button')) return
    const el = frameRef.current
    if (!el) return
    e.preventDefault()
    const r = el.getBoundingClientRect()
    const start = { x: e.clientX, y: e.clientY, sx: shift.x, sy: shift.y }
    // okno nie może wyjechać poza ekran (pasek tytułu zawsze widoczny)
    const minX = start.sx - r.left
    const maxX = start.sx + (window.innerWidth - r.right)
    const minY = start.sy - r.top
    const maxY = start.sy + (window.innerHeight - r.top - 44)
    const move = (ev: PointerEvent) =>
      setShift({
        x: Math.min(maxX, Math.max(minX, start.sx + ev.clientX - start.x)),
        y: Math.min(maxY, Math.max(minY, start.sy + ev.clientY - start.y)),
      })
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      document.body.style.userSelect = ''
    }
    document.body.style.userSelect = 'none'
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
  const [ccOpen, setCcOpen] = useState(initialCcOpen)
  const [quoteOpen, setQuoteOpen] = useState(false)
  const [warn, setWarn] = useState<'subject' | 'attach' | null>(null)
  const [discardAsk, setDiscardAsk] = useState(false)
  const [drop, setDrop] = useState(false)
  const [undo, setUndo] = useState<{ text: string; subject: string } | null>(null)
  const [saved, setSaved] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const bodyRef = useRef<HTMLTextAreaElement>(null)

  // treść bez stopki ze skrzynki (stopka jest na końcu)
  const tail = signatureTail && fields.text.endsWith(signatureTail) ? signatureTail : ''
  const body = tail ? fields.text.slice(0, -tail.length) : fields.text
  const setBody = (t: string) => onChange({ text: `${t}${tail}` })
  // dyktowanie treści: tekst dopisuje się na końcu (przed stopką)
  const dictation = useDictation({
    getText: () => body,
    setText: setBody,
    onDone: () => undefined,
    manualStop: true,
  })

  // Szkic: przy otwarciu przywracamy niedokończony mail, potem zapisujemy co chwilę
  const restored = useRef(false)
  useEffect(() => {
    if (!autosaveKey || restored.current) return
    restored.current = true
    const s = readSavedDraft(autosaveKey)
    if (s && !fields.to && !fields.subject && !body.trim() && (s.to || s.subject || s.text.trim())) {
      onChange(s)
      if (s.cc || s.bcc) setCcOpen(true)
      toast.info(MT.cwDraftRestored)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autosaveKey])
  useEffect(() => {
    if (!autosaveKey) return
    const empty = !fields.to && !fields.cc && !fields.bcc && !fields.subject && !body.trim()
    const t = setTimeout(() => {
      try {
        if (empty) localStorage.removeItem(draftStoreKey(autosaveKey))
        else {
          localStorage.setItem(draftStoreKey(autosaveKey), JSON.stringify(fields))
          setSaved(true)
        }
      } catch {
        /* pomijamy */
      }
    }, 700)
    setSaved(false)
    return () => clearTimeout(t)
  }, [autosaveKey, fields, body])

  const addFiles = (list: FileList | File[] | null) => {
    if (!onFiles || !files || !list) return
    const arr = Array.from(list)
    if (arr.length) onFiles([...files, ...arr])
  }

  const trySend = (force?: 'subject' | 'attach') => {
    if (busy || countdown !== null) return
    if (!fixedHeader && force !== 'subject' && force !== 'attach' && !fields.subject.trim()) return setWarn('subject')
    const mentions = new RegExp(`\\b${MT.cwAttachHintWord}|\\battach`, 'i').test(body)
    if (force !== 'attach' && files && files.length === 0 && mentions && !notes) return setWarn('attach')
    setWarn(null)
    // „Cofnij wysyłanie”: kilka sekund na zmianę zdania, potem wysyłka
    setCountdown(UNDO_SECONDS)
  }
  const [countdown, setCountdown] = useState<number | null>(null)
  useEffect(() => {
    if (countdown === null) return
    if (countdown <= 0) {
      setCountdown(null)
      onSend()
      return
    }
    const t = setTimeout(() => setCountdown(c => (c === null ? null : c - 1)), 1000)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [countdown])
  const sending = busy || countdown !== null

  // Ctrl+Enter / Cmd+Enter wysyła z każdego pola okna
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault()
      trySend()
    }
    if (e.key === 'Escape' && mode === 'max') {
      e.stopPropagation()
      setMode('normal')
    }
  }

  const frame =
    mode === 'max'
      ? 'fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-0 backdrop-blur-[2px] md:p-8'
      : mode === 'min'
        ? 'fixed bottom-0 right-2 z-50 w-[min(320px,calc(100vw-1rem))] md:right-6'
        : 'fixed inset-0 z-50 md:inset-auto md:bottom-0 md:right-6 md:w-[var(--cw-w)]'
  const panel =
    mode === 'max'
      ? 'h-full w-full max-w-5xl md:rounded-2xl'
      : mode === 'min'
        ? 'rounded-t-xl'
        : 'h-full md:h-[var(--cw-h)] md:rounded-t-2xl'

  return (
    <div
      ref={frameRef}
      className={frame}
      style={
        mode === 'normal'
          ? ({
              '--cw-w': size ? `min(${size.w}px, calc(100vw - 1rem))` : 'min(680px, calc(100vw - 3rem))',
              '--cw-h': size ? `min(${size.h}px, calc(100dvh - 1rem))` : 'min(680px, calc(100dvh - 5rem))',
              ...(shift.x || shift.y ? { transform: `translate(${shift.x}px, ${shift.y}px)` } : {}),
            } as React.CSSProperties)
          : undefined
      }
      onClick={e => mode === 'max' && e.target === e.currentTarget && setMode('normal')}
    >
      {/* Zmiana rozmiaru: lewa krawędź, górna krawędź i lewy górny róg (okno stoi w prawym dolnym rogu) */}
      {mode === 'normal' && (
        <>
          <span
            aria-hidden
            title={MT.cwResizeHint}
            onPointerDown={e => startResize(e, true, false)}
            onDoubleClick={resetSize}
            className="absolute -left-1 bottom-0 top-4 z-[60] hidden w-2 cursor-ew-resize hover:bg-primary/20 md:block"
          />
          <span
            aria-hidden
            title={MT.cwResizeHint}
            onPointerDown={e => startResize(e, false, true)}
            onDoubleClick={resetSize}
            className="absolute -top-1 left-4 right-0 z-[60] hidden h-2 cursor-ns-resize hover:bg-primary/20 md:block"
          />
          <span
            aria-hidden
            title={MT.cwResizeHint}
            onPointerDown={e => startResize(e, true, true)}
            onDoubleClick={resetSize}
            className="absolute -left-1 -top-1 z-[61] hidden h-5 w-5 cursor-nwse-resize rounded-full hover:bg-primary/30 md:block"
          />
        </>
      )}
      <section
        role="dialog"
        aria-label={title}
        onKeyDown={onKeyDown}
        onDragOver={e => {
          if (!onFiles || attachDisabledReason) return
          e.preventDefault()
          setDrop(true)
        }}
        onDragLeave={e => e.currentTarget.contains(e.relatedTarget as Node) || setDrop(false)}
        onDrop={e => {
          if (!onFiles || attachDisabledReason) return
          e.preventDefault()
          setDrop(false)
          addFiles(e.dataTransfer.files)
        }}
        className={`relative flex flex-col overflow-hidden border bg-background shadow-2xl shadow-black/20 ${panel}`}
      >
        {/* Pasek tytułu */}
        <header
          className={`flex h-11 shrink-0 select-none items-center gap-2 bg-muted/60 pl-4 pr-1.5 ${
            mode === 'min' ? 'cursor-pointer' : mode === 'normal' ? 'md:cursor-move' : ''
          }`}
          title={mode === 'normal' ? MT.cwDragHint : undefined}
          onPointerDown={startDrag}
          onDoubleClick={e => {
            if ((e.target as HTMLElement).closest('button')) return
            if (mode === 'normal' && (shift.x || shift.y)) setShift({ x: 0, y: 0 })
          }}
          onClick={() => mode === 'min' && setMode('normal')}
        >
          <span className="min-w-0 flex-1 truncate text-sm font-semibold">
            {mode === 'min' && fields.subject.trim() ? fields.subject : title}
          </span>
          {saved && mode !== 'min' && (
            <span className="hidden text-[11px] text-muted-foreground sm:inline">{MT.cwDraftSaved}</span>
          )}
          <WinBtn
            label={mode === 'min' ? MT.cwRestore : MT.cwMinimize}
            onClick={e => (e.stopPropagation(), setMode(mode === 'min' ? 'normal' : 'min'))}
            className="hidden md:inline-flex"
          >
            {mode === 'min' ? <ChevronDown className="h-4 w-4 rotate-180" /> : <Minus className="h-4 w-4" />}
          </WinBtn>
          <WinBtn
            label={mode === 'max' ? MT.cwUnmaximize : MT.cwMaximize}
            onClick={e => (e.stopPropagation(), setMode(mode === 'max' ? 'normal' : 'max'))}
            className="hidden md:inline-flex"
          >
            {mode === 'max' ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </WinBtn>
          <WinBtn label={MT.cwClose} onClick={e => (e.stopPropagation(), !sending && onClose())}>
            <X className="h-4 w-4" />
          </WinBtn>
        </header>

        {mode !== 'min' && (
          <>
            {from}
            {fixedHeader ?? (
              <>
                <RecipientField
                  label={MT.cwTo}
                  value={fields.to}
                  onChange={v => onChange({ to: v })}
                  companyId={companyId}
                  autoFocus={!fields.to}
                  max={maxRecipients}
                  trailing={
                    showCc && !ccOpen ? (
                      <button
                        type="button"
                        onClick={() => setCcOpen(true)}
                        className="shrink-0 rounded-md px-1.5 pt-1.5 text-[13px] text-muted-foreground hover:text-foreground"
                      >
                        {MT.cwCc} / {MT.cwBcc}
                      </button>
                    ) : null
                  }
                />
                {showCc && ccOpen && (
                  <>
                    <RecipientField
                      label={MT.cwCc}
                      value={fields.cc}
                      onChange={v => onChange({ cc: v })}
                      companyId={companyId}
                    />
                    <RecipientField
                      label={MT.cwBcc}
                      value={fields.bcc}
                      onChange={v => onChange({ bcc: v })}
                      companyId={companyId}
                    />
                  </>
                )}
                <div className="flex min-h-10 items-center border-b px-4">
                  <input
                    value={fields.subject}
                    onChange={e => onChange({ subject: e.target.value })}
                    placeholder={MT.cwSubject}
                    aria-label={MT.cwSubject}
                    className="h-10 w-full bg-transparent text-sm font-medium outline-none placeholder:font-normal placeholder:text-muted-foreground/70"
                  />
                </div>
              </>
            )}

            {/* Treść */}
            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
              <textarea
                ref={bodyRef}
                value={fields.text}
                onChange={e => onChange({ text: e.target.value })}
                autoFocus={!!fields.to}
                placeholder={dictation.listening ? MT.cwDictating : MT.cwBodyPlaceholder}
                className="min-h-[180px] w-full flex-1 resize-none bg-transparent px-4 py-3 caret-primary text-[14px] leading-relaxed outline-none placeholder:text-muted-foreground/70"
                onFocus={e => {
                  // kursor przed stopką, a nie za nią
                  if (tail && e.currentTarget.selectionStart === e.currentTarget.value.length) {
                    const p = e.currentTarget.value.length - tail.length
                    e.currentTarget.setSelectionRange(p, p)
                  }
                }}
              />
              {quote && (
                <div className="px-4 pb-3">
                  <button
                    type="button"
                    onClick={() => setQuoteOpen(v => !v)}
                    className="rounded-md bg-muted px-2 text-sm leading-5 text-muted-foreground hover:bg-muted/70"
                    aria-expanded={quoteOpen}
                  >
                    •••
                  </button>
                  {quoteOpen && (
                    <pre className="mt-2 whitespace-pre-wrap border-l-2 pl-3 font-sans text-xs leading-relaxed text-muted-foreground">
                      {quote}
                    </pre>
                  )}
                </div>
              )}
              {files && files.length > 0 && (
                <div className="flex flex-wrap gap-2 px-4 pb-3">
                  {files.map((f, i) => (
                    <span
                      key={`${f.name}-${i}`}
                      className="inline-flex max-w-full items-center gap-2 rounded-lg border bg-muted/40 py-1.5 pl-2.5 pr-1.5 text-xs"
                    >
                      <Paperclip className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                      <span className="max-w-[220px] truncate font-medium">{f.name}</span>
                      <span className="text-muted-foreground">{fileSize(f.size)}</span>
                      <button
                        type="button"
                        aria-label={MT.cwRemoveRecipient(f.name)}
                        className="rounded p-0.5 text-muted-foreground hover:bg-foreground/10 hover:text-foreground"
                        onClick={() => onFiles?.(files.filter((_, j) => j !== i))}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              {notes && <div className="px-4 pb-3 text-xs text-muted-foreground">{notes}</div>}
            </div>

            {error && (
              <p className="mx-3 mb-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-200">
                {error}
              </p>
            )}
            {warn && (
              <div className="mx-3 mb-2 flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
                <span className="flex-1">{warn === 'subject' ? MT.cwNoSubject : MT.cwAttachForgot}</span>
                <Button size="sm" variant="ghost" className="h-8 rounded-lg" onClick={() => setWarn(null)}>
                  {MT.discard}
                </Button>
                <Button size="sm" className="h-8 rounded-lg" onClick={() => trySend(warn)}>
                  {warn === 'subject' ? MT.cwSendAnyway : MT.send}
                </Button>
              </div>
            )}

            {/* Pasek narzędzi */}
            <footer className="flex shrink-0 flex-wrap items-center gap-1 border-t px-3 py-2">
              {countdown !== null ? (
                <div className="flex h-9 items-center gap-2 rounded-full bg-primary/10 pl-4 pr-1 text-sm text-primary">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {MT.cwSendingIn(countdown)}
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 rounded-full px-3 font-semibold text-primary hover:bg-primary/15"
                    onClick={() => setCountdown(null)}
                    autoFocus
                  >
                    <Undo2 className="mr-1 h-3.5 w-3.5" />
                    {MT.cwUndoSend}
                  </Button>
                </div>
              ) : (
                <Button
                  onClick={() => trySend()}
                  disabled={busy}
                  title={MT.cwSendShortcut}
                  className="h-9 rounded-full px-5 shadow-md shadow-primary/25"
                >
                  {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
                  {busy ? MT.sending : MT.send}
                </Button>
              )}
              <div className="mx-1 h-6 w-px bg-border" />
              {files && (
                <>
                  <input
                    ref={fileRef}
                    type="file"
                    multiple
                    className="hidden"
                    onChange={e => {
                      addFiles(e.target.files)
                      e.target.value = ''
                    }}
                  />
                  <button
                    type="button"
                    disabled={!!attachDisabledReason}
                    title={attachDisabledReason || MT.addAttachment}
                    aria-label={MT.addAttachment}
                    onClick={() => fileRef.current?.click()}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground transition hover:bg-foreground/[0.06] hover:text-foreground disabled:opacity-40"
                  >
                    <Paperclip className="h-4 w-4" />
                  </button>
                </>
              )}
              {dictation.supported && (
                <MicButton
                  listening={dictation.listening}
                  onClick={dictation.toggle}
                  label={MT.cwDictate}
                  activeLabel={MT.cwDictateActive}
                  className="h-9 w-9 rounded-lg border-0"
                />
              )}
              <AiMenu
                companyId={companyId}
                subject={fields.subject}
                text={body}
                quote={quote ?? ''}
                to={fields.to}
                canUndo={!!undo}
                onUndo={() => {
                  if (!undo) return
                  onChange({ text: undo.text, subject: undo.subject })
                  setUndo(null)
                }}
                onResult={r => {
                  setUndo({ text: fields.text, subject: fields.subject })
                  onChange({
                    text: `${r.text}${tail}`,
                    ...(r.subject && !fields.subject.trim() ? { subject: r.subject } : {}),
                  })
                }}
              />
              <TemplatesMenu
                userKey={userKey}
                companyId={templatesCompanyId}
                subject={fields.subject}
                text={body}
                onApply={t => {
                  const r = applyTemplate({ subject: fields.subject, text: body }, t)
                  onChange({ subject: r.subject, text: `${r.text}${tail}` })
                }}
              />
              <SlotsMenu
                onInsert={s => {
                  // wstawiamy w miejscu kursora (albo na końcu treści, przed stopką)
                  const el = bodyRef.current
                  const at = el && document.activeElement === el ? el.selectionStart : body.length
                  const before = fields.text.slice(0, at).replace(/\s*$/, '')
                  const after = fields.text.slice(at)
                  onChange({
                    text: `${before}${before ? '\n\n' : ''}${s}\n${after.startsWith('\n') ? '' : '\n'}${after}`,
                  })
                }}
              />
              {footerExtra}
              <div className="ml-auto flex items-center gap-1">
                {discardAsk ? (
                  <Button
                    size="sm"
                    variant="destructive"
                    className="h-8 rounded-lg"
                    onBlur={() => setDiscardAsk(false)}
                    onClick={onDiscard}
                    autoFocus
                  >
                    {MT.cwDiscardConfirm}
                  </Button>
                ) : (
                  <button
                    type="button"
                    title={MT.cwDiscard}
                    aria-label={MT.cwDiscard}
                    disabled={busy}
                    onClick={() =>
                      fields.to || fields.subject || body.trim() || files?.length ? setDiscardAsk(true) : onDiscard()
                    }
                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground transition hover:bg-foreground/[0.06] hover:text-destructive"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            </footer>

            {drop && (
              <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center rounded-[inherit] border-2 border-dashed border-primary bg-primary/10 text-sm font-medium text-primary">
                {MT.cwDropFiles}
              </div>
            )}
          </>
        )}
      </section>
    </div>
  )
}

function WinBtn({
  label,
  onClick,
  children,
  className = '',
}: {
  label: string
  onClick: (e: React.MouseEvent) => void
  children: ReactNode
  className?: string
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition hover:bg-foreground/[0.08] hover:text-foreground ${className}`}
    >
      {children}
    </button>
  )
}
