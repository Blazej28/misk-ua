/**
 * Wydajność: klient Supabase w przeglądarce (~200 KB JS) jest potrzebny tylko przy wysyłce dużego pliku.
 * Ładujemy go dopiero wtedy, zamiast z każdą stroną, która ma przycisk wysyłki.
 */
export async function browserSupabase() {
  const { createClient } = await import('./client')
  return createClient()
}
