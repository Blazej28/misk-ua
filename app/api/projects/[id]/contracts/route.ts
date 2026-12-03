import crypto from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { analyzeContract } from '@/lib/invoicing/contract-ai'
import { CONTRACTS_BUCKET, toContract } from '@/lib/invoicing/contracts'
import type { Project } from '@/lib/invoicing/projects'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

const MAX_BYTES = 20 * 1024 * 1024

function safeName(name: string) {
  const base = name.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\w.-]+/g, '_')
  return base.slice(-120) || 'umowa.pdf'
}

async function loadProject(id: string) {
  const supabase = createServiceRoleClient()
  const { data } = await supabase.from('projects').select('*').eq('id', id).maybeSingle()
  return data as Project | null
}

/** GET /api/projects/[id]/contracts — umowy projektu (najnowsze pierwsze). */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const p = await loadProject(id)
  if (!p) return NextResponse.json({ error: 'Nie znaleziono projektu' }, { status: 404 })
  const g = await guardCompany(p.company_id, undefined, undefined, 'projects')
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase.from('project_contracts').select('*').eq('project_id', id).order('created_at', { ascending: false })
  if (error) return dbError(error.message)
  // Inne umowy przypięte do projektu w Dokumenty i księgowość → Umowy (bez tabeli przed migracją 138: pusta lista)
  const linked = await supabase
    .from('company_contracts')
    .select('id, category, title, counterparty_name, contract_number, valid_to, file_name, storage_path')
    .eq('project_id', id)
    .order('created_at', { ascending: false })
  return NextResponse.json({
    contracts: (data ?? []).map(toContract),
    linked: (linked.data ?? []).map(({ storage_path, ...r }) => ({ ...r, has_file: !!storage_path })),
  })
}

/**
 * POST /api/projects/[id]/contracts
 *  { action: 'prepare', file_name, size } → podpisany adres wysyłki pliku do magazynu
 *  { action: 'confirm', path, file_name, mime_type, size } → zapis umowy i odczyt warunków przez AI
 *  { action: 'manual' } → pusta umowa do ręcznego uzupełnienia
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const p = await loadProject(id)
  if (!p) return NextResponse.json({ error: 'Nie znaleziono projektu' }, { status: 404 })
  const g = await guardCompany(p.company_id, 'invoices', undefined, 'projects')
  if (g.error) return g.error
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const supabase = createServiceRoleClient()
  const prefix = `contracts/${p.company_id}/${p.id}/`
  const size = Number(body.size ?? 0)
  if (size > MAX_BYTES) return NextResponse.json({ error: 'Plik może mieć najwyżej 20 MB' }, { status: 400 })

  if (body.action === 'prepare') {
    const path = prefix + crypto.randomUUID().slice(0, 8) + '/' + safeName(String(body.file_name ?? 'umowa.pdf'))
    const { data, error } = await supabase.storage.from(CONTRACTS_BUCKET).createSignedUploadUrl(path)
    if (error || !data) return dbError(error?.message ?? 'Nie udało się przygotować wysyłki')
    return NextResponse.json({ path: data.path, token: data.token })
  }

  if (body.action === 'manual') {
    const { data, error } = await supabase
      .from('project_contracts')
      .insert({
        company_id: p.company_id,
        project_id: p.id,
        counterparty_name: p.buyer_name,
        counterparty_nip: p.buyer_nip,
        contract_number: p.contract_number,
        created_by: g.user.id,
      })
      .select('*')
      .single()
    if (error) return dbError(error.message)
    return NextResponse.json({ contract: toContract(data) })
  }

  if (body.action === 'confirm') {
    const path = String(body.path ?? '')
    if (!path.startsWith(prefix) || path.includes('..')) return NextResponse.json({ error: 'Nieprawidłowa ścieżka pliku' }, { status: 400 })
    const mime = typeof body.mime_type === 'string' ? body.mime_type.slice(0, 100) : 'application/pdf'
    const { data: file, error: dlErr } = await supabase.storage.from(CONTRACTS_BUCKET).download(path)
    if (dlErr || !file) return dbError(dlErr?.message ?? 'Nie znaleziono wysłanego pliku')
    const bytes = new Uint8Array(await file.arrayBuffer())
    const { data: company } = await supabase.from('companies').select('name, nip').eq('id', p.company_id).maybeSingle()
    const reading = await analyzeContract({ file: { bytes, mime }, company: { name: company?.name ?? '', nip: company?.nip ?? null }, companyId: p.company_id })
    const { data, error } = await supabase
      .from('project_contracts')
      .insert({
        company_id: p.company_id,
        project_id: p.id,
        counterparty_name: p.buyer_name,
        counterparty_nip: p.buyer_nip,
        ...Object.fromEntries(Object.entries(reading).filter(([, v]) => v !== null && v !== undefined)),
        file_name: String(body.file_name ?? 'umowa').slice(0, 200),
        storage_path: path,
        mime_type: mime,
        size_bytes: bytes.length,
        ai_read_at: new Date().toISOString(),
        created_by: g.user.id,
      })
      .select('*')
      .single()
    if (error) return dbError(error.message)
    return NextResponse.json({ contract: toContract(data) })
  }

  return NextResponse.json({ error: 'Nieznana akcja' }, { status: 400 })
}
