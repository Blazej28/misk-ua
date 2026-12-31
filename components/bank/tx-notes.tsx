'use client'

import { Lock, MessageSquarePlus, MessageSquareText } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { RecordComments } from '@/components/comments/record-comments'
import type { CommentCounts } from '@/lib/comments/core'
import { BANK_TX_TAGS, TX_NOTE_TEXTS, bankTxTagLabel } from '@/lib/comments/tags'

/**
 * Opis operacji bankowej dla księgowej: przycisk „Opisz dla księgowej”, podgląd ostatniego opisu w wierszu
 * i okno z historią komentarzy (typy: Zwrot, Błędna płatność, Prywatne…). Zapis w record_comments (target 'bank_tx').
 */
export function TxNoteChip({ counts, onOpen }: { counts?: CommentCounts; onOpen: () => void }) {
  const total = (counts?.client ?? 0) + (counts?.internal ?? 0)
  if (!total || !counts?.last) {
    return (
      <button
        type="button"
        onClick={onOpen}
        className="inline-flex items-center gap-1 rounded-full border border-dashed px-2 py-0.5 text-xs text-muted-foreground hover:border-primary hover:text-foreground"
      >
        <MessageSquarePlus className="h-3 w-3" /> {TX_NOTE_TEXTS.button}
      </button>
    )
  }
  const label = bankTxTagLabel(counts.last.tag)
  const body = counts.last.body === label ? '' : counts.last.body
  return (
    <button
      type="button"
      onClick={onOpen}
      className="inline-flex max-w-full items-center gap-1 rounded-full border border-amber-500/40 bg-amber-50 px-2 py-0.5 text-left text-xs text-amber-900 hover:bg-amber-100 dark:bg-amber-500/10 dark:text-amber-200"
      title={`${counts.last.author_name ?? ''}: ${counts.last.body}`}
    >
      <MessageSquareText className="h-3 w-3 shrink-0" />
      {label && <span className="font-medium">{label}</span>}
      {label && body && <span>·</span>}
      {body && <span className="truncate">{body.length > 80 ? body.slice(0, 79) + '…' : body}</span>}
      {total > 1 && <span className="shrink-0 text-amber-700/80 dark:text-amber-300/80">({total})</span>}
      {(counts.internal ?? 0) > 0 && <Lock className="h-2.5 w-2.5 shrink-0" />}
    </button>
  )
}

export function TxNotesDialog({
  txId,
  title,
  onClose,
  onChange,
}: {
  txId: string
  title: string
  onClose: () => void
  onChange: () => void
}) {
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{TX_NOTE_TEXTS.dialogTitle}</DialogTitle>
          <DialogDescription>{title}</DialogDescription>
        </DialogHeader>
        <p className="text-xs text-muted-foreground">{TX_NOTE_TEXTS.dialogHelp}</p>
        <RecordComments
          type="bank_tx"
          id={txId}
          bare
          tags={BANK_TX_TAGS}
          tagLabel={TX_NOTE_TEXTS.typeLabel}
          onChange={onChange}
        />
      </DialogContent>
    </Dialog>
  )
}
