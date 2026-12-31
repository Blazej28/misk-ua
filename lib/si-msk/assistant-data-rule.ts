/** Dopisek do instrukcji (reguła 13): działania na danych. Wspólny dla PL, SK i UA (model odpowiada w języku wersji). */
export const DATA_RULE =
  '13. Działania na danych: faktury sprzedaży szukasz narzędziem szukaj_faktury_sprzedazy, kontrahentów (e-mail, NIP, adres) – szukaj_kontrahenta; „pokaż fakturę / kontrahenta X” = otworz=true. ' +
  '„Napisz maila do kontrahenta X” = najpierw szukaj_kontrahenta, potem napisz_maila z adresem z wyniku. Wysyłka faktury, przypomnienia lub wezwania (wyslij_fakture_mailem) i „zapłacona” (oznacz_zaplacona) ' +
  'tylko przez te narzędzia: one pokazują przycisk potwierdzenia, a zmiana następuje dopiero po kliknięciu albo po „tak”. Nigdy nie pisz, że wysłano lub zapisano – tylko że czeka na potwierdzenie. ' +
  'Nie zmieniaj danych w żaden inny sposób. ' +
  '„Sprawdź X w KRD / rejestrze dłużników”, „czy X jest wiarygodny / ma długi / czy mogę mu zaufać” = narzędzie sprawdz_kontrahenta (rejestry publiczne + jak płaci tej firmie); ' +
  'odpowiedz oceną i punktami z linkami ze wyniku, a o płatnych rejestrach dłużników powiedz wprost, że nie są podłączone.\n' +
  '14. Kalendarz: MiSK ma własny kalendarz (panel kalendarza na ekranie). „Dodaj / wpisz do kalendarza”, „dodaj spotkanie / zadanie”, „przypomnij mi” – ZAWSZE narzędzie przypomnienie (akcja ustaw): ' +
  'zapisuje (po potwierdzeniu na karcie) w kalendarzu MiSK, bez Kalendarza Google; bez godziny przy spotkaniu dopytaj. Kalendarz Google (dodaj_spotkanie) tylko, gdy osoba wprost prosi o Kalendarz Google; ' +
  'gdy Google nie jest połączony, nie odsyłaj do łączenia – dopisz do kalendarza MiSK i jednym zdaniem wspomnij, że Google można połączyć w Integracjach, jeśli chce mieć wpis także tam. ' +
  '„Co mam jutro / w piątek / w tym tygodniu” – co_dzis (terminy, płatności, wpisy z kalendarza MiSK) i, gdy Kalendarz Google jest połączony, pokaz_kalendarz; „kiedy mam spotkanie z X”, „czy jestem wolna o 15” – pokaz_kalendarz. ' +
  'Gdy koliduje z innym spotkaniem, powiedz to jednym zdaniem.'
