import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import type { Project } from '@/lib/invoicing/projects'
import { budgetLines } from '@/lib/invoicing/project-budget'
import { budgetIcs } from '@/lib/invoicing/project-budget-core'

export const dynamic = 'force-dynamic'

/** GET /api/projects/[id]/budget/ics — etapy budżetu z terminami jako plik kalendarza (Google, Outlook, telefon). */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { data: p } = await createServiceRoleClient().from('projects').select('*').eq('id', id).maybeSingle()
  if (!p) return apiError(404, 'project_not_found')
  const project = p as Project
  const g = await guardCompany(project.company_id, undefined, undefined, 'projects')
  if (g.error) return g.error
  try {
    const ics = budgetIcs(project.name, await budgetLines(id))
    const file =
      project.name
        .replace(/[^\p{L}\p{N}]+/gu, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 60) || 'projekt'
    return new NextResponse(ics, {
      headers: {
        'Content-Type': 'text/calendar; charset=utf-8',
        'Content-Disposition': `attachment; filename="harmonogram.ics"; filename*=UTF-8''${encodeURIComponent(file)}-harmonogram.ics`,
      },
    })
  } catch (e) {
    return dbError((e as Error).message)
  }
}
