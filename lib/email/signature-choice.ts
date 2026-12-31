/**
 * Stopka wybrana na start w oknie pisania: zawsze własna osoby, która pisze (także ze wspólnej skrzynki biura).
 * Przeglądarka pamięta tylko „bez stopki” ('none') i podpis tekstowy ze skrzynki ('box'). Stopka innej osoby
 * (może ją wybrać Właściciel albo Administrator) działa dla jednej wiadomości i nie zostaje na następne.
 */
export function initialSignature(saved: string | null, myId: string | null, hasBox = false): string {
  if (saved === 'none' || (saved === 'box' && hasBox)) return saved
  return myId ?? (hasBox ? 'box' : 'none')
}

/** Czy wybór stopki zapamiętać na następne wiadomości (cudzej nie; własna = powrót do domyślnej). */
export const rememberSignature = (choice: string, myId: string | null) =>
  choice === 'none' || choice === 'box' || choice === myId
