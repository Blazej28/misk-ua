import { isPurchaseNoticeText } from '@/lib/whatsapp/actions/purchase-notice'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireCompanyAccess, requireUser } from '@/lib/auth/company-access'
import { isInvoiceRequest } from '@/lib/si-msk/invoice-request'
import { taxIntentOf } from '@/lib/si-msk/tax-answer'
import { matchCompanyInText } from '@/lib/whatsapp/company-match'
import { normalizeText } from '@/lib/whatsapp/router'
import { hasMessagePrefix } from '@/lib/whatsapp/actions/message'
import { transcribeVoice } from '@/lib/whatsapp/voice'
import { assessVoice, detectVoiceIntent, findSensitive, panelHint, PANEL_VOICE_MAX_BYTES } from '@/lib/voice/voice-core'
import { VOICE_LOCALE as L } from '@/lib/voice/voice-locale'
import { getVoiceRow, isAudioMime, safeId, saveVoiceRecording, type VoiceRow } from '@/lib/voice/store'
import { voiceAccess } from '@/lib/voice/forward'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const NO_STORE = { 'Cache-Control': 'no-store' }
const FORWARD_VIEWERS = ['accountant', 'accountant_admin', 'company_owner', 'company_admin']
/** Nagrań z panelu na osobę dziennie (koszt transkrypcji). */
const DAILY_LIMIT = 60

function view(r: VoiceRow, meId: string, names: Record<string, string>) {
  return {
    id: r.id,
    source: r.source,
    created_at: r.created_at,
    transcript: r.transcript,
    status: r.status,
    intent: r.intent,
    findings: r.findings ?? [],
    forwarded_at: r.forwarded_at,
    has_audio: !!r.storage_path,
    expires_at: r.expires_at,
    bytes: r.bytes,
    mine: r.user_id === meId,
    author: r.user_id ? names[r.user_id] ?? null : null,
  }
}

async function namesOf(ids: string[]) {
  if (!ids.length) return {}
  const { data } = await createServiceRoleClient().from('users').select('id, name').in('id', [...new Set(ids)])
  return Object.fromEntries(((data ?? []) as { id: string; name: string }[]).map(u => [u.id, u.name]))
}

/**
 * GET /api/voice/messages?companyId=…  – nagrania w firmie: moje oraz (dla księgowej, właściciela, administratora) przekazane księgowej.
 * GET /api/voice/messages?id=…         – jedno nagranie (link z wiadomości do księgowej), z kontrolą dostępu.
 */
export async function GET(request: NextRequest) {
  const id = request.nextUrl.searchParams.get('id')
  if (id) {
    const u = await requireUser()
    if (u.error) return u.error
    const row = await getVoiceRow(id)
    if (!row || !(await voiceAccess(row, u.user))) return jsonError(404, 'Запис не знайдено або у вас немає до нього доступу')
    return NextResponse.json({ messages: [view(row, u.user.id, await namesOf(row.user_id ? [row.user_id] : []))] }, { headers: NO_STORE })
  }
  const companyId = request.nextUrl.searchParams.get('companyId')
  const g = await requireCompanyAccess(companyId, { ownOnly: true, write: false })
  if (g.error) return g.error
  const me = g.access.user
  const db = createServiceRoleClient()
  const seeForwarded = !me.previewBy && !!g.access.role && FORWARD_VIEWERS.includes(g.access.role)
  let q = db.from('voice_messages').select('*').eq('company_id', companyId!).order('created_at', { ascending: false }).limit(200)
  q = seeForwarded ? q.or(`user_id.eq.${safeId(me.id)},forwarded_at.not.is.null`) : q.eq('user_id', me.id)
  const { data, error } = await q
  if (error) return NextResponse.json({ messages: [], unavailable: error.code === '42P01' }, { headers: NO_STORE })
  const rows = (data ?? []) as VoiceRow[]
  const names = await namesOf(rows.map(r => r.user_id).filter((x): x is string => !!x))
  return NextResponse.json({ messages: rows.map(r => view(r, me.id, names)) }, { headers: NO_STORE })
}

/**
 * POST /api/voice/messages (multipart: file, companyId) – nagranie z panelu: zapis w prywatnym magazynie,
 * transkrypcja w języku wersji, rozpoznanie polecenia i danych do potwierdzenia.
 */
export async function POST(request: NextRequest) {
  const fd = await request.formData().catch(() => null)
  const companyId = typeof fd?.get('companyId') === 'string' ? String(fd!.get('companyId')) : null
  const g = await requireCompanyAccess(companyId, { ownOnly: true, write: false })
  if (g.error) return g.error
  const me = g.access.user
  const file = fd?.get('file')
  if (!(file instanceof File) || !file.size) return jsonError(400, 'Немає запису')
  if (!isAudioMime(file.type)) return jsonError(400, 'Це не аудіозапис')
  if (file.size > PANEL_VOICE_MAX_BYTES) return jsonError(400, 'Запис задовгий – запишіть коротше повідомлення (до 5 хвилин).')

  const db = createServiceRoleClient()
  const since = new Date()
  since.setUTCHours(0, 0, 0, 0)
  const { count } = await db.from('voice_messages').select('id', { count: 'exact', head: true }).eq('user_id', me.id).eq('source', 'panel').gte('created_at', since.toISOString())
  if ((count ?? 0) >= DAILY_LIMIT) return jsonError(429, 'Ліміт записів на сьогодні вичерпано. Напишіть питання текстом.')

  const buffer = await file.arrayBuffer()
  const t = await transcribeVoice(buffer, file.type)
  const transcript = t.text
  let intent = null as ReturnType<typeof detectVoiceIntent> | null
  let findings: ReturnType<typeof findSensitive> = []
  let otherCompany: { id: string; name: string } | null = null
  if (transcript) {
    const normalized = normalizeText(transcript)
    intent = detectVoiceIntent(normalized, L, { accountant: hasMessagePrefix(normalized), invoice: isInvoiceRequest(normalized), tax: !!taxIntentOf(transcript), purchaseNotice: isPurchaseNoticeText(normalized) })
    findings = findSensitive(transcript, normalized, L)
    // Kilka firm: nagranie wymienia inną firmę niż wybrana w aplikacji → potwierdzenie
    const { data: cu } = await db.from('company_users').select('company_id, companies!inner(id, name, deleted_at)').eq('user_id', me.id).is('companies.deleted_at', null)
    const companies = ((cu ?? []) as unknown as { companies: { id: string; name: string } }[]).map(r => r.companies)
    const named = companies.length > 1 ? matchCompanyInText(transcript, companies, [me.name]) : null
    if (named && named.id !== companyId) otherCompany = { id: named.id, name: named.name }
  }
  const id = await saveVoiceRecording({ buffer, mimeType: file.type, source: 'panel', language: L.lang, transcript, companyId, userId: me.id, intent, findings })
  if (!transcript) return NextResponse.json({ id, transcript: null, error: L.texts.failed }, { status: 422, headers: NO_STORE })
  const check = assessVoice({ intent: intent!, findings, companiesCount: 1, companyNamed: true })
  const needsConfirmation = check.needsConfirmation || !!otherCompany
  return NextResponse.json(
    {
      id,
      transcript,
      intent,
      findings,
      needsConfirmation,
      otherCompany,
      hint: needsConfirmation ? panelHint(check.needsConfirmation ? findings : [], otherCompany?.name ?? null, L) : null,
      stored: !!id,
    },
    { headers: NO_STORE },
  )
}
