import { defineConfig } from 'vitest/config'
import path from 'path'

/**
 * Testy na prawdziwym Postgresie z kopią schematu (przegląd architektury, etap 2.7):
 * numeracja, limity, idempotencja, izolacja firm. Baza: TEST_DB_URL (pusta baza po .github/scripts/baza-testowa.sh).
 * Lokalnie: TEST_DB_URL=postgresql://… pnpm test:db
 */
export default defineConfig({
  resolve: { alias: { '@': path.resolve(__dirname, '.') } },
  test: {
    environment: 'node',
    include: ['tests/db/**/*.test.ts'],
    // Jedna baza dla wszystkich plików: po kolei, żeby testy nie mieszały sobie danych
    fileParallelism: false,
    testTimeout: 30_000,
  },
})
