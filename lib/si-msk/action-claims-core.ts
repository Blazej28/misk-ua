/**
 * Fałszywe potwierdzenia MiSKi: w rozmowie MiSKa niczego nie wysyła ani nie zapisuje –
 * zapis czeka na kliknięcie „Zapisz” / „Wyślij” (albo TAK na WhatsAppie), a narzędzia mówią to modelowi. Model może
 * jednak napisać „wysłałam fakturę”, „oznaczyłam jako zapłaconą”, „zapisałam”. Taką odpowiedź uzupełniamy kodem
 * (nie promptem) zdaniem, że nic jeszcze nie zostało wykonane. Plik czysty (bez bazy).
 */

// Czasowniki zmieniające dane albo wysyłające coś na zewnątrz, 1. osoba czasu przeszłego (MiSKa – „-łam”, też „-łem”)
const CLAIM =
  /(?<![\p{L}])(?<!nie )(?<!nic nie )(wysłał|przesłał|oznaczył|zapisał|zapłacił|opłacił|przelał|zaksięgował|wystawił|zmienił|dodał|wstrzymał|włączył|wyłączył|anulował|zgłosił|zarejestrował|usunęł|usunął|cofnęł|cofnął)(am|em)(?![\p{L}])/iu

/** Czy odpowiedź twierdzi, że MiSKa coś wysłała lub zapisała. */
export function claimsDoneAction(text: string): boolean {
  return CLAIM.test(text)
}

export const CLAIM_NOTES = {
  pending: {
    app: 'Uwaga: to jeszcze nie jest wykonane – zmiana czeka na Twoje potwierdzenie przyciskiem w okienku MiSKi.',
    whatsapp: 'Uwaga: to jeszcze nie jest wykonane – zmiana czeka na Twoje potwierdzenie (odpowiedz TAK).',
  },
  none: {
    app: 'Uwaga: w tej rozmowie MiSKa niczego nie wysłała ani nie zapisała. Zrób to na ekranie programu albo poproś jeszcze raz – pojawi się przycisk do potwierdzenia.',
    whatsapp:
      'Uwaga: w tej rozmowie MiSKa niczego nie wysłała ani nie zapisała. Zrób to w aplikacji albo poproś jeszcze raz – MiSKa zapyta o potwierdzenie.',
  },
} as const

/**
 * Odpowiedź z dopiskiem, gdy model twierdzi, że coś wykonał, a w tym pytaniu nic nie zostało wykonane.
 * `pending` – w tej odpowiedzi jest zapis czekający na potwierdzenie.
 */
export function withClaimNote(text: string, o: { pending: boolean; channel: 'app' | 'whatsapp' }): string {
  if (!claimsDoneAction(text)) return text
  const note = CLAIM_NOTES[o.pending ? 'pending' : 'none'][o.channel]
  return text.includes(note) ? text : `${text}\n\n${note}`
}

/** Czy wśród wyników narzędzi jest zapis czekający na potwierdzenie (guardWriteTools, wyslij_fakture_mailem…). */
export function hasPendingConfirmation(steps: readonly unknown[] | undefined): boolean {
  return (steps ?? []).some(s =>
    ((s as { toolResults?: readonly unknown[] })?.toolResults ?? []).some(r =>
      /czeka_na_potwierdzenie|czeka w czacie|czeka na potwierdzenie/i.test(
        JSON.stringify((r as { output?: unknown })?.output ?? ''),
      ),
    ),
  )
}
