import { APP_LOCALE } from '@/lib/country'
import type { CompareResult } from '@/lib/tax-form-compare'
import type { SoleZooCompare } from '@/lib/tax-form-sole-zoo'
import { COMPANY_TAX_FORM_LABELS, LEGAL_FORM_LABELS, normalizeTaxForm } from '@/lib/tax-forms'

/** Polecenie dla AI przy analizie formy opodatkowania (okno „Najlepsza forma opodatkowania” i przegląd MiSKi). */
export const TAX_FORM_AI_SYSTEM = `Jesteś doświadczonym polskim doradcą podatkowym. Pomagasz księgowej wybrać najkorzystniejszą formę opodatkowania dla klienta.
Piszesz po ukraińsku, zwięźle i konkretnie, dla księgowej (fachowo, bez lania wody). Nie używaj tabel.
Opierasz się na wyliczeniach, które dostajesz (są orientacyjne, roczne). Nie wymyślaj liczb, których nie ma w danych.
Uwzględnij: formę prawną, PKD i stawkę ryczałtu (stawkę wyznacza faktyczny rodzaj usług wg PKWiU), poziom kosztów,
składkę zdrowotną, ulgi dostępne tylko na skali (wspólne rozliczenie z małżonkiem, ulga na dzieci), limity (ryczałt 2 mln EUR,
mały podatnik CIT 2 mln EUR), terminy zmiany formy (oświadczenie do 20. dnia miesiąca po pierwszym przychodzie w roku, zwykle do 20 lutego;
estoński CIT – zawiadomienie do końca pierwszego miesiąca roku podatkowego) i warunki estońskiego CIT.
Dla JDG możesz krótko wspomnieć, czy przy tych liczbach warto rozważyć spółkę z o.o. (bez przesady, to duża zmiana) – tylko na podstawie podanego porównania ze spółką.
Format odpowiedzi:
1. Rekomendacja (1–2 zdania, nazwij formę i orientacyjną roczną różnicę w zł).
2. Dlaczego (3–5 punktów).
3. Na co uważać (2–4 punkty, ryzyka i warunki).
4. Co sprawdzić u klienta (2–4 pytania, których brakuje do pewnej decyzji).
Na końcu jedno zdanie, że to analiza pomocnicza, a decyzję podejmuje księgowa z klientem.`

export function taxFormAiPrompt(
  company: {
    name: string
    pkd_codes?: unknown
    legal_form: string | null
    tax_form: string | null
    ryczalt_rate: number | string | null
    pkd_main: string | null
    ip_box: boolean | null
    vat_payer: boolean | null
  },
  result: CompareResult,
  meta: {
    dataSource: { months: number }
    ryczaltHint: { rate: number; reason: string } | null
    soleZoo?: SoleZooCompare | null
  },
  notes: string,
): string {
  const zl = (n: number) => `${Math.round(n).toLocaleString(APP_LOCALE)} zł`
  const lines = [
    `Firma: ${company.name}`,
    `Forma prawna: ${company.legal_form && company.legal_form in LEGAL_FORM_LABELS ? LEGAL_FORM_LABELS[company.legal_form as keyof typeof LEGAL_FORM_LABELS] : 'nie ustawiono'}`,
    `Obecna forma opodatkowania: ${COMPANY_TAX_FORM_LABELS[normalizeTaxForm(company.tax_form)]}${company.ryczalt_rate != null ? ` (stawka ${company.ryczalt_rate}%)` : ''}`,
    `Główne PKD: ${company.pkd_main ?? 'brak'}${meta.ryczaltHint ? ` – podpowiedź stawki ryczałtu ${meta.ryczaltHint.rate}% (${meta.ryczaltHint.reason})` : ''}`,
    `Wszystkie PKD z rejestru: ${Array.isArray(company.pkd_codes) && company.pkd_codes.length ? (company.pkd_codes as { code: string; name: string | null }[]).map(k => (k.name ? `${k.code} (${k.name})` : k.code)).join('; ') : 'brak'}`,
    `Czynny VAT: ${company.vat_payer ? 'tak' : 'nie'}; IP Box zaznaczony: ${company.ip_box ? 'tak' : 'nie'}`,
    `Dane: ${meta.dataSource.months} z 12 ostatnich miesięcy ma zapisy w księdze; księgowa mogła poprawić kwoty.`,
    '',
    `Roczny przychód: ${zl(result.input.revenue)}, koszty: ${zl(result.input.costs)}, dochód: ${zl(result.income)}, składki społeczne ZUS: ${zl(result.input.social)}.`,
    '',
    'Wyliczenia (podatek dochodowy / zdrowotna / podatek od dywidendy / razem / zostaje na rękę):',
    ...result.options.map(
      o =>
        `- ${o.label}${o.available ? '' : ' [NIEDOSTĘPNA]'}: ${zl(o.incomeTax)} / ${zl(o.health)} / ${zl(o.dividendTax)} / razem ${zl(o.total)} / na rękę ${zl(o.net)}${o.note ? ` (${o.note})` : ''}`,
    ),
    `Najniższe obciążenie wg wyliczeń: ${result.options.find(o => o.key === result.best)?.label ?? 'brak'}`,
  ]
  const z = meta.soleZoo
  if (z)
    lines.push(
      '',
      `Jednoosobowa spółka z o.o. przy tych samych kwotach (${z.spolka.label}, cały zysk wypłacony, po ZUS wspólnika ${zl(z.zus.total)} i dodatkowych kosztach ${zl(z.extraCosts)}): na rękę ${zl(z.spolka.net)}; najlepsza forma JDG: ${zl(z.jdg.net)}.`,
    )
  if (notes) lines.push('', `Uwagi księgowej: ${notes}`)
  return lines.join('\n')
}
