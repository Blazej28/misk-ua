'use client'

import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Loader2, MessageCircleQuestion, Send } from 'lucide-react'
import { toast } from 'sonner'
import { isFlowStatus, type FlowStatus } from '@/lib/documents/flow'
import { FLOW_STATUS_HINTS, FLOW_STATUS_LABELS, FLOW_TEXTS } from '@/lib/documents/flow-texts'

export const FLOW_STATUS_CLASS: Record<FlowStatus, string> = {
  received: 'bg-blue-100 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300',
  to_verify: 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300',
  to_clarify: 'bg-orange-100 text-orange-800 dark:bg-orange-950/50 dark:text-orange-300',
  approved: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300',
  booked: 'bg-violet-100 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300',
  rejected: 'bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-300',
}

/** Status dokumentu w przepływie klient → księgowa (Otrzymany … Zaksięgowany). */
export function FlowStatusBadge({ status }: { status: string }) {
  if (!isFlowStatus(status)) return <Badge variant="outline">{status}</Badge>
  return (
    <Badge className={FLOW_STATUS_CLASS[status]} title={FLOW_STATUS_HINTS[status]}>
      {FLOW_STATUS_LABELS[status]}
    </Badge>
  )
}

/** Zmiana statusu przez API (lista dokumentów albo faktur z KSeF). */
export async function postFlowStatus(
  items: { kind: 'document' | 'ksef'; id: string }[],
  status: FlowStatus,
  note?: string,
) {
  const res = await fetch('/api/documents/status', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ items, status, note }),
  })
  const j = (await res.json().catch(() => ({}))) as { error?: string; updated?: number }
  if (!res.ok) throw new Error(j.error || FLOW_TEXTS.saveError)
  return j
}

/**
 * „Wymaga wyjaśnienia” u klienta: pytanie księgowej i pole na odpowiedź. Po wysłaniu dokument
 * wraca do księgowej ze statusem „Do weryfikacji”, a księgowa dostaje powiadomienie.
 */
export function ClarifyAnswer({
  documentId,
  note,
  onAnswered,
}: {
  documentId: string
  note: string | null
  onAnswered: () => void
}) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const send = async () => {
    if (!text.trim()) return
    setBusy(true)
    try {
      await postFlowStatus([{ kind: 'document', id: documentId }], 'to_verify', text.trim())
      toast.success(FLOW_TEXTS.answerSent)
      setText('')
      onAnswered()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="rounded-lg border border-orange-300 bg-orange-50 p-3 text-sm dark:border-orange-900 dark:bg-orange-950/30">
      <p className="flex items-center gap-1 font-medium text-orange-800 dark:text-orange-300">
        <MessageCircleQuestion className="h-4 w-4" /> {FLOW_TEXTS.noteFromAccountant}
      </p>
      {note && <p className="mt-1 whitespace-pre-wrap">{note}</p>}
      <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-start">
        <Textarea
          className="min-h-[60px] flex-1 bg-background"
          placeholder={FLOW_TEXTS.answerPlaceholder}
          value={text}
          maxLength={2000}
          onChange={e => setText(e.target.value)}
        />
        <Button size="sm" disabled={busy || !text.trim()} onClick={send}>
          {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Send className="mr-1 h-4 w-4" />}
          {FLOW_TEXTS.answerSend}
        </Button>
      </div>
    </div>
  )
}
