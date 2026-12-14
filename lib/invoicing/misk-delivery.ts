import { createServiceRoleClient } from "@/lib/supabase/server";
import { sameInvoice } from "@/lib/documents/invoice-match-core";
import { effectivePermissions } from "@/lib/team";
import {
  buyerIdentifiers,
  companyIdentifiers,
  isDeliverable,
  miskKsefNumber,
  paidOnIssue,
  purchaseData,
  readingFromSales,
  untouched,
  type SalesForDelivery,
  type SalesItemForDelivery,
} from "./misk-delivery-core";
import { MD_FULL_XML, MD_LOCALE, MD_T } from "./misk-delivery-texts";
import { companyUnverified } from "@/lib/company-verify/server";

/**
 * Faktury między firmami w MiSK: faktura sprzedaży wystawiona w aplikacji przez firmę A, gdy nabywca (po NIP) to firma B
 * używająca MiSK, od razu trafia do Zakupów firmy B – jak faktura pobrana z KSeF, także gdy A nie wysyła do KSeF.
 *
 * - B dostaje powiadomienie „Nowa faktura od A do zapłaty” (dzwonek + push osobom z uprawnieniem „Faktury”,
 *   WhatsApp właścicielowi, a księgowe – jak przy nowych dokumentach).
 * - Bez dubli: gdy B ma już tę fakturę (z KSeF, ze zdjęcia, z maila) – łączymy (numer + NIP sprzedawcy + kwota).
 *   Gdy później przyjdzie z KSeF, synchronizacja KSeF zastępuje wersję z MiSK (claimPhotoInvoices), a zdjęcia/maile
 *   wiążą się z nią jak z fakturą z KSeF (linkInvoiceDocuments).
 * - Korekta wystawiona przez A trafia do B jak każda faktura (rodzaj KOR); anulowanie / usunięcie u A usuwa fakturę
 *   z Zakupów B, jeśli B nic z nią nie zrobił – inaczej zostaje z notatką i powiadomieniem.
 * - Uprawnienia: A nie dostaje żadnego dostępu do firmy B; do B trafiają tylko dane tej faktury.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Supa = any;

const SALES_COLS =
  "id, company_id, kind, status, number, issue_date, sale_date, due_date, currency, net_total, vat_total, gross_total, payment_status, paid_amount, paid_at, buyer_id_type, buyer_nip, buyer_tax_id, buyer_name, seller, corrected_number, corrected_invoice_id";
const ROW_COLS =
  "id, company_id, origin, booking_type, payment_status, review_status, photo_review_status, invoice_number, misk_sales_invoice_id";
const MATCH_COLS =
  "id, company_id, origin, booking_type, payment_status, review_status, photo_review_status, invoice_number, misk_sales_invoice_id, seller_nip, gross_amount";
const ACCOUNTANT_ROLES = ["accountant", "accountant_admin"];
const OWNER_ROLES = ["company_owner", "company_admin"];

export interface DeliveryResult {
  delivered: number;
  linked: number;
  updated: number;
  skipped?: string;
}

const isMissingColumn = (msg: string | undefined) =>
  !!msg &&
  /misk_sales_invoice_id|origin_check|misk_seller_company_id|misk_invoice_deliveries/.test(
    msg,
  );

/** Firmy w MiSK (bez demo, bez usuniętych, bez samego sprzedawcy), których identyfikator jest u nabywcy faktury. */
async function recipientCompanies(supabase: Supa, inv: SalesForDelivery) {
  const ids = buyerIdentifiers(inv as never);
  if (!ids.length) return [];
  // Identyfikator w kartotece bywa zapisany z kreskami / spacjami: zawężamy po ostatnich 4 cyfrach, porównujemy cyframi
  const or = ids
    .flatMap((id) => [
      `nip.ilike.%${id.slice(-4)}%`,
      `regon.ilike.%${id.slice(-4)}%`,
    ])
    .join(",");
  const { data, error } = await supabase
    .from("companies")
    .select("id, name, nip, regon, is_demo, deleted_at")
    .or(or)
    .limit(200);
  if (error) {
    console.error("[misk-delivery] firmy nabywcy:", error.message);
    return [];
  }
  return (
    (data ?? []) as {
      id: string;
      name: string | null;
      nip: string | null;
      regon: string | null;
      is_demo: boolean | null;
      deleted_at: string | null;
    }[]
  ).filter(
    (c) =>
      c.id !== inv.company_id &&
      !c.is_demo &&
      !c.deleted_at &&
      companyIdentifiers(c).some((x) => ids.includes(x)),
  );
}

