import { defineConfig } from 'vitest/config'
import fs from 'fs'
import path from 'path'

const NIE_TESTOWAC = ['tests/db/**', 'node_modules/**']

/**
 * Test, który może zostawić po sobie ślad (podmienione moduły, zmienne środowiskowe, zegar, obiekty globalne), dostaje
 * osobny proces. Pozostałe, same obliczenia i czytanie plików, dzielą proces – uruchomienie procesu i wczytanie
 * modułów trwało dłużej niż same testy. Podział robi się sam z treści pliku; w razie wątpliwości test dostaje osobny
 * proces. Ręcznie wymusza go komentarz „misk:osobny-proces” w pliku testu.
 */
const ZOSTAWIA_SLAD =
  /misk:osobny-proces|\bvi\.|\bvitest\.|process\.(env|chdir|on|exit)|globalThis|global\.|import\(|require\(|\b(before|after)(All|Each)\b|Object\.(assign|define\w+|setPrototypeOf)|\.prototype\b/

const tresc = (f: string) => fs.readFileSync(path.join(__dirname, f), 'utf8')

/** Ślad może zostawić też plik pomocniczy z tests/, z którego test korzysta. */
function zostawiaSlad(plik: string): boolean {
  const kod = tresc(plik)
  if (ZOSTAWIA_SLAD.test(kod)) return true
  return [...kod.matchAll(/from '(\.{1,2}\/[^']+)'/g)]
    .map(m => path.posix.join(path.posix.dirname(plik), `${m[1]}.ts`))
    .some(f => f.startsWith('tests/') && fs.existsSync(path.join(__dirname, f)) && zostawiaSlad(f))
}

const wspolne = fs
  .readdirSync(path.join(__dirname, 'tests'), { recursive: true, encoding: 'utf8' })
  .map(f => `tests/${f.split(path.sep).join('/')}`)
  .filter(f => f.endsWith('.test.ts') && !f.startsWith('tests/db/') && !zostawiaSlad(f))
  .sort()

export default defineConfig({
  resolve: { alias: { '@': path.resolve(__dirname, '.') } },
  test: {
    environment: 'node',
    env: { MISK_PWNED_CHECK: '0' },
    // Domyślnie vitest zostawia jeden rdzeń wolny, a maszyna GitHuba ma dwa – testy szły tam po jednym pliku naraz
    ...(process.env.CI ? { maxWorkers: '100%' } : {}),
    // Przy obu zajętych rdzeniach testy samych obliczeń (np. 6 mln zaokrągleń) nie mieszczą się w domyślnych 5 s
    testTimeout: 30_000,
    hookTimeout: 30_000,
    projects: [
      // Testy na prawdziwym Postgresie: osobno (pnpm test:db, workflow „Testy bazy”)
      {
        extends: true,
        test: { name: 'osobne', include: ['tests/**/*.test.ts'], exclude: [...NIE_TESTOWAC, ...wspolne] },
      },
      { extends: true, test: { name: 'wspolne', include: wspolne, exclude: NIE_TESTOWAC, isolate: false } },
    ],
  },
})
