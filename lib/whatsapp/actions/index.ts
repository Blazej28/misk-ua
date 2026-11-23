import { registerWhatsAppAction } from '../router'
import { helpAction } from './help'
import { messageAction } from './message'
import { documentAction } from './document'

/**
 * Akcje WhatsApp. Kolejność wyznacza priority (wyżej = wcześniej):
 *   help 100 · message 50 · document 10 · (pytania o dane firmy obsługuje webhook: wzorce, potem SI MSK)
 *
 * Moduł Pojazdy (tankowanie): dodaj plik lib/whatsapp/actions/fuel.ts z obiektem WhatsAppAction
 * (np. priority 30, match: słowa „tankowanie/paliwo/litry” albo zdjęcie paragonu ze stacji)
 * i zarejestruj go poniżej. Zwrócony wynik trafia do odpowiedzi; dłuższa praca idzie w `background`.
 */
let registered = false
export function ensureWhatsAppActions() {
  if (registered) return
  registered = true
  registerWhatsAppAction(helpAction)
  registerWhatsAppAction(messageAction)
  registerWhatsAppAction(documentAction)
}