async function sellerIsDemo(
  supabase: Supa,
  companyId: string,
): Promise<boolean> {
  const { data } = await supabase
    .from("companies")
    .select("is_demo")
    .eq("id", companyId)
    .maybeSingle();
  return !!data?.is_demo;
}

/**
 * XML faktury do podglądu w Zakupach B (pozycje, termin, rachunek). PL: pełny XML FA(3) faktury sprzedawcy;
 * gdy się nie da (albo w SK/UA) – XML w formacie faktur zakupu zbudowany z danych faktury sprzedaży.
 */
async function invoiceXml(
  invoiceId: string,
  buyer?: { name: string; nip: string | null },
): Promise<string | null> {
  try {
    if (MD_FULL_XML) {
      const { getInvoiceXml } = await import("./invoice-xml");
      const r = await getInvoiceXml(invoiceId);
      if ("xml" in r) return r.xml;
    }
    const supabase = createServiceRoleClient();
    const [{ data: inv }, { data: items }] = await Promise.all([
      supabase
        .from("sales_invoices")
        .select(SALES_COLS + ", bank_account")
        .eq("id", invoiceId)
        .maybeSingle(),
      supabase
        .from("sales_invoice_items")
        .select("name, unit, quantity, vat_rate, net, vat, gross, is_before")
        .eq("invoice_id", invoiceId)
        .order("position"),
    ]);
    if (!inv) return null;
    const sale = inv as unknown as SalesForDelivery & {
      bank_account: string | null;
    };
    const sellerName =
      String(sale.seller?.name ?? "") ||
      (await companyName(supabase, sale.company_id));
    const b = buyer ?? { name: String(sale.buyer_name ?? ""), nip: null };
    const reading = readingFromSales(
      sale,
      (items ?? []) as SalesItemForDelivery[],
      {
        sellerName,
        sellerNip: (sale.seller?.nip as string | null | undefined) ?? null,
        buyerName: b.name,
        buyerNip: b.nip,
        correctionLine: MD_T.correctionLine,
        accountLabel: MD_T.accountLabel,
      },
    );
    const { buildPurchaseXml } =
      await import("@/lib/documents/photo-purchase-core");
    return buildPurchaseXml(reading as never, { name: b.name, nip: b.nip });
  } catch (e) {
    console.error("[misk-delivery] XML:", (e as Error).message);
    return null;
  }
}

/** Dla podglądu faktury w Zakupach B (ensureInvoiceXml): XML faktury z MiSK zamiast pobierania z KSeF. */
export async function miskInvoiceXml(
  purchaseId: string,
): Promise<string | null> {
  const supabase = createServiceRoleClient();
  const { data: row } = await supabase
    .from("ksef_imported_invoices")
    .select("id, misk_sales_invoice_id, buyer_name, buyer_nip")
    .eq("id", purchaseId)
    .maybeSingle();
  const salesId = row?.misk_sales_invoice_id as string | null | undefined;
  if (!salesId) return null;
  const xml = await invoiceXml(salesId, {
    name: String(row?.buyer_name ?? ""),
    nip: (row?.buyer_nip as string | null) ?? null,
  });
  if (xml)
    await supabase
      .from("ksef_imported_invoices")
      .update({ xml_content: xml, xml_downloaded_at: new Date().toISOString() })
      .eq("id", purchaseId);
  return xml;
}

/**
 * Dostarcza fakturę sprzedaży do Zakupów firm-nabywców w MiSK. Bezpieczne do wielokrotnego wywołania
 * (po poprawce wystawionej faktury aktualizuje dane, jeśli nabywca jeszcze nic z fakturą nie zrobił).
 */
