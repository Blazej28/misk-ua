import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { buildKpirBook } from '@/lib/kpir/book'
import { buildJpkEwp, buildJpkPkpir, kpirCsv } from '@/lib/kpir/jpk'

export const maxDuration = 60
export const dynamic = 'force-dynamic'

/**
 * GET /api/ksiegi/export?company_id&year&format=csv|jpk&purpose=1|2
 * CSV księgi albo plik JPK_PKPIR / JPK_EWP (dla ryczałtu) za rok.
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const year = Number(sp.get('year'))
  const format = sp.get('format') === 'jpk' ? 'jpk' : 'csv'
  const purpose = sp.get('purpose') === '2' ? 2 : 1
  const g = await requireCompanyAccess(companyId, { permission: 'finance' })
  if (g.error) return g.error
  if (!Number.isInteger(year) || year < 2020 || year > 2100) return NextResponse.json({ error: 'Nieprawidłowy rok' }, { status: 400 })
  try {
    const book = await buildKpirBook(companyId!, year)
    const ryczalt = book.company.tax_form === 'ryczalt' || book.company.accounting_records === 'ewidencja_przychodow'
    const nip = (book.company.nip || '').replace(/\D/g, '')
    if (format === 'csv') {
      const csv = '﻿' + kpirCsv(book, ryczalt)
      return new NextResponse(csv, {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${ryczalt ? 'ewidencja-przychodow' : 'kpir'}-${nip}-${year}.csv"`,
          'Cache-Control': 'no-store',
        },
      })
    }
    const s = book.settings
    const subject = {
      nip,
      firstName: s.owner_first_name,
      lastName: s.owner_last_name,
      birthDate: s.owner_birth_date,
      fullName: book.company.name,
      taxOffice: s.tax_office_code,
      kasowyPit: s.kasowy_pit,
    }
    if (book.company.legal_form === 'jdg' && !(s.owner_first_name && s.owner_last_name && s.owner_birth_date)) {
      return NextResponse.json({ error: 'Uzupełnij w ustawieniach PIT imię, nazwisko i datę urodzenia właściciela (wymagane w JPK).' }, { status: 400 })
    }
    if (!s.tax_office_code) return NextResponse.json({ error: 'Uzupełnij w ustawieniach PIT kod urzędu skarbowego.' }, { status: 400 })
    const out = ryczalt ? buildJpkEwp(book, subject, purpose) : buildJpkPkpir(book, subject, purpose)
    return new NextResponse(out.xml, {
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Content-Disposition': `attachment; filename="${ryczalt ? 'JPK_EWP' : 'JPK_PKPIR'}-${nip}-${year}.xml"`,
        'Cache-Control': 'no-store',
      },
    })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
