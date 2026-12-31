/**
 * Role na projekcie (opis, kto kim jest na budowie) – podpowiedzi z „Ról w firmie” (company_custom_roles)
 * i gotowych szablonów branży firmy (lib/team-role-templates.ts). Rola na projekcie NIE nadaje uprawnień.
 */
import { companyIndustry, listCustomRoles } from '@/lib/team-roles-server'
import { roleTemplatesFor } from '@/lib/team-role-templates'
import { matchRole } from './team-core'
import type { ProjectRole } from './service'

async function sources(companyId: string) {
  const [custom, industry] = await Promise.all([
    listCustomRoles(companyId),
    companyIndustry(companyId).catch(() => null),
  ])
  return { custom, templates: industry ? roleTemplatesFor(industry).map(t => t.name) : [] }
}

/** Nazwy ról do podpowiedzi (własne role firmy, potem szablony branży), bez powtórzeń. */
export async function projectRoleNames(companyId: string): Promise<string[]> {
  const { custom, templates } = await sources(companyId)
  const seen = new Set<string>()
  return [...custom.map(r => r.name), ...templates].filter(n => {
    const k = n.toLowerCase()
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

/** Rola z tekstu: własna rola firmy (z jej id), szablon branży albo opis wpisany ręcznie. */
export async function resolveProjectRole(companyId: string, text: string): Promise<ProjectRole | null> {
  if (!text.trim()) return null
  const { custom, templates } = await sources(companyId)
  return matchRole(text, custom, templates)
}
