import { createServiceRoleClient } from '@/lib/supabase/server'
import { putPrivateFile } from '@/lib/storage/private-blob'
import { analyzeDocument, type DocumentAnalysis } from '@/lib/documents/analyze'
import { expiredPolicyWarning, upsertPolicyFromDocument } from '@/lib/documents/policy'
import { attachLeaseDocument } from '@/lib/leases/documents'
import type { WaContext, WaMedia, WhatsAppAction } from '../router'
import { protocolFromDocument } from './protocol'
import { applyPaidOnSpotToDocument, SPOT_METHOD_LABEL } from '@/lib/invoicing/paid-on-spot'
import { applyInvoiceMatch, findDuplicateDoc, findInvoiceMatch, type InvoiceDoc } from '@/lib/documents/invoice-match'
import { createPhotoSalesDraft, readSalesInvoicePhoto } from '@/lib/invoicing/invoice-photo'
import { formatPhotoDraft, PHOTO_DRAFT_QUESTION } from '@/lib/invoicing/invoice-photo-core'
import { promotePhotoPurchase } from '@/lib/documents/photo-purchase'
import { withCompany } from '@/lib/company-link'
import { notifyAccountantsNewDocuments } from '@/lib/documents/flow-server'
import { fileSha256, findSameFile, plDateTime, setFileSha256 } from '@/lib/documents/file-hash'
import { saveOtherFile } from '@/lib/documents/save-other-file'
import { OTHER_FILE_TYPES } from '@/lib/email/inbound-core'
import { normalizeText } from '../router'
import { licenseFromDocument } from '@/lib/licenses/store'
import { findOtherOwnCompany } from '@/lib/documents/company-move'
import { CM_T } from '@/lib/documents/company-move-texts'

const appLink = (path: string, companyId: string) =>
  withCompany(`${(process.env.NEXT_PUBLIC_APP_URL || 'https://mojasuperksiegowa.pl').replace(/\/$/, '')}${path}`, companyId)

const SUPPORTED = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']

const KIND_LABEL: Record<string, string> = {
  cost_invoice: 'faktura kosztowa',
  sales_invoice: 'faktura sprzedaży',
  receipt: 'paragon',
  policy: 'polisa',
  contract: 'umowa',
  protocol: 'protokół odbioru',
  bank_statement: 'wyciąg bankowy',
  other: 'dokument',
}

/** Rodzaj dokumentu w aplikacji na podstawie odczytu AI i podpowiedzi z treści wiadomości. */
export function documentTypeFor(a: Pick<DocumentAnalysis, 'kind' | 'companyRole'> | null, hint: string): string {
  if (/\bpolis|ubezpiecz/.test(hint)) return 'policy'
  // licencja / koncesja / zezwolenie w nazwie lub dopisku – o ile AI nie widzi faktury (faktura za licencję to koszt)
  if (/ліценз|лиценз|\blicenc|концес|дозвіл на|\bzezwoleni/.test(hint) && a?.kind !== 'invoice' && a?.kind !== 'receipt') return 'license'
  if (/\bparagon/.test(hint)) return 'receipt'
  if (/\bfaktur.*sprzedaz|\bsprzedaz/.test(hint)) return 'sales_invoice'
  // „wystaw fakturę / faktury na podstawie zdjęć” – to nasza sprzedaż (wcześniej samo „faktur” dawało koszt)
  if (/(^|[^\p{L}])(wystaw|вистав|выстав)/u.test(hint) && a?.companyRole !== 'buyer' && (!a?.kind || a.kind === 'invoice' || a.kind === 'other')) return 'sales_invoice'
  // „faktura” w dopisku nie mówi, czyja: gdy AI widzi naszą firmę jako sprzedawcę (np. „wystaw faktury z załączników”), to sprzedaż
  if (a?.kind === 'invoice' && a.companyRole === 'seller') return 'sales_invoice'
  // „protokół / protokol / протокол” w nazwie pliku / opisie: protokół wykonanych prac (z niego wystawia się fakturę), o ile AI nie widzi faktury
  if (/protok|протокол/.test(hint) && a?.kind !== 'invoice') return 'protocol'
  if (/\bkoszt|\bzakup/.test(hint) && (!a?.kind || a.kind === 'invoice' || a.kind === 'other')) return 'cost_invoice'
  if (/\bfaktur/.test(hint) && (!a?.kind || a.kind === 'invoice' || a.kind === 'other')) return 'cost_invoice'
  switch (a?.kind) {
    case 'invoice':
      return a.companyRole === 'seller' ? 'sales_invoice' : 'cost_invoice'
    case 'receipt':
      return 'receipt'
    case 'policy':
      return 'policy'
    case 'license':
      return 'license'
    case 'contract':
      return 'contract'
    case 'protocol':
      return 'protocol'
    case 'bank':
      return 'bank_statement'
    default:
      return 'other'
  }
}

