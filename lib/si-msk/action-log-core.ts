import { APP_LOCALE } from '@/lib/country'
import type { MiskaAssistantAction, MiskaConfirmAction } from '@/lib/si-msk/assistant-actions-core'

/**
 * Etap 10 MiSKi: dziennik działań z „Cofnij”. Każda zmiana zrobiona przez MiSKę trafia do miska_action_log
 * z opisem i sposobem cofnięcia (MiskaUndo). Cofnięcie wykonuje przeglądarka tymi samymi API co karty w czacie,
 * więc zawsze w granicach uprawnień osoby. Plik identyczny w PL, SK i UA (bez tekstów kraju).
 */
export type MiskaUndo =
  | { kind: 'confirm'; action: MiskaConfirmAction }
  | { kind: 'change'; op: string; arg: string; companyId: string }
  | { kind: 'reminder'; id: string }

export interface MiskaLogEntry {
  id: string
  label: string
  undo: MiskaUndo | null
  undone_at: string | null
  created_at: string
  company_id: string | null
}

/** Odwrotność potwierdzonej akcji (null = nie da się cofnąć, np. wysłany mail). */
export function undoForConfirm(c: MiskaConfirmAction): MiskaUndo | null {
  if (c.op === 'invoice-paid') return { kind: 'confirm', action: { ...c, paid: !c.paid } }
  if (c.op === 'dunning-plan') return { kind: 'confirm', action: { ...c, plan: c.prev, prev: c.plan } }
  return null
}

/** Wpisy do dziennika z akcji wykonanych od razu na serwerze (bez karty potwierdzenia). */
export function logEntriesFor(
  actions: MiskaAssistantAction[],
  labels: { reminder: (text: string, when: string) => string; switched: (name: string) => string },
) {
  const out: { label: string; undo: MiskaUndo | null; companyId: string | null }[] = []
  for (const a of actions) {
    if (a.type === 'undoable')
      out.push({
        label: a.label,
        undo: { kind: 'change', op: a.op, arg: a.arg, companyId: a.companyId },
        companyId: a.companyId || null,
      })
    else if (a.type === 'reminder')
      out.push({ label: labels.reminder(a.text, a.when), undo: { kind: 'reminder', id: a.id }, companyId: null })
    else if (a.type === 'switch-company')
      out.push({ label: labels.switched(a.name), undo: null, companyId: a.companyId })
  }
  return out
}

export function isUndo(v: unknown): v is MiskaUndo {
  if (!v || typeof v !== 'object') return false
  const o = v as Record<string, unknown>
  if (o.kind === 'reminder') return typeof o.id === 'string'
  if (o.kind === 'change')
    return typeof o.op === 'string' && typeof o.arg === 'string' && typeof o.companyId === 'string'
  if (o.kind === 'confirm')
    return !!o.action && typeof o.action === 'object' && (o.action as { type?: unknown }).type === 'confirm'
  return false
}

/** Tekst dla modelu: ponumerowana lista ostatnich działań. */
export function logText(rows: MiskaLogEntry[], tz: string): string {
  if (!rows.length) return 'Dziennik działań MiSKi jest pusty (ostatnie 14 dni).'
  const fmt = (iso: string) =>
    new Date(iso).toLocaleString(APP_LOCALE, {
      timeZone: tz,
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
  return [
    'Ostatnie działania MiSKi (nr do „cofnij”, najnowsze pierwsze):',
    ...rows.map(
      (r, i) =>
        `${i + 1}. ${fmt(r.created_at)} – ${r.label}${r.undone_at ? ' (cofnięte)' : r.undo ? '' : ' (nie da się cofnąć)'}`,
    ),
  ].join('\n')
}
