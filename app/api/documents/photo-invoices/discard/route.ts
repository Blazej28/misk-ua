import { NextRequest, NextResponse, after } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess, jsonError, ownsRecord } from '@/lib/auth/company-access'
import { checkCompanyIfClosed } from '@/lib/closing/check'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * POST /api/documents/photo-invoices/discard { companyId, ids: string[], keepFile: boolean }
 * Karta „Ze zdjęć – faktury sprzedaży spoza KSeF” → „Usuń” / „Usuń zaznaczone”:
 * usuwa szkic faktury sprzedaży odczytany ze zdjęcia (tylko szkic – wystawionej faktury tu nie ruszamy).
 * - keepFile = true: plik zostaje w „Moje dokumenty” jako nieksięgowy (AI nie zrobi z niego znów szkicu),
 * - keepFile = false: plik też jest usuwany (tylko gdy osoba może usuwać dokumenty; inaczej plik zostaje).
 * „Cofnij” działa po stronie przeglądarki: zapytanie idzie dopiero po 10 s okna cofania.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { companyId?: string; ids?: unknown; keepFile?: unknown }
  const g = await requireCompanyAccess(body.companyId, { permission: 'invoices', write: true })
  if (g.error) return g.error
  const companyId = body.companyId!
  const ids = Array.isArray(body.ids)
    ? [...new Set(body.ids.filter((x): x is string => typeof x === 'string'))].slice(0, 100)
    : []
  if (!ids.length) return jsonError(400, 'Позначте чернетки для видалення')
  const keepFile = body.keepFile !== false
  const canDeleteFiles = g.access.permissions.includes('documents')

  const sb = createServiceRoleClient()
  const { data: docs, error } = await sb
    .from('documents')
    .select('id, file_path, uploaded_by, sales_invoice_id, document_type, sales_invoice:sales_invoices(id, status)')
    .eq('company_id', companyId)
    .in('id', ids)
  if (error) return jsonError(500, 'Не вдалося завантажити документи')

  const results: { id: string; ok: boolean; fileKept?: boolean; error?: string }[] = []
  for (const id of ids) {
    const d = (docs ?? []).find(x => x.id === id)
    if (!d || d.document_type !== 'sales_invoice') {
      results.push({ id, ok: false, error: 'Документ не знайдено' })
      continue
    }
    const sale = d.sales_invoice as unknown as { id: string; status: string } | null
    if (sale && sale.status !== 'draft') {
      results.push({ id, ok: false, error: 'Рахунок уже виставлено – видаліть або анулюйте його в Продажах' })
      continue
    }
    if (sale) {
      const { error: delErr } = await sb.from('sales_invoices').delete().eq('id', sale.id).eq('status', 'draft')
      if (delErr) {
        results.push({ id, ok: false, error: 'Не вдалося видалити чернетку' })
        continue
      }
    }
    const removeFile = !keepFile && canDeleteFiles && ownsRecord(g.access, d.uploaded_by as string | null)
    if (removeFile) {
      const { error: docErr } = await sb.from('documents').delete().eq('id', id)
      if (!docErr) {
        if (d.file_path) {
          try {
            const { deletePrivateFiles } = await import('@/lib/storage/private-blob')
            await deletePrivateFiles([d.file_path as string])
          } catch {
            // plik mógł już nie istnieć; wpis jest usunięty
          }
        }
        results.push({ id, ok: true, fileKept: false })
        continue
      }
    }
    // Plik zostaje w „Мої документи” jako nieksięgowy – nie wraca do karty i AI nie robi z niego szkicu
    const { error: updErr } = await sb
      .from('documents')
      .update({ document_type: 'non_accounting', sales_invoice_id: null, photo_doubts: null })
      .eq('id', id)
    results.push(updErr ? { id, ok: false, error: 'Не вдалося видалити чернетку' } : { id, ok: true, fileKept: true })
  }
  after(() => checkCompanyIfClosed(companyId))
  return NextResponse.json({ results })
}
