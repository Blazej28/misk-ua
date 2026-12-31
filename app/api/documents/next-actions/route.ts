import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { hiddenHrDocumentIds } from '@/lib/documents/hr-only'
import { jsonError, requireCompanyAccess } from '@/lib/auth/company-access'
import { getCompanyModules } from '@/lib/modules/server'
import {
  detectKind,
  insurerIn,
  numberIn,
  personIn,
  plain,
  projectIn,
  type DocKind,
} from '@/lib/documents/next-actions-core'

import { NA_SRV } from '@/lib/documents/next-actions-texts'
import { decisionKeys, learnedFor, type DocDecision } from '@/lib/documents/doc-decisions'
import { allRows } from '@/lib/supabase/fetch-all'

export const dynamic = 'force-dynamic'

interface Target {
  id: string
  label: string
}

/**
 * POST /api/documents/next-actions – „Co z tym zrobić?”: body { companyId, ids: string[], texts?: string[] }
 * (texts = temat i nadawca maila). Dla każdego dokumentu: rodzaj (odczyt AI przy zapisie + słowa z nazwy pliku i maila),
 * co już się stało (Zakupy, polisa, szkic sprzedaży) i proponowany cel: polisa (numer / ubezpieczyciel / polisa
 * dokumentu z tego samego maila), osoba z kartoteki (imię i nazwisko w nazwie pliku), projekt (nazwa w temacie).
 * Bez AI – odpowiedź od razu, dane tylko tej firmy i z uprawnieniami osoby.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { companyId?: string; ids?: unknown; texts?: unknown }
  const companyId = typeof body.companyId === 'string' ? body.companyId : null
  const g = await requireCompanyAccess(companyId, { permission: 'documents', write: false })
  if (g.error) return g.error
  const ids = Array.isArray(body.ids) ? body.ids.filter((x): x is string => typeof x === 'string').slice(0, 30) : []
  if (!ids.length) return jsonError(400, NA_SRV.noDocs)
  const texts = Array.isArray(body.texts)
    ? body.texts
        .filter((x): x is string => typeof x === 'string')
        .map(s => s.slice(0, 500))
        .slice(0, 5)
    : []
  const access = g.access
  const can = (p: string) => access.isSuperAdmin || (access.permissions as string[]).includes(p)
  const supabase = createServiceRoleClient()

  let q = supabase
    .from('documents')
    .select(
      'id, file_name, original_file_name, mime_type, file_url, document_type, tax_authority, counterparty, description, verification_note, ai_invoice_number, insurance_policy_id, ksef_invoice_id, sales_invoice_id, project_id, uploaded_by',
    )
    .eq('company_id', companyId!)
    .in('id', ids)
  if (access.ownOnly) q = q.eq('uploaded_by', access.user.id)
  const { data: rows, error } = await q
  if (error) return jsonError(500, NA_SRV.readFailed)
  const hidden = await hiddenHrDocumentIds(access, companyId!)
  const docs = ((rows ?? []) as Record<string, unknown>[]).filter(d => !hidden.has(String(d.id)))
  const s = (v: unknown) => (typeof v === 'string' ? v : '')

  const modules = await getCompanyModules(companyId!).catch(() => ({}) as Record<string, boolean>)
  const on = (m: string) => (modules as Record<string, boolean>)[m] !== false
  const canPolicies = can('fleet') && on('insurance')
  const canHr = can('hr') && on('hr')

  const [pol, wrk, prj, dec] = await Promise.all([
    canPolicies
      ? supabase
          .from('insurance_policies')
          .select('id, policy_number, insurer_name, insured_object, end_date, status')
          .eq('company_id', companyId!)
          .neq('status', 'cancelled')
          .order('end_date', { ascending: false })
          .limit(300)
      : Promise.resolve({ data: [] }),
    canHr
      ? supabase
          .from('attendance_workers')
          .select('id, first_name, last_name, active, archived_at')
          .eq('company_id', companyId!)
          .limit(1000)
      : Promise.resolve({ data: [] }),
    supabase.from('projects').select('id, name, contract_number, status').eq('company_id', companyId!).limit(500),
    // wcześniejsze wybory tej firmy w „Co z tym zrobić?” (MiSKa się uczy); bez migracji = pusto
    allRows(
      supabase
        .from('miska_document_decisions')
        .select('keys, action, target_id, created_at')
        .eq('company_id', companyId!)
        .order('created_at', { ascending: false }),
    ),
  ])
  const decisions = (dec.error ? [] : (dec.data ?? [])) as DocDecision[]
  // dokumenty już w Moje dokumenty → Licencje (główny plik albo starsza wersja); bez migracji = pusto
  const { data: lic } = await supabase
    .from('company_licenses')
    .select('name, document_id, document_ids')
    .eq('company_id', companyId!)
    .limit(500)
  const licenseOf = new Map<string, string>()
  for (const l of (lic ?? []) as { name: string; document_id: string | null; document_ids: string[] | null }[])
    for (const id of [l.document_id, ...(l.document_ids ?? [])]) if (id) licenseOf.set(id, l.name)
  const policies = (pol.data ?? []) as {
    id: string
    policy_number: string
    insurer_name: string | null
    insured_object: string | null
    end_date: string
  }[]
  const workers = (wrk.data ?? []) as {
    id: string
    first_name: string
    last_name: string
    active?: boolean
    archived_at?: string | null
  }[]
  const projects = (
    (prj.data ?? []) as { id: string; name: string; contract_number: string | null; status: string | null }[]
  ).filter(p => p.status !== 'archived')
  const policyLabel = (p: (typeof policies)[number]) =>
    NA_SRV.policyLabel(p.insurer_name, p.policy_number, p.insured_object).slice(0, 120)

  // Polisy już przypięte do dokumentów z tego samego maila (np. polisa WARTA, a obok IPID i OWU WARTA)
  const linkedPolicies = new Set(docs.map(d => s(d.insurance_policy_id)).filter(Boolean))
  const mailText = texts.join(' ')

  const out = docs.map(d => {
    const name = s(d.original_file_name) || s(d.file_name)
    const own = [name, s(d.counterparty), s(d.description), s(d.ai_invoice_number), s(d.verification_note)].join(' ')
    const { kind, confident } = detectKind({
      documentType: s(d.document_type) || null,
      taxAuthority: s(d.tax_authority) || null,
      fileName: name,
      texts: [mailText, s(d.counterparty), s(d.description)],
    })
    const suggest: { policy?: Target; worker?: Target; project?: Target } = {}

    if (policies.length && (kind === 'policy' || kind === 'other' || kind === 'cost_invoice')) {
      const current = s(d.insurance_policy_id)
      const byNumber = policies.find(p => numberIn(own, p.policy_number) || numberIn(mailText, p.policy_number))
      const insurer = insurerIn(`${own} ${mailText}`)
      const sibling = !current
        ? policies.find(p => linkedPolicies.has(p.id) && (!insurer || plain(p.insurer_name ?? '').includes(insurer)))
        : undefined
      const byInsurer = insurer ? policies.filter(p => plain(p.insurer_name ?? '').includes(insurer)) : []
      const best = byNumber ?? sibling ?? (byInsurer.length === 1 ? byInsurer[0] : undefined)
      if (best && best.id !== current) suggest.policy = { id: best.id, label: policyLabel(best) }
    }
    if (
      workers.length &&
      (kind === 'employee' || kind === 'bhp' || kind === 'other' || kind === 'contract' || kind === 'official')
    ) {
      const hits = workers.filter(w => personIn(`${name} ${mailText}`, w.first_name, w.last_name))
      const w = hits.find(x => x.active !== false && !x.archived_at) ?? hits[0]
      if (w && hits.length <= 2) suggest.worker = { id: w.id, label: `${w.first_name} ${w.last_name}` }
    }
    if (projects.length && !s(d.project_id)) {
      const p = projects.find(x => projectIn(`${name} ${mailText}`, x.name, x.contract_number))
      if (p) suggest.project = { id: p.id, label: p.name }
    }
    // Tak ta firma robiła z podobnymi dokumentami (2 zgodne decyzje): akcja na początek, a cel, gdy nic lepszego nie znaleźliśmy
    const learned = decisions.length
      ? learnedFor(decisionKeys({ kind, confident, texts, counterparty: s(d.counterparty) }), decisions)
      : null
    if (learned?.targetId && learned.action === 'project' && !suggest.project && !s(d.project_id)) {
      const p = projects.find(x => x.id === learned.targetId)
      if (p) suggest.project = { id: p.id, label: p.name }
    }
    if (
      learned?.targetId &&
      learned.action === 'policy' &&
      !suggest.policy &&
      learned.targetId !== s(d.insurance_policy_id)
    ) {
      const p = policies.find(x => x.id === learned.targetId)
      if (p) suggest.policy = { id: p.id, label: policyLabel(p) }
    }
    const policy = s(d.insurance_policy_id) ? policies.find(p => p.id === d.insurance_policy_id) : undefined
    return {
      id: String(d.id),
      name,
      mime: s(d.mime_type),
      fileUrl: s(d.file_url) || null,
      documentType: s(d.document_type) || 'other',
      kind: kind as DocKind,
      confident,
      done: {
        purchase: s(d.ksef_invoice_id) || null,
        sales: s(d.sales_invoice_id) || null,
        policy: policy
          ? { id: policy.id, label: policyLabel(policy) }
          : s(d.insurance_policy_id)
            ? { id: s(d.insurance_policy_id), label: '' }
            : null,
        project: s(d.project_id)
          ? { id: s(d.project_id), label: projects.find(p => p.id === d.project_id)?.name ?? '' }
          : null,
        license: licenseOf.get(String(d.id)) ?? null,
      },
      suggest,
      learned: learned?.action ?? null,
    }
  })
  // kolejność jak w zapytaniu (kolejność załączników w mailu)
  out.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id))
  return NextResponse.json(
    {
      documents: out,
      can: {
        policies: canPolicies,
        licenses: !access.ownOnly && can('documents'),
        hr: canHr,
        invoices: can('invoices'),
        protocols: can('invoices') && on('site_protocols'),
        folders: !access.ownOnly,
        projects: true,
      },
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
