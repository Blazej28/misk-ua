import { NextRequest, NextResponse } from "next/server";
import { syncReferralCommissions } from "@/lib/referral-program/server";
import { syncOfficeCommissions } from "@/lib/office-commission/server";
import { startCronJob } from "@/lib/cron/self-call";
import { runPaymentReminders } from "@/lib/invoicing/reminders";
import { runRetentionReminders } from "@/lib/invoicing/retention-reminders";
import { runRecurringInvoices } from "@/lib/invoicing/recurring";
import {
  runPolicyReminders,
  runPaymentConfirmationReminders,
} from "@/lib/insurance/reminders";
import { runPurchaseDueReminders } from "@/lib/invoicing/purchase-due";
import { runPaidOnSpotBackfill } from "@/lib/invoicing/paid-on-spot";
import { settleAllPrepaid } from "@/lib/bank/prepaid";
import { promotePendingPhotoPurchases } from "@/lib/documents/photo-purchase";
import {
  runContractReminders,
  runDocumentExpiryReminders,
  runLegalReminders,
  runMedicalReminders,
  runMissingDocumentsDigest,
  runSignatureReminders,
} from "@/lib/hr/attendance/reminders";
import { checkClosedMonths } from "@/lib/closing/check";
import { runPostingReminders } from "@/lib/hr/posting/reminders";
import { runVehicleReminders } from "@/lib/vehicles/reminders";
import { runLeaseJobs } from "@/lib/leases/server";
import { cleanupStaleDemoCompanies } from "@/lib/demo/server";
import { ensureKsefExchangeRates } from "@/lib/ksef/exchange-rates";
import { runDocumentsReminders, runTaxReminders } from "@/lib/office/reminders";
import { purgeExpiredVoice } from "@/lib/voice/store";
import { cronAuthorized } from "@/lib/security/cron-auth";
import { runCompanyVerificationSweep } from "@/lib/company-verify/server";

/**
 * GET /api/cron/daily — codzienne zadania fakturowania (Vercel Cron, vercel.json):
 * faktury cykliczne, przypomnienia o płatności, o zwrocie kaucji, o kończących się polisach
 * i dzienne zestawienie faktur zakupowych do zapłaty (7 dni przed terminem i po terminie),
 * a także przypomnienia o kończących się umowach zlecenia (Kadry, 30 i 7 dni przed)
 * i o umowach czekających na podpis lub skan (co 7 dni, też WhatsApp)
 * oraz o przeglądach i wymianie oleju aut (Pojazdy), a także o końcu umów leasingu (Leasingi) z dopasowaniem faktur leasingowych do umów.
 * (Plan Hobby w Vercel: najwyżej 2 crony, więc codzienne zadania są w jednym.)
 * Autoryzacja: Authorization: Bearer <CRON_SECRET>.
 */
