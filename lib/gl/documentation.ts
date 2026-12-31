/**
 * Dokumentacja zasad rachunkowości (art. 10 ust. 1 UoR) w części, którą zna program:
 * zakładowy plan kont (pkt 3 lit. a), wykaz ksiąg i dzienników (pkt 3 lit. b),
 * opis systemu przetwarzania danych i ochrony danych (pkt 3 lit. c, pkt 4) oraz metody amortyzacji.
 * Miejsca, które musi uzupełnić kierownik jednostki (metody wyceny, rok obrotowy, wersja programu od…), są oznaczone.
 * Funkcja czysta – zwraca samodzielny HTML do druku i do archiwum roku.
 */

import { JOURNAL_NAMES } from './journals'
import { todayInCountry } from '@/lib/today'

export interface DocAccount {
  number: string
  name: string
  type: string
  pl_position?: string | null
  bs_position?: string | null
  settlement?: boolean
  tax_flag?: string | null
}

export interface DocAsset {
  kind: string
  method: string
  rate: number
  book_method?: string | null
  book_rate?: number | null
}

export interface DocInput {
  company: { name: string; nip?: string | null; krs?: string | null; regon?: string | null }
  year: number
  fiscalFrom: string
  fiscalTo: string
  accounts: DocAccount[]
  assets: DocAsset[]
  /** pola wpisane przez użytkownika na ekranie */
  manager?: string | null
  effectiveFrom?: string | null
  valuation?: string | null
  appVersion?: string | null
  generatedAt?: Date
}

const esc = (v: unknown) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
const TYPES: Record<string, string> = {
  aktywne: 'aktywne',
  pasywne: 'pasywne',
  'aktywno-pasywne': 'aktywno-pasywne',
  wynikowe: 'wynikowe',
  pozabilansowe: 'pozabilansowe',
}
const METHODS: Record<string, string> = {
  linear: 'liniowa',
  degressive: 'degresywna',
  one_time: 'jednorazowa',
  none: 'bez amortyzacji',
}
const FILL = '<span class="fill">[do uzupełnienia przez kierownika jednostki]</span>'

