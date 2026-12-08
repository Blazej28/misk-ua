/**
 * Zatwierdzone szablony WhatsApp dla wiadomości firm do ich klientów (poza oknem 24 h Meta pozwala wysłać
 * tylko zatwierdzony szablon). Szablon musi być zatwierdzony w koncie WhatsApp Business, z którego wysyłamy:
 *  - numer firmy (tryb „własny numer”) – w WABA firmy,
 *  - numer od MiSK – w WABA MiSK.
 * Treść szablonu w Meta: {{1}} = nazwa firmy, {{2}} = treść wiadomości (kategoria UTILITY).
 * Firma może też wpisać nazwę własnego szablonu przy zdarzeniu (Ustawienia → Komunikacja z klientami → Szablony).
 */
export interface ClientWaTemplate {
  /** Nazwa szablonu w Meta */
  name: string
  /** Parametry body w kolejności: 'company' | 'text' | zmienna szablonu */
  params: string[]
}

export const CLIENT_WA_TEMPLATES: Record<string, ClientWaTemplate> = {
  /** Ogólne powiadomienie o sprawie klienta (zlecenie, faktura, odbiór). */
  service_update: { name: 'misk_klient_powiadomienie', params: ['company', 'text'] },
  /**
   * Umawianie wizyt (28D). Na razie wszystkie korzystają z zatwierdzonego szablonu ogólnego ({{1}} firma, {{2}} treść
   * z terminami i linkiem). Gdy w Meta zostaną zatwierdzone osobne szablony, wystarczy podmienić tu nazwę.
   */
  booking_offer: { name: 'misk_klient_powiadomienie', params: ['company', 'text'] },
  booking_reminder: { name: 'misk_klient_powiadomienie', params: ['company', 'text'] },
  booking_slot_freed: { name: 'misk_klient_powiadomienie', params: ['company', 'text'] },
  booking_confirmed: { name: 'misk_klient_powiadomienie', params: ['company', 'text'] },
}

export const DEFAULT_WA_TEMPLATE = 'service_update'
