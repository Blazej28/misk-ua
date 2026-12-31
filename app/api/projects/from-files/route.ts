import { NextRequest, NextResponse } from 'next/server'
import { hiddenHrDocumentIds } from '@/lib/documents/hr-only'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { apiError } from '@/lib/http/api-errors'
import { guardCompany } from '@/lib/invoicing/api-guard'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { keyRateLimited } from '@/lib/security/ip-rate-limit'
import { safeErrorText } from '@/lib/security/safe-error'
import { analyzePack, applyPack, PackError, type PackMode, type PackSource } from '@/lib/projects/file-pack'
import { PACK_FILE_KINDS, type PackFileInfo, type PackProjectDraft } from '@/lib/projects/file-pack-core'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

/**
 * POST /api/projects/from-files – „Projekt z maila” (czat MiSKi, podgląd maila w Moich dokumentach).
 *   { action: 'analyze', company_id, sources: [{ path, name, type } | { documentId }], note?, email_text? }
 *     → { analysis } – co jest w paczce i propozycja projektu; NICZEGO nie zapisuje.
 *   { action: 'apply', company_id, sources, mode: 'new' | 'existing' | 'documents', project?, project_id?, files, sender? }
 *     → { projectId, projectName, saved, duplicates } – zapis dopiero po decyzji użytkownika.
 * Pliki: uprawnienie „Dokumenty”. Projekt (nowy albo dopisanie): faktury + pełny dostęp do modułu Projekty
 * (jak „Nowy projekt” w aplikacji).
 */
export async function POST(request: NextRequest) {
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof b.company_id === 'string' ? b.company_id : null
  const g = await requireCompanyAccess(companyId, { permission: 'documents', write: true })
  if (g.error) return g.error
  const userId = g.access.user.id
  const sources = (Array.isArray(b.sources) ? b.sources : [])
    .filter((s): s is Record<string, unknown> => !!s && typeof s === 'object')
    .map((s): PackSource => ({
      path: typeof s.path === 'string' ? s.path : undefined,
      name: typeof s.name === 'string' ? s.name.slice(0, 200) : undefined,
      type: typeof s.type === 'string' ? s.type.slice(0, 100) : undefined,
      documentId: typeof s.documentId === 'string' ? s.documentId : undefined,
    }))
    .filter(s => s.path || s.documentId)
  // Listy płac i akta tylko z Kadrami: nie czytamy ich ani nie kopiujemy do projektu
  const hidden = await hiddenHrDocumentIds(g.access, companyId!)
  if (sources.some(s => s.documentId && hidden.has(s.documentId)))
    return NextResponse.json({ error: 'Nie znaleziono dokumentu w Moich dokumentach.' }, { status: 404 })
  if (!sources.length) return NextResponse.json({ error: 'Dodaj plik albo e-mail z dokumentami.' }, { status: 400 })

  try {
    if (b.action === 'analyze') {
      if (await keyRateLimited('project-pack', userId, 30, 60 * 60 * 1000))
        return NextResponse.json({ error: 'Za dużo paczek w krótkim czasie. Spróbuj za kilka minut.' }, { status: 429 })
      const { data: company } = await createServiceRoleClient()
        .from('companies')
        .select('name')
        .eq('id', companyId!)
        .maybeSingle()
      const analysis = await analyzePack({
        companyId: companyId!,
        companyName: String(company?.name ?? ''),
        userId,
        sources,
        note: typeof b.note === 'string' ? b.note.slice(0, 1000) : '',
        emailText: typeof b.email_text === 'string' ? b.email_text.slice(0, 20_000) : null,
      })
      return NextResponse.json({ analysis })
    }
    if (b.action === 'apply') {
      const mode: PackMode = b.mode === 'existing' || b.mode === 'documents' ? b.mode : 'new'
      if (mode !== 'documents') {
        const pg = await guardCompany(companyId, 'invoices', undefined, 'projects', true)
        if (pg.error) return pg.error
      }
      const files = (Array.isArray(b.files) ? b.files : [])
        .filter((f): f is Record<string, unknown> => !!f && typeof f === 'object')
        .map((f): Pick<PackFileInfo, 'index' | 'kind' | 'title' | 'description' | 'include'> => ({
          index: Number(f.index),
          kind: (typeof f.kind === 'string' && f.kind in PACK_FILE_KINDS ? f.kind : 'other') as PackFileInfo['kind'],
          title: typeof f.title === 'string' ? f.title.slice(0, 200) : null,
          description: typeof f.description === 'string' ? f.description.slice(0, 600) : null,
          include: f.include !== false,
        }))
        .filter(f => Number.isInteger(f.index) && f.index >= 0)
      const r = await applyPack({
        companyId: companyId!,
        userId,
        sources,
        mode,
        project: (b.project && typeof b.project === 'object' ? b.project : null) as Partial<PackProjectDraft> | null,
        projectId: typeof b.project_id === 'string' ? b.project_id : null,
        files,
        sender: typeof b.sender === 'string' ? b.sender.slice(0, 300) : null,
      })
      return NextResponse.json(r)
    }
    return apiError(400, 'unknown_action')
  } catch (e) {
    if (e instanceof PackError) return NextResponse.json({ error: e.message }, { status: 400 })
    console.error('[projects/from-files]', e)
    return NextResponse.json({ error: safeErrorText((e as Error)?.message) || 'Nie udało się.' }, { status: 500 })
  }
}
