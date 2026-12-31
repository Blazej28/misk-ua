import { normalizeCustomerPhone, phoneDigits, type CommChannel } from './core'
import { metaPhoneInfo, metaSubscribeApp, metaRegisterNumberDetailed } from './providers'
import { sealToken } from './secret'
import { db, reservedSenders } from './server'
import { CC_T } from './texts'

/** Zapis nadawcy firmy. Jeden numer = jedna firma (unikalny indeks w bazie + sprawdzenie tutaj). */
export async function saveChannel(
  companyId: string,
  channel: CommChannel,
  patch: Record<string, unknown>,
): Promise<{ ok: true } | { error: string }> {
  const d = db()
  const row = { company_id: companyId, channel, ...patch, updated_at: new Date().toISOString() }
  const { error } = await d.from('customer_comm_channels').upsert(row, { onConflict: 'company_id,channel' })
  if (error) return { error: /duplicate key|unique/i.test(error.message) ? CC_T.err.numberTaken : error.message }
  return { ok: true }
}

/** Czy numer / identyfikator nie jest już używany przez inną firmę ani przez MiSKę. */
export async function senderFree(
  companyId: string,
  o: { providerRef?: string | null; number?: string | null },
): Promise<string | null> {
  const reserved = reservedSenders()
  if (o.providerRef && reserved.phoneNumberIds.includes(o.providerRef)) return CC_T.err.miskaNumber
  const digits = phoneDigits(o.number)
  if (digits && reserved.numbers.map(phoneDigits).includes(digits)) return CC_T.err.miskaNumber
  const d = db()
  if (o.providerRef) {
    const { data } = await d
      .from('customer_comm_channels')
      .select('company_id')
      .eq('provider_ref', o.providerRef)
      .neq('status', 'off')
      .neq('company_id', companyId)
      .limit(1)
    if (data?.length) return CC_T.err.numberTaken
  }
  if (o.number) {
    const { data } = await d
      .from('customer_comm_channels')
      .select('company_id')
      .eq('sender_number', o.number)
      .neq('status', 'off')
      .neq('mode', 'manual')
      .neq('company_id', companyId)
      .limit(1)
    if (data?.length) return CC_T.err.numberTaken
  }
  return null
}

/** Własny numer WhatsApp przez Meta: sprawdza token u Meta, podpina webhooki i zapisuje (token zaszyfrowany). */
export async function connectOwnMeta(
  companyId: string,
  o: { phoneNumberId: string; wabaId?: string | null; token: string; userId: string; pin?: string | null },
): Promise<{ ok: true; number: string } | { error: string }> {
  const phoneNumberId = o.phoneNumberId.replace(/\D/g, '')
  if (!phoneNumberId || o.token.length < 20) return { error: CC_T.err.metaFields }
  const info = await metaPhoneInfo(phoneNumberId, o.token)
  if (!info.ok) return { error: `${CC_T.err.metaCheck} ${info.error}` }
  const number = normalizeCustomerPhone(`+${info.display.replace(/\D/g, '')}`) ?? info.display
  const taken = await senderFree(companyId, { providerRef: phoneNumberId, number })
  if (taken) return { error: taken }
  const pin = o.pin?.replace(/\D/g, '') ?? ''
  if (pin) {
    if (pin.length !== 6) return { error: `${CC_T.err.metaRegister} PIN` }
    const reg = await metaRegisterNumberDetailed(phoneNumberId, o.token, pin)
    if (!reg.ok) return { error: `${CC_T.err.metaRegister} ${reg.error ?? ''}`.trim() }
  }
  const wabaId = o.wabaId?.replace(/\D/g, '') || null
  const subscribed = wabaId ? await metaSubscribeApp(wabaId, o.token) : false
  const r = await saveChannel(companyId, 'whatsapp', {
    mode: 'own',
    provider: 'meta',
    status: 'active',
    provider_ref: phoneNumberId,
    waba_id: wabaId,
    sender_number: number,
    sender_name: info.name,
    secret_sealed: sealToken(o.token),
    activated_at: new Date().toISOString(),
    last_error: subscribed || !wabaId ? null : CC_T.err.webhookNotSubscribed,
    requested_by: o.userId,
  })
  return 'error' in r ? r : { ok: true, number }
}
