/**
 * Dokument, z którego użytkownik właśnie wyszedł, zmieniając firmę w nagłówku.
 * Po zmianie firmy bramka modułów na chwilę chowa stronę i montuje ją od nowa. Świeżo zamontowana karta nie pamiętała,
 * że to użytkownik zmienił firmę, i przy wolnym łączu przełączała go z powrotem na firmę dokumentu.
 */
let left: { path: string; companyId: string } | null = null

/**
 * Dokument jest otwarty i wybrana jest jego firma: od teraz inna firma w nagłówku to wybór użytkownika.
 * Zapisujemy to od razu, bo bramka modułów potrafi schować stronę w tej samej chwili, w której zmienia się firma,
 * i wtedy zamykana karta nie zdąży już powiedzieć, że użytkownik z niej wychodzi.
 */
export function openDocument(path: string, companyId: string) {
  left = { path, companyId }
}

export function leaveDocument(path: string, companyId: string) {
  left = { path, companyId }
}

/** Czy ten dokument (adres i firma) jest właśnie zamykany po zmianie firmy. */
export const isLeavingDocument = (path: string, companyId: string) =>
  left?.path === path && left.companyId === companyId

/** Wywołuje AppProvider po każdej zmianie adresu: ten sam dokument otwarty później z linku znów przełącza firmę. */
export function forgetLeftDocument(path: string | null) {
  if (left && left.path !== path) left = null
}
