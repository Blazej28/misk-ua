import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireRowCompanyAccess } from '@/lib/auth/company-access'
import { buildContractPdf } from '@/lib/hr/contracts/generator'
import {
  BUILTIN_TEMPLATES,
  builtinTemplate,
  contractValues,
  fillTemplate,
  isFemale,
  missingFields,
} from '@/lib/hr/contracts/templates'
import { companyAddress, contractFonts, safeFileName } from '@/lib/hr/contracts/pdf-fonts'
import { employmentContractData } from '@/lib/hr/employment-contract'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

/**
 * GET /api/hr/contracts/[id]/pdf – wydruk umowy o pracę (PDF do podpisu) z szablonu.
 * Szablon: ?template=<uuid> (zatwierdzony szablon firmy) albo builtin:… (wzór programu), bez parametru – najnowszy zatwierdzony szablon
 * umowy o pracę firmy, a gdy go nie ma – wzór programu. ?download=1 – pobranie zamiast podglądu.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await requireRowCompanyAccess('employment_contracts', id, { permission: 'hr', module: 'hr' })
  if (g.error) return g.error
  const companyId = g.companyId!
  const supabase = createServiceRoleClient()
  const { data: c } = await supabase
    .from('employment_contracts')
    .select('*')
    .eq('id', id)
    .eq('company_id', companyId)
    .maybeSingle()
  if (!c) return apiError(404, 'contract_not_found')
  const templateId = request.nextUrl.searchParams.get('template')
  const [{ data: e }, { data: company }, { data: templates }] = await Promise.all([
    supabase
      .from('employees')
      .select('first_name, last_name, pesel, street_address, city, postal_code')
      .eq('id', c.employee_id)
      .maybeSingle(),
    supabase
      .from('companies')
      .select('name, nip, regon, address, street, city, postal_code')
      .eq('id', companyId)
      .maybeSingle(),
    supabase
      .from('hr_contract_templates')
      .select('id, body, approved_at, updated_at')
      .eq('company_id', companyId)
      .eq('kind', 'employment_contract')
      .not('approved_at', 'is', null)
      .order('updated_at', { ascending: false }),
  ])
  if (!e || !company) return jsonError(404, 'Brak danych pracownika albo firmy')
  const builtin = templateId?.startsWith('builtin')
    ? (BUILTIN_TEMPLATES.find(t => t.id === templateId && t.kind === 'employment_contract') ??
      builtinTemplate('employment_contract'))
    : null
  const own = builtin ? undefined : templateId ? (templates ?? []).find(t => t.id === templateId) : templates?.[0]
  if (templateId && !builtin && !own) return jsonError(404, 'Nie znaleziono zatwierdzonego szablonu')
  const body = builtin?.body ?? (own?.body as string | undefined) ?? builtinTemplate('employment_contract').body

  const address = companyAddress(company)
  const data = employmentContractData(c, e, {
    name: company.name as string,
    address,
    nip: (company.nip as string) || null,
    regon: (company.regon as string) || null,
  })
  const values = contractValues(data)
  const text = fillTemplate(body, values, isFemale(data.worker.pesel))
  const title = `Umowa o pracę nr ${data.number}`
  const { bytes } = await buildContractPdf(
    text,
    { name: data.company.name, address, nip: data.company.nip, title },
    await contractFonts(),
  )
  const fileName = `Umowa_o_prace_${safeFileName(data.number)}_${safeFileName(`${data.worker.last_name}_${data.worker.first_name}`)}.pdf`
  const missing = missingFields(body, values)
  return new NextResponse(Buffer.from(bytes), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `${request.nextUrl.searchParams.get('download') ? 'attachment' : 'inline'}; filename="${fileName}"`,
      'Cache-Control': 'no-store',
      // brakujące dane (np. PESEL, adres) – okno w programie pokazuje je jako podpowiedź
      'X-Missing-Fields': encodeURIComponent(missing.join(', ')),
    },
  })
}
