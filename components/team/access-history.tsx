'use client'

import { useEffect, useState } from 'react'
import { KeyRound, Loader2 } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { PERMISSIONS, roleLabel } from '@/lib/team'

interface Entry {
  id: string
  at: string
  action: string
  who: string | null
  whom: string | null
  email: string | null
  role: string | null
  roleBefore: string | null
  permissions: string[] | null
  permissionsBefore: string[] | null
  source: string | null
  cascade: boolean
}

const LOCALE = 'uk-UA'
const T = {
  title: 'Історія доступів',
  description:
    'Хто й коли запросив особу до компанії, хто прийняв запрошення, кому змінили роль чи дозволи та в кого забрали доступ. Історія записується з 08.12.2026 (попередні запрошення перенесено зі списку запрошень).',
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
  } as Record<string, string>,
  by: 'виконав(ла):',
  system: 'MiSK',
  support: 'підтримка MiSK',
  cascade: 'разом із бухгалтеркою, яка надала цей доступ',
  added: 'додано',
  removedPerms: 'забрано',
  more: 'Показати більше',
}

const PERM_LABEL = new Map<string, string>(PERMISSIONS.map(p => [p.key, p.label]))

function permsDiff(before: string[] | null, after: string[] | null): string | null {
  if (!before || !after) return null
  const add = after.filter(p => !before.includes(p)).map(p => PERM_LABEL.get(p) ?? p)
  const del = before.filter(p => !after.includes(p)).map(p => PERM_LABEL.get(p) ?? p)
  const parts = [add.length ? `${T.added}: ${add.join(', ')}` : '', del.length ? `${T.removedPerms}: ${del.join(', ')}` : ''].filter(Boolean)
  return parts.length ? parts.join('; ') : null
}

function detail(e: Entry): string {
  const role = e.role ? roleLabel(e.role) : ''
  if (e.action === 'changed') {
    const r = e.roleBefore && e.roleBefore !== e.role ? `${roleLabel(e.roleBefore)} → ${role}` : role
    return [r, permsDiff(e.permissionsBefore, e.permissions)].filter(Boolean).join(' · ')
  }
  return [role, e.cascade ? T.cascade : ''].filter(Boolean).join(' · ')
}

/** Firma → Dostępy firmy: historia nadawania i odbierania dostępu (zaproszenia, zmiany uprawnień, odebrania). */
export function AccessHistory({ companyId }: { companyId: string }) {
  const [entries, setEntries] = useState<Entry[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [limit, setLimit] = useState(20)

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
              {entries.slice(0, limit).map(e => (
                <li key={e.id} className="flex flex-col gap-0.5 py-2 sm:flex-row sm:items-start sm:gap-4">
                  <span className="shrink-0 tabular-nums text-muted-foreground sm:w-36">
                    {new Date(e.at).toLocaleString(LOCALE, { dateStyle: 'short', timeStyle: 'short' })}
                  </span>
                  <span className="shrink-0 font-medium sm:w-44">{T.actions[e.action] ?? e.action}</span>
                  <span className="min-w-0 break-words">
                    <span className="font-medium">{e.whom ?? '—'}</span>
                    {e.email && e.whom !== e.email && <span className="text-muted-foreground"> ({e.email})</span>}
                    {detail(e) && <span className="block text-xs text-muted-foreground">{detail(e)}</span>}
                    <span className="block text-xs text-muted-foreground">
                      {T.by} {e.source === 'superadmin' ? T.support : e.who || T.system}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
            {entries.length > limit && (
              <button type="button" className="text-sm font-medium text-primary hover:underline" onClick={() => setLimit(l => l + 50)}>
                {T.more}
              </button>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}
