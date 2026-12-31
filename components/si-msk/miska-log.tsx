'use client'

import { useCallback, useEffect, useState } from 'react'
import { Loader2, RotateCcw, X } from 'lucide-react'
import { toast } from 'sonner'
import { AT, REMINDER_TZ } from '@/lib/si-msk/assistant-actions-texts'
import type { MiskaLogEntry, MiskaUndo } from '@/lib/si-msk/action-log-core'
import { runConfirm } from '@/components/si-msk/miska-confirm'
import { cn } from '@/lib/utils'

/**
 * Etap 10 MiSKi: dziennik działań z „Cofnij”, „pytaj przed każdą zmianą” i to, co MiSKa pamięta o osobie.
 * Cofnięcie = te same API co karty w czacie (uprawnienia osoby). Plik identyczny w PL, SK i UA (teksty w AT).
 */

const errText = async (r: Response | null) =>
  r ? (((await r.json().catch(() => ({}))) as { error?: string }).error ?? `HTTP ${r.status}`) : 'offline'

/** Wykonuje cofnięcie zapisane w dzienniku. */
export async function runUndo(u: MiskaUndo): Promise<{ ok: boolean; text: string }> {
  if (u.kind === 'confirm') return runConfirm(u.action)
  if (u.kind === 'reminder') {
    const r = await fetch(`/api/si-msk/przypomnienia?id=${encodeURIComponent(u.id)}`, { method: 'DELETE' }).catch(
      () => null,
    )
    return r?.ok ? { ok: true, text: AT.reminderCancelled } : { ok: false, text: AT.confirmFailed(await errText(r)) }
  }
  const r = await fetch('/api/si-msk/cofnij', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ op: u.op, arg: u.arg, companyId: u.companyId }),
  }).catch(() => null)
  return r?.ok ? { ok: true, text: AT.undoDone } : { ok: false, text: AT.confirmFailed(await errText(r)) }
}

/** Zapis do dziennika działania potwierdzonego w przeglądarce (karta „Zapisz / Wyślij”). */
export function logClientAction(companyId: string | null | undefined, label: string, undo: MiskaUndo | null) {
  void fetch('/api/si-msk/dziennik', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ companyId: companyId ?? null, label, undo }),
  }).catch(() => {})
}

/** Oznacza wpis jako cofnięty – po id albo po treści cofnięcia (gdy cofnięto z karty w czacie). */
export function markLogUndone(by: { id: string } | { match: MiskaUndo }) {
  void fetch('/api/si-msk/dziennik', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(by),
  }).catch(() => {})
}

const when = (iso: string) => {
  const d = new Date(iso)
  const today =
    new Date().toLocaleDateString('sv-SE', { timeZone: REMINDER_TZ }) ===
    d.toLocaleDateString('sv-SE', { timeZone: REMINDER_TZ })
  return d.toLocaleString(AT.logLocale, {
    timeZone: REMINDER_TZ,
    ...(today ? {} : { day: '2-digit', month: '2-digit' }),
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function MiskaLogPanel({ onClose }: { onClose: () => void }) {
  const [items, setItems] = useState<MiskaLogEntry[] | null>(null)
  const [memory, setMemory] = useState<string[]>([])
  const [askFirst, setAskFirst] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    const r = await fetch('/api/si-msk/dziennik', { cache: 'no-store' }).catch(() => null)
    const d = r?.ok ? ((await r.json()) as { items: MiskaLogEntry[]; memory: string[]; askFirst: boolean }) : null
    setItems(d?.items ?? [])
    setMemory(d?.memory ?? [])
    setAskFirst(!!d?.askFirst)
  }, [])
  useEffect(() => {
    void load()
  }, [load])

  const undo = async (e: MiskaLogEntry) => {
    if (!e.undo || e.undone_at) return
    setBusy(e.id)
    const r = await runUndo(e.undo)
    setBusy(null)
    if (!r.ok) return toast.error(r.text)
    markLogUndone({ id: e.id })
    setItems(l => (l ?? []).map(x => (x.id === e.id ? { ...x, undone_at: new Date().toISOString() } : x)))
    toast.success(r.text)
  }

  const put = async (body: { askFirst?: boolean; forget?: string }) => {
    const r = await fetch('/api/si-msk/dziennik', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).catch(() => null)
    if (!r?.ok) return toast.error(AT.confirmFailed(await errText(r)))
    const d = (await r.json()) as { memory: string[]; askFirst: boolean }
    setMemory(d.memory)
    setAskFirst(d.askFirst)
  }

  return (
    <div className="flex-1 space-y-3 overflow-y-auto bg-muted/30 px-3 py-3 text-[12.5px] leading-snug">
      <div className="flex items-center justify-between">
        <span className="font-semibold">{AT.logTitle}</span>
        <button
          type="button"
          onClick={onClose}
          aria-label={AT.logClose}
          title={AT.logClose}
          className="rounded-full p-1 hover:bg-muted"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <label className="flex cursor-pointer items-start gap-2 rounded-xl bg-card px-3 py-2 ring-1 ring-border/60">
        <input
          type="checkbox"
          className="mt-0.5"
          checked={askFirst}
          onChange={e => void put({ askFirst: e.target.checked })}
        />
        <span>
          <span className="font-medium">{AT.askFirstLabel}</span>
          <span className="block text-[11px] text-muted-foreground">{AT.askFirstHint}</span>
        </span>
      </label>

      <div className="space-y-1.5">
        {items === null ? (
          <Loader2 className="mx-auto h-4 w-4 animate-spin text-muted-foreground" />
        ) : items.length === 0 ? (
          <p className="text-muted-foreground">{AT.logEmpty}</p>
        ) : (
          items.map(e => (
            <div key={e.id} className="flex items-start gap-2 rounded-xl bg-card px-3 py-2 ring-1 ring-border/60">
              <span className="w-[68px] shrink-0 text-[11px] tabular-nums text-muted-foreground">
                {when(e.created_at)}
              </span>
              <span className={cn('min-w-0 flex-1 break-words', e.undone_at && 'line-through opacity-60')}>
                {e.label}
              </span>
              {e.undone_at ? (
                <span className="shrink-0 text-[11px] text-muted-foreground">{AT.logUndone}</span>
              ) : e.undo ? (
                <button
                  type="button"
                  disabled={busy === e.id}
                  onClick={() => void undo(e)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-full border border-primary/40 px-2 py-0.5 text-[11px] text-primary hover:bg-primary/10 disabled:opacity-50"
                >
                  {busy === e.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <RotateCcw className="h-3 w-3" />}
                  {AT.logUndo}
                </button>
              ) : (
                <span className="shrink-0 text-[11px] text-muted-foreground">{AT.logNoUndo}</span>
              )}
            </div>
          ))
        )}
      </div>

      <div className="space-y-1.5">
        <span className="font-semibold">{AT.memoryTitle}</span>
        {memory.length === 0 ? (
          <p className="text-[11.5px] text-muted-foreground">{AT.memoryEmpty}</p>
        ) : (
          memory.map(m => (
            <div key={m} className="flex items-start gap-2 rounded-xl bg-card px-3 py-1.5 ring-1 ring-border/60">
              <span className="min-w-0 flex-1 break-words">{m}</span>
              <button
                type="button"
                onClick={() => void put({ forget: m })}
                aria-label={AT.memoryForget}
                title={AT.memoryForget}
                className="shrink-0 rounded-full p-0.5 text-muted-foreground hover:bg-muted"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  )
}
