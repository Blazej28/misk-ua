"use client";

import { ClientLimitsCard } from "@/components/office/limits-card";
import { CashSummaryCard } from "@/components/bank/cash-summary-card";
import { LIMITS_CARD_ENABLED } from "@/lib/office/limits-flag";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type KeyboardEvent,
} from "react";
import {
  FileText,
  Upload,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  Calendar,
  Building2,
  BanknoteIcon,
  Copy,
  Check,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  X,
  FolderOpen,
  FileDown,
  Loader2,
  ExternalLink,
  Users2,
  Orbit,
} from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { useApp } from "@/lib/context";
import { useAuth } from "@/lib/auth";
import { SetupProgress } from "@/components/client/setup-progress";
import { CompanyVerifyBanner } from "@/components/company/verify-banner";
import { MonthBalanceTile } from "@/components/client/month-balance-tile";
import { JDG_MONTH_STATUS_LABELS, type JDGMonthStatus } from "@/lib/types";
import {
  currentMonth,
  shiftMonth,
  monthLabel,
  monthLabelLower,
} from "@/lib/months";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { SettlementsHistory } from "@/components/client/settlements-history";
import { moduleOn, useCompanyAccess } from "@/lib/use-company-access";
import { TaxInfoUpload } from "@/components/tax/tax-info-upload";
import { PurchasesDueTile } from "@/components/client/purchases-due-tile";
import { displayCompanyName } from "@/lib/company/display-name";
import {
  PAID_PILL_BASE,
  PAID_ROW,
  PaidPillContent,
  paidPillClass,
} from "@/components/invoicing/paid-pill";
import { isSwitchingViewMode } from "@/lib/view-mode";
import { CHECKLIST_DONE_STATUSES } from "@/lib/client/month-confirm-core";

type TaxRow = {
  id: string;
  tax_type: string;
  amount: number;
  due_date: string;
  status: "pending" | "paid" | "overdue" | "partially_paid";
  paid_amount: number | null;
  account_number?: string | null;
  notes?: string | null;
};

type DueRow = TaxRow & { month: string; client_paid_at?: string | null };

type MonthSummary = {
  month: string;
  checklist: {
    id: string;
    month_status: JDGMonthStatus;
    client_confirmed_complete: boolean | null;
  } | null;
  items: { id: string; name: string; category: string; status: string }[];
  taxes: TaxRow[];
  due?: DueRow[];
  sales: {
    count: number;
    net: number;
    vat: number;
    gross: number;
    recent: {
      id: string;
      number: string | null;
      status: string;
      issue_date: string;
      buyer_name: string | null;
      gross_total: number;
      currency: string;
      source: "app" | "ksef";
    }[];
    /** Sprzedaż z kasy fiskalnej w tym miesiącu (wliczona w net / vat / gross) */
    cash?: {
      reports: number;
      receipts: number;
      net: number;
      vat: number;
      gross: number;
      toVerify: number;
    };
    list?: {
      id: string;
      number: string | null;
      status: string;
      issue_date: string;
      sale_date?: string | null;
      buyer_name: string | null;
      net: number;
      vat: number;
      gross_total: number;
      gross_pln?: number;
      currency: string;
      source: "app" | "ksef";
      payment_status?: string | null;
    }[];
    /** Faktury do VAT należnego – wg daty wystawienia (list jest wg daty sprzedaży) */
    vatList?: {
      id: string;
      number: string | null;
      status: string;
      issue_date: string;
      sale_date?: string | null;
      buyer_name: string | null;
      net: number;
      vat: number;
      gross_total: number;
      gross_pln?: number;
      currency: string;
      source: "app" | "ksef";
      payment_status?: string | null;
    }[];
    /** Okno „Sprzedaż” → wg daty wystawienia */
    issueCount?: number;
    issueList?: {
      id: string;
      number: string | null;
      status: string;
      issue_date: string;
      sale_date?: string | null;
      buyer_name: string | null;
      net: number;
      vat: number;
      gross_total: number;
      gross_pln?: number;
      currency: string;
      source: "app" | "ksef";
      payment_status?: string | null;
    }[];
    /** Podsumowanie faktur (bez wersji roboczych) wg daty sprzedaży i wg daty wystawienia */
    totals?: Record<
      SaleBasis,
      { count: number; net: number; vat: number; gross: number }
    >;
  };
  incomeTax?: {
    label: string;
    rate: number;
    base: "income" | "revenue" | "none";
    note: string | null;
    revenue: number;
    costs: number;
    income: number;
    tax: number;
    vatPayer: boolean;
  } | null;
  purchases: {
    count: number;
    net: number;
    vat: number;
    gross: number;
    recent: {
      id: string;
      invoice_number: string | null;
      issue_date: string;
      seller_name: string | null;
      gross_amount: number;
      currency: string;
    }[];
    list?: {
      id: string;
      invoice_number: string | null;
      issue_date: string;
      seller_name: string | null;
      net: number;
      vat: number;
      gross_amount: number;
      gross_pln?: number;
      currency: string;
      origin: "ksef" | "photo" | "misk";
      payment_status?: string | null;
    }[];
  };
};

type TaxGroup = "zus" | "vat" | "pit";

/** Okno „Sprzedaż”: miesiąc wg daty sprzedaży albo daty wystawienia (wybór zapamiętany w przeglądarce) */
type SaleBasis = "sale" | "issue";
const SALE_BASIS_KEY = "misk.client.salesBasis";

const TAX_GROUPS: { key: TaxGroup; label: string; types: string[] }[] = [
  { key: "zus", label: "ZUS", types: ["ZUS", "ZUS_SPOLKA"] },
  { key: "vat", label: "VAT", types: ["VAT"] },
  { key: "pit", label: "PIT / CIT", types: ["PIT", "PIT4", "CIT"] },
];

/** Czcionka nazwy firmy w nagłówku: im dłuższa nazwa, tym mniejsza, żeby zmieściła się w jednej linii. */
function companyTitleSize(name: string): string {
  if (name.length <= 26) return "text-xl sm:text-2xl";
  if (name.length <= 40) return "text-lg sm:text-xl";
  return "text-base sm:text-lg";
}

const DONE_ITEM = CHECKLIST_DONE_STATUSES;

const STATUS_TONE: Partial<Record<JDGMonthStatus, string>> = {
  dokumenty_niekompletne: "bg-amber-100 text-amber-800",
  oczekuje_na_klienta: "bg-amber-100 text-amber-800",
  dokumenty_przyjete: "bg-sky-100 text-sky-800",
  gotowe_do_ksiegowania: "bg-sky-100 text-sky-800",
  w_trakcie_ksiegowania: "bg-indigo-100 text-indigo-800",
  rozliczenie_gotowe: "bg-emerald-100 text-emerald-800",
  podatki_do_zaplaty: "bg-orange-100 text-orange-800",
  miesiac_zamkniety: "bg-emerald-100 text-emerald-800",
};

const pln = (v: number, currency = "UAH") =>
  (Number(v) || 0).toLocaleString("pl-PL", { style: "currency", currency });

const plDate = (d: string | null | undefined) =>
  d ? new Date(d).toLocaleDateString("pl-PL") : "-";

const DUE_LABEL: Record<string, string> = {
  ZUS: "ZUS",
  ZUS_SPOLKA: "ZUS wspólnicy",
  VAT: "VAT",
  CIT: "CIT",
  PIT: "PIT",
  PIT4: "PIT-4 (wynagrodzenia)",
  PPK: "PPK",
  FEE: "Faktura za księgowość",
  OTHER: "Inne",
};
// Kafelek liczb miesiąca na pulpicie: klik rozwija listę faktur pod kafelkami
const TILE =
  "rounded-xl bg-white/[0.06] px-4 py-3 text-left ring-1 ring-white/10 transition-colors hover:bg-white/[0.1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50";
