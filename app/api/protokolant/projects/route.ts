import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { projectFields } from '@/lib/invoicing/projects'
import { requireWriter, writerClientNip, writerProjects } from '@/lib/invoicing/site-protocols-server'
import { isInternalWriter } from '@/lib/invoicing/site-protocols'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)

/**
 * POST /api/protokolant/projects { company_id, name, contract_number? } — protokolant dodaje nowy projekt (budowę),
 * którego brakuje na jego liście. Projekt zawsze dostaje zleceniodawcę z zaproszenia (NIP i nazwę), więc protokolant
 * widzi tylko projekty swojego zleceniodawcy. Bez zleceniodawcy w zaproszeniu zostaje prośba do firmy.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const w = await requireWriter(companyId)
  if ('error' in w) return w.error
  const name = str(body.name, 200)
  if (!name) return NextResponse.json({ error: 'Wpisz nazwę projektu lub budowy' }, { status: 400 })
  const d = (w.writer.defaults ?? {}) as Record<string, unknown>
  const nip = writerClientNip(d)
  // Protokolant z własnej firmy dodaje projekt jak firma (zleceniodawca opcjonalnie z formularza)
  const internal = isInternalWriter(d)
  if (!internal && (!nip || !str(d.client_name, 300)))
    return NextResponse.json(
      { error: 'Firma nie ustawiła Twojego zleceniodawcy – użyj „Poproś o inny projekt”.', needsRequest: true },
      { status: 409 },
    )

  const visible = (await writerProjects([w.writer.id])).get(w.writer.id) ?? []
  const same = visible.find(p => p.name.trim().toLowerCase() === name.toLowerCase())
  if (same) return NextResponse.json({ project: same, existing: true })

  const supabase = createServiceRoleClient()
  const { count } = await supabase
    .from('projects')
    .select('id', { count: 'exact', head: true })
    .eq('company_id', companyId!)
    .eq('created_by', w.user.id)
  if ((count ?? 0) >= 200)
    return NextResponse.json({ error: 'Dodano już bardzo dużo projektów. Skontaktuj się z firmą.' }, { status: 429 })
  const { data: created, error } = await supabase
    .from('projects')
    .insert({
      company_id: companyId,
      ...projectFields(
        internal
          ? {
              name,
              buyer_name: str(body.buyer_name, 300),
              buyer_nip: str(body.buyer_nip, 20),
              contract_number: str(body.contract_number, 100),
            }
          : {
              name,
              buyer_name: d.client_name,
              buyer_nip: nip,
              contract_number: str(body.contract_number, 100) ?? d.contract_number,
            },
      ),
      created_by: w.user.id,
    })
    .select('id, name, buyer_name, buyer_nip, contract_number, status')
    .single()
  if (error || !created)
    return NextResponse.json(
      { error: safeErrorText(error?.message) ?? 'Nie udało się dodać projektu' },
      { status: 500 },
    )
  await supabase
    .from('protocol_writer_projects')
    .upsert(
      { writer_id: w.writer.id, project_id: created.id, company_id: companyId, created_by: w.user.id },
      { onConflict: 'writer_id,project_id', ignoreDuplicates: true },
    )
  return NextResponse.json({ project: { ...created, contracts: [] } })
}
