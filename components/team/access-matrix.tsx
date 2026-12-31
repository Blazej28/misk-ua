'use client'

import { useState } from 'react'
import { Check, Eye, Loader2, Minus, TableProperties } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  MODULE_LEVEL_LABELS,
  PERMISSIONS,
  PERSON_MODULES,
  effectiveModuleLevel,
  isOwnOnlyRole,
  memberRoleLabel,
  type ModuleLevel,
  type Permission,
} from '@/lib/team'
import { isAccountantHiddenModule } from '@/lib/auth/accountant-hidden'
import { MailMatrixRows, type TeamMailAccess } from '@/components/team/mail-access'
import type { ModuleFlags, ModuleKey } from '@/lib/modules'
import { MATRIX_TEXTS as T } from '@/lib/team-access-texts'

export interface MatrixMember {
  id: string
  user_id: string
  name: string
  role: string
  permissions: Permission[]
  modules?: Partial<Record<ModuleKey, ModuleLevel>>
  is_me: boolean
}

type Levels = Partial<Record<ModuleKey, ModuleLevel>>

/** Uprawnienia, które Pracownik (tylko własne dokumenty) może mieć – reszta jest dla niego zablokowana. */
const EMPLOYEE_PERMS: Permission[] = ['documents', 'cash_reports', 'protocols']

/** Kolejny poziom po kliknięciu: Wg roli → Pełny → Podgląd → Brak → Wg roli (tylko poziomy dozwolone dla modułu). */
function nextLevel(current: ModuleLevel | undefined, allowed: ModuleLevel[]): ModuleLevel | undefined {
  const cycle: (ModuleLevel | undefined)[] = [
    undefined,
    ...(['full', 'view', 'none'] as ModuleLevel[]).filter(l => allowed.includes(l)),
  ]
  return cycle[(cycle.indexOf(current) + 1) % cycle.length]
}

function LevelIcon({ level }: { level: ModuleLevel | 'on' | 'off' }) {
  if (level === 'full' || level === 'on')
    return <Check className="h-4 w-4 text-emerald-700 dark:text-emerald-400" aria-label={T.yes} />
  if (level === 'view')
    return <Eye className="h-4 w-4 text-sky-700 dark:text-sky-400" aria-label={MODULE_LEVEL_LABELS.view} />
  return <Minus className="h-4 w-4 text-muted-foreground" aria-label={T.no} />
}

/**
 * Zestawienie „Kto ma jaki dostęp”: wiersze = uprawnienia i moduły, kolumny = osoby.
 * Właściciel / Administrator klika komórkę, żeby nadać lub odebrać dostęp (zapis od razu).
 */
