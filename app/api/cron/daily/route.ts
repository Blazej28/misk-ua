import { isPlOnlyPath } from '@/lib/country/ua/pl-only'
import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { startCronJob } from '@/lib/cron/self-call'
import { runPaymentReminders } from '@/lib/invoicing/reminders'
import { runRetentionReminders } from '@/lib/invoicing/retention-reminders'
import { runRecurringInvoices } from '@/lib/invoicing/recurring'
import { syncReferralCommissions } from '@/lib/referral-program/server'
import { syncOfficeCommissions } from '@/lib/office-commission/server'
import { scanOutsideAccountingInvoices } from '@/lib/office-commission/outside-server'
import { runPurchaseDueReminders } from '@/lib/invoicing/purchase-due'
import { runWzReminders } from '@/lib/purchases/wz-server'
import { runPaidOnSpotBackfill } from '@/lib/invoicing/paid-on-spot'
import { settleAllPrepaid } from '@/lib/bank/prepaid'
import { promotePendingPhotoPurchases } from '@/lib/documents/photo-purchase'
import {
  runContractReminders,
  runDocumentExpiryReminders,
  runLegalReminders,
  runMedicalReminders,
  runMissingDocumentsDigest,
  runSignatureReminders,
} from '@/lib/hr/attendance/reminders'
import { checkClosedMonths } from '@/lib/closing/check'
import { runPostingReminders } from '@/lib/hr/posting/reminders'
import { runVehicleReminders } from '@/lib/vehicles/reminders'
import { runModuleReminders } from '@/lib/modules/reminders'
import { runAddonTrials } from '@/lib/modules/addons-server'
import { setCompanyModules } from '@/lib/modules/server'
import { runLeaseJobs } from '@/lib/leases/server'
import { cleanupStaleDemoCompanies } from '@/lib/demo/server'
import { cleanupGuestDemoUsers } from '@/lib/demo/guest'
import { runDocumentsReminders, runTaxReminders } from '@/lib/office/reminders'
import { purgeExpiredVoice } from '@/lib/voice/store'
import { purgeOldUserErrors } from '@/lib/errors/retention'
import { purgeStagedUploads } from '@/lib/storage/upload-staging'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { cronAuthorized } from '@/lib/security/cron-auth'
import { runCompanyVerificationSweep } from '@/lib/company-verify/server'
import { safeErrorText } from '@/lib/security/safe-error'
import { runObligationAlerts } from '@/lib/compliance/alerts-server'
import { ensureKsefExchangeRates } from '@/lib/ksef/exchange-rates'
import { withCronRun } from '@/lib/cron/run'

/**
 * GET /api/cron/daily — codzienne zadania fakturowania (Vercel Cron, vercel.json):
 * faktury cykliczne, przypomnienia o płatności, o zwrocie kaucji (polisy: osobno /api/cron/polisy)
 * i dzienne zestawienie faktur zakupowych do zapłaty (7 dni przed terminem i po terminie),
 * a także przypomnienia o kończących się umowach zlecenia (Kadry, 30 i 7 dni przed)
 * i o umowach czekających na podpis lub skan (co 7 dni, też WhatsApp)
 * oraz o przeglądach i wymianie oleju aut (Pojazdy), a także o końcu umów leasingu (Leasingi) z dopasowaniem faktur leasingowych do umów.
 * Zadania są w czterech częściach, każda z własnym limitem czasu (wcześniej wszystkie dzieliły 50 s i ostatnie
 * bywały pomijane): główne wywołanie uruchamia w tle ?part=kadry, ?part=biuro i ?part=przypomnienia, a samo robi część finansową.
 * Autoryzacja: Authorization: Bearer <CRON_SECRET>.
 */
export const maxDuration = 60
export const dynamic = 'force-dynamic'

const err = (e: unknown) => ({ error: safeErrorText(e) })

