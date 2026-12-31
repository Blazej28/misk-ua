'use client'

import { initialSignature, rememberSignature } from '@/lib/email/signature-choice'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  Ban,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Inbox,
  Loader2,
  Paperclip,
  PenLine,
  RefreshCw,
  Reply,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { IconAction, SenderAvatar } from '@/components/mail/mail-ui'
import { isWideMailView, pickAutoOpen } from '@/components/mail/app/auto-open'
import { splitEmailBody } from '@/lib/email/body-split'
import { MAIL_LOCALE, MT } from '@/lib/mail/texts'
import { ComposeWindow, clearSavedDraft, type ComposeFields } from '@/components/mail/compose/compose-window'
import type { MiskSentItem } from '@/lib/mail/misk-sent'
import { useMiskInbox, type InboxLog, type InboxMessage, type MiskInbox } from './use-misk-inbox'

type Tab = 'open' | 'all' | 'done' | 'sent' | 'spam'

const HANDLED_LABEL: Record<string, string> = {
  cost: 'dodano do kosztów',
  replied: 'odpowiedziano',
  rejected: 'odrzucono',
  done: 'załatwione',
  auto: 'załatwione samo',
  spam: 'spam',
}
const STATUS: Record<string, string> = {
  saved: 'dodano',
  processing: 'odczytuję…',
  no_attachments: 'brak załączników',
  error: 'nie udało się odczytać',
  locked: 'PDF z hasłem',
  spam: 'pliki niepobrane',
}
const COSTABLE = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
const SPREADSHEETS = ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'text/csv', 'text/plain']

const isOpen = (r: InboxLog) => !r.handled_at && r.status !== 'processing'
const fileIcon = (type: string) =>
  type.startsWith('image/')
    ? ImageIcon
    : /sheet|excel|csv|spreadsheet/.test(type)
      ? FileSpreadsheet
      : type === 'application/pdf'
        ? FileText
        : Paperclip
