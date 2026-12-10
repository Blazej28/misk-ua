# Zasady pracy w tym repozytorium

## Wiedza MiSKI aktualizowana przy każdej zmianie

MiSKA (asystentka AI w aplikacji, `lib/si-msk/`) nie widzi kodu. O ekranach, przyciskach i funkcjach wie tylko to, co jest w:

- `lib/si-msk/app-guide.ts` – opis aplikacji (ścieżki w menu, nazwy przycisków i pól, co robią),
- tabeli `miska_knowledge` – odpowiedzi administracji zapamiętane w panelu `/nimda/si-msk` (podgląd i edycja: `/nimda/si-msk/wiedza`).

Dlatego **każdy PR, który dodaje albo zmienia coś, co widzi użytkownik** (nowy ekran, przycisk, pole, status, wydruk, zmiana ścieżki w menu, nowe zachowanie), **w tym samym PR dopisuje to do `lib/si-msk/app-guide.ts`**:

- pisz tak, jak użytkownik zobaczy to na ekranie: ścieżka w menu → nazwa przycisku/pola w cudzysłowie → co się stanie,
- krótko, prostym językiem, po polsku; dopisuj do istniejącej linii modułu zamiast tworzyć duplikaty,
- gdy zmiana usuwa albo przenosi funkcję, popraw też stary opis (MiSKA nie może wskazywać nieistniejących przycisków),
- w opisie PR dodaj linię „Wiedza MiSKI: …” (co dopisano) albo „Wiedza MiSKI: bez zmian (zmiana niewidoczna dla użytkownika)”.

Zmiany czysto techniczne (refaktor, testy, wydajność, poprawka błędu bez zmiany ekranu) nie wymagają wpisu.

## Migracje bazy uruchamiają się same po scaleniu

Workflow `.github/workflows/migracje-bazy.yml` po scaleniu do `main` uruchamia w bazie Supabase każdy nowy plik `scripts/NNN-nazwa.sql` (bez `-ROLLBACK`), po kolei, każdy w transakcji, i zapisuje go w tabeli `public.misk_applied_migrations`. Wynik trafia jako komentarz do scalonego PR. Sekret: `SUPABASE_DB_URL` (Supabase → Connect → Session pooler).

- Nie proś użytkownika o wklejanie migracji w SQL Editor – wystarczy scalić PR. Pisz migracje idempotentnie (`IF NOT EXISTS`, `CREATE OR REPLACE`).
- Plik, który ma iść ręcznie (np. duży import danych), oznacz linią `-- misk:recznie` – automat go pominie.
- Plik wklejony już ręcznie: Actions → „Migracje bazy” → Run workflow → „Oznacz jako wykonane” = nazwa pliku.
- Błąd w pliku: zmiany z niego są wycofane, kolejne pliki czekają; popraw plik w nowym PR.
