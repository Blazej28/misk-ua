import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireHrAccess } from '@/lib/hr/access'
import { jsonError } from '@/lib/auth/company-access'
import { MAX_TEMPLATE_LENGTH, TEMPLATE_KINDS } from '@/lib/hr/contracts/templates'

export const dynamic = 'force-dynamic'

/**
 * Własne szablony umów firmy (Kadry → Umowy → generator umów).
 *  GET ?companyId=…  → lista,
 *  POST {company_id, name, kind, body} → nowy szablon,
 *  PATCH {company_id, id, name?, body?, approved?} → zmiana; zmiana treści cofa zatwierdzenie,
 *    approved: true zatwierdza szablon (do umów „do podpisania” idzie tylko zatwierdzony szablon firmy albo wzór programu),
 *  DELETE ?companyId=…&id=… → usunięcie.
 */

const create = z.object({
  company_id: z.string().min(1),
  name: z.string().trim().min(1).max(120),
  kind: z.enum(TEMPLATE_KINDS as [string, ...string[]]),
  body: z.string().trim().min(1).max(MAX_TEMPLATE_LENGTH),
})
const patch = z.object({
  company_id: z.string().min(1),
  id: z.string().uuid(),
  name: z.string().trim().min(1).max(120).optional(),
  body: z.string().trim().min(1).max(MAX_TEMPLATE_LENGTH).optional(),
  /** true = zatwierdź szablon do umów do podpisu, false = cofnij zatwierdzenie */
  approved: z.boolean().optional(),
})

const COLS = 'id, name, kind, body, updated_at, approved_at'

export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('companyId')
  const auth = await requireHrAccess(companyId)
  if (auth.error) return auth.error
  const { data, error } = await createServiceRoleClient()
    .from('hr_contract_templates')
    .select(COLS)
    .eq('company_id', companyId!)
    .order('name')
  if (error) return NextResponse.json({ templates: [] })
  return NextResponse.json({ templates: data ?? [] })
}

export async function POST(request: NextRequest) {
  const parsed = create.safeParse(await request.json().catch(() => ({})))
  if (!parsed.success) return jsonError(400, 'Wpisz nazwę i treść szablonu')
  const b = parsed.data
  const auth = await requireHrAccess(b.company_id, { write: true })
  if (auth.error) return auth.error
  const { data, error } = await createServiceRoleClient()
    .from('hr_contract_templates')
    .insert({ company_id: b.company_id, name: b.name, kind: b.kind, body: b.body, created_by: auth.access.user.id })
    .select(COLS)
    .single()
  if (error || !data) return jsonError(500, 'Nie udało się zapisać szablonu')
  return NextResponse.json({ template: data })
}

export async function PATCH(request: NextRequest) {
  const parsed = patch.safeParse(await request.json().catch(() => ({})))
  if (!parsed.success) return jsonError(400, 'Nieprawidłowe dane szablonu')
  const b = parsed.data
  const auth = await requireHrAccess(b.company_id, { write: true })
  if (auth.error) return auth.error
  const { data, error } = await createServiceRoleClient()
    .from('hr_contract_templates')
    .update({
      ...(b.name ? { name: b.name } : {}),
      ...(b.body ? { body: b.body, approved_at: null, approved_by: null } : {}),
      ...(b.approved === true ? { approved_at: new Date().toISOString(), approved_by: auth.access.user.id } : {}),
      ...(b.approved === false ? { approved_at: null, approved_by: null } : {}),
      updated_at: new Date().toISOString(),
    })
    .eq('id', b.id)
    .eq('company_id', b.company_id)
    .select(COLS)
    .maybeSingle()
  if (error) return jsonError(500, 'Nie udało się zapisać szablonu')
  if (!data) return jsonError(404, 'Nie znaleziono szablonu')
  return NextResponse.json({ template: data })
}

export async function DELETE(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('companyId')
  const id = request.nextUrl.searchParams.get('id') ?? ''
  const auth = await requireHrAccess(companyId, { write: true })
  if (auth.error) return auth.error
  if (!z.string().uuid().safeParse(id).success) return jsonError(400, 'Nieprawidłowy szablon')
  const { error } = await createServiceRoleClient()
    .from('hr_contract_templates')
    .delete()
    .eq('id', id)
    .eq('company_id', companyId!)
  if (error) return jsonError(500, 'Nie udało się usunąć szablonu')
  return NextResponse.json({ ok: true })
}
