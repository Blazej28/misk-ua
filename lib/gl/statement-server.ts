import { createServiceRoleClient } from '@/lib/supabase/server'
import { isMissingTable } from '@/lib/db-missing'
import { cleanKrs, type KrsData } from './krs-package'
import { cleanPrevious, type PreviousYear } from './previous-year'
import { cleanStatement, type StatementForm } from './statement-notes'

/** Dane sprawozdania rocznego wpisane przez księgową (tabela gl_statement_data, migracja 511). */
export interface StatementData {
  ready: boolean
  statement: StatementForm | null
  previous: PreviousYear | null
  krs: KrsData
}

export async function loadStatementData(companyId: string, year: number): Promise<StatementData> {
  const { data, error } = await createServiceRoleClient()
    .from('gl_statement_data')
    .select('statement, previous, krs')
    .eq('company_id', companyId)
    .eq('year', year)
    .maybeSingle()
  if (error && !isMissingTable(error)) throw new Error(error.message)
  return {
    ready: !error,
    statement: data?.statement ? cleanStatement(data.statement) : null,
    previous: data?.previous ? cleanPrevious(data.previous) : null,
    krs: cleanKrs(data?.krs),
  }
}
