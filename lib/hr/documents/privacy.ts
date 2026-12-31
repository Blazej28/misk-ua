/**
 * Minimalizacja danych medycznych w dokumentacji pracownika (RODO art. 9, art. 22¹ KP i odpowiedniki SK/UA).
 * Z orzeczeń lekarskich i badań zapisujemy tylko to, co potrzebne pracodawcy: rodzaj, numer, datę wydania
 * i termin ważności. Nie zapisujemy streszczeń AI, rozpoznań, wyników ani kodów chorób.
 */
export const MEDICAL_KINDS = ['medical', 'height_work', 'psychotech', 'sanitary']
export const isMedicalKind = (k: string | null | undefined) => !!k && MEDICAL_KINDS.includes(k)

/** Kody ICD-10 (np. J06, M54.5) i dopiski typu „rozpoznanie: …”, „diagnoza: …”. */
const ICD = /\b[A-TV-Z]\d{2}(?:\.\d{1,2})?\b/g
const DIAG =
  /(rozpoznani[ea]|diagnoz[aey]|choroba|schorzeni[ea]|wynik[iy]? badań|diagnóza|ochorenie|výsledky vyšetrenia|діагноз|захворювання|результати обстеження)\s*[:\-–][^.;\n]*/gi

export function stripDiagnosis(text: string | null | undefined): string | null {
  if (!text) return null
  const out = text
    .replace(DIAG, '')
    .replace(ICD, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([.,;])/g, '$1')
    .trim()
  return out || null
}

/**
 * Czyści odczyt AI przed zapisem: przy badaniach bez streszczenia i listy kroków (to tylko ważność),
 * przy zwolnieniu lekarskim bez kodów chorób i rozpoznań.
 */
export function sanitizeReading<T extends { summary: string | null; actions: string[] }>(kind: string, r: T): T {
  if (isMedicalKind(kind)) return { ...r, summary: null, actions: [] }
  if (kind === 'sick_leave')
    return {
      ...r,
      summary: stripDiagnosis(r.summary),
      actions: r.actions.map(a => stripDiagnosis(a)).filter((a): a is string => !!a),
    }
  return r
}

/** Propozycja AI zapisywana do zatwierdzenia: tylko rodzaj, nazwa, numer i daty. */
export function proposalOf(r: {
  doc_kind: string
  title: string | null
  doc_number: string | null
  issued_on: string | null
  valid_until: string | null
}) {
  return {
    kind: r.doc_kind,
    title: r.title,
    doc_number: r.doc_number,
    issued_on: r.issued_on,
    valid_until: r.valid_until,
  }
}
