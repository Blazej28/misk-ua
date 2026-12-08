import crypto from 'crypto'
import fs from 'fs/promises'
import path from 'path'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireHrAccess } from '@/lib/hr/access'
import { jsonError } from '@/lib/auth/company-access'
import { buildContractPdf } from '@/lib/hr/contracts/generator'
import { createDraft, loadWorker, templateStatus } from '@/lib/hr/contracts/register-server'
import { RT } from '@/lib/hr/contracts/register-texts'
import {
  DEFAULT_SUBJECT,
  DEFAULT_WORK_TIME,
  MAX_TEMPLATE_LENGTH,
  TEMPLATE_KIND_LABELS,
  contractValues,
  fillTemplate,
  formatAddress,
  isFemale,
  nextContractNumber,
  trialTooLong,
  withStatement,
} from '@/lib/hr/contracts/templates'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

const BUCKET = 'invoice-attachments'
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const yesNo = z.enum(['yes', 'no']).nullable().optional()

/** Oświadczenie zleceniobiorcy do celów ZUS (tylko umowa zlecenie), doklejane od nowej strony. */
const statementSchema = z.object({
  mode: z.enum(['new', 'unchanged', 'none']),
  previous_date: date.nullable().optional().or(z.literal('').transform(() => null)),
  other_employment: yesNo,
  other_employer: z.string().trim().max(200).optional(),
  other_employment_min: yesNo,
  other_civil: yesNo,
  other_civil_min: yesNo,
  business: yesNo,
  business_base: z.enum(['full', 'preferential', 'start']).nullable().optional(),
  student: yesNo,
  school: z.string().trim().max(200).optional(),
  pension: z.enum(['none', 'retirement', 'disability']).nullable().optional(),
  disability: z.enum(['none', 'light', 'moderate', 'severe']).nullable().optional(),
  unemployed: yesNo,
  parental: yesNo,
  sickness: yesNo,
})

const schema = z.object({
  company_id: z.string().min(1),
  worker_id: z.string().min(1),
  action: z.enum(['preview', 'save', 'draft']),
  /** Szablon, z którego powstała treść: 'builtin:…' (wzór programu) albo uuid szablonu firmy */
  template_id: z.string().max(80).optional(),
  template_name: z.string().max(120).optional(),
  /** Szablon z polami {{…}} (do projektu – dane wstawią się przy zatwierdzeniu) */
  template_text: z.string().max(MAX_TEMPLATE_LENGTH).optional(),
  /** true = treść umowy zmieniona ręcznie (projekt zapamiętuje gotową treść) */
  manual: z.boolean().optional(),
  kind: z.enum(['civil_law', 'employment_contract']).default('civil_law'),
  /** Treść umowy z polami {{…}} (szablon po ewentualnej edycji). */
  text: z.string().trim().min(1).max(MAX_TEMPLATE_LENGTH),
  /** true = treść już z wstawionymi danymi (i oświadczeniem ZUS) – tak jak w podglądzie w oknie. */
  filled: z.boolean().default(false),
  number: z.string().trim().min(1).max(60),
  contract_date: date,
  place: z.string().trim().min(1).max(100),
  representative: z.string().trim().max(150).default(''),
  start: date,
  end: date.nullable().optional().or(z.literal('').transform(() => null)),
  payment: z.enum(['cash', 'transfer']).default('cash'),
  // umowa zlecenie
  subject: z.string().trim().max(1500).default(''),
  hourly_rate: z.coerce.number().min(0).max(10000).nullable().optional(),
  payment_days: z.coerce.number().int().min(0).max(90).default(7),
  // umowa o pracę
  employment_kind: z.enum(['trial', 'fixed', 'indefinite']).default('indefinite'),
  position: z.string().trim().max(150).default(''),
  work_time: z.string().trim().max(60).default(''),
  workplace: z.string().trim().max(300).default(''),
  salary: z.coerce.number().min(0).max(1_000_000).nullable().optional(),
  statement: statementSchema.nullable().optional(),
})

/** Dane firmy do umowy: nazwa, adres w jednej linii, NIP. */
function companyAddress(c: Record<string, unknown>) {
  return (
    formatAddress(c.address as string | null) ||
    [c.street, [c.postal_code, c.city].filter(Boolean).join(' ')].filter(Boolean).join(', ')
  ) as string
}

