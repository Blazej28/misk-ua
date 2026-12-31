import { apiError } from '@/lib/http/api-errors'
import { createHash, timingSafeEqual } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { isTargetLanguage } from '@/lib/i18n/core'
import { prefill } from '@/lib/i18n/server'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

/**
 * GET /api/i18n/prefill?lang=en&token=… — tłumaczy z góry cały katalog napisów.
 * Działa tylko z jednorazowym kluczem (zużywany przy pierwszym użyciu; na kolejny język nowy klucz), którego skrót (sha256) jest w system_settings
 * pod kluczem i18n_prefill_token_sha256 (bez wpisu trasa jest wyłączona).
 */
export async function GET(request: NextRequest) {
  const lang = request.nextUrl.searchParams.get('lang')
  // Klucz w nagłówku Authorization: Bearer … (adres z kluczem zostaje w logach i historii); ?token= działa
  // jeszcze w okresie przejściowym, ale klucz i tak jest jednorazowy, więc wyciek adresu nic nie daje.
  const auth = request.headers.get('authorization') ?? ''
  const token = (auth.match(/^Bearer\s+(\S+)$/i)?.[1] ?? request.nextUrl.searchParams.get('token') ?? '').trim()
  const supabase = createServiceRoleClient()
  const { data } = await supabase
    .from('system_settings')
    .select('value')
    .eq('key', 'i18n_prefill_token_sha256')
    .maybeSingle()
  const stored = String(data?.value ?? '')
  const expected = Buffer.from(stored, 'hex')
  const got = createHash('sha256').update(token).digest()
  if (!token || expected.length !== 32 || !timingSafeEqual(expected, got)) {
    return apiError(403, 'forbidden')
  }
  if (!isTargetLanguage(lang)) return NextResponse.json({ error: 'Nieznany język' }, { status: 400 })
  // Jednorazowo i atomowo: klucz zużywa to żądanie, które usunie wpis (dwa równoległe – przechodzi jedno)
  const { data: used } = await supabase
    .from('system_settings')
    .delete()
    .eq('key', 'i18n_prefill_token_sha256')
    .eq('value', stored)
    .select('key')
  if (!used?.length) return apiError(403, 'forbidden')
  const res = await prefill(lang, 200_000)
  return NextResponse.json(res, { headers: { 'Cache-Control': 'no-store' } })
}
