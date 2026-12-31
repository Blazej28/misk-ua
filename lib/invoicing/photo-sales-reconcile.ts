import { createServiceRoleClient } from '@/lib/supabase/server'
import { sameInvoice } from '@/lib/documents/invoice-match-core'
import { allRows } from '@/lib/supabase/fetch-all'

/**
 * Faktury sprzedaży z wgranych plików (zdjęcie/PDF z „Moich dokumentów”, „Dodaj dokument”) to faktury wystawione
 * POZA MiSK – w innym programie albo ręcznie. Gdy ta sama faktura jest w KSeF (pobrana z KSeF albo z importu XML
 * „Przenieś z innego programu”), liczy się wersja z KSeF:
 *  - szkic ze zdjęcia znika (dokument zostaje w historii i wiąże się z fakturą z KSeF),
 *  - wystawiona (zatwierdzona) dostaje numer KSeF i status „w KSeF” – opis i płatności zostają.
 * Wystawiona bez odpowiednika w KSeF dostaje „Nie wysyłaj do KSeF” (bez alarmu „po terminie KSeF”).
 * Klucz dopasowania: numer + NIP nabywcy + kwota brutto (sameInvoice).
 */

type Supa = ReturnType<typeof createServiceRoleClient>

interface Target {
  id: string
  number: string | null
  nip: string | null
  gross: number | string | null
  ksefNumber: string | null
  /** Wiersz ksef_imported_invoices (do powiązania dokumentu) */
  ksefRowId: string | null
}

interface PhotoSale {
  id: string
  status: string
  number: string | null
  buyer_nip: string | null
  gross_total: number | string | null
  created_via: string | null
  ksef_skipped_at: string | null
  source_protocol: { document_id?: string | null } | null
}

/** Faktura sprzedaży ze zdjęcia/pliku wgranego w aplikacji (nie z WhatsAppa, gdzie użytkownik sam wybiera „TAK” / „TAK BEZ KSEF”). */
export function isUploadedSale(inv: { created_via?: string | null; source_protocol?: unknown }): boolean {
  const sp = inv.source_protocol as { kind?: string } | null | undefined
  return sp?.kind === 'photo' && inv.created_via !== 'whatsapp'
}

async function loadTargets(sb: Supa, companyId: string): Promise<Target[]> {
  const [{ data: ksef }, { data: arch }, { data: taken }] = await Promise.all([
    allRows(
      sb
        .from('ksef_imported_invoices')
        .select('id, invoice_number, buyer_nip, gross_amount, ksef_number')
        .eq('company_id', companyId)
        .eq('subject_type', 'Subject1'),
    ),
    allRows(
      sb
        .from('archived_invoices')
        .select('id, number, counterparty_nip, gross_amount, ksef_number')
        .eq('company_id', companyId)
        .eq('kind', 'sale'),
    ),
    allRows(sb.from('sales_invoices').select('ksef_number').eq('company_id', companyId).not('ksef_number', 'is', null)),
  ])
  const used = new Set((taken ?? []).map(r => r.ksef_number as string))
  const out: Target[] = []
  for (const r of ksef ?? []) {
    if (r.ksef_number && used.has(r.ksef_number)) continue
    out.push({
      id: r.id,
      number: r.invoice_number,
      nip: r.buyer_nip,
      gross: r.gross_amount,
      ksefNumber: r.ksef_number,
      ksefRowId: r.id,
    })
  }
  const ksefRowByNumber = new Map(out.filter(t => t.ksefNumber).map(t => [t.ksefNumber as string, t.ksefRowId]))
  for (const r of arch ?? []) {
    if (r.ksef_number && used.has(r.ksef_number)) continue
    out.push({
      id: r.id,
      number: r.number,
      nip: r.counterparty_nip,
      gross: r.gross_amount,
      ksefNumber: r.ksef_number ?? null,
      ksefRowId: r.ksef_number ? (ksefRowByNumber.get(r.ksef_number) ?? null) : null,
    })
  }
  // Najpierw te z numerem KSeF – ważniejsze od archiwum bez KSeF
  return out.sort((a, b) => Number(!!b.ksefNumber) - Number(!!a.ksefNumber))
}

function findTarget(
  targets: Target[],
  used: Set<string>,
  inv: { number: string | null; buyer_nip: string | null; gross_total: number | string | null },
) {
  return targets.find(
    t =>
      !used.has(t.id) &&
      !(t.ksefNumber && used.has(t.ksefNumber)) &&
      sameInvoice(
        { number: inv.number, nip: inv.buyer_nip, gross: inv.gross_total },
        { number: t.number, nip: t.nip, gross: t.gross },
      ),
  )
}

