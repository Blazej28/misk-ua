import { NextRequest } from 'next/server'
import { guardCompanyVehicleHistory, readBody, result } from '@/lib/vehicle-history/api'
import { createWorker, listWorkers } from '@/lib/vehicle-history/server'

export const dynamic = 'force-dynamic'

/** GET ?company_id= — pracownicy, którzy wysyłają zdjęcia aut na WhatsAppie (bez konta w programie). */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompanyVehicleHistory(companyId)
  if (g.error) return g.error
  const r = await listWorkers(companyId!)
  return result('error' in r ? r : { workers: r })
}

/** POST { company_id, name, phone } */
export async function POST(request: NextRequest) {
  const b = await readBody(request)
  const companyId = typeof b.company_id === 'string' ? b.company_id : null
  const g = await guardCompanyVehicleHistory(companyId, true)
  if (g.error) return g.error
  return result(await createWorker(companyId!, b, g.actor), 201)
}
