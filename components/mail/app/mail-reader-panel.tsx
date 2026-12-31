'use client'

import {
  ArrowLeft,
  CalendarPlus,
  Download,
  FileText,
  Flag,
  Forward,
  Image as ImageIcon,
  Loader2,
  Mail,
  MailOpen,
  Reply,
  ReplyAll,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { GT } from '@/lib/gcal/texts'
import { MT } from '@/lib/mail/texts'
import { MailFrame, hasRemoteImages } from '@/components/mail/mail-frame'
import { MailAttachmentBar, MailAttachmentSelect } from '@/components/mail/mail-attachment-bar'
import { NA } from '@/lib/documents/next-actions-texts'
import { IconAction, SenderAvatar } from '@/components/mail/mail-ui'
import { addrList, longDate, sizeLabel } from '@/components/mail/app/mail-app-format'
import type { MailAppState } from './use-mail-app'

export function MailReaderPanel({ a }: { a: MailAppState }) {
  const {
    setSelId,
    msg,
    setMsg,
    msgBusy,
    showImages,
    setShowImages,
    setFlags,
    removeMessage,
    startCompose,
    readOnly,
    attUrl,
    attActions,
    setTextSel,
    openCalendar,
    visibleAttachments,
    pane,
    showMsgOnly,
  } = a
  return (
    <section
      className={`min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border bg-card shadow-sm ${showMsgOnly ? 'flex' : pane === 'off' ? 'hidden' : 'hidden md:flex'}`}
    >
      {msgBusy && (
        <div className="space-y-4 p-6">
          <div className="h-6 w-2/3 animate-pulse rounded bg-foreground/[0.08]" />
          <div className="flex items-center gap-3">
            <div className="h-11 w-11 animate-pulse rounded-full bg-foreground/[0.07]" />
            <div className="flex-1 space-y-2">
              <div className="h-3 w-1/3 animate-pulse rounded bg-foreground/[0.08]" />
              <div className="h-3 w-1/4 animate-pulse rounded bg-foreground/[0.06]" />
            </div>
          </div>
          <div className="h-48 animate-pulse rounded-xl bg-foreground/[0.04]" />
        </div>
      )}
      {!msgBusy && !msg && (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center text-sm text-muted-foreground">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-foreground/[0.04]">
            <MailOpen className="h-8 w-8 opacity-60" />
          </div>
          <div className="font-medium text-foreground/80">{MT.selectMessage}</div>
          <div className="max-w-xs text-xs">{MT.keyboardHint}</div>
        </div>
      )}
      {!msgBusy && msg && (
        <div className="flex min-h-0 flex-1 flex-col">
          {/* Pasek akcji */}
          <div className="flex items-center gap-1 border-b px-2 py-1.5">
            <IconAction
              label={MT.back}
              onClick={() => (setMsg(null), setSelId(null))}
              className={pane === 'off' ? '' : 'md:hidden'}
            >
              <ArrowLeft className="h-4 w-4" />
            </IconAction>
            {readOnly ? (
              <span className="px-1.5 text-xs text-muted-foreground" title={MT.readOnlyNote}>
                {MT.readOnlyBadge}
              </span>
            ) : (
              <div className="flex items-center rounded-xl bg-foreground/[0.04] p-0.5">
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-8 rounded-lg px-2.5"
                  onClick={() => startCompose('reply')}
                >
                  <Reply className="h-4 w-4 lg:mr-1.5" />
                  <span className="hidden lg:inline">{MT.reply}</span>
                </Button>
                <IconAction label={MT.replyAll} onClick={() => startCompose('replyAll')}>
                  <ReplyAll className="h-4 w-4" />
                </IconAction>
                <IconAction label={MT.forward} onClick={() => startCompose('forward')}>
                  <Forward className="h-4 w-4" />
                </IconAction>
              </div>
            )}
            <div className="ml-auto flex items-center gap-0.5">
              <IconAction label={GT.addToCalendar} onClick={openCalendar}>
                <CalendarPlus className="h-4 w-4" />
              </IconAction>
              {!readOnly && (
                <>
                  <IconAction
                    label={msg.flagged ? MT.unflag : MT.flag}
                    active={msg.flagged}
                    onClick={() => setFlags({ flagged: !msg.flagged })}
                  >
                    <Flag className={`h-4 w-4 ${msg.flagged ? 'fill-red-500 text-red-500' : ''}`} />
                  </IconAction>
                  <IconAction label={MT.markUnread} onClick={() => setFlags({ seen: false })}>
                    <Mail className="h-4 w-4" />
                  </IconAction>
                  <IconAction label={MT.delete} onClick={removeMessage} className="hover:!text-red-600">
                    <Trash2 className="h-4 w-4" />
                  </IconAction>
                </>
              )}
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {/* Nagłówek wiadomości */}
            <div className="space-y-4 px-5 pb-4 pt-5">
              <h2 className="text-xl font-semibold leading-snug tracking-tight">{msg.subject || MT.noSubject}</h2>
              <div className="flex items-start gap-3">
                <SenderAvatar addr={msg.from} size={44} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="font-semibold">{msg.from?.name || msg.from?.address || MT.unknownSender}</span>
                    {msg.from?.name && (
                      <span className="truncate text-sm text-muted-foreground">&lt;{msg.from.address}&gt;</span>
                    )}
                  </div>
                  <div className="mt-0.5 text-[13px] text-muted-foreground">
                    {!!msg.to.length && (
                      <div className="truncate" title={addrList(msg.to)}>
                        {MT.to}: {addrList(msg.to)}
                      </div>
                    )}
                    {!!msg.cc.length && (
                      <div className="truncate" title={addrList(msg.cc)}>
                        {MT.cc}: {addrList(msg.cc)}
                      </div>
                    )}
                  </div>
                </div>
                <div className="shrink-0 text-right text-xs text-muted-foreground">{longDate(msg.date)}</div>
              </div>
              {!!visibleAttachments.length && (
                <div className="space-y-2">
                  <MailAttachmentBar
                    count={visibleAttachments.length}
                    selected={attActions.selected.size}
                    busy={attActions.busy.size > 0}
                    onAll={() => attActions.analyze(visibleAttachments)}
                    onSelected={() => attActions.analyze(visibleAttachments.filter(a => attActions.selected.has(a.id)))}
                    onClear={attActions.clear}
                  />
                  <div className="flex flex-wrap gap-2">
                    {visibleAttachments.map(a => (
                      <div
                        key={a.id}
                        className={`group flex max-w-full items-center gap-2 rounded-xl border bg-background/60 py-2 pl-2 pr-1.5 transition hover:border-primary/40 hover:shadow-sm ${attActions.selected.has(a.id) ? 'border-primary/60 ring-1 ring-primary/30' : ''}`}
                      >
                        <MailAttachmentSelect
                          checked={attActions.selected.has(a.id)}
                          anySelected={attActions.selected.size > 0}
                          onToggle={() => attActions.toggle(a.id)}
                        />
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                          {/^image\//.test(a.contentType) ? (
                            <ImageIcon className="h-4 w-4" />
                          ) : (
                            <FileText className="h-4 w-4" />
                          )}
                        </div>
                        <a href={attUrl(a.id, true)} target="_blank" rel="noreferrer" className="min-w-0">
                          <div className="max-w-[200px] truncate text-[13px] font-medium hover:underline">
                            {a.filename}
                          </div>
                          <div className="text-[11px] text-muted-foreground">{sizeLabel(a.size)}</div>
                        </a>
                        <IconAction label={MT.download}>
                          <a
                            href={attUrl(a.id)}
                            className="inline-flex h-8 w-8 items-center justify-center"
                            aria-label={MT.download}
                          >
                            <Download className="h-4 w-4" />
                          </a>
                        </IconAction>
                        <IconAction
                          label={attActions.isSaved(a.id) ? NA.buttonHintSaved : NA.buttonHint}
                          disabled={attActions.busy.has(a.id)}
                          onClick={() => attActions.analyze([a])}
                        >
                          {attActions.busy.has(a.id) ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Sparkles
                              className={`h-4 w-4 ${attActions.isSaved(a.id) ? 'text-emerald-700 dark:text-emerald-400' : 'text-fuchsia-600'}`}
                            />
                          )}
                        </IconAction>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {hasRemoteImages(msg.html) && !showImages && (
                <div className="flex items-center gap-2 rounded-xl bg-foreground/[0.04] px-3 py-2 text-xs text-muted-foreground">
                  <ImageIcon className="h-3.5 w-3.5 shrink-0" />
                  <span className="flex-1">{MT.imagesBlocked}</span>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 rounded-lg px-2.5 text-xs"
                    onClick={() => setShowImages(true)}
                  >
                    {MT.showImages}
                  </Button>
                </div>
              )}
            </div>
            <div className="mx-3 mb-3 h-[max(420px,calc(100%-12rem))] overflow-hidden rounded-xl border bg-white">
              <MailFrame html={msg.html} text={msg.text} showImages={showImages} onSelect={setTextSel} />
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
