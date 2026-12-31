# Polityka treści (CSP) – wdrażanie etapami

Stan na 23.12.2026. Nagłówki ustawia `next.config.mjs` (strony bez `/api`). Zablokowania trafiają do
`/api/security/csp-report` i do logów Vercel (`[csp-report]`).

| Etap | Co wymuszamy | Warunek przejścia | Stan |
|---|---|---|---|
| 0 | `object-src 'none'; base-uri 'self'; frame-ancestors 'self'` | – | wymuszone |
| 1 | `+ form-action 'self'` | brak raportów `form-action` | wymuszone od 16.12.2026 |
| 2 | `connect-src`, `manifest-src`, `worker-src` | brak raportów tych dyrektyw na domenach produkcyjnych | wymuszone od 23.12.2026 (zgoda właściciela) |
| 3 | `script-src` z listą domen (nadal `'unsafe-inline'`) | brak raportów `script-src` | wymuszone od 23.12.2026 (zgoda właściciela) |
| 4 | `script-src` z nonce zamiast `'unsafe-inline'` | nonce w `proxy.ts` + layout, testy e2e | do zaplanowania |

## Co pokazują raporty (próbka z 7 dni, 16.12.2026)

- `connect-src` blokuje `https://www.misk.work/login`, `/register`, `/demo`, `/welcome` z `/dla-biur` i `/dla-firm` –
  to prefetch linków; adres jest z tej samej domeny, więc najpewniej po drodze jest przekierowanie na inną domenę
  (np. stara domena albo `misk.work` bez `www`). Przed etapem 2 trzeba to sprawdzić i dopisać domenę albo usunąć
  przekierowanie.
- `connect-src` blokuje `https://www.misk.work/offline` z `sw.js` (service worker) – sprawdzić nagłówki `sw.js`
  i przekierowania `/offline`.
- `manifest-src` na adresach podglądów `*.vercel.app` – manifest za ochroną Vercel; nie dotyczy domeny produkcyjnej,
  ale warto dodać `manifest-src 'self'` jawnie.

## Aktualizacja 18.12.2026

- Logi `csp-report` z 15–18.12.2026: **zero raportów `script-src`**, tylko `connect-src` (powyższe prefetch-e i `/offline`
  z `sw.js`) i `manifest-src` na adresach `*.vercel.app`.
- Przyczyna `connect-src` potwierdzona w kodzie: na misk.work wszystko poza stroną główną, `/dla-biur`, `/dla-firm`,
  `/funkcje…`, `/polecaj` przekierowuje (`next.config.mjs` → `redirects`) na `https://mojasuperksiegowa.pl/...`.
  Dopisane `https://mojasuperksiegowa.pl` i `https://www.mojasuperksiegowa.pl` do `connect-src` oraz `manifest-src 'self'`.
- Od 18.12.2026 liczymy 14 dni bez raportów (etap 2 i 3) – najwcześniej 1.01.2027 można przenieść `connect-src`,
  `manifest-src`, `worker-src` i `script-src` do nagłówka wymuszającego.

## Przegląd 19.12.2026

- Logi `csp-report` 15.12–19.12 (produkcja i podglądy): **zero raportów `script-src`** od początku trybu raportu.
- Ostatni raport w ogóle: 18.12.2026 05:48 UTC (`connect-src` `/offline` z `sw.js` – przekierowanie na
  mojasuperksiegowa.pl). Od poprawki z 18.12 09:49 UTC (PR #424) – zero raportów przy normalnym ruchu.
- W kodzie przeglądarki brak połączeń do obcych domen (fetch, WebSocket, iframe, script) poza listą w `connect-src`.
- Pozostaje tylko `manifest-src` na adresach podglądów `*.vercel.app` (manifest za ochroną Vercel) – nie dotyczy
  domen produkcyjnych.
- Wymuszenie przygotowane w PR #457, bez włączania.

## Włączenie 23.12.2026

Przegląd przed włączeniem wykazał, że polityka z 19.12 zepsułaby działające funkcje. Dopisane:

- `connect-src data: blob:` – „Pobierz PDF” (`lib/invoicing/element-pdf.ts`) czyta obraz kartki przez `fetch(data:…)`,
- `frame-src https://maps.google.com https://www.google.com` – mapa budowy w projekcie (raporty `frame-src` z 21–22.12),
- `frame-src https://*.supabase.co` – podgląd podpisanego protokołu PDF: trasa pliku przekierowuje na podpisany adres.

Raporty `script-src` z `blocked: 'eval'` (od 20.12) to próba biblioteki zod, czy może użyć `new Function`. Błąd jest
złapany i zod działa wolniejszą ścieżką, więc `'unsafe-eval'` nie jest potrzebne. Te wpisy w logach można pominąć.

Pilnuje tego `e2e/csp.spec.ts`. Nowa ramka, skrypt albo połączenie przeglądarki z obcą domeną wymaga wpisu w `CSP`.
Wycofanie: cofnięcie PR albo w Vercel „Rollback” do poprzedniego wdrożenia.

## Jak przejść do kolejnego etapu

1. Vercel → projekt misk-pl → Logs → szukaj `csp-report` i dyrektywy z etapu (np. `script-src`) za 14 dni.
2. Brak wpisów (poza adresami `*.vercel.app`) → dopisz zmianę w stałej `CSP` (nagłówek
   `Content-Security-Policy` w `next.config.mjs`) i dopisz ją do `tests/bezp-csp-etap1.test.ts`.
3. Po wdrożeniu przez dobę patrz w logi i błędy przeglądarki (formularze, czat MiSKi, płatności, podgląd PDF).
