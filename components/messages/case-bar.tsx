'use client'

import { useEffect, useState } from 'react'
import { Bot, Clock, Hand, Lock, MessageCircle, Monitor, RotateCcw, Undo2, XCircle } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  CASE_STATUSES,
  formatWaiting,
  isOverdue,
  isWaiting,
  waitingMinutes,
  type AuthorKind,
  type CaseStatus,
} from '@/lib/messages/case-core'
import { AUTHOR_LABELS, CASE_STATUS_LABELS, CASE_TIME_UNITS, CASE_UI, CHANNEL_LABELS } from '@/lib/messages/case-texts'

/** Sprawa klienta w Wiadomościach (dane z GET /api/messages/threads/{id}). */
export interface CaseInfo {
  status: CaseStatus
  channel: 'whatsapp' | 'app'
  client: string | null
  is_client: boolean
  assigned_to: string | null
  taken_over_by: { id: string; name: string } | null
  waiting_since: string | null
  first_response_at: string | null
  wa_window_open: boolean | null
  can_manage: boolean
  move_targets: { id: string; name: string }[]
}

/** Skrót sprawy na liście rozmów. */
export interface CaseListInfo {
  status: CaseStatus
  channel: 'whatsapp' | 'app'
  waiting_since: string | null
  taken_over_by: string | null
  mine: boolean
}

const STATUS_STYLE: Record<CaseStatus, string> = {
  new: 'border-sky-400 text-sky-700 dark:text-sky-300',
  waiting_accountant: 'border-amber-400 bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300',
  in_progress: 'border-violet-400 bg-violet-50 text-violet-800 dark:bg-violet-500/10 dark:text-violet-300',
  answered: 'border-emerald-400 text-emerald-700 dark:text-emerald-300',
  closed: 'border-muted-foreground/40 text-muted-foreground',
}

/** Odświeża co 30 s, żeby licznik oczekiwania „szedł”. */
function useNow(ms = 30_000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(t)
  }, [ms])
  return now
}

export function CaseStatusBadge({ status }: { status: CaseStatus }) {
  return (
    <Badge variant="outline" className={STATUS_STYLE[status]}>
      {CASE_STATUS_LABELS[status]}
    </Badge>
  )
}

export function ChannelBadge({ channel }: { channel: 'whatsapp' | 'app' }) {
  return (
    <Badge variant="outline" className="gap-1 text-muted-foreground">
      {channel === 'whatsapp' ? (
        <MessageCircle className="h-3 w-3 text-emerald-700 dark:text-emerald-400" />
      ) : (
        <Monitor className="h-3 w-3" />
      )}
      {CHANNEL_LABELS[channel]}
    </Badge>
  )
}

/** Licznik czasu oczekiwania klienta na odpowiedź (czerwony po 4 h). */
export function WaitingTimer({ since, status }: { since: string | null; status: CaseStatus }) {
  const now = useNow()
  if (!since || !isWaiting(status)) return null
  const overdue = isOverdue(since, now)
  return (
    <Badge
      variant="outline"
      className={`gap-1 ${overdue ? 'border-red-400 bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300' : 'text-muted-foreground'}`}
    >
      <Clock className="h-3 w-3" />
      {CASE_UI.waiting(formatWaiting(waitingMinutes(since, now), CASE_TIME_UNITS))}
      {overdue ? ` · ${CASE_UI.overdue}` : ''}
    </Badge>
  )
}

/** Znaczki sprawy na liście rozmów. */
export function CaseListBadges({ c }: { c: CaseListInfo }) {
  return (
    <>
      <CaseStatusBadge status={c.status} />
      {c.channel === 'whatsapp' && <ChannelBadge channel="whatsapp" />}
      <WaitingTimer since={c.waiting_since} status={c.status} />
      {c.taken_over_by && (
        <Badge variant="outline" className="gap-1 text-muted-foreground">
          <Hand className="h-3 w-3" />
          {c.mine ? CASE_UI.you : c.taken_over_by}
        </Badge>
      )}
    </>
  )
}

/** Styl dymka wg autora: klient, MiSKa (AI), księgowa, system; notatka wewnętrzna przerywaną ramką. */
export function bubbleClass(kind: AuthorKind | null | undefined, mine: boolean, internal: boolean): string {
  if (internal) return 'border border-dashed border-amber-400 bg-amber-50 text-foreground dark:bg-amber-500/10'
  if (mine) return 'bg-primary text-primary-foreground'
  if (kind === 'ai')
    return 'border border-violet-300 bg-violet-50 text-foreground dark:border-violet-500/40 dark:bg-violet-500/10'
  if (kind === 'accountant')
    return 'border border-emerald-300 bg-emerald-50 text-foreground dark:border-emerald-500/40 dark:bg-emerald-500/10'
  return 'bg-muted'
}

