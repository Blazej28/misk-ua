"use client";
import { createEditGuard, handleEditConflict } from "@/lib/edit-conflict";
import { PersonOverlapAlert, WorkerOverlapNote } from "@/components/hr/person-overlaps";
import { PO } from "@/lib/hr/person-overlap/texts";
import { PeselHint } from "@/components/hr/pesel-hint";
import { AddressAutocomplete } from "@/components/ui/address-autocomplete";
import { birthDateAfterPeselChange } from "@/lib/hr/pesel";
import { checkContractPeriod, plDate } from "@/lib/hr/contract-period";
import { InfoTip } from '@/components/personal/info-tip'

import { SiteHoursHints } from "@/components/site-workers/payroll-hints";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  AlertTriangle,
  ClipboardList,
  Copy,
  Globe,
  Loader2,
  Mic,
  MicOff,
  Pencil,
  Plus,
  Printer,
  Save,
  Sparkles,
  Stethoscope,
  CalendarRange,
  Trash2,
  Camera,
  UserPlus,
  Users,
} from "lucide-react";
import { useApp } from "@/lib/context";
import { api } from "@/components/invoicing/api";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  MONTHS_PL,
  defaultIssueDate,
  parsePeriod,
  workingDaysInMonth,
} from "@/lib/hr/attendance/calendar";
import { fmtHours } from "@/lib/hr/attendance/schedule";
import {
  fmtMoney,
  isUnder26,
  MIN_HOURLY_RATE_2026,
} from "@/lib/hr/attendance/bill";
import { exactTotal, type MonthRow } from "@/lib/hr/attendance/rows";
import { computeRow } from "@/lib/hr/attendance/compute";
import { WorkerDocuments } from "@/components/hr/worker-documents";
import { keepUntilYear } from "@/lib/hr/documents/kinds";
import { endingContracts } from "@/lib/hr/attendance/contracts";
import {
  medicalAlerts,
  medicalRequired,
  medicalStatus,
  medicalText,
} from "@/lib/hr/attendance/medical";
import type { MonthResponse, Worker } from "@/lib/hr/attendance/types";
import { LegalizationFields } from "@/components/hr/legalization-fields";
import { ZusPersonFields } from "@/components/hr/zus-person-fields";
import {
  legalAlerts,
  legalStatus,
  legalText,
} from "@/lib/hr/legalization/assess";
import { todayPl } from "@/lib/hr/attendance/medical";
import { useModuleEnabled } from "@/lib/use-company-access";
import {
  CONTRACT_TYPES,
  contractLabel,
  hasAttendanceList,
  hasBill,
  inMonthlySheet,
} from "@/lib/hr/contract-types";

const currentPeriod = () => {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - (new Date().getDate() <= 15 ? 1 : 0));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};
const periodLabel = (p: string) => {
  const x = parsePeriod(p);
  return x ? `${MONTHS_PL[x.month - 1]} ${x.year}` : p;
};
const newRow = (w: Worker, hours?: number): MonthRow => ({
  worker_id: w.id,
  hours: hours ?? Number(w.default_hours ?? 0),
  mode: "random",
  absences: "",
  start_time: "08:00",
  max_daily: 8,
  ...(w.contract_type === "task_order" ? { amount: 0 } : {}),
});