const fileSize = (n: number | null) =>
  !n ? '' : n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`
const money = (v: number, c: string | null | undefined) =>
  `${v.toLocaleString(MAIL_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${!c || c === 'UAH' ? 'грн' : c}`

/** Data na liście: dziś – godzina, w tym roku – „12 gru”, starsze – „12.12.2025”. */
function shortDate(iso: string): string {
  const d = new Date(iso)
  const now = new Date()
  if (d.toDateString() === now.toDateString())
    return d.toLocaleTimeString(MAIL_LOCALE, { hour: '2-digit', minute: '2-digit' })
  if (d.getFullYear() === now.getFullYear())
    return d.toLocaleDateString(MAIL_LOCALE, { day: 'numeric', month: 'short' })
  return d.toLocaleDateString(MAIL_LOCALE)
}
const longDate = (iso: string) => new Date(iso).toLocaleString(MAIL_LOCALE, { dateStyle: 'long', timeStyle: 'short' })

/**
 * Poczta → „Adres MiSK firmy”: lista po lewej (zakładki „Do obróbki / Wszystkie / Załatwione”, wyszukiwarka),
 * treść po prawej z paskiem akcji (Odpowiedz, Załatwione, Odrzuć, Zablokuj nadawcę, Usuń), plikami i odpowiedzią
 * pisaną od razu pod mailem. Na telefonie: najpierw lista, po kliknięciu sam mail ze strzałką „wstecz”.
 */
export function MiskInboxView({
  companyId,
  reloadKey,
  header,
  openEmailId,
  userKey = 'me',
}: {
  companyId: string
  reloadKey: number
  /** osoba – szablony i szkice osobno dla każdej osoby */
  userKey?: string
  /** pasek z adresem i przyciskami („Nowa wiadomość”, „Kopiuj adres”, „Kto ma dostęp”) */
  header: React.ReactNode
  openEmailId?: string | null
}) {
  const box = useMiskInbox(companyId, reloadKey)
  const split = useListWidth()
  const [tab, setTab] = useState<Tab>('open')
  const [q, setQ] = useState('')
  const sent = useSent(companyId, reloadKey, tab === 'sent')
  const [sentSel, setSentSel] = useState<MiskSentItem | null>(null)
  const sentRows = useMemo(() => {
    const f = q.trim().toLowerCase()
    return (sent.list ?? []).filter(r => !f || `${r.to.join(' ')} ${r.subject} ${r.text}`.toLowerCase().includes(f))
  }, [sent.list, q])
  const hasSel = tab === 'sent' ? !!sentSel : !!box.selected
  const [showBlocked, setShowBlocked] = useState(false)
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const toggleCheck = (id: string) =>
    setChecked(c => {
      const n = new Set(c)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })

  useEffect(() => {
    if (openEmailId) box.open(openEmailId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openEmailId])

  const counts = useMemo(() => {
    const l = box.list ?? []
    return { open: l.filter(isOpen).length, all: l.length, done: l.filter(r => !isOpen(r)).length }
  }, [box.list])
  // Pierwsze wejście bez maili do obróbki – od razu „Wszystkie”
  const [tabTouched, setTabTouched] = useState(false)
  useEffect(() => {
    if (!tabTouched && box.list && counts.open === 0 && counts.all > 0) setTab('all')
  }, [box.list, counts.open, counts.all, tabTouched])

  const rows = useMemo(() => {
    const f = q.trim().toLowerCase()
    return (tab === 'spam' ? box.spam : (box.list ?? [])).filter(
      r =>
        (tab === 'all' || tab === 'spam' || (tab === 'open' ? isOpen(r) : !isOpen(r))) &&
        (!f || `${r.from_email ?? ''} ${r.subject ?? ''}`.toLowerCase().includes(f)),
    )
  }, [box.list, box.spam, tab, q])

  // Po wejściu do skrzynki najnowszy mail z listy pokazuje się sam (raz; na telefonie zostaje lista)
  const autoDone = useRef(false)
  useEffect(() => {
    if (openEmailId || box.selected || tabTouched) autoDone.current = true
    // zaraz nastąpi przejście na „Wszystkie” (efekt wyżej)
    if (!box.list || (tab === 'open' && counts.open === 0)) return
    const first = pickAutoOpen(rows, {
      done: autoDone.current,
      searching: !!q.trim(),
      splitView: isWideMailView(),
    })
    if (first) void box.open(first.id, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, box.selected, tabTouched, openEmailId])

  const current = [...(box.list ?? []), ...box.spam].find(r => r.id === box.selected) ?? null
  useEffect(() => setChecked(new Set()), [tab, q])
  const checkedRows = rows.filter(r => checked.has(r.id))
  const bulk = async (action: 'done' | 'rejected') => {
    const ids = checkedRows.filter(isOpen).map(r => r.id)
    if (ids.length) await box.actMany(ids, action)
    setChecked(new Set())
  }

  // Klawiatura: ↑ ↓ – poprzedni / następny mail, Esc – zamknij
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable))
        return
      if (tab === 'sent') {
        if (e.key === 'Escape') setSentSel(null)
        return
      }
      if (e.key === 'Escape' && box.selected) box.close()
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
      const i = rows.findIndex(r => r.id === box.selected)
      const next = rows[e.key === 'ArrowDown' ? i + 1 : Math.max(0, i - 1)]
      if (next && next.id !== box.selected) {
        e.preventDefault()
        box.open(next.id)
      }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [rows, box, tab])

  const tabs: { id: Tab; label: string; n: number }[] = [
    { id: 'open', label: MT.mbTabOpen, n: counts.open },
    { id: 'all', label: MT.mbTabAll, n: counts.all },
    { id: 'done', label: MT.mbTabDone, n: counts.done },
    { id: 'sent', label: MT.mbTabSent, n: 0 },
    { id: 'spam', label: MT.mbTabSpam, n: box.spam.length },
  ]

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {header}
      <div
        ref={split.ref}
        className="flex min-h-0 flex-1 overflow-hidden rounded-2xl border bg-card shadow-sm"
        style={{ '--list-w': `${split.width}px` } as React.CSSProperties}
      >
        {/* Lista */}
        <section
          className={`min-h-0 w-full flex-col md:flex md:w-[var(--list-w)] md:shrink-0 ${hasSel ? 'hidden' : 'flex'}`}
        >
          <div className="space-y-2 border-b p-3">
            {checked.size > 0 ? (
              <div className="flex h-[38px] items-center gap-1.5 rounded-xl bg-primary/10 px-2 text-[13px]">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-primary"
                  checked={checkedRows.length === rows.length}
                  onChange={e => setChecked(e.target.checked ? new Set(rows.map(r => r.id)) : new Set())}
                  aria-label={MT.mbSelectAll}
                />
                <span className="font-medium text-primary">{MT.mbSelected(checkedRows.length)}</span>
                <div className="ml-auto flex items-center gap-1">
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 rounded-lg px-2 text-xs"
                    disabled={!!box.acting || !checkedRows.some(isOpen)}
                    onClick={() => bulk('done')}
                  >
                    {box.acting === 'done' ? (
                      <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Check className="mr-1 h-3.5 w-3.5" />
                    )}
                    Załatwione
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 rounded-lg px-2 text-xs"
                    disabled={!!box.acting || !checkedRows.some(isOpen)}
                    onClick={() => bulk('rejected')}
                  >
                    <X className="mr-1 h-3.5 w-3.5" />
                    Odrzuć
                  </Button>
                  <IconAction label={MT.mbUncheck} onClick={() => setChecked(new Set())}>
                    <X className="h-4 w-4" />
                  </IconAction>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap gap-0.5 rounded-xl bg-muted/60 p-1" role="tablist">
                {tabs.map(t => (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={tab === t.id}
                    onClick={() => (setTab(t.id), setTabTouched(true))}
                    className={`flex flex-auto items-center justify-center gap-1 whitespace-nowrap rounded-lg px-1 py-1.5 text-[13px] font-medium transition ${
                      tab === t.id
                        ? 'bg-background text-foreground shadow-sm'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {t.label}
                    {t.n > 0 && (
                      <span
                        className={`rounded-full px-1.5 text-[11px] leading-4 ${
                          t.id === 'open' ? 'bg-red-500 text-white' : 'bg-foreground/10 text-muted-foreground'
                        }`}
                      >
                        {t.n}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={q}
                onChange={e => setQ(e.target.value)}
                placeholder={MT.mbSearch}
                className="h-9 rounded-lg pl-8"
              />
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {tab === 'sent' ? (
              sent.list === null ? (
                <div className="flex justify-center p-8">
                  <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                </div>
              ) : sentRows.length === 0 ? (
                <div className="flex flex-col items-center gap-2 px-6 py-12 text-center text-sm text-muted-foreground">
                  <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-muted">
                    <Send className="h-6 w-6" />
                  </span>
                  {q ? MT.mbEmptySearch : MT.mbEmptySent}
                </div>
              ) : (
                <ul>
                  {sentRows.map(r => (
                    <SentRow key={r.id} r={r} active={sentSel?.id === r.id} onOpen={() => setSentSel(r)} />
                  ))}
                </ul>
              )
            ) : box.list === null && box.failed ? (
              <div className="flex flex-col items-center gap-3 px-6 py-12 text-center text-sm text-muted-foreground">
                <p role="alert">{MT.mbLoadError}</p>
                <Button size="sm" variant="outline" onClick={box.retryLoad}>
                  {MT.mbRetry}
                </Button>
              </div>
            ) : box.list === null ? (
              <div className="flex justify-center p-8">
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
              </div>
            ) : rows.length === 0 ? (
              <div className="flex flex-col items-center gap-2 px-6 py-12 text-center text-sm text-muted-foreground">
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-muted">
                  {tab === 'open' && !q ? (
                    <Check className="h-6 w-6 text-emerald-700 dark:text-emerald-400" />
                  ) : (
                    <Inbox className="h-6 w-6" />
                  )}
                </span>
                {q
                  ? MT.mbEmptySearch
                  : tab === 'spam'
                    ? MT.mbEmptySpam
                    : tab === 'open' && counts.all
                      ? MT.mbEmptyOpen
                      : MT.mbEmptyAll}
              </div>
            ) : (
              <ul>
                {rows.map(r => (
                  <ListRow
                    key={r.id}
                    r={r}
                    active={r.id === box.selected}
                    box={box}
                    checked={checked.has(r.id)}
                    anyChecked={checked.size > 0}
                    onCheck={() => toggleCheck(r.id)}
                  />
                ))}
              </ul>
            )}
            {tab !== 'sent' && tab !== 'spam' && box.hasMore && !q && (
              <div className="p-2 text-center">
                <Button variant="ghost" size="sm" className="text-xs" onClick={box.loadMore}>
                  {MT.mbMore}
                </Button>
              </div>
            )}
          </div>
          {box.canBlock && box.blocked.length > 0 && (
            <div className="border-t px-3 py-2 text-xs">
              <button
                type="button"
                className="flex w-full items-center gap-1.5 text-muted-foreground hover:text-foreground"
                onClick={() => setShowBlocked(v => !v)}
              >
                <Ban className="h-3.5 w-3.5" />
                {MT.mbBlockedList} ({box.blocked.length})
                {showBlocked ? (
                  <ChevronDown className="ml-auto h-3.5 w-3.5" />
                ) : (
                  <ChevronUp className="ml-auto h-3.5 w-3.5" />
                )}
              </button>
              {showBlocked && (
                <ul className="mt-1.5 max-h-32 space-y-0.5 overflow-y-auto">
                  {box.blocked.map(b => (
                    <li key={b} className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate font-mono">{b}</span>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-6 px-2 text-xs"
                        onClick={() => box.toggleBlock(b, false)}
                      >
                        Odblokuj
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>

        {/* Granica lista | podgląd – przeciąganie zmienia szerokość listy */}
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={MT.mbResize}
          title={MT.mbResize}
          onPointerDown={split.start}
          onDoubleClick={split.reset}
          className="group relative hidden w-px shrink-0 cursor-col-resize bg-border md:block"
        >
          <span className="absolute inset-y-0 -left-1.5 -right-1.5 z-10 group-hover:bg-primary/15" />
        </div>

        {/* Podgląd */}
        <section className={`min-h-0 min-w-0 flex-1 flex-col md:flex ${hasSel ? 'flex' : 'hidden'}`}>
          {tab === 'sent' && sentSel ? (
            <SentReader
              item={sentSel}
              onClose={() => setSentSel(null)}
              onOpenOriginal={id => {
                setSentSel(null)
                setTab('all')
                setTabTouched(true)
                box.open(id)
              }}
            />
          ) : tab === 'sent' || !box.selected ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center">
              <span className="flex h-16 w-16 items-center justify-center rounded-3xl bg-gradient-to-br from-primary/15 to-primary/5 text-primary">
                <Inbox className="h-8 w-8" />
              </span>
              <p className="font-medium">{MT.mbPickHint}</p>
              <p className="max-w-xs text-sm text-muted-foreground">{MT.mbPickSub}</p>
            </div>
          ) : !box.message || box.message.id !== box.selected ? (
            <div className="flex flex-1 items-center justify-center">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <Reader
              key={box.message.id}
              m={box.message}
              row={current}
              box={box}
              companyId={companyId}
              userKey={userKey}
            />
          )}
        </section>
      </div>
    </div>
  )
}

function ListRow({
  r,
  active,
  box,
  checked,
  anyChecked,
  onCheck,
}: {
  r: InboxLog
  active: boolean
  box: MiskInbox
  checked: boolean
  anyChecked: boolean
  onCheck: () => void
}) {
  const unread = !r.opened_at
  const todo = isOpen(r)
  return (
    <li className="group relative">
      {/* awatar zamienia się w pole wyboru po najechaniu (jak w Gmailu) */}
      <label
        className={`absolute left-3 top-2.5 z-10 h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-background ${
          checked || anyChecked ? 'flex' : 'hidden group-hover:flex'
        }`}
        title={MT.mbSelect}
      >
        <input
          type="checkbox"
          className="h-4 w-4 cursor-pointer accent-primary"
          checked={checked}
          onChange={onCheck}
          aria-label={MT.mbSelect}
        />
      </label>
      <button
        type="button"
        onClick={() => box.open(r.id)}
        className={`relative flex w-full gap-3 border-b px-3 py-2.5 text-left transition ${
          checked ? 'bg-primary/[0.06]' : active ? 'bg-primary/[0.08]' : 'hover:bg-muted/60'
        }`}
      >
        {active && <span className="absolute inset-y-0 left-0 w-[3px] rounded-r bg-primary" />}
        <SenderAvatar addr={{ name: '', address: r.from_email ?? '?' }} size={36} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className={`min-w-0 flex-1 truncate text-[13.5px] ${unread ? 'font-semibold' : 'font-medium'}`}>
              {r.from_email ?? 'nieznany nadawca'}
            </span>
            <span
              className={`shrink-0 text-[11.5px] tabular-nums ${unread ? 'font-semibold text-primary' : 'text-muted-foreground'}`}
            >
              {shortDate(r.created_at)}
            </span>
          </span>
          <span className={`block truncate text-[13px] ${unread ? 'text-foreground' : 'text-muted-foreground'}`}>
            {r.subject || '(bez tematu)'}
          </span>
          <span className="mt-1 flex flex-wrap items-center gap-1.5">
            {todo && (
              <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-px text-[11px] font-medium text-red-700 dark:bg-red-500/10 dark:text-red-300">
                <span className="h-1.5 w-1.5 rounded-full bg-red-500" />
                {MT.mbToDo}
              </span>
            )}
            {r.status === 'processing' && (
              <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-px text-[11px] text-muted-foreground">
                <Loader2 className="h-3 w-3 animate-spin" />
                {STATUS.processing}
              </span>
            )}
            {r.attachments > 0 && r.status !== 'processing' && (
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-px text-[11px] ${
                  r.status === 'error' || r.status === 'locked'
                    ? 'bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300'
                    : 'bg-muted text-muted-foreground'
                }`}
              >
                <Paperclip className="h-3 w-3" />
                {r.status === 'saved' ? MT.mbFiles(r.saved, r.attachments) : (STATUS[r.status] ?? r.status)}
              </span>
            )}
            {r.handled_at && r.handled_action && r.handled_action !== 'spam' && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-px text-[11px] text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">
                <Check className="h-3 w-3" />
                {HANDLED_LABEL[r.handled_action] ?? 'załatwione'}
              </span>
            )}
            {r.from_email && box.isBlocked(r.from_email) && (
              <span className="text-[11px] text-destructive">· {MT.mbBlocked}</span>
            )}
          </span>
        </span>
      </button>
    </li>
  )
}

function Reader({
  m,
  row,
  box,
  companyId,
  userKey,
}: {
  m: InboxMessage
  row: InboxLog | null
  box: MiskInbox
  companyId: string
  userKey: string
}) {
  const r = row ?? m
  const [showFull, setShowFull] = useState(false)
  const [replyOpen, setReplyOpen] = useState(false)
  const [blockAsk, setBlockAsk] = useState(false)
  const [delAsk, setDelAsk] = useState(false)
  const [pdfPassword, setPdfPassword] = useState('')
  const handled = !!r.handled_at
  const isSpam = handled && r.handled_action === 'spam'
  const busy = !!box.acting

  const docs = m.documents ?? []
  const savedNames = new Set(docs.map(d => d.original_file_name))
  const all = m.attachment_list ?? []
  // PDF i zdjęcia po odczycie AI mają nową nazwę, więc przy komplecie zapisanych nie wyliczamy „niezapisanych”
  const unsaved = docs.length >= all.length ? [] : all.filter(a => !savedNames.has(a.name))
  const notes = (m.note ?? '').split('\n').filter(l => l.trim() && !/^✅ Dodano plik:/.test(l))
  const body = m.body_text === null ? null : splitEmailBody(m.body_text)

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Pasek akcji */}
      <div className="flex shrink-0 flex-wrap items-center gap-0.5 border-b px-2 py-1.5">
        <IconAction label={MT.back} onClick={box.close} className="md:hidden">
          <ArrowLeft className="h-4 w-4" />
        </IconAction>
        {r.from_email && !isSpam && (
          <Button size="sm" variant="ghost" className="h-8 rounded-lg px-2.5" onClick={() => setReplyOpen(true)}>
            <Reply className="mr-1.5 h-4 w-4" />
            {MT.reply}
          </Button>
        )}
        {!handled ? (
          <>
            <Button
              size="sm"
              variant="ghost"
              className="h-8 rounded-lg px-2.5"
              disabled={busy}
              onClick={() => box.act(m.id, 'done')}
            >
              <Check className="mr-1.5 h-4 w-4" />
              Załatwione
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="h-8 rounded-lg px-2.5"
              disabled={busy}
              onClick={() => box.act(m.id, 'rejected')}
            >
              <X className="mr-1.5 h-4 w-4" />
              Odrzuć
            </Button>
          </>
        ) : (
          <Button
            size="sm"
            variant="ghost"
            className="h-8 rounded-lg px-2.5"
            disabled={busy}
            onClick={() => (isSpam ? box.setSpamState(r, false) : box.act(m.id, 'reopen'))}
          >
            <RotateCcw className="mr-1.5 h-4 w-4" />
            {isSpam ? MT.mbNotSpam : 'Przywróć do obróbki'}
          </Button>
        )}
        <div className="ml-auto flex items-center gap-0.5">
          {!isSpam && (
            <IconAction label={MT.mbSpam} disabled={busy} onClick={() => box.setSpamState(r, true)}>
              <ShieldAlert className="h-4 w-4" />
            </IconAction>
          )}
          {!isSpam && (r.status === 'error' || r.status === 'no_attachments' || r.status === 'spam') && (
            <IconAction label={MT.mbRetry} disabled={box.retrying === r.id} onClick={() => box.retry(r)}>
              <RefreshCw className={`h-4 w-4 ${box.retrying === r.id ? 'animate-spin' : ''}`} />
            </IconAction>
          )}
          {r.from_email &&
            box.canBlock &&
            !box.isBlocked(r.from_email) &&
            (blockAsk ? (
              <Button
                size="sm"
                variant="destructive"
                className="h-8 rounded-lg"
                autoFocus
                onBlur={() => setBlockAsk(false)}
                onClick={() => (box.toggleBlock(r.from_email!, true), setBlockAsk(false))}
              >
                {MT.mbBlockConfirm}
              </Button>
            ) : (
              <IconAction label={MT.mbBlock} onClick={() => setBlockAsk(true)}>
                <Ban className="h-4 w-4" />
              </IconAction>
            ))}
          {delAsk ? (
            <Button
              size="sm"
              variant="destructive"
              className="h-8 rounded-lg"
              autoFocus
              disabled={busy}
              onBlur={() => setDelAsk(false)}
              onClick={() => box.remove(m.id)}
            >
              {MT.mbDeleteConfirm}
            </Button>
          ) : (
            <IconAction label={`${MT.delete} – pliki zostają w Moich dokumentach`} onClick={() => setDelAsk(true)}>
              <Trash2 className="h-4 w-4" />
            </IconAction>
          )}
          <IconAction label={MT.mbClose} onClick={box.close} className="hidden md:inline-flex">
            <X className="h-4 w-4" />
          </IconAction>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl space-y-4 px-4 py-5 md:px-6">
          {/* Nagłówek maila */}
          <div className="space-y-3">
            <h2 className="text-xl font-semibold leading-snug tracking-tight">{m.subject || '(bez tematu)'}</h2>
            <div className="flex items-center gap-3">
              <SenderAvatar addr={{ name: '', address: m.from_email ?? '?' }} size={40} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold">{m.from_email ?? 'nieznany nadawca'}</div>
                <div className="text-xs text-muted-foreground">{longDate(m.created_at)}</div>
              </div>
            </div>
          </div>

          {/* Status */}
          {isSpam ? (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                <span className="font-semibold">Spam.</span> Nie klikaj linków z tego maila i nie podawaj żadnych
                danych. Jeśli to pomyłka, wybierz „To nie spam”.
              </span>
            </div>
          ) : !handled ? (
            <div className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50/70 px-3.5 py-2.5 text-sm text-red-900 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200">
              <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-red-500" />
              <span>
                <span className="font-semibold">Do obróbki.</span> Dodaj dokument do kosztów, odpowiedz nadawcy, odrzuć
                albo oznacz jako załatwione.
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-xl bg-emerald-50/70 px-3.5 py-2 text-sm text-emerald-900 dark:bg-emerald-500/10 dark:text-emerald-200">
              <Check className="h-4 w-4" />
              {HANDLED_LABEL[r.handled_action ?? ''] ?? 'Załatwione'} ·{' '}
              {new Date(r.handled_at!).toLocaleString(MAIL_LOCALE, { dateStyle: 'short', timeStyle: 'short' })}
            </div>
          )}

          {r.status === 'locked' && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
              <span className="flex-1">PDF jest zabezpieczony hasłem. Wpisz hasło (często jest w treści maila).</span>
              <Input
                type="password"
                autoComplete="off"
                value={pdfPassword}
                onChange={e => setPdfPassword(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && pdfPassword.trim() && box.retry(r, pdfPassword)}
                placeholder="hasło do PDF"
                className="h-8 w-40 bg-background"
              />
              <Button
                size="sm"
                className="h-8 rounded-lg"
                disabled={box.retrying === r.id || !pdfPassword.trim()}
                onClick={() => box.retry(r, pdfPassword)}
              >
                Otwórz
              </Button>
            </div>
          )}

          {/* Pliki */}
          {(docs.length > 0 || unsaved.length > 0 || notes.length > 0) && (
            <div className="space-y-2">
              {docs.length > 0 && (
                <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Zapisane w Moich dokumentach
                </div>
              )}
              <div className="grid gap-2 sm:grid-cols-2">
                {docs.map(d => {
                  const Icon = fileIcon(d.mime_type ?? '')
                  const found = [
                    d.counterparty,
                    d.amount !== null && d.amount !== undefined ? money(d.amount, d.currency) : null,
                  ].filter(Boolean)
                  return (
                    <div key={d.id} className="space-y-2 rounded-xl border bg-background p-3">
                      <div className="flex items-start gap-2.5">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                          <Icon className="h-4 w-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span
                            className="block truncate text-[13px] font-medium"
                            title={d.original_file_name || d.file_name}
                          >
                            {d.original_file_name || d.file_name}
                          </span>
                          {found.length > 0 && (
                            <span className="block truncate text-xs text-muted-foreground">{found.join(' · ')}</span>
                          )}
                        </span>
                        {d.file_url && (
                          <a
                            href={d.file_url}
                            target="_blank"
                            rel="noreferrer"
                            download
                            aria-label="Pobierz"
                            title="Pobierz"
                            className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                          >
                            <Download className="h-4 w-4" />
                          </a>
                        )}
                      </div>
                      {d.ai_summary && (
                        <p className="rounded-lg bg-muted/50 px-2 py-1.5 text-xs leading-relaxed text-muted-foreground">
                          <Sparkles className="mr-1 inline h-3 w-3 text-primary" />
                          {d.ai_summary}
                        </p>
                      )}
                      <div className="flex flex-wrap gap-1.5">
                        {d.ksef_invoice_id ? (
                          <Button asChild size="sm" variant="outline" className="h-7 rounded-lg px-2 text-xs">
                            <a href={`/ksef/${d.ksef_invoice_id}?from=invoices`}>W Zakupach – otwórz i opisz</a>
                          </Button>
                        ) : d.duplicate_of ? (
                          <span className="text-xs text-muted-foreground">już jest w aplikacji (dubel)</span>
                        ) : (
                          COSTABLE.includes(d.mime_type ?? '') &&
                          d.document_type !== 'sales_invoice' && (
                            <Button
                              size="sm"
                              className="h-7 rounded-lg px-2.5 text-xs"
                              disabled={busy}
                              onClick={() => box.act(m.id, 'cost', d.id)}
                            >
                              {box.acting === d.id && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}
                              Dodaj do kosztów
                            </Button>
                          )
                        )}
                        {!d.ai_summary && SPREADSHEETS.includes(d.mime_type ?? '') && (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 rounded-lg px-2 text-xs"
                            disabled={box.summarizing === d.id}
                            onClick={() => box.summarize(d.id)}
                          >
                            {box.summarizing === d.id ? (
                              <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Sparkles className="mr-1 h-3.5 w-3.5" />
                            )}
                            Odczytaj AI
                          </Button>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
              {unsaved.length > 0 && (
                <p className="text-xs text-muted-foreground">
                  Niezapisane załączniki:{' '}
                  {unsaved.map(a => `${a.name}${a.size ? ` (${fileSize(a.size)})` : ''}`).join(', ')}
                </p>
              )}
              {notes.length > 0 && (
                <p className="whitespace-pre-wrap text-xs text-muted-foreground">{notes.join('\n')}</p>
              )}
            </div>
          )}

          {/* Treść */}
          {body === null ? (
            <p className="text-sm text-muted-foreground">
              Treści tego maila nie udało się już pobrać (serwer pocztowy trzyma ją kilka dni).
            </p>
          ) : (
            <div>
              <div className="whitespace-pre-wrap break-words text-[14px] leading-relaxed">
                {(showFull && body.rest ? `${body.main}\n\n${body.rest}` : body.main) || '(mail bez treści)'}
              </div>
              {body.rest && (
                <button
                  type="button"
                  onClick={() => setShowFull(v => !v)}
                  className="mt-2 rounded-md bg-muted px-2 text-sm leading-5 text-muted-foreground hover:bg-muted/70"
                  title={
                    showFull
                      ? 'Ukryj stopkę i wcześniejsze wiadomości'
                      : 'Pokaż całość (stopka, wcześniejsze wiadomości)'
                  }
                >
                  •••
                </button>
              )}
            </div>
          )}

          {m.reply_text && (
            <div className="space-y-1.5 rounded-xl border-l-4 border-primary/40 bg-muted/40 px-3.5 py-2.5">
              <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <Send className="h-3.5 w-3.5" />
                Wysłana odpowiedź
              </div>
              <div className="whitespace-pre-wrap text-sm">{m.reply_text}</div>
            </div>
          )}

          {r.from_email &&
            !isSpam &&
            (replyOpen ? (
              <ReplyWindow
                row={r}
                box={box}
                companyId={companyId}
                userKey={userKey}
                subject={m.subject ?? ''}
                quote={m.body_text ?? ''}
                onClose={() => setReplyOpen(false)}
              />
            ) : (
              <button
                type="button"
                onClick={() => setReplyOpen(true)}
                className="flex w-full items-center gap-2 rounded-xl border px-4 py-3 text-left text-sm text-muted-foreground transition hover:border-primary/40 hover:text-foreground"
              >
                <Reply className="h-4 w-4" />
                {MT.mbReplyTo(r.from_email)}
              </button>
            ))}
        </div>
      </div>
    </div>
  )
}

/** Zakładka „Wysłane”: odpowiedzi na maile i nowe wiadomości z kontakt@ (GET /api/poczta/misk-inbox/wyslane). */
function useSent(companyId: string, reloadKey: number, active: boolean) {
  const [list, setList] = useState<MiskSentItem[] | null>(null)
  useEffect(() => {
    if (!active) return
    let off = false
    fetch(`/api/poczta/misk-inbox/wyslane?companyId=${encodeURIComponent(companyId)}&limit=100`, {
      cache: 'no-store',
    })
      .then(r => (r.ok ? r.json() : null))
      .then(j => !off && setList((j?.sent ?? []) as MiskSentItem[]))
      .catch(() => !off && setList([]))
    return () => {
      off = true
    }
  }, [companyId, reloadKey, active])
  return { list }
}

function SentRow({ r, active, onOpen }: { r: MiskSentItem; active: boolean; onOpen: () => void }) {
  const first = r.to[0] ?? ''
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className={`relative flex w-full items-start gap-3 border-b px-3.5 py-3 text-left transition ${
          active ? 'bg-primary/[0.07]' : 'hover:bg-muted/50'
        }`}
      >
        {active && <span className="absolute inset-y-0 left-0 w-[3px] rounded-r bg-primary" />}
        <SenderAvatar addr={{ name: '', address: first || '?' }} size={36} />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium">
              {MT.mbSentTo(first)}
              {r.to.length > 1 ? ` +${r.to.length - 1}` : ''}
            </span>
            <span className="shrink-0 text-[11.5px] text-muted-foreground">{shortDate(r.at)}</span>
          </span>
          <span className="block truncate text-[13px]">{r.subject || MT.noSubject}</span>
          <span className="mt-0.5 flex items-center gap-1.5">
            <span className="inline-flex items-center gap-1 rounded-full bg-muted px-1.5 text-[11px] text-muted-foreground">
              {r.kind === 'reply' ? <Reply className="h-3 w-3" /> : <Send className="h-3 w-3" />}
              {r.kind === 'reply' ? MT.mbSentReply : MT.mbSentNew}
            </span>
            <span className="min-w-0 flex-1 truncate text-[12px] text-muted-foreground">{r.text.slice(0, 120)}</span>
          </span>
        </span>
      </button>
    </li>
  )
}

function SentReader({
  item,
  onClose,
  onOpenOriginal,
}: {
  item: MiskSentItem
  onClose: () => void
  onOpenOriginal: (logId: string) => void
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-12 shrink-0 items-center gap-1 border-b px-2">
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-2 text-muted-foreground hover:bg-muted md:hidden"
          aria-label={MT.mbClose}
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        {item.logId && (
          <Button
            size="sm"
            variant="ghost"
            className="h-8 rounded-lg px-2.5"
            onClick={() => onOpenOriginal(item.logId!)}
          >
            <Inbox className="mr-1.5 h-4 w-4" />
            {MT.mbSentOriginal}
          </Button>
        )}
        <button
          type="button"
          onClick={onClose}
          className="ml-auto hidden rounded-lg p-2 text-muted-foreground hover:bg-muted md:inline-flex"
          aria-label={MT.mbClose}
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl space-y-4 px-5 py-5 md:px-8">
          <h2 className="text-xl font-semibold leading-snug">{item.subject || MT.noSubject}</h2>
          <div className="flex items-center gap-3">
            <SenderAvatar addr={{ name: '', address: item.to[0] ?? '?' }} size={40} />
            <div className="min-w-0 text-sm">
              <div className="truncate font-medium">{MT.mbSentTo(item.to.join(', '))}</div>
              <div className="text-xs text-muted-foreground">
                {new Date(item.at).toLocaleString(MAIL_LOCALE, { dateStyle: 'long', timeStyle: 'short' })} ·{' '}
                {item.kind === 'reply' ? MT.mbSentReply : MT.mbSentNew}
              </div>
            </div>
          </div>
          <div className="whitespace-pre-wrap text-sm leading-relaxed">{item.text}</div>
        </div>
      </div>
    </div>
  )
}

/** Szerokość listy maili (przeciągana granica, pamiętana w przeglądarce). */
const LIST_W_KEY = 'misk-inbox-list-width'
const LIST_W_DEFAULT = 400
function useListWidth() {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(LIST_W_DEFAULT)
  useEffect(() => {
    try {
      const v = Number(localStorage.getItem(LIST_W_KEY))
      if (v >= 260 && v <= 1200) setWidth(v)
    } catch {
      /* pomijamy */
    }
  }, [])
  const save = (w: number) => {
    try {
      localStorage.setItem(LIST_W_KEY, String(Math.round(w)))
    } catch {
      /* pomijamy */
    }
  }
  const start = (e: React.PointerEvent) => {
    if (e.button !== 0 || !ref.current) return
    e.preventDefault()
    const box = ref.current.getBoundingClientRect()
    const max = Math.max(300, box.width - 360)
    let last = width
    const move = (ev: PointerEvent) => {
      last = Math.min(max, Math.max(260, ev.clientX - box.left))
      setWidth(last)
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      document.body.style.userSelect = ''
      document.body.style.cursor = ''
      save(last)
    }
    document.body.style.userSelect = 'none'
    document.body.style.cursor = 'col-resize'
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
  const reset = () => {
    setWidth(LIST_W_DEFAULT)
    save(LIST_W_DEFAULT)
  }
  return { ref, width, start, reset }
}

/** Odpowiedź w okienku w rogu (jak „Nowa wiadomość”): treść, MiSKa, szablony, mikrofon, stopka, „Wyślij”. */
function ReplyWindow({
  row,
  box,
  companyId,
  userKey,
  subject,
  quote,
  onClose,
}: {
  row: InboxLog
  box: MiskInbox
  companyId: string
  userKey: string
  subject: string
  quote: string
  onClose: () => void
}) {
  const draftKey = `${userKey}-misk-odp-${row.id}`
  const [f, setF] = useState<ComposeFields>({ to: row.from_email ?? '', cc: '', bcc: '', subject, text: '' })
  const [ai, setAi] = useState<string | null>(null)
  const [undo, setUndo] = useState<string | null>(null)
  /** gotowe pomysły na odpowiedź – MiSKa pisze szkic na podstawie maila */
  const askAi = async (key: string, instruction: string) => {
    setAi(key)
    try {
      const r = await fetch('/api/poczta/ai-draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'write',
          instruction,
          subject,
          text: f.text,
          quote,
          to: row.from_email,
          companyId,
        }),
      })
      const j = (await r.json().catch(() => ({}))) as { text?: string; error?: string }
      if (!r.ok || !j.text) throw new Error(j.error || MT.aiFailed)
      setUndo(f.text)
      setF(cur => ({ ...cur, text: j.text! }))
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setAi(null)
    }
  }
  const sig = useSignatures(companyId, `reply-signature-${companyId}`)
  const send = async () => {
    if (f.text.trim().length < 2 || box.sending) return toast.error(MT.mbReplyTooShort)
    if (await box.reply(row, f.text, sig.choice)) {
      clearSavedDraft(draftKey)
      onClose()
    }
  }
  const reSubject = /^re:/i.test(subject.trim()) ? subject : `Re: ${subject}`.trim()
  return (
    <ComposeWindow
      title={MT.mbReplyTo(row.from_email ?? '')}
      fields={f}
      onChange={p => setF(cur => ({ ...cur, ...p }))}
      fixedHeader={
        <>
          <div className="flex min-h-10 items-center gap-2 border-b px-4 text-sm">
            <span className="w-10 shrink-0 text-[13px] text-muted-foreground">{MT.cwTo}</span>
            <SenderAvatar addr={{ name: '', address: row.from_email ?? '?' }} size={20} />
            <span className="truncate">{row.from_email}</span>
          </div>
          <div className="flex min-h-10 items-center border-b px-4 text-sm font-medium">
            <span className="truncate">{reSubject}</span>
          </div>
          {!f.text.trim() && (
            <div className="flex flex-wrap items-center gap-1.5 border-b bg-primary/[0.03] px-4 py-2">
              <span className="mr-0.5 inline-flex items-center gap-1 text-[11px] font-medium text-primary">
                <Sparkles className="h-3.5 w-3.5" />
                {MT.cwReplyIdeas}:
              </span>
              {MT.cwReplyIdeasList.map(i => (
                <button
                  key={i.label}
                  type="button"
                  disabled={!!ai}
                  onClick={() => askAi(i.label, i.instruction)}
                  className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-0.5 text-xs text-primary transition hover:bg-primary/15 disabled:opacity-50"
                >
                  {ai === i.label && <Loader2 className="h-3 w-3 animate-spin" />}
                  {i.label}
                </button>
              ))}
            </div>
          )}
          {undo !== null && f.text.trim() && (
            <div className="flex items-center gap-2 border-b px-4 py-1.5 text-xs text-muted-foreground">
              <Sparkles className="h-3.5 w-3.5 text-primary" />
              <span className="flex-1">{MT.cwAiHint}</span>
              <button
                type="button"
                className="rounded-md px-1.5 py-0.5 text-foreground hover:bg-muted"
                onClick={() => (setF(cur => ({ ...cur, text: undo })), setUndo(null))}
              >
                {MT.cwAiUndo}
              </button>
            </div>
          )}
        </>
      }
      showCc={false}
      quote={quote}
      companyId={companyId}
      templatesCompanyId={companyId}
      userKey={userKey}
      autosaveKey={draftKey}
      footerExtra={
        <label className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-muted-foreground hover:bg-muted">
          <PenLine className="h-3.5 w-3.5" />
          <select
            className="max-w-[160px] cursor-pointer truncate bg-transparent text-xs text-foreground outline-none"
            value={sig.choice}
            onChange={e => sig.choose(e.target.value)}
            disabled={sig.options === null}
            aria-label={MT.cwSignature}
          >
            {(sig.options ?? []).map(o => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
            <option value="none">Prosta (imię, firma)</option>
          </select>
        </label>
      }
      busy={box.sending}
      error={null}
      onSend={send}
      onClose={onClose}
      onDiscard={() => {
        clearSavedDraft(draftKey)
        onClose()
      }}
    />
  )
}

/** Stopki osób w firmie (Ustawienia → „Adres e-mail firmy” → „Stopki maili pracowników”); wybór pamięta przeglądarka. */
function useSignatures(companyId: string, storeKey: string) {
  const [options, setOptions] = useState<{ id: string; label: string }[] | null>(null)
  const [choice, setChoice] = useState('none')
  const [mySigId, setMySigId] = useState<string | null>(null)
  useEffect(() => {
    let off = false
    fetch(`/api/email-signatures?companyId=${encodeURIComponent(companyId)}`)
      .then(r => (r.ok ? r.json() : null))
      .then(
        (
          j: {
            members?: {
              user_id: string
              name: string
              email: string
              is_me: boolean
              signature: { enabled: boolean; full_name: string } | null
            }[]
          } | null,
        ) => {
          if (off) return
          const members = (j?.members ?? []).filter(m => m.signature?.enabled)
          const opts = members.map(m => ({
            id: m.user_id,
            label: `${m.signature!.full_name || m.name || m.email}${m.is_me ? ' (Twoja)' : ''}`,
          }))
          setOptions(opts)
          let saved: string | null = null
          try {
            saved = localStorage.getItem(storeKey)
          } catch {
            /* pomijamy */
          }
          const mine = members.find(m => m.is_me)?.user_id ?? null
          setMySigId(mine)
          setChoice(initialSignature(saved, mine))
        },
      )
      .catch(() => !off && setOptions([]))
    return () => {
      off = true
    }
  }, [companyId, storeKey])
  const choose = (v: string) => {
    setChoice(v)
    if (!rememberSignature(v, mySigId)) return
    try {
      localStorage.setItem(storeKey, v)
    } catch {
      /* pomijamy */
    }
  }
  return { options, choice, choose }
}
