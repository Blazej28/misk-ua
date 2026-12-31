/**
 * Szanse biznesowe z nocnego przeglądu MiSK – ekran /nimda/szanse (tylko superadmin).
 * Wpisy dopisuje nocny przegląd: najnowsze na górze. Bez nazw i danych klientów.
 * Dane czyta tylko trasa API z kontrolą roli, ekran bierze stąd same typy.
 */
export type TipStatus = 'nowe' | 'pilotaz' | 'w_toku' | 'wdrozone' | 'odrzucone'

export interface BusinessTip {
  id: string
  /** Dzień rana, w którym wpis trafił do raportu (RRRR-MM-DD) */
  date: string
  /** Najważniejsza szansa danej nocy */
  top?: boolean
  title: string
  /** Dla kogo: biura, firmy albo obie grupy */
  for: 'biura' | 'firmy' | 'oba'
  /** Dlaczego to szansa */
  why: string
  /** Co MiSK już robi albo co trzeba zrobić */
  next: string
  status: TipStatus
  /** Pomysł na post: jedno zdanie, o czym ma być */
  postIdea?: string
  /** Gotowa treść posta do skopiowania */
  post?: string
  /** Dzień publikacji posta (RRRR-MM-DD) */
  postedAt?: string
}

export const BUSINESS_TIPS: BusinessTip[] = [
  {
    id: 'PL-007',
    date: '2026-12-23',
    title: 'Strażnik cen transferowych dla firm powiązanych',
    for: 'oba',
    why: 'Właściciele dwóch firm często nie wiedzą, że po przekroczeniu 2 mln грн netto usług między nimi w roku muszą złożyć informację TPR. MiSK widzi faktury, więc może ostrzec wcześniej.',
    next: 'Gotowe: lista „to też moja firma”, suma transakcji w roku i terminy TPR są na ekranie „Firmy powiązane (TPR)”.',
    status: 'wdrozone',
    postIdea: 'Masz dwie firmy, które wystawiają sobie faktury? Sprawdź, czy nie przekraczasz 2 mln грн.',
  },
  {
    id: 'PL-001',
    date: '2026-12-23',
    top: true,
    title: 'Wpłata rozpoznana po numerze KSeF',
    for: 'oba',
    why: 'Od stycznia numer KSeF będzie w wielu przelewach i jednoznacznie wskazuje fakturę, także gdy kilka faktur ma tę samą kwotę.',
    next: 'MiSK łączy płatność z fakturą po numerze KSeF, a okno „Zapłać” podaje gotowy tytuł przelewu z tym numerem.',
    status: 'wdrozone',
    postIdea: 'Mniej gonienia klientów: MiSK sam rozpoznaje wpłatę po numerze KSeF.',
  },
  {
    id: 'PL-002',
    date: '2026-12-23',
    title: 'Niezafakturowane miesiące',
    for: 'biura',
    why: 'Miesiąc obsługi klienta bez faktury wygląda w rentowności jak zarobiony. Biuro może nie zauważyć, że nie wystawiło faktury.',
    next: 'Sprawdzić w jednym biurze, ile jest takich miesięcy. Potem lista klientów i miesięcy z kwotą i przejściem do szkicu faktury.',
    status: 'pilotaz',
    postIdea: 'Ile miesięcy pracy Twojego biura nie ma faktury?',
  },
  {
    id: 'PL-003',
    date: '2026-12-23',
    title: 'Jeden przelew za wiele faktur (identyfikator zbiorczy KSeF)',
    for: 'firmy',
    why: 'Firma, która płaci jednemu dostawcy za wiele faktur, mogłaby zrobić jeden przelew z jednym identyfikatorem.',
    next: 'Najpierw policzyć, ile firm płaci zbiorczo. Poniżej 10% nie warto tego robić.',
    status: 'pilotaz',
  },
  {
    id: 'PL-004',
    date: '2026-12-23',
    title: 'Zwolnienia lekarskie prosto z ZUS',
    for: 'biura',
    why: 'Kadrowa nie przepisywałaby zwolnień: MiSK proponuje nieobecność, a ona ją zatwierdza.',
    next: 'Duża praca i dane o zdrowiu. Na początek próba na pliku z fikcyjnymi danymi.',
    status: 'pilotaz',
  },
]
