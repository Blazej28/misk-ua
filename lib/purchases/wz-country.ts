/**
 * Ustawienia krajowe WZ od dostawców (wersja PL).
 * - keywords: słowa, po których na fakturze stoją numery WZ (uwagi, opisy pozycji),
 * - prefixes: przedrostki numeru pomijane przy porównaniu („WZ 12/2026” = „12/2026”).
 */
export const WZ_COUNTRY = {
  keywords: [
    'видаткова накладна',
    'видаткової накладної',
    'видатковою накладною',
    'видаткових накладних',
    'видаткові накладні',
    'накладна',
    'накладної',
    'накладною',
    'накладних',
    'накладні',
    'накл.',
    'ТТН',
    'ВН',
    'WZ',
    'расходная накладная',
    'расходной накладной',
    'накладной',
  ],
  prefixes: ['ВН', 'РН', 'ТТН', 'WZ'],
} as const
