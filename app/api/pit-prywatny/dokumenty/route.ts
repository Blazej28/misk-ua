import { NextRequest, NextResponse } from 'next/server'
import { del, get } from '@vercel/blob'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireUser } from '@/lib/auth/company-access'
import { putPrivateFile } from '@/lib/storage/private-blob'
import { readPersonalDoc } from '@/lib/personal/ai'
import { resolvePersonalOwner } from '@/lib/personal/access'
import { DOC_KINDS, EXTRACT_VERSION, kindFromFileName, normalizeForm, type DocKind } from '@/lib/personal/docs'
import { safeErrorText } from '@/lib/security/safe-error'

export const maxDuration = 120
export const dynamic = 'force-dynamic'

const MAX_BYTES = 10 * 1024 * 1024
const ALLOWED = /^(application\/pdf|application\/xml|text\/xml|image\/(png|jpeg|webp))$/

/**
 * POST multipart: file, kind? (podpowiedź), year? (podpowiedź)
 * Zapisuje PIT-11 / PIT-8C / UPO / poprzednie zeznanie w prywatnym schowku (tylko właściciel ma dostęp)
 * i odczytuje kwoty przez AI. Plik pobierasz sam z e-Urzędu Skarbowego (Twój e-PIT → Dokumenty).
 */
export async function POST(request: NextRequest) {
  const u = await requireUser()
  if (u.error) return u.error
  const form = await request.formData().catch(() => null)
  const who = await resolvePersonalOwner(u.user, String(form?.get('owner') ?? '') || null)
  if (!who) return NextResponse.json({ error: 'Nie masz dostępu do tego konta' }, { status: 403 })
  const ownerId = who.ownerId
  const supabase = createServiceRoleClient()
  const { data: account } = await supabase.from('personal_accounts').select('user_id').eq('user_id', ownerId).maybeSingle()
  if (!account) return NextResponse.json({ error: 'Najpierw załóż konto prywatne' }, { status: 404 })

  const file = form?.get('file')
  if (!(file instanceof File)) return NextResponse.json({ error: 'Wybierz plik' }, { status: 400 })
  if (file.size > MAX_BYTES) return NextResponse.json({ error: 'Plik jest za duży (max 10 MB)' }, { status: 400 })
  const lower = file.name.toLowerCase()
  const mime = file.type || (lower.endsWith('.xml') ? 'application/xml' : lower.endsWith('.pdf') ? 'application/pdf' : '')
  if (!ALLOWED.test(mime)) return NextResponse.json({ error: 'Obsługujemy PDF, XML i zdjęcia (JPG, PNG)' }, { status: 400 })

  const hintKind = String(form?.get('kind') ?? '')
  const hint: DocKind | undefined = (DOC_KINDS as readonly string[]).includes(hintKind) ? (hintKind as DocKind) : kindFromFileName(file.name)
  const hintYear = Number(form?.get('year'))
  const buf = new Uint8Array(await file.arrayBuffer())

  const ext = mime === 'application/pdf' ? 'pdf' : /xml/.test(mime) ? 'xml' : mime.split('/')[1].replace('jpeg', 'jpg')
  const safeUser = ownerId.replace(/[^A-Za-z0-9_-]/g, '')
  const path = `personal/${safeUser}/${crypto.randomUUID()}.${ext}`
  let stored: { url: string } | null = null
  try {
    stored = await putPrivateFile(path, Buffer.from(buf), mime)
  } catch (e) {
    console.error('[pit-prywatny] blob error:', (e as Error).message)
  }

  let extracted
  try {
    extracted = await readPersonalDoc(buf, mime, hint)
  } catch (e) {
    console.error('[pit-prywatny] ai error:', (e as Error).message)
    extracted = null
  }
  const year = extracted?.year ?? (Number.isInteger(hintYear) && hintYear >= 2000 && hintYear <= 2100 ? hintYear : null)
  const row = {
    user_id: ownerId,
    year,
    kind: extracted?.kind ?? hint ?? 'INNE',
    payer_name: extracted?.payer_name ?? (extracted?.statement?.institution ?? null),
    file_name: file.name.slice(0, 200),
    file_path: stored ? path : null,
    mime,
    extracted: extracted ?? {},
  }
  let { data, error } = await supabase.from('personal_tax_documents').insert(row).select('*').single()
  // Baza bez migracji 066 nie zna rodzaju ZESTAWIENIE: zapisz jako „Inny dokument” (kwoty zostają w extracted.statement)
  if (error && row.kind === 'ZESTAWIENIE' && /check|violates/i.test(error.message)) {
    ;({ data, error } = await supabase.from('personal_tax_documents').insert({ ...row, kind: 'INNE' }).select('*').single())
  }
  if (error) return NextResponse.json({ error: safeErrorText(error?.message) }, { status: 500 })
  return NextResponse.json({
    ok: true,
    document: data,
    warning: extracted ? null : 'Plik zapisany, ale nie udało się odczytać kwot. Wpisz je ręcznie w zeznaniu.',
  })
}

