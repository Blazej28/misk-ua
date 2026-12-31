import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { strToU8, zipSync } from 'fflate'
import { requireAccountantPanel } from '@/lib/auth/company-access'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { chunks } from '@/lib/supabase/fetch-all'
import { generateJpk } from '@/lib/jpk/jpk-service'
import { refreshSentSubmissions } from '@/lib/mf/status-server'
import { canBulkGenerate, upoFileName } from '@/lib/jpk-klientow/core'
import { jpkClients } from '@/lib/jpk-klientow/server'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/

/**
 * GET ?month=RRRR-MM – stan JPK_V7 za miesiąc u wszystkich klientów biura.
 * GET ?month=RRRR-MM&zip=1 – wszystkie UPO za miesiąc w jednym pliku ZIP.
 */
export async function GET(request: NextRequest) {
  const u = await requireAccountantPanel({ permission: 'finance' })
  if (u.error) return u.error
  const month = request.nextUrl.searchParams.get('month') ?? ''
  if (!MONTH.test(month)) return apiError(400, 'invalid_month')
  try {
    const rows = await jpkClients(u.scope, month)
    if (request.nextUrl.searchParams.get('zip') !== '1') return NextResponse.json({ month, rows })
    const withUpo = rows.filter(r => r.state === 'upo' && r.submission_id)
    if (!withUpo.length)
      return NextResponse.json({ error: 'Za ten miesiąc nie ma jeszcze żadnego UPO' }, { status: 404 })
    // Porcjami: setki id w `.in()` to zbyt długi adres GET
    const upo = new Map<string, string | null>()
    for (const part of chunks(
      withUpo.map(r => r.submission_id!),
      100,
    )) {
      const { data, error } = await createServiceRoleClient().from('mf_submissions').select('id, upo').in('id', part)
      if (error) throw new Error(error.message)
      for (const s of data ?? []) upo.set(s.id as string, s.upo as string | null)
    }
    const files: Record<string, Uint8Array> = {}
    for (const r of withUpo) {
      const xml = upo.get(r.submission_id!)
      if (!xml) continue
      let name = upoFileName(r.name, r.nip, r.file?.variant ?? 'M', month)
      for (let i = 2; files[name]; i++) name = name.replace(/(_\d+)?\.xml$/, `_${i}.xml`)
      files[name] = strToU8(xml)
    }
    const zip = zipSync(files)
    return new NextResponse(Buffer.from(zip), {
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="UPO_JPK_${month}.zip"`,
        'Cache-Control': 'no-store',
      },
    })
  } catch (e) {
    return NextResponse.json(
      { error: safeErrorText((e as Error).message) },
      { status: safeErrorStatus((e as Error).message) },
    )
  }
}

/**
 * POST { action: 'generate', month, company_ids } – zapisuje plik JPK_V7 (cel: złożenie) u zaznaczonych klientów.
 *   Pomija klientów, u których plik za ten miesiąc już wysłano do MF (wtedy korekta – ręcznie w Rejestrach VAT).
 * POST { action: 'refresh', month } – sprawdza status wysłanych plików i pobiera UPO.
 */
export async function POST(request: NextRequest) {
  const u = await requireAccountantPanel({ permission: 'finance', write: true })
  if (u.error) return u.error
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const month = String(body.month ?? '')
  if (!MONTH.test(month)) return apiError(400, 'invalid_month')
  const deadline = Date.now() + 45_000
  try {
    const rows = await jpkClients(u.scope, month)
    if (body.action === 'refresh') {
      const sent = rows.filter(r => r.state === 'sent')
      let checked = 0
      for (const r of sent) {
        if (Date.now() > deadline) break
        const res = await refreshSentSubmissions({ deadline, companyId: r.company_id, limit: 5 }).catch(() => null)
        checked += res?.checked ?? 0
      }
      return NextResponse.json({ ok: true, checked, waiting: sent.length })
    }
    if (body.action === 'generate') {
      const wanted = new Set(Array.isArray(body.company_ids) ? body.company_ids.map(String) : [])
      const results: { company_id: string; name: string; ok: boolean; message: string }[] = []
      for (const r of rows.filter(x => wanted.has(x.company_id))) {
        if (Date.now() > deadline) {
          results.push({
            company_id: r.company_id,
            name: r.name,
            ok: false,
            message: 'Zabrakło czasu – spróbuj ponownie',
          })
          continue
        }
        if (r.state === 'na') {
          results.push({ company_id: r.company_id, name: r.name, ok: false, message: 'Firma nie jest podatnikiem VAT' })
          continue
        }
        if (!canBulkGenerate(r.state)) {
          results.push({
            company_id: r.company_id,
            name: r.name,
            ok: false,
            message: 'Plik już wysłany do MF – korektę zrób w Rejestrach VAT i JPK',
          })
          continue
        }
        try {
          const g = await generateJpk({
            companyId: r.company_id,
            year: Number(month.slice(0, 4)),
            month: Number(month.slice(5, 7)),
            purpose: 1,
            userId: u.user.id,
          })
          if (g.errors)
            results.push({ company_id: r.company_id, name: r.name, ok: false, message: g.errors.join('. ') })
          else
            results.push({
              company_id: r.company_id,
              name: r.name,
              ok: true,
              message: g.warnings?.length ? `Zapisano (uwagi: ${g.warnings.length})` : 'Zapisano',
            })
        } catch (e) {
          results.push({
            company_id: r.company_id,
            name: r.name,
            ok: false,
            message: safeErrorText((e as Error).message),
          })
        }
      }
      return NextResponse.json({ ok: true, results })
    }
    return apiError(400, 'unknown_action')
  } catch (e) {
    return NextResponse.json(
      { error: safeErrorText((e as Error).message) },
      { status: safeErrorStatus((e as Error).message) },
    )
  }
}
