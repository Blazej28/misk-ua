'use client'

/**
 * „+ Podłącz skrzynkę” w lewym menu: otwiera okno podłączania na stronie Poczty.
 * Gdy strona już jest otwarta (np. z „Adresem MiSK firmy”), sam link nic by nie zmienił – dlatego zdarzenie;
 * z innej strony działa parametr ?podlacz=1 (czytany przy wejściu na Pocztę).
 */
export const MAIL_CONNECT_EVENT = 'misk:mail-connect'
export const MAIL_CONNECT_PARAM = 'podlacz'

export function requestMailConnect() {
  window.dispatchEvent(new Event(MAIL_CONNECT_EVENT))
}
