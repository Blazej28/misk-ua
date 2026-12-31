'use client'

import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Label } from '@/components/ui/label'
import { TEAM_ROLE_HINTS, TEAM_ROLE_LABELS, type TeamRole } from '@/lib/team'
import type { CustomRoleView } from '@/components/team/custom-roles'
import type { RoleTemplate } from '@/lib/team-role-templates'
import { RT } from '@/lib/team-roles-texts'
import { applyRolePick, rolePickValue, type RolePick } from '@/lib/team-role-pick'

type Option = { value: string; name: string; hint: string }

/** Pole „Rola”: jedna lista z rolami programu, rolami firmy i gotowymi stanowiskami branży. */
export function RolePicker({
  value,
  roles,
  customRoles,
  templates,
  onPick,
}: {
  value: Pick<RolePick, 'role' | 'customRoleId' | 'template'>
  roles: TeamRole[]
  customRoles: CustomRoleView[]
  templates: RoleTemplate[]
  onPick: (pick: RolePick) => void
}) {
  const groups: { label: string; options: Option[] }[] = [
    {
      label: RT.pickBuiltIn,
      options: roles.map(r => ({ value: `role:${r}`, name: TEAM_ROLE_LABELS[r], hint: TEAM_ROLE_HINTS[r] })),
    },
    {
      label: RT.pickCompanyRoles,
      options: customRoles.map(c => ({ value: `firm:${c.id}`, name: c.name, hint: c.description ?? '' })),
    },
    {
      label: RT.pickTemplates,
      options: templates.map(t => ({ value: `tpl:${t.key}`, name: t.name, hint: t.description })),
    },
  ].filter(g => g.options.length > 0)
  const current = rolePickValue(value)
  const selected = groups.flatMap(g => g.options).find(o => o.value === current)

  return (
    <div className="space-y-1.5">
      <Label htmlFor="role-pick">{RT.pick}</Label>
      <Select
        value={current}
        onValueChange={v => {
          const pick = applyRolePick(v, customRoles, templates)
          if (pick) onPick(pick)
        }}
      >
        <SelectTrigger id="role-pick" className="w-full">
          <SelectValue>{selected?.name ?? TEAM_ROLE_LABELS[value.role]}</SelectValue>
        </SelectTrigger>
        <SelectContent className="max-w-[calc(100vw-2rem)] sm:max-w-lg">
          {groups.map(g => (
            <SelectGroup key={g.label}>
              <SelectLabel className="font-medium">{g.label}</SelectLabel>
              {g.options.map(o => (
                <SelectItem key={o.value} value={o.value} textValue={o.name}>
                  <span className="flex flex-col whitespace-normal">
                    <span>{o.name}</span>
                    {o.hint && <span className="text-xs opacity-80">{o.hint}</span>}
                  </span>
                </SelectItem>
              ))}
            </SelectGroup>
          ))}
        </SelectContent>
      </Select>
      {selected?.hint && <p className="text-xs text-muted-foreground">{selected.hint}</p>}
    </div>
  )
}
