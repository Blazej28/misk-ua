import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { isMissingTable } from '@/lib/db-missing'
import { jpkFileName } from '@/lib/jpk/jpk-service'
import { checkStatus, MfError, prepareUpload, sendUpload, statusKind, type AuthPerson, type MfEnv } from '@/lib/mf/gateway'

export const maxDuration = 60
export const dynamic = 'force-dynamic'

const MISSING_153 = 'Najpierw uruchom skrypt SQL 154-wysylka-mf.sql w Supabase.'
const LIST_COLS = 'id, source, source_id, label, env, method, status, file_name, reference_number, status_code, status_text, error, created_at, updated_at'

/** Plik źródłowy do wysyłki: na razie JPK_V7 z Rejestrów VAT (tabela jpk_files). */
async function loadSource(companyId: string, source: string, sourceId: string): Promise<{ xml: string; fileName: string; label: string }> {
  const supabase = createServiceRoleClient()
  if (source === 'jpk_v7') {
    const { data, error } = await supabase.from('jpk_files').select('variant, year, month, purpose, xml').eq('id', sourceId).eq('company_id', companyId).maybeSingle()
    if (error) throw new Error(error.message)
    if (!data) throw new Error('Nie znaleziono pliku JPK')
    return { xml: data.xml, fileName: jpkFileName(data.variant, data.year, data.month, data.purpose), label: `JPK_V7${data.variant} ${String(data.month).padStart(2, '0')}/${data.year}${data.purpose === 2 ? ' (korekta)' : ''}` }
  }
  throw new Error('Nieobsługiwany rodzaj pliku')
}

const fail = (e: unknown, status = 500) => {
  const err = e as { code?: string; message?: string }
  if (isMissingTable(err)) return NextResponse.json({ error: MISSING_153 }, { status: 409 })
  return NextResponse.json({ error: err?.message || 'Nie udało się' }, { status: e instanceof MfError ? 502 : status })
}