/**
 * Zapisuje plik z WhatsApp (albo z maila przekazanego na adres firmy, source: 'email') w Dokumentach firmy
 * z odczytem AI. Zwraca linijkę odpowiedzi.
 */
export async function saveWhatsAppDocument(
  ctx: WaContext,
  m: WaMedia,
  index: number,
  opts: { skipProtocol?: boolean; startedAt?: number; source?: 'whatsapp' | 'email'; hint?: string } = {},
): Promise<string> {
  const note = { routed: '' }
  const line = await saveDocumentInner(ctx, m, index, opts, note)
  return note.routed ? `${note.routed}\n${line}` : line
}

async function saveDocumentInner(
  ctx: WaContext,
  m: WaMedia,
  index: number,
  opts: { skipProtocol?: boolean; startedAt?: number; source?: 'whatsapp' | 'email'; hint?: string },
  note: { routed: string },
): Promise<string> {
  const source = opts.source ?? 'whatsapp'
  let companyId = ctx.company!.id
  const supabase = createServiceRoleClient()
  const bytes = m.bytes!
  // Podpowiedź rodzaju: treść tej wiadomości, a przy kolejnych zdjęciach z jednej paczki – podpis pierwszego
  const hintText = ctx.text || opts.hint || ''
  const hintNorm = ctx.text ? ctx.normalized : normalizeText(hintText)
  const shownName = m.originalName || null

  // Ten sam plik już jest w firmie (wysłany drugi raz WhatsAppem, mailem albo dodany w aplikacji): nie zapisujemy kopii
  const sha = fileSha256(bytes)
  const same = await findSameFile(companyId, sha)
  if (same) {
    if (ctx.messageId) {
      await supabase
        .from('whatsapp_messages')
        .update({ processed: true, processed_at: new Date().toISOString(), document_type: same.document_type, document_id: same.id })
        .eq('id', ctx.messageId)
    }
    return `♻️ ${shownName ? `${shownName}: цей файл` : 'Цей файл'} вже є в «Мої документи» (додано ${plDateTime(same.created_at)}) – вдруге я його не зберегла.\n${appLink(`/client/documents?doc=${same.id}`, companyId)}`
  }
  const ext = m.contentType === 'application/pdf' ? 'pdf' : m.contentType.split('/')[1] || 'bin'
  const now = new Date()
  const y = now.getFullYear()
  const mo = String(now.getMonth() + 1).padStart(2, '0')
  const name = `${source === 'email' ? 'email' : 'whatsapp'}-${now.toISOString().slice(0, 10)}-${Date.now()}-${index}.${ext}`
  const path = `documents/${companyId}/${y}/${mo}/${name}`
  const blob = await putPrivateFile(path, Buffer.from(bytes), m.contentType)

  const analysis = await analyzeDocument({
    file: { bytes, mime: m.contentType, name: shownName || name },
    company: { name: ctx.company!.name, nip: ctx.company!.nip },
    hint: [hintText],
    companyId,
  })
  const type = documentTypeFor(analysis, hintNorm)

  // NIP (IČO/DIČ, ЄДРПОУ/РНОКПП) nabywcy / sprzedawcy innej firmy tej osoby, a nie aktywnej: zapis od razu w tamtej firmie
  // (z jej uprawnieniami), a nie w firmie wybranej ostatnio w rozmowie
  const { data: ownIds } = await supabase.from('companies').select('regon').eq('id', companyId).maybeSingle()
  const target = await findOtherOwnCompany(ctx.user!.id, analysis.partyNips, { id: companyId, nip: ctx.company!.nip, regon: (ownIds?.regon as string | null) ?? null }).catch(() => null)
  if (target) {
    const twin = await findSameFile(target.id, sha)
    if (twin) return CM_T.sameInTarget(target.name, plDateTime(twin.created_at))
    note.routed = CM_T.routed({ target: target.name, nip: target.nip, party: target.party, current: ctx.company!.name })
    ctx = { ...ctx, company: { id: target.id, name: target.name, nip: target.companyNip }, permissions: target.permissions }
    companyId = target.id
    analysis.verification = 'ok'
    analysis.note = CM_T.movedNote
  }

  const { data: doc, error } = await supabase
    .from('documents')
    .insert({
      company_id: companyId,
      file_name: analysis.counterparty ? `${KIND_LABEL[type] ?? 'dokument'} – ${analysis.counterparty}`.slice(0, 200) : name,
      // Nazwa nadana przez wysyłającego (np. „FV 12-2026.pdf”); zdjęcie z aparatu jej nie ma
      original_file_name: (shownName || name).slice(0, 200),
      document_type: type,
      description: ctx.text ? ctx.text.slice(0, 5000) : null,
      file_path: path,
      file_url: blob.url,
      mime_type: m.contentType,
      file_size: bytes.length,
      status: 'received',
      source,
      uploaded_by: ctx.user!.id,
      month: (analysis.date ?? now.toISOString()).slice(0, 7),
      amount: analysis.amount,
      currency: analysis.amount === null ? null : analysis.currency ?? 'UAH',
      doc_date: analysis.date,
      counterparty: analysis.counterparty,
      verification_status: analysis.verification,
      verification_note: analysis.note,
      tax_authority: analysis.authority,
      ai_invoice_number: analysis.number,
      ai_issue_date: analysis.date,
      ai_contractor_nip: analysis.counterpartyNip,
      ai_contractor_name: analysis.counterparty,
      ai_gross_amount: analysis.amount,
      ai_currency: analysis.currency,
      ai_confidence: analysis.confidence,
      is_test_data: false,
    })
    .select('id')
    .single()
  if (error || !doc) {
    console.error('[whatsapp/document] zapis dokumentu:', error?.message)
    return '❌ Nie udało się zapisać pliku. Spróbuj ponownie albo dodaj go w aplikacji.'
  }
  await setFileSha256(String(doc.id), sha)
  if (ctx.messageId) {
    await supabase
      .from('whatsapp_messages')
      .update({ processed: true, processed_at: new Date().toISOString(), document_type: type, document_id: doc.id })
      .eq('id', ctx.messageId)
  }
  // Księgowa firmy: powiadomienie o nowym dokumencie z WhatsApp / e-maila
  await notifyAccountantsNewDocuments({ companyId, actorId: ctx.user!.id, source, name: analysis.counterparty ? `${KIND_LABEL[type] ?? 'dokument'} – ${analysis.counterparty}` : name })

  // Faktura: dubel, ta sama faktura w KSeF / w Fakturach albo (sprzedaż spoza KSeF) szkic z pytaniem o KSeF
  if (type === 'sales_invoice' || type === 'cost_invoice') {
    const invoiceLine = await handleInvoiceDocument(ctx, m, {
      id: doc.id,
      company_id: companyId,
      document_type: type,
      ai_invoice_number: analysis.number,
      ai_contractor_nip: analysis.counterpartyNip,
      amount: analysis.amount,
      created_at: now.toISOString(),
    }).catch(e => {
      console.error('[whatsapp/document] faktura:', (e as Error).message)
      return null
    })
    if (invoiceLine) return invoiceLine
  }

  const amount = analysis.amount !== null ? `, ${analysis.amount.toLocaleString('pl-PL', { minimumFractionDigits: 2 })} ${analysis.currency ?? 'UAH'}` : ''
  const who = analysis.counterparty ? `${type === 'sales_invoice' ? ' dla' : ' od'} ${analysis.counterparty}` : ''
  let line = `✅ Dodano: ${KIND_LABEL[type] ?? 'dokument'}${who}${analysis.number ? ` nr ${analysis.number}` : ''}${amount}.`

  // Zapłacono gotówką / kartą: oznacz zapłatę; karta bez pokrycia na wyciągu → do zwrotu płacącemu
  if (analysis.payment) {
    const m = await applyPaidOnSpotToDocument(doc.id, analysis.payment).catch(() => null)
    if (m) {
      line += ` Zapłacono: ${SPOT_METHOD_LABEL[m]}.`
      const { data: d } = await supabase.from('documents').select('refund_status').eq('id', doc.id).maybeSingle()
      if (d?.refund_status === 'to_refund') line += '\n⚠️ Na wyciągu firmy nie ma tej płatności kartą – prawdopodobnie z prywatnych środków, do zwrotu płacącemu.'
    }
  }

  // Faktura kosztowa / paragon: AI czyta pozycje i opisuje zakup (kategoria, projekt, płatność, karta → wyciąg)
  if (type === 'cost_invoice' || type === 'receipt') {
    const late = opts.startedAt !== undefined && Date.now() - opts.startedAt > 55_000
    const r = late ? null : await promotePhotoPurchase(doc.id).catch(e => ({ ok: false as const, error: (e as Error).message }))
    if (r?.ok) {
      const { data: inv } = await supabase
        .from('ksef_imported_invoices')
        .select('category:invoice_categories(name), project:projects!project_id(name), payment_status')
        .eq('id', r.invoiceId)
        .maybeSingle()
      const cat = (inv?.category as unknown as { name: string } | null)?.name
      const proj = (inv?.project as unknown as { name: string } | null)?.name
      if (r.toDescribe) {
        const { data: sp } = await supabase.from('ksef_imported_invoices').select('project:projects!suggested_project_id(name)').eq('id', r.invoiceId).maybeSingle()
        const sugg = (sp?.project as unknown as { name: string } | null)?.name
        line += `\n🧾 ${r.reading.summary ?? 'Zakup'} · pozycji: ${r.reading.lines.length}${sugg ? ` · proponowany projekt: ${sugg}` : ''}.\n📝 Trafiła do opisu – fakturzystka sprawdzi ją i przypisze do projektu.`
      } else {
        line += `\n🧾 Opis: ${r.reading.summary ?? 'zakup'} · pozycji: ${r.reading.lines.length}${cat ? ` · kategoria: ${cat}` : ''}${proj ? ` · projekt: ${proj}` : ' · bez projektu'}.`
      }
      if (r.payment && !analysis.payment) line += ` Zapłacono: ${SPOT_METHOD_LABEL[r.payment]}.`
      if (r.refund === 'to_refund') line += '\n⚠️ Na wyciągu firmy nie ma tej płatności kartą – oznaczyłam „zapłacono ze środków własnych, do zwrotu”.'
      line += r.approved
        ? '\n✔️ Odczyt pewny: zaksięgowana w kosztach i VAT miesiąca wg daty wystawienia.'
        : '\n✔️ Są wątpliwości w odczycie: do kosztów i VAT trafi po zatwierdzeniu w Faktury → Zakupy („Sprawdzone, zatwierdź”).'
      if (!r.toDescribe || ctx.permissions.includes('invoices')) line += `\nSprawdź i popraw opis: ${appLink(`/ksef/${r.invoiceId}?from=invoices`, companyId)}`
    } else {
      line += '\nJest w „Moje dokumenty” i w Faktury → Zakupy. Pozycje i opis AI uzupełni za chwilę – sprawdzisz i zatwierdzisz je w Zakupach.'
    }
  }

  if (type === 'policy') {
    if (!ctx.permissions.includes('fleet')) {
      // Stara polisa: ostrzeżenie także wtedy, gdy nadawca nie dodaje jej do „Moje polisy”
      const warning = analysis.policy ? await expiredPolicyWarning(companyId, analysis.policy).catch(() => '') : ''
      if (warning) line += `\n${warning}`
      line += `${warning ? '\n' : ' '}Do „Moje polisy” może ją dodać osoba z dostępem do polis, pojazdów i leasingów.`
    } else if (analysis.policy) {
      const r = await upsertPolicyFromDocument({
        companyId,
        userId: ctx.user!.id,
        documentUrl: blob.url,
        documentName: name,
        description: ctx.text || null,
        data: analysis.policy,
      })
      if (r.policyId) {
        await supabase.from('documents').update({ insurance_policy_id: r.policyId }).eq('id', doc.id)
        line += r.expired ? `\n${r.message}` : ` ${r.message}`
      } else line += r.expired ? `\n${r.message}` : ` Polisa: ${r.message}`
    } else {
      line += ' Nie odczytałem danych polisy – uzupełnij ją w „Moje polisy”.'
    }
  }
  // Licencja / koncesja / zezwolenie → Moje dokumenty → Licencje (numer, wydawca, ważność, przypomnienia)
  if (type === 'license') {
    const lic = await licenseFromDocument(supabase, {
      companyId,
      documentId: String(doc.id),
      fileName: m.originalName || name,
      ai: analysis.license ?? null,
      userId: ctx.user?.id ?? null,
    }).catch(e => {
      console.error('[whatsapp/document] licencja:', (e as Error).message)
      return null
    })
    if (lic) line += ` ${lic.message}`
  }
  // Umowa / harmonogram / aneks leasingu → „Leasingi” (przypięcie do umowy albo nowa umowa z odczytanymi danymi)
  if (analysis.leaseDoc) {
    const r = await attachLeaseDocument({ companyId, userId: ctx.user!.id, documentId: doc.id, docType: analysis.leaseDoc, file: { bytes, mime: m.contentType } })
    if (r.message) line += `\n${r.message}`
  }
  if (analysis.verification === 'to_verify' && analysis.kind !== 'protocol') line += `\n⚠️ ${analysis.note}`
  // Protokół odbioru robót: od razu szkic faktury sprzedaży do zatwierdzenia
  if (analysis.kind === 'protocol' && !opts.skipProtocol) {
    const draft = await protocolFromDocument(ctx, m).catch(e => {
      console.error('[whatsapp/document] protokół:', (e as Error).message)
      return null
    })
    if (draft) return draft
  }
  // Link do dokumentu – „gdzie jest to, co wysłałem?”
  if (!line.includes('/ksef/')) line += `\nУ застосунку: ${appLink(`/client/documents?doc=${doc.id}`, companyId)}`
  return line
}

