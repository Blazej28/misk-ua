'use client'

import { useState } from 'react'
import { Loader2, Pencil, Plus, ShieldCheck, Trash2, UserCog } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Checkbox } from '@/components/ui/checkbox'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  ASSIGNABLE_ROLES,
  DEFAULT_PERMISSIONS,
  MODULE_LEVEL_LABELS,
  PERMISSIONS,
  PERSON_MODULES,
  TEAM_ROLE_HINTS,
  TEAM_ROLE_LABELS,
  cleanPermissions,
  effectiveModuleLevel,
  moduleLevels,
  moduleTokens,
  type ModuleLevel,
  type Permission,
  type TeamRole,
} from '@/lib/team'
import type { ModuleFlags, ModuleKey } from '@/lib/modules'
import {
  CUSTOM_ROLE_BASES,
  CUSTOM_ROLE_DESC_MAX,
  CUSTOM_ROLE_NAME_MAX,
  type CustomRole,
  type CustomRoleBase,
} from '@/lib/team-roles'
import { RT } from '@/lib/team-roles-texts'
import {
  TEMPLATE_INDUSTRIES,
  roleTemplatesFor,
  templateAccess,
  templateIndustry,
  type RoleTemplate,
} from '@/lib/team-role-templates'
import type { IndustryKey } from '@/lib/onboarding/rules'
import { MODULES_EDITOR_TEXTS as MT } from '@/lib/team-access-texts'

export type CustomRoleView = CustomRole & { count: number }
type Levels = Partial<Record<ModuleKey, ModuleLevel>>

interface Draft {
  id: string | null
  name: string
  description: string
  base_role: CustomRoleBase
  permissions: Permission[]
  modules: Levels
}

/** Pracownik (tylko własne dokumenty) ma do wyboru tylko te dodatki. */
const EMPLOYEE_EXTRAS: Permission[] = (['cash_reports', 'protocols'] as const).filter(p =>
  PERMISSIONS.some(x => x.key === p),
) as Permission[]

async function call(url: string, init?: RequestInit) {
  const res = await fetch(url, { ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) } })
  const json = await res.json().catch(() => ({}))
  if (!res.ok || json?.success === false) throw new Error(json?.error || 'Nie udało się')
  return json
}

/**
 * „Role w firmie” w Dostępach firmy: gotowe role programu (z liczbą osób) i własne role firmy
 * (tworzenie, edycja, usuwanie). Własną rolę nadaje się w oknie zaproszenia i w „Zmień uprawnienia”.
 */
