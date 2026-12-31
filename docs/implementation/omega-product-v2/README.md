# OMEGA product v2 – stan wdrożenia

Punkt wyjścia: `main` = `df88102` (#555), 22.12.2026. To jest też stabilna wersja „klasyczna”.
Makiet PDF nie było w materiałach: układ powstaje z opisu w poleceniu i z istniejących ekranów.

## Przełączniki

Kod: `lib/feature-flags`. Dwie warstwy: tryb globalny (superadmin, `/nimda/nowy-uklad`, `system_settings.feature_flags`)
i wybór osoby (`user_feature_prefs`, migracja 491). Tryb globalny ma pierwszeństwo.

| Flaga | Co zmienia | Tryb na start | Zależności i dane | Skutek wyłączenia |
| --- | --- | --- | --- | --- |
| `workspace_v2` | menu, ekran „Dziś”, dolny pasek na telefonie | `pilot` (superadmin, demo, osoby z listy) | brak własnych danych | wraca klasyczny układ, rekordy bez zmian |
| `office_billing_v2` | specyfikacja faktury biura | `pilot` (superadmin, demo i osoby z listy widzą przełącznik) | migracja 490: `office_invoice_specs`, `office_price_versions`, `recurring_invoices.service_price_mode` | znika ekran „Specyfikacja”; faktury, zapisane kalkulacje i wersje cennika zostają |

Tryby: `off` (wyłączone u wszystkich), `pilot`, `optin` (przełącznik dla każdego, na początku wyłączony), `on` (domyślnie
włączone, można wrócić).

Zasady: flaga zmienia tylko wygląd. Uprawnienia, kwoty, zapisy i poprawki bezpieczeństwa są wspólne dla obu układów.
Błąd odczytu trybu globalnego albo brak tabeli oznacza dotychczasowy widok.

## Awaryjne wyłączenie

1. Panel Super Admina → „Nowy układ i przełączniki” → „Wyłączone u wszystkich”.
2. Otwarte karty przełączają się po powrocie do nich (najwyżej po minucie) albo po odświeżeniu strony.
3. Wybory osób zostają w bazie i wracają po ponownym włączeniu.

Cofnięcie kodu: poprzednie wdrożenie w Vercel. Tabela z migracji 491 może zostać; usuwa ją plik `-ROLLBACK`.
Wyłączenie układu nie cofa żadnej operacji (faktury, wysyłki, płatności).

## Stan prac (sekcje 1 i 3A–3C)

PR: #558 przełączniki (scalony, `4bd0b11`, migracja 491), #560 menu i dolny pasek (scalony, `b025b53`), ekrany „Dziś” w następnym PR tego wątku.

| Element | Decyzja | Kod | Dowód |
| --- | --- | --- | --- |
| Przełącznik układu i awaryjny wyłącznik | BUILD | `lib/feature-flags`, `components/nav/layout-switch.tsx` | testy jednostkowe, e2e „awaryjny wyłącznik” na jednym buildzie |
| Menu firmy i biura | EXTEND (te same pozycje, uprawnienia i moduły co w klasycznym) | `components/nav/workspace-v2.ts` | `tests/workspace-v2.test.ts`, [mapa tras](mapa-tras.md), e2e |
| Dolny pasek i „+ Skanuj” | EXTEND | `components/nav/mobile-bottom-nav.tsx` | e2e: jedno dotknięcie do dodawania dokumentu |
| „Dziś” firmy | EXTEND (te same liczby co „Do zrobienia dziś” i panel) | `components/today-v2/firm-today.tsx`, `lib/client/decisions.ts` | testy jednostkowe, e2e |
| „Dziś” biura | EXTEND (dane z „Mojego dnia”) | `components/today-v2/office-today.tsx`, `lib/moj-dzien/queue.ts` | testy jednostkowe, e2e |
| Personalizacja, raporty, przypięte skróty, pozostałe kafelki | KEEP | bez zmian, pod „Dziś” | e2e, zrzuty |
| Specyfikacja faktury biura (3D), „Sprint zerowy” (2), epiki 4–5 | poza tym zakresem | osobne wątki | – |

### Poprawki wspólne dla obu układów

- Filtr z linku (np. „po terminie”) ginął przy wejściu na listę faktur z innego ekranu (`lib/list-scroll.ts`).
- Faktury sprzedaży pobrane z KSeF nie miały na liście terminu płatności, więc zaległe nie były liczone jako „po
  terminie” (`app/api/invoicing/invoices/route.ts`).

## Wyniki sprawdzeń

Dane syntetyczne (`e2e/seed.mjs`): 30 klientów biura, 9 zaległych zakupów z KSeF, bez połączeń z urzędami i bankami.

| Warunek | Wynik |
| --- | --- |
| Pierwsze sprawy nad linią 650 px (1440×900) | tak, firma trzy sprawy, biuro pierwsza sprawa z kolejki (e2e) |
| Licznik otwiera te same pozycje | 9 zakupów po terminie → 9 pozycji; 9 z KSeF → 9 (e2e) |
| Strony kolejki bez uciętych liczników | 32 sprawy: 25 + 7 (e2e); 5, 20, 100 i 500 spraw (testy jednostkowe) |
| Powrót zachowuje filtry | tak, filtry i strona są w adresie (e2e) |
| Źródło z błędem | „Nie udało się potwierdzić: …”, bez zera i bez „nic nie czeka” (e2e) |
| Zmiana firmy A → B → A | brak danych poprzedniej firmy, „Wróć do: …” (e2e) |
| Szerokości 360, 390, 768, 1024, 1440, 1920 px | bez poziomego przewijania (e2e) |
| Powiększenie 200% (720×450) i ograniczony ruch | bez poziomego przewijania (zrzut) |
| Klasyczny → nowy → klasyczny | ta sama strona i dane (e2e) |

## Co zostaje

- Wspólny widok kilku firm jednego właściciela („grupa”) nie istnieje; „Dziś” zawsze dotyczy jednej, nazwanej firmy.
- Kontrast i czytnik ekranu nie były mierzone osobnym narzędziem.
- Napisy składane z liczbą i nazwą (np. treść sprawy) zostają po polsku w pozostałych językach.

## Wydanie krok po kroku

1. Migracje: komentarz workflow „Migracje bazy” pod scalonym PR ma status sukcesu (dla układu tylko 491).
2. Sprawdzenie po wdrożeniu: logowanie, „Dziś” firmy i biura, „+ Skanuj”, powrót do klasycznego układu.
3. Pilotaż: `/nimda/nowy-uklad` → „Pilotaż” → e-maile zaproszonych osób.
4. Włączenie dla wszystkich (`optin`, potem `on`) dopiero po akceptacji właściciela na podstawie wyniku pilotażu.
5. Awaria: „Wyłączone u wszystkich” (opis wyżej), w razie potrzeby poprzednie wdrożenie w Vercel.