export async function deliverSalesInvoice(
  invoiceId: string,
): Promise<DeliveryResult> {
  const out: DeliveryResult = { delivered: 0, linked: 0, updated: 0 };
  const supabase = createServiceRoleClient();
  const { data: inv, error } = await supabase
    .from("sales_invoices")
    .select(SALES_COLS)
    .eq("id", invoiceId)
    .maybeSingle();
  if (error || !inv)
    return { ...out, skipped: error?.message ?? "brak faktury" };
  const sale = inv as SalesForDelivery & {
    corrected_invoice_id: string | null;
  };
  if (!isDeliverable(sale)) return { ...out, skipped: "nie do dostarczenia" };
  const buyers = await recipientCompanies(supabase, sale);
  if (!buyers.length) return { ...out, skipped: "nabywca nie używa MiSK" };
  if (await sellerIsDemo(supabase, sale.company_id))
    return { ...out, skipped: "demo" };
  // Firma niepotwierdzona (identyfikator mógł wpisać ktoś obcy): faktura nie trafia sama do Zakupów innych firm
  if (await companyUnverified(sale.company_id))
    return { ...out, skipped: "sprzedawca niepotwierdzony" };

  const sellerName =
    String(sale.seller?.name ?? "").trim() ||
    (await companyName(supabase, sale.company_id));
  const sellerNip = (sale.seller?.nip as string | null | undefined) ?? null;
  let xml: string | null | undefined;
  const now = new Date().toISOString();

  for (const b of buyers) {
    xml = undefined;
    try {
      const data = purchaseData(sale, sellerName, sellerNip, {
        name: String(b.name ?? ""),
        nip: b.nip,
      });
      // 1. Już dostarczona (ponowne wystawienie po poprawce): aktualizacja, jeśli nabywca jej nie ruszał
      const { data: mine, error: mErr } = await supabase
        .from("ksef_imported_invoices")
        .select(ROW_COLS)
        .eq("company_id", b.id)
        .eq("misk_sales_invoice_id", sale.id)
        .limit(1);
      if (mErr) {
        if (isMissingColumn(mErr.message))
          return { ...out, skipped: "brak migracji" };
        throw new Error(mErr.message);
      }
      const { data: logged } = await supabase
        .from("misk_invoice_deliveries")
        .select("id, status")
        .eq("sales_invoice_id", sale.id)
        .eq("buyer_company_id", b.id)
        .maybeSingle();
      if (mine?.length) {
        const row = mine[0];
        const pays = await paymentsCount(supabase, row.id);
        if (untouched(row, pays)) {
          if (xml === undefined)
            xml = await invoiceXml(sale.id, {
              name: String(b.name ?? ""),
              nip: b.nip,
            });
          await supabase
            .from("ksef_imported_invoices")
            .update({
              ...data,
              ...(xml ? { xml_content: xml, xml_downloaded_at: now } : {}),
              updated_at: now,
            })
            .eq("id", row.id);
          out.updated++;
        }
        continue;
      }
      // Dostarczona wcześniej, a nabywca ją usunął z Zakupów (albo anulowana) – nie wraca
      if (logged) continue;

      // 2. Ta sama faktura jest już u B (KSeF, zdjęcie, mail): łączymy zamiast drugiego wiersza
      const { data: same } = await supabase
        .from("ksef_imported_invoices")
        .select(MATCH_COLS)
        .eq("company_id", b.id)
        .eq("subject_type", "Subject2")
        .is("misk_sales_invoice_id", null)
        .ilike(
          "invoice_number",
          `%${String(sale.number).replace(/[%_]/g, "").slice(-24)}%`,
        )
        .limit(20);
      const hit = (same ?? []).find(
        (r: {
          invoice_number: string;
          seller_nip: string | null;
          gross_amount: number;
        }) =>
          sameInvoice(
            {
              number: sale.number,
              nip: sellerNip,
              gross: sale.gross_total as number,
            },
            {
              number: r.invoice_number,
              nip: r.seller_nip,
              gross: r.gross_amount,
            },
          ),
      );
      if (hit) {
        const patch: Record<string, unknown> = {
          misk_sales_invoice_id: sale.id,
          misk_seller_company_id: sale.company_id,
          updated_at: now,
        };
        // Zdjęcie / mail: dane i XML z faktury wystawionej w MiSK (dokładniejsze niż odczyt AI); opis i płatność zostają
        if (hit.origin === "photo") {
          if (xml === undefined)
            xml = await invoiceXml(sale.id, {
              name: String(b.name ?? ""),
              nip: b.nip,
            });
          Object.assign(patch, {
            origin: "misk",
            ksef_number: miskKsefNumber(sale.id),
            ...data,
            ...(xml ? { xml_content: xml, xml_downloaded_at: now } : {}),
          });
          if (hit.payment_status !== "unpaid") delete patch.due_date;
        }
        const { error: uErr } = await supabase
          .from("ksef_imported_invoices")
          .update(patch)
          .eq("id", hit.id);
        if (uErr) throw new Error(uErr.message);
        await logDelivery(supabase, sale, b.id, hit.id, "linked");
        out.linked++;
        continue;
      }

      // 3. Nowa faktura w Zakupach B
      if (xml === undefined)
        xml = await invoiceXml(sale.id, {
          name: String(b.name ?? ""),
          nip: b.nip,
        });
      const paid = paidOnIssue(sale);
      const row = {
        company_id: b.id,
        ksef_number: miskKsefNumber(sale.id),
        ...data,
        acquisition_date: now,
        subject_type: "Subject2",
        status: "imported",
        source: "auto",
        origin: "misk",
        misk_sales_invoice_id: sale.id,
        misk_seller_company_id: sale.company_id,
        xml_content: xml,
        xml_downloaded_at: xml ? now : null,
        ...(paid
          ? {
              payment_status: "paid",
              paid_amount: Number(sale.gross_total ?? 0),
              paid_at: sale.paid_at ?? sale.issue_date,
            }
          : {}),
      };
      const { data: ins, error: iErr } = await supabase
        .from("ksef_imported_invoices")
        .insert(row)
        .select("id")
        .single();
      if (iErr || !ins) {
        if (isMissingColumn(iErr?.message))
          return { ...out, skipped: "brak migracji" };
        // Równoległe dostarczenie tej samej faktury (unikalny numer w firmie) – już jest
        if (/duplicate|unique/i.test(iErr?.message ?? "")) continue;
        throw new Error(iErr?.message ?? "zapis");
      }
      out.delivered++;
      await logDelivery(supabase, sale, b.id, ins.id as string, "delivered");
      await afterNewPurchase(b.id, ins.id as string, {
        sale,
        sellerName,
        companyName: String(b.name ?? ""),
        paid,
      });
    } catch (e) {
      console.error("[misk-delivery] firma", b.id, (e as Error).message);
    }
  }
  return out;
}

