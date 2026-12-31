'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  CornerUpLeft,
  CheckCircle2,
  FileSignature,
  FileText,
  Inbox,
  Loader2,
  Mail,
  Paperclip,
  Plus,
  RefreshCw,
  Send,
  X,
  XCircle,
} from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useApp } from '@/lib/context'
import { isSendEnter } from '@/lib/send-on-enter'
import { refreshUnreadMessages } from '@/lib/messages/unread-store'
import { InfoTip } from '@/components/personal/info-tip'
import {
  AiIcon,
  authorLabel,
  bubbleClass,
  CaseBar,
  CaseListBadges,
  DeliveryNote,
  InternalNote,
  ReplyChannelHint,
  type CaseInfo,
  type CaseListInfo,
} from '@/components/messages/case-bar'
import { isWaiting, type AuthorKind } from '@/lib/messages/case-core'
import { CASE_UI } from '@/lib/messages/case-texts'

/** Co ile sekund odświeżamy listę i otwartą rozmowę (gdy karta jest widoczna). */
const LIVE_REFRESH_MS = 10_000

interface ThreadItem {
  id: string
  subject: string
  last_message_at: string
  last_message: { body: string; sender: string; author_kind?: AuthorKind | null } | null
  participants: string[]
  unread: number
  to_sign: number
  case?: CaseListInfo | null
}
interface Recipient {
  id: string
  name: string
  email: string
  roles: string[]
}
interface Signature {
  user: string
  status: 'signed' | 'rejected'
  note: string | null
  signed_file_name: string | null
  signed_file_url: string | null
  created_at: string
}
interface Attachment {
  id: string
  file_name: string
  mime_type: string | null
  file_size: number | null
  url: string | null
  needs_signature: boolean
  can_sign: boolean
  signatures: Signature[]
  waiting_for: string[]
}
interface Message {
  id: string
  sender: string
  mine: boolean
  body: string
  created_at: string
  attachments: Attachment[]
  reply_to?: { id: string; sender: string; body: string; files: string[] } | null
  author_kind?: AuthorKind | null
  internal?: boolean
  delivery?: string | null
}
interface ThreadDetail {
  thread: { id: string; subject: string; whatsapp?: boolean }
  participants: { id: string; name: string; roles: string[]; me: boolean }[]
  messages: Message[]
  case?: CaseInfo | null
  last_message_id?: string | null
}

const ACCEPT = '.pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,.xls,.xlsx,.csv,.txt,.xml'
const MAX_FILE = 4 * 1024 * 1024

function formatDate(iso: string) {
  const d = new Date(iso)
  const today = new Date()
  const time = d.toLocaleTimeString(APP_LOCALE, { hour: '2-digit', minute: '2-digit' })
  if (d.toDateString() === today.toDateString()) return `dziś ${time}`
  return `${d.toLocaleDateString(APP_LOCALE)} ${time}`
}

