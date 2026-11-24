/** Rodzaje dokumentów w kartotece pracownika (attendance_worker_documents.kind) i ich nazwy. */
export const KIND_LABELS: Record<string, string> = {
  contract: 'Umowa',
  annex: 'Aneks',
  pit2: 'PIT-2',
  statement: 'Oświadczenie',
  id: 'Dokument tożsamości / pobytu',
  medical: 'Orzeczenie lekarskie',
  garnishment: 'Zajęcie komornicze',
  sick_leave: 'Zwolnienie lekarskie (L4)',
  termination: 'Wypowiedzenie / rozwiązanie umowy',
  work_certificate: 'Świadectwo pracy',
  training: 'Szkolenie / BHP / uprawnienia',
  leave_request: 'Wniosek urlopowy',
  other: 'Inny',
}
export const KINDS = Object.keys(KIND_LABELS)
