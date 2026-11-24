import { registerWhatsAppAction } from '../router'
import { helpAction } from './help'
import { messageAction } from './message'
import { documentAction } from './document'
import { fuelAction } from './fuel'
import { protocolAction, protocolReplyAction } from './protocol'

/**
 * Akcje WhatsApp. Kolejność wyznacza priority (wyżej = wcześniej):
 *   help 100 · protocol_reply 90 (TAK/NIE na szkic faktury z protokołu) · message 50 · protocol 40 (plik + „faktura”) · fuel 30 (Pojazdy: tankowanie, tylko firmy z autami) · document 10
 *   (pytania o dane firmy obsługuje webhook: wzorce, potem SI MSK)
 * Zwrócony wynik trafia do odpowiedzi; dłuższa praca idzie w `background`.
 */
let registered = false
export function ensureWhatsAppActions() {
  if (registered) return
  registered = true
  registerWhatsAppAction(helpAction)
  registerWhatsAppAction(messageAction)
  registerWhatsAppAction(protocolReplyAction)
  registerWhatsAppAction(protocolAction)
  registerWhatsAppAction(fuelAction)
  registerWhatsAppAction(documentAction)
}
