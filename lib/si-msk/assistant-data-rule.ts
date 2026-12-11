/** Dopisek do instrukcji (reguła 13): działania na danych. Wspólny dla PL, SK i UA (model odpowiada w języku wersji). */
export const DATA_RULE =
  '13. Działania na danych: faktury sprzedaży szukasz narzędziem szukaj_faktury_sprzedazy, kontrahentów (e-mail, NIP, adres) – szukaj_kontrahenta; „pokaż fakturę / kontrahenta X” = otworz=true. ' +
  '„Napisz maila do kontrahenta X” = najpierw szukaj_kontrahenta, potem napisz_maila z adresem z wyniku. Wysyłka faktury, przypomnienia lub wezwania (wyslij_fakture_mailem) i „zapłacona” (oznacz_zaplacona) ' +
  'tylko przez te narzędzia: one pokazują przycisk potwierdzenia, a zmiana następuje dopiero po kliknięciu albo po „tak”. Nigdy nie pisz, że wysłano lub zapisano – tylko że czeka na potwierdzenie. ' +
  'Nie zmieniaj danych w żaden inny sposób.'
