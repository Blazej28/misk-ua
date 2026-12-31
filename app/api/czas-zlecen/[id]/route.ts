import { NextRequest } from 'next/server'
import { guardModuleRow, moduleResult } from '@/lib/modules/guard'
import { readBody } from '@/lib/vehicle-history/api'
import { canSeeCosts } from '@/lib/job-time/core'
import { deleteEntry, updateEntry } from '@/lib/job-time/server'

export const dynamic = 'force-dynamic'
type Ctx = { params: Promise<{ id: string }> }

export async function PATCH(request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const g = await guardModuleRow('job_time', 'job_time_entries', id, true)
  if (g.error) return g.error
  const b = await readBody(request)
  return moduleResult('job_time', await updateEntry(g.companyId, id, b, canSeeCosts(g.access)))
}

export async function DELETE(_r: NextRequest, { params }: Ctx) {
  const { id } = await params
  const g = await guardModuleRow('job_time', 'job_time_entries', id, true)
  return g.error ?? moduleResult('job_time', await deleteEntry(g.companyId, id))
}
