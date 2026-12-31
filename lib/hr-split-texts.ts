/**
 * Teksty zakładki „Kadry i księgowość” w Dostępach firmy (osobne biuro od kadr i osobne od księgowości).
 * W wersjach SK/UA tłumaczymy tylko ten plik.
 */
export const HR_SPLIT_TEXTS = {
  tab: 'Kadry i księgowość',
  listTitle: 'Kadry i płace prowadzi',
  listEmpty:
    'Nikt nie ma jeszcze roli „Kadry”. Kadry prowadzi inne biuro albo osobna kadrowa? Kliknij „Zaproś kadrową” – może być z zupełnie innego biura niż księgowość.',
  invite: 'Zaproś kadrową',
  cardTitle: 'Kto co widzi: księgowość i kadry',
  cardDesc:
    'Księgowość i kadry może prowadzić to samo biuro albo dwa różne biura. Ty decydujesz, kto co widzi – obie strony pracują w tej samej firmie w MiSK.',
  accountantsTitle: 'Biuro rachunkowe (rola „Księgowa”)',
  accountantsEmpty: 'Firma nie ma jeszcze księgowej. Zaprosisz ją w zakładce „Księgowe”.',
  accountantHr: 'Kadry',
  accountantModes: {
    full: 'Prowadzi też kadry i płace',
    payroll: 'Tylko listy płac od kadrowej (podgląd)',
    none: 'Nie widzi kadr',
  },
  accountantModeHints: {
    full: 'Widzi i zmienia wszystko w Kadrach i płacach: pracowników, umowy, obecności, urlopy, listy płac, deklaracje.',
    payroll:
      'Widzi tylko gotowe listy płac (kwoty do zaksięgowania i do zapłaty ZUS i PIT-4) w Panelu księgowej → „Listy płac od kadr”. Nie widzi kartotek, umów ani dokumentów pracowników.',
    none: 'Nie widzi niczego z kadr i płac.',
  },
  hrTitle: 'Kadry i płace (rola „Kadry”)',
  hrEmpty: 'Nikt nie prowadzi jeszcze kadr osobno – kadry widzi księgowa (jeśli ma włączone) i Ty.',
  hrDocs: 'Widzi też dokumenty i faktury kosztowe firmy',
  hrDocsHint:
    'Wyłączone: kadrowa widzi tylko Kadry i płace – bez faktur, wyciągów, podatków i księgowości. Włączone: dodatkowo „Moje dokumenty” (dokumenty i faktury kosztowe), także dodawanie.',
  onlyHr: 'tylko kadry',
  conflict: (names: string) =>
    `Kadry prowadzi osobno: ${names}. Czy biuro rachunkowe ma dalej widzieć całe kadry? Zwykle wystarczy mu „Tylko listy płac od kadrowej”.`,
  noPayroll:
    'Księgowa nie widzi list płac od kadrowej, więc nie zaksięguje wynagrodzeń ani składek. Ustaw przy niej „Tylko listy płac od kadrowej (podgląd)”.',
  hrPrivacy: 'Kadrowa nie widzi, kto prowadzi księgowość: nie ma dostępu do „Dostępów firmy” ani do księgowości.',
  docsTip:
    'Dokument potrzebny kadrowej (np. L4, umowa, badania) przekażesz bez pokazywania księgowości: Moje dokumenty → ⋯ → „Dodaj do kartoteki pracownika”.',
  me: '(Ty)',
  saved: (name: string) => `Zapisano dostęp: ${name}`,
  ownerOnly: 'Swoje uprawnienia zmienia tylko właściciel firmy',
  // Panel księgowej: firmy, w których konto biura ma tylko rolę „Kadry”
  officeTitle: 'Firmy, w których prowadzisz kadry',
  officeDesc:
    'Masz w nich rolę „Kadry”: widzisz Kadry i płace, a księgowość prowadzi ktoś inny. „Otwórz kadry” przełącza do tej firmy w Trybie użytkownika.',
  officeOpen: 'Otwórz kadry',
}
