/**
 * Tekst do pliku XML (KSeF FA(3), JPK, e-Deklaracje, KEDU): znaki specjalne jako encje i bez znaków niedozwolonych
 * w XML 1.0 (§2.2: dozwolone #x9, #xA, #xD, #x20–#xD7FF, #xE000–#xFFFD, #x10000–#x10FFFF).
 * Znak sterujący w nazwie pozycji albo kontrahenta (miękki enter z Worda U+000B, U+0001 z PDF) robił plik
 * niepoprawnym i KSeF / bramka MF odrzucały cały dokument (test FUZ).
 */

// Znaki sterujące C0 (poza tab, LF, CR) → spacja; samotne połówki par zastępczych, U+FFFE/U+FFFF → usunięte
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g
const INVALID = /[\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g

/** Sam tekst bez znaków niedozwolonych w XML 1.0 (bez zamiany &, <, >). */
export function xmlSafeText(v: unknown): string {
  return String(v ?? '')
    .replace(CONTROL, ' ')
    .replace(INVALID, '')
}

/** Tekst elementu lub atrybutu XML: bez znaków niedozwolonych, z encjami &amp; &lt; &gt; &quot;. */
export function xmlEscape(v: unknown): string {
  return xmlSafeText(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}
