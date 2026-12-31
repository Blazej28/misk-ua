import axios from 'axios'
import { DEMO_KSEF_BANK_MESSAGE } from '@/lib/demo/kinds'
import { isKsefWrite, isRecoveryMode, RECOVERY_BLOCKED_MESSAGE } from '@/lib/kopie/tryb-odtworzenia'
import { isDemoRequest } from '@/lib/demo/guard'

/**
 * Klient HTTP do API KSeF: każde wywołanie najwyżej 30 s (wywołanie może nadpisać `timeout`).
 * Bez limitu zawieszone połączenie z KSeF czekało do końca funkcji Vercel i urywało partię crona (A3-02).
 */
export const ksefHttp = axios.create({ timeout: 30_000 })

/**
 * Demo jest tylko do przeklikania: z sesji demo żadne wywołanie nie wychodzi do KSeF (logowanie, tokeny,
 * certyfikaty, uprawnienia, pobieranie i wysyłka faktur). Blokada w jednym miejscu, pod wszystkimi trasami,
 * więc nowa trasa KSeF też niczego z demo nie zrobi (lista tras w lib/demo/api-block.ts to druga warstwa).
 */
ksefHttp.interceptors.request.use(async config => {
  if (isRecoveryMode() && isKsefWrite(config.method, config.url)) throw new Error(RECOVERY_BLOCKED_MESSAGE)
  if (await isDemoRequest()) throw new Error(DEMO_KSEF_BANK_MESSAGE)
  return config
})
