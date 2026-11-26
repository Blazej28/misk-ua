import twilio from 'twilio'
import { anyDemoPhone, DEMO_BLOCKED_MESSAGE, isDemoRequest } from '@/lib/demo/guard'

/**
 * Zwykłe SMS-y przez Twilio. Wymaga TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN i TWILIO_SMS_FROM
 * (numer albo nazwa nadawcy). Gdy czegoś brakuje, wywołujący używa linku sms: w telefonie.
 */
export function smsConfigured(): boolean {
  return !!(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_SMS_FROM)
}

/** Numer w formacie +48…: dodaje +48 do 9-cyfrowych polskich numerów. Zwraca null, gdy numer jest zły. */
export function normalizePhone(v: unknown): string | null {
  const raw = String(v ?? '').replace(/[\s()-]/g, '')
  if (/^\d{9}$/.test(raw)) return `+48${raw}`
  if (/^00\d{8,15}$/.test(raw)) return `+${raw.slice(2)}`
  if (/^\+\d{8,15}$/.test(raw)) return raw
  return null
}

export async function sendSms(to: string, body: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if ((await isDemoRequest()) || (await anyDemoPhone([to]))) return { ok: false, error: DEMO_BLOCKED_MESSAGE }
  if (!smsConfigured()) return { ok: false, error: 'SMS nie są skonfigurowane' }
  try {
    await twilio(process.env.TWILIO_ACCOUNT_SID!, process.env.TWILIO_AUTH_TOKEN!).messages.create({ from: process.env.TWILIO_SMS_FROM!, to, body: body.slice(0, 600) })
    return { ok: true }
  } catch (e) {
    console.error('[sms] błąd Twilio:', (e as Error).message)
    return { ok: false, error: (e as Error).message }
  }
}