/**
 * GET ?company_id&source&source_id — wysyłki pliku.
 * GET ?company_id&id&download=init|upo — metadane do podpisu (InitUpload.xml) albo UPO.
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const g = await requireCompanyAccess(companyId, { permission: 'finance' })
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const id = sp.get('id')
  if (id) {
    const { data, error } = await supabase.from('mf_submissions').select('file_name, init_upload, upo').eq('id', id).eq('company_id', companyId!).maybeSingle()
    if (error) return fail(error)
    if (!data) return NextResponse.json({ error: 'Nie znaleziono wysyłki' }, { status: 404 })
    const upo = sp.get('download') === 'upo'
    if (upo && !data.upo) return NextResponse.json({ error: 'UPO jeszcze nie ma' }, { status: 404 })
    return new NextResponse(upo ? data.upo : data.init_upload, {
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Content-Disposition': `attachment; filename="${upo ? 'UPO-' : 'InitUpload-'}${data.file_name}"`,
        'Cache-Control': 'no-store',
      },
    })
  }
  const { data, error } = await supabase.from('mf_submissions').select(LIST_COLS).eq('company_id', companyId!).eq('source', sp.get('source') ?? '').eq('source_id', sp.get('source_id') ?? '').order('created_at', { ascending: false })
  if (error) return isMissingTable(error) ? NextResponse.json({ ready: false, submissions: [] }) : fail(error)
  return NextResponse.json({ ready: true, submissions: data ?? [] })
}

/**
 * POST { company_id, action: 'send', source, source_id, env, method: 'auth'|'signature', auth? }
 *   auth — wysyła od razu z danymi autoryzującymi (osoba fizyczna; nie zapisujemy ich),
 *   signature — przygotowuje metadane do podpisu kwalifikowanego / zaufanego.
 * POST { company_id, action: 'signed', id, signed } — wysyła podpisane metadane (XAdES).
 * POST { company_id, action: 'status', id } — sprawdza status i pobiera UPO.
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const companyId: string | undefined = body.company_id
  const g = await requireCompanyAccess(companyId, { permission: 'finance' })
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const now = () => new Date().toISOString()

  try {
    if (body.action === 'send') {
      const env: MfEnv = body.env === 'test' ? 'test' : 'prod'
      const method = body.method === 'signature' ? 'signature' : 'auth'
      const src = await loadSource(companyId!, String(body.source ?? ''), String(body.source_id ?? ''))
      let auth: AuthPerson | null = null
      if (method === 'auth') {
        const a = body.auth ?? {}
        auth = { nip: String(a.nip ?? ''), firstName: String(a.firstName ?? ''), lastName: String(a.lastName ?? ''), birthDate: String(a.birthDate ?? ''), amount: Number(String(a.amount ?? '0').replace(',', '.')) || 0 }
        if (!/^\d{10}$/.test(auth.nip.replace(/\D/g, '')) || !auth.firstName.trim() || !auth.lastName.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(auth.birthDate)) {
          return NextResponse.json({ error: 'Podaj NIP, imię, nazwisko i datę urodzenia podatnika oraz kwotę przychodu' }, { status: 400 })
        }
      }
      const prepared = prepareUpload(src.xml, { fileName: src.fileName, env, auth })
      const row = {
        company_id: companyId,
        source: body.source,
        source_id: String(body.source_id),
        label: src.label,
        env,
        method,
        status: 'prepared',
        file_name: prepared.fileName,
        // do podpisu trzymamy metadane bez AuthData i zaszyfrowane części (bez klucza AES)
        init_upload: method === 'auth' ? prepared.initUpload.replace(/<AuthData>[^<]*<\/AuthData>/, '') : prepared.initUpload,
        parts: method === 'signature' ? prepared.parts.map(p => ({ name: p.name, md5: p.md5, data: p.data.toString('base64') })) : null,
        created_by: g.access.user.id,
      }
      const { data: ins, error } = await supabase.from('mf_submissions').insert(row).select('id').single()
      if (error) return fail(error)
      if (method === 'signature') return NextResponse.json({ ok: true, id: ins.id, status: 'prepared' })
      try {
        const ref = await sendUpload(env, prepared.initUpload, prepared.parts)
        await supabase.from('mf_submissions').update({ status: 'sent', reference_number: ref, status_text: 'Wysłano, czekamy na UPO', updated_at: now() }).eq('id', ins.id)
        return NextResponse.json({ ok: true, id: ins.id, status: 'sent', reference: ref })
      } catch (e) {
        await supabase.from('mf_submissions').update({ status: 'error', error: (e as Error).message, updated_at: now() }).eq('id', ins.id)
        throw e
      }
    }

    const id = String(body.id ?? '')
    const { data: sub, error } = await supabase.from('mf_submissions').select('*').eq('id', id).eq('company_id', companyId!).maybeSingle()
    if (error) return fail(error)
    if (!sub) return NextResponse.json({ error: 'Nie znaleziono wysyłki' }, { status: 404 })

    if (body.action === 'signed') {
      if (sub.status !== 'prepared' || !sub.parts) return NextResponse.json({ error: 'Ta wysyłka nie czeka na podpis' }, { status: 400 })
      const signed = String(body.signed ?? '')
      if (!/<(\w+:)?Signature\b/.test(signed) || !/InitUpload/.test(signed)) return NextResponse.json({ error: 'To nie jest podpisany plik metadanych (brak podpisu XAdES albo elementu InitUpload)' }, { status: 400 })
      if (signed.length > 100_000) return NextResponse.json({ error: 'Plik metadanych przekracza 100 KB' }, { status: 400 })
      const parts = (sub.parts as { name: string; data: string }[]).map(p => ({ name: p.name, data: Buffer.from(p.data, 'base64') }))
      try {
        const ref = await sendUpload(sub.env as MfEnv, signed, parts)
        await supabase.from('mf_submissions').update({ status: 'sent', reference_number: ref, parts: null, status_text: 'Wysłano, czekamy na UPO', error: null, updated_at: now() }).eq('id', id)
        return NextResponse.json({ ok: true, status: 'sent', reference: ref })
      } catch (e) {
        await supabase.from('mf_submissions').update({ error: (e as Error).message, updated_at: now() }).eq('id', id)
        throw e
      }
    }

    if (body.action === 'status') {
      if (!sub.reference_number) return NextResponse.json({ error: 'Plik nie został jeszcze wysłany' }, { status: 400 })
      const st = await checkStatus(sub.env as MfEnv, sub.reference_number)
      const kind = statusKind(st.code)
      const status = kind === 'done' ? 'done' : kind === 'rejected' ? 'rejected' : 'sent'
      await supabase.from('mf_submissions').update({ status, status_code: st.code, status_text: st.description, upo: st.upo ?? sub.upo, updated_at: now() }).eq('id', id)
      return NextResponse.json({ ok: true, status, code: st.code, description: st.description, hasUpo: !!(st.upo ?? sub.upo) })
    }

    return NextResponse.json({ error: 'Nieznana akcja' }, { status: 400 })
  } catch (e) {
    return fail(e)
  }
}
