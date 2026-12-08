import { registerWhatsAppAction } from '../router'
import { helpAction } from './help'
import { messageAction } from './message'
import { documentAction } from './document'
import { fuelAction } from './fuel'
import { protocolAction, protocolReplyAction } from './protocol'
import { offerAction } from './offer'
import { forwardFileAction } from './forward-file'
import { taxAction } from './tax'
import { hrDocumentAction } from './hr-document'
import { projectCostAction } from './project-cost'
import { tiresAction } from './tires'

/**
 * Akcje WhatsApp. Kolejność wyznacza priority (wyżej = wcześniej):
 *   help 100 · protocol_reply 90 (TAK/NIE na szkic faktury z protokołu) · forward_file 55 („wyślij do X” przy pliku) · message 50 · offer 45 (zapytanie + „przygotuj ofertę”) · project_cost 44 („dodaj koszt … do projektu …”) · tax 42 (ZUS, VAT, PIT, CIT, PPE… do zapłaty) · protocol 40 (plik + „faktura”) · tires 32 (Przechowalnia opon: zdjęcie opon z podpisem „opony…” → szkic przyjęcia) · fuel 30 (Pojazdy: tankowanie, tylko firmy z autami) · document 10
 *   (pytania o dane firmy obsługuje webhook: wzorce, potem MiSKA)
 * Zwrócony wynik trafia do odpowiedzi; dłuższa praca idzie w `background`.
 */
let registered = false
export function ensureWhatsAppActions() {
  if (registered) return
  registered = true
  registerWhatsAppAction(helpAction)
  registerWhatsAppAction(messageAction)
  registerWhatsAppAction(protocolReplyAction)
  registerWhatsAppAction(offerAction)
  registerWhatsAppAction(forwardFileAction)
  registerWhatsAppAction(projectCostAction)
  registerWhatsAppAction(taxAction)
  registerWhatsAppAction(hrDocumentAction)
  registerWhatsAppAction(protocolAction)
  registerWhatsAppAction(tiresAction)
  registerWhatsAppAction(fuelAction)
  registerWhatsAppAction(documentAction)
}
