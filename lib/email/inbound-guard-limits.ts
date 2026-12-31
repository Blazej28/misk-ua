/** Progi ochrony poczty (bez zależności – używane też w panelu /nimda/poczta w przeglądarce). */

/** Ile różnych nieistniejących adresów w godzinę od jednego nadawcy uznajemy za zgadywanie (blokada 24 h). */
export const PROBE_LIMIT = 10
/** To samo dla całej domeny nadawcy (poza dużymi skrzynkami typu gmail.com). */
export const PROBE_DOMAIN_LIMIT = 25
/** Ile maili w godzinę od jednego nadawcy przyjmujemy normalnie; kolejne idą do kwarantanny. */
export const FLOOD_LIMIT = 30
/** Ile maili na nieistniejące adresy w godzinę (od wszystkich) to alarm dla administracji. */
export const GLOBAL_ALERT = 100
/** Jak długo trwa automatyczna blokada. */
export const AUTO_BLOCK_HOURS = 24
/** Jak długo trzymamy historię odrzuconych maili i kwarantannę. */
export const GUARD_RETENTION_DAYS = 90
