import { isMissingFunction } from '@/lib/db-missing'
import { createServiceRoleClient } from './server'

type Db = Pick<ReturnType<typeof createServiceRoleClient>, 'rpc'>
type RpcError = { message: string; code?: string }
export type TxResult<T> =
  { missing: true; data?: undefined; error: null } | { missing?: false; data: T; error: RpcError | null }

/**
 * Funkcja bazy, która robi całą operację w jednej transakcji (migracja 540). `missing` = funkcji jeszcze nie ma,
 * bo kod wszedł na produkcję przed migracją: nic nie zapisano i wołający idzie dotychczasową drogą krok po kroku.
 */
export async function txRpc<T>(
  name: string,
  args: Record<string, unknown>,
  db: Db = createServiceRoleClient(),
): Promise<TxResult<T>> {
  const { data, error } = await db.rpc(name, args)
  if (isMissingFunction(error)) return { missing: true, error: null }
  return { data: data as T, error }
}
