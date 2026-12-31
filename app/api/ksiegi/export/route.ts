import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { buildKpirBook } from '@/lib/kpir/book'
import { kpirCsv } from '@/lib/kpir/jpk'
import { buildKpirJpkFile, buildKpirStFile, isRyczaltBook, KpirJpkError } from '@/lib/kpir/jpk-server'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { logDataExport } from '@/lib/access-history'

export const maxDuration = 60
export const dynamic = 'force-dynamic'

/**
 * GET /api/ksiegi/export?company_id&year&format=csv|jpk|jpk_st&purpose=1|2
 * CSV księgi, plik JPK_PKPIR / JPK_EWP (dla ryczałtu) albo JPK_ST (środki trwałe) za rok.
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const year = Number(sp.get('year'))
  const f = sp.get('format')
  const format = f === 'jpk' || f === 'jpk_st' ? f : 'csv'
  const purpose = sp.get('purpose') === '2' ? 2 : 1
  const g = await requireCompanyAccess(companyId, { permission: 'finance' })
  if (g.error) return g.error
  if (!Number.isInteger(year) || year < 2020 || year > 2100) return apiError(400, 'invalid_year')
  try {
    const book = await buildKpirBook(companyId!, year)
    const ryczalt = isRyczaltBook(book)
    const nip = (book.company.nip || '').replace(/\D/g, '')
    const what =
      format === 'csv'
        ? ryczalt
          ? 'Ewidencja przychodów (CSV)'
          : 'KPiR (CSV)'
        : format === 'jpk_st'
          ? 'JPK_ST'
          : 'JPK księgi'
    await logDataExport(companyId!, g.access.user, `${what}, rok ${year}`)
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
    const out =
      format === 'jpk_st'
        ? await buildKpirStFile(companyId!, year, purpose, book)
        : { ...(await buildKpirJpkFile(companyId!, year, purpose, book)), warnings: [] as string[] }
    return new NextResponse(out.xml, {
      headers: {
        'X-Jpk-Warnings': encodeURIComponent(out.warnings.join(' | ')),
        'Content-Type': 'application/xml; charset=utf-8',
        'Content-Disposition': `attachment; filename="${out.fileName}"`,
        'Cache-Control': 'no-store',
      },
    })
  } catch (e) {
    if (e instanceof KpirJpkError) return NextResponse.json({ error: safeErrorText(e.message) }, { status: 400 })
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}