/** Rozszerzenie z nazwy pliku („Raport.XLSX” → „xlsx”). */
const extOf = (name: string | null | undefined) => (String(name ?? '').toLowerCase().match(/\.([a-z0-9]{1,5})$/) ?? [])[1] ?? ''

/** Excel, Word, CSV, TXT, ZIP…: zapis bez odczytu AI (jak z maila). Zwraca typ albo null. */
export function otherFileType(m: Pick<WaMedia, 'contentType' | 'originalName' | 'fileName'>): string | null {
  const ct = m.contentType.toLowerCase().split(';')[0].trim()
  if ((Object.values(OTHER_FILE_TYPES) as string[]).includes(ct)) return ct
  const byExt = OTHER_FILE_TYPES[extOf(m.originalName) || extOf(m.fileName)]
  return byExt ?? null
}

/** Dlaczego plik nie dotarł – komunikat dla użytkownika. */
export function mediaErrorLine(m: Pick<WaMedia, 'error' | 'originalName'>): string {
  const name = m.originalName ? `${m.originalName}: ` : ''
  return m.error === 'too_large'
    ? `❌ ${name}файл завеликий (ліміт ${MAX_DOC_MB} МБ). Надішліть менший файл або додайте його в застосунку: Мої документи → «Додати документ».`
    : `❌ ${name}не вдалося завантажити файл з WhatsApp. Надішліть його ще раз за хвилину.`
}
const MAX_DOC_MB = 50

