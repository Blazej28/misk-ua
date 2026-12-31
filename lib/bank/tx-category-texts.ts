/**
 * Plik krajowy kategorii operacji bankowych (lib/bank/tx-category.ts): słowa w tytułach przelewów,
 * po których rozpoznajemy wynagrodzenia, honoraria, zwroty, gotówkę i płatności kartą.
 * ZUS, podatki i opłaty bankowe rozpoznaje noInvoiceReason (lib/bank/purchase-rank.ts).
 */
export const CATEGORY_WORDS: Record<'salary' | 'fee' | 'refund' | 'cash' | 'card' | 'invoice', RegExp> & {
  tax?: RegExp
} = {
  salary:
    /ЗАРПЛАТ|ЗАР\.? ?ПЛАТ|ЗАРОБІТН|ЗАРОБОТН|АВАНС (З|ЗА|ПО) ЗАРП|ВІДПУСКН|ПРЕМІ[ЯЇ]|ВІДРЯДЖ|WYNAGRODZ|\bPENSJA\b/i,
  fee: /ВИНАГОРОД|ГОНОРАР|ЗА ПОСЛУГ|ПОСЛУГИ\b|ЦПХ|ДОГОВ[ІО]Р.{0,20}ПІДРЯД|HONORARI|US[ŁL]UG/i,
  refund: /ПОВЕРН|ПОМИЛКОВО|ВІДШКОДУВ|\bZWROT|\bREFUND/i,
  cash: /БАНКОМАТ|\bATM\b|ГОТІВК|ЗНЯТТЯ|GOT[ÓO]WK/i,
  card: /ОПЛАТА КАРТ|ПОКУПКА|КАРТКОЮ|\*|\bAPPLE PAY\b|\bGOOGLE PAY\b|P[ŁL]ATNO[ŚS][ĆC] KART/i,
  invoice: /РАХУН[ОК]К?(-ФАКТУР)?\s*№|ЗГ(ІДНО)?\.? РАХ|ЗА РАХ|НАКЛАДН|\bINV(OICE)?\b|FAKTUR|\bF[VS]\b|\bF[VS][\/\-]/i,
  tax: /ДПС|ПОДАТ|ЄСВ|ЄДИНИЙ ВНЕСОК|ЄДИНИЙ ПОДАТ|ПДФО|ВІЙСЬКОВ(ИЙ)? ЗБІР|ПДВ.*ДПС|КАЗНАЧ/i,
}