export default function AttendancePage() {
  const { activeCompany } = useApp();
  const companyId = activeCompany?.id;
  const legalOn = useModuleEnabled(companyId, "legalization");
  const [period, setPeriod] = useState(currentPeriod());
  const [data, setData] = useState<MonthResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<MonthRow[]>([]);
  const [issueDate, setIssueDate] = useState("");
  const [place, setPlace] = useState("");
  const [employerName, setEmployerName] = useState("");
  const [employerAddress, setEmployerAddress] = useState("");
  const [firstNumber, setFirstNumber] = useState(1);
  const [text, setText] = useState("");
  const [parsing, setParsing] = useState(false);
  const [unmatched, setUnmatched] = useState<string[]>([]);
  const [mismatched, setMismatched] = useState<string[]>([]);
  const [reading, setReading] = useState(false);
  const [openDays, setOpenDays] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [editing, setEditing] = useState<Partial<Worker> | null>(null);
  const [tab, setTab] = useState("month");

  const load = useCallback(async () => {
    if (!companyId) return;
    setLoading(true);
    try {
      const r = await api<MonthResponse>(
        `/api/hr/attendance/months?companyId=${encodeURIComponent(companyId)}&period=${period}`,
      );
      setData(r);
      const m = r.month;
      setRows(m?.rows ?? []);
      setIssueDate(m?.issue_date ?? defaultIssueDate(period));
      setPlace(m?.place ?? r.defaults.place);
      setEmployerName(m?.employer_name ?? r.defaults.employer_name);
      setEmployerAddress(m?.employer_address ?? r.defaults.employer_address);
      setFirstNumber(m?.first_number ?? 1);
      setText(m?.source_text ?? "");
      setUnmatched([]);
      setDirty(false);
      if (r.workers.length === 0) setTab("workers");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [companyId, period]);

  useEffect(() => {
    load();
  }, [load]);

  // Wejście z „Pracowników” / „Dodaj pracownika”: ?tab=workers&add=1 albo &edit=<id>
  const [linkHandled, setLinkHandled] = useState(false);
  useEffect(() => {
    if (linkHandled || !data) return;
    setLinkHandled(true);
    const sp = new URLSearchParams(window.location.search);
    if (sp.get("tab") === "workers") setTab("workers");
    if (sp.get("add"))
      setEditing({
        hourly_rate: MIN_HOURLY_RATE_2026,
        pit2: true,
        active: true,
      });
    const editId = sp.get("edit");
    const w = editId ? data.workers.find((x) => x.id === editId) : null;
    if (w) setEditing(w);
  }, [data, linkHandled]);

  const workers = useMemo(() => data?.workers ?? [], [data]);
  const byId = useMemo(() => new Map(workers.map((w) => [w.id, w])), [workers]);

  const sortedRows = useMemo(
    () =>
      [...rows]
        .filter((r) => {
          const w = byId.get(r.worker_id);
          return !!w && inMonthlySheet(w.contract_type);
        })
        .sort((a, b) => {
          const wa = byId.get(a.worker_id)!;
          const wb = byId.get(b.worker_id)!;
          return (
            wa.last_name.localeCompare(wb.last_name, "pl") ||
            wa.first_name.localeCompare(wb.first_name, "pl")
          );
        }),
    [rows, byId],
  );

  const calc = useMemo(() => {
    const out = new Map<string, ReturnType<typeof computeRow>>();
    for (const r of sortedRows) {
      const w = byId.get(r.worker_id)!;
      const { schedule, bill } = computeRow(
        period,
        r,
        w,
        issueDate || defaultIssueDate(period),
      );
      out.set(r.worker_id, { schedule, bill });
    }
    return out;
  }, [sortedRows, byId, period, issueDate]);

  const totals = useMemo(() => {
    let hours = 0;
    let gross = 0;
    let pay = 0;
    calc.forEach((c, id) => {
      const t = byId.get(id)?.contract_type;
      if (hasAttendanceList(t)) hours += c.schedule.total;
      if (!hasBill(t)) return;
      gross += c.bill.gross;
      pay += c.bill.toPay;
    });
    return { hours, gross, pay };
  }, [calc, byId]);

  // numer rachunku tylko dla osób, które go dostają (umowa o pracę – bez rachunku)
  const billNo = useMemo(() => {
    const out = new Map<string, number>();
    let n = firstNumber;
    for (const r of sortedRows)
      if (hasBill(byId.get(r.worker_id)?.contract_type))
        out.set(r.worker_id, n++);
    return out;
  }, [sortedRows, byId, firstNumber]);

  const update = (id: string, patch: Partial<MonthRow>) => {
    setRows((rs) =>
      rs.map((r) => (r.worker_id === id ? { ...r, ...patch } : r)),
    );
    setDirty(true);
  };

  const addAllActive = () => {
    const have = new Set(rows.map((r) => r.worker_id));
    const add = workers
      .filter(
        (w) => w.active && inMonthlySheet(w.contract_type) && !have.has(w.id),
      )
      .map((w) => newRow(w));
    if (!add.length)
      return toast.info("Wszystkie aktywne osoby są już na liście");
    setRows((rs) => [...rs, ...add]);
    setDirty(true);
  };

  const copyPrevious = () => {
    const prev = data?.defaults.previous_rows ?? [];
    if (!prev.length) return toast.info("Brak poprzedniego miesiąca");
    setRows(
      prev
        .filter((r) => {
          const w = byId.get(r.worker_id);
          return !!w?.active && inMonthlySheet(w.contract_type);
        })
        .map((r) => ({ ...r, absences: "" })),
    );
    setDirty(true);
    toast.success(
      `Skopiowano osoby i godziny z ${periodLabel(data!.defaults.previous_period!)}`,
    );
  };

  const parse = async () => {
    if (!companyId || !text.trim()) return;
    setParsing(true);
    try {
      const r = await api<{
        rows: MonthRow[];
        unmatched: string[];
        usedAi: boolean;
      }>("/api/hr/attendance/parse", {
        method: "POST",
        body: JSON.stringify({ company_id: companyId, period, text }),
      });
      setRows((prev) => {
        const map = new Map(prev.map((x) => [x.worker_id, x]));
        for (const x of r.rows) {
          // umowa o dzieło: podana liczba to kwota brutto, nie godziny
          const row =
            byId.get(x.worker_id)?.contract_type === "task_order"
              ? { ...x, amount: x.hours, hours: 0 }
              : x;
          map.set(x.worker_id, { ...(map.get(x.worker_id) ?? row), ...row });
        }
        return [...map.values()];
      });
      setUnmatched(r.unmatched);
      setDirty(true);
      toast.success(
        `${r.usedAi ? "AI odczytała" : "Odczytano"} ${r.rows.length} ${r.rows.length === 1 ? "osobę" : "osób"}`,
      );
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setParsing(false);
    }
  };

  /** Zdjęcie / PDF listy obecności → AI czyta dni i godziny → wiersze „dzień po dniu” do sprawdzenia. */
  const readFile = async (file: File) => {
    if (!companyId) return;
    setReading(true);
    try {
      const upload = file.type.startsWith("image/")
        ? await shrinkImage(file)
        : file;
      if (upload.size > 4 * 1024 * 1024)
        throw new Error("Plik może mieć najwyżej 4 MB");
      const fd = new FormData();
      fd.append("company_id", companyId);
      fd.append("period", period);
      fd.append("file", upload, file.name);
      const res = await fetch("/api/hr/attendance/parse-file", {
        method: "POST",
        body: fd,
      });
      const r = (await res.json().catch(() => ({}))) as {
        error?: string;
        rows?: MonthRow[];
        unmatched?: string[];
        mismatched?: string[];
        docPeriod?: string | null;
      };
      if (!res.ok) throw new Error(r.error || `Błąd ${res.status}`);
      const got = r.rows ?? [];
      setRows((prev) => {
        const map = new Map(prev.map((x) => [x.worker_id, x]));
        for (const x of got)
          map.set(x.worker_id, {
            ...(map.get(x.worker_id) ?? x),
            ...x,
            absences: "",
          });
        return [...map.values()];
      });
      setUnmatched(r.unmatched ?? []);
      setMismatched(r.mismatched ?? []);
      setDirty(true);
      if (got.length === 1) setOpenDays(got[0].worker_id);
      if (r.docPeriod && r.docPeriod !== period)
        toast.warning(
          `Na liście jest miesiąc ${periodLabel(r.docPeriod)}, a wybrany jest ${periodLabel(period)}. Sprawdź miesiąc.`,
        );
      toast.success(
        got.length
          ? `AI odczytała godzin z listy: ${got.length} ${got.length === 1 ? "osoba" : "os."}. Sprawdź dni przed wydrukiem.`
          : "Nie znalazłam na liście osób z kartoteki",
      );
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setReading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const setDayHours = (r: MonthRow, day: number, value: string) => {
    const hours = Math.max(0, Math.min(24, Number(value.replace(",", ".")) || 0));
    const days = (r.days ?? []).filter((d) => d.day !== day);
    if (hours > 0) {
      const old = r.days?.find((d) => d.day === day);
      // zmieniona liczba godzin: godzina końca liczy się od nowa
      days.push({ day, hours, from: old?.from ?? null, to: old && old.hours === hours ? old.to : null });
    }
    days.sort((a, b) => a.day - b.day);
    update(r.worker_id, { days, hours: exactTotal(days) });
  };

  const save = async () => {
    if (!companyId) return false;
    setSaving(true);
    try {
      await api("/api/hr/attendance/months", {
        method: "PUT",
        body: JSON.stringify({
          company_id: companyId,
          period,
          issue_date: issueDate || null,
          place,
          employer_name: employerName,
          employer_address: employerAddress,
          first_number: firstNumber,
          rows: sortedRows,
          source_text: text || null,
        }),
      });
      setDirty(false);
      return true;
    } catch (e) {
      toast.error((e as Error).message);
      return false;
    } finally {
      setSaving(false);
    }
  };

  const print = async (docs: "all" | "lists" | "bills") => {
    if (!sortedRows.length) return toast.error("Dodaj osoby do listy");
    if (!(await save())) return;
    window.open(`/hr/attendance/print?period=${period}&docs=${docs}`, "_blank");
  };

  const ending = endingContracts(workers);
  const medical = medicalAlerts(workers);
  const legal = legalOn ? legalAlerts(workers, todayPl()) : [];
  const warnings = sortedRows.filter(
    (r) =>
      r.mode !== "exact" && (calc.get(r.worker_id)?.schedule.missing ?? 0) > 0,
  );
  const workDays = workingDaysInMonth(period);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold">Listy obecności i rachunki <InfoTip icon="help" label="Co tu widać?">Co miesiąc: wpisz lub podyktuj osoby i godziny, a aplikacja przygotuje
          listy obecności i rachunki do druku i podpisu.</InfoTip></h1>
      </div>

      <SiteHoursHints companyId={companyId} period={period} />

      {ending.length > 0 && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
          <div className="flex items-center gap-2 font-medium">
            <AlertTriangle className="h-4 w-4" /> Kończące się umowy
          </div>
          <ul className="mt-1 space-y-0.5">
            {ending.map((e) => (
              <li key={e.worker.id}>
                <button
                  className="underline hover:text-primary"
                  onClick={() => setEditing(e.worker)}
                >
                  {e.worker.last_name} {e.worker.first_name}
                </button>
                :{" "}
                {e.days < 0
                  ? "umowa wygasła"
                  : e.days === 0
                    ? "kończy się dziś"
                    : `kończy się za ${e.days} dni`}{" "}
                ({e.worker.contract_end!.split("-").reverse().join(".")})
              </li>
            ))}
          </ul>
        </div>
      )}

      {medical.length > 0 && (
        <div className="rounded-lg border border-rose-300 bg-rose-50 p-3 text-sm text-rose-900 dark:border-rose-800 dark:bg-rose-950 dark:text-rose-100">
          <div className="flex items-center gap-2 font-medium">
            <Stethoscope className="h-4 w-4" /> Badania lekarskie
          </div>
          <ul className="mt-1 space-y-0.5">
            {medical.map((m) => (
              <li key={m.worker.id}>
                <button
                  className="underline hover:text-primary"
                  onClick={() => setEditing(m.worker)}
                >
                  {m.worker.last_name} {m.worker.first_name}
                </button>
                : {medicalText(m, m.worker.medical_exam_valid_until)}
              </li>
            ))}
          </ul>
        </div>
      )}

      {legal.length > 0 && (
        <div className="rounded-lg border border-rose-300 bg-rose-50 p-3 text-sm text-rose-900 dark:border-rose-800 dark:bg-rose-950 dark:text-rose-100">
          <div className="flex items-center gap-2 font-medium">
            <Globe className="h-4 w-4" /> Legalizacja cudzoziemców
          </div>
          <ul className="mt-1 space-y-0.5">
            {legal.map((m) => (
              <li key={m.worker.id}>
                <button
                  className="underline hover:text-primary"
                  onClick={() => setEditing(m.worker)}
                >
                  {m.worker.last_name} {m.worker.first_name}
                </button>
                : {legalText(m)}
              </li>
            ))}
          </ul>
        </div>
      )}

      <PersonOverlapAlert companyId={companyId} />

      <Tabs value={tab} onValueChange={setTab}>
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <Label htmlFor="period" className="text-sm text-muted-foreground">
              Miesiąc
            </Label>
            <Input
              id="period"
              type="month"
              value={period}
              onChange={(e) => e.target.value && setPeriod(e.target.value)}
              className="w-44"
            />
          </div>
          <TabsList>
            <TabsTrigger value="month">
              <ClipboardList className="mr-2 h-4 w-4" /> Godziny i wydruk
            </TabsTrigger>
            <TabsTrigger value="workers">
              <Users className="mr-2 h-4 w-4" /> Kartoteka ({workers.length})
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="month" className="space-y-6">
          {loading ? (
            <div className="flex justify-center p-10">
              <Loader2 className="h-6 w-6 animate-spin" />
            </div>
          ) : (
            <>
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-lg">
                    <Sparkles className="h-5 w-5 text-primary" /> Wpisz,
                    podyktuj albo wgraj listę
                  </CardTitle>
                  <CardDescription>
                    Np. „Herus 80, Popov 48 od 15-go po 4 godziny, Linova 160
                    urlop 5–9, reszta 160”. Weekendy, święta ({workDays} dni
                    roboczych w tym miesiącu), urlopy i dni wolne ustawią się
                    same. Masz listę obecności z godzinami? Wgraj zdjęcie albo
                    PDF – AI przepisze dni i godziny, a rachunek policzy się
                    wg stawki z umowy.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="relative">
                    <Textarea
                      value={text}
                      onChange={(e) => {
                        setText(e.target.value);
                        setDirty(true);
                      }}
                      rows={4}
                      placeholder="Nazwisko i liczba godzin, jedna osoba w linii albo po przecinku…"
                      className="pr-12"
                    />
                    <Dictation
                      onText={(t) =>
                        setText((prev) =>
                          prev ? `${prev.trimEnd()}\n${t}` : t,
                        )
                      }
                    />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      onClick={parse}
                      disabled={parsing || !text.trim() || workers.length === 0}
                    >
                      {parsing ? (
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      ) : (
                        <Sparkles className="mr-2 h-4 w-4" />
                      )}
                      Odczytaj przez AI
                    </Button>
                    <input
                      ref={fileRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp,application/pdf"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void readFile(f);
                      }}
                    />
                    <Button
                      variant="outline"
                      onClick={() => fileRef.current?.click()}
                      disabled={reading || workers.length === 0}
                    >
                      {reading ? (
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      ) : (
                        <Camera className="mr-2 h-4 w-4" />
                      )}
                      {reading ? "Czytam listę…" : "Wgraj listę obecności (zdjęcie/PDF)"}
                    </Button>
                    <Button
                      variant="outline"
                      onClick={addAllActive}
                      disabled={workers.length === 0}
                    >
                      <UserPlus className="mr-2 h-4 w-4" /> Dodaj wszystkich z
                      kartoteki
                    </Button>
                    {data?.defaults.previous_period && (
                      <Button variant="outline" onClick={copyPrevious}>
                        <Copy className="mr-2 h-4 w-4" /> Jak w{" "}
                        {periodLabel(data.defaults.previous_period)}
                      </Button>
                    )}
                  </div>
                  {unmatched.length > 0 && (
                    <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
                      Nie znalazłem w kartotece: {unmatched.join("; ")}. Dodaj
                      te osoby w zakładce Kartoteka i odczytaj ponownie.
                    </div>
                  )}
                  {mismatched.length > 0 && (
                    <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
                      Suma godzin na liście różni się od odczytanych dni:{" "}
                      {mismatched.join("; ")}. Kliknij „Dni” przy osobie i
                      popraw godziny.
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
                  <div>
                    <CardTitle className="text-lg">Osoby i godziny</CardTitle>
                    <CardDescription>
                      {sortedRows.length} os. · {fmtHours(totals.hours)} h ·
                      brutto {fmtMoney(totals.gross)} грн · do wypłaty{" "}
                      {fmtMoney(totals.pay)} грн
                    </CardDescription>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setEditing({
                        hourly_rate: MIN_HOURLY_RATE_2026,
                        pit2: true,
                        active: true,
                      })
                    }
                  >
                    <Plus className="mr-1 h-4 w-4" /> Nowa osoba
                  </Button>
                </CardHeader>
                <CardContent className="space-y-3">
                  {sortedRows.length === 0 ? (
                    <p className="py-6 text-center text-sm text-muted-foreground">
                      Lista jest pusta. Wpisz osoby powyżej albo dodaj
                      wszystkich z kartoteki.
                    </p>
                  ) : (
                    sortedRows.map((r) => {
                      const w = byId.get(r.worker_id)!;
                      const c = calc.get(r.worker_id)!;
                      const dzielo = w.contract_type === "task_order";
                      const bill = hasBill(w.contract_type);
                      return (
                        <div
                          key={r.worker_id}
                          className="grid gap-3 rounded-lg border p-3 lg:grid-cols-[minmax(180px,1.4fr)_90px_150px_minmax(160px,1.4fr)_90px_minmax(150px,1fr)_auto] lg:items-end"
                        >
                          <div className="min-w-0">
                            <div className="text-xs text-muted-foreground">
                              {bill
                                ? `Rachunek nr ${billNo.get(r.worker_id)}`
                                : "Bez rachunku, tylko lista obecności"}
                            </div>
                            <div className="truncate font-medium">
                              {w.last_name} {w.first_name}
                            </div>
                            <div className="flex flex-wrap gap-1 pt-1">
                              {w.contract_type !== "civil_law" && (
                                <Badge variant="outline">
                                  {contractLabel(w.contract_type)}
                                </Badge>
                              )}
                              {bill && c.bill.under26 && (
                                <Badge variant="secondary">do 26 lat</Badge>
                              )}
                              {w.contract_start &&
                                w.contract_start > `${period}-01` && (
                                  <Badge variant="outline">
                                    umowa od{" "}
                                    {w.contract_start
                                      .split("-")
                                      .reverse()
                                      .join(".")}
                                  </Badge>
                                )}
                            </div>
                          </div>
                          {dzielo ? (
                            <>
                              <div className="space-y-1">
                                <Label className="text-xs">Kwota brutto</Label>
                                <Input
                                  inputMode="decimal"
                                  value={String(r.amount ?? 0)}
                                  onChange={(e) =>
                                    update(r.worker_id, {
                                      amount:
                                        Number(
                                          e.target.value.replace(",", "."),
                                        ) || 0,
                                    })
                                  }
                                />
                              </div>
                              <p className="text-sm text-muted-foreground lg:col-span-3">
                                Umowa o dzieło: rachunek na kwotę, bez listy
                                obecności i bez ZUS.
                              </p>
                            </>
                          ) : (
                            <>
                          <div className="space-y-1">
                            <Label className="text-xs">Godziny</Label>
                            <Input
                              inputMode="decimal"
                              value={String(r.mode === "exact" ? exactTotal(r.days) : r.hours)}
                              readOnly={r.mode === "exact"}
                              title={r.mode === "exact" ? "Suma dni z listy – zmień godziny w „Dni”" : undefined}
                              onChange={(e) =>
                                update(r.worker_id, {
                                  hours:
                                    Number(e.target.value.replace(",", ".")) ||
                                    0,
                                })
                              }
                            />
                          </div>
                          <div className="space-y-1">
                            <Label className="text-xs">Układ</Label>
                            <Select
                              value={r.mode}
                              onValueChange={(v) =>
                                update(r.worker_id, {
                                  mode: v as MonthRow["mode"],
                                })
                              }
                            >
                              <SelectTrigger>
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="random">
                                  Losowo 2–10 h dziennie
                                </SelectItem>
                                <SelectItem value="full">
                                  Po {r.max_daily} h od początku
                                </SelectItem>
                                <SelectItem value="even">
                                  Równo na wszystkie dni
                                </SelectItem>
                                {(r.days?.length ?? 0) > 0 && (
                                  <SelectItem value="exact">
                                    Dzień po dniu z listy
                                  </SelectItem>
                                )}
                              </SelectContent>
                            </Select>
                          </div>
                          {r.mode === "exact" ? (
                          <div className="space-y-1">
                            <Label className="text-xs">Dni z listy obecności</Label>
                            <Button
                              variant="outline"
                              className="w-full justify-start"
                              onClick={() =>
                                setOpenDays((o) => (o === r.worker_id ? null : r.worker_id))
                              }
                            >
                              <CalendarRange className="mr-2 h-4 w-4" />
                              Dni ({r.days?.length ?? 0}) – sprawdź i popraw
                            </Button>
                          </div>
                          ) : (
                          <div className="space-y-1">
                            <Label className="text-xs">
                              Urlop / wolne (dni miesiąca)
                            </Label>
                            <Input
                              placeholder="np. 5-9 urlop, 12 wolne"
                              value={r.absences}
                              onChange={(e) =>
                                update(r.worker_id, {
                                  absences: e.target.value,
                                })
                              }
                            />
                          </div>
                          )}
                          <div className="space-y-1">
                            <Label className="text-xs">Od godz.</Label>
                            <Input
                              value={r.start_time}
                              onChange={(e) =>
                                update(r.worker_id, {
                                  start_time: e.target.value,
                                })
                              }
                            />
                          </div>
                            </>
                          )}
                          <div className="text-sm">
                            {bill ? (
                              <>
                                <div>
                                  Brutto <b>{fmtMoney(c.bill.gross)}</b> грн
                                </div>
                                <div className="text-muted-foreground">
                                  Do wypłaty {fmtMoney(c.bill.toPay)} грн
                                </div>
                              </>
                            ) : (
                              <div className="text-muted-foreground">
                                {fmtHours(c.schedule.total)} h na liście
                              </div>
                            )}
                            {c.schedule.missing > 0 && (
                              <div className="flex items-center gap-1 text-amber-600">
                                <AlertTriangle className="h-3.5 w-3.5" />{" "}
                                {r.mode === "exact"
                                  ? `${fmtHours(c.schedule.missing)} h poza okresem umowy (nie liczone)`
                                  : `brakuje miejsca na ${fmtHours(c.schedule.missing)} h`}
                              </div>
                            )}
                          </div>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label="Usuń z listy"
                            onClick={() => {
                              setRows((rs) =>
                                rs.filter((x) => x.worker_id !== r.worker_id),
                              );
                              setDirty(true);
                            }}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                          {r.mode === "exact" && openDays === r.worker_id && (
                            <div className="col-span-full space-y-2 rounded-md bg-muted/40 p-3">
                              <p className="text-xs text-muted-foreground">
                                Godziny odczytane z listy. Popraw liczby, które
                                się nie zgadzają (puste lub 0 = dzień bez
                                pracy). Stawka z umowy:{" "}
                                {fmtMoney(Number(w.hourly_rate))} грн/год.
                              </p>
                              <div className="grid grid-cols-4 gap-2 sm:grid-cols-7 lg:grid-cols-[repeat(16,minmax(0,1fr))]">
                                {c.schedule.days.map((d) => {
                                  const v = r.days?.find((x) => x.day === d.day);
                                  const off = d.kind === "weekend" || d.kind === "holiday";
                                  return (
                                    <label
                                      key={d.day}
                                      className={`flex flex-col gap-0.5 text-[11px] ${off ? "text-rose-600" : "text-muted-foreground"}`}
                                    >
                                      {d.day} {d.weekday.slice(0, 2)}
                                      <Input
                                        inputMode="decimal"
                                        className="h-8 px-1 text-center"
                                        disabled={d.kind === "outside_contract"}
                                        defaultValue={v ? String(v.hours) : ""}
                                        key={`${d.day}-${v?.hours ?? 0}`}
                                        onBlur={(e) => {
                                          if (e.target.value !== (v ? String(v.hours) : ""))
                                            setDayHours(r, d.day, e.target.value);
                                        }}
                                      />
                                    </label>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                  {warnings.length > 0 && (
                    <p className="text-sm text-amber-600">
                      Przy {warnings.length} os. godzin jest więcej niż dni
                      roboczych × limit dzienny. Zmniejsz godziny albo skróć
                      urlop, inaczej część godzin nie trafi na listę ani na
                      rachunek.
                    </p>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">
                    Dane na rachunkach i listach
                  </CardTitle>
                </CardHeader>
                <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                  <div className="space-y-1">
                    <Label>Data rachunków</Label>
                    <Input
                      type="date"
                      value={issueDate}
                      onChange={(e) => (
                        setIssueDate(e.target.value),
                        setDirty(true)
                      )}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>Miejscowość</Label>
                    <Input
                      value={place}
                      onChange={(e) => (
                        setPlace(e.target.value),
                        setDirty(true)
                      )}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>Pierwszy numer rachunku</Label>
                    <Input
                      type="number"
                      min={1}
                      value={firstNumber}
                      onChange={(e) => (
                        setFirstNumber(
                          Math.max(1, Number(e.target.value) || 1),
                        ),
                        setDirty(true)
                      )}
                    />
                  </div>
                  <div className="space-y-1 lg:col-span-2">
                    <Label>Zleceniodawca (nazwa)</Label>
                    <Input
                      value={employerName}
                      onChange={(e) => (
                        setEmployerName(e.target.value),
                        setDirty(true)
                      )}
                    />
                  </div>
                  <div className="space-y-1 sm:col-span-2 lg:col-span-5">
                    <Label>Adres zleceniodawcy</Label>
                    <Input
                      value={employerAddress}
                      onChange={(e) => (
                        setEmployerAddress(e.target.value),
                        setDirty(true)
                      )}
                    />
                  </div>
                </CardContent>
              </Card>

              <div className="sticky bottom-0 z-10 -mx-2 flex flex-wrap items-center justify-end gap-2 rounded-lg border bg-background/95 p-3 backdrop-blur">
                {dirty && (
                  <span className="mr-auto text-sm text-muted-foreground">
                    Niezapisane zmiany
                  </span>
                )}
                <Button
                  variant="outline"
                  onClick={async () =>
                    (await save()) && toast.success("Zapisano")
                  }
                  disabled={saving}
                >
                  {saving ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="mr-2 h-4 w-4" />
                  )}{" "}
                  Zapisz
                </Button>
                <Button
                  variant="outline"
                  onClick={() => print("lists")}
                  disabled={saving}
                >
                  Tylko listy
                </Button>
                <Button
                  variant="outline"
                  onClick={() => print("bills")}
                  disabled={saving}
                >
                  Tylko rachunki
                </Button>
                <Button onClick={() => print("all")} disabled={saving}>
                  <Printer className="mr-2 h-4 w-4" /> Drukuj / PDF wszystko
                </Button>
              </div>
            </>
          )}
        </TabsContent>

        <TabsContent value="workers">
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
              <div>
                <CardTitle className="text-lg">
                  Kartoteka osób
                </CardTitle>
                <CardDescription>
                  Umowa o pracę, zlecenie, o dzieło albo podwykonawca (B2B).
                  Dane wpisuje się raz, potem co miesiąc podajesz tylko godziny
                  lub kwotę. Podwykonawcy B2B rozliczają się fakturą, więc nie
                  trafiają na listy ani rachunki.
                </CardDescription>
              </div>
              <Button
                onClick={() =>
                  setEditing({
                    hourly_rate: MIN_HOURLY_RATE_2026,
                    pit2: true,
                    active: true,
                  })
                }
              >
                <UserPlus className="mr-2 h-4 w-4" /> Dodaj osobę
              </Button>
            </CardHeader>
            <CardContent>
              {workers.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  Kartoteka jest pusta.
                </p>
              ) : (
                <div className="divide-y">
                  {workers.map((w) => (
                    <div
                      key={w.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-3"
                    >
                      <div className="min-w-0">
                        <div className="font-medium">
                          {w.last_name} {w.first_name}
                          {!w.active && (
                            <Badge variant="outline" className="ml-2">
                              {w.archived_at
                                ? `w archiwum (dokumenty do ${keepUntilYear(w.contract_end, w.archived_at.slice(0, 10))} r.)`
                                : "nieaktywna"}
                            </Badge>
                          )}
                        </div>
                        <div className="text-sm text-muted-foreground">
                          {[
                            contractLabel(w.contract_type),
                            w.contract_number && `nr ${w.contract_number}`,
                            w.contract_start &&
                              `od ${w.contract_start.split("-").reverse().join(".")}`,
                            w.contract_end &&
                              `do ${w.contract_end.split("-").reverse().join(".")}`,
                            w.contract_type === "civil_law" &&
                              `${fmtMoney(Number(w.hourly_rate))} грн/год`,
                            w.contract_type === "civil_law" &&
                              isUnder26(w.birth_date, defaultIssueDate(period)) &&
                              "do 26 lat",
                            w.contract_type === "civil_law" &&
                              w.student &&
                              "student",
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </div>
                        {(() => {
                          const ms = medicalStatus(w);
                          const t = medicalText(ms, w.medical_exam_valid_until);
                          if (!t) return null;
                          const bad =
                            ms.status === "missing" || ms.status === "expired";
                          return (
                            <div
                              className={`flex items-center gap-1 text-sm ${bad ? "text-rose-600" : ms.status === "expiring" ? "text-amber-600" : "text-muted-foreground"}`}
                            >
                              <Stethoscope className="h-3.5 w-3.5" /> {t}
                            </div>
                          );
                        })()}
                        {legalOn && (() => {
                          const ls = legalStatus(w, todayPl());
                          const t = legalText(ls);
                          if (!t) return null;
                          const bad =
                            ls.status === "missing" || ls.status === "expired";
                          return (
                            <div
                              className={`flex items-center gap-1 text-sm ${bad ? "text-rose-600" : ls.status === "expiring" ? "text-amber-600" : "text-muted-foreground"}`}
                            >
                              <Globe className="h-3.5 w-3.5" /> {t}
                            </div>
                          );
                        })()}
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setEditing(w)}
                      >
                        <Pencil className="mr-1 h-4 w-4" /> Edytuj
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {editing && companyId && (
        <WorkerDialog
          worker={editing}
          companyId={companyId}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
        />
      )}

      <p className="text-xs text-muted-foreground">
        Rachunki liczone jak w programie kadrowym: składki emerytalna i rentowa
        11,26% (z chorobową 13,71%), zdrowotna 9%, koszty 20%, podatek 12%
        pomniejszony o ulgę z PIT-2 (300 zł), osoby przed 26. rokiem życia bez
        podatku. Wróć do{" "}
        <Link href="/hr" className="underline hover:text-primary">
          Kadr
        </Link>
        .
      </p>
    </div>
  );
}

function WorkerDialog({
  worker,
  companyId,
  onClose,
  onSaved,
}: {
  worker: Partial<Worker>;
  companyId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [w, setW] = useState<Partial<Worker>>(worker);
  const [busy, setBusy] = useState(false);
  // „Ktoś zmienił to w międzyczasie”: liczymy od otwarcia kartoteki
  const [guard] = useState(() => (worker.id ? createEditGuard("attendance_workers", worker.id) : null));
  const set = (k: keyof Worker, v: unknown) => setW((x) => ({ ...x, [k]: v }));
  const legalOn = useModuleEnabled(companyId, "legalization");
  const type = w.contract_type ?? "civil_law";
  const periodCheck = checkContractPeriod(w);
  const period = {
    start: (w.contract_start || w.contract_date || "").slice(0, 10),
    end: (w.contract_end || "").slice(0, 10),
  };

  const submit = async () => {
    setBusy(true);
    try {
      await api("/api/hr/attendance/workers", {
        method: w.id ? "PATCH" : "POST",
        headers: w.id && guard ? guard.headers() : undefined,
        body: JSON.stringify({
          ...w,
          contract_type: type,
          company_id: companyId,
          hourly_rate: Number(String(w.hourly_rate ?? "").replace(",", ".")),
        }),
      });
      toast.success("Zapisano");
      onSaved();
    } catch (e) {
      if (!handleEditConflict(e, { guard: guard ?? undefined, onForce: () => void submit() })) toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!w.id) return;
    setBusy(true);
    try {
      const r = await api<{ archived?: boolean }>(`/api/hr/attendance/workers?id=${w.id}`, { method: "DELETE" });
      toast.success(
        r.archived
          ? "Przeniesiono do archiwum: osoba jest nieaktywna, a jej dokumenty przechowujemy co najmniej 10 lat"
          : "Usunięto z kartoteki",
      );
      onSaved();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const field = (
    k: keyof Worker,
    label: string,
    props: React.ComponentProps<typeof Input> = {},
  ) => (
    <div className="space-y-1">
      <Label>{label}</Label>
      <Input
        value={(w[k] as string | number | null | undefined) ?? ""}
        onChange={(e) => set(k, e.target.value)}
        {...props}
      />
    </div>
  );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{w.id ? "Edytuj osobę" : "Nowa osoba"}</DialogTitle>
        </DialogHeader>
        {w.id && <WorkerOverlapNote companyId={companyId} kind="attendance" id={w.id} />}
        <div className="grid gap-3 sm:grid-cols-2">
          {field("first_name", "Imię")}
          {field("last_name", "Nazwisko")}
          <div className="space-y-1 sm:col-span-2">
            <Label>Rodzaj umowy</Label>
            <Select
              value={type}
              onValueChange={(v) => set("contract_type", v)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CONTRACT_TYPES.map((t) => (
                  <SelectItem key={t} value={t}>
                    {contractLabel(t)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              {type === "civil_law" &&
                "Co miesiąc lista obecności i rachunek do umowy zlecenia."}
              {type === "employment_contract" &&
                "Co miesiąc lista obecności. Bez rachunku, wynagrodzenie idzie z listy płac."}
              {type === "task_order" &&
                "Co miesiąc rachunek do umowy o dzieło na podaną kwotę, bez listy obecności i bez ZUS."}
              {type === "b2b" &&
                "Podwykonawca wystawia fakturę, więc nie trafia na listy obecności ani rachunki."}
            </p>
          </div>
          {field("contract_number", "Numer umowy (np. UZ/2026/15)")}
          <div className="hidden sm:block" />
          <div className="space-y-1">
            {field("pesel", "PESEL", {
              inputMode: "numeric",
              maxLength: 11,
              onChange: (e) => {
                const pesel = e.target.value.replace(/\s/g, "");
                setW((x) => ({
                  ...x,
                  pesel,
                  birth_date:
                    birthDateAfterPeselChange(x.pesel, pesel, x.birth_date) || null,
                }));
              },
            })}
            <PeselHint pesel={w.pesel} birthDate={w.birth_date} />
          </div>
          {field("nip", PO.fieldNip, { inputMode: "numeric", maxLength: 13 })}
          <div className="space-y-1">
            {field("bank_account", PO.fieldBank, { maxLength: 40 })}
            <p className="text-xs text-muted-foreground">{PO.fieldHint}</p>
          </div>
          {field("birth_date", "Data urodzenia (uzupełnia się z PESEL)", {
            type: "date",
          })}
          <div className="space-y-1 sm:col-span-2">
            <Label>Miejsce zamieszkania</Label>
            <AddressAutocomplete
              value={w.address ?? ""}
              onChange={(v) => set("address", v)}
              placeholder="np. Grójecka 127/5 Warszawa albo kod 02-124"
              warnNoPostal
            />
          </div>
          {field("phone", "Telefon (WhatsApp)", { type: "tel" })}
          {field("father_name", "Imię ojca")}
          {field("mother_name", "Imię matki")}
          {field("position", "Stanowisko (na liście obecności)")}
          <div className="space-y-3 rounded-lg border p-3 sm:col-span-2">
            <div className="flex items-center gap-2 font-medium">
              <CalendarRange className="h-4 w-4" /> Okres umowy
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              {field("contract_date", "1. Data zawarcia umowy", { type: "date" })}
              {field("contract_start", "2. Początek pracy (puste = data zawarcia)", {
                type: "date",
              })}
              {field("contract_end", "3. Umowa ważna do (puste = bezterminowo)", {
                type: "date",
              })}
            </div>
            <p className="text-xs text-muted-foreground">
              {period.start
                ? `Umowa trwa od ${plDate(period.start)} ${
                    period.end ? `do ${plDate(period.end)}` : "bezterminowo"
                  }.`
                : "Wpisz datę zawarcia umowy. Gdy praca zaczyna się później, wpisz też początek pracy."}
            </p>
            {periodCheck.error && (
              <p role="alert" className="text-xs font-medium text-destructive">
                {periodCheck.error}
              </p>
            )}
            {periodCheck.warnings.map((m) => (
              <p key={m} className="text-xs font-medium text-amber-700 dark:text-amber-400">
                ⚠ {m}
              </p>
            ))}
          </div>
          {type === "civil_law" &&
            field("hourly_rate", "Stawka za godzinę (грн)", {
              inputMode: "decimal",
            })}
          {hasAttendanceList(type) &&
            field("default_hours", "Zwykle godzin w miesiącu", {
              inputMode: "decimal",
            })}
        </div>
        <div className="space-y-2 rounded-lg border p-3">
          <div className="flex items-center gap-2 font-medium">
            <Stethoscope className="h-4 w-4" /> Badania lekarskie
            {medicalRequired({ contract_type: type }) && (
              <Badge variant="outline">obowiązkowe przy umowie o pracę</Badge>
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {field("medical_exam_date", "Data badania", { type: "date" })}
            {field("medical_exam_valid_until", "Orzeczenie ważne do", {
              type: "date",
            })}
          </div>
          <p className="text-xs text-muted-foreground">
            Przypomnienie w aplikacji i e-mailem przyjdzie 30 i 7 dni przed końcem
            ważności. Skan orzeczenia dodasz niżej w dokumentach jako „Orzeczenie
            lekarskie”{w.id ? "" : " (po zapisaniu osoby)"}.
          </p>
        </div>
        {(type === "civil_law" || type === "employment_contract") && (
          <ZusPersonFields value={w} civil={type === "civil_law"} onChange={(k, v) => set(k, v)} />
        )}
        {legalOn && <LegalizationFields
          value={w}
          onChange={(k, v) => set(k, v)}
        />}
        <div className="grid gap-3 pt-2 sm:grid-cols-2">
          {hasBill(type) && (
            <label className="flex items-center gap-2 text-sm">
              <Switch
                checked={w.pit2 ?? true}
                onCheckedChange={(v) => set("pit2", v)}
              />{" "}
              Złożony PIT-2 (ulga 300 zł)
            </label>
          )}
          {type === "civil_law" && (
            <>
              <label className="flex items-center gap-2 text-sm">
                <Switch
                  checked={!!w.sickness_insurance}
                  onCheckedChange={(v) => set("sickness_insurance", v)}
                />{" "}
                Dobrowolne chorobowe
              </label>
              <label className="flex items-center gap-2 text-sm">
                <Switch
                  checked={!!w.student}
                  onCheckedChange={(v) => set("student", v)}
                />{" "}
                Student / uczeń do 26 lat (bez ZUS)
              </label>
            </>
          )}
          <label className="flex items-center gap-2 text-sm">
            <Switch
              checked={w.active ?? true}
              onCheckedChange={(v) => set("active", v)}
            />{" "}
            Aktywna
          </label>
        </div>
        {w.id && <WorkerDocuments workerId={w.id} onWorkerDate={(k, v) => set(k, v)} />}
        <DialogFooter className="gap-2 sm:justify-between">
          {w.id ? (
            <Button
              variant="ghost"
              className="text-destructive"
              onClick={remove}
              disabled={busy}
            >
              <Trash2 className="mr-2 h-4 w-4" /> Usuń
            </Button>
          ) : (
            <span />
          )}
          <Button
            onClick={submit}
            disabled={busy || !w.first_name || !w.last_name || !!periodCheck.error}
          >
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Zapisz
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* eslint-disable @typescript-eslint/no-explicit-any */
/** Dyktowanie z mikrofonu (Chrome, Edge, Safari). Na telefonie działa też mikrofon klawiatury. */
function Dictation({ onText }: { onText: (t: string) => void }) {
  const [on, setOn] = useState(false);
  const [supported, setSupported] = useState(false);
  const rec = useRef<any>(null);
  useEffect(() => {
    setSupported(
      typeof window !== "undefined" &&
        !!(
          (window as any).SpeechRecognition ||
          (window as any).webkitSpeechRecognition
        ),
    );
  }, []);
  if (!supported) return null;
  const toggle = () => {
    if (on) {
      rec.current?.stop();
      return;
    }
    const SR =
      (window as any).SpeechRecognition ||
      (window as any).webkitSpeechRecognition;
    const r = new SR();
    r.lang = "pl-PL";
    r.continuous = true;
    r.interimResults = false;
    r.onresult = (e: any) => {
      for (let i = e.resultIndex; i < e.results.length; i++)
        if (e.results[i].isFinal) onText(e.results[i][0].transcript.trim());
    };
    r.onend = () => setOn(false);
    r.onerror = () => setOn(false);
    rec.current = r;
    r.start();
    setOn(true);
  };
  return (
    <Button
      type="button"
      size="icon"
      variant={on ? "destructive" : "ghost"}
      className="absolute right-2 top-2"
      aria-label={on ? "Zatrzymaj dyktowanie" : "Dyktuj"}
      onClick={toggle}
    >
      {on ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
    </Button>
  );
}

/** Zmniejsza zdjęcie z telefonu (do 2000 px, JPEG), żeby zmieściło się w limicie wysyłki i szybciej się czytało. */
async function shrinkImage(file: File): Promise<Blob> {
  if (file.size < 1.5 * 1024 * 1024) return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((res) =>
      canvas.toBlob(res, "image/jpeg", 0.85),
    );
    return blob ?? file;
  } catch {
    return file;
  }
}
