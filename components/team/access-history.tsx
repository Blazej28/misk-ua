'use client'

import { APP_LOCALE } from '@/lib/country'
import { useEffect, useMemo, useState } from 'react'
import { KeyRound, Loader2 } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  accessLabel,
  AGENCY_ROLE_LABELS,
  MODULE_LEVEL_LABELS,
  PERMISSIONS,
  PERSON_MODULES,
  type ModuleLevel,
} from '@/lib/team'
import { TMT } from '@/lib/mail/team-access-texts'
import { groupAccessHistory, type AccessEntry, type InviteGroup } from '@/lib/access-history-group'

type Entry = AccessEntry

const LOCALE = 'uk-UA'
const T = {
  title: 'Історія доступів',
  description:
    'Хто й коли запросив особу до компанії, коли особа прийняла запрошення (один запис на особу), кому змінили роль чи дозволи та в кого забрали доступ. Історія записується з 08.12.2026 (попередні запрошення перенесено зі списку запрошень).',
  loading: 'Завантаження…',
  error: 'Не вдалося завантажити історію доступів',
  empty: 'Від запуску історії змін доступу не було.',
  actions: {
    invited: 'Запрошення',
    invite_revoked: 'Скасоване запрошення',
    granted: 'Наданий доступ',
    changed: 'Зміна дозволів',
    removed: 'Забраний доступ',
    share_confirmed: 'Підтверджене надання доступу',
    exported: 'Eksport danych',
    support_viewed: 'Перегляд підтримки MiSK',
  } as Record<string, string>,
  items: 'pozycji',
  by: 'виконав(ла):',
  system: 'MiSK',
  support: 'підтримка MiSK',
  cascade: 'разом із бухгалтеркою, яка надала цей доступ',
  added: 'додано',
  removedPerms: 'забрано',
  more: 'Показати більше',
  // Zaproszenie i jego przyjęcie / anulowanie pokazujemy jako jeden wpis na osobę
  states: {
    accepted: 'Наданий доступ',
    pending: 'Запрошення – очікує',
    expired: 'Запрошення прострочене',
    revoked: 'Скасоване запрошення',
  } as Record<string, string>,
  invitedBy: 'Запрошення',
  acceptedAt: 'Прийнято',
  waiting: 'Очікує на прийняття',
  validUntil: 'посилання дійсне до',
  expiredAt: 'Посилання прострочене',
  revokedAt: 'Скасовано',
}

const PERM_LABEL = new Map<string, string>([
  ...PERMISSIONS.map(p => [p.key, p.label] as [string, string]),
  // Poziomy modułów osoby („module:projects:view” → „Projekty…: Tylko podgląd”)
  ...PERSON_MODULES.flatMap(m =>
    (['full', 'view', 'none'] as ModuleLevel[]).map(
      l => [`module:${m.key}:${l}`, `${m.label}: ${MODULE_LEVEL_LABELS[l]}`] as [string, string],
    ),
  ),
])

const permName = (p: string) =>
  p.startsWith('agency:foreman:')
    ? `${AGENCY_ROLE_LABELS.foreman} (projekt)`
    : p === 'agency:recruiter'
      ? AGENCY_ROLE_LABELS.recruiter
      : p.startsWith('agency:of:')
        ? 'Wybrana agencja (Agencja pracy)'
        : (PERM_LABEL.get(p) ?? p)

function permsDiff(before: string[] | null, after: string[] | null): string | null {
  if (!before || !after) return null
  const add = [...new Set(after.filter(p => !before.includes(p)).map(permName))]
  const del = [...new Set(before.filter(p => !after.includes(p)).map(permName))]
  const parts = [
    add.length ? `${T.added}: ${add.join(', ')}` : '',
    del.length ? `${T.removedPerms}: ${del.join(', ')}` : '',
  ].filter(Boolean)
  return parts.length ? parts.join('; ') : null
}

const when = (iso: string) => new Date(iso).toLocaleString(LOCALE, { dateStyle: 'short', timeStyle: 'short' })
const day = (iso: string) => new Date(iso).toLocaleDateString(LOCALE)
const byWho = (e: Entry) => (e.source === 'superadmin' ? T.support : e.who || T.system)

function inviteLines(g: InviteGroup): { text: string; tone?: 'wait' }[] {
  const lines: { text: string; tone?: 'wait' }[] = [
    { text: `${T.invitedBy}: ${when(g.invite.at)} · ${T.by} ${byWho(g.invite)}` },
  ]
  if (g.state === 'accepted') {
    if (g.outcome) lines.push({ text: `${T.acceptedAt}: ${when(g.outcome.at)}` })
  } else if (g.state === 'revoked') {
    if (g.outcome) lines.push({ text: `${T.revokedAt}: ${when(g.outcome.at)} · ${T.by} ${byWho(g.outcome)}` })
  } else if (g.state === 'expired') {
    lines.push({
      text: g.invite.inviteExpiresAt ? `${T.expiredAt}: ${day(g.invite.inviteExpiresAt)}` : T.states.expired,
    })
  } else {
    lines.push({
      text: g.invite.inviteExpiresAt ? `${T.waiting} (${T.validUntil} ${day(g.invite.inviteExpiresAt)})` : T.waiting,
      tone: 'wait',
    })
  }
  return lines
}