/** Dziennik dostarczeń: faktura usunięta przez nabywcę nie wraca przy ponownym wystawieniu ani w cronie. */
async function logDelivery(
  supabase: Supa,
  sale: SalesForDelivery,
  buyerId: string,
  purchaseId: string,
  status: "delivered" | "linked",
) {
  const { error } = await supabase
    .from("misk_invoice_deliveries")
    .upsert(
      {
        sales_invoice_id: sale.id,
        seller_company_id: sale.company_id,
        buyer_company_id: buyerId,
        purchase_id: purchaseId,
        status,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "sales_invoice_id,buyer_company_id" },
    );
  if (error) console.error("[misk-delivery] dziennik:", error.message);
}

async function paymentsCount(
  supabase: Supa,
  purchaseId: string,
): Promise<number> {
  const { count } = await supabase
    .from("purchase_invoice_payments")
    .select("id", { count: "exact", head: true })
    .eq("ksef_invoice_id", purchaseId);
  return count ?? 0;
}

async function companyName(supabase: Supa, companyId: string): Promise<string> {
  const { data } = await supabase
    .from("companies")
    .select("name")
    .eq("id", companyId)
    .maybeSingle();
  return String(data?.name ?? "");
}

/** Po nowej fakturze w Zakupach B: kurs waluty, ścieżka akceptacji, powiązanie zdjęć/maili, powiadomienia. */
async function afterNewPurchase(
  companyId: string,
  purchaseId: string,
  o: {
    sale: SalesForDelivery;
    sellerName: string;
    companyName: string;
    paid: boolean;
  },
) {
  const steps: Promise<unknown>[] = [
    import("@/lib/ksef/exchange-rates").then((m) =>
      m.ensureKsefExchangeRatesQuietly(companyId, 3000),
    ),
    import("@/lib/approvals/server").then((m) =>
      m.startPendingPurchaseApprovalsQuietly(companyId),
    ),
    import("@/lib/documents/invoice-match").then((m) =>
      m.linkInvoiceDocuments(companyId),
    ),
  ];
  await Promise.all(
    steps.map((p) =>
      p.catch((e) =>
        console.error("[misk-delivery] po zapisie:", (e as Error).message),
      ),
    ),
  );
  await notifyBuyer(companyId, purchaseId, o).catch((e) =>
    console.error("[misk-delivery] powiadomienie:", (e as Error).message),
  );
}

