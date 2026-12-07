# Baza MiSK Україна (Supabase „misk-ua”)

Nowa, pusta baza: wklej **`000-schemat-calosc.sql`** w Supabase → SQL Editor → Run (jeden raz). Plik zawiera strukturę z MiSK PL (jak `sql/sk/001-schemat.sql` w misk-sk), dostęp przez Data API, domyślną walutę UAH i kraj UA oraz wszystkie migracje z `scripts/` od 150 do 182 (w tym 161–163 przedpłaty i WZ, 168 duże pliki, 169–176, 177 przechowalnia opon, 182 onboarding) oraz 193 (szkice zdjęć opon). Działa w jednej transakcji.

Kolejne migracje UA uruchamiaj już osobno ze `scripts/` (numer wyższy niż 182).

Cofnięcie (tylko świeża baza, kasuje dane): `000-schemat-calosc-ROLLBACK.sql`.

Sprawdzone 7.12.2026 na czystym PostgreSQL 16 z atrapami Supabase: plik przechodzi, ROLLBACK i ponowne uruchomienie też (215 tabel).
