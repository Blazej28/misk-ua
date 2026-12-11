/** Sprzedaż internetowa: widzą i pobierają osoby z uprawnieniem do wyciągów (właściciel, administrator, księgowa). */
export const SHOP_ACCESS = { permission: 'bank' } as const
/** Wystawianie faktur z zamówień i wskazywanie towaru w magazynie – uprawnienie do faktur. */
export const SHOP_INVOICE_ACCESS = { permission: 'invoices' } as const
