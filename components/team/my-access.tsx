'use client'

import { Check, Eye, KeyRound, Loader2, Minus } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { useCompanyAccess } from '@/lib/use-company-access'
import { MODULE_LEVEL_LABELS, PERMISSIONS, PERSON_MODULES, memberRoleLabel, type ModuleLevel } from '@/lib/team'
import { MY_ACCESS_TEXTS as T } from '@/lib/team-access-texts'

function Mark({ level }: { level: ModuleLevel }) {
  if (level === 'full') return <Check className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
  if (level === 'view') return <Eye className="h-4 w-4 shrink-0 text-sky-700 dark:text-sky-400" />
  return <Minus className="h-4 w-4 shrink-0 text-muted-foreground" />
}

/** „Moje dostępy”: każda osoba w firmie widzi swoją rolę, uprawnienia i dostęp do modułów. */
export function MyAccess({ companyId, companyName }: { companyId: string; companyName: string }) {
  const access = useCompanyAccess(companyId)
  if (!access) {
    return (
      <Card>
        <CardContent className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> {T.loading}
        </CardContent>
      </Card>
    )
  }
  const role = access.isSuperAdmin ? 'company_owner' : (access.role ?? '')
  const perms = PERMISSIONS.filter(p => p.key !== 'chief_accountant' || role === 'accountant')
  const mods = PERSON_MODULES.filter(m => access.myModules?.[m.key])
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <KeyRound className="h-5 w-5" /> {T.title}
        </CardTitle>
        <CardDescription>{T.description(companyName)}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">{T.role}:</span>
          <Badge variant="secondary">{memberRoleLabel(role, access.permissions)}</Badge>
        </div>
        {access.ownOnly && <p className="text-sm text-muted-foreground">{T.ownOnly}</p>}
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <p className="mb-1.5 text-sm font-medium">{T.permissions}</p>
            <ul className="space-y-1">
              {perms.map(p => (
                <li key={p.key} className="flex items-start gap-2 text-xs">
                  <Mark level={access.permissions.includes(p.key) ? 'full' : 'none'} />
                  <span className={access.permissions.includes(p.key) ? '' : 'text-muted-foreground'}>{p.label}</span>
                </li>
              ))}
            </ul>
          </div>
          {mods.length > 0 && (
            <div>
              <p className="mb-1.5 text-sm font-medium">{T.modules}</p>
              <ul className="space-y-1">
                {mods.map(m => {
                  const l = access.myModules![m.key] as ModuleLevel
                  return (
                    <li key={m.key} className="flex items-start gap-2 text-xs">
                      <Mark level={l} />
                      <span className={l === 'none' ? 'text-muted-foreground' : ''}>
                        {m.label}
                        {l === 'view' && (
                          <span className="text-muted-foreground"> · {MODULE_LEVEL_LABELS.view.toLowerCase()}</span>
                        )}
                      </span>
                    </li>
                  )
                })}
              </ul>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
