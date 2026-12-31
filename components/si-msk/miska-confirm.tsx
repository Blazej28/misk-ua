'use client'

import { useState } from 'react'
import { Check, ExternalLink, Loader2, Undo2, X } from 'lucide-react'
import type { MiskaAssistantAction, MiskaConfirmAction } from '@/lib/si-msk/assistant-actions-core'
import { AT } from '@/lib/si-msk/assistant-actions-texts'
import { GT } from '@/lib/gcal/texts'

/**
 * Etap 2 MiSKi-asystentki: zapis albo wysyłka dopiero po potwierdzeniu człowieka.
 * Przycisk woła te same API co ekran faktury (z uprawnieniami zalogowanej osoby), nic nie dzieje się bez kliknięcia
 * albo „tak” w rozmowie. Plik identyczny w PL, SK i UA (teksty: assistant-actions-texts.ts).
 */
export type ConfirmState = 'pending' | 'running' | 'done' | 'cancelled' | 'error' | 'undone'

export const confirmQuestion = (a: MiskaConfirmAction) =>
  a.op === 'tool-write'
    ? a.question
    : a.op === 'invoice-email'
      ? AT.confirmEmail(a.kind, a.number, a.to)
      : a.op === 'calendar-add'
        ? GT.miskaConfirmAdd(a.event.title, a.when)
        : a.op === 'dunning-plan'
          ? AT.confirmDunning(a.plan.enabled, a.plan.before, a.plan.after)
          : AT.confirmPaid(a.number, a.paid)

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, {
    cache: 'no-store',
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error((d as { error?: string }).error || `HTTP ${r.status}`)
  return d as T
}

/** Wykonuje potwierdzoną akcję. Zwraca tekst wyniku dla rozmowy (sukces albo błąd) i akcje do pokazania (np. „Cofnij”). */
export async function runConfirm(
  a: MiskaConfirmAction,
): Promise<{ ok: boolean; text: string; actions?: MiskaAssistantAction[] }> {
  try {
    if (a.op === 'tool-write') {
      // zapis przygotowany przez MiSKę na serwerze – wykonuje się dopiero teraz, z uprawnieniami tej osoby
      const r = await fetch('/api/si-msk/potwierdz', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: a.pendingId, yes: true }),
      })
      const d = (await r.json().catch(() => ({}))) as {
        text?: string
        error?: string
        actions?: MiskaAssistantAction[]
      }
      if (!r.ok) return { ok: false, text: d.text || AT.confirmFailed(d.error || `HTTP ${r.status}`) }
      return { ok: true, text: d.text || AT.pw.done, actions: Array.isArray(d.actions) ? d.actions : [] }
    }
    if (a.op === 'calendar-add') {
      await call('/api/kalendarz-google/events', { method: 'POST', body: JSON.stringify(a.event) })
      return { ok: true, text: GT.miskaAdded(a.event.title, a.when) }
    }
    if (a.op === 'dunning-plan') {
      // te same pola co ekran Ustawienia → Szablony e-mail: pobierz całość, zmień tylko plan przypomnień
      const cid = encodeURIComponent(a.companyId)
      const cur = await call<{ settings: Record<string, unknown> }>(`/api/invoicing/settings/email?company_id=${cid}`)
      await call('/api/invoicing/settings/email', {
        method: 'PUT',
        body: JSON.stringify({
          ...cur.settings,
          company_id: a.companyId,
          reminders_enabled: a.plan.enabled,
          reminder_before_days: a.plan.before,
          reminder_after_days: a.plan.after,
        }),
      })
      return { ok: true, text: AT.dunningSaved }
    }
    const id = encodeURIComponent(a.invoiceId)
    if (a.op === 'invoice-email') {
      // treść z szablonu firmy – ta sama, którą pokazuje okno „Wyślij e-mailem” na fakturze
      const prep = await call<{ configured: boolean; cc: string; subject: string; body: string }>(
        `/api/invoicing/invoices/${id}/email?kind=${a.kind}`,
      )
      if (prep.configured === false) return { ok: false, text: AT.confirmNoEmail }
      await call(`/api/invoicing/invoices/${id}/email`, {
        method: 'POST',
        body: JSON.stringify({ kind: a.kind, to: a.to, cc: prep.cc, subject: prep.subject, body: prep.body }),
      })
      return { ok: true, text: AT.confirmSent(a.kind, a.number, a.to) }
    }
    await call(`/api/invoicing/invoices/${id}/payment`, { method: 'POST', body: JSON.stringify({ paid: a.paid }) })
    return { ok: true, text: AT.confirmSaved(a.number, a.paid) }
  } catch (e) {
    return { ok: false, text: AT.confirmFailed((e as Error).message) }
  }
}