let fontCache: { regular: Uint8Array; bold: Uint8Array } | null = null
async function fonts() {
  if (fontCache) return fontCache
  const dir = path.join(process.cwd(), 'lib/hr/contracts/fonts')
  const [regular, bold] = await Promise.all([fs.readFile(path.join(dir, 'LiberationSans-Regular.ttf')), fs.readFile(path.join(dir, 'LiberationSans-Bold.ttf'))])
  fontCache = { regular, bold }
  return fontCache
}

const safe = (s: string) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/Ł/g, 'L').replace(/[^\w.-]+/g, '_').replace(/_+/g, '_')

/** GET ?companyId=… → podpowiedzi do generatora: kolejne numery, miejscowość, dane firmy, wzór przedmiotu umowy, szablony firmy. */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('companyId')
  const auth = await requireHrAccess(companyId)
  if (auth.error) return auth.error
  const supabase = createServiceRoleClient()
  const [{ data: company }, { data: workers }, { data: templates }] = await Promise.all([
    supabase.from('companies').select('name, nip, address, street, city, postal_code').eq('id', companyId!).maybeSingle(),
    supabase.from('attendance_workers').select('contract_number').eq('company_id', companyId!),
    supabase.from('hr_contract_templates').select('id, name, kind, body, updated_at, approved_at').eq('company_id', companyId!).order('name'),
  ])
  const year = Number(new Date().toISOString().slice(0, 4))
  const numbers = (workers ?? []).map(w => w.contract_number as string | null)
  return NextResponse.json({
    number: nextContractNumber(numbers, year, 'civil_law'),
    numbers: { civil_law: nextContractNumber(numbers, year, 'civil_law'), employment_contract: nextContractNumber(numbers, year, 'employment_contract') },
    place: (company?.city as string) ?? '',
    subject: DEFAULT_SUBJECT,
    work_time: DEFAULT_WORK_TIME,
    company: company ? { name: company.name as string, address: companyAddress(company), nip: (company.nip as string) || null } : null,
    templates: templates ?? [],
  })
}