/** Kadry, pojazdy, leasingi: przypomnienia o terminach (osobne wywołanie ?part=kadry). */
async function runHrPart(deadline: number) {
  const contracts = await runContractReminders(deadline).catch(err)
  const medical = await runMedicalReminders(deadline).catch(err)
  const legalization = isPlOnlyPath('/hr/legalizacja') ? 0 : await runLegalReminders(deadline).catch(err)
  const hrDocuments = await runDocumentExpiryReminders(deadline).catch(err)
  // Brakujące i przeterminowane dokumenty pracowników (BHP, badania, uprawnienia) – zbiorczo na firmę
  const hrMissing = await runMissingDocumentsDigest(deadline).catch(err)
  const signatures = await runSignatureReminders(deadline).catch(err)
  // Delegowanie za granicę: koniec A1 (30/14/7 dni) i brak A1/zgłoszenia tydzień przed wyjazdem
  const postings = await runPostingReminders(deadline).catch(err)
  const vehicles = await runVehicleReminders(deadline).catch(err)
  const leases = await runLeaseJobs(deadline).catch(err)
  // Moduły branżowe: terminy odpowiedzi na reklamacje
  const modules = await runModuleReminders(deadline).catch(err)
  // Dodatkowe moduły spoza pakietu: przypomnienie i wyłączenie po darmowych 2 miesiącach bez zgody na opłatę
  const addons = await runAddonTrials(
    deadline,
    async (companyId, key) => (await setCompanyModules(companyId, { [key]: false }, { isSuperAdmin: true })).ok,
  ).catch(err)
  return {
    contracts,
    medical,
    legalization,
    hrDocuments,
    hrMissing,
    signatures,
    postings,
    vehicles,
    leases,
    modules,
    addons,
  }
}

/** Panel biura, zamknięte miesiące, MF, demo, rejestry firm (osobne wywołanie ?part=biuro). */
async function runOfficePart(deadline: number) {
  // Koniec okresu próbnego: właściciel firmy bez wybranego pakietu dostaje dzwonek i e-mail (3 dni przed i w dniu końca)
  // Panel biura: przypomnienia po terminie zapłaty i o dokumentach (tylko klienci z włączonym przypomnieniem)
  const officeTax = await runTaxReminders(deadline).catch(err)
  const officeDocs = await runDocumentsReminders(deadline).catch(err)
  const closedMonths = await checkClosedMonths({ deadline }).catch(err)
  // Firmy demo nieużywane od 7 dni (konto i lead zostają)
  const demo = await cleanupStaleDemoCompanies(deadline).catch(err)
  // Konta gości demo i „mojej księgowej” z demo, którym nie została żadna firma demo
  const demoGuests = await cleanupGuestDemoUsers(Math.min(deadline, Date.now() + 5_000)).catch(err)
  const companyVerify = await runCompanyVerificationSweep(Math.min(deadline, Date.now() + 10_000)).catch(err)
  // Po sprawdzeniu rejestrów: przypomnienia 30/14/7/3/1/0 dni i eskalacja po terminie
  const obligationAlerts = await runObligationAlerts(Math.min(deadline, Date.now() + 15_000)).catch(err)
  return {
    demoGuests,
    officeTax,
    officeDocs,
    closedMonths,
    demo,
    companyVerify,
    obligationAlerts,
  }
}

/** Przypomnienia o płatnościach i kaucjach (osobne wywołanie ?part=przypomnienia): cały czas tylko dla nich. */
async function runReminderPart(deadline: number) {
  const reminders = await runPaymentReminders(deadline).catch(err)
  const retention = await runRetentionReminders(deadline).catch(err)
  return { reminders, retention }
}

