/**
 * Tryb odtworzenia z kopii (projekt sejfu w prywatnym repo misk-sejf: docs/projekt-sejfu.md, rozdz. 8): środowisko postawione z kopii zapasowej nie może
 * niczego wysłać na zewnątrz, dopóki człowiek nie uzgodni stanu operacji (KSeF, bank, e-mail, WhatsApp, SMS, push,
 * JPK/e-Deklaracje) – inaczej klienci dostaliby podwójne faktury, przypomnienia i wiadomości.
 *
 * Włączenie: zmienna `MISK_TRYB_ODTWORZENIA=1` w Vercel (środowisko odtworzone). Na produkcji jej nie ma.
 * Skutek: crony odpowiadają 503 i nic nie robią, a wszystkie wysyłki i zmiany u dostawców (kurierzy, poczta Microsoft,
 * bank, kalendarz Google, uprawnienia KSeF, odświeżanie tokenu Allegro) zwracają błąd RECOVERY_BLOCKED_MESSAGE.
 */
export const RECOVERY_BLOCKED_MESSAGE =
  'Tryb odtworzenia z kopii zapasowej: wysyłki i zadania automatyczne są wyłączone do czasu uzgodnienia stanu.'

export function isRecoveryMode(): boolean {
  const v = (process.env.MISK_TRYB_ODTWORZENIA ?? '').trim().toLowerCase()
  return v === '1' || v === 'true' || v === 'tak'
}

/**
 * Żądanie, które coś zmienia u zewnętrznego dostawcy (kurier, poczta Microsoft, bank, kalendarz, uprawnienia KSeF):
 * w trybie odtworzenia przerwane w jednym miejscu, na kliencie HTTP. Odczyty (GET) działają, bo z nich uzgadnia się stan.
 */
export function assertNoRecoveryWrite(method: string | undefined = 'GET'): void {
  if (method.toUpperCase() !== 'GET' && isRecoveryMode()) throw new Error(RECOVERY_BLOCKED_MESSAGE)
}

/** Wywołania KSeF, które coś zmieniają: sesje wysyłki, tokeny, nadawanie i odbieranie uprawnień (nie logowanie i zapytania). */
export function isKsefWrite(method: string | undefined, url: string | undefined): boolean {
  if ((method ?? 'get').toLowerCase() === 'get') return false
  const path = (url ?? '').split('?')[0]
  return (
    /\/(sessions\/(online|batch)|tokens|certificates|permissions)(\/|$)/.test(path) &&
    !/\/(query|limits)(\/|$)/.test(path)
  )
}