export function CustomRoles({
  companyId,
  roles,
  memberRoles,
  companyModules,
  industry,
  isOwnerActor,
  canGrantTeam,
  onChanged,
}: {
  companyId: string
  roles: CustomRoleView[]
  /** Role bazowe osób bez własnej roli (do licznika przy gotowych rolach). */
  memberRoles: string[]
  companyModules: ModuleFlags | null
  /** Branża firmy (z rozmowy powitalnej albo PKD) – szablony ról tej branży pokazujemy najpierw. */
  industry?: string | null
  isOwnerActor: boolean
  /** Czy można nadać „Zapraszanie osób i nadawanie uprawnień” (Właściciel / Administrator). */
  canGrantTeam: boolean
  onChanged: () => Promise<void> | void
}) {
  const [draft, setDraft] = useState<Draft | null>(null)
  const [busy, setBusy] = useState(false)
  const [tplIndustry, setTplIndustry] = useState<IndustryKey>(templateIndustry(industry))
  const taken = new Set(roles.map(r => r.name.trim().toLowerCase()))
  const templates = roleTemplatesFor(tplIndustry, { agency: !!companyModules?.work_agency }).filter(
    t => !taken.has(t.name.toLowerCase()),
  )

  const bases = CUSTOM_ROLE_BASES.filter(b => isOwnerActor || b !== 'company_admin')
  const builtIn = (['company_owner', ...ASSIGNABLE_ROLES] as TeamRole[]).filter(r => r !== 'accountant')

  const openNew = () =>
    setDraft({
      id: null,
      name: '',
      description: '',
      base_role: 'viewer',
      permissions: [...DEFAULT_PERMISSIONS.viewer],
      modules: {},
    })
  const openEdit = (r: CustomRoleView) =>
    setDraft({
      id: r.id,
      name: r.name,
      description: r.description ?? '',
      base_role: r.base_role,
      permissions: cleanPermissions(r.access),
      modules: moduleLevels(r.base_role, r.access),
    })

  /** Gotowej roli programu nie zmieniamy (dotyczy wszystkich firm) – „Edytuj jako własną” tworzy jej kopię. */
  const openFromBuiltIn = (base: CustomRoleBase) =>
    setDraft({
      id: null,
      name: TEAM_ROLE_LABELS[base],
      description: TEAM_ROLE_HINTS[base],
      base_role: base,
      permissions: [...DEFAULT_PERMISSIONS[base]],
      modules: {},
    })

  const openTemplate = (t: RoleTemplate) =>
    setDraft({
      id: null,
      name: t.name,
      description: t.description,
      base_role: t.base_role,
      permissions: [...t.permissions],
      modules: t.base_role === 'employee' ? {} : { ...(t.modules ?? {}) },
    })

  const addAllTemplates = async () => {
    setBusy(true)
    let added = 0
    try {
      for (const t of templates) {
        await call('/api/team/roles', {
          method: 'POST',
          body: JSON.stringify({
            companyId,
            name: t.name,
            description: t.description,
            base_role: t.base_role,
            access: templateAccess(t),
          }),
        })
        added++
      }
      toast.success(RT.templatesAdded(added))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Nie udało się')
    } finally {
      setBusy(false)
      if (added) await onChanged()
    }
  }

  const save = async () => {
    if (!draft) return
    setBusy(true)
    try {
      const body = {
        companyId,
        id: draft.id,
        name: draft.name,
        description: draft.description,
        base_role: draft.base_role,
        access: [...draft.permissions, ...moduleTokens(draft.base_role === 'employee' ? {} : draft.modules)],
      }
      const res = await call('/api/team/roles', { method: draft.id ? 'PATCH' : 'POST', body: JSON.stringify(body) })
      toast.success(res.applied ? RT.savedApplied(res.applied) : RT.saved)
      setDraft(null)
      await onChanged()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Nie udało się')
    } finally {
      setBusy(false)
    }
  }

  const remove = async (r: CustomRoleView) => {
    if (!window.confirm(RT.confirmRemove(r.name, r.count))) return
    try {
      await call(`/api/team/roles?companyId=${encodeURIComponent(companyId)}&id=${encodeURIComponent(r.id)}`, {
        method: 'DELETE',
      })
      toast.success(RT.removed)
      await onChanged()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Nie udało się')
    }
  }

  const permChoices = PERMISSIONS.filter(
    p => (p.key as string) !== 'chief_accountant' && (canGrantTeam || p.key !== 'team'),
  )
  const modules = PERSON_MODULES.filter(m => !companyModules || companyModules[m.key])

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 space-y-0 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <CardTitle className="flex items-center gap-2 text-lg">
            <UserCog className="h-5 w-5" /> {RT.cardTitle}
          </CardTitle>
          <CardDescription>{RT.cardDesc}</CardDescription>
        </div>
        <Button size="sm" onClick={openNew}>
          <Plus className="mr-2 h-4 w-4" /> {RT.newRole}
        </Button>
      </CardHeader>
      <CardContent className="grid gap-6 md:grid-cols-2">
        <div className="space-y-2">
          <p className="text-sm font-medium">{RT.custom}</p>
          {roles.length === 0 && <p className="text-sm text-muted-foreground">{RT.noCustom}</p>}
          {roles.map(r => (
            <div key={r.id} className="flex items-start justify-between gap-2 rounded-md border px-3 py-2">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{r.name}</span>
                  <Badge variant="outline" className="text-[11px] font-normal">
                    {RT.people(r.count)}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground">
                  {RT.basedOn(TEAM_ROLE_LABELS[r.base_role])}
                  {r.description ? ` · ${r.description}` : ''}
                </p>
              </div>
              {(isOwnerActor || r.base_role !== 'company_admin') && (
                <div className="flex shrink-0 gap-1">
                  <Button size="icon" variant="ghost" className="h-8 w-8" title={RT.edit} onClick={() => openEdit(r)}>
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8 text-destructive"
                    title={RT.remove}
                    onClick={() => remove(r)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>
        <div className="space-y-2">
          <p className="text-sm font-medium">{RT.builtIn}</p>
          {builtIn.map(r => (
            <div key={r} className="rounded-md bg-muted/40 px-3 py-2">
              <div className="flex flex-wrap items-center gap-2">
                <ShieldCheck className="h-3.5 w-3.5 text-muted-foreground" />
                <span className="text-sm font-medium">{TEAM_ROLE_LABELS[r]}</span>
                <span className="text-[11px] text-muted-foreground">
                  {RT.people(memberRoles.filter(x => x === r).length)}
                </span>
              </div>
              <p className="text-xs text-muted-foreground">{TEAM_ROLE_HINTS[r]}</p>
              {(bases as readonly string[]).includes(r) && (
                <Button
                  size="sm"
                  variant="link"
                  className="h-auto p-0 text-xs"
                  onClick={() => openFromBuiltIn(r as CustomRoleBase)}
                >
                  <Pencil className="mr-1 h-3 w-3" /> {RT.editBuiltIn}
                </Button>
              )}
            </div>
          ))}
        </div>
        <div className="space-y-2 md:col-span-2">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-medium">{RT.templates}</p>
              <p className="text-xs text-muted-foreground">{RT.templatesHint}</p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <Select value={tplIndustry} onValueChange={v => setTplIndustry(templateIndustry(v))}>
                <SelectTrigger className="h-8 w-[240px] text-xs" aria-label={RT.templatesIndustry}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TEMPLATE_INDUSTRIES.map(i => (
                    <SelectItem key={i.key} value={i.key}>
                      {i.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {templates.length > 0 && (
                <Button size="sm" variant="outline" onClick={addAllTemplates} disabled={busy}>
                  {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  {RT.templatesAll(templates.length)}
                </Button>
              )}
            </div>
          </div>
          {templates.length === 0 && <p className="text-sm text-muted-foreground">{RT.templatesNone}</p>}
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {templates.map(t => (
              <button
                key={t.key + t.name}
                type="button"
                onClick={() => openTemplate(t)}
                className="rounded-md border border-dashed px-3 py-2 text-left transition-colors hover:bg-muted/50"
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium">{t.name}</span>
                  <span className="text-[11px] text-primary">{RT.templatesUse}</span>
                </span>
                <span className="block text-xs text-muted-foreground">
                  {RT.basedOn(TEAM_ROLE_LABELS[t.base_role])} · {t.description}
                </span>
              </button>
            ))}
          </div>
        </div>
      </CardContent>

      <Dialog open={!!draft} onOpenChange={o => !o && setDraft(null)}>
        <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{draft?.id ? RT.dialogEdit(draft.name) : RT.dialogNew}</DialogTitle>
            <DialogDescription>{RT.dialogDesc}</DialogDescription>
          </DialogHeader>
          {draft && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="custom-role-name">{RT.name}</Label>
                <Input
                  id="custom-role-name"
                  maxLength={CUSTOM_ROLE_NAME_MAX}
                  placeholder={RT.namePlaceholder}
                  value={draft.name}
                  onChange={e => setDraft({ ...draft, name: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="custom-role-desc">{RT.description}</Label>
                <Textarea
                  id="custom-role-desc"
                  rows={2}
                  maxLength={CUSTOM_ROLE_DESC_MAX}
                  placeholder={RT.descPlaceholder}
                  value={draft.description}
                  onChange={e => setDraft({ ...draft, description: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>{RT.base}</Label>
                <Select
                  value={draft.base_role}
                  onValueChange={v => {
                    const base = v as CustomRoleBase
                    setDraft({ ...draft, base_role: base, permissions: [...DEFAULT_PERMISSIONS[base]], modules: {} })
                  }}
                >
                  <SelectTrigger aria-label={RT.base}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {bases.map(b => (
                      <SelectItem key={b} value={b}>
                        {TEAM_ROLE_LABELS[b]} · {TEAM_ROLE_HINTS[b]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                {(draft.base_role === 'employee'
                  ? permChoices.filter(p => EMPLOYEE_EXTRAS.includes(p.key))
                  : permChoices
                ).map(p => (
                  <label key={p.key} className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={draft.permissions.includes(p.key)}
                      onCheckedChange={c =>
                        setDraft({
                          ...draft,
                          permissions: c
                            ? [...new Set<Permission>([...draft.permissions, p.key])]
                            : draft.permissions.filter(x => x !== p.key),
                        })
                      }
                    />
                    {p.label}
                  </label>
                ))}
              </div>
              {draft.base_role !== 'employee' && modules.length > 0 && (
                <div className="space-y-1.5">
                  <Label>{MT.title}</Label>
                  <p className="text-xs text-muted-foreground">{MT.hint}</p>
                  <div className="divide-y rounded-md border">
                    {modules.map(mod => {
                      const byRole = effectiveModuleLevel(draft.base_role, draft.permissions, {}, mod.key)
                      return (
                        <div key={mod.key} className="flex items-center justify-between gap-2 px-2 py-1">
                          <span className="text-xs">{mod.label}</span>
                          <Select
                            value={draft.modules[mod.key] ?? 'role'}
                            onValueChange={v => {
                              const next = { ...draft.modules }
                              if (v === 'role') delete next[mod.key]
                              else next[mod.key] = v as ModuleLevel
                              setDraft({ ...draft, modules: next })
                            }}
                          >
                            <SelectTrigger className="h-7 w-[170px] text-xs">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="role">
                                {MODULE_LEVEL_LABELS.role} ({MT.roleNow}: {MODULE_LEVEL_LABELS[byRole].toLowerCase()})
                              </SelectItem>
                              {mod.levels.map(l => (
                                <SelectItem key={l} value={l}>
                                  {MODULE_LEVEL_LABELS[l]}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDraft(null)} disabled={busy}>
              {RT.cancel}
            </Button>
            <Button onClick={save} disabled={busy || !draft?.name.trim()}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {RT.save}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
