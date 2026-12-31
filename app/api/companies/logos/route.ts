import { NextResponse } from 'next/server'
import { companyIdsForUser, requireUser } from '@/lib/auth/company-access'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { dbError } from '@/lib/invoicing/api-guard'

export const dynamic = 'force-dynamic'

const CHUNK = 100

/**
 * GET /api/companies/logos — które firmy tej osoby mają logo: { logos: { [companyId]: wersja } }.
 * Same obrazki (małe miniatury) oddaje /api/companies/logos/[id]?v=wersja, więc lista firm nie ciągnie dużych plików.
 */
export async function GET() {
  const u = await requireUser()
  if (u.error) return u.error
  const ids = await companyIdsForUser(u.user)
  const supabase = createServiceRoleClient()
  const base = () => supabase.from('invoice_settings').select('company_id, updated_at').not('logo_data', 'is', null)
  const chunks: string[][] = []
  for (let i = 0; i < (ids?.length ?? 0); i += CHUNK) chunks.push(ids!.slice(i, i + CHUNK))
  const results = await Promise.all(ids === null ? [base()] : chunks.map(c => base().in('company_id', c)))
  const logos: Record<string, string> = {}
  for (const { data, error } of results) {
    if (error) return dbError(error.message)
    for (const r of data ?? []) logos[r.company_id] = String(r.updated_at ? new Date(r.updated_at).getTime() : 0)
  }
  return NextResponse.json({ logos }, { headers: { 'Cache-Control': 'no-store' } })
}
