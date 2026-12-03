/**
 * Tekst i zdjęcie wysłane razem przychodzą na WhatsAppie jako dwie osobne wiadomości (tekst zwykle sekundy wcześniej).
 * Gdy tekst mówi o zdjęciu / pliku („wystaw fakturę na podstawie tego zdjęcia”), MiSKA czeka chwilę na plik
 * i nie odpowiada „nie widzę zdjęcia”, jeśli plik doszedł – obsługuje go wtedy zwykła ścieżka zdjęć.
 */
const ATTACHMENT_RE = /\b(zdj[eę]ci|zdj[eę]ć|fot(o|k|ce|ki|ka)|skan|za[łl][aą]cz|plik|pdf|screen|zrzut)/i

export function mentionsAttachment(text: string): boolean {
  return ATTACHMENT_RE.test(text)
}

/** Ile czekać na plik wysłany zaraz po tekście (ms). */
export const ATTACHMENT_WAIT_MS = 7000
