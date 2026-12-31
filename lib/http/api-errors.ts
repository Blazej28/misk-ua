import { NextResponse } from 'next/server'

/**
 * Komunikaty błędów API przez klucze (przegląd architektury J-04).
 *
 * Trasa zwraca `apiError(404, 'invoice_not_found')`, a odpowiedź ma `error` (tekst w języku wersji)
 * i `code` (stały klucz). Ekran może pokazać `error` albo dobrać własny tekst po `code`; kopie krajowe
 * tłumaczą tylko ten plik zamiast setek tras. Teksty są w katalogu napisów (lib/i18n), więc tłumacz
 * interfejsu przekłada je też w powiadomieniach. Rzadkie, jednorazowe komunikaty zostają w jsonError.
 */
export const API_ERRORS = {
  // Logowanie i dostęp
  login: 'Zaloguj się ponownie',
  forbidden: 'Brak dostępu',
  company_forbidden: 'Brak dostępu do firmy',
  no_permission: 'Nie masz uprawnień do tej operacji',
  books_by_accountant: 'Księgi prowadzi księgowa',
  private_account_first: 'Najpierw załóż konto prywatne',
  // Błędy serwera
  server: 'Błąd serwera',
  database: 'Błąd bazy',
  save_failed: 'Nie udało się zapisać',
  save_changes_failed: 'Nie udało się zapisać zmian',
  delete_failed: 'Nie udało się usunąć. Spróbuj ponownie za chwilę',
  file_open_failed: 'Nie udało się otworzyć pliku',
  // Żądanie
  unknown_action: 'Nieznana akcja',
  unknown_operation: 'Nieznana operacja',
  unknown_status: 'Nieznany status',
  unknown_department: 'Nieznany dział',
  invalid_request: 'Nieprawidłowe żądanie',
  invalid_data: 'Nieprawidłowe dane',
  invalid_form: 'Nieprawidłowe dane formularza',
  invalid_link: 'Nieprawidłowy link',
  invalid_email: 'Nieprawidłowy adres e-mail',
  invalid_date: 'Nieprawidłowa data',
  invalid_currency: 'Nieprawidłowy kod waluty',
  invalid_year: 'Nieprawidłowy rok',
  invalid_month: 'Nieprawidłowy miesiąc',
  month_format: 'Miesiąc w formacie RRRR-MM',
  month_required: 'Podaj miesiąc',
  invalid_period: 'Nieprawidłowy okres',
  period_range: 'Wybierz poprawny okres (od – do)',
  nip_10_digits: 'NIP musi mieć 10 cyfr',
  nip_invalid: 'Nieprawidłowy NIP (zła suma kontrolna) – sprawdź numer',
  missing_id: 'Brak id',
  company_missing: 'Brak firmy',
  person_missing: 'Brak osoby',
  invoice_missing: 'Brak faktury',
  no_changes: 'Brak zmian',
  // Pliki
  file_missing: 'Brak pliku',
  file_choose: 'Wybierz plik',
  file_path_invalid: 'Nieprawidłowa ścieżka pliku',
  file_max_4mb: 'Plik może mieć najwyżej 4 MB',
  file_max_20mb: 'Plik może mieć najwyżej 20 MB',
  document_not_in_company: 'Dokument nie jest przypisany do firmy',
  // Nie znaleziono
  not_found: 'Nie znaleziono',
  company_not_found: 'Nie znaleziono firmy',
  invoice_not_found: 'Nie znaleziono faktury',
  sales_invoice_not_found: 'Nie znaleziono faktury sprzedaży',
  project_not_found: 'Nie znaleziono projektu',
  shipment_not_found: 'Nie znaleziono przesyłki',
  file_not_found: 'Nie znaleziono pliku',
  document_not_found: 'Nie znaleziono dokumentu',
  operation_not_found: 'Nie znaleziono operacji',
  entry_not_found: 'Nie znaleziono wpisu',
  contract_not_found: 'Nie znaleziono umowy',
  person_not_found: 'Nie znaleziono osoby',
  employee_not_found: 'Nie znaleziono pracownika',
  protocol_not_found: 'Nie znaleziono protokołu',
  offer_not_found: 'Nie znaleziono oferty',
  account_not_found: 'Nie znaleziono konta',
  conversation_not_found: 'Nie znaleziono rozmowy',
  request_not_found: 'Nie znaleziono prośby',
  item_not_found: 'Nie znaleziono pozycji',
  schedule_not_found: 'Nie znaleziono harmonogramu',
  invitation_not_found: 'Nie znaleziono zaproszenia',
  order_not_found: 'Nie znaleziono zamówienia',
  scope_not_found: 'Nie znaleziono zakresu',
  recording_not_found: 'Nie znaleziono nagrania',
  category_not_found: 'Nie znaleziono kategorii',
  car_not_found: 'Nie znaleziono auta',
  // Moduły
  protocol_approved: 'Protokół jest już zatwierdzony, nie można go zmienić',
  pricing_disabled: 'Kalkulacja cen nie jest włączona w tej firmie',
} as const

export type ApiErrorCode = keyof typeof API_ERRORS

export function apiErrorText(code: ApiErrorCode): string {
  return API_ERRORS[code]
}

/** Odpowiedź błędu API: { success: false, error, code }, bez zapisu w pamięci podręcznej. */
export function apiError(status: number, code: ApiErrorCode) {
  return NextResponse.json(
    { success: false, error: API_ERRORS[code], code },
    { status, headers: { 'Cache-Control': 'no-store' } },
  )
}
