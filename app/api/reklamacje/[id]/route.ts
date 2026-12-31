import { NextRequest, NextResponse } from 'next/server'
import { readBody } from '@/lib/vehicle-history/api'
import { guardModuleRow, moduleResult } from '@/lib/modules/guard'
import { complaintDetails, deleteComplaint, openServiceOrder, updateComplaint } from '@/lib/complaints/server'

export const dynamic = 'force-dynamic'
type Ctx = { params: Promise<{ id: string }> }

export async function GET(_r: NextRequest, { params }: Ctx) {
  const { id } = await params
  const g = await guardModuleRow('complaints', 'complaints', id)
  if (g.error) return g.error
  const r = await complaintDetails(g.companyId, id)
  return r ? moduleResult('complaints', r) : NextResponse.json({ error: 'Nie znaleziono.' }, { status: 404 })
}

export async function PATCH(request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const g = await guardModuleRow('complaints', 'complaints', id, true)
  return g.error ?? moduleResult('complaints', await updateComplaint(g.companyId, id, await readBody(request)))
}

/** POST — naprawa w module „Zlecenia serwisowe”: zakłada kartę i zwraca jej id. */
export async function POST(_r: NextRequest, { params }: Ctx) {
  const { id } = await params
  const g = await guardModuleRow('complaints', 'complaints', id, true)
  return g.error ?? moduleResult('complaints', await openServiceOrder(g.companyId, id, g.userId))
}

export async function DELETE(_r: NextRequest, { params }: Ctx) {
  const { id } = await params
  const g = await guardModuleRow('complaints', 'complaints', id, true)
  return g.error ?? moduleResult('complaints', await deleteComplaint(g.companyId, id))
}
