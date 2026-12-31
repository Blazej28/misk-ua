import { after } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { syncCompanyInvoices, NO_PERMISSION_MESSAGE } from '@/lib/ksef/sync-company'
import { downloadCredentials } from '@/lib/ksef/credentials'
import { NO_CONNECTION_MESSAGE, platformCertEnabled } from '@/lib/ksef/ksef-client'
import { checkCompanyIfClosed } from '@/lib/closing/check'
import { startCronJob } from '@/lib/cron/self-call'
import { startXmlFetch } from '@/lib/ksef/xml-runs'
import { APP_URL } from '@/lib/si-msk/scope'
import { ksefFetchReply } from '@/lib/si-msk/commands-core'

/**
 * Polecenie „pobierz faktury z KSeF” od MiSKi (czat w aplikacji i WhatsApp): to samo co przycisk
 * „Pobierz ostatnie” na ekranie KSeF – od ostatnio pobranej faktury do teraz, sprzedaż i zakupy.
 * Zwraca gotową odpowiedź dla użytkownika.
 */
export async function fetchKsefForMiska(opts: {
  companyId: string
  userId: string
  timeBudgetMs?: number
}): Promise<string> {
  const supabase = createServiceRoleClient()
  const { companyId } = opts
  if (!platformCertEnabled()) {
    const creds = await downloadCredentials(companyId, supabase).catch(() => null)
    if (creds && creds.length === 0) return `${NO_CONNECTION_MESSAGE}\n${APP_URL}/integrations/ksef`
  }
  const r = await syncCompanyInvoices(supabase, companyId, {
    trigger: 'manual',
    userId: opts.userId,
    mode: 'recent',
    subjects: 'both',
    timeBudgetMs: opts.timeBudgetMs ?? 40_000,
  })
  if (r.created > 0) {
    // jak po „Pobierz ostatnie”: zamknięcie miesiąca, kategorie AI i treść (pozycje) faktur w tle
    later(() => checkCompanyIfClosed(companyId))
    const secret = process.env.CRON_SECRET
    if (secret)
      later(() => startCronJob(`/api/cron/invoice-categories?company_id=${encodeURIComponent(companyId)}`, secret))
    later(() => startXmlFetch('sync'))
  }
  return ksefFetchReply(r, {
    appUrl: APP_URL,
    noConnection: NO_CONNECTION_MESSAGE,
    noPermission: NO_PERMISSION_MESSAGE,
  })
}

/** Praca po odpowiedzi; poza kontekstem żądania (np. w tle WhatsApp) – od razu, bez czekania na wynik. */
function later(fn: () => Promise<unknown>) {
  const run = () =>
    fn()
      .then(() => undefined)
      .catch(e => console.error('[ksef/miska]', (e as Error).message))
  try {
    after(run)
  } catch {
    void run()
  }
}
