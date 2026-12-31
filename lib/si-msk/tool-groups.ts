import { tool, type ToolSet } from 'ai'
import { z } from 'zod'
import type { ChatTurn } from './conversation'

/**
 * Narzędzia MiSKi w grupach (koszt pytania, 22.12.2026).
 *
 * Opisy ~38 narzędzi szły do modelu w każdym pytaniu (ok. 23 tys. tokenów, najdroższa część). Teraz stale idą
 * narzędzia podstawowe, a grupa dodatkowa dochodzi, gdy pytanie albo wcześniejsze wiadomości osoby jej dotyczą (słowa niżej),
 * lub gdy model sam ją włączy narzędziem `wiecej_narzedzi`. Uprawnienia się nie zmieniają: grupy tylko zawężają to,
 * co trasa i tak zbudowała dla tej osoby.
 *
 * Narzędzie spoza listy grup jest podstawowe (nowe narzędzie działa od razu; rzadko używane dopisz do grupy).
 */
export interface ToolGroup {
  /** Co umie grupa – zdanie dla modelu w opisie `wiecej_narzedzi` */
  about: string
  tools: readonly string[]
  /** Dopasowanie do tekstu bez polskich znaków, małymi literami */
  match: RegExp
  /** To samo po ukraińsku i rosyjsku; tekst po `plain` (й→и, ї→і), dlatego początki słów bez tych liter */
  matchUa: RegExp
}

