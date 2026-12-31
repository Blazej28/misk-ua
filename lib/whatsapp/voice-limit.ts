import { workerMemberships } from '@/lib/site-workers/service'
import { workersByPhone as vehicleWorkers } from '@/lib/vehicle-history/server'
import { workersByPhone as hrWorkers } from '@/lib/hr/posting/self'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { keyRateLimited } from '@/lib/security/ip-rate-limit'
import { AMBIGUOUS_PHONE, findUserByPhone } from '@/lib/whatsapp/incoming'

/**
 * Limit nagrań głosowych z WhatsAppa sprawdzany PRZED pobraniem pliku i przepisaniem go modelem (audyt 360, SEC-08):
 * bez tego dowolny obcy numer mógł wysyłać nagrania bez końca na koszt MiSK. Numer osoby z kontem albo pracownika
 * z kartoteki firmy ma duży limit, numer spoza MiSK mały, a wszystkie obce numery razem mają wspólną pulę na dobę.
 */
export const VOICE_LIMITS = {
  /** Nagrania na dobę: osoba z kontem albo pracownik firmy */
  knownPerDay: 200,
  /** Nagrania na dobę: numer spoza MiSK */
  guestPerDay: 5,
  /** Nagrania na dobę ze wszystkich numerów spoza MiSK razem */
  guestsPerDay: 100,
  /** Najdłuższe nagranie numeru spoza MiSK (ok. 2 minuty głosówki WhatsApp) */
  guestMaxBytes: 512 * 1024,
}

const DAY_MS = 86_400_000

export const VOICE_LIMIT_TEXT =
  'На сьогодні більше не можу прослухати записів із цього номера. Напишіть, будь ласка, текстом, і я відповім одразу.'

/** Czy numer należy do osoby z kontem albo pracownika firmy. Nieudane sprawdzenie = numer obcy (mały limit). */
export async function isKnownPhone(phone: string): Promise<boolean> {
  try {
    const user = await findUserByPhone(phone)
    if (user) return user !== AMBIGUOUS_PHONE
    if ((await workerMemberships(phone)).length) return true
    if ((await vehicleWorkers(phone)).length) return true
    return (await hrWorkers(createServiceRoleClient(), phone)).length > 0
  } catch (e) {
    console.error('[whatsapp/voice-limit]', (e as Error).message?.slice(0, 200))
    return false
  }
}

/** Czy przepisać kolejne nagranie z tego numeru (każde wywołanie liczy jedno nagranie). */
export async function voiceAllowed(phone: string, known: boolean): Promise<boolean> {
  if (known) return !(await keyRateLimited('wa-glos', phone, VOICE_LIMITS.knownPerDay, DAY_MS))
  if (await keyRateLimited('wa-glos-gosc', phone, VOICE_LIMITS.guestPerDay, DAY_MS)) return false
  return !(await keyRateLimited('wa-glos-goscie', 'wszyscy', VOICE_LIMITS.guestsPerDay, DAY_MS, { onDbError: 'block' }))
}

/** Odpowiedź o limicie najwyżej raz na dobę na numer (seria nagrań nie wywołuje serii odpowiedzi). */
export async function voiceLimitNoticeDue(phone: string): Promise<boolean> {
  return !(await keyRateLimited('wa-glos-info', phone, 1, DAY_MS))
}