export function accountingPolicyHtml(d: DocInput): string {
  const groups = new Map<string, DocAccount[]>()
  for (const a of d.accounts) {
    const g = a.number.charAt(0)
    if (!groups.has(g)) groups.set(g, [])
    groups.get(g)!.push(a)
  }
  const GROUP: Record<string, string> = {
    '0': 'Zespół 0 – Aktywa trwałe',
    '1': 'Zespół 1 – Środki pieniężne',
    '2': 'Zespół 2 – Rozrachunki i roszczenia',
    '3': 'Zespół 3 – Materiały i towary',
    '4': 'Zespół 4 – Koszty według rodzajów',
    '5': 'Zespół 5 – Koszty według typów działalności',
    '6': 'Zespół 6 – Produkty i rozliczenia międzyokresowe',
    '7': 'Zespół 7 – Przychody i koszty ich osiągnięcia',
    '8': 'Zespół 8 – Kapitały, fundusze, rezerwy i wynik finansowy',
    '9': 'Zespół 9 – Konta pozabilansowe',
  }
  const chart = [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(
      ([g, list]) =>
        `<h3>${esc(GROUP[g] ?? `Zespół ${g}`)}</h3><table><thead><tr><th>Konto</th><th>Nazwa</th><th>Rodzaj</th><th>Pozycja sprawozdania</th><th>Uwagi</th></tr></thead><tbody>` +
        list
          .map(
            a =>
              `<tr><td>${esc(a.number)}</td><td>${esc(a.name)}</td><td>${esc(TYPES[a.type] ?? a.type)}</td><td>${esc(a.bs_position ?? a.pl_position ?? '')}</td><td>${[a.settlement ? 'rozrachunkowe (analityka wg kontrahentów i dokumentów)' : '', a.tax_flag === 'nkup' ? 'NKUP' : a.tax_flag === 'npnp' ? 'NPNP' : ''].filter(Boolean).join('; ')}</td></tr>`,
          )
          .join('') +
        '</tbody></table>',
    )
    .join('')
  const methods = [
    ...new Set(
      d.assets
        .filter(a => a.kind !== 'wyp')
        .map(
          a =>
            `${METHODS[a.method] ?? a.method}${a.method === 'linear' || a.method === 'degressive' ? ` ${a.rate}%` : ''}${a.book_method ? ` (bilansowo: ${METHODS[a.book_method] ?? a.book_method}${a.book_rate ? ` ${a.book_rate}%` : ''})` : ''}`,
        ),
    ),
  ]
  const has5 = d.accounts.some(a => a.number.startsWith('5'))
  const now = d.generatedAt ?? new Date()

  return `<!DOCTYPE html><html lang="pl"><head><meta charset="utf-8"><title>Zasady (polityka) rachunkowości ${esc(d.company.name)} ${d.year}</title>
<style>body{font-family:system-ui,Arial,sans-serif;font-size:12px;line-height:1.5;max-width:900px;margin:24px auto;color:#111}h1{font-size:20px}h2{font-size:15px;margin-top:24px;border-bottom:1px solid #ccc}h3{font-size:13px;margin-top:14px}table{border-collapse:collapse;width:100%;margin:6px 0}td,th{border:1px solid #ccc;padding:3px 6px;text-align:left;vertical-align:top}th{background:#f3f3f3}.fill{background:#fff3c4;padding:0 3px}.muted{color:#666}@media print{.fill{background:none;border-bottom:1px dotted #999}}</style></head><body>
<h1>Zasady (polityka) rachunkowości</h1>
<p><b>${esc(d.company.name)}</b>${d.company.nip ? `, NIP ${esc(d.company.nip)}` : ''}${d.company.krs ? `, KRS ${esc(d.company.krs)}` : ''}${d.company.regon ? `, REGON ${esc(d.company.regon)}` : ''}</p>
<p>Dokumentacja sporządzona na podstawie art. 10 ust. 1 ustawy z dnia 29 września 1994 r. o rachunkowości. Obowiązuje od: ${d.effectiveFrom ? esc(d.effectiveFrom) : FILL}. Rok obrotowy ${d.year}: ${esc(d.fiscalFrom)} – ${esc(d.fiscalTo)}.</p>

<h2>1. Rok obrotowy i okresy sprawozdawcze</h2>
<p>Rok obrotowy: ${esc(d.fiscalFrom)} – ${esc(d.fiscalTo)}. Okresem sprawozdawczym jest miesiąc. Miesiąc zamyka się w programie po kontrolach poprawności (bufor pusty, bilansowanie dowodów, zestawienie obrotów i sald, ciągłość numeracji, sumy kontrolne, uzgodnienie banku, kasy, rozrachunków, różnic z KSeF i amortyzacji); przy zamknięciu zapisywane jest niezmienne zestawienie obrotów i sald. Zamknięty miesiąc może ponownie otworzyć wyłącznie główna księgowa, z podaniem powodu zapisanym w historii zmian.</p>

<h2>2. Metody wyceny aktywów i pasywów oraz ustalania wyniku finansowego</h2>
<p>${d.valuation ? esc(d.valuation).replace(/\n/g, '<br>') : FILL}</p>
<p>Koszty ewidencjonuje się w układzie rodzajowym (zespół 4)${has5 ? ' oraz w układzie kalkulacyjnym (zespół 5)' : ''}. Rachunek zysków i strat sporządza się w wariancie porównawczym.</p>
<p>Amortyzacja środków trwałych i wartości niematerialnych i prawnych – stosowane metody: ${methods.length ? esc(methods.join('; ')) : 'brak składników w ewidencji'}. Odpisy nalicza się od miesiąca następującego po przyjęciu do używania. Gdy plan bilansowy różni się od podatkowego, w księgach ujmuje się odpis bilansowy; część niestanowiąca kosztu podatkowego ewidencjonowana jest na koncie 400-NKUP, a nadwyżka odpisu podatkowego uwzględniana jest w rozliczeniu CIT jako koszt podatkowy spoza ksiąg.</p>

<h2>3. Sposób prowadzenia ksiąg rachunkowych</h2>
<h3>3.1. Wykaz ksiąg rachunkowych</h3>
<p>Dziennik (z podziałem na dzienniki częściowe), księga główna (konta syntetyczne), księgi pomocnicze (konta analityczne: rozrachunki z kontrahentami według dokumentów, ewidencja środków trwałych i WNiP, rejestry VAT), zestawienie obrotów i sald sporządzane na koniec każdego miesiąca, wykaz składników aktywów i pasywów (inwentarz).</p>
<h3>3.2. Dzienniki częściowe i numeracja</h3>
<table><thead><tr><th>Symbol</th><th>Dziennik</th></tr></thead><tbody>${Object.entries(JOURNAL_NAMES)
    .map(([k, v]) => `<tr><td>${k}</td><td>${esc(v)}</td></tr>`)
    .join('')}</tbody></table>
<p>Zapisy w dzienniku numerowane są kolejno w roku obrotowym w chwili zaksięgowania (pozycja dziennika), co zapewnia ciągłość numeracji. Dzienniki częściowe mają wspólną numerację roczną; zestawienie obrotów dzienników jest drukowane z sumami „z przeniesienia”, „obroty miesiąca” i „narastająco”.</p>
<h3>3.3. Zakładowy plan kont</h3>
<p>Konta syntetyczne i analityczne prowadzone w roku ${d.year} (stan na ${todayInCountry(now)}):</p>
${chart || '<p>Plan kont nie został jeszcze wczytany.</p>'}

<h2>4. Opis systemu przetwarzania danych</h2>
<p>Księgi prowadzone są w programie <b>MiSK – Moja Interaktywna Super Księgowa</b> (aplikacja internetowa; dane w bazie PostgreSQL w usłudze Supabase, aplikacja na serwerach Vercel)${d.appVersion ? `, wersja ${esc(d.appVersion)}` : ''}. Data rozpoczęcia eksploatacji w jednostce: ${d.effectiveFrom ? esc(d.effectiveFrom) : FILL}.</p>
<h3>4.1. Zbiory danych</h3>
<p>Plan kont, dowody księgowe z zapisami Wn/Ma, okresy (miesiące i lata) z ich statusem, zestawienia zapisane przy zamknięciu miesiąca, ewidencja środków trwałych i WNiP, rozrachunki, historia zmian ksiąg (dziennik zdarzeń), pliki JPK_KR_PD i JPK_ST_KR z potwierdzeniami odbioru (UPO).</p>
<h3>4.2. Algorytmy i zasady działania</h3>
<ul>
<li>Dowody z dokumentów źródłowych (faktury sprzedaży i zakupu z KSeF, wyciągi bankowe, listy płac, amortyzacja) program proponuje według schematów księgowań; każda propozycja ma ocenę pewności i uzasadnienie. Propozycje trafiają do bufora i są księgowane dopiero po zatwierdzeniu przez osobę uprawnioną (art. 14 ust. 4 i art. 23 ust. 2 UoR).</li>
<li>Dowód w buforze można zmienić lub usunąć. Zaksięgowany dowód jest trwały: baza danych blokuje jego zmianę i usunięcie; błędy poprawia się stornem (czerwonym albo czarnym) lub dowodem korygującym PK.</li>
<li>Każdy zaksięgowany dowód otrzymuje sumę kontrolną SHA-256 obliczoną z treści dowodu, zapisów i sumy kontrolnej poprzedniego dowodu (łańcuch w roku obrotowym). Kontrola przy zamknięciu miesiąca wykrywa zmianę lub usunięcie dowodu poza programem.</li>
<li>Księgowanie w zamkniętym miesiącu i zamkniętym roku jest blokowane przez bazę danych.</li>
<li>Program sprawdza bilansowanie każdego dowodu (suma Wn = suma Ma) i istnienie kont w planie kont.</li>
</ul>
<h3>4.3. Ochrona danych i ich zbiorów</h3>
<ul>
<li>Dostęp do ksiąg mają tylko zalogowani użytkownicy z uprawnieniami nadanymi w programie; rolę głównej księgowej (otwieranie zamkniętych okresów, nadawanie dostępu księgowym) nadaje administrator.</li>
<li>Każda zmiana w księgach (kto, kiedy, co i jaką czynnością) zapisywana jest w historii zmian, której nie można edytować ani usuwać.</li>
<li>Kopie zapasowe bazy danych wykonywane są automatycznie przez dostawcę usługi. Po zamknięciu roku tworzy się archiwum roku (dziennik, zestawienia, plan kont, pliki JPK, historia zmian, niniejsza dokumentacja) z sumami kontrolnymi plików i przechowuje je przez okres wymagany w art. 74 UoR.</li>
<li>Dane przesyłane do modeli AI (podpowiedzi kont) przechodzą przez bramkę z zakazem trenowania modeli na danych jednostki (w miarę dostępności także bez przechowywania danych u dostawcy).</li>
</ul>
<p class="muted">Wygenerowano w programie MiSK ${esc(now.toISOString().slice(0, 16).replace('T', ' '))} UTC. Podpis kierownika jednostki: ${d.manager ? esc(d.manager) : FILL}</p>
</body></html>`
}
