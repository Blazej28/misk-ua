import { supportAccessLabel } from '@/lib/support-access'

/**
 * „Dziennik superadmina”: jedna oś czasu z wejść do firm (company_admin_events, superadmin_access)
 * i zmian (superadmin_action_log). Czyste funkcje – testy i ekran.
 */

export interface JournalEntry {
  at: string
  kind: 'wejscie' | 'zmiana'
  actorId: string | null
  actorName: string | null
  companyId: string | null
  companyName: string | null
  /** Dla wejścia: powód; dla zmiany: rodzaj i ścieżka. */
  what: string
  previewUserName: string | null
}

const METHOD_LABEL: Record<string, string> = {
  POST: 'Dodanie / wykonanie',
  PUT: 'Zmiana',
  PATCH: 'Zmiana',
  DELETE: 'Usunięcie',
}

export function actionLabel(method: string, path: string): string {
  return `${METHOD_LABEL[method] ?? method}: ${path.replace(/^\/api\//, '')}`
}

export function mergeJournal(
  access: {
    created_at: string
    actor_id: string | null
    actor_name: string | null
    company_id: string | null
    company_name: string | null
    details: Record<string, unknown> | null
  }[],
  actions: {
    created_at: string
    actor_id: string
    preview_user_id: string | null
    company_id: string | null
    method: string
    path: string
  }[],
  names: { users: Map<string, string>; companies: Map<string, string> },
): JournalEntry[] {
  const out: JournalEntry[] = []
  for (const a of access) {
    const d = (a.details ?? {}) as Record<string, unknown>
    out.push({
      at: a.created_at,
      kind: 'wejscie',
      actorId: a.actor_id,
      actorName: a.actor_name ?? (a.actor_id ? (names.users.get(a.actor_id) ?? null) : null),
      companyId: a.company_id,
      companyName: a.company_name ?? (a.company_id ? (names.companies.get(a.company_id) ?? null) : null),
      what: supportAccessLabel(d as Parameters<typeof supportAccessLabel>[0]),
      previewUserName: typeof d.previewed_user_name === 'string' ? d.previewed_user_name : null,
    })
  }
  for (const a of actions) {
    out.push({
      at: a.created_at,
      kind: 'zmiana',
      actorId: a.actor_id,
      actorName: names.users.get(a.actor_id) ?? null,
      companyId: a.company_id,
      companyName: a.company_id ? (names.companies.get(a.company_id) ?? null) : null,
      what: actionLabel(a.method, a.path),
      previewUserName: a.preview_user_id ? (names.users.get(a.preview_user_id) ?? a.preview_user_id) : null,
    })
  }
  return out.sort((x, y) => (x.at < y.at ? 1 : x.at > y.at ? -1 : 0))
}
