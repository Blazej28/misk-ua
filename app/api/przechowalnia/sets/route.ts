import { NextRequest, NextResponse } from 'next/server'
import { errorJson, guardCompanyTires, readBody } from '@/lib/przechowalnia/api'
import { receiveNewSet } from '@/lib/przechowalnia/server'
import { consumeDraft } from '@/lib/przechowalnia/drafts'

export const dynamic = 'force-dynamic'

/** POST /api/przechowalnia/sets — przyjęcie nowego kompletu (numer, miejsce, sezon przechowywania, opłata); draft_id = szkic ze zdjęć z WhatsAppa (zdjęcia przechodzą do kompletu). */
export async function POST(request: NextRequest) {
  const body = await readBody(request)
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await guardCompanyTires(companyId, true)
  if (g.error) return g.error
  const r = await receiveNewSet(companyId!, body, g.actor)
  if ('error' in r) return errorJson(r.error)
  if (typeof body.draft_id === 'string')
    await consumeDraft(companyId!, body.draft_id, r.id, g.actor.id).catch(e =>
      console.error('[przechowalnia/draft]', (e as Error).message),
    )
  return NextResponse.json(r)
}