/** Podpis paczki zdjęć: WhatsApp wysyła każde zdjęcie osobno, a tekst jest tylko przy pierwszym (albo tuż przed nim). */
async function recentCaption(phone: string, messageId: string | null): Promise<string> {
  if (!phone) return ''
  const since = new Date(Date.now() - 2 * 60_000).toISOString()
  let q = createServiceRoleClient()
    .from('whatsapp_messages')
    .select('id, body')
    .eq('user_phone', phone)
    .eq('direction', 'incoming')
    .gte('created_at', since)
    .neq('body', '')
    .order('created_at', { ascending: false })
    .limit(3)
  if (messageId) q = q.neq('id', messageId)
  const { data } = await q
  return String((data ?? []).find(r => String(r.body ?? '').trim())?.body ?? '').slice(0, 1000)
}

export const documentAction: WhatsAppAction = {
  key: 'document',
  priority: 10,
  match: ctx => ctx.media.length > 0,
  handle: async ctx => {
    if (!ctx.user || !ctx.company) return null
    if (!ctx.permissions.includes('documents')) {
      return { intent: 'document', reply: `Nie masz uprawnień do dodawania dokumentów w firmie ${ctx.company.name}. Poproś właściciela o dostęp.` }
    }
    // Plik nie dotarł (za duży, wygasły link Meta, błąd sieci): mówimy wprost, zamiast „nieobsługiwany rodzaj”
    const failed = ctx.media.filter(m => !m.bytes)
    // Typ z zawartości: faktura pobrana z portalu (Amazon, Google, AliExpress…) bywa wysłana jako „plik” bez typu
    const withBytes = ctx.media
      .filter(m => m.bytes)
      .map(m => ({ ...m, contentType: m.contentType.toLowerCase().split(';')[0].trim() }))
    const files = withBytes.filter(m => SUPPORTED.includes(m.contentType)).slice(0, 5)
    // Excel, Word, CSV, ZIP…: zachowujemy oryginał w „Moje dokumenty” (bez odczytu AI)
    const others = withBytes.filter(m => !files.includes(m) && otherFileType(m)).slice(0, 5)
    const heic = withBytes.some(m => m.contentType === 'image/heic' || m.contentType === 'image/heif')
    const rejected = withBytes.length - files.length - others.length
    if (!files.length && !others.length) {
      const reply = failed.length
        ? failed.map(mediaErrorLine).join('\n')
        : heic
          ? 'Це фото у форматі HEIC (iPhone). Надішліть його як звичайне фото або знімок екрана.'
          : 'Цей тип файлу не підтримується. Надішліть фото (JPG, PNG), PDF або файл Excel, Word, CSV чи XML.'
      return { intent: failed.length ? 'document_error' : 'document', reply }
    }
    const count = files.length + others.length
    return {
      intent: 'document',
      reply: `📄 Маю ${count === 1 ? 'файл' : `${count} файли`} для фірми ${ctx.company.name}. Читаю і за хвилину напишу, що додала.`,
      background: async () => {
        const lines: string[] = []
        const startedAt = Date.now()
        const hint = ctx.text ? '' : await recentCaption(ctx.phone, ctx.messageId).catch(() => '')
        for (let i = 0; i < files.length; i++) {
          try {
            lines.push(await saveWhatsAppDocument(ctx, files[i], i, { startedAt, hint }))
          } catch (e) {
            console.error('[whatsapp/document]', (e as Error).message)
            lines.push(`❌ Не вдалося прочитати ${files[i].originalName ? `файл ${files[i].originalName}` : 'один із файлів'}. Надішліть його ще раз або додайте в застосунку.`)
          }
        }
        for (const m of others) {
          const name = m.originalName || m.fileName || 'файл'
          const r = await saveOtherFile({ companyId: ctx.company!.id, userId: ctx.user!.id, bytes: m.bytes!, contentType: otherFileType(m)!, fileName: name, note: ctx.text, source: 'whatsapp' })
          if (r.documentId && ctx.messageId) {
            await createServiceRoleClient()
              .from('whatsapp_messages')
              .update({ processed: true, processed_at: new Date().toISOString(), document_type: 'other', document_id: r.documentId })
              .eq('id', ctx.messageId)
          }
          lines.push(r.documentId ? `${r.line}\nУ застосунку: ${appLink(`/client/documents?doc=${r.documentId}`, ctx.company!.id)}` : r.line)
        }
        for (const m of failed) lines.push(mediaErrorLine(m))
        if (rejected > 0) lines.push(heic ? '⏭️ Фото HEIC (iPhone) я пропустила – надішліть його як звичайне фото.' : '⏭️ Один із файлів має непідтримуваний формат – я його пропустила.')
        return lines.join('\n\n')
      },
    }
  },
}

