'use client'

import { MailOpen, Search, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { MT } from '@/lib/mail/texts'
import { MessageRow } from '@/components/mail/mail-list'
import type { MailAppState } from './use-mail-app'

export function MailListPanel({ a }: { a: MailAppState }) {
  const {
    folder,
    folders,
    setFolder,
    items,
    page,
    hasMore,
    listBusy,
    listError,
    q,
    setQ,
    setQuery,
    selId,
    prefs,
    listW,
    listH,
    currentFolder,
    loadList,
    shown,
    openMessage,
    setFlagsFor,
    removeById,
    pane,
    compact,
    showMsgOnly,
    unreadInFolder,
    readOnly,
  } = a
  return (
    <section
      className={`flex min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl border bg-card shadow-sm ${showMsgOnly ? (pane === 'off' ? 'hidden' : 'hidden md:flex') : 'flex'}`}
      style={pane === 'right' ? { width: listW } : pane === 'bottom' ? { height: listH } : undefined}
    >
      <div className="flex items-center gap-2 border-b px-3 py-2.5">
        <select
          className="h-9 max-w-[45%] rounded-lg border bg-background px-2 text-sm md:hidden"
          value={folder ?? ''}
          onChange={e => setFolder(e.target.value)}
        >
          {folders.map(f => (
            <option key={f.id} value={f.id}>
              {f.name}
              {f.unread ? ` (${f.unread})` : ''}
            </option>
          ))}
        </select>
        <div className="hidden min-w-0 flex-1 md:block">
          <div className="truncate text-[15px] font-semibold leading-tight">{currentFolder?.name ?? ''}</div>
          <div className="text-[11.5px] text-muted-foreground">
            {unreadInFolder > 0 ? MT.unreadCount(unreadInFolder) : MT.allRead}
          </div>
        </div>
        <form
          className="relative min-w-0 flex-1 md:max-w-[220px]"
          onSubmit={e => {
            e.preventDefault()
            setQuery(q.trim())
          }}
        >
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={q}
            onChange={e => (setQ(e.target.value), !e.target.value && setQuery(''))}
            placeholder={MT.search}
            className="h-9 w-full rounded-xl border-0 bg-foreground/[0.05] pl-8 pr-7 text-sm outline-none ring-primary/40 placeholder:text-muted-foreground/80 focus:bg-background focus:ring-2"
          />
          {q && (
            <button
              type="button"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              onClick={() => (setQ(''), setQuery(''))}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </form>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {listError && <p className="p-4 text-sm text-red-700 dark:text-red-300">{listError}</p>}
        {!listError && !listBusy && !shown.length && (
          <div className="flex flex-col items-center gap-2 p-10 text-center text-sm text-muted-foreground">
            <MailOpen className="h-8 w-8 opacity-50" />
            {MT.emptyFolder}
          </div>
        )}
        {shown.map(it => (
          <MessageRow
            key={it.id}
            it={it}
            selected={it.id === selId}
            compact={compact}
            avatars={prefs.avatars}
            previewText={prefs.previewText}
            showTo={currentFolder?.role === 'sent' || currentFolder?.role === 'drafts'}
            readOnly={readOnly}
            onOpen={() => openMessage(it)}
            onFlag={() => setFlagsFor(it.id, { flagged: !it.flagged })}
            onSeen={() => setFlagsFor(it.id, { seen: !it.seen })}
            onDelete={() => removeById(it.id)}
          />
        ))}
        {listBusy && (
          <div className="space-y-px">
            {Array.from({ length: items.length ? 2 : 7 }).map((_, k) => (
              <div key={k} className="flex animate-pulse gap-3 px-4 py-3">
                {prefs.avatars && <div className="h-9 w-9 rounded-full bg-foreground/[0.07]" />}
                <div className="flex-1 space-y-2 py-0.5">
                  <div className="h-3 w-1/3 rounded bg-foreground/[0.08]" />
                  <div className="h-3 w-4/5 rounded bg-foreground/[0.06]" />
                </div>
              </div>
            ))}
          </div>
        )}
        {hasMore && !listBusy && (
          <div className="p-3 text-center">
            <Button size="sm" variant="ghost" className="rounded-xl" onClick={() => loadList(page + 1, true)}>
              {MT.loadMore}
            </Button>
          </div>
        )}
      </div>
    </section>
  )
}
