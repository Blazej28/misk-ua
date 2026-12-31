/**
 * Ochrona eksportów CSV przed formułami arkusza („CSV injection”): tekst z zewnątrz (nazwa kontrahenta z KSeF,
 * tytuł przelewu, przetarg) zaczynający się od =, @, + albo - Excel potraktowałby jak formułę.
 * Taki tekst dostaje na początku apostrof. Liczby (także ujemne „-12,50”) zostają bez zmian.
 */
export function noFormula(value: string): string {
  if (/^[=@\t\r]/.test(value)) return `'${value}`
  if (/^[+-]/.test(value) && !/^[+-][\d\s.,]*$/.test(value)) return `'${value}`
  return value
}
