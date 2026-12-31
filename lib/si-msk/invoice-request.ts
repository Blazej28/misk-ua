/**
 * Prośba o wystawienie faktury napisana zwykłym tekstem (WhatsApp, czat MiSKa), np.
 * „Proszę o wystawienie faktury: GRUPA KDM …, kwota 190 251,74 zł netto, VAT 23%, termin 21 dni”.
 * Takiej wiadomości nie wolno obsłużyć regułą słów kluczowych (słowo „VAT” dawało odpowiedź o zaległym VAT),
 * tylko MiSKą z narzędziem utworz_szkic_faktury.
 */

/** Czy wiadomość prosi o wystawienie / przygotowanie faktury (a nie pyta o istniejące faktury). Tekst po normalizacji. */
export function isInvoiceRequest(normalized: string): boolean {
  const t = normalized.trim()
  if (!t) return false
  // pytania o istniejące faktury („ile faktur wystawiłem”, „czy wystawiłem fakturę dla X”) to nie prośba
  if (/^(ile|czy|kiedy|gdzie|jak|jaka|jakie|jaki|ktor\w*|pokaz|sprawdz|lista)\b/.test(t)) return false
  // te same pytania po ukraińsku („скільки рахунків…”, „чи виставив…”)
  if (/^(скільки|чи|коли|де|як|який|яка|які|покажи|перевір|список)(?=$|[\s,.?!])/.test(t)) return false
  // prośba po ukraińsku (także z nagrania głosowego): „виставити рахунок для …”, „підготуй рахунок на …”
  if (/(?:^|\s)(?:вистав|підготу|зроби|створи|сформу|оформи)\S*[^.?\n]{0,40}(?:рахун|інвойс|інвоис|фактур)/.test(t))
    return true
  return (
    /\b(wystaw\w*|przygotuj\w*|zrob\w*|utworz\w*|stworz\w*|wygeneruj\w*|potrzebuj\w*)\b[^.?\n]{0,40}\bfaktur/.test(t) ||
    /\bprosz\w* o\b[^.?\n]{0,25}\bfaktur/.test(t) ||
    /\bfaktur\w* (sprzedazy )?(dla|na) [^?\n]{2,}\d/.test(t)
  )
}