async function companyPeople(supabase: Supa, companyId: string) {
  const { data } = await supabase
    .from("company_users")
    .select("user_id, role, permissions, users:user_id (id, name, phone)")
    .eq("company_id", companyId);
  return (data ?? []) as unknown as {
    user_id: string;
    role: string;
    permissions: string[] | null;
    users: { id: string; name: string | null; phone: string | null } | null;
  }[];
}

async function notifyBuyer(
  companyId: string,
  purchaseId: string,
  o: {
    sale: SalesForDelivery;
    sellerName: string;
    companyName: string;
    paid: boolean;
  },
) {
  const supabase = createServiceRoleClient();
  const correction = o.sale.kind === "KOR";
  const gross = Number(o.sale.gross_total ?? 0);
  const currency = o.sale.currency || "UAH";
  const title = MD_T.newTitle(o.sellerName, correction).slice(0, 200);
  const body = MD_T.newBody({
    number: String(o.sale.number),
    gross,
    currency,
    due: o.sale.due_date,
    paid: o.paid,
    correction,
    corrected: o.sale.corrected_number ?? null,
  });
  const link = `/ksef/${purchaseId}`;
  const people = await companyPeople(supabase, companyId);
  // Osoby firmy z dostępem do faktur (właściciel, administrator, pracownik z uprawnieniem „Faktury”); księgowe niżej
  const users = [
    ...new Set(
      people
        .filter(
          (p) =>
            !ACCOUNTANT_ROLES.includes(p.role) &&
            effectivePermissions(p.role, p.permissions).includes(
              "invoices" as never,
            ),
        )
        .map((p) => String(p.user_id)),
    ),
  ];
  const metadata = {
    kind: "misk_invoice",
    link,
    purchase_id: purchaseId,
    sales_invoice_id: o.sale.id,
  };
  if (users.length) {
    const { error } = await supabase
      .from("client_notifications")
      .insert(
        users.map((u) => ({
          company_id: companyId,
          title,
          body,
          type: "document_received",
          status: "unread",
          assigned_to: u,
          metadata,
        })),
      );
    if (error) console.error("[misk-delivery] dzwonek:", error.message);
    const { sendPushToUser } = await import("@/lib/push/send");
    await Promise.all(
      users.map((u) =>
        sendPushToUser(u, {
          title: title.slice(0, 120),
          body: body.slice(0, 200),
          url: link,
          companyId,
          tag: `misk-invoice-${purchaseId}`,
        }).catch(() => 0),
      ),
    );
  }
  // Księgowe firmy: jak przy nowych dokumentach (łączone w jedno powiadomienie w oknie 30 min)
  const { notifyAccountantsNewDocuments } =
    await import("@/lib/documents/flow-server");
  await notifyAccountantsNewDocuments({
    companyId,
    source: "other",
    count: 1,
    name: `${o.sellerName}: ${o.sale.number}`,
  });

  // WhatsApp właściciela (poza oknem 24 h – szablon „czeka na Ciebie wiadomość”, treść w kolejce)
  const { whatsappConfigured, sendOrQueueWhatsApp } =
    await import("@/lib/whatsapp/send");
  if (!whatsappConfigured()) return;
  const phones = new Map<string, string | null>();
  for (const p of people)
    if (
      OWNER_ROLES.includes(p.role) &&
      p.users?.phone &&
      !phones.has(p.users.phone)
    )
      phones.set(p.users.phone, p.users.name);
  const text = MD_T.whatsapp(
    o.sellerName,
    o.companyName,
    String(o.sale.number),
    gross,
    currency,
    o.paid ? null : o.sale.due_date,
    correction,
  );
  for (const [phone, name] of phones) {
    await sendOrQueueWhatsApp({
      to: phone,
      body: text,
      companyId,
      companyName: o.companyName,
      userName: name,
      action: "misk_invoice",
    }).catch((e) =>
      console.error("[misk-delivery] WhatsApp:", (e as Error).message),
    );
  }
}

