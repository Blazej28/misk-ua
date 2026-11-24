import crypto from 'crypto'
import fs from 'fs/promises'
import path from 'path'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireHrAccess } from '@/lib/hr/access'
import { jsonError } from '@/lib/auth/company-access'
import { DEFAULT_SUBJECT, buildContractPdf, formatAddress, nextContractNumber } from '@/lib/hr/contracts/generator'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

const BUCKET = 'invoice-attachments'
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

const schema = z.object({
  company_id: z.string().min(1),
  worker_id: z.string().min(1),
  action: z.enum(['preview', 'save']),
  number: z.string().trim().min(1).max(60),
  contract_date: date,
  place: z.string().trim().min(1).max(100),
  representative: z.string().trim().max(150).default(''),
  subject: z.string().trim().min(1).max(1500),
  start: date,
  end: date.nullable().optional().or(z.literal('').transform(() => null)),
  hourly_rate: z.coerce.number().min(0).max(10000).nullable().optional(),
  payment: z.enum(['cash', 'transfer']).default('cash'),
  payment_days: z.coerce.number().int().min(0).max(90).default(7),
})

let fontCache: { regular: Uint8Array; bold: Uint8Array } | null = null
async function fonts() {
  if (fontCache) return fontCache
  const dir = path.join(process.cwd(), 'lib/hr/contracts/fonts')
  const [regular, bold] = await Promise.all([fs.readFile(path.join(dir, 'LiberationSans-Regular.ttf')), fs.readFile(path.join(dir, 'LiberationSans-Bold.ttf'))])
  fontCache = { regular, bold }
  return fontCache
}

const safe = (s: string) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/Ł/g, 'L').replace(/[^\w.-]+/g, '_').replace(/_+/g, '_')

/** GET ?companyId=… → podpowiedzi do generatora: kolejny numer, miejscowość, wzór przedmiotu umowy. */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('companyId')
  const auth = await requireHrAccess(companyId)
  if (auth.error) return auth.error
  const supabase = createServiceRoleClient()
  const [{ data: company }, { data: workers }] = await Promise.all([
    supabase.from('companies').select('name, city').eq('id', companyId!).maybeSingle(),
    supabase.from('attendance_workers').select('contract_number').eq('company_id', companyId!),
  ])
  const year = Number(new Date().toISOString().slice(0, 4))
  return NextResponse.json({
    number: nextContractNumber((workers ?? []).map(w => w.contract_number as string | null), year),
    place: (company?.city as string) ?? '',
    subject: DEFAULT_SUBJECT,
  })
}

/**
 * POST → umowa zlecenia z danych firmy i kartoteki (jedna strona A4).
 *  action 'preview' → sam PDF do podglądu,
 *  action 'save' → PDF trafia do dokumentów osoby, dane umowy do kartoteki, stan „do podpisu” (przypomnienia).
 */
export async function POST(request: NextRequest) {
  const raw = await request.json().catch(() => ({}))
  const parsed = schema.safeParse(raw)
  if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane umowy')
  const b = parsed.data
  const auth = await requireHrAccess(b.company_id)
  if (auth.error) return auth.error
  if (b.end && b.end < b.start) return jsonError(400, 'Koniec umowy jest przed jej początkiem')
  const supabase = createServiceRoleClient()
  const [{ data: company }, { data: w }] = await Promise.all([
    supabase.from('companies').select('name, nip, address, street, city, postal_code').eq('id', b.company_id).maybeSingle(),
    supabase.from('attendance_workers').select('id, first_name, last_name, address, pesel').eq('id', b.worker_id).eq('company_id', b.company_id).maybeSingle(),
  ])
  if (!company) return jsonError(404, 'Nie znaleziono firmy')
  if (!w) return jsonError(404, 'Nie znaleziono osoby w kartotece')

  const address =
    formatAddress(company.address as string | null) ||
    [company.street, [company.postal_code, company.city].filter(Boolean).join(' ')].filter(Boolean).join(', ')
  const { bytes } = await buildContractPdf(
    {
      number: b.number,
      contract_date: b.contract_date,
      place: b.place,
      company: { name: company.name as string, address, nip: (company.nip as string) || null, representative: b.representative },
      worker: { first_name: w.first_name as string, last_name: w.last_name as string, address: (w.address as string) || null, pesel: (w.pesel as string) || null },
      subject: b.subject,
      start: b.start,
      end: b.end ?? null,
      hourly_rate: b.hourly_rate || null,
      payment: b.payment,
      payment_days: b.payment_days,
    },
    await fonts(),
  )
  const fileName = `Umowa_zlecenie_${safe(b.number)}_${safe(`${w.last_name}_${w.first_name}`)}.pdf`

  if (b.action === 'preview') {
    return new NextResponse(Buffer.from(bytes), {
      headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${fileName}"`, 'Cache-Control': 'no-store' },
    })
  }

  const storagePath = `hr/${b.company_id}/${w.id}/${crypto.randomUUID().slice(0, 8)}-${fileName}`
  const { error: upErr } = await supabase.storage.from(BUCKET).upload(storagePath, bytes, { contentType: 'application/pdf' })
  if (upErr) return jsonError(500, 'Nie udało się zapisać pliku umowy')
  const { data: doc, error: docErr } = await supabase
    .from('attendance_worker_documents')
    .insert({
      company_id: b.company_id,
      worker_id: w.id,
      name: fileName,
      kind: 'contract',
      storage_path: storagePath,
      mime_type: 'application/pdf',
      size_bytes: bytes.length,
      signed: false,
      ai_summary: `Umowa zlecenie nr ${b.number} wygenerowana w programie, od ${b.start}${b.end ? ` do ${b.end}` : ' na czas nieokreślony'}.`,
      created_by: auth.access.user.id,
    })
    .select('id')
    .single()
  if (docErr || !doc) {
    await supabase.storage.from(BUCKET).remove([storagePath])
    return jsonError(500, 'Nie udało się zapisać dokumentu')
  }
  const now = new Date().toISOString()
  const { error: wErr } = await supabase
    .from('attendance_workers')
    .update({
      contract_number: b.number,
      contract_date: b.contract_date,
      contract_start: b.start,
      contract_end: b.end ?? null,
      ...(b.hourly_rate ? { hourly_rate: b.hourly_rate } : {}),
      contract_reminder_month_sent_at: null,
      contract_reminder_week_sent_at: null,
      contract_sign_status: 'to_sign',
      contract_sign_since: now,
      contract_sign_reminder_sent_at: null,
      updated_at: now,
    })
    .eq('id', w.id)
    .eq('company_id', b.company_id)
  if (wErr) return jsonError(500, 'Umowę zapisano, ale nie udało się uzupełnić kartoteki')
  return NextResponse.json({ document_id: doc.id, file_name: fileName })
}