const mailLevelName = (l: string) => TMT.levels[l as keyof typeof TMT.levels] ?? l
/** „Skrzynka biuro@firma.pl: Brak dostępu → Tylko podgląd” (w zaproszeniu sam nadany poziom). */
const mailboxLines = (e: Entry) =>
  (e.mailboxes ?? []).map(
    m =>
      `${TMT.historyMailbox} ${m.email}: ${e.action === 'invited' ? '' : `${mailLevelName(m.from)} → `}${mailLevelName(m.to)}`,
  )

function detail(e: Entry): string {
  if (e.action === 'exported')
    return [e.scope ?? '', typeof e.count === 'number' ? `${e.count} ${T.items}` : ''].filter(Boolean).join(' · ')
  const role = e.role ? accessLabel(e.role, e.permissions) : ''
  if (e.action === 'changed') {
    const r =
      e.roleBefore && e.roleBefore !== e.role ? `${accessLabel(e.roleBefore, e.permissionsBefore)} → ${role}` : role
    return [r, permsDiff(e.permissionsBefore, e.permissions), ...mailboxLines(e)].filter(Boolean).join(' · ')
  }
  return [role, e.cascade ? T.cascade : '', ...mailboxLines(e)].filter(Boolean).join(' · ')
}

/** Firma → Dostępy firmy: historia nadawania i odbierania dostępu (zaproszenia, zmiany uprawnień, odebrania). */
export function AccessHistory({ companyId }: { companyId: string }) {
  const [entries, setEntries] = useState<Entry[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [limit, setLimit] = useState(20)
  const rows = useMemo(() => (entries ? groupAccessHistory(entries) : []), [entries])

  useEffect(() => {
    let alive = true
    setEntries(null)
    setError(null)
    fetch(`/api/team/access-history?companyId=${encodeURIComponent(companyId)}`, { cache: 'no-store' })
      .then(r => r.json())
      .then(d => {
        if (!alive) return
        if (d?.success) setEntries(d.entries ?? [])
        else setError(d?.error || T.error)
      })
      .catch(() => alive && setError(T.error))
    return () => {
      alive = false
    }
  }, [companyId])

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <KeyRound className="h-5 w-5" /> {T.title}
        </CardTitle>
        <CardDescription>{T.description}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {error ? (
          <p className="text-sm text-destructive">{error}</p>
        ) : entries === null ? (
          <p className="flex items-center text-sm text-muted-foreground">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" /> {T.loading}
          </p>
        ) : entries.length === 0 ? (
          <p className="text-sm text-muted-foreground">{T.empty}</p>
        ) : (
          <>
            <ul className="divide-y text-sm">
              {rows.slice(0, limit).map(r => {
                if (r.kind === 'invite') {
                  const person = r.state === 'accepted' && r.outcome ? r.outcome : r.invite
                  const whom = person.whom ?? r.invite.whom ?? r.invite.email
                  const email = person.email ?? r.invite.email
                  return (
                    <li key={r.id} className="flex flex-col gap-0.5 py-2 sm:flex-row sm:items-start sm:gap-4">
                      <span className="shrink-0 tabular-nums text-muted-foreground sm:w-36">{when(r.at)}</span>
                      <span
                        className={`shrink-0 font-medium sm:w-44 ${r.state === 'pending' ? 'text-amber-700 dark:text-amber-400' : ''}`}
                      >
                        {T.states[r.state]}
                      </span>
                      <span className="min-w-0 break-words">
                        <span className="font-medium">{whom ?? '—'}</span>
                        {email && whom !== email && <span className="text-muted-foreground"> ({email})</span>}
                        {detail(r.invite) && (
                          <span className="block text-xs text-muted-foreground">{detail(r.invite)}</span>
                        )}
                        {inviteLines(r).map((l, i) => (
                          <span
                            key={i}
                            className={`block text-xs ${l.tone === 'wait' ? 'text-amber-700 dark:text-amber-400' : 'text-muted-foreground'}`}
                          >
                            {l.text}
                          </span>
                        ))}
                      </span>
                    </li>
                  )
                }
                const e = r.entry
                return (
                  <li key={r.id} className="flex flex-col gap-0.5 py-2 sm:flex-row sm:items-start sm:gap-4">
                    <span className="shrink-0 tabular-nums text-muted-foreground sm:w-36">{when(e.at)}</span>
                    <span className="shrink-0 font-medium sm:w-44">{T.actions[e.action] ?? e.action}</span>
                    <span className="min-w-0 break-words">
                      <span className="font-medium">{e.whom ?? '—'}</span>
                      {e.email && e.whom !== e.email && <span className="text-muted-foreground"> ({e.email})</span>}
                      {detail(e) && <span className="block text-xs text-muted-foreground">{detail(e)}</span>}
                      <span className="block text-xs text-muted-foreground">
                        {T.by} {byWho(e)}
                      </span>
                    </span>
                  </li>
                )
              })}
            </ul>
            {rows.length > limit && (
              <button
                type="button"
                className="text-sm font-medium text-primary hover:underline"
                onClick={() => setLimit(l => l + 50)}
              >
                {T.more}
              </button>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}