async function handler(request: NextRequest) {
  const secret = process.env.CRON_SECRET as string // sprawdzony w cronAuthorized
  if (!cronAuthorized(request)) {
    return apiError(401, 'login')
  }
  const deadline = Date.now() + 50_000
  const part = request.nextUrl.searchParams.get('part')
  if (part === 'kadry') return NextResponse.json({ ok: true, part, ...(await runHrPart(deadline)) })
  if (part === 'biuro') return NextResponse.json({ ok: true, part, ...(await runOfficePart(deadline)) })
  if (part === 'przypomnienia') return NextResponse.json({ ok: true, part, ...(await runReminderPart(deadline)) })

  // Pozostałe części z własnym limitem czasu; nie czekamy na ich wynik
  const hrPart = startCronJob('/api/cron/daily?part=kadry', secret)
  const officePart = startCronJob('/api/cron/daily?part=biuro', secret)
  const reminderPart = startCronJob('/api/cron/daily?part=przypomnienia', secret)
  // Przechowalnia opon: przypomnienia o wymianie sezonowej, końcu przechowywania i nowych oponach (osobne wywołanie)
  const tireReminders = startCronJob('/api/cron/przechowalnia', secret)
  // Strażnik wyciągów: błędne dopasowania zasileń / przelewów do urzędów, konta przedpłatowe rozpoznane same (osobne wywołanie)
  const bankAudit = startCronJob('/api/cron/bank-audit', secret)
  // Ta sama osoba w Kadrach i na fakturach kosztowych (oraz dwa razy w Kadrach) – pełne sprawdzenie wszystkich firm
  const personOverlaps = startCronJob('/api/cron/te-same-osoby', secret)
  // Projekty z budżetem: prognoza ponad budżet, opóźnione etapy, brak gotówki → powiadomienie (osobne wywołanie)
  const budgetAlerts = startCronJob('/api/cron/budzet-ostrzezenia', secret)
  // Koszt MiSK: koszty Vercel i AI Gateway z ostatnich dni do infra_costs_daily (osobne wywołanie)
  const ownCost = startCronJob('/api/cron/koszt-wlasny', secret)
  // Projekty informatyczne: koszty usług z portali i stałe opłaty (osobne wywołanie)
  const itProjects = startCronJob('/api/cron/projekty-it', secret)
  // Wyciągi z banku dla księgowej: od 2. dnia miesiąca codzienne przypomnienie klientom, aż je wgrają (osobne wywołanie)
  const bankStatements = startCronJob('/api/cron/wyciagi-przypomnienia', secret)
  // Program polecający: prowizje od opłaconych faktur MiSK, zanim faktury cykliczne odliczą saldo
  const referral = await syncReferralCommissions(Date.now() + 8_000).catch(err)
  // Prowizja MiSK od faktur biur: zaległe, ponowienia błędów, anulowane faktury biur
  const officeCommission = await syncOfficeCommissions(Date.now() + 8_000).catch(err)
  // Usługi księgowe fakturowane poza MiSK (od 17.12.2026): zakupy firm dodane w ostatnich 3 dniach
  const outsideAccounting = await scanOutsideAccountingInvoices({ sinceDays: 3, deadline: Date.now() + 8_000 }).catch(
    err,
  )
  const recurring = await runRecurringInvoices(Date.now() + 30_000).catch(err)
  // Nagrania głosowe starsze niż okres przechowywania (90 dni): plik usuwany, transkrypcja zostaje
  const voice = await purgeExpiredVoice(Math.min(deadline, Date.now() + 8_000)).catch(err)
  // Zapis błędów widzianych przez użytkowników starszy niż 90 dni i porzucone wysyłki plików (audyt T2-07, T1-05)
  const userErrors = await purgeOldUserErrors().catch(err)
  const stagedUploads = await purgeStagedUploads(Math.min(deadline, Date.now() + 5_000)).catch(err)
  // Statystyki użycia (wejścia, kliknięcia, przejścia między panelami) starsze niż 24 miesiące
  const usageStats = await Promise.resolve(createServiceRoleClient().rpc('usage_stats_purge', { p_keep_days: 730 }))
    .then(r => (r.error ? { error: r.error.message } : { deleted: r.data }))
    .catch(err)
  // Zdjęcia faktur / paragonów, których AI jeszcze nie opisało (np. chwilowy błąd odczytu)
  const photoPurchases = await promotePendingPhotoPurchases({
    deadline: Math.min(deadline, Date.now() + 40_000),
    max: 10,
  }).catch(err)
  // Zdjęcia faktur sprzedaży spoza KSeF bez szkicu (szkic albo od razu wystawiona przy pewnym odczycie)
  const photoSales = startCronJob('/api/cron/photo-sales', secret)
  // Faktury od dostawców z kontem przedpłatowym (np. Orlen) schodzą z salda przedpłaty, zanim przypomnimy o zapłacie
  const prepaid = await settleAllPrepaid(Math.min(deadline, Date.now() + 10_000)).catch(err)
  // Gotówka / karta z faktur przed zestawieniem „do zapłaty” (żeby nie przypominać o zapłaconych)
  const paidOnSpot = await runPaidOnSpotBackfill(Math.min(deadline, Date.now() + 15_000)).catch(err)
  // Kursy НБУ dla faktur walutowych, którym jeszcze brakuje kursu (wszystkie firmy)
  const exchangeRates = await ensureKsefExchangeRates(null, 300).catch(err)
  const purchasesDue = await runPurchaseDueReminders(deadline).catch(err)
  const wzReminders = await runWzReminders(deadline).catch(err)
  const tires = await tireReminders
  const audit = await bankAudit
  const samePeople = await personOverlaps
  const projectBudgetAlerts = await budgetAlerts
  const ownCostSync = await ownCost
  const itProjectCosts = await itProjects
  const statementReminders = await bankStatements
  const parts = { kadry: await hrPart, biuro: await officePart, przypomnienia: await reminderPart }
  return NextResponse.json({
    ok: true,
    parts,
    projectBudgetAlerts,
    ownCostSync,
    itProjectCosts,
    statementReminders,
    samePeople,
    voice,
    userErrors,
    stagedUploads,
    usageStats,
    tires,
    bankAudit: audit,
    exchangeRates,
    referral,
    officeCommission,
    outsideAccounting,
    recurring,
    photoPurchases,
    photoSales: await photoSales,
    prepaid,
    paidOnSpot,
    purchasesDue,
    wzReminders,
  })
}

export const GET = withCronRun('daily', handler)