export const TOOL_GROUPS: Record<string, ToolGroup> = {
  kalendarz: {
    about: 'spotkania, wpisy do kalendarza MiSK, przypomnienia („przypomnij mi…”), Kalendarz Google',
    tools: ['pokaz_kalendarz', 'dodaj_spotkanie', 'przypomnienie'],
    match:
      /kalendar|spotka|przypomn|przypomin|umowion|umowic|wizyt|\bzadani|\bjutro|pojutrze|\bdzis|w tym tygodniu|raz w tygodniu|o \d{1,2}([:.]\d{2})?\b/,
    matchUa:
      /календар|зустріч|встреч|нагада|напомн|візит|прииом|завдан|задач|завтра|післязавтра|сьогодні|сегодня|цього тижня|щотижня|(?:^|\s)о \d{1,2}(?:[:.]\d{2})?(?!\d)/,
  },
  kadry: {
    about: 'nieobecności i urlopy, delegacje i koszty wyjazdów, delegowanie za granicę i A1',
    tools: [
      'planowane_nieobecnosci',
      'dodaj_nieobecnosc',
      'delegacje',
      'przypnij_do_delegacji',
      'moje_delegowanie',
      'delegowania',
      'deleguj_pracownika',
      'zapisz_a1',
    ],
    match:
      /nieobecn|urlop|\bwoln|zwolnieni|\bl4\b|nie ma mnie|nie bedzie|deleg|\ba1\b|wyjazd|wyjezdz|podroz|\bhotel|\bbilet|\bdiet|oddelegow/,
    matchUa:
      /відсутн|відпуст|отпуск|вихідн|лікарнян|больничн|не буде|відрядж|командиров|добов|поїздк|поіздк|готел|квит(?:ок|к)|за кордон/,
  },
  wysylka_i_platnosci: {
    about:
      'szkic maila pod dyktando, wysyłka faktury / przypomnienia / wezwania e-mailem, oznaczenie faktury jako zapłaconej, wyzerowanie zaległych płatności za zakupy („zaczynam od nowa”), windykacja, kopiowanie do schowka',
    tools: [
      'napisz_maila',
      'wyslij_fakture_mailem',
      'oznacz_zaplacona',
      'windykacja',
      'wyzeruj_zalegle',
      'kopiuj_do_schowka',
    ],
    match:
      /mail|\bwysl|\bwysyl|odpisz|odpowiedz (na|mu|jej|im)|napisz do|zaplacon|oplacon|wyzer|od nowa|brak\w* platnosc|zaleg|dluz|windyk|wezwan|ponagl|przypomnieni|skopiuj|kopiuj|schowk/,
    matchUa:
      /маил|е-?маіл|лист(?![аио]п)|пошт|надішл|надісл|відправ|отправ|відповід|ответ|напиши (?:до|ио|ім|ії)|оплач|заплач|обнул|з нуля|заборг|борг|долг|стягнен|вимог|нагадуван|скопію|копію|буфер/,
  },
  firma: {
    about:
      'włączanie i wyłączanie modułów programu, ukrywanie i przywracanie pojedynczych zakładek menu, nietypowe rzeczy i duble, poranny brief, prognoza gotówki, sprawdzenie kontrahenta w rejestrach, budżet projektu',
    tools: ['moduly', 'anomalie', 'poranny_brief', 'prognoza_gotowki', 'sprawdz_kontrahenta', 'budzet_projektu'],
    match:
      /modul|wlacz|wylacz|ukryj|ukryc|schowaj|schowac|przywroc|usun.{0,20}zakladk|nie potrzebuj|nie zgadza|\bdubl|zdublow|nietypow|podejrz|ostrzezen|\bbrief|podsumowanie dnia|prognoz|gotowk|starczy|wystarczy|ile bede miec|za miesiac|\bkrd\b|\bkrs\b|\bbig\b|ceidg|rejestr|wiarygodn|zaufa|sprawdz (firme|kontrahent|podwykonaw|klient|dostawc)|podwykonaw|kontrahent|budzet|kosztorys|rentown|oplaca|\bbhp\b|obowiazk|\bpip\b|sanepid|inspekcj|pozwoleni|bezpieczenstw. pracy|przeciwpozar|\bppoz/,
    matchUa:
      /модул|увімкн|вимкн|включ|приховат|сховат|скрыт|поверн.{0,20}вкладк|прибери|видал.{0,20}вкладк|не потріб|не сходит|дубл|незвич|підозр|попереджен|брифінг|підсумок дня|прогноз|готівк|вистачит|хватит|скільки буду мати|через місяць|реєстр|реестр|надіин|перевір.{0,20}(?:контрагент|фірм|компан|постачальник|клієнт|підрядник)|контрагент|підрядник|бюджет|кошторис|рентабельн/,
  },
  podatki: {
    about: 'jak legalnie płacić mniej podatków i składek w tej firmie: forma opodatkowania, koszty, ulgi, ZUS, wypłaty',
    tools: ['jak_placic_mniej'],
    match:
      /mniej.{0,25}(podat|zus|sklad|vat|pit\b|cit\b)|(podat|zus|sklad|vat|pit\b|cit\b).{0,25}(mniej|nizsz|obniz|zmniejsz)|(nizsz|obniz|zmniejsz|zaoszczedz|oszczedz).{0,25}(podat|zus|sklad|vat|pit\b|cit\b)|oszczedn.{0,15}podat|optymaliz|\bulg[aieęą]?\b|form\w* opodatk|(co|wiecej).{0,30}(w koszt|paragon)|ksiegowac.{0,15}paragon|malzon|\bzon[ay]\b|\bdzieci\b|ikze/,
    matchUa:
      /менше.{0,25}(?:подат|єсв|пдв|внеск)|(?:подат|налог|єсв|пдв|внеск).{0,25}(?:менше|зменш|знизи|нижч)|(?:зменш|знизи|нижч|заощад|економ|сэконом).{0,25}(?:подат|налог|єсв|пдв|внеск)|оптиміз|оптимиз|пільг|систем.{0,3} оподатк|єдиниі? податок.{0,20}(?:чи|або)|у витрати/,
  },
  asystentka: {
    about:
      'dziennik działań MiSKi i cofanie („co zrobiłaś?”, „cofnij ostatnie”), pamięć o osobie („zapamiętaj, że…”), przekazanie sugestii zespołowi MiSK',
    tools: ['dziennik', 'pamiec', 'zapisz_sugestie'],
    match:
      /cofnij|cofnac|co (dzis |dzisiaj )?zrobil|dziennik|zapamieta|pamieta|zapomnij|pytaj (mnie )?przed|nie pytaj|brakuje|przydal|fajnie by|szkoda, ze|dobrze by|mogloby|chcialbym, zeby|chcialabym, zeby|sugest|pomysl|usprawni|ulepsz/,
    matchUa:
      /скасу|відміни|отмени|верни назад|що ти зробил|журнал|запам|памят|пам'ят|пам’ят|забуд|питаи (?:мене )?перед|не питаи|бракує|не вистачає|було б добре|хотіл.{0,3} б|пропозиці.{0,4} (?:до|щодо) програм|іде[яю]|покращ|вдоскон/,
  },
}

const plain = (s: string) =>
  s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/\s+/g, ' ')

/** Krótka zgoda: jej sens jest w poprzedniej wiadomości MiSKi („Czy dodać spotkanie do kalendarza?” → „tak”). */
const CONFIRMATION =
  /^(?:(?:tak|ok|okej|dobrze|dobra|jasne|zgoda|potwierdzam|zapisz|zrob|dodaj|wyslij|popros|prosze|dawaj)\b|(?:так|да|добре|хорошо|гаразд|згод[аен]|звісно|підтверджую|збережи|запиши|зроби|додаи|надішли|будь ласка|даваи)(?![а-яіє])).{0,30}$/

