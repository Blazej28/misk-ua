import { apiError } from '@/lib/http/api-errors'
import { ipRateLimited } from '@/lib/security/ip-rate-limit'
import { z } from 'zod'
import { NextRequest, NextResponse } from 'next/server'
import { jsonError, requireCompanyAccess } from '@/lib/auth/company-access'
import { planWithAi } from '@/lib/file-analysis/plan-ai'
import { planRequestSchema, type PlanRequestBody } from '@/lib/file-analysis/types'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * POST /api/analiza-plikow/plan – plan operacji na plikach (Analiza plików).
 * Dostaje tylko opis tabel (kolumny, przykładowe wiersze, powtarzające się opisy), nie całe pliki; nic nie zapisuje
 * poza licznikiem tokenów AI firmy.
 */
export async function POST(request: NextRequest) {
  const raw = await request.text()
  if (raw.length > 400_000) return jsonError(413, 'Za dużo danych')
  let body: PlanRequestBody
  try {
    body = planRequestSchema.parse(JSON.parse(raw))
  } catch (e) {
    // bez treści plików – tylko ścieżki pól, żeby w logach było widać, co odrzuciła walidacja
    const issues = e instanceof z.ZodError ? e.issues.slice(0, 5).map(i => `${i.path.join('.')}: ${i.code}`) : ['json']
    console.warn('[file-analysis] plan 400', issues.join('; '))
    return apiError(400, 'invalid_data')
  }
  // Plan AI zużywa limit firmy: bez „Tylko podgląd” i z limitem na osobę (przegląd 15.12, C-9)
  const g = await requireCompanyAccess(body.company_id, { write: true })
  if (g.error) return g.error
  if (await ipRateLimited(`file-plan:${g.access.user.id}`, request.headers, 60, 60 * 60 * 1000))
    return jsonError(429, 'Za dużo zapytań do AI w krótkim czasie. Spróbuj za kilka minut.')
  try {
    const plan = await planWithAi(
      { briefs: body.tables, instruction: body.instruction, previous: body.previous, error: body.error },
      { companyId: body.company_id, userId: g.access.user.id },
    )
    return NextResponse.json({ plan }, { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return jsonError(502, 'AI')
  }
}
