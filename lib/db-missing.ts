/** Brak tabeli w bazie (skrypt SQL jeszcze nieuruchomiony). */
export function isMissingTable(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false
  return err.code === '42P01' || err.code === 'PGRST205' || /does not exist|Could not find the table/i.test(err.message ?? '')
}
