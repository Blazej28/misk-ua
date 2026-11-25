import { createHash, timingSafeEqual } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { isTargetLanguage } from '@/lib/i18n/core'
import { prefill } from '@/lib/i18n/server'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

/**
 * GET /api/i18n/prefill?lang=en&token=… — tłumaczy z góry cały katalog napisów.
 * Działa tylko z jednorazowym kluczem, którego skrót (sha256) jest w system_settings
 * pod kluczem i18n_prefill_token_sha256 (bez wpisu trasa jest wyłączona).
 */
export async function GET(request: NextRequest) {
  const lang = request.nextUrl.searchParams.get('lang')
  const token = request.nextUrl.searchParams.get('token') ?? ''
  const supabase = createServiceRoleClient()
  const { data } = await supabase.from('system_settings').select('value').eq('key', 'i18n_prefill_token_sha256').maybeSingle()
  const expected = Buffer.from(String(data?.value ?? ''), 'hex')
  const got = createHash('sha256').update(token).digest()
  if (!token || expected.length !== 32 || !timingSafeEqual(expected, got)) {
    return NextResponse.json({ error: 'Brak dostępu' }, { status: 403 })
  }
  if (!isTargetLanguage(lang)) return NextResponse.json({ error: 'Nieznany język' }, { status: 400 })
  const res = await prefill(lang, 200_000)
  return NextResponse.json(res, { headers: { 'Cache-Control': 'no-store' } })
}