/** DELETE ?id – usuwa wgrany dokument (także plik). */
export async function DELETE(request: NextRequest) {
  const u = await requireUser()
  if (u.error) return u.error
  const id = request.nextUrl.searchParams.get('id') ?? ''
  const supabase = createServiceRoleClient()
  const { data: doc } = await supabase.from('personal_tax_documents').select('id, file_path').eq('id', id).eq('user_id', u.user.id).maybeSingle()
  if (!doc) return NextResponse.json({ error: 'Nie znaleziono' }, { status: 404 })
  if (doc.file_path) await del(doc.file_path).catch(() => undefined)
  const { error } = await supabase.from('personal_tax_documents').delete().eq('id', id).eq('user_id', u.user.id)
  if (error) return NextResponse.json({ error: safeErrorText(error?.message) }, { status: 500 })
  return NextResponse.json({ ok: true })
}

/**
 * PATCH { id, kind?, form?, year? } – poprawka, gdy MiSKA źle rozpoznała dokument
 * (np. użytkownik wybiera z listy, jaki to PIT).
 */
export async function PATCH(request: NextRequest) {
  const u = await requireUser()
  if (u.error) return u.error
  const body = (await request.json().catch(() => ({}))) as { id?: string; kind?: string; form?: string | null; year?: number | null; owner?: string; reread?: boolean }
  const who = await resolvePersonalOwner(u.user, body.owner ?? null)
  if (!who) return NextResponse.json({ error: 'Nie masz dostępu do tego konta' }, { status: 403 })
  const supabase = createServiceRoleClient()
  const { data: doc } = await supabase.from('personal_tax_documents').select('id, kind, year, extracted, file_path, mime').eq('id', body.id ?? '').eq('user_id', who.ownerId).maybeSingle()
  if (!doc) return NextResponse.json({ error: 'Nie znaleziono' }, { status: 404 })

  // Ponowne odczytanie zapisanego pliku (np. starszy odczyt bez kwot PIT-38 / stawek PIT-28). Raz na dokument.
  if (body.reread) {
    const prev = (doc.extracted as Record<string, unknown>) ?? {}
    if (Number(prev.extract_v ?? 0) >= EXTRACT_VERSION) return NextResponse.json({ ok: true, skipped: true })
    if (!doc.file_path) return NextResponse.json({ error: 'Brak pliku' }, { status: 400 })
    try {
      const file = await get(doc.file_path, { access: 'private' })
      if (!file || file.statusCode !== 200) throw new Error('Nie znaleziono pliku')
      const buf = new Uint8Array(await new Response(file.stream).arrayBuffer())
      const fresh = await readPersonalDoc(buf, doc.mime || file.blob.contentType || 'application/pdf', doc.kind as DocKind)
      const { kind: _kind, ...rest } = fresh
      void _kind
      const extracted = { ...prev, ...rest, form: fresh.form ?? prev.form ?? null, reread_at: new Date().toISOString() }
      const { data, error } = await supabase.from('personal_tax_documents').update({ extracted, year: doc.year ?? fresh.year }).eq('id', doc.id).eq('user_id', who.ownerId).select('*').single()
      if (error) throw error
      return NextResponse.json({ ok: true, document: data })
    } catch (e) {
      // zapamiętaj próbę, żeby nie odczytywać w kółko
      await supabase.from('personal_tax_documents').update({ extracted: { ...prev, extract_v: EXTRACT_VERSION, reread_at: new Date().toISOString() } }).eq('id', doc.id).eq('user_id', who.ownerId)
      return NextResponse.json({ error: (e as Error).message || 'Nie udało się odczytać' }, { status: 500 })
    }
  }

  const patch: Record<string, unknown> = {}
  if (body.kind !== undefined) {
    if (!(DOC_KINDS as readonly string[]).includes(body.kind)) return NextResponse.json({ error: 'Nieznany rodzaj dokumentu' }, { status: 400 })
    patch.kind = body.kind
  }
  if (body.year !== undefined) {
    const y = body.year === null ? null : Number(body.year)
    if (y !== null && !(Number.isInteger(y) && y >= 2000 && y <= 2100)) return NextResponse.json({ error: 'Nieprawidłowy rok' }, { status: 400 })
    patch.year = y
  }
  if (body.form !== undefined) {
    patch.extracted = { ...((doc.extracted as Record<string, unknown>) ?? {}), form: normalizeForm(body.form) }
  }
  if (!Object.keys(patch).length) return NextResponse.json({ error: 'Brak zmian' }, { status: 400 })
  const { data, error } = await supabase.from('personal_tax_documents').update(patch).eq('id', doc.id).eq('user_id', who.ownerId).select('*').single()
  if (error) return NextResponse.json({ error: safeErrorText(error?.message) }, { status: 500 })
  return NextResponse.json({ ok: true, document: data })
}