export const maxDuration = 60;
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET as string; // sprawdzony w cronAuthorized
  if (!cronAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const deadline = Date.now() + 50_000;
  // Sprawdzenie PKD (AI, długie) działa w osobnym wywołaniu z dłuższym limitem; nie czekamy na wynik
  const pkd = startCronJob("/api/cron/pkd-check", secret);
  // Zabezpieczenie: dobierz firmy, których poranne pobieranie z KSeF nie obsłużyło (gdy nie ma takich, nic nie robi)
  const ksefCatchup = startCronJob("/api/cron/ksef-sync?catchup=1", secret);
  // Program polecający: prowizje od opłaconych faktur MiSK, zanim faktury cykliczne odliczą saldo
  const referral = await syncReferralCommissions(Date.now() + 8_000).catch(
    (e) => ({ error: (e as Error).message }),
  );
  // Prowizja MiSK od faktur biur: zaległe, ponowienia błędów, anulowane faktury biur
  const officeCommission = await syncOfficeCommissions(
    Date.now() + 8_000,
  ).catch((e) => ({ error: (e as Error).message }));
  const recurring = await runRecurringInvoices(Date.now() + 30_000).catch(
    (e) => ({ error: (e as Error).message }),
  );
  // Nagrania głosowe starsze niż okres przechowywania (90 dni): plik usuwany, transkrypcja zostaje
  const voice = await purgeExpiredVoice(
    Math.min(deadline, Date.now() + 8_000),
  ).catch((e) => ({ error: (e as Error).message }));
  const reminders = await runPaymentReminders(deadline).catch((e) => ({
    error: (e as Error).message,
  }));
  const retention = await runRetentionReminders(deadline).catch((e) => ({
    error: (e as Error).message,
  }));
  const policies = await runPolicyReminders(deadline).catch((e) => ({
    error: (e as Error).message,
  }));
  const policyPayments = await runPaymentConfirmationReminders(deadline).catch(
    (e) => ({ error: (e as Error).message }),
  );
  // Zdjęcia faktur / paragonów, których AI jeszcze nie opisało (np. chwilowy błąd odczytu)
  const photoPurchases = await promotePendingPhotoPurchases({
    deadline: Math.min(deadline, Date.now() + 40_000),
    max: 10,
  }).catch((e) => ({ error: (e as Error).message }));
  // Zdjęcia faktur sprzedaży spoza KSeF bez szkicu (szkic albo od razu wystawiona przy pewnym odczycie)
  const photoSales = startCronJob("/api/cron/photo-sales", secret);
  // Przechowalnia opon: przypomnienia o wymianie sezonowej, końcu przechowywania i nowych oponach (osobne wywołanie)
  const tireReminders = startCronJob("/api/cron/przechowalnia", secret);
  // Strażnik wyciągów: błędne dopasowania zasileń / przelewów do urzędów, konta przedpłatowe rozpoznane same (osobne wywołanie)
  const bankAudit = startCronJob("/api/cron/bank-audit", secret);
  // Ta sama osoba w Kadrach i na fakturach kosztowych (oraz dwa razy w Kadrach) – pełne sprawdzenie wszystkich firm
  const personOverlaps = startCronJob("/api/cron/te-same-osoby", secret);
  // Projekty z budżetem: prognoza ponad budżet, opóźnione etapy, brak gotówki → powiadomienie (osobne wywołanie)
  const budgetAlerts = startCronJob("/api/cron/budzet-ostrzezenia", secret);
  // Faktury od dostawców z kontem przedpłatowym (np. Orlen) schodzą z salda przedpłaty, zanim przypomnimy o zapłacie
  const prepaid = await settleAllPrepaid(
    Math.min(deadline, Date.now() + 10_000),
  ).catch((e) => ({ error: (e as Error).message }));
  // Gotówka / karta z faktur przed zestawieniem „do zapłaty” (żeby nie przypominać o zapłaconych)
  const paidOnSpot = await runPaidOnSpotBackfill(
    Math.min(deadline, Date.now() + 15_000),
  ).catch((e) => ({ error: (e as Error).message }));
  // Kursy NBP dla faktur walutowych z KSeF, którym jeszcze brakuje kursu (wszystkie firmy)
  const exchangeRates = await ensureKsefExchangeRates(null, 300).catch((e) => ({
    error: (e as Error).message,
  }));
  const purchasesDue = await runPurchaseDueReminders(deadline).catch((e) => ({
    error: (e as Error).message,
  }));
  const contracts = await runContractReminders(deadline).catch((e) => ({
    error: (e as Error).message,
  }));
  const medical = await runMedicalReminders(deadline).catch((e) => ({
    error: (e as Error).message,
  }));
  const legalization = await runLegalReminders(deadline).catch((e) => ({
    error: (e as Error).message,
  }));
  const hrDocuments = await runDocumentExpiryReminders(deadline).catch((e) => ({
    error: (e as Error).message,
  }));
  // Brakujące i przeterminowane dokumenty pracowników (BHP, badania, uprawnienia) – zbiorczo na firmę
  const hrMissing = await runMissingDocumentsDigest(deadline).catch((e) => ({
    error: (e as Error).message,
  }));
  const signatures = await runSignatureReminders(deadline).catch((e) => ({
    error: (e as Error).message,
  }));
  // Направлення за кордон: кінець довідки (30/14/7 днів) і брак документів за тиждень до виїзду
  const postings = await runPostingReminders(deadline).catch((e) => ({
    error: (e as Error).message,
  }));
  const vehicles = await runVehicleReminders(deadline).catch((e) => ({
    error: (e as Error).message,
  }));
  const leases = await runLeaseJobs(deadline).catch((e) => ({
    error: (e as Error).message,
  }));
  // Panel biura: przypomnienia po terminie zapłaty i o dokumentach (tylko klienci z włączonym przypomnieniem)
  const officeTax = await runTaxReminders(deadline).catch((e) => ({
    error: (e as Error).message,
  }));
  const officeDocs = await runDocumentsReminders(deadline).catch((e) => ({
    error: (e as Error).message,
  }));
  const closedMonths = await checkClosedMonths({ deadline }).catch((e) => ({
    error: (e as Error).message,
  }));
  // Firmy demo nieużywane od 14 dni (konto i lead zostają)
  const demo = await cleanupStaleDemoCompanies(deadline).catch((e) => ({
    error: (e as Error).message,
  }));
  const companyVerify = await runCompanyVerificationSweep(
    Math.min(deadline, Date.now() + 10_000),
  ).catch((e) => ({ error: (e as Error).message }));
  const pkdCheck = await pkd;
  const ksefSyncCatchup = await ksefCatchup;
  const tires = await tireReminders;
  const audit = await bankAudit;
  const samePeople = await personOverlaps;
  const projectBudgetAlerts = await budgetAlerts;
  return NextResponse.json({
    ok: true,
    projectBudgetAlerts,
    postings,
    samePeople,
    voice,
    tires,
    bankAudit: audit,
    exchangeRates,
    demo,
    companyVerify,
    pkdCheck,
    ksefSyncCatchup,
    referral,
    officeCommission,
    recurring,
    reminders,
    retention,
    policies,
    policyPayments,
    photoPurchases,
    photoSales: await photoSales,
    prepaid,
    paidOnSpot,
    purchasesDue,
    contracts,
    medical,
    legalization,
    hrDocuments,
    signatures,
    vehicles,
    leases,
    officeTax,
    officeDocs,
    closedMonths,
  });
}
