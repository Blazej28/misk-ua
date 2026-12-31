import { registerWhatsAppAction } from '../router'
import { helpAction } from './help'
import { messageAction } from './message'
import { documentAction } from './document'
import { fuelAction } from './fuel'
import { protocolAction, protocolReplyAction } from './protocol'
import { offerAction } from './offer'
import { forwardFileAction } from './forward-file'
import { taxAction } from './tax'
import { projectCostAction } from './project-cost'
import { projectTeamAction } from './project-team'
import { purchaseNoticeAction } from './purchase-notice'
import { tiresAction } from './tires'
import { vehicleHistoryAction } from './vehicle-history'
import { hrDocumentAction } from './hr-document'
import { postingScanAction } from './posting-scan'
import { hrContractAction, hrContractScanAction } from './hr-contract'
import { projectBudgetAction, projectDiaryAction } from './project-diary'
import { absenceAction } from './absence'

/**
 * Akcje WhatsApp. Kolejność wyznacza priority (wyżej = wcześniej):
 *   help 100 · protocol_reply 90 (TAK/NIE na szkic faktury z protokołu) · courier_reply 89 (TAK/ANULUJ/brakujące dane do szkicu przesyłki) · forward_file 55 („wyślij do X” przy pliku) · message 50 · absence 49 (planowana nieobecność: „nie ma mnie od 21.12 do 04.01”) · purchase_notice 48 (zapowiedź zakupu po wyjściu ze sklepu: „byłem w Bricomanie, zakupy za 368,49 zł na budowę…”) · courier 47 (Kurierzy: „wyślij paczkę InPostem…”) · offer 45 (zapytanie + „przygotuj ofertę”) · hr_contract 46 (Kadry: „przygotuj umowę…”, odpowiedzi z brakującymi danymi, aneks) · project_team 44.6 (właściciel: „nowy projekt …”, „przypisz Jana do … jako …”, „zmień rolę …”, „zdejmij … z budowy”, „kto jest na …”) · project_cost 44 („dodaj koszt … do projektu …”) · project_diary 42.5 (zdjęcie / tekst z „dziennik”, „z budowy”, „postęp prac” → dziennik budowy projektu) · project_budget 42.4 („ile zostało na … w budżecie / projekcie …”) · ksef_fetch 43 („pobierz faktury z KSeF”, tylko PL) · tax 42 (ZUS, VAT, PIT, CIT, PPE… do zapłaty) · posting_scan 41.9 (plik + „A1 Jan Kowalski” / „potwierdzenie zgłoszenia” → delegowanie za granicę, do zatwierdzenia) · hr_contract_scan 41 (plik + „podpisana umowa”, przed hr_document) · hr_document 41 (Kadry: plik + „badania/BHP/uprawnienia … Jan Kowalski” → kartoteka osoby, do zatwierdzenia) · protocol 40 (plik + „faktura”) · tires 32 (Przechowalnia opon: zdjęcie opon z podpisem „opony…” → szkic przyjęcia) · vehicle_history 31 (Historia pojazdów: „WX12345 mycie przed” + zdjęcia → wpis w historii auta) · fuel 30 (Pojazdy: tankowanie, tylko firmy z autami) · document 10
 *   (pytania o dane firmy obsługuje webhook: wzorce, potem MiSKa)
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
  registerWhatsAppAction(purchaseNoticeAction)
  registerWhatsAppAction(offerAction)
  registerWhatsAppAction(forwardFileAction)
  registerWhatsAppAction(hrContractAction)
  registerWhatsAppAction(projectTeamAction)
  registerWhatsAppAction(projectCostAction)
  registerWhatsAppAction(hrContractScanAction)
  registerWhatsAppAction(projectDiaryAction)
  registerWhatsAppAction(projectBudgetAction)
  registerWhatsAppAction(taxAction)
  registerWhatsAppAction(postingScanAction)
  registerWhatsAppAction(hrDocumentAction)
  registerWhatsAppAction(protocolAction)
  registerWhatsAppAction(tiresAction)
  registerWhatsAppAction(vehicleHistoryAction)
  registerWhatsAppAction(fuelAction)
  registerWhatsAppAction(documentAction)
}
