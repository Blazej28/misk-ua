import { findScreen, type MiskaScreen } from './assistant-actions-core'
import { SCREEN_ALIASES, SCREEN_STOP_WORDS } from './assistant-actions-texts'

/**
 * Gotowe odpowiedzi MiSKi (22.12.2026): najczęstsze pytania o obsługę programu bez pytania do płatnego modelu.
 * Teksty napisał Claude w sesji na podstawie lib/si-msk/app-guide.ts (zasada z CLAUDE.md: prace jednorazowe bez
 * płatnego API). Zmieniasz ekran albo przycisk → popraw też odpowiedź; nazwy w „…” muszą być w app-guide.ts
 * (pilnuje tests/miska-gotowe-odpowiedzi.test.ts).
 *
 * Dopasowanie jest celowo wąskie: CAŁE pytanie musi znaczyć to samo co jeden z wzorów (te same słowa po odrzuceniu
 * wypełniaczy, w dowolnej kolejności i odmianie). Każde dodatkowe słowo, np. „…dla Kowalskiego”, kieruje do modelu.
 */
export interface ReadyAnswer {
  id: string
  /** Wzory pytań */
  ask: string[]
  /** Odpowiedź; {APP} = adres aplikacji */
  answer: string
}

export const READY_ANSWERS: ReadyAnswer[] = [
  {
    id: 'druga-firma',
    ask: [
      'jak dodać kolejną firmę',
      'jak dodać drugą firmę',
      'jak dodać nową firmę',
      'jak dodać swoją firmę',
      'jak dodać kolejną swoją firmę',
      'jak dodać kolejny podmiot',
    ],
    answer:
      'Proszę kliknąć nazwę firmy u góry ekranu, a potem „Dodaj firmę”. Wystarczy wpisać NIP i wybrać „Pobierz dane”, a nazwa, REGON i adres uzupełnią się same. Między firmami przełącza się tym samym przełącznikiem u góry.',
  },
  {
    id: 'nowa-osoba',
    ask: [
      'jak dodać użytkownika',
      'jak dodać nowego użytkownika',
      'jak dodać użytkownika do firmy',
      'jak dodać nową osobę do firmy',
      'jak dodać osobę do firmy',
      'jak zaprosić osobę do firmy',
      'jak zaprosić użytkownika',
      'jak dać komuś dostęp do firmy',
    ],
    answer:
      'W [Dostępach firmy]({APP}/client/my-accountants) (Firma → „Dostępy firmy”) proszę otworzyć zakładkę „Osoby i uprawnienia” i kliknąć „Zaproś osobę”. Potem wystarczy podać adres e-mail, wybrać rolę i zaznaczyć, „Co może robić”. Zaprasza Właściciel albo Administrator.',
  },
  {
    id: 'zapros-ksiegowa',
    ask: [
      'jak zaprosić księgową',
      'jak dodać księgową',
      'jak dodać księgową do firmy',
      'jak zaprosić księgową do firmy',
      'jak dać dostęp księgowej',
    ],
    answer:
      'W [Dostępach firmy]({APP}/client/my-accountants) (Firma → „Dostępy firmy”) proszę otworzyć zakładkę „Księgowe” i kliknąć „Zaproś księgową”. Wystarczy podać jej adres e-mail i zaznaczyć, „Co może robić”.',
  },
  {
    id: 'uprawnienia',
    ask: [
      'jak zmienić uprawnienia',
      'jak zmienić uprawnienia osoby',
      'jak zmienić uprawnienia użytkownika',
      'jak nadać uprawnienia',
      'jak dodać uprawnienia',
      'gdzie zmienić uprawnienia',
    ],
    answer:
      'W [Dostępach firmy]({APP}/client/my-accountants) (Firma → „Dostępy firmy”) proszę przy osobie otworzyć menu „⋯” i wybrać „Zmień uprawnienia”. Zmienia je Właściciel albo Administrator; pozostałe osoby widzą tam kartę „Moje dostępy”.',
  },
  {
    id: 'kolory',
    ask: [
      'jak zmienić kolory',
      'jak zmienić kolor',
      'jak zmienić kolory panelu',
      'jak zmienić kolory programu',
      'jak zmienić kolorystykę',
      'gdzie zmienić kolory',
    ],
    answer:
      'Jasny albo ciemny wygląd zmienia się w menu konta (avatar w prawym górnym rogu) → „Motyw”. Kolor menu i przycisków tylko u siebie zmienia każda osoba: menu konta → „Mój kolor” → wybór koloru. Kolor dla osób, które nie wybrały własnego, ustawia Właściciel albo Administrator: Ustawienia → „Ustawienia programu” → „Kolor firmy”.',
  },
  {
    id: 'ciemny-motyw',
    ask: [
      'jak włączyć ciemny motyw',
      'jak włączyć tryb ciemny',
      'jak zmienić motyw',
      'jak wyłączyć ciemny motyw',
      'jak wyłączyć tryb ciemny',
      'gdzie jest ciemny motyw',
    ],
    answer:
      'W menu konta (avatar w prawym górnym rogu) proszę wybrać „Motyw”, a potem „Jasny”, „Ciemny” albo „Systemowy”. Wybór zapamiętuje się na Pana/Pani koncie i nie zmienia nic innym osobom.',
  },
  {
    id: 'jezyk',
    ask: [
      'jak zmienić język',
      'jak zmienić język programu',
      'jak zmienić język aplikacji',
      'gdzie zmienić język',
      'gdzie zmienić język programu',
    ],
    answer:
      'W menu konta (avatar w prawym górnym rogu) proszę kliknąć „Język: …” i wybrać język z listy. Zmieniają się napisy programu, a faktury i wydruki zostają bez zmian.',
  },
  {
    id: 'haslo',
    ask: [
      'jak zmienić hasło',
      'jak zmienić swoje hasło',
      'gdzie zmienić hasło',
      'jak zmienić hasło do konta',
      'jak zmienić hasło do programu',
    ],
    answer:
      'Menu konta (avatar w prawym górnym rogu) → Ustawienia → „Zmiana hasła”: obecne hasło, nowe (co najmniej 8 znaków), „Powtórz nowe hasło” i „Zmień hasło”. Inne urządzenia zostaną przy tym wylogowane.',
  },
  {
    id: '2fa',
    ask: [
      'jak włączyć 2fa',
      'jak włączyć weryfikację dwuetapową',
      'jak włączyć logowanie dwuetapowe',
      'gdzie włączyć 2fa',
      'gdzie włączyć weryfikację dwuetapową',
    ],
    answer:
      'Menu konta → Ustawienia → „Zmiana hasła” → karta „Weryfikacja dwuetapowa (2FA)” → „Włącz 2FA”. Proszę zeskanować kod QR aplikacją w telefonie (np. Google Authenticator), wpisać 6-cyfrowy kod i obecne hasło, a potem „Potwierdź i włącz”. Kody zapasowe program pokaże tylko raz, więc warto je od razu zapisać.',
  },
  {
    id: 'stare-faktury',
    ask: [
      'jak przenieść faktury z innego programu',
      'jak wgrać faktury z innego programu',
      'jak zaimportować faktury z innego programu',
      'gdzie wrzucić faktury z innego programu',
      'gdzie wgrać faktury z innego programu',
      'jak wgrać stare faktury',
      'gdzie wrzucić stare faktury',
    ],
    answer:
      'Faktury sprzedaży przenosi się w Ustawieniach faktur → „Import” → „Przenieś z innego programu”. Po przeniesieniu są na liście Faktury → „Sprzedaż (wystawione)” ze znacznikiem „import”.',
  },
  {
    id: 'rachunek-firmy',
    ask: [
      'jak dodać numer konta',
      'jak dodać numer konta firmy',
      'jak dodać numer rachunku',
      'jak dodać rachunek bankowy',
      'jak dodać konto bankowe',
      'gdzie dodać numer konta',
      'gdzie wpisać numer konta firmy',
    ],
    answer:
      'Ustawienia → Integracje → [Bank – rachunki i połączenia]({APP}/integrations/bank) → karta „Dodaj rachunek ręcznie”: numer, nazwa, rodzaj i „Dodaj”. Przy imporcie wyciągu rachunek dodaje się sam.',
  },
  {
    id: 'samouczek',
    ask: [
      'gdzie jest samouczek',
      'gdzie są samouczki',
      'gdzie znajdę samouczek',
      'gdzie znajdę samouczki',
      'jak włączyć samouczek',
      'pokaż samouczek',
    ],
    answer:
      'Samouczki otwiera ikona czapki „Samouczki krok po kroku” w górnym pasku, obok kalendarza i dzwonka. Przy wybranym samouczku proszę kliknąć „Zacznij”.',
  },
  {
    id: 'nowa-umowa',
    ask: [
      'jak dodać umowę pracownika',
      'jak przygotować umowę dla pracownika',
      'jak przygotować umowę o pracę',
      'jak zrobić umowę o pracę',
      'jak przygotować umowę zlecenie',
      'jak zrobić umowę zlecenie',
      'jak wygenerować umowę zlecenie',
      'jak wygenerować umowę o pracę',
    ],
    answer:
      'Kadry i płace → [Umowy pracowników]({APP}/hr/contracts) → „Wygeneruj umowę z szablonu” → „Rodzaj umowy” (o pracę albo zlecenie) i „Szablon”. Gotową umowę z pliku dodaje się tam przyciskiem „Nowa umowa”.',
  },
]