/** „Anuluj” przy zapisie przygotowanym przez MiSKę – zapis przepada także na serwerze. */
export function cancelConfirm(a: MiskaConfirmAction) {
  if (a.op !== 'tool-write') return
  void fetch('/api/si-msk/potwierdz', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: a.pendingId, yes: false }),
  }).catch(() => {})
}

/** Karta pod odpowiedzią MiSKi: pytanie + „Wyślij / Zapisz”, „Anuluj”, „Otwórz fakturę”. */
export function MiskaConfirmCard({
  action,
  state,
  onConfirm,
  onCancel,
  onOpen,
  onUndo,
}: {
  action: MiskaConfirmAction
  state: ConfirmState
  onConfirm: () => void
  onCancel: () => void
  onOpen: (href: string) => void
  /** „Cofnij” po wykonaniu (tylko zmiana płatności – wysłanego maila nie da się cofnąć) */
  onUndo?: () => void
}) {
  const [hover, setHover] = useState(false)
  const pending = state === 'pending' || state === 'running'
  return (
    <div
      className="mt-2 rounded-xl border border-primary/30 bg-primary/5 p-2.5 text-xs"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      <p className="font-medium text-foreground">{confirmQuestion(action)}</p>
      {pending ? (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={state === 'running'}
            onClick={onConfirm}
            className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-1.5 font-medium text-primary-foreground disabled:opacity-60"
          >
            {state === 'running' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
            {action.op === 'invoice-email' ? AT.confirmSendButton : AT.confirmSaveButton}
          </button>
          <button
            type="button"
            disabled={state === 'running'}
            onClick={onCancel}
            className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 hover:bg-muted disabled:opacity-60"
          >
            <X className="h-3.5 w-3.5" /> {AT.confirmCancelButton}
          </button>
          {action.href && (
            <button
              type="button"
              onClick={() => onOpen(action.href)}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-muted-foreground hover:bg-muted"
            >
              <ExternalLink className="h-3.5 w-3.5" />{' '}
              {action.op === 'calendar-add'
                ? GT.miskaOpenCalendar
                : action.op === 'dunning-plan'
                  ? AT.dunningOpen
                  : action.op === 'tool-write'
                    ? AT.pw.openScreen
                    : AT.confirmOpenButton}
            </button>
          )}
          {hover && <span className="w-full text-[11px] text-muted-foreground">{AT.confirmVoiceHint}</span>}
        </div>
      ) : (
        <p className="mt-1 flex items-center gap-2 text-muted-foreground">
          <span>
            {state === 'done'
              ? AT.confirmDoneLabel
              : state === 'undone'
                ? AT.undoneLabel
                : state === 'cancelled'
                  ? AT.confirmCancelled
                  : AT.confirmErrorLabel}
          </span>
          {state === 'done' && (action.op === 'invoice-paid' || action.op === 'dunning-plan') && onUndo && (
            <button
              type="button"
              onClick={onUndo}
              className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] text-foreground hover:bg-muted"
            >
              <Undo2 className="h-3 w-3" /> {AT.undoButton}
            </button>
          )}
        </p>
      )}
    </div>
  )
}
