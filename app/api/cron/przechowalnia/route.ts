import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/przechowalnia/server'
import { runTireReminders } from '@/lib/przechowalnia/notify'
import { companiesWithModuleDisabled } from '@/lib/modules/server'

/**
 * GET /api/cron/przechowalnia — raz dziennie (uruchamia /api/cron/daily): przypomnienia o sezonowej wymianie opon,
 * o końcu okresu przechowywania i o konieczności zakupu nowych opon. Authorization: Bearer <CRON_SECRET>.
 */
export const maxDuration = 60
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  try {
    const { data } = await db().from('tire_sets').select('company_id').eq('status', 'stored').limit(20000)
    const ids = [...new Set((data ?? []).map(r => r.company_id))]
    const skip = await companiesWithModuleDisabled(ids, 'tire_storage')
    return NextResponse.json(await runTireReminders(Date.now() + 50_000, skip))
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message })
  }
}