/** Słowa bez znaczenia dla dopasowania („proszę”, „w aplikacji”, „mogę”…). */
const FILLER = new Set(
  (
    'a i w we z ze do na o od u sie to ja mi mnie moge mozna chce chcialbym chcialabym prosze czy ' +
    'misko miska hej czesc witam dzien dobry aplikacji aplikacje misk tutaj tu teraz sobie eee yyy'
  ).split(' '),
)

const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l')

/** Klucz pytania: początki słów bez wypełniaczy, bez kolejności. „z” / „do” nie zmieniają sensu wzorów powyżej. */
export function questionKey(q: string): string {
  const words = (plain(q).match(/[a-z0-9]+/g) ?? []).filter(w => !FILLER.has(w)).map(w => w.slice(0, 5))
  return [...new Set(words)].sort().join(' ')
}

const BY_KEY = new Map(READY_ANSWERS.flatMap(a => a.ask.map(q => [questionKey(q), a] as const)))

/** Gotowa odpowiedź na całe pytanie albo null (pytanie idzie do modelu). */
export function readyAnswer(question: string, appUrl: string): { id: string; text: string } | null {
  if (question.length > 120) return null
  const hit = BY_KEY.get(questionKey(question))
  return hit ? { id: hit.id, text: hit.answer.replaceAll('{APP}', appUrl) } : null
}

