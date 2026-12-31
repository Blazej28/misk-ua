import { NextRequest } from 'next/server'
import { guardModule, moduleResult } from '@/lib/modules/guard'
import { readBody } from '@/lib/vehicle-history/api'
import { importTransactions, undoImport } from '@/lib/fuel-cards/server'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** POST { company_id, provider, rows } — transakcje odczytane z pliku operatora karty (powtórzone pomija). */
export async function POST(request: NextRequest) {
  const b = await readBody(request)
  const companyId = typeof b.company_id === 'string' ? b.company_id : null
  const g = await guardModule('fuel_cards', companyId, true, 'fleet')
  return g.error ?? moduleResult('fuel_cards', await importTransactions(companyId!, b, g.userId), 201)
}

/** DELETE ?company_id=&import=<id> — cofnięcie importu. */
export async function DELETE(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const g = await guardModule('fuel_cards', companyId, true, 'fleet')
  return g.error ?? moduleResult('fuel_cards', await undoImport(companyId!, sp.get('import') ?? ''))
}
