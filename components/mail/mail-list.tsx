'use client'

import { Flag, Mail, MailOpen, Paperclip, Reply, Trash2 } from 'lucide-react'
import { MAIL_LOCALE, MT } from '@/lib/mail/texts'
import type { MailAddress, MailListItem } from '@/lib/mail/types'
import { SenderAvatar } from './mail-ui'

const who = (a: MailAddress | null | undefined) => (a ? a.name || a.address : MT.unknownSender)

function shortDate(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  const now = new Date()
  if (d.toDateString() === now.toDateString())
    return d.toLocaleTimeString(MAIL_LOCALE, { hour: '2-digit', minute: '2-digit' })
  return d.toLocaleDateString(MAIL_LOCALE, {
    day: 'numeric',
    month: 'short',
    ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}),
  })
}

/** Wiersz listy: awatar, nadawca, temat, początek treści; po najechaniu – szybkie akcje bez otwierania. */
export function MessageRow({
  it,
  selected,
  compact,
  avatars,
  previewText,
  showTo,
  readOnly,
  onOpen,
  onFlag,
  onSeen,
  onDelete,
}: {
  it: MailListItem
  selected: boolean
  compact: boolean
  avatars: boolean
  previewText: boolean
  showTo: boolean
  /** Sam podgląd skrzynki: bez szybkich akcji (oznaczanie, usuwanie). */
  readOnly?: boolean
  onOpen: () => void
  onFlag: () => void
  onSeen: () => void
  onDelete: () => void
}) {
  const person = showTo ? (it.to[0] ?? null) : it.from
  const name = showTo ? `${MT.to}: ${it.to.map(who).join(', ')}` : who(it.from)
  const unread = !it.seen
  const quick = readOnly ? null : (
    <div className="absolute right-2 top-1/2 hidden -translate-y-1/2 items-center gap-0.5 rounded-lg border bg-card p-0.5 shadow-md group-hover:flex">
      {[
        { l: it.seen ? MT.markUnread : MT.markRead, i: it.seen ? Mail : MailOpen, f: onSeen },
        { l: it.flagged ? MT.unflag : MT.flag, i: Flag, f: onFlag },
        { l: MT.delete, i: Trash2, f: onDelete },
      ].map(b => (
        <button
          key={b.l}
          type="button"
          title={b.l}
          aria-label={b.l}
          onClick={e => (e.stopPropagation(), b.f())}
          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground"
        >
          <b.i className={`h-3.5 w-3.5 ${b.i === Flag && it.flagged ? 'fill-red-500 text-red-500' : ''}`} />
        </button>
      ))}
    </div>
  )
  const marks = (
    <>
      {it.answered && <Reply className="h-3 w-3 shrink-0 text-muted-foreground" />}
      {it.flagged && <Flag className="h-3 w-3 shrink-0 fill-red-500 text-red-500" />}
      {it.hasAttachments && <Paperclip className="h-3 w-3 shrink-0 text-muted-foreground" />}
    </>
  )

  return (
    <div
      role="button"
      tabIndex={0}
      data-mail-row={it.id}
      onClick={onOpen}
      onKeyDown={e => e.key === 'Enter' && onOpen()}
      className={`group relative cursor-pointer border-b border-border/60 outline-none transition-colors focus-visible:bg-primary/[0.06] ${
        selected
          ? 'bg-primary/[0.09]'
          : unread
            ? 'bg-primary/[0.025] hover:bg-foreground/[0.035]'
            : 'hover:bg-foreground/[0.035]'
      }`}
    >
      {(selected || unread) && (
        <span className={`absolute inset-y-0 left-0 w-[3px] ${selected ? 'bg-primary' : 'bg-primary/50'}`} />
      )}
      {compact ? (
        <div className="flex items-center gap-2.5 px-3.5 py-[7px] text-[13px]">
          {avatars && <SenderAvatar addr={person} size={22} />}
          <span className={`w-[32%] shrink-0 truncate ${unread ? 'font-semibold' : 'text-foreground/80'}`}>{name}</span>
          <span className="min-w-0 flex-1 truncate">
            <span className={unread ? 'font-semibold' : ''}>{it.subject || MT.noSubject}</span>
            {previewText && it.preview && <span className="text-muted-foreground"> – {it.preview}</span>}
          </span>
          {marks}
          <span
            className={`shrink-0 text-[11.5px] tabular-nums ${unread ? 'font-semibold text-primary' : 'text-muted-foreground'}`}
          >
            {shortDate(it.date)}
          </span>
        </div>
      ) : (
        <div className="flex gap-3 px-4 py-3">
          {avatars && <SenderAvatar addr={person} size={38} />}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span
                className={`min-w-0 flex-1 truncate text-[14px] ${unread ? 'font-semibold' : 'text-foreground/85'}`}
              >
                {name}
              </span>
              {marks}
              <span
                className={`shrink-0 text-[11.5px] tabular-nums ${unread ? 'font-semibold text-primary' : 'text-muted-foreground'}`}
              >
                {shortDate(it.date)}
              </span>
            </div>
            <div className={`truncate text-[13.5px] ${unread ? 'font-semibold' : 'text-foreground/80'}`}>
              {it.subject || MT.noSubject}
            </div>
            {previewText && it.preview && (
              <div className="mt-0.5 line-clamp-1 text-[12.5px] text-muted-foreground">{it.preview}</div>
            )}
          </div>
        </div>
      )}
      {quick}
    </div>
  )
}