export function AccessMatrix({
  members,
  companyModules,
  canEdit,
  onSave,
  mail,
}: {
  members: MatrixMember[]
  companyModules: ModuleFlags | null
  canEdit: (m: MatrixMember) => boolean
  onSave: (m: MatrixMember, permissions: Permission[], modules: Levels) => Promise<void>
  /** Skrzynki e-mail firmy (Poczta) i kto je widzi. */
  mail: TeamMailAccess
}) {
  const [busy, setBusy] = useState<string | null>(null)
  const modules = PERSON_MODULES.filter(m => !companyModules || companyModules[m.key])
  const people = members

  const save = async (m: MatrixMember, permissions: Permission[], levels: Levels, cell: string) => {
    setBusy(cell)
    try {
      await onSave(m, permissions, levels)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : T.saveError)
    } finally {
      setBusy(null)
    }
  }

  const permLocked = (m: MatrixMember, p: Permission) =>
    m.role === 'company_owner' ||
    (isOwnOnlyRole(m.role) && !EMPLOYEE_PERMS.includes(p)) ||
    (p === 'chief_accountant' && m.role !== 'accountant') ||
    (p === 'site_workers' && m.role === 'accountant')
  const moduleLocked = (m: MatrixMember, k: ModuleKey) =>
    m.role === 'company_owner' || isOwnOnlyRole(m.role) || (m.role === 'accountant' && isAccountantHiddenModule(k))

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <TableProperties className="h-5 w-5" /> {T.title}
        </CardTitle>
        <CardDescription>{T.description}</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <Check className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" /> {MODULE_LEVEL_LABELS.full}
          </span>
          <span className="inline-flex items-center gap-1">
            <Eye className="h-3.5 w-3.5 text-sky-700 dark:text-sky-400" /> {MODULE_LEVEL_LABELS.view}
          </span>
          <span className="inline-flex items-center gap-1">
            <Minus className="h-3.5 w-3.5" /> {MODULE_LEVEL_LABELS.none}
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-500" /> {T.explicit}
          </span>
        </div>
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="bg-muted/50">
                <th className="sticky left-0 z-10 min-w-[220px] bg-muted/95 px-3 py-2 text-left font-medium">
                  {T.function}
                </th>
                {people.map(m => (
                  <th key={m.id} className="min-w-[96px] px-2 py-2 text-center align-bottom font-medium">
                    <div className="truncate" title={m.name}>
                      {m.name.split(' ')[0]}
                      {m.is_me ? ` ${T.me}` : ''}
                    </div>
                    <div className="text-[11px] font-normal text-muted-foreground">
                      {memberRoleLabel(m.role, m.permissions)}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <td
                  colSpan={people.length + 1}
                  className="bg-muted/30 px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground"
                >
                  {T.sectionPermissions}
                </td>
              </tr>
              {PERMISSIONS.map(p => (
                <tr key={p.key} className="border-t">
                  <td className="sticky left-0 z-10 bg-background px-3 py-1.5 text-xs">{p.label}</td>
                  {people.map(m => {
                    const on = m.role === 'company_owner' ? p.key !== 'chief_accountant' : m.permissions.includes(p.key)
                    const locked = permLocked(m, p.key) || !canEdit(m)
                    const cell = `${m.id}:${p.key}`
                    return (
                      <td key={cell} className="px-2 py-1 text-center">
                        <button
                          type="button"
                          disabled={locked || !!busy}
                          title={locked ? T.locked : on ? T.clickRemove : T.clickGrant}
                          className="inline-flex h-7 w-7 items-center justify-center rounded hover:bg-muted disabled:cursor-default disabled:hover:bg-transparent"
                          onClick={() =>
                            save(
                              m,
                              on ? m.permissions.filter(x => x !== p.key) : [...m.permissions, p.key],
                              m.modules ?? {},
                              cell,
                            )
                          }
                        >
                          {busy === cell ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <LevelIcon level={on ? 'on' : 'off'} />
                          )}
                        </button>
                      </td>
                    )
                  })}
                </tr>
              ))}
              <tr>
                <td
                  colSpan={people.length + 1}
                  className="bg-muted/30 px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground"
                >
                  {T.sectionModules}
                </td>
              </tr>
              {modules.map(mod => (
                <tr key={mod.key} className="border-t">
                  <td className="sticky left-0 z-10 bg-background px-3 py-1.5 text-xs">{mod.label}</td>
                  {people.map(m => {
                    const levels = m.modules ?? {}
                    const explicit = levels[mod.key]
                    const eff = effectiveModuleLevel(m.role, m.permissions, levels, mod.key)
                    const locked = moduleLocked(m, mod.key) || !canEdit(m)
                    const cell = `${m.id}:${mod.key}`
                    const next = nextLevel(explicit, mod.levels)
                    return (
                      <td key={cell} className="px-2 py-1 text-center">
                        <button
                          type="button"
                          disabled={locked || !!busy}
                          title={
                            locked
                              ? `${MODULE_LEVEL_LABELS[eff]} · ${T.locked}`
                              : `${MODULE_LEVEL_LABELS[eff]}${explicit ? ` (${T.explicit.toLowerCase()})` : ` (${MODULE_LEVEL_LABELS.role.toLowerCase()})`} · ${T.clickNext}: ${MODULE_LEVEL_LABELS[next ?? 'role']}`
                          }
                          className="relative inline-flex h-7 w-7 items-center justify-center rounded hover:bg-muted disabled:cursor-default disabled:hover:bg-transparent"
                          onClick={() => {
                            const nl = { ...levels }
                            if (next) nl[mod.key] = next
                            else delete nl[mod.key]
                            save(m, m.permissions, nl, cell)
                          }}
                        >
                          {busy === cell ? <Loader2 className="h-4 w-4 animate-spin" /> : <LevelIcon level={eff} />}
                          {explicit && (
                            <span className="absolute right-0.5 top-0.5 h-1.5 w-1.5 rounded-full bg-amber-500" />
                          )}
                        </button>
                      </td>
                    )
                  })}
                </tr>
              ))}
              <MailMatrixRows people={people} mail={mail} icon={l => <LevelIcon level={l} />} />
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">{T.footnote}</p>
      </CardContent>
    </Card>
  )
}
