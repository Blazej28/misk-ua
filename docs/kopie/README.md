# Kopie zapasowe i odtwarzanie (sejf MiSK)

- Projekt sejfu (architektura, model zagrożeń, macierz uprawnień, runbooki odtwarzania R1–R7, kryteria odbioru) i kod workera kopii są w osobnym, prywatnym repozytorium `misk-sejf` z innym zakresem dostępu niż produkcja (zasada 4 poniżej). Udostępniamy je audytorowi na prośbę.
- [`../../tools/kopie/test-syntetyczny.sh`](../../tools/kopie/test-syntetyczny.sh) – test potoku kopii na wymyślonych danych (workflow „Test kopii”).

Zasady, których nie wolno łamać przy zmianach:

1. Produkcja (aplikacja, crony, MiSKa, asystenci AI z narzędziami Supabase/Vercel) **nie dostaje żadnych poświadczeń do sejfu**. Dane płyną w modelu pull: worker w sejfie czyta produkcję rolą tylko do odczytu.
2. Kopie są szyfrowane przed wysłaniem (age) do kluczy odzyskiwania trzymanych offline przez dwie osoby. Sekrety (zmienne Vercel) idą osobną, zaszyfrowaną paczką – nigdy w dumpie bazy, logach, repo ani w czacie z AI.
3. Odtwarzamy zawsze do nowego, izolowanego środowiska z wyłączonymi cronami i wysyłkami (KSeF, e-mail, SMS, WhatsApp, przelewy, ZUS/JPK). Przełączenie produkcji wyłącznie decyzją człowieka.
4. Kod workera i infrastruktury sejfu jest w osobnym repozytorium z innym właścicielem niż produkcja.

Wariant wybrany przez właściciela 17.12.2026: „Rekomendowany” (ok. 13 USD/mies.).

Zmiany po decyzjach właściciela (17.12.2026):

- **Dostawcy wyłącznie europejscy:** główny sejf Hetzner Object Storage (Niemcy/Finlandia), druga niezmienna kopia i zadanie kopii w Scaleway (Francja/Holandia) – zamiast AWS z projektu. Szyfrowanie po stronie MiSK (age) bez zmian; zamiast AWS KMS – tylko klucze age offline.
- **Retencja najwyżej 90 dni** (umowa powierzenia § 9: „kopie zapasowe są nadpisywane w zwykłym cyklu, nie dłuższym niż 90 dni”): 7 dni co 6 h, 30 dni dziennych, 12 tygodniowych. Kopie miesięczne na 12 miesięcy wymagałyby zmiany umowy powierzenia (decyzja właściciela i prawnika).
- **Klucze:** 2FA w aplikacji na telefonie albo passkey zamiast kluczy sprzętowych; klucze odzyskiwania age wydrukowane w dwóch kopertach u dwóch osób.
- Dostawców dopisano do `PRIVACY_PROCESSORS` 17.12.2026. Właściciel 17.12.2026: MiSK nie ma jeszcze klientów, więc 14-dniowe wyprzedzenie z umowy powierzenia § 5 nie wstrzymuje startu kopii; po pozyskaniu klientów każda zmiana dostawcy sejfu idzie z 14-dniowym wyprzedzeniem.
