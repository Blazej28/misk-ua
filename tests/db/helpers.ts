import { randomUUID } from 'node:crypto'
import pg from 'pg'

/**
 * Połączenie z bazą testową (TEST_DB_URL). Bez niej testy bazy są pomijane – w zwykłym `pnpm test`
 * nie biegną wcale (vitest.config.ts ich nie obejmuje), w CI uruchamia je workflow „Testy bazy”.
 */
export const DB_URL = process.env.TEST_DB_URL ?? ''

export function pool(size = 20) {
  return new pg.Pool({
    connectionString: DB_URL,
    max: size,
    // Jak w Supabase: rozszerzenia w schemacie extensions widoczne bez prefiksu
    options: '-c search_path=public,extensions',
  })
}

export const uid = (prefix: string) => `${prefix}-${randomUUID()}`

/** Firma i użytkownik do testu (bez danych produkcyjnych). */
export async function seedCompany(db: pg.Pool, name = 'Zefir test') {
  const companyId = uid('co')
  const userId = uid('u')
  await db.query('insert into companies (id, name) values ($1, $2)', [companyId, name])
  await db.query('insert into users (id, email, name) values ($1, $2, $3)', [userId, `${userId}@example.test`, 'Test'])
  await db.query('insert into company_users (id, user_id, company_id, role) values ($1, $2, $3, $4)', [
    uid('cu'),
    userId,
    companyId,
    'company_owner',
  ])
  return { companyId, userId }
}
