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
import { postingScanAction } from './posting-scan'
import { projectCostAction } from './project-cost'
import { purchaseNoticeAction } from './purchase-notice'
import { hrContractAction, hrContractScanAction } from './hr-contract'
import { tiresAction } from './tires'
import { projectBudgetAction, projectDiaryAction } from './project-diary'
import { absenceAction } from './absence'

/**
 * Akcje WhatsApp. Kolejność wyznacza priority (wyżej = wcześniej):
 *   help 100 · protocol_reply 90 (TAK/NIE na szkic faktury z protokołu) · forward_file 55 („wyślij do X” przy pliku) · message 50 · absence 49 (запланована відсутність: «мене не буде з 21.12 по 04.01») · purchase_notice 48 (zapowiedź zakupu po wyjściu ze sklepu) · offer 45 (zapytanie + „przygotuj ofertę”) · hr_contract 46 (Kadry: „przygotuj umowę…”, odpowiedzi z brakującymi danymi, aneks) · project_cost 44 („dodaj koszt … do projektu …”) · project_diary 42.5 (zdjęcie / tekst z „журнал”, „з будови”… → dziennik budowy projektu) · project_budget 42.4 („скільки залишилось на … в бюджеті …”) · tax 42 (ZUS, VAT, PIT, CIT, PPE… do zapłaty) · hr_contract_scan 41 (plik + „podpisana umowa”, przed hr_document) · hr_document 41 · protocol 40 (plik + „faktura”) · tires 32 (Przechowalnia opon: zdjęcie opon z podpisem „opony…” → szkic przyjęcia) · fuel 30 (Pojazdy: tankowanie, tylko firmy z autami) · document 10
 *   (pytania o dane firmy obsługuje webhook: wzorce, potem MiSKA)
 * Zwrócony wynik trafia do odpowiedzi; dłuższa praca idzie w `background`.
 */
let registered = false
export function ensureWhatsAppActions() {
  if (registered) return
  registered = true
  registerWhatsAppAction(helpAction)
  registerWhatsAppAction(messageAction)
  registerWhatsAppAction(absenceAction)
  registerWhatsAppAction(protocolReplyAction)
  registerWhatsAppAction(offerAction)
  registerWhatsAppAction(forwardFileAction)
  registerWhatsAppAction(hrContractAction)
  registerWhatsAppAction(purchaseNoticeAction)
  registerWhatsAppAction(projectCostAction)
  registerWhatsAppAction(hrContractScanAction)
  registerWhatsAppAction(projectDiaryAction)
  registerWhatsAppAction(projectBudgetAction)
  registerWhatsAppAction(taxAction)
  registerWhatsAppAction(postingScanAction)
  registerWhatsAppAction(hrDocumentAction)
  registerWhatsAppAction(protocolAction)
  registerWhatsAppAction(tiresAction)
  registerWhatsAppAction(fuelAction)
  registerWhatsAppAction(documentAction)
}
