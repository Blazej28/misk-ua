/**
 * „Cofnij” dla jednego kliknięcia: przeglądarka nadaje zapisowi numer operacji (nagłówek x-misk-op), a historia działań
 * zapisuje pod nim wszystkie zmiany z tego żądania. undoOp cofa dokładnie tę operację, bez szukania jej na liście.
 */
export const newOp = () => `ui:${crypto.randomUUID()}`

export async function undoOp(companyId: string, op: string): Promise<void> {
  const r = await fetch('/api/cofnij', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ company_id: companyId, ops: [op] }),
  })
  const j = (await r.json().catch(() => ({}))) as { error?: string; count?: number }
  if (!r.ok) throw new Error(j.error || 'spróbuj ponownie')
  if (!j.count) throw new Error('ta zmiana jest już cofnięta')
}
