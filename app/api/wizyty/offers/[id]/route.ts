import { NextRequest, NextResponse } from 'next/server'
import { errorJson, guardCompanyBookings, notFound, readBody, rowCompany } from '@/lib/bookings/api'
import { db, getOffer, handleOfferReply } from '@/lib/bookings/server'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/**
 * POST {action: 'reply', text, send?} — odpowiedź klienta wklejona w panelu (np. odpisał na prywatny WhatsApp):
 *   rozpoznanie, rezerwacja albo nowe terminy, gotowa odpowiedź (wysłana albo link „wyślij z telefonu”);
 * POST {action: 'cancel'} — zamknięcie propozycji.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const companyId = await rowCompany('booking_offers', id)
  if (!companyId) return notFound()
  const g = await guardCompanyBookings(companyId, true)
  if (g.error) return g.error
  const body = await readBody(request)
  const offer = await getOffer(companyId, id)
  if (!offer) return notFound()
  if (body.action === 'cancel') {
    const { error } = await db()
      .from('booking_offers')
      .update({ status: 'cancelled', updated_at: new Date().toISOString() })
      .eq('id', id)
    return error ? errorJson(error.message) : NextResponse.json({ ok: true })
  }
  const text = String(body.text ?? '')
    .trim()
    .slice(0, 2000)
  if (!text) return errorJson('text')
  try {
    return NextResponse.json(
      await handleOfferReply(offer, text, { channel: offer.channel ?? 'whatsapp', send: body.send !== false }),
    )
  } catch (e) {
    return errorJson((e as Error).message, 500)
  }
}
