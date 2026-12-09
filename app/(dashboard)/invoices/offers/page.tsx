"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useModuleEnabled } from "@/lib/use-company-access";
import {
  ClipboardCheck,
  FileText,
  Gavel,
  ListChecks,
  Loader2,
  Plus,
  Search,
} from "lucide-react";
import { toast } from "sonner";
import { useApp } from "@/lib/context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { api } from "@/components/invoicing/api";
import {
  ListHeader,
  StatCard,
  StatGrid,
} from "@/components/invoicing/list-layout";
import { OfferInquiryButton } from "@/components/invoicing/offer-inquiry-dialog";
import { formatMoney } from "@/lib/invoicing/calc";
import { matchesSearch } from "@/lib/search-text";
import {
  DOC_KINDS,
  DOC_KIND_LABEL,
  DOC_STATUS_LABEL,
  docBase,
  docBuyerKey,
  docKindOf,
  vehicleLabel,
  type DocKind,
  type Offer,
  type OfferStatus,
} from "@/lib/invoicing/offers";

type Row = Pick<
  Offer,
  | "id"
  | "number"
  | "title"
  | "status"
  | "issue_date"
  | "valid_until"
  | "buyer_name"
  | "buyer_nip"
  | "buyer_city"
  | "currency"
  | "net_total"
  | "gross_total"
  | "invoice_id"
  | "vehicle"
>;

const STATUS_CLASS: Record<OfferStatus, string> = {
  draft: "bg-muted text-muted-foreground",
  sent: "bg-blue-100 text-blue-800 dark:bg-blue-500/15 dark:text-blue-300",
  accepted:
    "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300",
  rejected: "bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300",
};
const pl = (iso: string | null) =>
  iso ? iso.split("-").reverse().join(".") : "";

const SUBTITLE: Record<DocKind, string> = {
  offer:
    "Oferty dla klientów z pozycjami z cennika usług. AI przygotuje szkic z e-maila lub załącznika klienta, a z zaakceptowanej oferty wystawisz fakturę jednym kliknięciem.",
  order:
    "Zamówienia przyjęte od klientów. Z zamówienia wystawisz dowód dostawy i fakturę bez przepisywania pozycji.",
  delivery:
    "Видаткові накладні на відвантаження товару або виконані роботи. Друк з цінами або без цін, покупець підписує при отриманні. Позначте кілька накладних одного покупця і виставте за ними один рахунок.",
};

export default function OffersPage() {
  return (
    <Suspense fallback={null}>
      <OffersList />
    </Suspense>
  );
}

