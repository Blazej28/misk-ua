import { registerWhatsAppAction } from '../router'
import { helpAction } from './help'
import { messageAction } from './message'
import { documentAction } from './document'
import { fuelAction } from './fuel'

/**
 * Akcje WhatsApp. Kolejność wyznacza priority (wyżej = wcześniej):
 *   help 100 · message 50 · fuel 30 (Pojazdy: tankowanie, tylko firmy z autami) · document 10
 *   (pytania o dane firmy obsługuje webhook: wzorce, potem SI MSK)
 * Zwrócony wynik trafia do odpowiedzi; dłuższa praca idzie w `background`.
 */
let registered = false
export function ensureWhatsAppActions() {
  if (registered) return
  registered = true
  registerWhatsAppAction(helpAction)
  registerWhatsAppAction(messageAction)
  registerWhatsAppAction(fuelAction)
  registerWhatsAppAction(documentAction)
}