/**
 * POST → umowa (zlecenie albo o pracę) z treści szablonu i danych firmy oraz kartoteki.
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
  const employment = b.kind === 'employment_contract'
  if (employment && b.employment_kind !== 'indefinite' && !b.end) return jsonError(400, 'Wpisz, do kiedy obowiązuje umowa')
  if (employment && b.employment_kind === 'trial' && b.end && trialTooLong(b.start, b.end)) return jsonError(400, 'Okres próbny może trwać najwyżej 3 miesiące')
  const supabase = createServiceRoleClient()
  const tpl = await templateStatus(supabase, b.company_id, b.template_id)
  if (b.action === 'save' && !tpl.ok) return jsonError(400, RT.templateNeedsApproval)

  // Projekt: tylko zapis w rejestrze (bez PDF w dokumentach osoby i bez zmian w kartotece) – do zatwierdzenia później
  if (b.action === 'draft') {
    const worker = await loadWorker(supabase, b.company_id, b.worker_id)
    if (!worker) return jsonError(404, 'Nie znaleziono osoby w kartotece')
    const employment0 = b.kind === 'employment_contract'
    try {
      const row = await createDraft(supabase, {
        companyId: b.company_id,
        userId: auth.access.user.id,
        worker,
        kind: b.kind,
        source: 'web',
        params: {
          number: b.number,
          contract_date: b.contract_date,
          place: b.place,
          representative: b.representative,
          start: b.start,
          end: employment0 && b.employment_kind === 'indefinite' ? null : (b.end ?? null),
          indefinite: employment0 ? b.employment_kind === 'indefinite' : !b.end,
          employment_kind: employment0 ? b.employment_kind : undefined,
          payment: b.payment,
          subject: b.subject || undefined,
          hourly_rate: b.hourly_rate || null,
          minimum_rate: !employment0 && !b.hourly_rate,
          payment_days: b.payment_days,
          position: b.position || undefined,
          work_time: b.work_time || undefined,
          workplace: b.workplace || undefined,
          salary: b.salary || null,
        },
        template: {
          id: b.template_id || `builtin:${b.kind}`,
          name: b.template_name || TEMPLATE_KIND_LABELS[b.kind],
          body: b.template_text || b.text,
          legal_review: tpl.legal_review,
        },
        filledText: b.manual ? b.text : null,
      })
      return NextResponse.json({ register_id: row.id, missing: row.missing })
    } catch {
      return jsonError(500, RT.errors.save)
    }
  }

  const [{ data: company }, { data: w }] = await Promise.all([
    supabase.from('companies').select('name, nip, address, street, city, postal_code').eq('id', b.company_id).maybeSingle(),
    supabase.from('attendance_workers').select('id, first_name, last_name, address, pesel').eq('id', b.worker_id).eq('company_id', b.company_id).maybeSingle(),
  ])
  if (!company) return jsonError(404, 'Nie znaleziono firmy')
  if (!w) return jsonError(404, 'Nie znaleziono osoby w kartotece')

  const address = companyAddress(company)
  const end = employment && b.employment_kind === 'indefinite' ? null : (b.end ?? null)
  const data = {
    kind: b.kind,
    number: b.number,
    contract_date: b.contract_date,
    place: b.place,
    company: { name: company.name as string, address, nip: (company.nip as string) || null, representative: b.representative },
    worker: { first_name: w.first_name as string, last_name: w.last_name as string, address: (w.address as string) || null, pesel: (w.pesel as string) || null },
    start: b.start,
    end,
    payment: b.payment,
    subject: b.subject,
    hourly_rate: b.hourly_rate || null,
    payment_days: b.payment_days,
    employment_kind: b.employment_kind,
    position: b.position,
    work_time: b.work_time,
    workplace: b.workplace,
    salary: b.salary || null,
  }
  const label = TEMPLATE_KIND_LABELS[b.kind]
  const text = fillTemplate(b.filled ? b.text : withStatement(b.text, b.kind, b.statement), contractValues(data), isFemale(data.worker.pesel))
  const { bytes } = await buildContractPdf(text, { name: data.company.name, address, nip: data.company.nip, title: `${label} nr ${b.number}` }, await fonts(), { watermark: b.action === 'preview' ? RT.draftWatermark : null })
  const fileName = `${safe(label.replace(/ /g, '_'))}_${safe(b.number)}_${safe(`${w.last_name}_${w.first_name}`)}.pdf`

  if (b.action === 'preview') {
    return new NextResponse(Buffer.from(bytes), {
      headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${fileName}"`, 'Cache-Control': 'no-store' },
    })
  }

  const storagePath = `hr/${b.company_id}/${w.id}/${crypto.randomUUID().slice(0, 8)}/${fileName}`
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
      ai_summary: `${label} nr ${b.number} wygenerowana w programie, od ${b.start}${end ? ` do ${end}` : ' na czas nieokreślony'}.${
        !employment && b.statement && b.statement.mode !== 'none'
          ? b.statement.mode === 'new'
            ? ' Z oświadczeniem zleceniobiorcy do celów ZUS.'
            : ' Z oświadczeniem zleceniobiorcy „bez zmian”.'
          : ''
      }`,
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
      contract_end: end,
      contract_type: b.kind,
      ...(!employment && b.hourly_rate ? { hourly_rate: b.hourly_rate } : {}),
      ...(employment && b.position ? { position: b.position } : {}),
      // odpowiedzi z nowego oświadczenia zleceniobiorcy uzupełniają kartotekę (liczenie rachunków)
      ...(!employment && b.statement?.mode === 'new' && b.statement.student ? { student: b.statement.student === 'yes' } : {}),
      ...(!employment && b.statement?.mode === 'new' && b.statement.sickness ? { sickness_insurance: b.statement.sickness === 'yes' } : {}),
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
  // Rejestr umów: zatwierdzona umowa „do podpisania” (podpisaną będzie dopiero po skanie / ręcznym oznaczeniu)
  const { data: reg } = await supabase
    .from('hr_contract_register')
    .insert({
      company_id: b.company_id,
      worker_id: w.id,
      doc_type: 'contract',
      kind: b.kind,
      number: b.number,
      status: 'to_sign',
      start_date: b.start,
      end_date: end,
      params: {
        number: b.number,
        contract_date: b.contract_date,
        place: b.place,
        representative: b.representative,
        start: b.start,
        end,
        indefinite: !end,
        employment_kind: employment ? b.employment_kind : undefined,
        payment: b.payment,
        subject: b.subject || undefined,
        hourly_rate: b.hourly_rate || null,
        payment_days: b.payment_days,
        position: b.position || undefined,
        work_time: b.work_time || undefined,
        workplace: b.workplace || undefined,
        salary: b.salary || null,
      },
      template_id: b.template_id || `builtin:${b.kind}`,
      template_name: b.template_name || label,
      legal_review: tpl.legal_review,
      body: b.template_text || null,
      filled_text: text,
      pdf_document_id: doc.id,
      source: 'web',
      created_by: auth.access.user.id,
      approved_by: auth.access.user.id,
      approved_at: now,
    })
    .select('id')
    .maybeSingle()
  return NextResponse.json({ document_id: doc.id, file_name: fileName, register_id: reg?.id ?? null })
}
