import { NextRequest, NextResponse, after } from 'next/server'
import { isValidMetaSignature, parseMetaWebhook, verifyMetaChallenge } from '@/lib/whatsapp/meta'
import { claimMessages, processMessage, saveStatuses } from '@/lib/whatsapp/meta-process'

// Odczyt dokumentu przez AI i MiSKa działają po odpowiedzi (after) – potrzebują więcej czasu
export const maxDuration = 120

/** Weryfikacja adresu webhooka w panelu Meta (hub.challenge). */
export async function GET(request: NextRequest) {
  const challenge = verifyMetaChallenge(new URL(request.url).searchParams)
  if (challenge === null) return new NextResponse('Forbidden', { status: 403 })
  return new NextResponse(challenge, { headers: { 'Content-Type': 'text/plain' } })
}

/**
 * Webhook Meta Cloud API: wiadomości od użytkowników i statusy wysłanych.
 * Meta oczekuje szybkiego 200 – przed odpowiedzią tylko zapisujemy zajęcie wszystkich wiadomości (z kopią do wznowienia
 * przez cron), resztę robimy po odpowiedzi (after). Nieudany zapis = 503, Meta ponowi webhook (audyt PERF-10).
 */
export async function POST(request: NextRequest) {
  const raw = await request.text()
  if (!isValidMetaSignature(raw, request.headers.get('x-hub-signature-256'))) {
    console.warn('[whatsapp/meta-webhook] odrzucono żądanie bez ważnego podpisu Meta')
    return new NextResponse('Forbidden', { status: 403 })
  }
  let payload: unknown
  try {
    payload = JSON.parse(raw)
  } catch {
    return new NextResponse('Bad Request', { status: 400 })
  }
  const { messages, statuses } = parseMetaWebhook(payload)
  const { mine, error } = await claimMessages(messages)
  if (error) console.error('[whatsapp/meta-webhook] zapis zajęcia:', error)

  after(async () => {
    for (const m of mine) {
      try {
        await processMessage(m, { claimed: true })
      } catch (e) {
        console.error('[whatsapp/meta-webhook] wiadomość:', (e as Error).message)
      }
    }
    if (statuses.length) await saveStatuses(statuses)
  })

  if (error) return NextResponse.json({ error: 'Spróbuj ponownie później' }, { status: 503 })
  return NextResponse.json({ ok: true })
}