async function apply(
  sb: Supa,
  inv: PhotoSale,
  hit: Target | undefined,
  now: string,
): Promise<'linked' | 'removed' | 'skipped' | null> {
  const docId = inv.source_protocol?.document_id ?? null
  if (inv.status === 'draft') {
    if (!hit) return null
    // Szkic to dubel faktury, która już jest (KSeF / import) – usuwamy szkic, dokument zostaje w historii
    if (docId) {
      await sb
        .from('documents')
        .update({
          sales_invoice_id: null,
          ...(hit.ksefRowId ? { ksef_invoice_id: hit.ksefRowId } : {}),
          superseded_at: now,
          photo_reviewed_at: now,
          photo_reviewed_by: 'auto',
          photo_doubts: [],
          photo_draft_error: null,
        })
        .eq('id', docId)
    }
    const { error } = await sb.from('sales_invoices').delete().eq('id', inv.id).eq('status', 'draft')
    if (error) {
      console.error('[photo-sales] usunięcie szkicu-dubla:', error.message)
      return null
    }
    return 'removed'
  }
  if (inv.status !== 'issued') return null
  if (hit?.ksefNumber) {
    const { error } = await sb
      .from('sales_invoices')
      .update({
        ksef_number: hit.ksefNumber,
        ksef_status: 'accepted',
        ksef_error: null,
        ksef_skipped_at: null,
        ksef_skipped_by: null,
      })
      .eq('id', inv.id)
      .is('ksef_number', null)
    if (error) {
      console.error('[photo-sales] połączenie z KSeF:', error.message)
      return null
    }
    if (docId && hit.ksefRowId)
      await sb
        .from('documents')
        .update({ ksef_invoice_id: hit.ksefRowId, superseded_at: now })
        .eq('id', docId)
        .is('ksef_invoice_id', null)
    return 'linked'
  }
  // Wystawiona w innym programie, nie ma jej w KSeF: MiSK jej nie wysyła i nie liczy terminu KSeF
  if (!inv.ksef_skipped_at) {
    const { error } = await sb
      .from('sales_invoices')
      .update({ ksef_skipped_at: now })
      .eq('id', inv.id)
      .is('ksef_skipped_at', null)
    if (!error) return 'skipped'
  }
  return null
}

const PHOTO_COLS = 'id, status, number, buyer_nip, gross_total, created_via, ksef_skipped_at, source_protocol'

/**
 * Po pobraniu z KSeF / imporcie z innego programu: szkice-duble znikają, wystawione łączą się z KSeF.
 * Faktur wystawionych bez odpowiednika nie oznacza (mogą jeszcze dojść z KSeF) – to robi markUploadedSale przy zatwierdzeniu.
 */
export async function reconcilePhotoSales(companyId: string): Promise<{ linked: number; removed: number }> {
  const sb = createServiceRoleClient()
  const { data: photos, error } = await allRows(
    sb
      .from('sales_invoices')
      .select(PHOTO_COLS)
      .eq('company_id', companyId)
      .eq('source_protocol->>kind', 'photo')
      .in('status', ['draft', 'issued'])
      .is('ksef_number', null),
  )
  if (error) {
    console.error('[photo-sales] lista:', error.message)
    return { linked: 0, removed: 0 }
  }
  const list = ((photos ?? []) as PhotoSale[]).filter(isUploadedSale)
  if (!list.length) return { linked: 0, removed: 0 }
  const targets = await loadTargets(sb, companyId)
  if (!targets.length) return { linked: 0, removed: 0 }
  const used = new Set<string>()
  const now = new Date().toISOString()
  let linked = 0
  let removed = 0
  // Wystawione przed szkicami: numer KSeF trafia najpierw do faktury z opisem i płatnościami
  for (const inv of [...list].sort((a, b) => Number(a.status === 'draft') - Number(b.status === 'draft'))) {
    const hit = findTarget(targets, used, inv)
    if (!hit) continue
    if (inv.status === 'issued' && !hit.ksefNumber) continue
    const r = await apply(sb, inv, hit, now)
    if (r === 'linked') linked++
    if (r === 'removed') removed++
    // Kilka szkiców tej samej faktury (dubel pliku) – znikają wszystkie, więc cel zajmuje tylko połączona wystawiona
    if (r === 'linked') {
      used.add(hit.id)
      if (hit.ksefNumber) used.add(hit.ksefNumber)
    }
  }
  return { linked, removed }
}

export async function reconcilePhotoSalesQuietly(companyId: string) {
  try {
    return await reconcilePhotoSales(companyId)
  } catch (e) {
    console.error('[photo-sales] uzgadnianie:', (e as Error).message)
    return { linked: 0, removed: 0 }
  }
}

/** Zatwierdzona faktura z wgranego pliku: łączy się z KSeF, a bez odpowiednika dostaje „Nie wysyłaj do KSeF”. */
export async function markUploadedSale(invoiceId: string): Promise<void> {
  const sb = createServiceRoleClient()
  const { data } = await sb
    .from('sales_invoices')
    .select(`${PHOTO_COLS}, company_id, ksef_number`)
    .eq('id', invoiceId)
    .maybeSingle()
  if (!data || data.status !== 'issued' || data.ksef_number || !isUploadedSale(data)) return
  const targets = await loadTargets(sb, String(data.company_id))
  const hit = findTarget(
    targets.filter(t => t.ksefNumber),
    new Set(),
    data as PhotoSale,
  )
  await apply(sb, data as PhotoSale, hit, new Date().toISOString())
}

/**
 * Przed utworzeniem szkicu z odczytu pliku: ta faktura już jest (KSeF albo import z innego programu)?
 * Wtedy szkic nie powstaje, a dokument wiąże się z fakturą z KSeF.
 */
export async function existingSaleFor(
  companyId: string,
  key: { number: string | null; buyerNip: string | null; gross: number | null },
): Promise<{ ksefRowId: string | null; number: string | null } | null> {
  if (!key.number) return null
  const sb = createServiceRoleClient()
  const targets = await loadTargets(sb, companyId)
  const hit = findTarget(targets, new Set(), { number: key.number, buyer_nip: key.buyerNip, gross_total: key.gross })
  return hit ? { ksefRowId: hit.ksefRowId, number: hit.number } : null
}