const WHERE =
  /^(?:(?:hej|czesc|prosze|misko|miska|eee|e)[ ,]+)*(?:gdzie (?:jest|sa|znajde|znajduje sie|znajduja sie|mam)|(?:daj|podaj|wyslij)(?: mi)? link(?:a)? do) (?:(?:ekran|modul|zakladka|strona|strony|ekranu|modulu|zakladki) )?(.{2,60}?)[ ?!.]*$/

/** Pojedynczy dokument albo pieniądze to pytanie o dane, nie o ekran („gdzie jest faktura?”). */
const ONE_THING =
  /^(?:moj[aei]? |ta |ten |to )?(?:faktura|dokument|paragon|umowa|polisa|przelew|oferta|rachunek|pieniadze|kasa|plik|mail|protokol)$/

/**
 * „Gdzie jest X?”, „podaj link do X”: ekran z menu tej osoby (lista z okna czatu, więc zgodna z uprawnieniami).
 * Niepewne albo niepełne dopasowanie nazwy → null i odpowiada model.
 */
export function whereAnswer(question: string, screens: readonly MiskaScreen[], appUrl: string): string | null {
  if (!screens.length || question.length > 100) return null
  const target = WHERE.exec(plain(question).replace(/\s+/g, ' ').trim())?.[1]?.trim()
  if (!target || ONE_THING.test(target)) return null
  const { screen } = findScreen(target, screens, {
    normalize: s => plain(s).replace(/\s+/g, ' ').trim(),
    stop: SCREEN_STOP_WORDS,
    aliases: SCREEN_ALIASES,
  })
  if (!screen) return null
  const path = screen.group ? `${screen.group} → „${screen.title}”` : `„${screen.title}”`
  return `W menu: ${path}. Link: [${screen.title}](${appUrl}${screen.href}).`
}
