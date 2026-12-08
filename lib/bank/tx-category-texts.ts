/**
 * Plik krajowy (UA) kategorii operacji bankowych (lib/bank/tx-category.ts): słowa w призначенні платежу,
 * po których rozpoznajemy зарплату, винагороди ФОП, повернення, готівку, оплати карткою і податки (ДПС, ЄСВ).
 */
export const CATEGORY_WORDS: Record<'salary' | 'fee' | 'refund' | 'cash' | 'card' | 'invoice', RegExp> & { tax?: RegExp } = {
  salary: /ЗАРПЛАТ|ЗАР\.? ?ПЛАТ|ЗАРОБІТН|ЗАРОБОТН|АВАНС (З|ЗА|ПО) ЗАРП|ВІДПУСКН|ПРЕМІ[ЯЇ]|ВІДРЯДЖ|WYNAGRODZ|\bPENSJA\b/i,
  fee: /ВИНАГОРОД|ГОНОРАР|ЗА ПОСЛУГ|ПОСЛУГИ\b|ЦПХ|ДОГОВ[ІО]Р.{0,20}ПІДРЯД|HONORARI|US[ŁL]UG/i,
  refund: /ПОВЕРН|ПОМИЛКОВО|ВІДШКОДУВ|\bZWROT|\bREFUND/i,
  cash: /БАНКОМАТ|\bATM\b|ГОТІВК|ЗНЯТТЯ|GOT[ÓO]WK/i,
  card: /ОПЛАТА КАРТ|ПОКУПКА|КАРТКОЮ|\*|\bAPPLE PAY\b|\bGOOGLE PAY\b|P[ŁL]ATNO[ŚS][ĆC] KART/i,
  invoice: /РАХУН[ОК]К?(-ФАКТУР)?\s*№|ЗГ(ІДНО)?\.? РАХ|ЗА РАХ|НАКЛАДН|\bINV(OICE)?\b|FAKTUR|\bF[VS]\b|\bF[VS][\/\-]/i,
  tax: /ДПС|ПОДАТ|ЄСВ|ЄДИНИЙ ВНЕСОК|ЄДИНИЙ ПОДАТ|ПДФО|ВІЙСЬКОВ(ИЙ)? ЗБІР|ПДВ.*ДПС|КАЗНАЧ/i,
}