const TILE_ON = "bg-white/[0.12] ring-white/30";

const left = (r: TaxRow) =>
  Math.round((Number(r.amount) - Number(r.paid_amount || 0)) * 100) / 100;

export default function ClientDashboard() {
  const { activeCompany, viewMode, setViewMode } = useApp();
  const thisMonth = useMemo(() => currentMonth(), []);
  const [month, setMonth] = useState(thisMonth);
  const [data, setData] = useState<MonthSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [paying, setPaying] = useState<string | null>(null);
  const [openPaymentModal, setOpenPaymentModal] = useState<TaxGroup | null>(
    null,
  );
  const [copiedField, setCopiedField] = useState<string | null>(null);
  // Rozwinięty kafelek liczb miesiąca (Sprzedaż / Zakupy / VAT): lista faktur pod kafelkami
  const [openTile, setOpenTile] = useState<
    "sales" | "purchases" | "vat" | "tax" | null
  >(null);
  const toggleTile = (t: "sales" | "purchases" | "vat" | "tax") =>
    setOpenTile((cur) => (cur === t ? null : t));
  // Lista sprzedaży / zakupów jest pod ciemnym nagłówkiem: po otwarciu przewiń do niej
  useEffect(() => {
    if (openTile !== "sales" && openTile !== "purchases") return;
    const id = window.setTimeout(
      () =>
        document
          .getElementById("lista-faktur-miesiaca")
          ?.scrollIntoView({ behavior: "smooth", block: "nearest" }),
      50,
    );
    return () => window.clearTimeout(id);
  }, [openTile]);

  const companyId = activeCompany?.id;
  const router = useRouter();
  // Sekcje pulpitu tylko dla obszarów, do których osoba ma dostęp (np. rola Kadry nie widzi finansów)
  const access = useCompanyAccess(companyId);
  const { currentUser } = useAuth();
  const view = access?.view ?? {
    accounting: false,
    invoices: false,
    documents: false,
    finance: false,
    hr: false,
    team: false,
  };
  const canAccounting = view.accounting;
  const hrOn = moduleOn(access, "hr");

  const load = useCallback(async () => {
    if (!companyId || !canAccounting) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/client/month-summary?company_id=${encodeURIComponent(companyId)}&month=${month}`,
        {
          cache: "no-store",
        },
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `Błąd ${res.status}`);
      setData(json as MonthSummary);
    } catch (e) {
      setData(null);
      setError(e instanceof Error ? e.message : "Nie udało się wczytać danych");
    } finally {
      setLoading(false);
    }
  }, [companyId, month, canAccounting]);

  useEffect(() => {
    load();
  }, [load]);

  // Rola bez księgowości, ale z Kadrami (np. Kadry): pulpitem są Kadry
  useEffect(() => {
    if (
      access &&
      !access.view.accounting &&
      access.view.hr &&
      moduleOn(access, "hr")
    )
      router.replace("/hr");
    // Pracownik widzi tylko swoje dokumenty: pulpitem jest „Moje dokumenty”
    else if (access?.ownOnly) router.replace("/client/documents");
  }, [access, router]);

  // Panel klienta otwarty w trybie księgowej (np. zapamiętany tryb z innego konta na tym telefonie):
  // ten adres to zawsze widok klienta, więc przełączamy tryb sam, bez ekranu „Przełącz na widok klienta”.
  // Bez zapisu: wejście tu z linku nie może sprawić, że księgowa po następnym logowaniu dostanie Panel klienta (BUG-003).
  // Wyjątek: właśnie wybrano „Tryb księgowej” w przełączniku i trwa przejście na Panel księgowej.
  useEffect(() => {
    if (viewMode === "accountant" && !isSwitchingViewMode("accountant"))
      setViewMode("client", { persist: false });
  }, [viewMode, setViewMode]);

  if (viewMode === "accountant") {
    return (
      <div className="flex min-h-[40vh] items-center justify-center text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    );
  }

  if (!activeCompany) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
        <h1 className="text-2xl font-semibold">Brak aktywnej firmy</h1>
        <p className="text-muted-foreground">Wybierz firmę z górnego paska</p>
      </div>
    );
  }

  if (!access) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    );
  }

  // Osoba bez dostępu do księgowości (np. tylko Kadry): od razu do Kadr (przekierowanie w efekcie wyżej)
  if (!canAccounting) {
    return (
      <div className="space-y-6">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
            Panel klienta
          </p>
          <h1
            className="truncate text-xl font-bold tracking-tight text-foreground"
            title={activeCompany.name}
          >
            {displayCompanyName(activeCompany.name)}
          </h1>
        </div>
        {view.hr && hrOn ? (
          <Link
            href="/hr"
            className="group flex items-center gap-4 rounded-2xl border border-border/80 bg-card p-5 shadow-soft transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lift"
          >
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[oklch(0.70_0.14_166)] to-[oklch(0.55_0.12_190)] text-white">
              <Users2 className="h-5 w-5" />
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="font-semibold tracking-tight">HR i Kadry</span>
              <span className="text-sm text-muted-foreground">
                Pracownicy, umowy, nieobecności i płace
              </span>
            </span>
            <ChevronRight className="ml-auto h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
          </Link>
        ) : (
          <Card>
            <CardContent className="p-6 text-sm text-muted-foreground">
              Nie masz jeszcze dostępu do żadnego modułu tej firmy. Poproś
              administratora firmy o uprawnienia.
            </CardContent>
          </Card>
        )}
      </div>
    );
  }

  const items = data?.items ?? [];
  const checklist = data?.checklist ?? null;
  const openItems = items.filter((i) => !DONE_ITEM.has(i.status));
  const isCurrent = month === thisMonth;

  const taxes = TAX_GROUPS.map((g) => {
    const rows = (data?.taxes ?? []).filter((t) =>
      g.types.includes(t.tax_type),
    );
    const amount = rows.reduce((s, r) => s + (Number(r.amount) || 0), 0);
    const paidAmount = rows.reduce(
      (s, r) => s + (Number(r.paid_amount) || 0),
      0,
    );
    const due = rows.map((r) => r.due_date).sort()[0] ?? null;
    const paid = rows.length > 0 && rows.every((r) => r.status === "paid");
    const overdue = rows.some((r) => r.status === "overdue");
    const partial = !paid && paidAmount > 0.005;
    const account = rows.find((r) => r.account_number)?.account_number ?? null;
    return {
      ...g,
      rows,
      amount,
      paidAmount,
      due,
      paid,
      partial,
      overdue,
      account,
      set: rows.length > 0,
    };
  });
  const modalTax = taxes.find((t) => t.key === openPaymentModal);
  const dueRows = data?.due ?? [];
  const dueTotal =
    Math.round(dueRows.reduce((s, r) => s + left(r), 0) * 100) / 100;

  const confirmComplete = async () => {
    setConfirming(true);
    try {
      const res = await fetch("/api/client/month-summary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ company_id: activeCompany.id, month }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `Błąd ${res.status}`);
      toast.success(
        "Dziękujemy! Księgowa dostała potwierdzenie kompletu dokumentów.",
      );
      load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Nie udało się potwierdzić");
    } finally {
      setConfirming(false);
    }
  };

  // Klient potwierdza zapłatę pozycji (biuro dostaje powiadomienie; przypomnienia o niej ustają)
  const confirmPaid = async (r: DueRow, undo = false) => {
    setPaying(r.id);
    try {
      const res = await fetch("/api/tax-obligations/confirm-paid", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          company_id: activeCompany.id,
          ids: [r.id],
          undo,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `Błąd ${res.status}`);
      toast.success(
        undo
          ? "Cofnięto potwierdzenie zapłaty"
          : "Dziękujemy! Księgowa dostała potwierdzenie zapłaty.",
      );
      load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Nie udało się zapisać");
    } finally {
      setPaying(null);
    }
  };

  const copy = (field: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 2000);
  };

  const shortName = displayCompanyName(activeCompany.name);

  return (
    <div className="space-y-6">
      {/* Hero: firma + status miesiąca */}
      <section className="relative overflow-hidden rounded-3xl border border-white/10 bg-[linear-gradient(135deg,oklch(0.27_0.09_262)_0%,oklch(0.21_0.07_262)_55%,oklch(0.24_0.07_215)_100%)] p-5 text-white shadow-lift sm:p-6">
        <div className="pointer-events-none absolute -top-24 -left-20 h-72 w-72 rounded-full bg-[oklch(0.70_0.14_166/0.28)] blur-3xl" />
        <div className="pointer-events-none absolute -right-16 -bottom-28 h-80 w-80 rounded-full bg-[oklch(0.82_0.11_85/0.16)] blur-3xl" />
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(oklch(1_0_0/0.06)_1px,transparent_1px)] [background-size:18px_18px] [mask-image:linear-gradient(180deg,black,transparent_70%)]" />

        {/* Kolumna „Co trzeba zrobić” obok dopiero od 1280 px; min-w-0, żeby długa nazwa firmy nie rozpychała panelu w bok */}
        <div className="relative flex flex-col gap-6 xl:flex-row xl:items-stretch">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10 ring-1 ring-white/15 backdrop-blur">
                <Building2 className="h-4 w-4 text-[oklch(0.85_0.12_166)]" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-white/55">
                  Panel klienta
                </p>
                {/* Nazwa w jednej linii: forma prawna skrócona, mniejsza czcionka dla długich nazw, reszta ucięta wielokropkiem */}
                <h1
                  className={`truncate font-bold tracking-tight text-white ${companyTitleSize(shortName)}`}
                  title={activeCompany.name}
                >
                  {shortName}
                </h1>
              </div>
            </div>

            {/* Wybór miesiąca */}
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <div className="inline-flex items-center rounded-xl bg-white/10 p-1 ring-1 ring-white/15 backdrop-blur">
                <button
                  type="button"
                  onClick={() => setMonth((m) => shiftMonth(m, -1))}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-white/75 transition-colors hover:bg-white/10 hover:text-white"
                  aria-label="Poprzedni miesiąc"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="flex min-w-[150px] items-center justify-center gap-2 px-2 text-sm font-semibold">
                  <Calendar className="h-4 w-4 text-[oklch(0.85_0.12_166)]" />
                  {monthLabel(month)}
                </span>
                <button
                  type="button"
                  onClick={() => setMonth((m) => shiftMonth(m, 1))}
                  disabled={isCurrent}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-white/75 transition-colors hover:bg-white/10 hover:text-white disabled:pointer-events-none disabled:opacity-30"
                  aria-label="Następny miesiąc"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
              {!isCurrent && (
                <button
                  type="button"
                  onClick={() => setMonth(thisMonth)}
                  className="text-xs font-medium text-white/65 underline-offset-4 hover:text-white hover:underline"
                >
                  Wróć do bieżącego
                </button>
              )}
              {checklist ? (
                <Badge
                  variant="outline"
                  className={`${STATUS_TONE[checklist.month_status] ?? "bg-white/15 text-white"} border-0 px-3 py-1 text-xs font-semibold shadow-sm`}
                >
                  {JDG_MONTH_STATUS_LABELS[checklist.month_status] ??
                    checklist.month_status}
                </Badge>
              ) : (
                !loading && (
                  <Badge
                    variant="outline"
                    className="border-white/20 px-3 py-1 text-xs text-white/75"
                  >
                    Miesiąc nierozpoczęty
                  </Badge>
                )
              )}
              {loading && (
                <Loader2 className="h-4 w-4 animate-spin text-white/60" />
              )}
              {/* Panel inwestora (portfel biznesowy) – jedyne wejście w programie: Właściciel firmy albo udziałowiec z dostępem (nie ma go w menu) */}
              {(access?.role === "company_owner" ||
                access?.isSuperAdmin ||
                currentUser?.investor) && (
                <Link
                  href="/inwestor"
                  className="ml-auto inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-xl bg-gradient-to-r from-[#0ea5c6]/30 via-[#8b5cf6]/30 to-[#e0468a]/30 px-3.5 text-sm font-semibold text-white ring-1 ring-white/25 transition-colors hover:from-[#0ea5c6]/45 hover:via-[#8b5cf6]/45 hover:to-[#e0468a]/45"
                  title="MiSK – Twój portfel biznesowy: ile zarabiają Twoje spółki, wkłady, ROI, granty"
                >
                  <Orbit className="h-4 w-4" />
                  Panel inwestora
                </Link>
              )}
              {/* Węższy ekran: kolumna z „Dodaj dokument” jest niżej, więc przycisk także tutaj */}
              <Link
                href="/client/documents?upload=1"
                className="ml-auto inline-flex items-center gap-2 rounded-xl bg-white px-3.5 py-2 text-sm font-semibold text-[oklch(0.25_0.08_262)] shadow-[0_8px_20px_-8px_oklch(0_0_0/0.5)] transition-all hover:-translate-y-px hover:bg-white/95 xl:hidden"
              >
                <Upload className="h-4 w-4" />
                Dodaj dokument
              </Link>
            </div>

            {/* Bilans miesiąca i kafel „VAT od księgowej” w jednym rzędzie, w siatce kafelków miesiąca */}
            {(() => {
              const wide = view.invoices && view.documents;
              // Kafel VAT tylko u czynnego płatnika VAT (forma firmy, jak menu)
              const vatTile = view.finance && activeCompany.vat_payer !== false;
              return (
                <div
                  className={`mt-5 grid items-stretch gap-3 ${!vatTile ? "" : wide ? "grid-cols-2 xl:grid-cols-4" : "max-w-2xl grid-cols-2"}`}
                >
                  {/* Bilans miesiąca: sprzedaż netto minus koszty netto, zielony na plus, czerwony na minus (zamiast paska kompletności dokumentów) */}
                  {wide &&
                    (() => {
                      const zus = taxes.find((t) => t.key === "zus");
                      const pit = taxes.find((t) => t.key === "pit");
                      const it = data?.incomeTax;
                      // Podatek dochodowy firmy od księgowej (bez PIT-4 – to podatek pracowników z list płac), inaczej szacunek
                      const pitOwn = (pit?.rows ?? []).filter(
                        (r) => r.tax_type !== "PIT4",
                      );
                      const incomeTax =
                        pitOwn.length > 0
                          ? {
                              label: pit!.label,
                              amount: pitOwn.reduce(
                                (a, r) => a + (Number(r.amount) || 0),
                                0,
                              ),
                              estimate: false,
                            }
                          : it && it.base !== "none"
                            ? {
                                label: it.label,
                                amount: it.tax,
                                estimate: true,
                              }
                            : null;
                      return (
                        <div
                          className={`min-w-0 ${!vatTile ? "max-w-3xl" : data?.incomeTax ? "col-span-2 xl:col-span-3" : "col-span-2"}`}
                        >
                          <MonthBalanceTile
                            sales={data?.sales.net ?? 0}
                            costs={data?.purchases.net ?? 0}
                            incomeTax={incomeTax}
                            social={
                              view.finance && zus?.set
                                ? { label: zus.label, amount: zus.amount }
                                : null
                            }
                            loading={loading}
                            fmt={(v) => pln(v)}
                          />
                        </div>
                      );
                    })()}

                  {/* VAT od księgowej: kwota z „Informacji o zobowiązaniach” (PDF) albo status oczekiwania */}
                  {vatTile &&
                    (() => {
                      const v = taxes.find((t) => t.key === "vat")!;
                      const rest = Math.max(
                        0,
                        Math.round((v.amount - v.paidAmount) * 100) / 100,
                      );
                      // Kafel obok bilansu miesiąca, w kolumnie nad CIT/PIT (albo nad VAT, gdy kafla podatku dochodowego nie ma)
                      const col = wide
                        ? data?.incomeTax
                          ? "col-span-2 xl:col-span-1 xl:col-start-4"
                          : "col-span-2 xl:col-span-1 xl:col-start-3"
                        : "col-span-2 sm:col-span-1";
                      return (
                        <div
                          className={`${col} flex min-w-0 flex-col gap-2 rounded-xl bg-white/[0.06] px-4 py-3 ring-1 ring-white/10`}
                        >
                          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-white/50">
                            VAT od księgowej
                          </p>
                          {v.set ? (
                            <div>
                              <p className="text-lg font-bold tabular-nums">
                                {pln(v.paid ? v.amount : rest)}
                              </p>
                              <p
                                className={`text-xs ${v.overdue ? "font-semibold text-[oklch(0.80_0.17_25)]" : "text-white/60"}`}
                              >
                                {v.paid
                                  ? "opłacone"
                                  : v.overdue
                                    ? `po terminie (${plDate(v.due)})`
                                    : `do zapłaty do ${plDate(v.due)}`}
                                {v.partial
                                  ? ` · zapłacono ${pln(v.paidAmount)}`
                                  : ""}
                              </p>
                            </div>
                          ) : (
                            <p className="text-sm text-white/80">
                              Czeka na informację od księgowej
                            </p>
                          )}
                          <div className="flex flex-col gap-1.5">
                            {v.set && !v.paid && (
                              <Button
                                size="sm"
                                className="h-8 w-full bg-white text-[oklch(0.25_0.08_262)] hover:bg-white/90"
                                onClick={() => setOpenPaymentModal("vat")}
                              >
                                <BanknoteIcon className="mr-2 h-4 w-4" />
                                Jak zapłacić
                              </Button>
                            )}
                            {companyId && (
                              <TaxInfoUpload
                                companyId={companyId}
                                onDone={load}
                                size="sm"
                                label="Wgraj PDF od księgowej"
                                className="h-auto min-h-8 w-full whitespace-normal py-1.5 leading-tight border-white/20 bg-white/10 text-white hover:bg-white/20 hover:text-white"
                              />
                            )}
                          </div>
                        </div>
                      );
                    })()}
                </div>
              );
            })()}

            {/* Liczby miesiąca */}
            {(view.invoices || view.documents) && (
              <div
                className={`mt-4 grid gap-3 ${view.invoices && view.documents ? "grid-cols-2 xl:grid-cols-4" : "max-w-2xl grid-cols-2"}`}
              >
                {view.invoices && (
                  <button
                    type="button"
                    aria-expanded={openTile === "sales"}
                    onClick={() => toggleTile("sales")}
                    className={`${TILE} ${openTile === "sales" ? TILE_ON : ""}`}
                  >
                    <p className="flex items-center justify-between gap-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/50">
                      Sprzedaż{" "}
                      <ChevronDown
                        className={`h-3.5 w-3.5 transition-transform ${openTile === "sales" ? "rotate-180" : ""}`}
                      />
                    </p>
                    <p className="mt-1 text-lg font-bold tabular-nums">
                      {pln(data?.sales.net ?? 0)}{" "}
                      <span className="text-xs font-medium text-white/50">
                        netto
                      </span>
                    </p>
                    <p className="text-xs text-white/55">
                      {data?.sales.count ?? 0} faktur
                      {data?.sales.cash?.reports
                        ? ` + kasa ${pln(data.sales.cash.gross)} brutto`
                        : " (aplikacja i KSeF)"}
                    </p>
                    <p className="text-[11px] text-white/45 tabular-nums">
                      brutto {pln(data?.sales.gross ?? 0)}
                    </p>
                  </button>
                )}
                {view.documents && (
                  <button
                    type="button"
                    aria-expanded={openTile === "purchases"}
                    onClick={() => toggleTile("purchases")}
                    className={`${TILE} ${openTile === "purchases" ? TILE_ON : ""}`}
                  >
                    <p className="flex items-center justify-between gap-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/50">
                      Zakupy{" "}
                      <ChevronDown
                        className={`h-3.5 w-3.5 transition-transform ${openTile === "purchases" ? "rotate-180" : ""}`}
                      />
                    </p>
                    <p className="mt-1 text-lg font-bold tabular-nums">
                      {pln(data?.purchases.net ?? 0)}{" "}
                      <span className="text-xs font-medium text-white/50">
                        netto
                      </span>
                    </p>
                    <p className="text-xs text-white/55">
                      {data?.purchases.count ?? 0} faktur kosztowych
                    </p>
                    <p className="text-[11px] text-white/45 tabular-nums">
                      brutto {pln(data?.purchases.gross ?? 0)}
                    </p>
                  </button>
                )}
                {view.invoices &&
                  view.documents &&
                  activeCompany.vat_payer !== false &&
                  (() => {
                    const vatOut = data?.sales.vat ?? 0;
                    const vatIn = data?.purchases.vat ?? 0;
                    const diff = Math.round((vatOut - vatIn) * 100) / 100;
                    return (
                      <div className={`${TILE} hover:bg-white/[0.06]`}>
                        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-white/50">
                          VAT (szacunek)
                        </p>
                        <p
                          className={`mt-1 text-lg font-bold tabular-nums ${diff > 0 ? "text-[oklch(0.85_0.15_75)]" : "text-[oklch(0.82_0.14_160)]"}`}
                        >
                          {pln(Math.abs(diff))}
                        </p>
                        <p className="text-xs text-white/55">
                          {diff > 0
                            ? "do zapłaty"
                            : diff < 0
                              ? "do zwrotu / przeniesienia"
                              : "bez dopłaty"}
                        </p>
                        <div className="mt-1.5 space-y-0.5 text-[11px] text-white/45 tabular-nums">
                          <p className="flex justify-between gap-2">
                            <span>należny (sprzedaż)</span>
                            <span>{pln(vatOut)}</span>
                          </p>
                          <p className="flex justify-between gap-2">
                            <span>naliczony (zakupy)</span>
                            <span>{pln(vatIn)}</span>
                          </p>
                        </div>
                      </div>
                    );
                  })()}
                {view.invoices &&
                  view.documents &&
                  data?.incomeTax &&
                  (() => {
                    const t = data.incomeTax;
                    return (
                      <button
                        type="button"
                        aria-expanded={openTile === "tax"}
                        onClick={() => toggleTile("tax")}
                        className={`${TILE} ${openTile === "tax" ? TILE_ON : ""}`}
                      >
                        <p className="flex items-center justify-between gap-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/50">
                          {t.label} (szacunek){" "}
                          <ChevronDown
                            className={`h-3.5 w-3.5 transition-transform ${openTile === "tax" ? "rotate-180" : ""}`}
                          />
                        </p>
                        <p className="mt-1 text-lg font-bold tabular-nums text-[oklch(0.85_0.15_75)]">
                          {pln(t.tax)}
                        </p>
                        <p className="text-xs text-white/55">
                          {t.base === "none"
                            ? "bez zaliczki miesięcznej"
                            : `${(t.rate * 100).toLocaleString("pl-PL", { maximumFractionDigits: 2 })}% od ${t.base === "revenue" ? "przychodu" : "dochodu"}`}
                        </p>
                        <div className="mt-1.5 space-y-0.5 text-[11px] text-white/45 tabular-nums">
                          <p className="flex justify-between gap-2">
                            <span>
                              {t.base === "revenue" ? "przychód" : "dochód"}
                            </span>
                            <span>
                              {pln(t.base === "revenue" ? t.revenue : t.income)}
                            </span>
                          </p>
                        </div>
                      </button>
                    );
                  })()}
              </div>
            )}

            {openTile === "tax" && (
              <MonthTilePanel
                kind={openTile}
                month={month}
                data={data}
                onClose={() => setOpenTile(null)}
              />
            )}
          </div>

          <div className="flex min-w-0 flex-col gap-3 rounded-2xl border border-white/10 bg-white/[0.06] p-5 backdrop-blur-md xl:w-[340px] xl:shrink-0 2xl:w-[380px]">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/55">
              Co trzeba zrobić
            </p>
            {error ? (
              <p className="text-sm text-white/75">{error}</p>
            ) : openItems.length > 0 ? (
              <ul className="space-y-2.5">
                {openItems.slice(0, 4).map((item) => (
                  <li
                    key={item.id}
                    className="flex items-start gap-2.5 text-sm text-white/90"
                  >
                    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[oklch(0.80_0.15_70/0.18)]">
                      <AlertTriangle className="h-3 w-3 text-[oklch(0.85_0.15_75)]" />
                    </span>
                    <span>{item.name}</span>
                  </li>
                ))}
                {openItems.length > 4 && (
                  <li className="text-sm text-white/55">
                    <Link
                      href="/client/checklist"
                      className="hover:text-white hover:underline"
                    >
                      +{openItems.length - 4} więcej…
                    </Link>
                  </li>
                )}
              </ul>
            ) : items.length > 0 ? (
              <div className="flex items-center gap-2 text-sm text-[oklch(0.85_0.12_166)]">
                <CheckCircle2 className="h-4 w-4" />
                <span>Wszystkie dokumenty dostarczone!</span>
              </div>
            ) : (
              <p className="text-sm text-white/70">
                Na razie nic. Wrzucaj dokumenty za {monthLabelLower(month)} na
                bieżąco, a księgowa da znać, jeśli czegoś zabraknie.
              </p>
            )}
            {view.documents && (
              <div className="mt-auto">
                <PurchasesDueTile companyId={activeCompany.id} />
              </div>
            )}
            <Link
              href="/client/documents"
              className={`group ${view.documents ? "" : "mt-auto "}flex items-center gap-3 rounded-xl bg-white/[0.06] px-3 py-2.5 ring-1 ring-white/10 transition-colors hover:bg-white/[0.1]`}
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-[oklch(0.70_0.14_166)] to-[oklch(0.55_0.12_190)] text-white">
                <FolderOpen className="h-4 w-4" />
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="text-sm font-semibold text-white">
                  Moje dokumenty
                </span>
                <span className="truncate text-xs text-white/60">
                  Wszystkie przesłane pliki
                </span>
              </span>
              <ChevronRight className="ml-auto h-4 w-4 text-white/50 transition-transform group-hover:translate-x-0.5 group-hover:text-white" />
            </Link>
            <Link
              href="/client/documents?upload=1"
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-[oklch(0.25_0.08_262)] shadow-[0_8px_20px_-8px_oklch(0_0_0/0.5)] transition-all hover:-translate-y-px hover:bg-white/95"
            >
              <Upload className="h-4 w-4" />
              Dodaj dokument
            </Link>
          </div>
        </div>
      </section>

      <CompanyVerifyBanner
        key={`cv-${activeCompany.id}`}
        companyId={activeCompany.id}
      />
      <SetupProgress key={activeCompany.id} companyId={activeCompany.id} />

      {view.finance && (
        <>
          {/* Do zapłaty: kwoty wysłane przez księgową, jeszcze niezapłacone */}
          {dueRows.length > 0 && (
            <Card className="border-orange-200 bg-orange-50/50 dark:border-orange-500/30 dark:bg-orange-500/10">
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-lg">
                  <BanknoteIcon className="h-5 w-5 text-orange-600" />
                  Do zapłaty: {pln(dueTotal)}
                </CardTitle>
                <CardDescription>
                  Podatki i składki wyliczone i zatwierdzone przez księgową
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ul className="divide-y rounded-xl border bg-card">
                  {dueRows.map((r) => {
                    const overdue =
                      r.due_date &&
                      r.due_date < new Date().toISOString().slice(0, 10);
                    return (
                      <li
                        key={r.id}
                        className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3"
                      >
                        <span className="font-semibold">
                          {DUE_LABEL[r.tax_type] ?? r.tax_type}
                        </span>
                        <span className="text-sm text-muted-foreground">
                          za {monthLabelLower(r.month)}
                        </span>
                        <span className="ml-auto font-bold tabular-nums">
                          {pln(left(r))}
                        </span>
                        <span
                          className={`w-full text-xs sm:w-auto ${overdue ? "font-medium text-red-600" : "text-muted-foreground"}`}
                        >
                          termin {plDate(r.due_date)}
                          {overdue ? " (po terminie)" : ""}
                          {Number(r.paid_amount) > 0.005
                            ? ` · zapłacono ${pln(Number(r.paid_amount))} z ${pln(Number(r.amount))}`
                            : ""}
                        </span>
                        {r.account_number && (
                          <span className="w-full font-mono text-xs text-muted-foreground">
                            rachunek: {r.account_number}
                          </span>
                        )}
                        <span className="flex w-full items-center gap-2">
                          {r.client_paid_at ? (
                            <>
                              <Badge
                                variant="outline"
                                className="border-emerald-200 bg-emerald-50 text-emerald-700"
                              >
                                <CheckCircle2 className="mr-1 h-3.5 w-3.5" />{" "}
                                Zapłaciłeś {plDate(r.client_paid_at)}, czekamy
                                na wyciąg
                              </Badge>
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-7 px-2 text-xs"
                                disabled={paying === r.id}
                                onClick={() => confirmPaid(r, true)}
                              >
                                Cofnij
                              </Button>
                            </>
                          ) : (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 text-xs"
                              disabled={paying === r.id}
                              onClick={() => confirmPaid(r)}
                            >
                              <CheckCircle2 className="mr-1 h-3.5 w-3.5" />{" "}
                              Zapłaciłem
                            </Button>
                          )}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </CardContent>
            </Card>
          )}
        </>
      )}

      {/* Stan kasy (gotówka w firmie) – widzą osoby z dostępem do rachunków (właściciel, księgowa) */}
      <CashSummaryCard
        key={`cash-${activeCompany.id}`}
        companyId={activeCompany.id}
      />

      {/* Limity roczne: zwolnienie z VAT, ryczałt, KPiR → pełne księgi (tylko gdy dotyczą firmy) */}
      {LIMITS_CARD_ENABLED && view.invoices && (
        <ClientLimitsCard
          key={`limits-${activeCompany.id}`}
          companyId={activeCompany.id}
        />
      )}

      {/* Lista faktur po kliknięciu kafla „Sprzedaż” / „Zakupy” */}
      {((openTile === "sales" && view.invoices) ||
        (openTile === "purchases" && view.documents)) && (
        <MonthInvoicesPanel
          kind={openTile}
          month={month}
          data={data}
          onClose={() => setOpenTile(null)}
        />
      )}

      {/* Potwierdzenie kompletu dokumentów */}
      {checklist && !checklist.client_confirmed_complete && (
        <Card className="border-primary/30 bg-primary/[0.03]">
          <CardContent className="p-6">
            <div className="flex flex-col items-center justify-between gap-4 md:flex-row">
              <div className="flex items-center gap-4">
                <div className="rounded-full bg-primary/10 p-3">
                  <CheckCircle2 className="h-6 w-6 text-primary" />
                </div>
                <div>
                  <h3 className="font-semibold">
                    Potwierdź komplet dokumentów
                  </h3>
                  <p className="text-sm text-muted-foreground">
                    Gdy dodasz wszystkie dokumenty za {monthLabelLower(month)},
                    kliknij przycisk obok
                  </p>
                </div>
              </div>
              <Button
                size="lg"
                disabled={openItems.length > 0 || confirming}
                onClick={confirmComplete}
              >
                {confirming ? (
                  <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                ) : (
                  <CheckCircle2 className="mr-2 h-5 w-5" />
                )}
                Potwierdzam komplet dokumentów
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Historia rozliczeń (dawniej osobna zakładka „Rozliczenia”) */}
      {companyId && view.finance && (
        <SettlementsHistory
          companyId={companyId}
          selectedMonth={month}
          onSelectMonth={setMonth}
        />
      )}

      {/* Jak zapłacić */}
      <Dialog
        open={!!openPaymentModal}
        onOpenChange={(open) => !open && setOpenPaymentModal(null)}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Płatność {modalTax?.label}</DialogTitle>
            <DialogDescription>{monthLabel(month)}</DialogDescription>
          </DialogHeader>

          {modalTax && (
            <div className="space-y-4">
              <div className="rounded-xl border border-sky-200 bg-sky-50 p-4 dark:border-sky-500/30 dark:bg-sky-500/10">
                <p className="mb-1 text-sm text-muted-foreground">
                  Kwota do zapłaty
                </p>
                <div className="flex items-center justify-between">
                  <p className="text-2xl font-bold tabular-nums">
                    {pln(Math.max(0, modalTax.amount - modalTax.paidAmount))}
                  </p>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7"
                    onClick={() =>
                      copy(
                        "amount",
                        Math.max(0, modalTax.amount - modalTax.paidAmount)
                          .toFixed(2)
                          .replace(".", ","),
                      )
                    }
                  >
                    {copiedField === "amount" ? (
                      <Check className="h-3.5 w-3.5 text-green-600" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </Button>
                </div>
              </div>

              <div>
                <p className="mb-1 text-sm text-muted-foreground">
                  Termin płatności
                </p>
                <p className="font-semibold">{plDate(modalTax.due)}</p>
              </div>

              {modalTax.account && (
                <div>
                  <p className="mb-1 text-sm text-muted-foreground">
                    Rachunek od księgowej
                  </p>
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-mono text-sm font-semibold">
                      {modalTax.account}
                    </p>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7"
                      onClick={() =>
                        copy("account", modalTax.account!.replace(/\s/g, ""))
                      }
                    >
                      {copiedField === "account" ? (
                        <Check className="h-3.5 w-3.5 text-green-600" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </Button>
                  </div>
                </div>
              )}

              <div className="space-y-2 rounded-xl border bg-muted/40 p-3 text-sm">
                {modalTax.key === "zus" ? (
                  <p>
                    Składki ZUS wpłacasz na{" "}
                    <strong>
                      swój indywidualny numer rachunku składkowego
                    </strong>
                    . Znajdziesz go w PUE/eZUS albo w piśmie z ZUS.
                  </p>
                ) : (
                  <>
                    <p>
                      {modalTax.label} wpłacasz na{" "}
                      <strong>swój mikrorachunek podatkowy</strong>.
                      Wygenerujesz go z NIP-u na stronie podatki.gov.pl.
                    </p>
                    <a
                      href="https://www.podatki.gov.pl/generator-mikrorachunku-podatkowego"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                    >
                      Generator mikrorachunku{" "}
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </>
                )}
              </div>

              <div className="flex gap-2">
                <Button
                  className="flex-1"
                  onClick={() => {
                    toast.success(
                      "Dziękujemy! Księgowa zobaczy płatność po zaksięgowaniu wyciągu.",
                    );
                    setOpenPaymentModal(null);
                  }}
                >
                  <Check className="mr-2 h-4 w-4" />
                  Zapłacone
                </Button>
                <Button
                  variant="outline"
                  className="flex-1"
                  onClick={() => setOpenPaymentModal(null)}
                >
                  Zamknij
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** Biała lista faktur miesiąca na całą szerokość, pod ciemnym nagłówkiem pulpitu (klik w kafel „Sprzedaż” / „Zakupy”). */
function MonthInvoicesPanel({
  kind,
  month,
  data,
  onClose,
}: {
  kind: "sales" | "purchases";
  month: string;
  data: MonthSummary | null;
  onClose: () => void;
}) {
  const router = useRouter();
  const [basis, setBasisState] = useState<SaleBasis>("sale");
  useEffect(() => {
    try {
      if (window.localStorage.getItem(SALE_BASIS_KEY) === "issue")
        setBasisState("issue");
    } catch {}
  }, []);
  const setBasis = (b: SaleBasis) => {
    setBasisState(b);
    try {
      window.localStorage.setItem(SALE_BASIS_KEY, b);
    } catch {}
  };
  // Starsza odpowiedź API bez listy wg daty wystawienia: zostaje lista wg daty sprzedaży
  const byIssue = basis === "issue" && !!data?.sales.issueList;
  const sales = (byIssue ? data?.sales.issueList : data?.sales.list) ?? [];
  const purchases = data?.purchases.list ?? [];
  const isSales = kind === "sales";
  const count = isSales
    ? ((byIssue ? data?.sales.issueCount : data?.sales.count) ?? 0)
    : (data?.purchases.count ?? 0);
  const totals = data?.sales.totals?.[byIssue ? "issue" : "sale"];
  const cash = data?.sales.cash;
  const shown = isSales ? sales.length : purchases.length;
  const more = isSales
    ? "/invoices?tab=sales"
    : `/invoices?tab=purchases&m=${month}`;
  const ROW =
    "cursor-pointer border-t transition-colors hover:bg-row-hover focus-visible:bg-row-hover focus-visible:outline-none [&:hover>td:first-child]:shadow-[inset_3px_0_0_0_var(--row-hover-bar)] [&:focus-visible>td:first-child]:shadow-[inset_3px_0_0_0_var(--row-hover-bar)]";
  const go = (href: string) => router.push(href);
  // Pasek „zapłacone” (sprzedaż bez szkiców), kwoty w PLN
  const paidStats = (() => {
    const rows = isSales
      ? sales
          .filter((i) => i.status === "issued")
          .map((i) => ({
            paid: i.payment_status === "paid",
            amount: Number(i.gross_pln ?? i.gross_total) || 0,
          }))
      : purchases.map((i) => ({
          paid: i.payment_status === "paid",
          amount: Number(i.gross_pln ?? i.gross_amount) || 0,
        }));
    const totalAmount = rows.reduce((a, r) => a + r.amount, 0);
    const paidAmount = rows
      .filter((r) => r.paid)
      .reduce((a, r) => a + r.amount, 0);
    const paid = rows.filter((r) => r.paid).length;
    const pct =
      totalAmount > 0
        ? Math.round((paidAmount / totalAmount) * 100)
        : rows.length
          ? Math.round((paid / rows.length) * 100)
          : 0;
    return { total: rows.length, paid, totalAmount, paidAmount, pct };
  })();
  const payCell = (status: string | null | undefined, show: boolean) => (
    <td className="whitespace-nowrap px-3 py-2.5">
      {show ? (
        <span className={`${PAID_PILL_BASE} ${paidPillClass(status)}`}>
          <PaidPillContent
            status={status}
            paidLabel={isSales ? "zapłacona" : "opłacona"}
          />
        </span>
      ) : (
        <span className="text-xs text-muted-foreground">—</span>
      )}
    </td>
  );
  const keyGo = (href: string) => (e: KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      go(href);
    }
  };

  return (
    <Card id="lista-faktur-miesiaca" className="scroll-mt-4">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <CardTitle className="text-lg">
              {isSales ? "Sprzedaż" : "Zakupy"}
            </CardTitle>
            <CardDescription>
              {isSales
                ? `Faktury sprzedaży (aplikacja i KSeF) ${byIssue ? "за датою виставлення" : "за датою продажу"}`
                : "Faktury kosztowe (KSeF, zdjęcia, e-mail)"}
              : {monthLabelLower(month)} · {count}{" "}
              {count === 1 ? "faktura" : "faktur"}
            </CardDescription>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Button variant="outline" size="sm" asChild>
              <Link href={more}>
                Wszystkie
                <ArrowRight className="ml-1 h-4 w-4" />
              </Link>
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              onClick={onClose}
              aria-label="Zamknij listę"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>
        {isSales && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <div
              role="radiogroup"
              aria-label="Місяць продажу за"
              className="inline-flex rounded-lg bg-muted p-0.5 text-sm"
            >
              {(
                [
                  ["sale", "За датою продажу"],
                  ["issue", "За датою виставлення"],
                ] as const
              ).map(([b, label]) => (
                <button
                  key={b}
                  type="button"
                  role="radio"
                  aria-checked={basis === b}
                  onClick={() => setBasis(b)}
                  className={`rounded-md px-3 py-1.5 font-medium transition-colors ${basis === b ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
                >
                  {label}
                </button>
              ))}
            </div>
            {totals && (
              <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1 text-sm tabular-nums">
                <span className="text-muted-foreground">
                  Разом без ПДВ{" "}
                  <span className="font-semibold text-foreground">
                    {pln(totals.net)}
                  </span>
                </span>
                <span className="text-muted-foreground">
                  ПДВ{" "}
                  <span className="font-medium text-foreground">
                    {pln(totals.vat)}
                  </span>
                </span>
                <span className="text-muted-foreground">
                  Разом з ПДВ{" "}
                  <span className="font-bold text-foreground">
                    {pln(totals.gross)}
                  </span>
                </span>
              </div>
            )}
          </div>
        )}
        {isSales && totals && cash?.reports ? (
          <p className="mt-1 text-right text-xs text-muted-foreground">
            Суми з рахунків. Касовий апарат цього місяця: без ПДВ{" "}
            {pln(cash.net)}, з ПДВ {pln(cash.gross)} (враховано в плитці
            продажу).
          </p>
        ) : null}
        {paidStats.total > 0 && (
          <div className="mt-3 rounded-xl bg-emerald-50 px-4 py-3 ring-1 ring-emerald-600/15 dark:bg-emerald-500/10 dark:ring-emerald-400/20">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm">
              <p className="flex items-center gap-2 font-medium text-emerald-800 dark:text-emerald-300">
                <CheckCircle2 className="h-4 w-4" />
                {paidStats.paid === paidStats.total
                  ? isSales
                    ? "Wszystkie faktury zapłacone – brawo!"
                    : "Wszystkie faktury opłacone – brawo!"
                  : `${isSales ? "Zapłacone przez klientów" : "Opłacone"}: ${paidStats.paid} z ${paidStats.total}`}
              </p>
              <p className="tabular-nums text-emerald-800/80 dark:text-emerald-300/80">
                {pln(paidStats.paidAmount)} z {pln(paidStats.totalAmount)}
              </p>
            </div>
            <div
              className="mt-2 h-2 overflow-hidden rounded-full bg-emerald-600/15"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={paidStats.pct}
            >
              <div
                className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-emerald-600 transition-[width] duration-700"
                style={{ width: `${paidStats.pct}%` }}
              />
            </div>
          </div>
        )}
      </CardHeader>
      <CardContent className="px-0 pb-2 sm:px-0">
        {shown === 0 ? (
          <div className="py-8 text-center text-muted-foreground">
            {isSales ? (
              <FileText className="mx-auto mb-2 h-8 w-8 opacity-50" />
            ) : (
              <FileDown className="mx-auto mb-2 h-8 w-8 opacity-50" />
            )}
            <p className="text-sm">
              {isSales
                ? "Brak faktur sprzedaży w tym miesiącu"
                : "Brak faktur zakupowych w tym miesiącu"}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-muted-foreground">
                  <th className="px-6 py-2 font-medium">
                    {isSales ? "Nabywca" : "Dostawca"}
                  </th>
                  <th className="px-3 py-2 font-medium">Numer</th>
                  <th className="px-3 py-2 font-medium">
                    {isSales
                      ? byIssue
                        ? "Дата виставлення"
                        : "Дата продажу"
                      : "Data"}
                  </th>
                  <th className="hidden px-3 py-2 font-medium md:table-cell">
                    Źródło
                  </th>
                  <th className="px-3 py-2 font-medium">Płatność</th>
                  <th className="hidden px-3 py-2 text-right font-medium sm:table-cell">
                    Netto
                  </th>
                  <th className="px-6 py-2 text-right font-medium">Brutto</th>
                </tr>
              </thead>
              <tbody>
                {isSales
                  ? sales.map((inv) => {
                      const href =
                        inv.source === "ksef"
                          ? `/ksef/${inv.id}`
                          : `/invoices/sales/${inv.id}`;
                      return (
                        <tr
                          key={`${inv.source}-${inv.id}`}
                          tabIndex={0}
                          className={`${ROW} ${inv.status === "issued" && inv.payment_status === "paid" ? PAID_ROW : ""}`}
                          onClick={() => go(href)}
                          onKeyDown={keyGo(href)}
                        >
                          <td className="max-w-[18rem] truncate px-6 py-2.5 font-medium">
                            {inv.buyer_name ?? "-"}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5">
                            {inv.number ?? "Szkic"}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground">
                            {byIssue
                              ? plDate(inv.issue_date)
                              : plDate(inv.sale_date || inv.issue_date)}
                            {inv.sale_date &&
                              inv.sale_date !== inv.issue_date && (
                                <span className="block text-[11px]">
                                  {byIssue
                                    ? `прод. ${plDate(inv.sale_date)}`
                                    : `вист. ${plDate(inv.issue_date)}`}
                                </span>
                              )}
                          </td>
                          <td className="hidden whitespace-nowrap px-3 py-2.5 text-muted-foreground md:table-cell">
                            {inv.source === "ksef" ? "KSeF" : "aplikacja"}
                          </td>
                          {payCell(inv.payment_status, inv.status === "issued")}
                          <td className="hidden whitespace-nowrap px-3 py-2.5 text-right tabular-nums sm:table-cell">
                            {pln(inv.net)}
                          </td>
                          <td className="whitespace-nowrap px-6 py-2.5 text-right font-semibold tabular-nums">
                            {pln(inv.gross_total, inv.currency || "UAH")}
                          </td>
                        </tr>
                      );
                    })
                  : purchases.map((inv) => {
                      const href = `/ksef/${inv.id}?from=invoices`;
                      return (
                        <tr
                          key={inv.id}
                          tabIndex={0}
                          className={`${ROW} ${inv.payment_status === "paid" ? PAID_ROW : ""}`}
                          onClick={() => go(href)}
                          onKeyDown={keyGo(href)}
                        >
                          <td className="max-w-[18rem] truncate px-6 py-2.5 font-medium">
                            {inv.seller_name ?? "-"}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5">
                            {inv.invoice_number ?? "-"}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground">
                            {plDate(inv.issue_date)}
                          </td>
                          <td className="hidden whitespace-nowrap px-3 py-2.5 text-muted-foreground md:table-cell">
                            {inv.origin === "photo"
                              ? "zdjęcie / e-mail"
                              : inv.origin === "misk"
                                ? "MiSK"
                                : "KSeF"}
                          </td>
                          {payCell(inv.payment_status, true)}
                          <td className="hidden whitespace-nowrap px-3 py-2.5 text-right tabular-nums sm:table-cell">
                            {pln(inv.net)}
                          </td>
                          <td className="whitespace-nowrap px-6 py-2.5 text-right font-semibold tabular-nums">
                            {pln(inv.gross_amount, inv.currency || "UAH")}
                          </td>
                        </tr>
                      );
                    })}
              </tbody>
            </table>
            {count > shown && (
              <p className="border-t px-6 pt-2 text-xs text-muted-foreground">
                Pokazano {shown} z {count}. Resztę zobaczysz po kliknięciu
                „Wszystkie”.
              </p>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/** Lista faktur pod kafelkiem „Sprzedaż” / „Zakupy” / „VAT (szacunek)” na pulpicie. */
function MonthTilePanel({
  kind,
  month,
  data,
  onClose,
}: {
  kind: "sales" | "purchases" | "vat" | "tax";
  month: string;
  data: MonthSummary | null;
  onClose: () => void;
}) {
  const sales = data?.sales.list ?? [];
  // VAT należny wg daty wystawienia
  const vatSales = data?.sales.vatList ?? sales;
  const purchases = data?.purchases.list ?? [];
  const t = data?.incomeTax;
  const title =
    kind === "sales"
      ? "Faktury sprzedaży"
      : kind === "purchases"
        ? "Faktury zakupowe"
        : kind === "vat"
          ? "Zestawienie VAT"
          : `${t?.label ?? "Podatek"} (szacunek)`;
  const more =
    kind === "tax"
      ? { href: "/rozliczenie", label: "Rozliczenie miesiąca i zaliczki" }
      : kind === "sales"
        ? {
            href: "/invoices?tab=sales",
            label: "Wszystkie w Faktury → Sprzedaż",
          }
        : kind === "purchases"
          ? {
              href: `/invoices?tab=purchases&m=${month}`,
              label: "Wszystkie w Faktury → Zakupy",
            }
          : { href: "/invoices/vat", label: "Rejestr VAT i JPK" };

  const saleRow = (inv: (typeof sales)[number], showVat: boolean) => (
    <li key={`s-${inv.source}-${inv.id}`}>
      <Link
        href={
          inv.source === "ksef"
            ? `/ksef/${inv.id}`
            : `/invoices/sales/${inv.id}`
        }
        className="flex items-center justify-between gap-3 rounded-lg px-2.5 py-2 transition-colors hover:bg-white/[0.08]"
      >
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium text-white/90">
            {inv.buyer_name ?? "-"}
          </span>
          <span className="block truncate text-xs text-white/50">
            {inv.number ?? "Szkic"} ·{" "}
            {showVat || !inv.sale_date || inv.sale_date === inv.issue_date
              ? plDate(inv.issue_date)
              : `продаж ${plDate(inv.sale_date)}`}
            {inv.source === "ksef" ? " · KSeF" : ""}
          </span>
        </span>
        <span className="shrink-0 text-right text-sm font-semibold tabular-nums text-white/90">
          {showVat ? pln(inv.vat) : pln(inv.gross_total, inv.currency || "UAH")}
          {showVat && (
            <span className="block text-[11px] font-normal text-white/45">
              VAT należny
            </span>
          )}
        </span>
      </Link>
    </li>
  );
  const purchaseRow = (inv: (typeof purchases)[number], showVat: boolean) => (
    <li key={`p-${inv.id}`}>
      <Link
        href={`/ksef/${inv.id}?from=invoices`}
        className="flex items-center justify-between gap-3 rounded-lg px-2.5 py-2 transition-colors hover:bg-white/[0.08]"
      >
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium text-white/90">
            {inv.seller_name ?? "-"}
          </span>
          <span className="block truncate text-xs text-white/50">
            {inv.invoice_number ?? "-"} · {plDate(inv.issue_date)} ·{" "}
            {inv.origin === "photo"
              ? "zdjęcie / e-mail"
              : inv.origin === "misk"
                ? "MiSK"
                : "KSeF"}
          </span>
        </span>
        <span className="shrink-0 text-right text-sm font-semibold tabular-nums text-white/90">
          {showVat
            ? pln(inv.vat)
            : pln(inv.gross_amount, inv.currency || "UAH")}
          {showVat && (
            <span className="block text-[11px] font-normal text-white/45">
              VAT naliczony
            </span>
          )}
        </span>
      </Link>
    </li>
  );
  const empty = (text: string) => (
    <p className="px-2.5 py-3 text-sm text-white/50">{text}</p>
  );

  return (
    <div className="mt-3 rounded-xl bg-white/[0.06] p-3 ring-1 ring-white/15">
      <div className="mb-1 flex items-center justify-between gap-2 px-1">
        <p className="text-sm font-semibold text-white/90">
          {title}: {monthLabelLower(month)}
        </p>
        <button
          type="button"
          onClick={onClose}
          className="rounded-md p-1 text-white/55 hover:bg-white/10 hover:text-white"
          aria-label="Zwiń listę"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="max-h-80 overflow-y-auto">
        {kind === "sales" &&
          (sales.length ? (
            <ul>{sales.map((i) => saleRow(i, false))}</ul>
          ) : (
            empty("Brak faktur sprzedaży w tym miesiącu")
          ))}
        {kind === "purchases" &&
          (purchases.length ? (
            <ul>{purchases.map((i) => purchaseRow(i, false))}</ul>
          ) : (
            empty("Brak faktur zakupowych w tym miesiącu")
          ))}
        {kind === "tax" && t && (
          <div className="space-y-1 px-2.5 py-1 text-sm text-white/80 tabular-nums">
            <p className="flex justify-between gap-3">
              <span>
                Przychód (sprzedaż netto
                {data?.sales.cash?.reports ? " z kasą" : ""})
              </span>
              <span>{pln(t.revenue)}</span>
            </p>
            {t.base !== "revenue" && (
              <>
                <p className="flex justify-between gap-3">
                  <span>Koszty (zakupy {t.vatPayer ? "netto" : "brutto"})</span>
                  <span>− {pln(t.costs)}</span>
                </p>
                <p className="flex justify-between gap-3 border-t border-white/10 pt-1 font-medium text-white/90">
                  <span>{t.income < 0 ? "Strata" : "Dochód"}</span>
                  <span>{pln(t.income)}</span>
                </p>
              </>
            )}
            <p className="flex justify-between gap-3">
              <span>Stawka</span>
              <span>
                {t.base === "none"
                  ? "—"
                  : `${(t.rate * 100).toLocaleString("pl-PL", { maximumFractionDigits: 2 })}%`}
              </span>
            </p>
            <p className="flex justify-between gap-3 border-t border-white/10 pt-1 font-semibold text-white">
              <span>{t.label} (szacunek)</span>
              <span>{pln(t.tax)}</span>
            </p>
            <p className="pt-2 text-xs text-white/50">
              Szacunek tylko z faktur tego miesiąca (bez wynagrodzeń, ZUS,
              amortyzacji i strat z lat ubiegłych). Zaliczkę liczy się
              narastająco od początku roku, więc kwota do zapłaty może być inna.
              {t.note ? ` ${t.note}.` : ""}
            </p>
          </div>
        )}
        {kind === "vat" && (
          <>
            <p className="px-2.5 pt-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/45">
              VAT należny (sprzedaż)
            </p>
            {vatSales.length ? (
              <ul>
                {vatSales
                  .filter((i) => i.status === "issued")
                  .map((i) => saleRow(i, true))}
              </ul>
            ) : (
              empty("Brak faktur sprzedaży")
            )}
            {data?.sales.cash?.reports ? (
              <p className="flex justify-between gap-3 px-2.5 py-2 text-sm text-white/80">
                <span>Kasa fiskalna ({data.sales.cash.reports} rap.)</span>
                <span className="font-semibold tabular-nums">
                  {pln(data.sales.cash.vat)}
                </span>
              </p>
            ) : null}
            <p className="mt-2 px-2.5 pt-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/45">
              VAT naliczony (zakupy)
            </p>
            {purchases.length ? (
              <ul>{purchases.map((i) => purchaseRow(i, true))}</ul>
            ) : (
              empty("Brak faktur zakupowych")
            )}
          </>
        )}
      </div>
      <div className="mt-2 flex justify-end border-t border-white/10 px-1 pt-2">
        <Link
          href={more.href}
          className="inline-flex items-center gap-1 text-sm font-medium text-white/80 hover:text-white hover:underline"
        >
          {more.label}
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    </div>
  );
}