function OffersList() {
  const { activeCompany } = useApp();
  const router = useRouter();
  const sp = useSearchParams();
  // WZ mają własny adres i moduł (/invoices/wz); ten sam ekran listy
  const onWz = usePathname().startsWith("/invoices/wz");
  const kind: DocKind = onWz ? "delivery" : docKindOf(sp.get("kind"));
  const base = docBase(kind);
  const newHref = `${base}/new${kind === "order" ? "?kind=order" : ""}`;
  const offersOn = useModuleEnabled(activeCompany?.id, "offers");
  const wzOn = useModuleEnabled(activeCompany?.id, "wz");
  const kindOn = (k: DocKind) => (k === "delivery" ? wzOn : offersOn);
  // Dawny adres WZ (zakładka w Ofertach): przekierowanie na /invoices/wz
  useEffect(() => {
    if (!onWz && sp.get("kind") === "delivery") router.replace("/invoices/wz");
  }, [onWz, sp, router]);
  const labels = DOC_KIND_LABEL[kind];
  const statusLabel = DOC_STATUS_LABEL[kind];
  const [needsMigration, setNeedsMigration] = useState(false);
  const companyId = activeCompany?.id;
  const [rows, setRows] = useState<Row[] | null>(null);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<OfferStatus | null>(null);
  // Видаткові накладні: filtr „Без рахунку” i zaznaczone накладні do wspólnego rachunku
  const [notInvoiced, setNotInvoiced] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const isWz = kind === "delivery";

  useEffect(() => {
    if (!companyId) return;
    setRows(null);
    setStatus(null);
    setPicked(new Set());
    setNotInvoiced(false);
    api<{ offers: Row[]; needsMigration?: boolean }>(
      `/api/invoicing/offers?company_id=${companyId}&kind=${kind}`,
    )
      .then((r) => {
        setRows(r.offers);
        setNeedsMigration(!!r.needsMigration);
      })
      .catch((e) => {
        toast.error((e as Error).message);
        setRows([]);
      });
  }, [companyId, kind]);

  const shown = useMemo(
    () =>
      (rows ?? []).filter(
        (r) =>
          (!status || r.status === status) &&
          (!notInvoiced || !r.invoice_id) &&
          matchesSearch(
            [
              r.number,
              r.title,
              r.buyer_name,
              r.buyer_nip,
              r.buyer_city,
              r.vehicle?.registration,
              r.vehicle?.vin,
            ],
            q,
          ),
      ),
    [rows, q, status, notInvoiced],
  );
  const sum = (st: OfferStatus) =>
    (rows ?? [])
      .filter((r) => r.status === st)
      .reduce((a, r) => a + Number(r.net_total), 0);
  const todayIso = new Date().toISOString().slice(0, 10);
  const pickedRows = (rows ?? []).filter((r) => picked.has(r.id));
  const pickError =
    new Set(pickedRows.map(docBuyerKey)).size > 1
      ? "Позначте накладні одного покупця."
      : new Set(pickedRows.map((r) => r.currency)).size > 1
        ? "Позначте накладні в одній валюті."
        : null;

  if (!companyId)
    return <p className="p-6 text-muted-foreground">Wybierz firmę.</p>;

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 pt-2 pb-8 sm:px-6 lg:px-8">
      <ListHeader
        title={labels.many}
        subtitle={SUBTITLE[kind]}
        actions={
          <>
            <Button variant="outline" asChild>
              <Link href="/invoices/price-list">
                <ListChecks className="mr-1.5 h-4 w-4" /> Cennik usług
              </Link>
            </Button>
            {!isWz && (
              <Button variant="outline" asChild>
                <Link href="/invoices/offers/przetargi">
                  <Gavel className="mr-1.5 h-4 w-4" /> Przetargi
                </Link>
              </Button>
            )}
            {!isWz && (
              <Button variant="outline" asChild>
                <Link href="/invoices/offers/protokoly">
                  <ClipboardCheck className="mr-1.5 h-4 w-4" /> Protokoły odbioru
                </Link>
              </Button>
            )}
            {kind === "offer" && (
              <OfferInquiryButton companyId={companyId} variant="outline" />
            )}
            <Button asChild disabled={needsMigration}>
              <Link
                href={newHref}
              >
                <Plus className="mr-1.5 h-4 w-4" /> {labels.new}
              </Link>
            </Button>
          </>
        }
      />

      <div className="flex flex-wrap gap-1 border-b">
        {DOC_KINDS.filter(kindOn).map((k) => (
          <Link
            key={k}
            href={k === "order" ? "/invoices/offers?kind=order" : docBase(k)}
            className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${k === kind ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}
          >
            {DOC_KIND_LABEL[k].many}
          </Link>
        ))}
      </div>

      {needsMigration && (
        <Card>
          <CardContent className="p-4 text-sm text-muted-foreground">
            Ta funkcja będzie dostępna po aktualizacji bazy danych. Spróbuj
            ponownie za chwilę.
          </CardContent>
        </Card>
      )}

      {kind === "offer" && rows && rows.length > 0 && (
        <StatGrid>
          <StatCard label="Wszystkie oferty" value={String(rows.length)} />
          <StatCard
            label="Wysłane, czekają (netto)"
            value={formatMoney(sum("sent"))}
          />
          <StatCard
            label="Zaakceptowane (netto)"
            value={formatMoney(sum("accepted"))}
          />
          <StatCard
            label="Odrzucone (netto)"
            value={formatMoney(sum("rejected"))}
          />
        </StatGrid>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[16rem] flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-9"
            placeholder="Szukaj: numer, tytuł, klient…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <Badge
          variant={status === null ? "default" : "outline"}
          className="cursor-pointer"
          onClick={() => setStatus(null)}
        >
          Wszystkie
        </Badge>
        {(Object.keys(statusLabel) as OfferStatus[]).map((k) => (
          <Badge
            key={k}
            variant={status === k ? "default" : "outline"}
            className="cursor-pointer"
            onClick={() => setStatus(status === k ? null : k)}
          >
            {statusLabel[k]}
          </Badge>
        ))}
        {isWz && (
          <Badge
            variant={notInvoiced ? "default" : "outline"}
            className="cursor-pointer"
            onClick={() => setNotInvoiced(!notInvoiced)}
          >
            Без рахунку
          </Badge>
        )}
      </div>

      {isWz && pickedRows.length > 0 && (
        <Card>
          <CardContent className="flex flex-wrap items-center gap-3 p-3 text-sm">
            <span>
              Позначено накладних: <b>{pickedRows.length}</b> ·{" "}
              {formatMoney(
                pickedRows.reduce((a, r) => a + Number(r.net_total), 0),
                pickedRows[0].currency,
              )}{" "}
              без ПДВ
            </span>
            {pickError && <span className="text-destructive">{pickError}</span>}
            <div className="ml-auto flex gap-2">
              <Button variant="ghost" size="sm" onClick={() => setPicked(new Set())}>
                Зняти позначки
              </Button>
              <Button
                size="sm"
                disabled={!!pickError}
                onClick={() =>
                  router.push(`/invoices/new?wz=${pickedRows.map((r) => r.id).join(",")}`)
                }
              >
                <FileText className="mr-1.5 h-4 w-4" /> Виставити рахунок за позначеними накладними
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {rows === null ? (
        <div className="flex justify-center p-10">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : rows.length === 0 ? (
        <Card>
          <CardContent className="space-y-3 p-8 text-center">
            <p className="font-medium">
              {kind === "offer"
                ? "Nie ma jeszcze ofert"
                : kind === "order"
                  ? "Nie ma jeszcze zamówień"
                  : "Видаткових накладних ще немає"}
            </p>
            <p className="text-sm text-muted-foreground">
              {kind === "offer"
                ? "Najpierw uzupełnij cennik usług, potem w ofercie wybierasz pozycje, wpisując fragment nazwy."
                : "Створіть її з комерційної пропозиції одним кліком або з нуля, з позиціями з прайс-листа."}
            </p>
            <div className="flex justify-center gap-2">
              <Button variant="outline" asChild>
                <Link href="/invoices/price-list">Cennik usług</Link>
              </Button>
              <Button asChild>
                <Link
                  href={newHref}
                >
                  {labels.new}
                </Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="overflow-x-auto p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  {isWz && <TableHead className="w-8" />}
                  <TableHead>Numer</TableHead>
                  <TableHead>Dotyczy</TableHead>
                  <TableHead>Klient</TableHead>
                  <TableHead>Data</TableHead>
                  <TableHead>
                    {kind === "offer" ? "Ważna do" : "Termin"}
                  </TableHead>
                  <TableHead className="text-right">Netto</TableHead>
                  <TableHead className="text-right">Brutto</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map((r) => {
                  const expired =
                    kind === "offer" &&
                    r.status === "sent" &&
                    r.valid_until &&
                    r.valid_until < todayIso;
                  return (
                    <TableRow
                      key={r.id}
                      className="cursor-pointer"
                      onClick={() => router.push(`${base}/${r.id}`)}
                    >
                      {isWz && (
                        <TableCell onClick={(e) => e.stopPropagation()}>
                          {!r.invoice_id && r.status !== "rejected" && (
                            <Checkbox
                              aria-label={`Позначити ${r.number}`}
                              checked={picked.has(r.id)}
                              onCheckedChange={(v) =>
                                setPicked((p) => {
                                  const n = new Set(p);
                                  if (v) n.add(r.id);
                                  else n.delete(r.id);
                                  return n;
                                })
                              }
                            />
                          )}
                        </TableCell>
                      )}
                      <TableCell className="whitespace-nowrap font-medium">
                        {r.number}
                      </TableCell>
                      <TableCell className="max-w-[16rem] truncate">
                        {r.title}
                        {r.vehicle?.registration && (
                          <div className="truncate text-xs text-muted-foreground">
                            {vehicleLabel(r.vehicle)}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="max-w-[16rem] truncate">
                        {r.buyer_name}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {pl(r.issue_date)}
                      </TableCell>
                      <TableCell
                        className={`whitespace-nowrap ${expired ? "text-destructive" : ""}`}
                      >
                        {pl(r.valid_until)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right tabular-nums">
                        {formatMoney(Number(r.net_total), r.currency)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right tabular-nums">
                        {formatMoney(Number(r.gross_total), r.currency)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        <span
                          className={`rounded px-2 py-0.5 text-xs font-medium ${STATUS_CLASS[r.status]}`}
                        >
                          {statusLabel[r.status]}
                        </span>
                        {r.invoice_id && (
                          <span className="ml-1 text-xs text-muted-foreground">
                            · рахунок
                          </span>
                        )}
                        {expired && (
                          <span className="ml-1 text-xs text-destructive">
                            · po terminie
                          </span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            {shown.length === 0 && (
              <p className="py-6 text-center text-sm text-muted-foreground">
                Nic nie pasuje do wyszukiwania.
              </p>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
