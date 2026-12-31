import { allRows, rowsIn } from '@/lib/supabase/fetch-all'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { toMonthlyCost, type MonthlyCost } from './monthly-core'
import { toCost } from './server'

/** Koszty usług wszystkich projektów firmy, po usłudze i miesiącu. */
export async function companyMonthlyCosts(companyId: string): Promise<MonthlyCost[]> {
  const db = createServiceRoleClient()
  const services = await allRows(
    db
      .from('project_services')
      .select('id, project_id, provider, name, projects!inner(name)')
      .eq('company_id', companyId),
  )
  if (services.error) throw new Error(services.error.message)
  const byId = new Map(
    (
      (services.data ?? []) as unknown as {
        id: string
        project_id: string
        provider: string
        name: string
        projects: { name: string }
      }[]
    ).map(s => [s.id, s]),
  )
  const costs = await rowsIn([...byId.keys()], part =>
    db.from('project_service_costs').select('*').in('service_id', part).order('month'),
  )
  if (costs.error) throw new Error(costs.error.message)
  return ((costs.data ?? []) as Record<string, unknown>[]).map(r => {
    const c = toCost(r)
    const s = byId.get(c.service_id)!
    return toMonthlyCost(c, s, s.projects.name)
  })
}
