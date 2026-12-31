import { NextRequest, NextResponse } from 'next/server'
import { errorJson, guardCompanyTires, notFound, readBody, rowCompany } from '@/lib/przechowalnia/api'
import { db } from '@/lib/przechowalnia/server'

export const dynamic = 'force-dynamic'

/** PATCH {status: sent|skipped} — wiadomość z listy „do wysłania” wysłana z telefonu albo pominięta. */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const companyId = await rowCompany('tire_messages', id)
  if (!companyId) return notFound()
  const g = await guardCompanyTires(companyId, true)
  if (g.error) return g.error
  const body = await readBody(request)
  const status = body.status === 'skipped' ? 'skipped' : 'sent'
  const { error } = await db()
    .from('tire_messages')
    .update({ status, sent_at: status === 'sent' ? new Date().toISOString() : null })
    .eq('id', id)
  return error ? errorJson(error.message) : NextResponse.json({ ok: true })
}
