import { createServiceRoleClient } from '@/lib/supabase/server'
import { normalizeText } from './router'
import { answerForWorker, postingsOfWorkers, workersByPhone } from '@/lib/hr/posting/self'
import { POSTING_QUESTION } from '@/lib/hr/posting/posting-texts'

/**
 * Pracownik BEZ konta w aplikacji pyta na WhatsAppie o swój wyjazd: „gdzie moje A1?”, „do kiedy mam A1?”.
 * Numer musi być w kartotece pracownika (Kadry → Listy obecności → Pracownicy → telefon).
 * Odpowiadamy tylko o jego własnych delegowaniach; inne pytania z nieznanego numeru idą dotychczasową drogą.
 * Plik identyczny w PL, SK i UA.
 */
export async function postedWorkerReply(phone: string, text: string): Promise<string | null> {
  if (!text.trim() || !POSTING_QUESTION.test(normalizeText(text))) return null
  const supabase = createServiceRoleClient()
  const workers = await workersByPhone(supabase, phone)
  if (!workers.length) return null
  const companyIds = [...new Set(workers.map(w => w.company_id))]
  const { data: companies } = await supabase.from('companies').select('id, name, deleted_at').in('id', companyIds)
  const parts: string[] = []
  for (const c of companies ?? []) {
    if (c.deleted_at) continue
    const ids = workers.filter(w => w.company_id === c.id).map(w => w.id)
    const list = await postingsOfWorkers(supabase, ids)
    // przy kilku firmach pomijamy te, w których nie ma wyjazdu
    if (!list.length && companyIds.length > 1) continue
    parts.push(answerForWorker(list as never, c.name as string))
  }
  return parts.length ? parts.join('\n\n') : null
}
