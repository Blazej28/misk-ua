import { generateTextTracked } from '@/lib/ai/tracked'
import { localDay, todayLocal } from '@/lib/przechowalnia/core'
import { isDate, isTime, localTime, weekday, type Slot } from './core'
import type { ReplyIntent } from './reply'
import { W } from './texts'
import { AI_MODELS } from '@/lib/ai/models'

const MODELS = [process.env.BOOKING_AI_MODEL, AI_MODELS.fast, AI_MODELS.smart].filter(Boolean) as string[]

/**
 * Gdy reguły nie rozpoznały odpowiedzi klienta – pytamy model, KTÓRY z zaproponowanych terminów wybrał
 * (albo jakiego innego chce). Model nie potwierdza niczego sam: wynik jest tylko wskazówką, termin i tak
 * sprawdzamy w kalendarzu przed zapisem. Do modelu idzie tylko treść odpowiedzi i lista terminów (bez danych klienta).
 */
export async function interpretWithAi(text: string, slots: Slot[]): Promise<ReplyIntent | null> {
  const list = slots
    .map((s, i) => `${i + 1}: ${localDay(s.start)} (${W.dayNames[weekday(localDay(s.start))]}) ${localTime(s.start)}`)
    .join('\n')
  const prompt = `Klient odpowiedział SMS-em/WhatsAppem na propozycję terminów wizyty. Dziś jest ${todayLocal()}.
Zaproponowane terminy:
${list}

Odpowiedź klienta (język: ${W.language}): """${text.slice(0, 600)}"""

Ustal, co klient chce. Odpowiedz WYŁĄCZNIE jednym obiektem JSON, bez komentarzy:
- {"kind":"pick","option":N} – klient jednoznacznie wybrał termin numer N z listy,
- {"kind":"prefer","date":"YYYY-MM-DD"|null,"weekday":0-6|null,"time_from":"HH:MM"|null,"time_to":"HH:MM"|null} – żaden nie pasuje, klient podał, kiedy mu pasuje (0 = niedziela),
- {"kind":"decline"} – żaden termin nie pasuje, bez wskazania innego,
- {"kind":"cancel"} – klient rezygnuje z wizyty,
- {"kind":"unclear"} – nie da się jednoznacznie ustalić (np. pasują dwa terminy albo odpowiedź nie dotyczy terminu).
Jeśli masz jakąkolwiek wątpliwość, wybierz "unclear".`
  for (const model of MODELS) {
    try {
      const { text: out } = await generateTextTracked(
        { source: 'bookings_reply' },
        {
          model,
          abortSignal: AbortSignal.timeout(20_000),
          maxOutputTokens: 200,
          prompt,
        },
      )
      const m = out.match(/\{[\s\S]*\}/)
      if (!m) continue
      const j = JSON.parse(m[0]) as Record<string, unknown>
      if (j.kind === 'pick') {
        const n = Number(j.option)
        return Number.isInteger(n) && n >= 1 && n <= slots.length ? { kind: 'pick', index: n - 1 } : { kind: 'unclear' }
      }
      if (j.kind === 'prefer') {
        const wd = Number(j.weekday)
        return {
          kind: 'prefer',
          preference: {
            date: isDate(j.date) && j.date >= todayLocal() ? j.date : null,
            weekday: j.weekday !== null && Number.isInteger(wd) && wd >= 0 && wd <= 6 ? wd : null,
            timeFrom: isTime(j.time_from) ? j.time_from : null,
            timeTo: isTime(j.time_to) ? j.time_to : null,
          },
        }
      }
      if (j.kind === 'decline' || j.kind === 'cancel' || j.kind === 'unclear') return { kind: j.kind }
      return { kind: 'unclear' }
    } catch (e) {
      console.error('[wizyty] AI', model, e instanceof Error ? e.message : e)
    }
  }
  return null
}
