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
