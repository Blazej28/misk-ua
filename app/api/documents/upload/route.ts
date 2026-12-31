import { apiError } from '@/lib/http/api-errors'
import { canImportTaxInfo } from '@/lib/tax/access'
import { APP_LOCALE } from '@/lib/country'
import { insertDocuments } from '@/lib/documents/store'
import { putPrivateFile } from '@/lib/storage/private-blob'
import { invoiceFileType, withEffectiveMime } from '@/lib/files/mime'
import { fileSha256, findSameFile, setFileSha256 } from '@/lib/documents/file-hash'
import { analysisColumns, documentStoragePath, documentTypeFor, ingestHint, invoiceSide } from '@/lib/documents/ingest'
import { autoMoveProtocolDocuments } from '@/lib/documents/protocol-move'
import { type NextRequest, NextResponse, after } from 'next/server'
import { checkCompanyIfClosed } from '@/lib/closing/check'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { canView } from '@/lib/team'
import { DOCUMENT_TYPES, parseAmount, parseDate, projectInCompany } from '@/lib/documents/payment'
import { findOtherOwnCompany, moveDocumentToCompany } from '@/lib/documents/company-move'
import { CM_T } from '@/lib/documents/company-move-texts'
import { analyzeDocument, type DocumentAnalysis } from '@/lib/documents/analyze'
import { applyPaidOnSpotToDocument } from '@/lib/invoicing/paid-on-spot'
import { PURCHASE_DOC_TYPES, promotePhotoPurchase } from '@/lib/documents/photo-purchase'
import { draftPhotoSale } from '@/lib/documents/photo-review'
import { taxAuthorityFromText } from '@/lib/taxes/classify'
import { upsertPolicyFromDocument } from '@/lib/documents/policy'
import { licenseFromDocument } from '@/lib/licenses/store'
import { licenseManualFromForm as licenseManual } from '@/lib/licenses/core'
import { attachLeaseDocument } from '@/lib/leases/documents'
import { importTaxInfoPdf, looksLikeTaxInfo } from '@/lib/tax/import'
import { importAccountantPayrollPdf } from '@/lib/hr/accountant-payroll-import'
import { looksLikePayroll } from '@/lib/hr/accountant-payroll'
import { moduleDisabledMessage } from '@/lib/modules/server'
import { readCashReport, type CashReportReading } from '@/lib/cash-register/analyze'
import { saveCashReports } from '@/lib/cash-register/server'
import { canWriteCash, cashScope } from '@/lib/cash-register/access'
import { mergeBreakdown, totalsOf } from '@/lib/cash-register/core'
import { formFile, StagedFileError } from '@/lib/storage/upload-staging'
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_MB } from '@/lib/storage/upload-limits'
import { BUNDLE_DOC_TYPES, detectInvoiceBundle, saveInvoiceBundle, startBundleProcessing } from '@/lib/documents/bundle'
import { notifyAccountantsNewDocuments } from '@/lib/documents/flow-server'
import { safeErrorText } from '@/lib/security/safe-error'

// Odczyt dokumentu przez AI (czy dotyczy firmy, ZUS / urząd) trwa zwykle kilka–kilkanaście sekund
export const maxDuration = 300

// Najwyżej 50 MB: plik ponad 4 MB przeglądarka wysyła najpierw do magazynu (lib/storage/staged-upload.ts)
const MAX_FILE_SIZE = MAX_UPLOAD_BYTES

// Allowed MIME types
const ALLOWED_MIME_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document', // .docx
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', // .xlsx
  'text/csv',
  'application/msword', // .doc
  'application/vnd.ms-excel', // .xls
  'application/xml', // e-faktura XML (UBL / Peppol, XRechnung, ZUGFeRD, FatturaPA)
  'text/xml',
]

