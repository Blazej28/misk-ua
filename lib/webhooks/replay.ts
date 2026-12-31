/**
 * Ochrona webhooków przed powtórką: podpis Meta nie zawiera czasu, więc przechwycone
 * żądanie z ważnym podpisem można wysłać ponownie dowolnie później. Klucze idempotencji (id wiadomości)
 * trzymamy ograniczony czas – starsze zdarzenia odrzucamy po znaczniku czasu, a statusy nie mogą się cofać.
 */

/** Zajęcia wiadomości Meta (whatsapp_webhook_claims) są sprzątane po 7 dniach – okno musi być krótsze. */
export const META_MESSAGE_MAX_AGE_MS = 6 * 86_400_000

/** Zdarzenie starsze niż okno (znacznik czasu w sekundach unix, jak w Meta). Brak/zły znacznik = nie odrzucamy. */
export function webhookTooOld(timestampSec: string | number | null | undefined, maxAgeMs: number, now = Date.now()) {
  const t = Number(timestampSec)
  if (!Number.isFinite(t) || t <= 0) return false
  return now - t * 1000 > maxAgeMs
}

/** Kolejność statusów wysłanej wiadomości WhatsApp (Meta): sent → delivered → read; failed tylko przed doręczeniem. */
const META_OUT_RANK: Record<string, number> = { sent: 1, delivered: 2, read: 3 }

/** Statusy, których nowy status nie może nadpisać (powtórzony stary webhook nie cofa „przeczytana” do „wysłana”). */
export function metaStatusesNotToOverwrite(next: string): string[] {
  if (next === 'failed') return ['failed', 'delivered', 'read']
  const r = META_OUT_RANK[next]
  if (!r) return []
  return Object.keys(META_OUT_RANK).filter(s => META_OUT_RANK[s] >= r)
}
