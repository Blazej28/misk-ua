import type { ChaosDb } from './chaos-supabase'

/**
 * Funkcje bazy z migracji 487 dla bazy w pamięci – uproszczone, żeby testy „Przygotuj faktury” i cennika działały.
 * Prawdziwe funkcje (transakcja, blokady, równoległość) sprawdza tests/db/pakiety-zapis.test.ts.
 */
type Row = Record<string, unknown>

export function withPackageRpc(db: ChaosDb) {
  let n = 0
  db.defineRpc('misk_save_packages', a => {
    const from = String(a.p_valid_from)
    for (const p of a.p_packages as Row[]) {
      const price = { name: p.name, price_net: p.price_net, yearly_months: p.yearly_months }
      const last = db
        .rows('misk_package_prices')
        .filter(x => x.package_code === p.code)
        .sort((x, y) => String(x.valid_from).localeCompare(String(y.valid_from)))
        .pop()
      if (!last || Object.entries(price).some(([k, v]) => last[k] !== v)) {
        const newer = String(last?.valid_from ?? '')
        if (from < newer)
          throw new Error(`${p.name}: od ${newer.slice(5, 7)}.${newer.slice(0, 4)} jest już nowsza cena – wybierz`)
        if (last?.valid_from === from) Object.assign(last, price)
        else db.rows('misk_package_prices').push({ package_code: p.code, valid_from: from, ...price })
      }
      Object.assign(
        db.rows('misk_packages').find(x => x.code === p.code)!,
        p,
      )
    }
    return null
  })
  db.defineRpc('misk_set_company_package', a => {
    const row = a.p_row as Row
    const old = db.rows('misk_company_packages').find(x => x.company_id === row.company_id)
    if (old) Object.assign(old, row)
    else db.rows('misk_company_packages').push({ ...row })
    db.rows('misk_company_package_history').push({ company_id: row.company_id, change: a.p_change })
    return null
  })
  db.defineRpc('misk_create_package_invoice', a => {
    const m = a.p_marker as Row
    const same = (x: Row) => x.company_id === m.company_id && x.month === m.month
    db.tables.misk_package_invoices = db
      .rows('misk_package_invoices')
      .filter(x => !same(x) || (x.invoice_id && x.invoice_id !== a.p_replace))
    if (db.rows('misk_package_invoices').some(same)) return null
    const id = `szkic-${++n}`
    db.rows('sales_invoices').push({ id, ...(a.p_invoice as Row) })
    for (const i of a.p_items as Row[]) db.rows('sales_invoice_items').push({ ...i, invoice_id: id })
    db.rows('misk_package_invoices').push({ ...m, invoice_id: id })
    for (const l of a.p_lines as Row[]) db.rows('referral_invoice_lines').push({ ...l, invoice_id: id })
    return id
  })
  return db
}