export async function POST(request: NextRequest) {
  const __fd = await request
    .clone()
    .formData()
    .catch(() => null)
  // Raport z kasy fiskalnej może wgrać także Kasjer (uprawnienie cash_reports) bez prawa do dokumentów
  const __cash = __fd?.get('documentType') === 'cash_report'
  const __g = await requireCompanyAccess((__fd?.get('companyId') as string | null) ?? null, {
    permission: __cash ? undefined : 'documents',
    module: __cash ? 'cash_register' : undefined,
    ownOnly: true,
    write: true,
  })
  if (__g.error) return __g.error
  if (__cash && (!cashScope(__g.access) || !canWriteCash(__g.access.permissions))) {
    return NextResponse.json({ error: 'Nie masz uprawnień do dodawania raportów z kasy' }, { status: 403 })
  }
  after(() => checkCompanyIfClosed((__fd?.get('companyId') as string | null) ?? null))
  const supabase = createServiceRoleClient()

  try {
    const formData = await request.formData()
    let rawFile: File | null
    try {
      rawFile = await formFile(formData, (formData.get('companyId') as string | null) ?? null)
    } catch (e) {
      if (e instanceof StagedFileError)
        return NextResponse.json({ success: false, error: safeErrorText(e?.message) }, { status: 400 })
      throw e
    }
    // Safari przy przeciąganiu z dysku potrafi podać pusty typ pliku: wtedy typ z rozszerzenia nazwy
    let file = rawFile instanceof File && rawFile.size > 0 ? withEffectiveMime(rawFile, ALLOWED_MIME_TYPES) : null
    // Faktura pobrana z portalu (Amazon, Google, AliExpress…) bywa bez rozszerzenia i z ogólnym typem: typ z zawartości pliku
    if (file && !ALLOWED_MIME_TYPES.includes(file.type)) {
      const sniffed = invoiceFileType(file.type, new Uint8Array(await file.slice(0, 8192).arrayBuffer()))
      if (sniffed === 'image/heic') {
        return NextResponse.json(
          {
            success: false,
            error: 'Zdjęcie jest w formacie HEIC (iPhone). Zapisz je jako JPG albo zrób zrzut ekranu i dodaj ponownie.',
          },
          { status: 400 },
        )
      }
      if (sniffed) file = new File([file], file.name, { type: sniffed, lastModified: file.lastModified })
    }
    const companyId = formData.get('companyId') as string | null
    const text = (k: string, max = 500) => {
      const v = formData.get(k)
      return typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null
    }
    const documentName = text('documentName', 200)
    const rawType = text('documentType', 40)
    // „Rozpoznaj automatycznie” (domyślne w „Dodaj dokument”): rodzaj ustala AI po odczycie pliku,
    // a do tego czasu traktujemy plik jak fakturę (plik zbiorczy z wieloma fakturami też się rozdzieli)
    const autoType = rawType === 'auto'
    // Plik ze spinacza w czacie MiSKI: przy identyfikatorze innej firmy osoby MiSKA zapisuje go od razu w tamtej firmie
    const fromChat = formData.get('fromChat') === '1'
    let documentType = autoType
      ? 'invoice'
      : rawType && (DOCUMENT_TYPES as readonly string[]).includes(rawType)
        ? rawType
        : 'other'
    const description = text('description', 5000)
    const month = text('month', 7)
    const counterparty = text('counterparty', 300)
    const projectId = text('projectId', 64)
    const amount = parseAmount(formData.get('amount'))
    const currency = (text('currency', 3) ?? 'UAH').toUpperCase()
    const docDate = parseDate(formData.get('docDate'))

    // Notatka może być bez pliku; pozostałe dokumenty wymagają pliku
    if (!file && documentType !== 'note') {
      return NextResponse.json({ success: false, error: 'Wybierz plik przed dodaniem dokumentu.' }, { status: 400 })
    }
    if (!file && !documentName && !description) {
      return NextResponse.json({ success: false, error: 'Wpisz tytuł albo treść notatki.' }, { status: 400 })
    }
    if (Number.isNaN(amount)) {
      return NextResponse.json({ success: false, error: 'Nieprawidłowa kwota.' }, { status: 400 })
    }
    if (docDate === undefined) {
      return NextResponse.json({ success: false, error: 'Nieprawidłowa data dokumentu.' }, { status: 400 })
    }
    if (!/^[A-Z]{3}$/.test(currency)) {
      return NextResponse.json({ success: false, error: 'Nieprawidłowa waluta.' }, { status: 400 })
    }

    if (!companyId) {
      return NextResponse.json(
        { success: false, error: 'Brakuje aktywnej firmy. Wybierz firmę i spróbuj ponownie.' },
        { status: 400 },
      )
    }

    if (projectId && !(await projectInCompany(projectId, companyId))) {
      return NextResponse.json({ success: false, error: 'Ten projekt nie należy do wybranej firmy.' }, { status: 400 })
    }

    // Polisa: opcjonalnie wpis w „Moje polisy” (wymaga uprawnienia „Polisy, pojazdy i leasingi”).
    // Pola z formularza są opcjonalne — brakujące uzupełnia odczyt AI z pliku.
    const addPolicy = documentType === 'policy' && formData.get('addToPolicies') === '1'
    const manualPolicy = {
      number: text('policyNumber', 100),
      insurer: text('insurerName', 200),
      startDate: parseDate(formData.get('policyStart')) ?? null,
      endDate: parseDate(formData.get('policyEnd')) ?? null,
    }
    if (addPolicy && !__g.access.permissions.includes('fleet')) {
      return NextResponse.json(
        { success: false, error: 'Nie masz uprawnień do „Moje polisy”. Odznacz dodawanie polisy.' },
        { status: 403 },
      )
    }
    if (addPolicy && manualPolicy.startDate && manualPolicy.endDate && manualPolicy.endDate < manualPolicy.startDate) {
      return NextResponse.json(
        { success: false, error: 'Koniec ochrony nie może być przed jej początkiem.' },
        { status: 400 },
      )
    }

    const now = new Date()
    const year = now.getFullYear()
    const monthNum = String(now.getMonth() + 1).padStart(2, '0')
    let blob: { pathname: string; url: string } | null = null
    let storagePath: string | null = null
    let fileSha: string | null = null

    if (file) {
      // Validate file size
      if (file.size > MAX_FILE_SIZE) {
        return NextResponse.json(
          { success: false, error: `Plik jest za duży. Maksymalny rozmiar to ${MAX_UPLOAD_MB} MB.` },
          { status: 400 },
        )
      }

      // Validate MIME type
      if (!ALLOWED_MIME_TYPES.includes(file.type)) {
        return NextResponse.json({ success: false, error: 'Ten typ pliku nie jest obsługiwany.' }, { status: 400 })
      }

      // Ten sam plik już dodany (ta sama nazwa i rozmiar albo ta sama zawartość – np. wcześniej z WhatsAppa
      // lub maila pod inną nazwą): nie dodajemy drugiej kopii
      fileSha = fileSha256(new Uint8Array(await file.arrayBuffer()))
      let { data: dup } = await supabase
        .from('documents')
        .select('*')
        .eq('company_id', companyId)
        .eq('original_file_name', file.name)
        .eq('file_size', file.size)
        .order('created_at', { ascending: true })
        .limit(1)
        .maybeSingle()
      if (!dup) {
        const same = await findSameFile(companyId, fileSha)
        if (same) dup = (await supabase.from('documents').select('*').eq('id', same.id).maybeSingle()).data
      }
      // Pracownik nie widzi cudzych dokumentów, a Kasjer bez uprawnienia Dokumenty – żadnych (przegląd 15.12, C-7):
      // tylko informacja, że plik już jest w firmie
      const seesDup =
        dup &&
        !(__g.access.ownOnly && dup.uploaded_by !== __g.access.user.id) &&
        (!__cash || __g.access.isSuperAdmin || canView(__g.access.role, __g.access.permissions, 'documents'))
      if (dup && !seesDup) {
        return NextResponse.json({
          success: true,
          duplicate: true,
          document: null,
          taxInfo: null,
          message: `${file.name}: ten plik już jest w dokumentach firmy. Nie dodano drugiej kopii.`,
        })
      }
      if (dup) {
        let taxInfo: { items: { period: string; tax_type: string; amount: number }[]; matched: number } | null = null
        // Informacja podatkowa, której wcześniej nie odczytano: odczytujemy ją teraz
        const processed =
          typeof dup.verification_note === 'string' &&
          dup.verification_note.startsWith('Informacja podatkowa od księgowej')
        if (
          !processed &&
          __g.access.permissions.includes('finance') &&
          canImportTaxInfo(__g.access) &&
          looksLikeTaxInfo({
            mime: file.type,
            authority: dup.tax_authority,
            texts: [file.name, documentName, description],
          })
        ) {
          const r = await importTaxInfoPdf({
            companyId,
            bytes: new Uint8Array(await file.arrayBuffer()),
            fileName: file.name,
            userId: __g.access.user.id,
            documentId: dup.id,
          }).catch(() => null)
          if (r?.ok) taxInfo = { items: r.items, matched: r.matched }
        }
        const added = new Date(dup.created_at).toLocaleDateString(APP_LOCALE)
        return NextResponse.json({
          success: true,
          duplicate: true,
          document: dup,
          taxInfo,
          message: `${file.name}: ten plik już jest w „Moje dokumenty” (dodany ${added}${dup.tax_authority ? ', oznaczenie „Podatki”' : ''}). Nie dodano drugiej kopii.${
            taxInfo?.items.length
              ? ` Odczytano kwoty do zapłaty: ${taxInfo.items.map(i => `${i.tax_type} ${i.period}`).join(', ')}.`
              : ''
          }`,
        })
      }

      // Create storage path
      storagePath = documentStoragePath({ companyId, source: 'upload', fileName: file.name })

      // Upload to Vercel Blob
      try {
        // Store jest prywatny: plik oddaje /api/files/... po sprawdzeniu dostępu do firmy
        blob = await putPrivateFile(storagePath, file, file.type)
      } catch (uploadError) {
        console.error('[documents] upload error', uploadError)
        return NextResponse.json({ success: false, error: 'Nie udało się przesłać pliku.' }, { status: 500 })
      }
    }

    // Plik zbiorczy (wiele faktur w jednym PDF, np. eksport z innego programu): każda faktura osobno,
    // z własnymi stronami PDF; odczyt (sprzedaż / zakupy wg NIP firmy, łączenie z KSeF) rusza w tle
    if (
      file &&
      blob &&
      storagePath &&
      file.type === 'application/pdf' &&
      (BUNDLE_DOC_TYPES as readonly string[]).includes(documentType)
    ) {
      const bytes = new Uint8Array(await file.arrayBuffer())
      const parts = await detectInvoiceBundle(bytes, { companyId, userId: __g.access.user.id })
      if (parts) {
        const saved = await saveInvoiceBundle({
          companyId,
          userId: __g.access.user.id,
          bytes,
          fileName: file.name,
          parts,
          file: { path: storagePath, url: blob.url },
          description,
          projectId,
        })
        if (!('error' in saved)) {
          if (fileSha) await setFileSha256(String(saved.parent.id), fileSha)
          after(() => startBundleProcessing())
          // Księgowa firmy: powiadomienie o nowych fakturach od klienta
          after(() =>
            notifyAccountantsNewDocuments({
              companyId,
              actorId: __g.access.user.id,
              source: 'upload',
              count: saved.count,
              name: file.name,
            }),
          )
          return NextResponse.json({
            success: true,
            document: saved.parent,
            bundle: { count: saved.count, repeated: saved.repeated },
            message: `${file.name}: w pliku jest ${saved.count} faktur. Rozdzieliłam je – każda faktura jest osobnym dokumentem i trafi do Faktur (sprzedaż albo zakupy wg NIP firmy). Faktury, które już są w programie, tylko się połączą. Odczyt potrwa kilka minut.${saved.repeated ? ` Powtórzone w pliku: ${saved.repeated} (dodane raz).` : ''}`,
          })
        }
        console.error('[documents] plik zbiorczy:', saved.error)
      }
    }

    // Czy dokument dotyczy tej firmy i czy to ZUS / urząd (plik czyta AI; notatka tylko po tekście)
    let analysis: DocumentAnalysis | null = null
    // Raport z kasy fiskalnej: AI czyta okres, paragony i kwoty wg stawek (zamiast ogólnego odczytu dokumentu)
    const isCash = documentType === 'cash_report'
    let cashReading: CashReportReading | null = null
    if (file && isCash) {
      const { data: company } = await supabase.from('companies').select('nip').eq('id', companyId).maybeSingle()
      cashReading = await readCashReport({
        file: { bytes: new Uint8Array(await file.arrayBuffer()), mime: file.type, name: file.name },
        companyNip: company?.nip ?? null,
        companyId,
      })
      const t = totalsOf(mergeBreakdown(cashReading.reports.flatMap(r => r.vat_breakdown)))
      const last =
        cashReading.reports
          .map(r => r.date_to)
          .sort()
          .pop() ?? null
      analysis = {
        verification: cashReading.ok && !cashReading.verifyNote ? 'ok' : 'to_verify',
        note: cashReading.ok
          ? (cashReading.verifyNote ?? 'Raport z kasy odczytany')
          : (cashReading.error ?? 'Nie odczytano raportu'),
        kind: 'other',
        companyRole: 'seller',
        authority: null,
        amount: t.gross || null,
        currency: t.gross ? 'UAH' : null,
        date: last,
        counterparty: null,
        counterpartyNip: null,
        number: cashReading.reports[0]?.report_number ?? null,
        confidence: null,
        policy: null,
      }
    } else if (file) {
      const { data: company } = await supabase.from('companies').select('name, nip').eq('id', companyId).maybeSingle()
      analysis = await analyzeDocument({
        file: { bytes: new Uint8Array(await file.arrayBuffer()), mime: file.type, name: file.name },
        company: { name: company?.name ?? '', nip: company?.nip ?? null },
        hint: [documentName, description, counterparty],
        companyId,
        userId: __g.access.user.id,
      })
    }
    // Rodzaj rozpoznany przez AI (faktura kosztowa / sprzedaży, paragon, polisa, umowa, wyciąg, inny);
    // użytkownik poprawi go w „Moje dokumenty” → menu ⋯ → „Zmień rodzaj”
    if (autoType) {
      documentType = analysis ? documentTypeFor(analysis, ingestHint([documentName, description])) : 'other'
    }
    // „Faktura” bez rodzaju: AI mówi, czy firma kupuje, czy sprzedaje → koszt (Zakupy, czeka na KSeF) albo sprzedaż (szkic w Fakturach)
    documentType = invoiceSide(documentType, analysis)
    const taxAuthority = analysis ? analysis.authority : taxAuthorityFromText(documentName, description, counterparty)
    const finalAmount = amount ?? analysis?.amount ?? null

    const cleanup = async () => {
      if (!blob) return
      try {
        const { deletePrivateFiles } = await import('@/lib/storage/private-blob')
        await deletePrivateFiles([blob.pathname])
      } catch (cleanupError) {
        console.error('[documents] failed to cleanup orphaned file', cleanupError)
      }
    }

    // Insert record into database
    try {
      const documentRecord = {
        company_id: companyId,
        // Odcisk pliku od razu przy zapisie: unikalny indeks (skrypt 220) odrzuci ten sam plik wysłany drugi raz w tej samej sekundzie
        ...(fileSha ? { file_sha256: fileSha } : {}),
        file_name: documentName || file?.name || 'Notatka',
        original_file_name: file?.name ?? null,
        document_type: documentType,
        description: description,
        file_path: storagePath,
        file_url: blob?.url ?? null,
        mime_type: file?.type ?? null,
        file_size: file?.size ?? null,
        status: 'received',
        uploaded_by: __g.access.user.id,
        month:
          month ||
          (docDate
            ? docDate.slice(0, 7)
            : analysis?.date && isCash
              ? analysis.date.slice(0, 7)
              : `${year}-${monthNum}`),
        project_id: projectId,
        // Puste pola uzupełnia odczyt AI (pomaga w podpowiedziach płatności)
        amount: finalAmount,
        currency: finalAmount === null ? null : amount !== null ? currency : (analysis?.currency ?? currency),
        doc_date: docDate ?? analysis?.date ?? null,
        counterparty: counterparty ?? analysis?.counterparty ?? null,
        ...analysisColumns(analysis),
        tax_authority: taxAuthority,
        is_test_data: false,
        test_batch_id: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }

      const { data: insertedDocument, error: dbError } = await insertDocuments(supabase, documentRecord)
        .select()
        .single()

      if (dbError && dbError.code === '23505' && /file_sha256/.test(`${dbError.message} ${dbError.details ?? ''}`)) {
        // Ten sam plik wysłany równocześnie drugi raz (podwójne kliknięcie, dwie karty) – zostaje pierwszy dokument
        await cleanup()
        return NextResponse.json({
          success: true,
          duplicate: true,
          document: null,
          taxInfo: null,
          message: `${file?.name ?? 'Plik'}: ten plik już jest w „Moje dokumenty” (wysłany przed chwilą). Nie dodano drugiej kopii.`,
        })
      }
      if (dbError) {
        console.error('[documents] database insert error', dbError)

        await cleanup()

        return NextResponse.json({ success: false, error: 'Nie udało się zapisać dokumentu w bazie.' }, { status: 500 })
      }
      if (fileSha && insertedDocument?.id) await setFileSha256(String(insertedDocument.id), fileSha)

      // NIP nabywcy / sprzedawcy innej firmy tej osoby (a nie tej): z czatu MiSKI dokument od razu trafia do tamtej firmy
      // (dalej: zakup, szkic sprzedaży i powiadomienie w firmie dokumentu); w „Dodaj dokument” – ostrzeżenie z nazwą firmy
      let otherCompany: { id: string; name: string; nip: string; question: string } | null = null
      if (file && !isCash && insertedDocument?.id && analysis?.partyNips) {
        const { data: own } = await supabase
          .from('companies')
          .select('name, nip, regon')
          .eq('id', companyId)
          .maybeSingle()
        const match = await findOtherOwnCompany(__g.access.user.id, analysis.partyNips, {
          id: companyId!,
          nip: (own?.nip as string | null) ?? null,
          regon: (own?.regon as string | null) ?? null,
        }).catch(() => null)
        if (match) {
          const moved = fromChat
            ? await moveDocumentToCompany(String(insertedDocument.id), match.id).catch(() => null)
            : null
          if (moved?.ok) {
            insertedDocument.company_id = match.id
            insertedDocument.verification_status = 'ok'
            otherCompany = {
              id: match.id,
              name: match.name,
              nip: match.nip,
              question: CM_T.routed({
                target: match.name,
                nip: match.nip,
                party: match.party,
                current: String(own?.name ?? ''),
              }),
            }
          } else {
            otherCompany = {
              id: match.id,
              name: match.name,
              nip: match.nip,
              question: CM_T.emailHint(match.name, match.nip),
            }
          }
        }
      }

      // Protokół, a firma ma protokolantów: sam trafia do Protokołów (protokolant zleceniodawcy, podpięcie wystawionej faktury)
      if (documentType === 'protocol' && insertedDocument?.id) {
        const docId = String(insertedDocument.id)
        after(() => autoMoveProtocolDocuments(companyId!, [docId]).catch(e => console.warn('[documents] protokół', e)))
      }
      // Księgowa firmy dostaje powiadomienie o nowym dokumencie (status „Otrzymany” w „Wszystkie dokumenty”)
      after(() =>
        notifyAccountantsNewDocuments({
          companyId: companyId!,
          actorId: __g.access.user.id,
          source: 'upload',
          name: String(insertedDocument?.file_name ?? '') || null,
        }),
      )

      // Faktura, która już jest w KSeF: od razu wiążemy zdjęcie z wersją z KSeF (nie liczy się drugi raz)
      if (insertedDocument?.ai_invoice_number && ['invoice', 'cost_invoice', 'sales_invoice'].includes(documentType)) {
        try {
          const { applyInvoiceMatch, findInvoiceMatch } = await import('@/lib/documents/invoice-match')
          const m = await findInvoiceMatch(insertedDocument)
          if (m.ksef) await applyInvoiceMatch(insertedDocument, { ksef: m.ksef })
        } catch (matchError) {
          console.error('[documents] invoice match', matchError)
        }
      }

      // Wpis w „Moje polisy”: nowa polisa, kontynuacja (ten sam numer) albo aneks — bez duplikatów
      let policyWarning: string | null = null
      if (otherCompany && otherCompany.id !== insertedDocument?.company_id) policyWarning = otherCompany.question
      let policyMessage: string | null = null
      if (addPolicy && insertedDocument) {
        const ai = analysis?.policy
        const result = await upsertPolicyFromDocument({
          companyId,
          userId: __g.access.user.id,
          documentUrl: blob?.url ?? null,
          documentName: insertedDocument.file_name,
          description,
          data: {
            number: manualPolicy.number ?? ai?.number ?? null,
            insurer: manualPolicy.insurer ?? ai?.insurer ?? counterparty ?? null,
            type: ai?.type ?? 'other',
            startDate: manualPolicy.startDate ?? ai?.startDate ?? null,
            endDate: manualPolicy.endDate ?? ai?.endDate ?? null,
            premium: amount !== null ? Math.abs(amount) : (ai?.premium ?? null),
            frequency: ai?.frequency ?? 'annual',
            insuredObject: ai?.insuredObject ?? null,
            relation: ai?.relation ?? 'new',
            baseNumber: ai?.baseNumber ?? null,
            sumInsured: ai?.sumInsured ?? null,
          },
        })
        if (result.policyId) {
          await supabase
            .from('documents')
            .update({ insurance_policy_id: result.policyId })
            .eq('id', insertedDocument.id)
          insertedDocument.insurance_policy_id = result.policyId
          // Stara polisa: pokazujemy jako ostrzeżenie, nie jako sukces
          if (result.expired) policyWarning = result.message
          else policyMessage = result.message
        } else {
          policyWarning = result.message
        }
      }

      // Licencja / koncesja / zezwolenie: wpis w Moje dokumenty → Licencje (numer, wydawca, ważność, przypomnienia)
      let licenseId: string | null = null
      if (documentType === 'license' && insertedDocument) {
        const lic = await licenseFromDocument(supabase, {
          companyId: companyId!,
          documentId: String(insertedDocument.id),
          fileName: String(insertedDocument.file_name ?? ''),
          ai: analysis?.license ?? null,
          manual: licenseManual(formData),
          licenseId: text('licenseId', 64),
          userId: __g.access.user.id,
        }).catch(e => {
          console.error('[documents] licencja', e)
          return null
        })
        if (lic) {
          licenseId = lic.license.id
          policyMessage = policyMessage ? `${policyMessage} ${lic.message}` : lic.message
        }
      }

      // Sprzedaż z kasy: zapis raportów odczytanych ze skanu
      let cashResult: {
        saved: number
        duplicates: number
        gross: number
        months: string[]
        error: string | null
      } | null = null
      if (isCash && insertedDocument) {
        if (cashReading?.ok) {
          const r = await saveCashReports({
            companyId: companyId!,
            inputs: cashReading.reports,
            documentId: insertedDocument.id,
            source: 'ai',
            userId: __g.access.user.id,
            verifyNote: cashReading.verifyNote,
          }).catch(e => ({ saved: [], duplicates: 0, errors: [(e as Error).message], ready: true }))
          cashResult = {
            saved: r.saved.length,
            duplicates: r.duplicates,
            gross: Math.round(r.saved.reduce((s, x) => s + x.gross_total, 0) * 100) / 100,
            months: [...new Set(r.saved.map(x => x.period_month))].sort(),
            error: r.errors[0] ?? null,
          }
        } else {
          cashResult = {
            saved: 0,
            duplicates: 0,
            gross: 0,
            months: [],
            error: cashReading?.error ?? 'Nie odczytano raportu',
          }
        }
      }

      // Informacja podatkowa od księgowej (PDF, dowolny wybrany typ): zobowiązania, „Do zapłaty”, dopasowanie przelewów
      let taxInfo: { items: { period: string; tax_type: string; amount: number }[]; matched: number } | null = null
      if (
        file &&
        !isCash &&
        insertedDocument &&
        __g.access.permissions.includes('finance') &&
        canImportTaxInfo(__g.access) &&
        analysis?.kind !== 'payroll' &&
        looksLikeTaxInfo({
          mime: file.type,
          kind: analysis?.kind,
          authority: taxAuthority,
          texts: [file.name, documentName, description],
        })
      ) {
        const r = await importTaxInfoPdf({
          companyId,
          bytes: new Uint8Array(await file.arrayBuffer()),
          fileName: file.name,
          userId: __g.access.user.id,
          documentId: insertedDocument.id,
        }).catch(() => null)
        if (r?.ok) {
          taxInfo = { items: r.items, matched: r.matched }
          const { data: fresh } = await supabase
            .from('documents')
            .select('*')
            .eq('id', insertedDocument.id)
            .maybeSingle()
          if (fresh) Object.assign(insertedDocument, fresh)
        } else if (r && r.mismatch) policyWarning = r.error
      }

      // Lista płac / lista rachunków / rachunek do umowy od księgowej (PDF): Kadry → Płace → „Listy wynagrodzeń”
      if (
        file &&
        !isCash &&
        insertedDocument &&
        !taxInfo &&
        file.type === 'application/pdf' &&
        !(PURCHASE_DOC_TYPES as readonly string[]).includes(documentType) &&
        documentType !== 'sales_invoice' &&
        __g.access.permissions.includes('hr') &&
        (analysis?.kind === 'payroll' || looksLikePayroll([file.name, documentName, description])) &&
        !(await moduleDisabledMessage(companyId!, 'hr'))
      ) {
        const r = await importAccountantPayrollPdf({
          companyId: companyId!,
          bytes: new Uint8Array(await file.arrayBuffer()),
          fileName: file.name,
          userId: __g.access.user.id,
          documentId: insertedDocument.id,
        }).catch(() => null)
        if (r?.ok) {
          policyMessage = policyMessage ? `${policyMessage} ${r.message}` : r.message
          const { data: fresh } = await supabase
            .from('documents')
            .select('*')
            .eq('id', insertedDocument.id)
            .maybeSingle()
          if (fresh) Object.assign(insertedDocument, fresh)
        } else if (r && r.mismatch) policyWarning = r.error
      }

      // Paragon / faktura „zapłacono gotówką / kartą”: oznacz zapłatę, kartę sprawdź na wyciągu (do zwrotu, gdy jej nie ma)
      if (insertedDocument && !isCash && analysis?.payment) {
        const m = await applyPaidOnSpotToDocument(insertedDocument.id, analysis.payment).catch(() => null)
        if (m) {
          const { data: fresh } = await supabase
            .from('documents')
            .select('*')
            .eq('id', insertedDocument.id)
            .maybeSingle()
          if (fresh) Object.assign(insertedDocument, fresh)
        }
      }

      // Faktura kosztowa / paragon: AI czyta pozycje i opisuje zakup (kategoria, projekt, płatność) – w tle,
      // dokument trafia do Faktury → Zakupy jako faktura do opisania, tak jak faktury z KSeF
      if (
        file &&
        !isCash &&
        insertedDocument &&
        (PURCHASE_DOC_TYPES as readonly string[]).includes(documentType) &&
        !insertedDocument.ksef_invoice_id
      ) {
        const docId = insertedDocument.id as string
        after(() =>
          promotePhotoPurchase(docId)
            .then(r => (r.ok ? undefined : r.skipped ? undefined : console.warn('[documents] opis zakupu:', r.error)))
            .catch(e => console.error('[documents] opis zakupu', e)),
        )
      }

      // Faktura sprzedaży spoza KSeF: AI od razu przygotowuje szkic (pewny odczyt = od razu wystawiona, bez KSeF) – w tle
      if (
        file &&
        !isCash &&
        insertedDocument &&
        documentType === 'sales_invoice' &&
        !insertedDocument.sales_invoice_id &&
        !insertedDocument.ksef_invoice_id
      ) {
        const docId = insertedDocument.id as string
        after(() =>
          draftPhotoSale(docId)
            .then(r => (r.ok || r.skipped ? undefined : console.warn('[documents] szkic sprzedaży:', r.error)))
            .catch(e => console.error('[documents] szkic sprzedaży', e)),
        )
      }

      // Umowa / harmonogram / aneks leasingu: przypięcie do umowy w „Leasingi” (albo nowa umowa z odczytanymi danymi)
      if (file && !isCash && insertedDocument && analysis?.leaseDoc) {
        const r = await attachLeaseDocument({
          companyId: companyId!,
          userId: __g.access.user.id,
          documentId: insertedDocument.id,
          docType: analysis.leaseDoc,
          file: { bytes: new Uint8Array(await file.arrayBuffer()), mime: file.type },
        })
        if (r.message) policyMessage = policyMessage ? `${policyMessage} ${r.message}` : r.message
        if (r.leaseId) insertedDocument.lease_id = r.leaseId
      }

      return NextResponse.json({
        success: true,
        document: insertedDocument,
        taxInfo,
        warning: policyWarning,
        policyMessage,
        licenseId,
        cash: cashResult,
        otherCompany,
        message: 'Dokument został dodany.',
      })
    } catch (dbError) {
      console.error('[documents] database insert error', dbError)

      await cleanup()

      return NextResponse.json({ success: false, error: 'Nie udało się zapisać dokumentu w bazie.' }, { status: 500 })
    }
  } catch (error) {
    console.error('[documents] API error:', error)
    return apiError(500, 'server')
  }
}
