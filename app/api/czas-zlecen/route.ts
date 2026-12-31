import { NextRequest, NextResponse } from 'next/server'
import { guardModule, moduleResult } from '@/lib/modules/guard'
import { readBody } from '@/lib/vehicle-history/api'
import { isDate } from '@/lib/vehicle-history/core'
import { canSeeCosts } from '@/lib/job-time/core'
import { createEntry, listEntries } from '@/lib/job-time/server'

export const dynamic = 'force-dynamic'

/** GET ?company_id=&od=&do= — godziny z okresu, projekty i zlecenia do wyboru, osoby z ostatnimi stawkami. */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const g = await guardModule('job_time', companyId)
  if (g.error) return g.error
  const [from, to] = [sp.get('od'), sp.get('do')]
  if (!isDate(from) || !isDate(to)) return NextResponse.json({ error: 'Podaj okres.' }, { status: 400 })
  return moduleResult('job_time', await listEntries(companyId!, from, to, canSeeCosts(g.access)))
}

/** POST { company_id, worker, work_date, hours, job, description, cost_rate, bill_rate } — nowy wpis. */
export async function POST(request: NextRequest) {
  const b = await readBody(request)
  const companyId = typeof b.company_id === 'string' ? b.company_id : null
  const g = await guardModule('job_time', companyId, true)
  if (g.error) return g.error
  return moduleResult('job_time', await createEntry(companyId!, b, g.userId, canSeeCosts(g.access)), 201)
}
