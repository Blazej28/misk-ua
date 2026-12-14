import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireHrAccess } from '@/lib/hr/access'
import { UI } from '@/lib/hr/posting/posting-texts'
import { postingDbError } from '@/lib/hr/posting/db'

export const dynamic = 'force-dynamic'

/** DELETE – usuwa delegowanie z rejestru. */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = createServiceRoleClient()
  const { data: row, error } = await supabase.from('hr_postings').select('id, company_id').eq('id', id).maybeSingle()
  if (error) return postingDbError(error)
  if (!row) return NextResponse.json({ error: UI.errors.notFound }, { status: 404 })
  const auth = await requireHrAccess(row.company_id as string)
  if (auth.error) return auth.error
  const { error: e2 } = await supabase.from('hr_postings').delete().eq('id', id)
  if (e2) return postingDbError(e2)
  return NextResponse.json({ ok: true })
}
