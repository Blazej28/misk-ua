import { NextRequest, NextResponse } from 'next/server'
import { mailErrorResponse, noStore, requireMailAccount } from '@/lib/mail/api'
import { withMailSession } from '@/lib/mail/session'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** GET /api/poczta/accounts/[id]/folders — foldery skrzynki z liczbą nieprzeczytanych. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await requireMailAccount(id)
  if (g.error) return g.error
  try {
    return NextResponse.json(
      { folders: await withMailSession(g.account, s => s.folders(), 'foldery-folders') },
      noStore,
    )
  } catch (e) {
    return mailErrorResponse(e)
  }
}