/**
 * Faktura anulowana albo usunięta u sprzedawcy: znika z Zakupów nabywcy, jeśli nabywca nic z nią nie zrobił.
 * Inaczej zostaje z notatką, a nabywca dostaje powiadomienie. Wiersze z KSeF (prawdziwy dokument) zostają.
 */
export async function withdrawSalesInvoice(
  invoiceId: string,
  number?: string | null,
): Promise<{ removed: number; kept: number }> {
  const out = { removed: 0, kept: 0 };
  const supabase = createServiceRoleClient();
  const { data: rows, error } = await supabase
    .from("ksef_imported_invoices")
    .select(ROW_COLS)
    .eq("misk_sales_invoice_id", invoiceId)
    .limit(50);
  if (error || !rows?.length) return out;
  const { data: sale } = await supabase
    .from("sales_invoices")
    .select("company_id, number, seller")
    .eq("id", invoiceId)
    .maybeSingle();
  const sellerName =
    String((sale?.seller as { name?: string } | null)?.name ?? "") ||
    (sale?.company_id
      ? await companyName(supabase, String(sale.company_id))
      : "");
  const nr = String(number ?? sale?.number ?? rows[0].invoice_number ?? "");
  const when = new Date().toLocaleDateString(MD_LOCALE);
  for (const row of rows) {
    try {
      if (row.origin !== "misk") continue;
      const pays = await paymentsCount(supabase, row.id);
      let removed = false;
      if (untouched(row, pays)) {
        // Zdjęcie / mail tej faktury w „Moje dokumenty” wraca do zwykłego dokumentu (bez powiązania z usuniętą fakturą)
        await supabase
          .from("documents")
          .update({ ksef_invoice_id: null, superseded_at: null })
          .eq("ksef_invoice_id", row.id);
        const { error: dErr } = await supabase
          .from("ksef_imported_invoices")
          .delete()
          .eq("id", row.id);
        removed = !dErr;
        if (dErr) console.error("[misk-delivery] usunięcie:", dErr.message);
      }
      if (!removed) {
        const { data: cur } = await supabase
          .from("ksef_imported_invoices")
          .select("notes")
          .eq("id", row.id)
          .maybeSingle();
        const note = MD_T.cancelNote(when);
        const notes = [cur?.notes, note]
          .filter(Boolean)
          .join("\n")
          .slice(0, 2000);
        await supabase
          .from("ksef_imported_invoices")
          .update({
            notes,
            misk_sales_invoice_id: null,
            updated_at: new Date().toISOString(),
          })
          .eq("id", row.id);
        out.kept++;
      } else out.removed++;
      await supabase
        .from("misk_invoice_deliveries")
        .update({
          status: removed ? "removed" : "cancelled",
          updated_at: new Date().toISOString(),
        })
        .eq("sales_invoice_id", invoiceId)
        .eq("buyer_company_id", row.company_id);
      const title = MD_T.cancelTitle(sellerName || "—").slice(0, 200);
      const body = removed ? MD_T.cancelRemoved(nr) : MD_T.cancelKept(nr);
      const people = await companyPeople(supabase, row.company_id);
      const users = [
        ...new Set(
          people
            .filter(
              (p) =>
                effectivePermissions(p.role, p.permissions).includes(
                  "invoices" as never,
                ) || ACCOUNTANT_ROLES.includes(p.role),
            )
            .map((p) => String(p.user_id)),
        ),
      ];
      if (users.length) {
        await supabase.from("client_notifications").insert(
          users.map((u) => ({
            company_id: row.company_id,
            title,
            body,
            type: "document_received",
            status: "unread",
            assigned_to: u,
            metadata: {
              kind: "misk_invoice_cancelled",
              link: removed ? "/invoices?tab=purchases" : `/ksef/${row.id}`,
              sales_invoice_id: invoiceId,
            },
          })),
        );
      }
    } catch (e) {
      console.error("[misk-delivery] anulowanie:", (e as Error).message);
    }
  }
  return out;
}

