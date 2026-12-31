import { NextRequest } from 'next/server'
import { readBody } from '@/lib/vehicle-history/api'
import { guardModule, moduleResult } from '@/lib/modules/guard'
import { createComplaint, invoiceHint, listComplaints } from '@/lib/complaints/server'

export const dynamic = 'force-dynamic'

/** GET ?company_id= — reklamacje firmy (`otwarte=1` bez zamkniętych); z ?faktura=<numer> — podpowiedź klienta i towarów z tej faktury. */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const g = await guardModule('complaints', companyId)
  if (g.error) return g.error
  return moduleResult(
    'complaints',
    sp.has('faktura')
      ? await invoiceHint(companyId!, sp.get('faktura'))
      : await listComplaints(companyId!, sp.has('otwarte')),
  )
}

/** POST { company_id, product, basis, description, … } — nowa reklamacja (numer i termin nadaje serwer). */
export async function POST(request: NextRequest) {
  const b = await readBody(request)
  const companyId = typeof b.company_id === 'string' ? b.company_id : null
  const g = await guardModule('complaints', companyId, true)
  return g.error ?? moduleResult('complaints', await createComplaint(companyId!, b, g.userId), 201)
}