function formatSize(n: number | null) {
  if (!n) return ''
  return n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`
}

function pickFiles(list: FileList | null, current: File[]): File[] {
  const next = [...current]
  for (const f of Array.from(list ?? [])) {
    if (f.size > MAX_FILE) {
      toast.error(`Plik ${f.name} jest za duży (najwyżej 4 MB)`)
      continue
    }
    next.push(f)
  }
  if (next.length > 5) toast.error('Najwyżej 5 plików w jednej wiadomości')
  return next.slice(0, 5)
}

function FileChips({ files, onRemove }: { files: File[]; onRemove: (i: number) => void }) {
  if (!files.length) return null
  return (
    <div className="flex flex-wrap gap-2">
      {files.map((f, i) => (
        <span key={i} className="inline-flex items-center gap-1 rounded-md border bg-muted/50 px-2 py-1 text-xs">
          <Paperclip className="h-3 w-3" />
          <span className="max-w-[180px] truncate">{f.name}</span>
          <span className="text-muted-foreground">{formatSize(f.size)}</span>
          <button
            type="button"
            onClick={() => onRemove(i)}
            aria-label={`Usuń ${f.name}`}
            className="ml-1 text-muted-foreground hover:text-foreground"
          >
            <X className="h-3 w-3" />
          </button>
        </span>
      ))}
    </div>
  )
}

export default function MessagesPage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const [threads, setThreads] = useState<ThreadItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [detail, setDetail] = useState<ThreadDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [composeOpen, setComposeOpen] = useState(false)
  // Szkic należy do rozmowy: po otwarciu innej nie może trafić do innej osoby (audyt SEC-19), a po powrocie wraca
  const drafts = useRef(new Map<string, string>())
  const openThread = useRef<string | null>(null)
  openThread.current = selected
  // rozmowa z linku w powiadomieniu (/messages?rozmowa=<id>) – otwieramy ją od razu
  const [wantedThread, setWantedThread] = useState<string | null>(null)

  const loadThreads = useCallback(
    async (silent = false) => {
      if (!companyId) return
      if (!silent) setLoading(true)
      try {
        const r = await fetch(`/api/messages/threads?companyId=${encodeURIComponent(companyId)}`, { cache: 'no-store' })
        const d = await r.json()
        if (!r.ok) throw new Error(d.error || 'Błąd')
        setThreads(d.threads || [])
        setError(null)
      } catch (e) {
        if (!silent) setError((e as Error).message)
      } finally {
        if (!silent) setLoading(false)
      }
    },
    [companyId],
  )

  const loadDetail = useCallback(
    async (id: string, silent = false) => {
      if (!silent) setDetailLoading(true)
      try {
        // rozmowy z MiSKa na WhatsApp potrzebują firmy w adresie
        const r = await fetch(`/api/messages/threads/${id}?companyId=${encodeURIComponent(companyId ?? '')}`, {
          cache: 'no-store',
        })
        const d = await r.json()
        if (openThread.current !== id) return
        if (!r.ok) throw new Error(d.error || 'Błąd')
        setDetail(d)
        setThreads(prev => prev.map(t => (t.id === id ? { ...t, unread: 0 } : t)))
        // otwarcie rozmowy oznacza ją jako przeczytaną – od razu zdejmujemy czerwoną kropkę
        refreshUnreadMessages()
      } catch (e) {
        if (silent || openThread.current !== id) return
        toast.error((e as Error).message)
        setSelected(null)
      } finally {
        if (!silent && openThread.current === id) setDetailLoading(false)
      }
    },
    [companyId],
  )

  useEffect(() => {
    setSelected(null)
    setDetail(null)
    drafts.current.clear()
    loadThreads()
  }, [loadThreads])

  useEffect(() => {
    try {
      const u = new URL(window.location.href)
      const id = u.searchParams.get('rozmowa')
      if (!id) return
      setWantedThread(id)
      u.searchParams.delete('rozmowa')
      window.history.replaceState(window.history.state, '', `${u.pathname}${u.search}${u.hash}`)
    } catch {
      /* zły adres – zwykła lista rozmów */
    }
  }, [])

  // po resecie listy (efekt wyżej) – dopiero gdy firma jest już wybrana
  useEffect(() => {
    if (!wantedThread || !companyId) return
    setSelected(wantedThread)
    setWantedThread(null)
  }, [wantedThread, companyId])

  useEffect(() => {
    setDetail(null)
    if (selected) loadDetail(selected)
  }, [selected, loadDetail])

  // nowe wiadomości pojawiają się same, bez przycisku „Odśwież” (tylko gdy karta jest widoczna)
  useEffect(() => {
    if (!companyId) return
    const tick = () => {
      if (document.visibilityState !== 'visible') return
      loadThreads(true)
      if (selected) loadDetail(selected, true)
    }
    const t = setInterval(tick, LIVE_REFRESH_MS)
    const onVisible = () => document.visibilityState === 'visible' && tick()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(t)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [companyId, selected, loadThreads, loadDetail])

  if (!activeCompany) {
    return (
      <div className="flex h-[50vh] items-center justify-center">
        <p className="text-muted-foreground">Wybierz firmę, aby zobaczyć wiadomości</p>
      </div>
    )
  }

  const totalToSign = threads.reduce((n, t) => n + t.to_sign, 0)

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <Mail className="h-6 w-6" />
            Wiadomości
            <InfoTip icon="help" label="Co tu widać?">
              Wiadomości i pliki między osobami z firmy, także z księgową. Widzą je tylko uczestnicy rozmowy.
            </InfoTip>
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => (selected ? loadDetail(selected) : loadThreads())}>
            <RefreshCw className="mr-2 h-4 w-4" />
            Odśwież
          </Button>
          <Button size="sm" onClick={() => setComposeOpen(true)}>
            <Plus className="mr-2 h-4 w-4" />
            Nowa wiadomość
          </Button>
        </div>
      </div>

      {totalToSign > 0 && !selected && (
        <Card className="border-amber-300 bg-amber-50 dark:border-amber-500/40 dark:bg-amber-500/10">
          <CardContent className="flex items-center gap-3 py-3 text-sm">
            <FileSignature className="h-5 w-5 text-amber-700 dark:text-amber-400" />
            {totalToSign === 1
              ? '1 dokument czeka na Twój podpis.'
              : `${totalToSign} dokumenty czekają na Twój podpis.`}
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-[340px_1fr]">
        <div className={selected ? 'hidden lg:block' : ''}>
          <ThreadList threads={threads} loading={loading} error={error} selected={selected} onSelect={setSelected} />
        </div>
        <div className={selected ? '' : 'hidden lg:block'}>
          {selected ? (
            <ThreadView
              key={selected}
              draft={drafts.current.get(selected) ?? ''}
              onDraft={text => drafts.current.set(selected, text)}
              detail={detail}
              loading={detailLoading}
              onBack={() => setSelected(null)}
              onChanged={() => {
                if (selected) loadDetail(selected)
                loadThreads()
              }}
            />
          ) : (
            <Card className="h-full">
              <CardContent className="flex h-full min-h-[300px] flex-col items-center justify-center text-center text-muted-foreground">
                <Inbox className="mb-3 h-10 w-10" />
                Wybierz rozmowę albo napisz nową wiadomość.
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      <ComposeDialog
        open={composeOpen}
        onOpenChange={setComposeOpen}
        companyId={activeCompany.id}
        onSent={id => {
          setComposeOpen(false)
          loadThreads()
          setSelected(id)
        }}
      />
    </div>
  )
}

function ThreadList(props: {
  threads: ThreadItem[]
  loading: boolean
  error: string | null
  selected: string | null
  onSelect: (id: string) => void
}) {
  if (props.loading) {
    return (
      <Card>
        <CardContent className="flex justify-center py-10">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </CardContent>
      </Card>
    )
  }
  if (props.error) {
    return (
      <Card>
        <CardContent className="py-8 text-center text-sm text-muted-foreground">{props.error}</CardContent>
      </Card>
    )
  }
  if (!props.threads.length) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-sm text-muted-foreground">
          Nie masz jeszcze żadnych rozmów.
        </CardContent>
      </Card>
    )
  }
  return <FilteredThreadList {...props} />
}

/** Lista z filtrem „Do obsłużenia” (sprawy klientów czekające na księgową, najdłużej czekające na górze). */
function FilteredThreadList(props: { threads: ThreadItem[]; selected: string | null; onSelect: (id: string) => void }) {
  const [onlyOpen, setOnlyOpen] = useState(false)
  const anyCase = props.threads.some(t => t.case)
  const openCount = props.threads.filter(t => t.case && isWaiting(t.case.status)).length
  const shown = onlyOpen
    ? props.threads
        .filter(t => t.case && isWaiting(t.case.status))
        .sort((a, b) =>
          (a.case?.waiting_since ?? a.last_message_at).localeCompare(b.case?.waiting_since ?? b.last_message_at),
        )
    : props.threads
  return (
    <Card className="overflow-hidden">
      {anyCase && (
        <div className="flex gap-1 border-b px-2 py-2">
          <Button size="sm" variant={onlyOpen ? 'ghost' : 'secondary'} onClick={() => setOnlyOpen(false)}>
            {CASE_UI.filterAll}
          </Button>
          <Button size="sm" variant={onlyOpen ? 'secondary' : 'ghost'} onClick={() => setOnlyOpen(true)}>
            {CASE_UI.filterOpen}
            {openCount > 0 && <Badge className="ml-1.5 bg-amber-700 text-white">{openCount}</Badge>}
          </Button>
        </div>
      )}
      <ul className="divide-y">
        {shown.map(t => (
          <li key={t.id}>
            <button
              type="button"
              onClick={() => props.onSelect(t.id)}
              className={`w-full px-4 py-3 text-left transition-colors hover:bg-muted/60 ${props.selected === t.id ? 'bg-muted' : ''}`}
            >
              <div className="flex items-start justify-between gap-2">
                <span className={`truncate ${t.unread ? 'font-semibold' : 'font-medium'}`}>{t.subject}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{formatDate(t.last_message_at)}</span>
              </div>
              <div className="mt-0.5 truncate text-xs text-muted-foreground">
                {t.participants.join(', ') || 'Tylko Ty'}
              </div>
              {t.last_message && (
                <div className="mt-1 truncate text-sm text-muted-foreground">
                  {t.last_message.author_kind === 'ai' ? 'MiSKa' : t.last_message.sender}
                  {t.last_message.sender || t.last_message.author_kind === 'ai' ? ': ' : ''}
                  {t.last_message.body || 'załącznik'}
                </div>
              )}
              <div className="mt-1 flex flex-wrap gap-1">
                {t.case && <CaseListBadges c={t.case} />}
                {t.unread > 0 && <Badge className="bg-primary text-primary-foreground">{t.unread} nowe</Badge>}
                {t.to_sign > 0 && (
                  <Badge variant="outline" className="border-amber-400 text-amber-700 dark:text-amber-400">
                    <FileSignature className="mr-1 h-3 w-3" />
                    do podpisu
                  </Badge>
                )}
              </div>
            </button>
          </li>
        ))}
      </ul>
    </Card>
  )
}

function ThreadView(props: {
  detail: ThreadDetail | null
  draft: string
  onDraft: (text: string) => void
  loading: boolean
  onBack: () => void
  onChanged: () => void
}) {
  const { detail } = props
  const [body, setBodyState] = useState(props.draft)
  const setBody = (text: string) => {
    setBodyState(text)
    props.onDraft(text)
  }
  const [files, setFiles] = useState<File[]>([])
  const [needsSignature, setNeedsSignature] = useState(false)
  const [sending, setSending] = useState(false)
  const [signing, setSigning] = useState<Attachment | null>(null)
  const [replyTo, setReplyTo] = useState<Message | null>(null)
  const [flash, setFlash] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const endRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [detail?.messages.length])

  // inna rozmowa = bez cytatu
  useEffect(() => {
    setReplyTo(null)
  }, [detail?.thread.id])

  const startReply = (m: Message) => {
    setReplyTo(m)
    inputRef.current?.focus()
  }

  // kliknięcie cytatu przewija do oryginału i na chwilę go podświetla
  const jumpTo = (id: string) => {
    const el = document.getElementById(`msg-${id}`)
    if (!el) return
    el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    setFlash(id)
    window.setTimeout(() => setFlash(f => (f === id ? null : f)), 1600)
  }

  if (props.loading && !detail) {
    return (
      <Card>
        <CardContent className="flex justify-center py-10">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </CardContent>
      </Card>
    )
  }
  if (!detail) return null

  const meId = detail.participants.find(p => p.me)?.id ?? null
  const lockedByOther =
    !!detail.case?.can_manage &&
    !detail.case.is_client &&
    !!detail.case.taken_over_by &&
    detail.case.taken_over_by.id !== meId

  const send = async (force = false) => {
    if (!body.trim() && !files.length) return
    setSending(true)
    const fd = new FormData()
    fd.set('body', body)
    if (detail.last_message_id) fd.set('lastSeenId', detail.last_message_id)
    if (force) fd.set('force', 'true')
    fd.set('needsSignature', String(needsSignature && files.length > 0))
    if (replyTo) fd.set('replyToId', replyTo.id)
    files.forEach(f => fd.append('files', f))
    try {
      const r = await fetch(`/api/messages/threads/${detail.thread.id}/messages`, { method: 'POST', body: fd })
      const d = await r.json().catch(() => ({}))
      if (r.status === 409 && d.conflict) {
        // Zabezpieczenie przed sprzecznymi odpowiedziami: najpierw pokazujemy nową wiadomość, treść zostaje w polu
        props.onChanged()
        toast.warning(CASE_UI.conflictTitle, {
          description: CASE_UI.conflictBody,
          action: { label: CASE_UI.sendAnyway, onClick: () => send(true) },
          duration: 15000,
        })
        return
      }
      if (!r.ok) throw new Error(d.error || 'Nie udało się wysłać')
      setBody('')
      setFiles([])
      setNeedsSignature(false)
      setReplyTo(null)
      props.onChanged()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSending(false)
    }
  }

  return (
    <Card className="flex flex-col">
      <div className="flex items-start gap-3 border-b px-4 py-3">
        <Button variant="ghost" size="icon" className="lg:hidden" onClick={props.onBack} aria-label="Wróć do listy">
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div className="min-w-0">
          <h2 className="truncate font-semibold">{detail.thread.subject}</h2>
          <p className="text-xs text-muted-foreground">
            {detail.participants
              .map(p => `${p.me ? 'Ty' : p.name}${p.roles.length ? ` (${p.roles.join(', ')})` : ''}`)
              .join(' · ')}
          </p>
        </div>
      </div>
      {detail.case && <CaseBar threadId={detail.thread.id} c={detail.case} meId={meId} onChanged={props.onChanged} />}

      <div className="max-h-[60vh] min-h-[240px] space-y-4 overflow-y-auto px-4 py-4">
        {detail.messages.map(m =>
          m.author_kind === 'system' && !m.internal ? (
            <div key={m.id} id={`msg-${m.id}`} className="flex justify-center">
              <div className="max-w-[90%] rounded-full bg-muted/60 px-3 py-1 text-center text-xs text-muted-foreground">
                {m.body} · {formatDate(m.created_at)}
              </div>
            </div>
          ) : (
            <div
              key={m.id}
              id={`msg-${m.id}`}
              className={`group flex items-center gap-1 ${m.mine ? 'flex-row-reverse' : ''}`}
            >
              <div
                className={`max-w-[85%] rounded-2xl px-4 py-2.5 transition-shadow ${bubbleClass(m.author_kind, m.mine, !!m.internal)} ${
                  flash === m.id ? 'ring-2 ring-amber-400 ring-offset-2 ring-offset-background' : ''
                }`}
                onDoubleClick={() => !detail.thread.whatsapp && startReply(m)}
              >
                {m.internal && <InternalNote />}
                <div
                  className={`mb-0.5 text-xs ${m.mine && !m.internal ? 'text-primary-foreground/75' : 'text-muted-foreground'}`}
                >
                  {m.author_kind === 'ai' && <AiIcon />}
                  {detail.case ? authorLabel(m.author_kind, m.sender, m.mine) : m.mine ? 'Ty' : m.sender} ·{' '}
                  {formatDate(m.created_at)}
                </div>
                {m.reply_to && (
                  <button
                    type="button"
                    onClick={() => jumpTo(m.reply_to!.id)}
                    className={`mb-1.5 block w-full rounded-md border-l-4 px-2 py-1 text-left text-xs ${
                      m.mine
                        ? 'border-primary-foreground/60 bg-primary-foreground/15 hover:bg-primary-foreground/25'
                        : 'border-primary/60 bg-background/70 hover:bg-background'
                    }`}
                    title="Pokaż cytowaną wiadomość"
                  >
                    <span className="block font-semibold">{m.reply_to.sender}</span>
                    <span className="line-clamp-2 whitespace-pre-wrap break-words opacity-90">
                      {m.reply_to.body || (m.reply_to.files.length ? `📎 ${m.reply_to.files.join(', ')}` : 'wiadomość')}
                    </span>
                  </button>
                )}
                {m.body && <p className="whitespace-pre-wrap break-words text-sm">{m.body}</p>}
                {m.attachments.length > 0 && (
                  <div className="mt-2 space-y-2">
                    {m.attachments.map(a => (
                      <AttachmentCard key={a.id} a={a} mine={m.mine} onSign={() => setSigning(a)} />
                    ))}
                  </div>
                )}
                {detail.case?.can_manage && !detail.case.is_client && <DeliveryNote delivery={m.delivery ?? null} />}
              </div>
              {!detail.thread.whatsapp && (
                <button
                  type="button"
                  onClick={() => startReply(m)}
                  className="shrink-0 rounded-full p-1.5 text-muted-foreground opacity-60 transition-opacity hover:bg-muted hover:text-foreground hover:opacity-100 focus-visible:opacity-100 md:opacity-0 md:group-hover:opacity-100"
                  aria-label="Odpowiedz z cytatem"
                  title="Odpowiedz"
                >
                  <CornerUpLeft className="h-4 w-4" />
                </button>
              )}
            </div>
          ),
        )}
        <div ref={endRef} />
      </div>

      {detail.thread.whatsapp ? (
        <div className="border-t px-4 py-3 text-sm text-muted-foreground">
          To rozmowa z MiSKa na WhatsApp. Pisz do MiSKi w WhatsApp, a wiadomości i wysłane pliki pojawią się tutaj.
        </div>
      ) : lockedByOther ? (
        <div className="border-t px-4 py-3 text-sm text-muted-foreground">
          {CASE_UI.takenOverByOther(detail.case!.taken_over_by!.name)}
        </div>
      ) : (
        <div className="space-y-2 border-t px-4 py-3">
          {detail.case && <ReplyChannelHint c={detail.case} />}
          {replyTo && (
            <div className="flex items-start gap-2 rounded-md border-l-4 border-primary bg-muted/60 px-3 py-2 text-xs">
              <CornerUpLeft className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              <button
                type="button"
                className="min-w-0 flex-1 rounded text-left hover:underline"
                onClick={() => jumpTo(replyTo.id)}
              >
                <span className="block font-semibold">Odpowiedź do: {replyTo.mine ? 'Ty' : replyTo.sender}</span>
                <span className="line-clamp-2 whitespace-pre-wrap break-words text-muted-foreground">
                  {replyTo.body ||
                    (replyTo.attachments.length
                      ? `📎 ${replyTo.attachments.map(a => a.file_name).join(', ')}`
                      : 'wiadomość')}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setReplyTo(null)}
                aria-label="Anuluj cytat"
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}
          <Textarea
            ref={inputRef}
            value={body}
            onChange={e => setBody(e.target.value)}
            placeholder="Napisz odpowiedź… (Enter – wyślij, Shift+Enter – nowa linia)"
            rows={2}
            maxLength={10000}
            onKeyDown={e => {
              if (e.key === 'Escape' && replyTo) {
                e.preventDefault()
                setReplyTo(null)
                return
              }
              if (isSendEnter(e)) {
                e.preventDefault()
                if (!sending) send()
              }
            }}
          />
          <FileChips files={files} onRemove={i => setFiles(files.filter((_, j) => j !== i))} />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-3">
              <input
                ref={fileRef}
                type="file"
                multiple
                accept={ACCEPT}
                className="hidden"
                onChange={e => {
                  setFiles(pickFiles(e.target.files, files))
                  e.target.value = ''
                }}
              />
              <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
                <Paperclip className="mr-2 h-4 w-4" />
                Dołącz plik
              </Button>
              {files.length > 0 && (
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox checked={needsSignature} onCheckedChange={v => setNeedsSignature(v === true)} />
                  Do podpisu
                </label>
              )}
            </div>
            <Button size="sm" onClick={() => send()} disabled={sending || (!body.trim() && !files.length)}>
              {sending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
              Wyślij
            </Button>
          </div>
        </div>
      )}

      <SignDialog attachment={signing} onClose={() => setSigning(null)} onDone={props.onChanged} />
    </Card>
  )
}

function AttachmentCard({ a, mine, onSign }: { a: Attachment; mine: boolean; onSign: () => void }) {
  const signedCount = a.signatures.filter(s => s.status === 'signed').length
  const rejected = a.signatures.some(s => s.status === 'rejected')
  return (
    <div className="rounded-lg border bg-background p-2.5 text-foreground">
      <div className="flex items-center gap-2">
        <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
        {a.url ? (
          <a
            href={a.url}
            target="_blank"
            rel="noopener noreferrer"
            className="truncate text-sm font-medium underline-offset-2 hover:underline"
          >
            {a.file_name}
          </a>
        ) : (
          <span className="truncate text-sm">{a.file_name}</span>
        )}
        <span className="shrink-0 text-xs text-muted-foreground">{formatSize(a.file_size)}</span>
      </div>
      {a.needs_signature && (
        <div className="mt-2 space-y-1.5 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            {rejected ? (
              <Badge variant="outline" className="border-red-300 text-red-700 dark:text-red-400">
                Odrzucony
              </Badge>
            ) : a.waiting_for.length === 0 ? (
              <Badge variant="outline" className="border-emerald-300 text-emerald-700 dark:text-emerald-400">
                Podpisany
              </Badge>
            ) : (
              <Badge variant="outline" className="border-amber-300 text-amber-700 dark:text-amber-400">
                Do podpisu ({signedCount}/{signedCount + a.waiting_for.length})
              </Badge>
            )}
            {a.waiting_for.length > 0 && (
              <span className="text-muted-foreground">czeka na: {a.waiting_for.join(', ')}</span>
            )}
          </div>
          {a.signatures.map((s, i) => (
            <div key={i} className="flex items-start gap-1.5">
              {s.status === 'signed' ? (
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
              ) : (
                <XCircle className="mt-0.5 h-3.5 w-3.5 text-red-600" />
              )}
              <span>
                {s.user} {s.status === 'signed' ? 'podpisał(a)' : 'odrzucił(a)'} {formatDate(s.created_at)}
                {s.note ? ` – „${s.note}”` : ''}
                {s.signed_file_url && (
                  <>
                    {' · '}
                    <a href={s.signed_file_url} target="_blank" rel="noopener noreferrer" className="underline">
                      {s.signed_file_name || 'podpisany plik'}
                    </a>
                  </>
                )}
              </span>
            </div>
          ))}
          {a.can_sign && !mine && (
            <Button size="sm" className="mt-1 h-7" onClick={onSign}>
              <FileSignature className="mr-1.5 h-3.5 w-3.5" />
              Podpisz lub odrzuć
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

function SignDialog(props: { attachment: Attachment | null; onClose: () => void; onDone: () => void }) {
  const [note, setNote] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState<'sign' | 'reject' | null>(null)
  const a = props.attachment

  useEffect(() => {
    setNote('')
    setFile(null)
  }, [a?.id])

  const submit = async (action: 'sign' | 'reject') => {
    if (!a) return
    setBusy(action)
    const fd = new FormData()
    fd.set('action', action)
    fd.set('note', note)
    if (file && action === 'sign') fd.set('file', file)
    try {
      const r = await fetch(`/api/messages/attachments/${a.id}/sign`, { method: 'POST', body: fd })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || 'Nie udało się zapisać')
      toast.success(action === 'sign' ? 'Dokument podpisany' : 'Dokument odrzucony')
      props.onClose()
      props.onDone()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <Dialog open={!!a} onOpenChange={o => !o && props.onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Podpis dokumentu</DialogTitle>
          <DialogDescription>
            {a?.file_name}. Kliknięcie „Podpisuję” zapisuje Twoją akceptację z datą i godziną. Jeśli podpisujesz
            Profilem Zaufanym lub podpisem kwalifikowanym, dołącz podpisany plik.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="sign-note">Uwagi (opcjonalnie)</Label>
            <Textarea id="sign-note" value={note} onChange={e => setNote(e.target.value)} rows={2} maxLength={1000} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sign-file">Podpisany plik (opcjonalnie)</Label>
            <Input
              id="sign-file"
              type="file"
              accept={ACCEPT}
              onChange={e => {
                const f = e.target.files?.[0] ?? null
                if (f && f.size > MAX_FILE) {
                  toast.error('Plik jest za duży (najwyżej 4 MB)')
                  e.target.value = ''
                  return
                }
                setFile(f)
              }}
            />
          </div>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => submit('reject')} disabled={!!busy}>
            {busy === 'reject' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Odrzuć
          </Button>
          <Button onClick={() => submit('sign')} disabled={!!busy}>
            {busy === 'sign' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Podpisuję
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function ComposeDialog(props: {
  open: boolean
  onOpenChange: (o: boolean) => void
  companyId: string
  onSent: (threadId: string) => void
}) {
  const [recipients, setRecipients] = useState<Recipient[]>([])
  const [chosen, setChosen] = useState<string[]>([])
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [needsSignature, setNeedsSignature] = useState(false)
  const [sending, setSending] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!props.open) return
    fetch(`/api/messages/recipients?companyId=${encodeURIComponent(props.companyId)}`, { cache: 'no-store' })
      .then(r => r.json())
      .then(d => setRecipients(d.recipients || []))
      .catch(() => setRecipients([]))
  }, [props.open, props.companyId])

  const reset = () => {
    setChosen([])
    setSubject('')
    setBody('')
    setFiles([])
    setNeedsSignature(false)
  }

  const send = async () => {
    setSending(true)
    const fd = new FormData()
    fd.set('companyId', props.companyId)
    fd.set('subject', subject)
    fd.set('body', body)
    fd.set('recipients', JSON.stringify(chosen))
    fd.set('needsSignature', String(needsSignature && files.length > 0))
    files.forEach(f => fd.append('files', f))
    try {
      const r = await fetch('/api/messages/threads', { method: 'POST', body: fd })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || 'Nie udało się wysłać')
      toast.success('Wiadomość wysłana')
      reset()
      props.onSent(d.threadId)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSending(false)
    }
  }

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Nowa wiadomość</DialogTitle>
          <DialogDescription>Możesz napisać do każdej osoby z tej firmy, także do księgowej.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>Do</Label>
            {recipients.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                W tej firmie nie ma jeszcze innych osób. Zaproś je w „Dostępy firmy”.
              </p>
            ) : (
              <div className="max-h-44 space-y-1 overflow-y-auto rounded-md border p-2">
                {recipients.map(r => (
                  <label
                    key={r.id}
                    className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-sm hover:bg-muted"
                  >
                    <Checkbox
                      checked={chosen.includes(r.id)}
                      onCheckedChange={v => setChosen(v === true ? [...chosen, r.id] : chosen.filter(x => x !== r.id))}
                    />
                    <span className="font-medium">{r.name}</span>
                    <span className="truncate text-xs text-muted-foreground">{r.roles.join(', ')}</span>
                  </label>
                ))}
              </div>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="msg-subject">Temat</Label>
            <Input
              id="msg-subject"
              value={subject}
              onChange={e => setSubject(e.target.value)}
              maxLength={200}
              placeholder="np. Umowa do podpisu"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="msg-body">Wiadomość</Label>
            <Textarea id="msg-body" value={body} onChange={e => setBody(e.target.value)} rows={4} maxLength={10000} />
          </div>
          <div className="space-y-2">
            <input
              ref={fileRef}
              type="file"
              multiple
              accept={ACCEPT}
              className="hidden"
              onChange={e => {
                setFiles(pickFiles(e.target.files, files))
                e.target.value = ''
              }}
            />
            <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
              <Paperclip className="mr-2 h-4 w-4" />
              Dołącz plik
            </Button>
            <FileChips files={files} onRemove={i => setFiles(files.filter((_, j) => j !== i))} />
            {files.length > 0 && (
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={needsSignature} onCheckedChange={v => setNeedsSignature(v === true)} />
                Dokument do podpisu (odbiorcy zobaczą przycisk „Podpisz lub odrzuć”)
              </label>
            )}
            <p className="text-xs text-muted-foreground">
              PDF, zdjęcia, Word, Excel, CSV, TXT, XML. Do 4 MB na plik, najwyżej 5 plików.
            </p>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => props.onOpenChange(false)}>
            Anuluj
          </Button>
          <Button
            onClick={send}
            disabled={sending || !chosen.length || !subject.trim() || (!body.trim() && !files.length)}
          >
            {sending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
            Wyślij
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