/** Etykieta autora nad dymkiem (np. „MiSKa (AI)”, „Anna Nowak · Księgowa”). */
export function authorLabel(kind: AuthorKind | null | undefined, sender: string, mine: boolean): string {
  if (mine) return CASE_UI.you
  if (kind === 'ai') return AUTHOR_LABELS.ai
  if (kind === 'accountant' || kind === 'client') return `${sender} · ${AUTHOR_LABELS[kind]}`
  return sender
}

export function AiIcon() {
  return <Bot className="mr-1 inline h-3.5 w-3.5 text-violet-600" />
}

export function InternalNote() {
  return (
    <div className="mb-1 flex items-center gap-1 text-[11px] font-medium text-amber-700 dark:text-amber-300">
      <Lock className="h-3 w-3" />
      {CASE_UI.internal}
    </div>
  )
}

/** Pasek sprawy nad rozmową: status, kanał, licznik, kto prowadzi; dla księgowej przyciski. */
export function CaseBar({
  threadId,
  c,
  meId,
  onChanged,
}: {
  threadId: string
  c: CaseInfo
  meId: string | null
  onChanged: () => void
}) {
  const [busy, setBusy] = useState(false)
  const act = async (payload: Record<string, unknown>) => {
    setBusy(true)
    try {
      const r = await fetch(`/api/messages/threads/${threadId}/case`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || 'Błąd')
      onChanged()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const mine = !!c.taken_over_by && c.taken_over_by.id === meId
  const manage = c.can_manage && !c.is_client
  return (
    <div className="space-y-2 border-b bg-muted/30 px-4 py-2">
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <CaseStatusBadge status={c.status} />
        <ChannelBadge channel={c.channel} />
        <WaitingTimer since={c.waiting_since} status={c.status} />
        {c.taken_over_by && (
          <span className="inline-flex items-center gap-1 text-muted-foreground">
            <Hand className="h-3.5 w-3.5" />
            {CASE_UI.takenOverBy(mine ? CASE_UI.you : c.taken_over_by.name)}
          </span>
        )}
        {!c.taken_over_by && c.assigned_to && manage && (
          <span className="text-muted-foreground">· {c.assigned_to}</span>
        )}
      </div>
      {manage && (
        <div className="flex flex-wrap items-center gap-2">
          {!mine && c.status !== 'closed' && (
            <Button
              size="sm"
              variant={c.taken_over_by ? 'outline' : 'default'}
              disabled={busy}
              onClick={() => act({ action: 'take_over' })}
              title={CASE_UI.takeOverHint}
            >
              <Hand className="mr-1.5 h-4 w-4" />
              {CASE_UI.takeOver}
            </Button>
          )}
          {mine && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => act({ action: 'release' })}>
              <Undo2 className="mr-1.5 h-4 w-4" />
              {CASE_UI.release}
            </Button>
          )}
          {c.status !== 'closed' ? (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => act({ action: 'status', status: 'closed' })}
            >
              <XCircle className="mr-1.5 h-4 w-4" />
              {CASE_UI.close}
            </Button>
          ) : (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => act({ action: 'status', status: 'waiting_accountant' })}
            >
              <RotateCcw className="mr-1.5 h-4 w-4" />
              {CASE_UI.reopen}
            </Button>
          )}
          <Select value={c.status} onValueChange={v => act({ action: 'status', status: v })} disabled={busy}>
            <SelectTrigger className="h-8 w-[200px]" aria-label={CASE_UI.status}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CASE_STATUSES.map(s => (
                <SelectItem key={s} value={s}>
                  {CASE_STATUS_LABELS[s]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {c.move_targets.length > 0 && (
            <Select value="" onValueChange={v => act({ action: 'move', companyId: v })} disabled={busy}>
              <SelectTrigger className="h-8 w-[200px]" aria-label={CASE_UI.move}>
                <SelectValue placeholder={CASE_UI.move} />
              </SelectTrigger>
              <SelectContent>
                {c.move_targets.map(t => (
                  <SelectItem key={t.id} value={t.id}>
                    {t.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
      )}
    </div>
  )
}

/** Podpowiedź nad polem odpowiedzi księgowej: którędy pójdzie odpowiedź (WhatsApp w oknie 24 h / szablon / panel). */
export function ReplyChannelHint({ c }: { c: CaseInfo }) {
  if (!c.can_manage || c.is_client) return null
  const text =
    c.channel === 'whatsapp'
      ? c.wa_window_open === false
        ? CASE_UI.waWindowClosed
        : CASE_UI.waWindowOpen
      : CASE_UI.appReply
  const warn = c.channel === 'whatsapp' && c.wa_window_open === false
  return <p className={`text-xs ${warn ? 'text-amber-700 dark:text-amber-300' : 'text-muted-foreground'}`}>{text}</p>
}

export function DeliveryNote({ delivery }: { delivery: string | null }) {
  if (!delivery || delivery === 'app') return null
  return (
    <div className={`mt-1 text-[11px] ${delivery === 'failed' ? 'text-red-600' : 'opacity-75'}`}>
      {CASE_UI.delivery[delivery] ?? delivery}
    </div>
  )
}
