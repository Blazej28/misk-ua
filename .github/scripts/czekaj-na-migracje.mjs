/**
 * Po zbudowaniu produkcji: czekaj, aż migracje z tego wdrożenia będą w bazie (audyt 20.12.2026, AR5-02 i AR5-N05).
 *
 * Vercel wdraża kod równolegle z workflow „Migracje bazy”. Bez tego kroku nowy kod mógł ruszyć na starej bazie,
 * a po nieudanej migracji zostać na niej na stałe. Teraz: migracja jeszcze trwa → czekamy, migracja padła albo nie
 * ruszyła w LIMIT_MS → build kończy się błędem i na stronie zostaje poprzednia, działająca wersja.
 *
 * Działa tylko w produkcyjnym buildzie Vercela. Brak dostępu do bazy z builda nie blokuje wdrożenia (ostrzeżenie).
 */
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/** Starsze pliki były uruchamiane przed wprowadzeniem tego kroku. */
export const FROM_NUMBER = 285
const LIMIT_MS = 8 * 60_000
const EVERY_MS = 10_000

/** Migracje, które mają być w bazie: NNN-nazwa.sql od FROM_NUMBER, bez cofających i bez oznaczonych „-- misk:recznie”. */
export function expectedMigrations(files, read) {
  return files
    .filter(f => /^\d{3}-.*\.sql$/.test(f) && !/-rollback\.sql$/i.test(f) && Number(f.slice(0, 3)) >= FROM_NUMBER)
    .filter(f => !/^\s*--\s*misk:recznie/im.test(read(f)))
    .sort()
}

/** Czeka, aż `applied()` zwróci wszystkie `files`. Wynik: 'ok', 'brak-dostepu' albo lista brakujących plików. */
export async function waitForMigrations(
  files,
  applied,
  { limitMs = LIMIT_MS, everyMs = EVERY_MS, now = Date.now } = {},
) {
  const until = now() + limitMs
  let everRead = false
  for (;;) {
    const have = await applied().catch(() => null)
    if (have) everRead = true
    const missing = have ? files.filter(f => !have.includes(f)) : files
    if (have && !missing.length) return 'ok'
    if (now() >= until) return everRead ? missing : 'brak-dostepu'
    if (have) console.log(`[migracje] czekam na: ${missing.join(', ')}`)
    await new Promise(r => setTimeout(r, everyMs))
  }
}

async function main() {
  if (process.env.VERCEL_ENV !== 'production') return
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || '').replace(/\/$/, '')
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) return console.warn('[migracje] brak dostępu do bazy w buildzie – pomijam sprawdzenie')
  const dir = fileURLToPath(new URL('../../scripts/', import.meta.url))
  const files = expectedMigrations(readdirSync(dir), f => readFileSync(dir + f, 'utf8'))
  if (!files.length) return
  const applied = async () => {
    const res = await fetch(
      `${url}/rest/v1/misk_applied_migrations?select=filename&filename=gte.${FROM_NUMBER}&limit=1000`,
      {
        headers: { apikey: key, ...(key.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}) },
        signal: AbortSignal.timeout(10_000),
      },
    )
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return (await res.json()).map(r => r.filename)
  }
  // Bez ani jednego udanego odczytu po minucie nie ma sensu czekać dłużej – baza niedostępna z builda
  const first = await waitForMigrations([], applied, { limitMs: 60_000 })
  if (first !== 'ok') return console.warn('[migracje] nie mogę odczytać listy migracji – pomijam sprawdzenie')
  const r = await waitForMigrations(files, applied)
  if (r === 'ok') return console.log(`[migracje] baza aktualna (${files.at(-1)})`)
  if (r === 'brak-dostepu') return console.warn('[migracje] nie mogę odczytać listy migracji – pomijam sprawdzenie')
  console.error(
    `[migracje] W bazie brakuje: ${r.join(', ')}. Wdrożenie zatrzymane, działa poprzednia wersja. ` +
      'Sprawdź GitHub → Actions → „Migracje bazy”, a po naprawie uruchom wdrożenie ponownie (Redeploy).',
  )
  process.exit(1)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main()
