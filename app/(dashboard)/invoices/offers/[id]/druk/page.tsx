"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api } from "@/components/invoicing/api";
import { PrintPdfButtons } from "@/components/invoicing/print-pdf-buttons";
import { invoiceFileName, printWithFileName, safeFilePart } from "@/lib/invoicing/print-name";
import { amountInWords, calcInvoice, formatMoney } from "@/lib/invoicing/calc";
import { getVatRate } from "@/lib/invoicing/vat";
import {
  DOC_KIND_LABEL,
  docBase,
  DOC_STATUS_LABEL,
  docKindOf,
  type Offer,
} from "@/lib/invoicing/offers";
import { calcCosting, DEFAULT_COSTING } from "@/lib/invoicing/costing";

interface Seller {
  name: string;
  nip: string | null;
  address: string;
  postal_code: string;
  city: string;
  email: string | null;
  phone: string | null;
}

const pl = (iso: string | null) =>
  iso ? iso.split("-").reverse().join(".") : "";
const qty = (v: string) =>
  Number(v).toLocaleString("pl-PL", { maximumFractionDigits: 3 });
const num = (v: number) =>
  v.toLocaleString("pl-PL", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
const pct = (v: number) =>
  `${v.toLocaleString("pl-PL", { maximumFractionDigits: 2 })}%`;

export default function OfferPrintPage() {
  const { id } = useParams<{ id: string }>();
  const [data, setData] = useState<{
    offer: Offer;
    seller: Seller;
    seller_logo: string | null;
  } | null>(null);

  const docRef = useRef<HTMLDivElement>(null);
  /** Wydruk wewnętrzny: wszystkie składniki ceny (materiały, robocizna, narzuty, zysk) – nie dla klienta */
  const [internal, setInternal] = useState(false);
  /** Видаткова накладна bez cen (tylko ilości) */
  const [noPrices, setNoPrices] = useState(true);

  useEffect(() => {
    setInternal(
      new URLSearchParams(window.location.search).get("kalkulacja") === "1",
    );
  }, []);

  const pickMode = (on: boolean) => {
    setInternal(on);
    const url = new URL(window.location.href);
    if (on) url.searchParams.set("kalkulacja", "1");
    else url.searchParams.delete("kalkulacja");
    window.history.replaceState(null, "", url.toString());
  };

  useEffect(() => {
    api<{ offer: Offer; seller: Seller; seller_logo: string | null }>(
      `/api/invoicing/offers/${id}`,
    )
      .then(setData)
      .catch((e) => toast.error((e as Error).message));
  }, [id]);

  // „Zapisz i drukuj” z edytora: ?akcja=druk otwiera systemowe okno drukowania po wczytaniu dokumentu
  const printDone = useRef(false);
  useEffect(() => {
    if (!data || printDone.current) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get("akcja") !== "druk") return;
    printDone.current = true;
    url.searchParams.delete("akcja");
    window.history.replaceState(null, "", url.toString());
    const o = data.offer;
    const one = DOC_KIND_LABEL[o.doc_kind ?? "offer"].one;
    const name = safeFilePart(`${internal ? "Kalkulacja" : one}_${invoiceFileName(o.number, o.buyer_name)}`);
    setTimeout(() => printWithFileName(name || "Dokument"), 300);
  }, [data, internal]);

  if (!data)
    return (
      <div className="flex justify-center p-10">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );

  const { offer: o, seller, seller_logo } = data;
  const calc = calcInvoice(o.items, "net");
  const cur = o.currency || 'PLN';
  const anyDiscount = o.items.some((i) => Number(i.discount_pct) > 0);
  const hasCosting = o.items.some((i) => i.costing);
  const kind = o.doc_kind ?? "offer";
  const L = DOC_KIND_LABEL[kind];
  const TITLE =
    kind === "order"
      ? "ZAMÓWIENIE"
      : kind === "delivery"
        ? "ВИДАТКОВА НАКЛАДНА"
        : "OFERTA";
  const hide = kind === "delivery" && noPrices;

  return (
    <div className="offer-print mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6 print:p-0">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" asChild>
            <Link href={`${docBase(o.doc_kind)}/${id}`} aria-label="Wróć">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <h1 className="text-2xl font-bold">
            {L.one} {o.number}
          </h1>
          {o.status === "draft" && (
            <span className="rounded border px-2 py-0.5 text-xs text-muted-foreground">
              Szkic
            </span>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {hasCosting && (
            <div
              className="flex rounded-md border p-0.5"
              role="group"
              aria-label="Rodzaj wydruku"
            >
              <Button
                size="sm"
                variant={internal ? "ghost" : "secondary"}
                onClick={() => pickMode(false)}
              >
                Dla klienta
              </Button>
              <Button
                size="sm"
                variant={internal ? "secondary" : "ghost"}
                onClick={() => pickMode(true)}
              >
                Z kalkulacją (wewnętrzny)
              </Button>
            </div>
          )}
          {kind === "delivery" && (
            <Button
              size="sm"
              variant={noPrices ? "secondary" : "outline"}
              onClick={() => setNoPrices((v) => !v)}
            >
              {noPrices ? "Без цін" : "З цінами"}
            </Button>
          )}
          <PrintPdfButtons
            target={docRef}
            fileName={`${internal ? "Kalkulacja" : L.one}_${invoiceFileName(o.number, o.buyer_name)}`}
          />
        </div>
      </div>
      {internal && (
        <p className="text-sm text-amber-700 print:hidden dark:text-amber-400">
          Wydruk wewnętrzny: pokazuje koszty, narzuty i zysk. Nie wysyłaj go
          klientowi – dla klienta wybierz „Dla klienta”.
        </p>
      )}

      {internal ? (
        <InternalCosting offer={o} seller={seller.name} docRef={docRef} />
      ) : (
        <div
          ref={docRef}
          className="mx-auto max-w-[210mm] bg-white p-10 text-[12.5px] leading-relaxed text-neutral-900 shadow-sm print:max-w-none print:p-0 print:shadow-none"
        >
          <div className="flex items-start justify-between gap-6">
            <div>
              {seller_logo && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={seller_logo}
                  alt=""
                  className="mb-3 max-h-16 max-w-[180px] object-contain"
                />
              )}
              <div className="font-semibold">{seller.name}</div>
              <div>{seller.address}</div>
              <div>
                {seller.postal_code} {seller.city}
              </div>
              {seller.nip && <div>NIP: {seller.nip}</div>}
              {seller.phone && <div>tel. {seller.phone}</div>}
              {seller.email && <div>{seller.email}</div>}
            </div>
            <div className="text-right">
              <div className="text-xl font-bold tracking-wide">{TITLE}</div>
              <div className="font-semibold">nr {o.number}</div>
              <div className="mt-2">
                {kind === "delivery" ? "Дата відвантаження" : "Data"}: {pl(o.issue_date)}
              </div>
              {o.valid_until && (
                <div>
                  {kind === "offer"
                    ? "Ważna do"
                    : kind === "order"
                      ? "Termin realizacji"
                      : "Термін поставки"}
                  : {pl(o.valid_until)}
                </div>
              )}
            </div>
          </div>

          {(o.buyer_name || o.buyer_address) && (
            <div className="mt-8">
              <div className="text-xs uppercase text-neutral-500">
                {kind === "delivery" ? "Отримувач" : "Dla"}
              </div>
              <div className="font-semibold">{o.buyer_name}</div>
              {o.buyer_address && <div>{o.buyer_address}</div>}
              {(o.buyer_postal_code || o.buyer_city) && (
                <div>
                  {o.buyer_postal_code} {o.buyer_city}
                </div>
              )}
              {o.buyer_nip && <div>NIP: {o.buyer_nip}</div>}
              {o.buyer_phone && <div>tel. {o.buyer_phone}</div>}
              {o.buyer_email && <div>{o.buyer_email}</div>}
            </div>
          )}

          {o.vehicle && (o.vehicle.registration || o.vehicle.vin) && (
            <div className="mt-6 rounded border border-neutral-300 px-3 py-2">
              <div className="text-xs uppercase text-neutral-500">Auto</div>
              <div className="grid grid-cols-2 gap-x-6 sm:grid-cols-4">
                {(o.vehicle.make || o.vehicle.model) && (
                  <div>
                    <span className="text-neutral-500">Marka i model: </span>
                    {[o.vehicle.make, o.vehicle.model]
                      .filter(Boolean)
                      .join(" ")}
                  </div>
                )}
                {o.vehicle.registration && (
                  <div>
                    <span className="text-neutral-500">Nr rej.: </span>
                    <b>{o.vehicle.registration}</b>
                  </div>
                )}
                {o.vehicle.vin && (
                  <div className="col-span-2">
                    <span className="text-neutral-500">VIN: </span>
                    <span className="font-mono">{o.vehicle.vin}</span>
                  </div>
                )}
                {o.vehicle.year && (
                  <div>
                    <span className="text-neutral-500">Rok: </span>
                    {o.vehicle.year}
                  </div>
                )}
                {o.vehicle.color && (
                  <div>
                    <span className="text-neutral-500">Kolor: </span>
                    {o.vehicle.color}
                  </div>
                )}
                {o.vehicle.mileage && (
                  <div>
                    <span className="text-neutral-500">Przebieg: </span>
                    {o.vehicle.mileage.toLocaleString("pl-PL")} km
                  </div>
                )}
              </div>
            </div>
          )}

          {o.title && (
            <h2 className="mt-8 text-base font-semibold">Dotyczy: {o.title}</h2>
          )}

          <table className="mt-4 w-full border-collapse text-[11.5px]">
            <thead>
              <tr className="bg-neutral-100">
                <th className="border border-neutral-300 px-1.5 py-1 text-left">
                  Lp.
                </th>
                <th className="border border-neutral-300 px-1.5 py-1 text-left">
                  Nazwa
                </th>
                <th className="border border-neutral-300 px-1.5 py-1 text-right">
                  Ilość
                </th>
                <th className="border border-neutral-300 px-1.5 py-1">J.m.</th>
                {!hide && (
                  <>
                    <th className="border border-neutral-300 px-1.5 py-1 text-right">
                      Cena netto
                    </th>
                    {anyDiscount && (
                      <th className="border border-neutral-300 px-1.5 py-1 text-right">
                        Rabat
                      </th>
                    )}
                    <th className="border border-neutral-300 px-1.5 py-1 text-right">
                      Wartość netto
                    </th>
                    <th className="border border-neutral-300 px-1.5 py-1">
                      VAT
                    </th>
                    <th className="border border-neutral-300 px-1.5 py-1 text-right">
                      Wartość brutto
                    </th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {o.items.map((it, i) => (
                <tr key={i} className="break-inside-avoid">
                  <td className="border border-neutral-300 px-1.5 py-1 align-top">
                    {i + 1}
                  </td>
                  <td className="border border-neutral-300 px-1.5 py-1 align-top">
                    {it.name}
                    {it.description && (
                      <div className="text-[10.5px] text-neutral-500">
                        {it.description}
                      </div>
                    )}
                  </td>
                  <td className="whitespace-nowrap border border-neutral-300 px-1.5 py-1 text-right align-top">
                    {qty(it.quantity)}
                  </td>
                  <td className="border border-neutral-300 px-1.5 py-1 text-center align-top">
                    {it.unit}
                  </td>
                  {!hide && (
                    <>
                      <td className="whitespace-nowrap border border-neutral-300 px-1.5 py-1 text-right align-top">
                        {formatMoney(Number(it.unit_price), cur)}
                      </td>
                      {anyDiscount && (
                        <td className="whitespace-nowrap border border-neutral-300 px-1.5 py-1 text-right align-top">
                          {Number(it.discount_pct) > 0
                            ? `${it.discount_pct}%`
                            : ""}
                        </td>
                      )}
                      <td className="whitespace-nowrap border border-neutral-300 px-1.5 py-1 text-right align-top">
                        {formatMoney(calc.items[i]?.net ?? 0, cur)}
                      </td>
                      <td className="border border-neutral-300 px-1.5 py-1 text-center align-top">
                        {getVatRate(it.vat_rate).label}
                      </td>
                      <td className="whitespace-nowrap border border-neutral-300 px-1.5 py-1 text-right align-top">
                        {formatMoney(calc.items[i]?.gross ?? 0, cur)}
                      </td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>

          {!hide && (
            <>
              <div className="ml-auto mt-4 w-full max-w-xs space-y-0.5">
                {calc.breakdown.map((b) => (
                  <div
                    key={b.rate}
                    className="flex justify-between text-neutral-600"
                  >
                    <span>
                      VAT {getVatRate(b.rate).label} od{" "}
                      {formatMoney(b.net, cur)}
                    </span>
                    <span>{formatMoney(b.vat, cur)}</span>
                  </div>
                ))}
                <div className="flex justify-between border-t pt-1">
                  <span>Razem netto</span>
                  <span>{formatMoney(calc.net_total, cur)}</span>
                </div>
                <div className="flex justify-between">
                  <span>VAT</span>
                  <span>{formatMoney(calc.vat_total, cur)}</span>
                </div>
                <div className="flex justify-between text-base font-bold">
                  <span>Razem brutto</span>
                  <span>{formatMoney(calc.gross_total, cur)}</span>
                </div>
              </div>
              <p className="mt-2 text-right text-neutral-600">
                Słownie: {amountInWords(calc.gross_total, cur)}
              </p>
            </>
          )}

          {o.notes && (
            <div className="mt-8">
              <div className="font-semibold">Uwagi</div>
              <p className="whitespace-pre-line">{o.notes}</p>
            </div>
          )}

          <div className="mt-16 flex justify-between gap-8">
            <div className="w-56 border-t border-neutral-400 pt-1 text-center text-xs text-neutral-500">
              {kind === "delivery"
                ? "Отримав(ла)"
                : kind === "order"
                  ? "zamawiający"
                  : "akceptacja klienta"}
            </div>
            <div className="w-56 border-t border-neutral-400 pt-1 text-center text-xs text-neutral-500">
              {kind === "delivery" ? "Відвантажив(ла)" : "wystawił(a)"}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Kalkulacja oferty do druku (A4 poziomo): wszystkie parametry każdej pozycji, jak arkusz. */
function InternalCosting({
  offer: o,
  seller,
  docRef,
}: {
  offer: Offer;
  seller: string;
  docRef: RefObject<HTMLDivElement | null>;
}) {
  const settings = o.costing ?? DEFAULT_COSTING;
  const calc = calcInvoice(o.items, "net");
  const cur = o.currency || 'PLN';
  const th = "border border-neutral-300 px-1 py-1 text-right font-medium";
  const td =
    "whitespace-nowrap border border-neutral-300 px-1 py-0.5 text-right align-top tabular-nums";
  let sumCost = 0;
  let sumNet = 0;
  const rows = o.items.map((it, i) => {
    const q = Number(String(it.quantity).replace(",", ".")) || 0;
    const lineNet = calc.items[i]?.net ?? 0;
    sumNet += lineNet;
    if (!it.costing)
      return {
        it,
        q,
        lineNet,
        r: null as ReturnType<typeof calcCosting> | null,
      };
    const r = calcCosting(it.costing, settings);
    sumCost += r.cost * q;
    return { it, q, lineNet, r };
  });
  const profit = sumNet - sumCost;
  return (
    <div
      ref={docRef}
      className="mx-auto max-w-[297mm] bg-white p-8 text-[10.5px] leading-snug text-neutral-900 shadow-sm print:max-w-none print:p-0 print:shadow-none"
    >
      <style>
        {"@media print { @page { size: A4 landscape; margin: 10mm; } }"}
      </style>
      <div className="flex items-start justify-between gap-6">
        <div>
          <div className="text-base font-bold">
            KALKULACJA OFERTY nr {o.number}
          </div>
          <div className="text-neutral-600">
            Do użytku wewnętrznego – nie przekazywać klientowi
          </div>
          {o.title && (
            <div className="mt-1 font-semibold">Dotyczy: {o.title}</div>
          )}
          {o.buyer_name && <div>Dla: {o.buyer_name}</div>}
        </div>
        <div className="text-right">
          <div className="font-semibold">{seller}</div>
          <div>Data: {pl(o.issue_date)}</div>
          {o.valid_until && <div>Ważna do: {pl(o.valid_until)}</div>}
          <div>Status: {DOC_STATUS_LABEL[docKindOf(o.doc_kind)][o.status] ?? o.status}</div>
        </div>
      </div>
      <div className="mt-3 text-neutral-700">
        Narzuty całej oferty: straty i transport {pct(settings.waste_pct)},
        koszty stałe {pct(settings.overhead_pct)}, zysk{" "}
        {pct(settings.profit_pct)}. Kwoty w {cur} netto.
      </div>

      <table className="mt-3 w-full border-collapse">
        <thead>
          <tr className="bg-neutral-100">
            <th className="border border-neutral-300 px-1 py-1 text-left font-medium">
              Lp.
            </th>
            <th className="border border-neutral-300 px-1 py-1 text-left font-medium">
              Pozycja
            </th>
            <th className={th}>Ilość</th>
            <th className={th}>Mat. podst. / j.m.</th>
            <th className={th}>Mat. pom. / j.m.</th>
            <th className={th}>Straty %</th>
            <th className={th}>Mat. z narz.</th>
            <th className={th}>Robocizna / j.m.</th>
            <th className={th}>K. stałe %</th>
            <th className={th}>Koszt / j.m.</th>
            <th className={th}>Zysk %</th>
            <th className={th}>Cena / j.m.</th>
            <th className={th}>Wartość netto</th>
            <th className={th}>Koszt poz.</th>
            <th className={th}>Zysk poz.</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ it, q, lineNet, r }, i) => (
            <tr key={i} className="break-inside-avoid">
              <td className="border border-neutral-300 px-1 py-0.5 align-top">
                {i + 1}
              </td>
              <td className="border border-neutral-300 px-1 py-0.5 align-top">
                {it.name}
              </td>
              <td className={td}>
                {qty(it.quantity)} {it.unit}
              </td>
              {r ? (
                <>
                  <td className={td}>{num(r.base)}</td>
                  <td className={td}>{num(r.aux)}</td>
                  <td className={td}>{pct(r.waste_pct)}</td>
                  <td className={td}>{num(r.material)}</td>
                  <td className={td}>{num(r.labor)}</td>
                  <td className={td}>{pct(r.overhead_pct)}</td>
                  <td className={td}>{num(r.cost)}</td>
                  <td className={td}>{pct(r.profit_pct)}</td>
                </>
              ) : (
                <td
                  className="border border-neutral-300 px-1 py-0.5 text-center align-top text-neutral-500"
                  colSpan={8}
                >
                  cena wpisana ręcznie, bez kalkulacji
                </td>
              )}
              <td className={`${td} font-semibold`}>
                {num(Number(it.unit_price) || 0)}
              </td>
              <td className={td}>{num(lineNet)}</td>
              <td className={td}>{r ? num(r.cost * q) : "–"}</td>
              <td className={td}>{r ? num(lineNet - r.cost * q) : "–"}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="bg-neutral-100 font-semibold">
            <td className="border border-neutral-300 px-1 py-1" colSpan={12}>
              Razem
            </td>
            <td className={td}>{num(sumNet)}</td>
            <td className={td}>{num(sumCost)}</td>
            <td className={td}>{num(profit)}</td>
          </tr>
        </tfoot>
      </table>
      <div className="mt-2 text-right text-neutral-700">
        Razem netto {formatMoney(sumNet, cur)} · koszt{" "}
        {formatMoney(sumCost, cur)} · zysk {formatMoney(profit, cur)}
        {sumNet > 0 &&
          ` (${pct(Math.round((profit / sumNet) * 1000) / 10)} wartości)`}
      </div>
    </div>
  );
}