/**
 * Grupy, których dotyczy pytanie albo wcześniejsze wiadomości rozmowy. Narzędzia są początkiem promptu, więc każda
 * zmiana zestawu w trakcie rozmowy zapisuje cały cache od nowa. Dlatego:
 * - liczy się cała rozmowa, a nie ostatnie wiadomości (grupa raz włączona zostaje),
 * - odpowiedzi MiSKi się nie liczą, chyba że osoba właśnie się na nie zgadza. 29.12.2026 sam dopisek „odpowiedź
 *   przyjdzie e-mailem” włączał grupę maili i drugie pytanie po 28 s kosztowało tyle co pierwsze.
 */
export function groupsFor(question: string, history: readonly ChatTurn[] = []): string[] {
  const turns = [...history, { role: 'user' as const, content: question }]
  const text = turns
    .flatMap((t, i) => {
      if (t.role !== 'user') return []
      const own = plain(t.content).trim()
      const before = turns[i - 1]
      return CONFIRMATION.test(own) && before?.role === 'assistant' ? [own, plain(before.content)] : [own]
    })
    .join(' \n ')
  return Object.entries(TOOL_GROUPS)
    .filter(([, g]) => g.match.test(text) || g.matchUa.test(text))
    .map(([name]) => name)
}

export const MORE_TOOLS = 'wiecej_narzedzi'

/** Reguła do instrukcji modelu: zasady wymieniają też narzędzia z grup, których może nie być na liście. */
export const MORE_TOOLS_RULE = `Narzędzia dodatkowe: gdy narzędzia wymienionego w tych zasadach nie widzisz na swojej liście albo prośba dotyczy czynności z opisu ${MORE_TOOLS}, wywołaj najpierw ${MORE_TOOLS} z właściwą grupą, a potem właściwe narzędzie. Nigdy nie pisz, że czegoś nie umiesz albo nie masz narzędzia, zanim tego nie sprawdzisz.`

/**
 * Ustawienia generateText: wszystkie narzędzia osoby + `wiecej_narzedzi`, a aktywne tylko podstawowe i pasujące grupy.
 * Podstawowe idą zawsze w tej samej kolejności na początku (wspólny cache promptu).
 */
export function groupedTools(all: ToolSet, question: string, history: readonly ChatTurn[] = [], maxSteps = 4) {
  const names = Object.keys(all)
  const available = Object.entries(TOOL_GROUPS)
    .map(([name, g]) => ({ name, about: g.about, tools: g.tools.filter(t => names.includes(t)) }))
    .filter(g => g.tools.length)
  const grouped = new Set(available.flatMap(g => g.tools))
  const base = names.filter(n => !grouped.has(n))
  const on = new Set(groupsFor(question, history).filter(n => available.some(g => g.name === n)))
  // prośba modelu o grupę to dodatkowy krok – nie zabiera kroku właściwej odpowiedzi
  let asked = 0
  const tools: ToolSet = {}
  for (const n of base) tools[n] = all[n]
  if (available.length)
    tools[MORE_TOOLS] = tool({
      description:
        'Włącza dodatkowe narzędzia, których nie widzisz na liście. Wywołaj, gdy prośba dotyczy jednej z grup:\n' +
        available.map(g => `${g.name}: ${g.about}`).join('\n'),
      inputSchema: z.object({ grupy: z.array(z.string()).min(1).max(5).describe('nazwy grup z opisu') }),
      execute: async ({ grupy }) => {
        const found = available.filter(g => grupy.includes(g.name))
        if (!found.length) return { ok: false, blad: `Dostępne grupy: ${available.map(g => g.name).join(', ')}` }
        if (found.some(g => !on.has(g.name))) asked++
        for (const g of found) on.add(g.name)
        return { ok: true, wlaczone: found.flatMap(g => g.tools), uwaga: 'Teraz wywołaj właściwe narzędzie.' }
      },
    })
  for (const g of available) for (const n of g.tools) tools[n] = all[n]
  const active = () => [
    ...base,
    ...(available.length ? [MORE_TOOLS] : []),
    ...available.filter(g => on.has(g.name)).flatMap(g => g.tools),
  ]
  return {
    tools,
    activeTools: active(),
    prepareStep: () => ({ activeTools: active() }),
    stopWhen: ({ steps }: { steps: readonly unknown[] }) => steps.length >= maxSteps + Math.min(asked, 1),
  }
}