const plTime = (iso: string) => new Date(iso).toLocaleString('pl-PL', { timeZone: 'Europe/Warsaw', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

/**
 * Faktura ze zdjęcia: zwraca odpowiedź albo null (zwykły komunikat „Dodano”).
 * - dubel → informacja, że już jest (dokument oznaczony, nie liczy się drugi raz),
 * - ta sama faktura w KSeF / w Fakturach → powiązanie (wersja z KSeF jest ważniejsza, zdjęcie zostaje w historii),
 * - sprzedaż, której nigdzie nie ma → szkic z oryginalnym numerem i pytanie: zapisać, wysłać do KSeF?
 */
async function handleInvoiceDocument(ctx: WaContext, m: WaMedia, doc: InvoiceDoc): Promise<string | null> {
  const supabase = createServiceRoleClient()
  const nr = doc.ai_invoice_number ? ` nr ${doc.ai_invoice_number}` : ''
  const dup = await findDuplicateDoc(doc)
  if (dup) {
    await supabase.from('documents').update({ duplicate_of: dup.id }).eq('id', doc.id)
    return `♻️ Fakturę${nr} już mam (wysłana ${plTime(dup.created_at)}) – nie liczę jej drugi raz.`
  }
  const match = await findInvoiceMatch(doc)
  if (match.ksef || match.sales) {
    await applyInvoiceMatch(doc, match)
    if (match.ksef) {
      return match.ksef.sale
        ? `✅ Faktura sprzedaży${nr} jest już w KSeF (${match.ksef.ksefNumber}) i w Fakturach → Sprzedaż. Zdjęcie zachowałam w historii.`
        : `✅ Faktura zakupowa${nr} jest już pobrana z KSeF – ważniejsza jest wersja z KSeF (oryginał). Zdjęcie zachowałam w historii, nie liczy się drugi raz.`
    }
    return match.sales!.status === 'draft'
      ? `📝 Faktura${nr} czeka już jako szkic w Fakturach → Sprzedaż. Zdjęcie dołączyłam w historii.`
      : `✅ Faktura${nr} jest już w Fakturach → Sprzedaż. Zdjęcie zachowałam w historii.`
  }
  // Zakup spoza KSeF: zwykły komunikat „Dodano” (z oznaczeniem zapłaty) + dopisek o KSeF
  if (doc.document_type === 'cost_invoice') return null
  // Sprzedaż spoza KSeF i spoza aplikacji: szkic do zatwierdzenia
  if (!ctx.permissions.includes('invoices') || !m.bytes) {
    return `✅ Dodano: faktura sprzedaży${nr}. Nie ma jej w KSeF – zapisać ją w Fakturach może osoba z uprawnieniem do faktur (Faktury → Sprzedaż → „Ze zdjęć”).`
  }
  const company = ctx.company!
  const reading = await readSalesInvoicePhoto({ file: { bytes: m.bytes, mime: m.contentType }, company, companyId: company.id })
  if ('error' in reading) return `✅ Dodano: faktura sprzedaży${nr} (zdjęcie w „Moje dokumenty”). ${reading.error} – szkic utworzysz w Faktury → Sprzedaż → „Ze zdjęć”.`
  if (!reading.number && doc.ai_invoice_number) reading.number = doc.ai_invoice_number
  // Faktura korygująca z innego programu: zapis jako korekta (bez szkicu i bez KSeF) i połączenie z fakturą pierwotną
  if (reading.isCorrection) {
    const { saveFileCorrection } = await import('@/lib/invoicing/sales-corrections')
    const { CORRECTION_TEXTS, fileCorrectionMessage } = await import('@/lib/invoicing/sales-corrections-core')
    const r = await saveFileCorrection({ companyId: company.id, userId: ctx.user!.id, reading, fileName: reading.number ? `korekta-${reading.number}` : null, documentId: doc.id })
    if ('error' in r) return CORRECTION_TEXTS.saveFailed(nr, r.error)
    await supabase.from('documents').update({ photo_reviewed_at: new Date().toISOString(), photo_reviewed_by: 'auto', photo_doubts: [] }).eq('id', doc.id)
    return `✅ ${fileCorrectionMessage({ number: reading.number, correctedNumber: reading.correctedNumber, originalNumber: r.original?.number ?? null, reduced: r.reduced })}`
  }
  const draft = await createPhotoSalesDraft({
    companyId: company.id,
    userId: ctx.user!.id,
    reading,
    documentId: doc.id,
    file: { bytes: m.bytes, mime: m.contentType, name: `faktura-${doc.ai_invoice_number ?? 'zdjecie'}` },
  })
  if ('error' in draft) return `✅ Dodano: faktura sprzedaży${nr} (zdjęcie w „Moje dokumenty”). Szkicu nie udało się przygotować: ${draft.error}`
  // Paczka zdjęć: każdy szkic czeka na tę samą odpowiedź (TAK / TAK BEZ KSEF / NIE); starsze szkice z protokołów wygasają
  await supabase
    .from('whatsapp_pending_invoices')
    .update({ status: 'expired', decided_at: new Date().toISOString() })
    .eq('user_id', ctx.user!.id)
    .eq('status', 'pending')
    .neq('kind', 'photo')
  const { error } = await supabase
    .from('whatsapp_pending_invoices')
    .insert({ company_id: company.id, invoice_id: draft.invoiceId, user_id: ctx.user!.id, phone: ctx.phone, kind: 'photo' })
  if (error) console.error('[whatsapp/document] potwierdzenie szkicu:', error.message)
  return `${formatPhotoDraft(draft.line)}\n\n${error ? 'Zatwierdź szkic w aplikacji (link wyżej).' : PHOTO_DRAFT_QUESTION}`
}