/** Bez przerywania wystawiania / anulowania (błąd tylko w logu). */
export async function deliverSalesInvoiceQuietly(
  invoiceId: string,
): Promise<void> {
  try {
    const r = await deliverSalesInvoice(invoiceId);
    if (r.delivered || r.linked || r.updated)
      console.log("[misk-delivery]", invoiceId, r);
  } catch (e) {
    console.error("[misk-delivery]", invoiceId, (e as Error).message);
  }
}

export async function withdrawSalesInvoiceQuietly(
  invoiceId: string,
  number?: string | null,
): Promise<void> {
  try {
    await withdrawSalesInvoice(invoiceId, number);
  } catch (e) {
    console.error(
      "[misk-delivery] anulowanie",
      invoiceId,
      (e as Error).message,
    );
  }
}

/**
 * Zapas (cron co godzinę): faktury wystawione w ostatnich dniach, które nie dotarły do nabywcy w MiSK
 * (np. błąd sieci przy wystawieniu). Ponowne wywołanie jest bezpieczne.
 */
export async function deliverRecentInvoices(
  deadline: number,
  days = 3,
): Promise<{ checked: number; delivered: number }> {
  const supabase = createServiceRoleClient();
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const out = { checked: 0, delivered: 0 };
  const { data, error } = await supabase
    .from("sales_invoices")
    .select("id, buyer_id_type, buyer_nip, buyer_tax_id")
    .in("status", ["issued", "paid"])
    .neq("kind", "PRO")
    .or("buyer_nip.not.is.null,buyer_tax_id.not.is.null")
    .gte("updated_at", since)
    .order("updated_at", { ascending: false })
    .limit(500);
  if (error) return out;
  const candidates = (data ?? []).filter(
    (r: {
      buyer_id_type: string | null;
      buyer_nip: string | null;
      buyer_tax_id: string | null;
    }) => buyerIdentifiers(r).length,
  );
  if (!candidates.length) return out;
  // Już dostarczone pomijamy jednym zapytaniem
  const ids = candidates.map((r: { id: string }) => r.id);
  const { data: done, error: dErr } = await supabase
    .from("misk_invoice_deliveries")
    .select("sales_invoice_id")
    .in("sales_invoice_id", ids);
  if (dErr) return out;
  const have = new Set(
    (done ?? []).map((r: { sales_invoice_id: string }) => r.sales_invoice_id),
  );
  for (const r of candidates) {
    if (Date.now() > deadline) break;
    if (have.has(r.id)) continue;
    out.checked++;
    const res = await deliverSalesInvoice(r.id).catch(() => null);
    if (res?.skipped === "brak migracji") break;
    out.delivered += (res?.delivered ?? 0) + (res?.linked ?? 0);
  }
  return out;
}

/** Po odpowiedzi (after z next/server), żeby wystawianie nie czekało na powiadomienia; poza żądaniem – od razu. */
export async function scheduleDelivery(invoiceId: string): Promise<void> {
  try {
    const { after } = await import("next/server");
    after(() => deliverSalesInvoiceQuietly(invoiceId));
  } catch {
    await deliverSalesInvoiceQuietly(invoiceId);
  }
}
