/**
 * Teksty kluczy dostępu (passkey: odcisk palca, Windows Hello, Touch ID, telefon) – logowanie,
 * Ustawienia → Zmiana hasła i serwer (PL). W wersjach SK/UA ten plik ma teksty w języku kraju.
 */
export const PASSKEY_T = {
  // logowanie
  loginTitle: 'Potwierdź logowanie',
  loginUse: 'Użyj odcisku palca / klucza dostępu',
  loginHint: 'Komputer albo telefon poprosi o odcisk palca, twarz albo PIN urządzenia.',
  loginOrCode: 'albo wpisz kod z aplikacji',
  loginRequired: 'Potwierdź logowanie odciskiem palca (kluczem dostępu).',
  loginInvalid: 'Nie udało się potwierdzić klucza dostępu. Spróbuj ponownie.',
  wrongDomain:
    'Klucz dostępu tego konta działa na innym adresie MiSK. Zaloguj się na adresie, na którym dodano klucz (albo poproś obsługę MiSK o pomoc).',
  loginCancelled: 'Potwierdzenie przerwane. Kliknij „Użyj odcisku palca / klucza dostępu”, żeby spróbować ponownie.',
  // ustawienia
  title: 'Klucze dostępu (odcisk palca, Windows Hello)',
  descOff:
    'Przy logowaniu po haśle potwierdzisz się odciskiem palca, twarzą albo PIN-em laptopa lub telefonu (Windows Hello, Touch ID, Android, iPhone). Odcisk palca zostaje w urządzeniu – MiSK zapisuje tylko klucz publiczny.',
  descOn: 'Przy logowaniu po haśle potwierdzasz się jednym z tych urządzeń (albo kodem z aplikacji, jeśli masz 2FA).',
  add: 'Dodaj klucz dostępu',
  addTitle: 'Nowy klucz dostępu',
  addDesc: 'Wpisz obecne hasło i kliknij „Dodaj”. Komputer albo telefon poprosi o odcisk palca, twarz albo PIN.',
  nameLabel: 'Nazwa (np. Laptop HP, Telefon)',
  password: 'Obecne hasło',
  confirmAdd: 'Dodaj',
  cancel: 'Anuluj',
  remove: 'Usuń',
  removeTitle: (name: string) => `Usunąć klucz „${name}”?`,
  removeConfirm: 'Usuń klucz',
  added: 'Klucz dostępu dodany. Przy następnym logowaniu użyjesz odcisku palca.',
  removed: 'Klucz dostępu usunięty',
  createdAt: (d: string) => `dodany ${d}`,
  lastUsed: (d: string) => `ostatnio użyty ${d}`,
  neverUsed: 'jeszcze nieużywany',
  unsupported: 'Ta przeglądarka nie obsługuje kluczy dostępu. Użyj aktualnego Chrome, Edge, Safari albo Firefox.',
  cancelled: 'Dodawanie przerwane (anulowane okno albo brak czytnika). Spróbuj ponownie.',
  already: 'To urządzenie ma już klucz dostępu do tego konta.',
  // serwer
  login: 'Zaloguj się',
  badRequest: 'Nieprawidłowe żądanie',
  passwordWrong: 'Obecne hasło jest nieprawidłowe',
  expired: 'Minęło za dużo czasu. Kliknij „Dodaj klucz dostępu” jeszcze raz.',
  verifyFailed: 'Nie udało się potwierdzić klucza dostępu. Spróbuj ponownie.',
  tooMany: 'Zbyt wiele prób. Spróbuj ponownie za godzinę.',
  failed: 'Nie udało się zapisać klucza dostępu. Spróbuj za chwilę.',
  demo: 'Na koncie demo nie można dodać klucza dostępu.',
  limit: 'Można mieć najwyżej 10 kluczy dostępu. Usuń nieużywany.',
  notFound: 'Nie ma takiego klucza',
  defaultName: (os: string, browser: string) => [os, browser].filter(Boolean).join(' · ') || 'Klucz dostępu',
}
