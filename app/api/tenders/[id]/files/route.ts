import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany } from '@/lib/invoicing/api-guard'
import { fetchBzp, tedNoticeText } from '@/lib/tenders/sync'
import { htmlToText } from '@/lib/tenders/parse'
import { fetchTenderFiles, storeInquiryFile, safeFileName, type FetchedFile } from '@/lib/tenders/files'
import { TENDER_FILES_BUCKET, loadTenderMark } from '@/lib/tenders/attachments'
import { inquiryMime } from '@/lib/invoicing/offer-ai'
import crypto from 'crypto'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

/**
 * POST /api/tenders/[id]/files { company_id } — „Przygotuj ofertę (AI)” przy przetargu: pobiera pliki do ofertowania,
 * które są dostępne bez logowania (treść ogłoszenia BZP jako tekst, PDF ogłoszenia TED, bezpośrednie linki do plików
 * z ogłoszenia) i zapisuje je jako załączniki zapytania. Zwraca { files, skipped, text } – text to opis przetargu do okna AI.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await guardCompany(companyId, 'invoices', undefined, 'offers')
  if (g.error) return g.error
  const db = createServiceRoleClient()
  const { data: t } = await db
    .from('public_tenders')
    .select('id, source, source_id, kind, title, description, buyer_name, buyer_city, buyer_province, deadline_at, published_at, notice_url, notice_pdf_url, procedure_url, submission_url, documents, cpv_main, wadium_amount, value_amount, value_currency')
    .eq('id', id)
    .maybeSingle()
  if (!t) return NextResponse.json({ error: 'Nie znaleziono przetargu' }, { status: 404 })

  const files: FetchedFile[] = []
  const skipped: { name: string; reason: string }[] = []
  // Najpierw pliki, które firma dodała do przetargu (SWZ, przedmiar z platformy) – kopie, bo AI usuwa załączniki po odczycie
  const mark = await loadTenderMark(db, companyId!, id)
  for (const f of mark?.files ?? []) {
    if (files.length >= 8) {
      skipped.push({ name: f.name, reason: 'limit plików naraz – dodaj w oknie, jeśli potrzebny' })
      continue
    }
    const mime = inquiryMime(f.mime, f.name)
    if (!mime) {
      skipped.push({ name: f.name, reason: /\.(zip|7z|rar)$/i.test(f.name) ? 'archiwum ZIP – rozpakuj i dodaj pliki ze środka' : 'format, którego AI nie czyta (PDF, .docx, .xlsx)' })
      continue
    }
    const to = `${companyId}/inquiry-uploads/${crypto.randomUUID().slice(0, 8)}/${safeFileName(f.name)}`
    const { error } = await db.storage.from(TENDER_FILES_BUCKET).copy(f.path, to)
    if (error) skipped.push({ name: f.name, reason: 'nie udało się skopiować' })
    else files.push({ path: to, file_name: f.name, mime_type: mime, size: f.size })
  }
  // Pełna treść ogłoszenia BZP (zakres prac, warunki, kryteria) jako plik tekstowy dla AI
  if (t.source === 'bzp' && t.kind === 'notice') {
    try {
      const from = Math.floor(Date.parse(t.published_at as string) / 1000) * 1000
      const list = await fetchBzp('ContractNotice', from, from + 2000, 50)
      const hit = list.find(n => n.bzpNumber === t.source_id || n.noticeNumber === t.source_id)
      const text = htmlToText(hit?.htmlBody)
      if (text) {
        const name = `ogloszenie-${String(t.source_id).replace(/[^0-9A-Za-z]+/g, '-')}.txt`
        const stored = await storeInquiryFile(db, companyId!, name, new TextEncoder().encode(text), 'text/plain')
        if (stored) files.push(stored)
      } else skipped.push({ name: 'Treść ogłoszenia BZP', reason: 'nie znaleziono w e-Zamówieniach' })
    } catch (e) {
      skipped.push({ name: 'Treść ogłoszenia BZP', reason: (e as Error).message })
    }
  }
  const sources = [
    ...(t.notice_pdf_url ? [{ name: `ogloszenie-TED-${t.source_id}.pdf`, url: t.notice_pdf_url as string }] : []),
    ...((t.documents ?? []) as { name: string; url: string }[]).filter(d => d.url !== t.notice_pdf_url),
  ]
  const fetched = await fetchTenderFiles(db, companyId!, sources, files.reduce((s, f) => s + f.size, 0), Math.max(0, 10 - files.length))
  files.push(...fetched.files)
  // PDF z serwisu TED bywa niedostępny z serwera (strona zamiast pliku) – wtedy treść ogłoszenia z oficjalnego API TED
  const tedPdfMissing = t.source === 'ted' && !fetched.files.some(f => f.file_name.startsWith('ogloszenie-TED-'))
  if (tedPdfMissing) {
    const text = await tedNoticeText(String(t.source_id)).catch(() => null)
    const stored = text ? await storeInquiryFile(db, companyId!, `ogloszenie-TED-${t.source_id}.txt`, new TextEncoder().encode(text), 'text/plain') : null
    if (stored) files.push(stored)
    else skipped.push(...fetched.skipped.filter(x => x.name.startsWith('ogloszenie-TED-')))
  }
  skipped.push(...fetched.skipped.filter(x => !(tedPdfMissing && x.name.startsWith('ogloszenie-TED-') && files.some(f => f.file_name.startsWith('ogloszenie-TED-')))))

  const deadline = t.deadline_at ? new Date(t.deadline_at as string).toLocaleString('pl-PL', { timeZone: 'Europe/Warsaw' }) : null
  const text = [
    `Przetarg publiczny – przygotuj ofertę (wycena robót z przedmiaru / opisu przedmiotu zamówienia).`,
    `Przedmiot: ${t.title}`,
    t.buyer_name ? `Zamawiający (klient): ${t.buyer_name}${t.buyer_city ? `, ${t.buyer_city}` : ''}${t.buyer_province ? ` (${t.buyer_province})` : ''}` : null,
    deadline ? `Termin składania ofert: ${deadline}` : null,
    t.wadium_amount ? `Wadium: ${t.wadium_amount} zł` : null,
    t.cpv_main ? `CPV: ${t.cpv_main}` : null,
    `Ogłoszenie: ${t.source === 'ted' ? 'TED' : 'BZP'} ${t.source_id}${t.notice_url ? ` – ${t.notice_url}` : ''}`,
    t.procedure_url ? `Dokumenty (SWZ) i składanie ofert: ${t.submission_url || t.procedure_url}` : null,
    t.description ? `\nOpis przedmiotu zamówienia:\n${t.description}` : null,
  ]
    .filter(Boolean)
    .join('\n')

  return NextResponse.json({ files, skipped, text })
}
