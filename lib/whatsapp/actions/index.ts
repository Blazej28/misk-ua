import { registerWhatsAppAction } from '../router'
import { helpAction } from './help'
import { messageAction } from './message'
import { documentAction, documentCompanyReplyAction } from './document'
import { fuelAction } from './fuel'
import { protocolAction, protocolReplyAction } from './protocol'
import { offerAction } from './offer'
import { forwardFileAction } from './forward-file'
import { taxAction } from './tax'
import { hrDocumentAction } from './hr-document'
import { projectCostAction } from './project-cost'
import { hrContractAction, hrContractScanAction } from './hr-contract'
import { tiresAction } from './tires'

/**
 * Akcje WhatsApp. Kolejność wyznacza priority (wyżej = wcześniej):
 *   help 100 · document_company_reply 91 (TAK/NIE: „Ten dokument jest dla firmy X – zapisać tam?”) · protocol_reply 90 (TAK/NIE na szkic faktury z protokołu) · forward_file 55 („wyślij do X” przy pliku) · message 50 · offer 45 (zapytanie + „przygotuj ofertę”) · hr_contract 46 (Kadry: „przygotuj umowę…”, odpowiedzi z brakującymi danymi, aneks) · project_cost 44 („dodaj koszt … do projektu …”) · tax 42 (ZUS, VAT, PIT, CIT, PPE… do zapłaty) · hr_contract_scan 41 (plik + „podpisana umowa”, przed hr_document) · hr_document 41 · protocol 40 (plik + „faktura”) · tires 32 (Przechowalnia opon: zdjęcie opon z podpisem „opony…” → szkic przyjęcia) · fuel 30 (Pojazdy: tankowanie, tylko firmy z autami) · document 10
 *   (pytania o dane firmy obsługuje webhook: wzorce, potem MiSKA)
 * Zwrócony wynik trafia do odpowiedzi; dłuższa praca idzie w `background`.
 */
let registered = false
export function ensureWhatsAppActions() {
  if (registered) return
  registered = true
  registerWhatsAppAction(helpAction)
  registerWhatsAppAction(messageAction)
  registerWhatsAppAction(documentCompanyReplyAction)
  registerWhatsAppAction(protocolReplyAction)
  registerWhatsAppAction(offerAction)
  registerWhatsAppAction(forwardFileAction)
  registerWhatsAppAction(hrContractAction)
  registerWhatsAppAction(projectCostAction)
  registerWhatsAppAction(hrContractScanAction)
  registerWhatsAppAction(taxAction)
  registerWhatsAppAction(hrDocumentAction)
  registerWhatsAppAction(protocolAction)
  registerWhatsAppAction(tiresAction)
  registerWhatsAppAction(fuelAction)
  registerWhatsAppAction(documentAction)
}
