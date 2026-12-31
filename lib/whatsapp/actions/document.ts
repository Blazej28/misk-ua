import { APP_LOCALE, APP_TIME_ZONE } from '@/lib/country'
import { EMAIL_SOURCE_DOUBT } from '@/lib/documents/late-period-core'
import { insertDocuments } from '@/lib/documents/store'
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
import { invoiceFileType } from '@/lib/files/mime'
import { withCompany } from '@/lib/company-link'
import { notifyAccountantsNewDocuments } from '@/lib/documents/flow-server'
import {
  deleteBlobQuietly,
  fileSha256,
  findSameFile,
  plDateTime,
  setFileSha256,
  type SameFileDoc,
} from '@/lib/documents/file-hash'
import { saveOtherFile } from '@/lib/documents/save-other-file'
import { OTHER_FILE_TYPES } from '@/lib/email/inbound-core'
import { normalizeText } from '../router'
import { matchProject } from '@/lib/site-workers/core'
import { licenseFromDocument } from '@/lib/licenses/store'
import { findOtherOwnCompany } from '@/lib/documents/company-move'
import { CM_T } from '@/lib/documents/company-move-texts'
import {
  analysisColumns,
  documentStoragePath,
  documentTypeFor,
  DOCUMENT_KIND_LABEL,
  ingestHint,
} from '@/lib/documents/ingest'

const appLink = (path: string, companyId: string) =>
  withCompany(
    `${(process.env.NEXT_PUBLIC_APP_URL || 'https://mojasuperksiegowa.pl').replace(/\/$/, '')}${path}`,
    companyId,
  )

const SUPPORTED = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']

const KIND_LABEL = DOCUMENT_KIND_LABEL

/**
 * Zapisuje plik z WhatsApp (albo z maila przekazanego na adres firmy, source: 'email') w Dokumentach firmy
 * z odczytem AI. Zwraca linijkę odpowiedzi.
 */
export async function saveWhatsAppDocument(
  ctx: WaContext,
  m: WaMedia,
  index: number,
  opts: {
    skipProtocol?: boolean
    startedAt?: number
    source?: 'whatsapp' | 'email'
    hint?: string
    /** Wynik dla wywołującego: quiet = plik zapisany i osoba nie ma nic do zrobienia (na WhatsAppie nie odpisujemy) */
    outcome?: { quiet?: boolean }
  } = {},
): Promise<string> {
  const note: SaveNote = { routed: '', quiet: false }
  const line = await saveDocumentInner(ctx, m, index, opts, note)
  if (opts.outcome) opts.outcome.quiet = note.quiet && !note.routed
  return note.routed ? `${note.routed}\n${line}` : line
}

interface SaveNote {
  routed: string
  quiet: boolean
}

/** „dodaj do projektu Zielone 8”, „na budowę Modlińska”: osoba podała projekt, do którego ma trafić plik. */
const PROJECT_CAPTION =
  /\b(?:do|na|w)\s+(?:projekt|budow|zlecen|inwestycj)\w*|^(?:projekt|budowa|zlecenie)\b|(?<!\p{L})(?:до|на|в|у)\s+(?:проєкт|проект|об'єкт|об’єкт|будов|замовлен)\p{L}*|^(?:проєкт|проект|об'єкт|об’єкт|будова)(?!\p{L})/u

/** Projekt w toku podany w podpisie pliku; missing = podano projekt, ale nie wiadomo który. */
async function captionProject(companyId: string, text: string): Promise<{ id: string | null; missing: boolean }> {
  const t = normalizeText(text)
  if (!PROJECT_CAPTION.test(t)) return { id: null, missing: false }
  const { data } = await createServiceRoleClient()
    .from('projects')
    .select('id, name')
    .eq('company_id', companyId)
    .eq('status', 'active')
    .limit(500)
  const { project } = matchProject(
    t.replace(PROJECT_CAPTION, ' '),
    (data ?? []).map(p => ({ id: String(p.id), name: String(p.name) })),
  )
  return { id: project?.id ?? null, missing: !project }
}

const PROJECT_MISSING =
  '❓ Файл збережено, але я не знайшла одного проєкту з такою назвою. Виберіть проєкт біля документа в застосунку.'

async function saveDocumentInner(
  ctx: WaContext,
  m: WaMedia,
  index: number,
  opts: { skipProtocol?: boolean; startedAt?: number; source?: 'whatsapp' | 'email'; hint?: string },
  note: SaveNote,
): Promise<string> {
  const source = opts.source ?? 'whatsapp'
  let companyId = ctx.company!.id
  const supabase = createServiceRoleClient()
  const bytes = m.bytes!
  // Podpowiedź rodzaju: treść tej wiadomości, a przy kolejnych zdjęciach z jednej paczki – podpis pierwszego
  const hintText = ctx.text || opts.hint || ''
  const hintNorm = ctx.text ? ctx.normalized : normalizeText(hintText)
  const shownName = m.originalName || null
  // Mail na adres firmy: nadawcy nie da się potwierdzić, więc nie przypisuje plików do projektów
  const projectText = source === 'whatsapp' ? hintText : ''
  let project = await captionProject(companyId, projectText)

  // Ten sam plik już jest w firmie (wysłany drugi raz WhatsAppem, mailem albo dodany w aplikacji): nie zapisujemy kopii
  const sha = fileSha256(bytes)
  const sameFileLine = async (same: SameFileDoc, inCompany: string) => {
    if (ctx.messageId) {
      await supabase
        .from('whatsapp_messages')
        .update({
          processed: true,
          processed_at: new Date().toISOString(),
          document_type: same.document_type,
          document_id: same.id,
        })
        .eq('id', ctx.messageId)
    }
    // Plik już jest: nic do zrobienia, chyba że osoba chciała go tym razem przypisać do projektu
    note.quiet = !project.id && !project.missing
    return `♻️ ${shownName ? `${shownName}: цей файл` : 'Цей файл'} вже є в «Мої документи» (додано ${plDateTime(same.created_at)}) – вдруге я його не зберегла.\n${appLink(`/client/documents?doc=${same.id}`, companyId)}`
  }
  const same = await findSameFile(companyId, sha)
  if (same) return sameFileLine(same, companyId)
  const ext = m.contentType === 'application/pdf' ? 'pdf' : m.contentType.split('/')[1] || 'bin'
  const now = new Date()
  const path = documentStoragePath({ companyId, source, ext, index, now })
  const name = path.slice(path.lastIndexOf('/') + 1)
  const blob = await putPrivateFile(path, Buffer.from(bytes), m.contentType)

  // Plik zbiorczy (wiele faktur w jednym PDF): każda faktura osobno, odczyt w tle (sprzedaż / zakupy wg NIP firmy)
  if (m.contentType === 'application/pdf') {
    const { detectInvoiceBundle, saveInvoiceBundle, startBundleProcessing } = await import('@/lib/documents/bundle')
    const parts = await detectInvoiceBundle(bytes, { companyId, userId: ctx.user!.id })
    if (parts) {
      const fileName = m.originalName || m.fileName || name
      const saved = await saveInvoiceBundle({
        companyId,
        userId: ctx.user!.id,
        bytes,
        fileName,
        parts,
        file: { path, url: blob.url },
        source,
        description: ctx.text ? ctx.text.slice(0, 5000) : null,
        projectId: project.id,
      })
      if (!('error' in saved)) {
        await setFileSha256(String(saved.parent.id), sha)
        if (ctx.messageId) {
          await supabase
            .from('whatsapp_messages')
            .update({
              processed: true,
              processed_at: new Date().toISOString(),
              document_type: 'other',
              document_id: saved.parent.id as string,
            })
            .eq('id', ctx.messageId)
        }
        await startBundleProcessing()
        await notifyAccountantsNewDocuments({
          companyId,
          actorId: ctx.user!.id,
          source,
          count: saved.count,
          name: fileName,
        })
        note.quiet = !project.missing
        return `📚 ${fileName}: у файлі ${saved.count} рахунків. Я їх розділила – кожен потрапить окремо до Рахунків (продаж або закупівлі за кодом компанії).\n${appLink(`/client/documents?doc=${saved.parent.id}`, companyId)}`
      }
      console.error('[whatsapp/document] plik zbiorczy:', saved.error)
    }
  }

  const analysis = await analyzeDocument({
    file: { bytes, mime: m.contentType, name: shownName || name },
    company: { name: ctx.company!.name, nip: ctx.company!.nip },
    hint: [hintText],
    companyId,
    userId: ctx.user!.id,
  })
  const type = documentTypeFor(analysis, hintNorm)

  // NIP (IČO/DIČ, ЄДРПОУ/РНОКПП) nabywcy / sprzedawcy innej firmy tej osoby, a nie aktywnej: zapis od razu w tamtej firmie
  // (z jej uprawnieniami), a nie w firmie wybranej ostatnio w rozmowie
  const { data: ownIds } = await supabase.from('companies').select('regon').eq('id', companyId).maybeSingle()
  const target = ctx.stayInCompany
    ? null
    : await findOtherOwnCompany(ctx.user!.id, analysis.partyNips, {
        id: companyId,
        nip: ctx.company!.nip,
        regon: (ownIds?.regon as string | null) ?? null,
      }).catch(() => null)
  // Zawieszone biuro: pliku nie przenosimy do firmy, w której zmiany są zablokowane
  if (target && ctx.writeBlocked?.companyIds.includes(target.id)) return ctx.writeBlocked.text
  if (target) {
    const twin = await findSameFile(target.id, sha)
    if (twin) return CM_T.sameInTarget(target.name, plDateTime(twin.created_at))
    note.routed = CM_T.routed({ target: target.name, nip: target.nip, party: target.party, current: ctx.company!.name })
    ctx = {
      ...ctx,
      company: { id: target.id, name: target.name, nip: target.companyNip },
      permissions: target.permissions,
    }
    companyId = target.id
    project = await captionProject(companyId, projectText)
    analysis.verification = 'ok'
    analysis.note = CM_T.movedNote
  }

  const { data: doc, error } = await insertDocuments(supabase, {
    company_id: companyId,
    file_name: analysis.counterparty
      ? `${KIND_LABEL[type] ?? 'документ'} – ${analysis.counterparty}`.slice(0, 200)
      : name,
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
    ...(project.id ? { project_id: project.id } : {}),
    month: (analysis.date ?? now.toISOString()).slice(0, 7),
    amount: analysis.amount,
    currency: analysis.amount === null ? null : (analysis.currency ?? 'UAH'),
    doc_date: analysis.date,
    counterparty: analysis.counterparty,
    ...analysisColumns(analysis),
    // Odcisk od razu przy wstawieniu: ten sam plik wysłany równocześnie innym kanałem (WhatsApp + e-mail) zatrzyma
    // unikalny indeks documents(company_id, file_sha256) – sprawdzenie wyżej mija się z nim w czasie odczytu AI
    file_sha256: sha,
    is_test_data: false,
  })
    .select('id')
    .single()
  if (error?.code === '23505' && /file_sha256/.test(`${error.message} ${error.details ?? ''}`)) {
    await deleteBlobQuietly(blob.pathname)
    const twin = await findSameFile(companyId, sha)
    if (twin) return sameFileLine(twin, companyId)
  }
  if (error || !doc) {
    console.error('[whatsapp/document] zapis dokumentu:', error?.message)
    return '❌ Не вдалося зберегти файл. Спробуйте ще раз або додайте його в застосунку.'
  }
  if (ctx.messageId) {
    await supabase
      .from('whatsapp_messages')
      .update({ processed: true, processed_at: new Date().toISOString(), document_type: type, document_id: doc.id })
      .eq('id', ctx.messageId)
  }
  // Księgowa firmy: powiadomienie o nowym dokumencie z WhatsApp / e-maila
  await notifyAccountantsNewDocuments({
    companyId,
    actorId: ctx.user!.id,
    source,
    name: analysis.counterparty ? `${KIND_LABEL[type] ?? 'документ'} – ${analysis.counterparty}` : name,
  })

  // Faktura: dubel, ta sama faktura w KSeF / w Fakturach albo (sprzedaż spoza KSeF) szkic z pytaniem o KSeF
  if (type === 'sales_invoice' || type === 'cost_invoice') {
    const invoiceLine = await handleInvoiceDocument(
      ctx,
      m,
      source,
      {
        id: doc.id,
        company_id: companyId,
        document_type: type,
        ai_invoice_number: analysis.number,
        ai_contractor_nip: analysis.counterpartyNip,
        amount: analysis.amount,
        created_at: now.toISOString(),
      },
      note,
    ).catch(e => {
      console.error('[whatsapp/document] faktura:', (e as Error).message)
      return null
    })
    if (invoiceLine) return invoiceLine
  }

  const amount =
    analysis.amount !== null
      ? `, ${analysis.amount.toLocaleString('uk-UA', { minimumFractionDigits: 2 })} ${analysis.currency ?? 'UAH'}`
      : ''
  const who = analysis.counterparty ? `${type === 'sales_invoice' ? ' для' : ' від'} ${analysis.counterparty}` : ''
  // Czy osoba ma coś zrobić albo sprawdzić; gdy nie – na WhatsAppie nie odpisujemy
  let attention = project.missing
  let line = `✅ Додано: ${KIND_LABEL[type] ?? 'документ'}${who}${analysis.number ? ` № ${analysis.number}` : ''}${amount}.`

  // Zapłacono gotówką / kartą: oznacz zapłatę; karta bez pokrycia na wyciągu → do zwrotu płacącemu
  if (analysis.payment) {
    const m = await applyPaidOnSpotToDocument(doc.id, analysis.payment).catch(() => null)
    if (m) {
      line += ` Оплачено: ${SPOT_METHOD_LABEL[m]}.`
      const { data: d } = await supabase.from('documents').select('refund_status').eq('id', doc.id).maybeSingle()
      if (d?.refund_status === 'to_refund') {
        attention = true
        line +=
          '\n⚠️ У виписці компанії немає цієї оплати карткою – ймовірно, з приватних коштів, до повернення тому, хто платив.'
      }
    }
  }

  // Faktura kosztowa / paragon: AI czyta pozycje i opisuje zakup (kategoria, projekt, płatność, karta → wyciąg)
  if (type === 'cost_invoice' || type === 'receipt') {
    const late = opts.startedAt !== undefined && Date.now() - opts.startedAt > 55_000
    const r = late
      ? null
      : await promotePhotoPurchase(doc.id).catch(e => ({ ok: false as const, error: (e as Error).message }))
    // Zakup czeka na opis albo zatwierdzenie: odpisujemy osobie, która może to zrobić (uprawnienie „Faktury”)
    const canApprove = ctx.permissions.includes('invoices')
    if (r?.ok ? r.refund === 'to_refund' || (canApprove && (!r.approved || r.toDescribe)) : canApprove) attention = true
    if (r?.ok) {
      const { data: inv } = await supabase
        .from('ksef_imported_invoices')
        .select('category:invoice_categories(name), project:projects!project_id(name), payment_status')
        .eq('id', r.invoiceId)
        .maybeSingle()
      const cat = (inv?.category as unknown as { name: string } | null)?.name
      const proj = (inv?.project as unknown as { name: string } | null)?.name
      if (r.toDescribe) {
        const { data: sp } = await supabase
          .from('ksef_imported_invoices')
          .select('project:projects!suggested_project_id(name)')
          .eq('id', r.invoiceId)
          .maybeSingle()
        const sugg = (sp?.project as unknown as { name: string } | null)?.name
        line += `\n🧾 ${r.reading.summary ?? 'Закупівля'} · позицій: ${r.reading.lines.length}${sugg ? ` · пропонований проєкт: ${sugg}` : ''}.\n📝 Передано на опис – особа, яка веде рахунки, перевірить і віднесе до проєкту.`
      } else {
        line += `\n🧾 Опис: ${r.reading.summary ?? 'zakup'} · позицій: ${r.reading.lines.length}${cat ? ` · категорія: ${cat}` : ''}${proj ? ` · проєкт: ${proj}` : ' · без проєкту'}.`
      }
      if (r.payment && !analysis.payment) line += ` Оплачено: ${SPOT_METHOD_LABEL[r.payment]}.`
      if (r.refund === 'to_refund')
        line +=
          '\n⚠️ У виписці компанії немає цієї оплати карткою – позначила «оплачено власними коштами, до повернення».'
      line += r.approved
        ? '\n✔️ Розпізнано впевнено: враховано у витратах і ПДВ місяця за датою виставлення.'
        : '\n✔️ Є сумніви в розпізнаванні: до витрат і ПДВ потрапить після затвердження в «Рахунки → Закупівлі» («Перевірено, затвердити»).'
      if (!r.toDescribe || ctx.permissions.includes('invoices'))
        line += `\nПеревірте і виправте опис: ${appLink(`/ksef/${r.invoiceId}?from=invoices`, companyId)}`
    } else {
      line +=
        '\nЄ в «Мої документи» та в «Рахунки → Закупівлі». Позиції та опис AI доповнить за хвилину – ви перевірите й затвердите їх у Закупівлях.'
    }
  }

  if (type === 'policy') {
    if (!ctx.permissions.includes('fleet')) {
      // Stara polisa: ostrzeżenie także wtedy, gdy nadawca nie dodaje jej do „Moje polisy”
      const warning = analysis.policy ? await expiredPolicyWarning(companyId, analysis.policy).catch(() => '') : ''
      if (warning) {
        attention = true
        line += `\n${warning}`
      }
      line += `${warning ? '\n' : ' '}Додати його до «Мої поліси» може особа з доступом до полісів, авто та лізингу.`
    } else if (analysis.policy) {
      const r = await upsertPolicyFromDocument({
        companyId,
        userId: ctx.user!.id,
        documentUrl: blob.url,
        documentName: name,
        description: ctx.text || null,
        data: analysis.policy,
      })
      if (r.expired || !r.policyId) attention = true
      if (r.policyId) {
        await supabase.from('documents').update({ insurance_policy_id: r.policyId }).eq('id', doc.id)
        line += r.expired ? `\n${r.message}` : ` ${r.message}`
      } else line += r.expired ? `\n${r.message}` : ` Поліс: ${r.message}`
    } else {
      attention = true
      line += ' Не вдалося прочитати дані поліса – заповніть їх у «Мої поліси».'
    }
  }
  // Licencja / koncesja / zezwolenie → Moje dokumenty → Licencje (numer, wydawca, ważność, przypomnienia)
  if (type === 'license') {
    if (!analysis.license) attention = true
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
    const r = await attachLeaseDocument({
      companyId,
      userId: ctx.user!.id,
      documentId: doc.id,
      docType: analysis.leaseDoc,
      file: { bytes, mime: m.contentType },
    })
    if (r.message) {
      attention = true
      line += `\n${r.message}`
    }
  }
  if (analysis.verification === 'to_verify' && analysis.kind !== 'protocol') {
    // Zwykłe zdjęcie (np. z budowy) nie ma danych firmy – to nie jest coś do sprawdzania
    if (!(analysis.kind === 'other' && m.contentType.startsWith('image/'))) attention = true
    line += `\n⚠️ ${analysis.note}`
  }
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
  if (project.missing) line = `${PROJECT_MISSING}\n${line}`
  note.quiet = !attention
  return line
}

/** Rozszerzenie z nazwy pliku („Raport.XLSX” → „xlsx”). */
const extOf = (name: string | null | undefined) =>
  (String(name ?? '')
    .toLowerCase()
    .match(/\.([a-z0-9]{1,5})$/) ?? [])[1] ?? ''

/** Excel, Word, CSV, TXT, ZIP…: zapis bez odczytu AI (jak z maila). Zwraca typ albo null. */
export function otherFileType(m: Pick<WaMedia, 'contentType' | 'originalName' | 'fileName'>): string | null {
  const ct = m.contentType.toLowerCase().split(';')[0].trim()
  if ((Object.values(OTHER_FILE_TYPES) as string[]).includes(ct) && ct !== 'application/xml') return ct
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
      return {
        intent: 'document',
        reply: `Ви не маєте права додавати документи в компанії ${ctx.company.name}. Попросіть власника про доступ.`,
      }
    }
    // Plik nie dotarł (za duży, wygasły link Meta, błąd sieci): mówimy wprost, zamiast „nieobsługiwany rodzaj”
    const failed = ctx.media.filter(m => !m.bytes)
    // Typ z zawartości: faktura pobrana z portalu (Amazon, Google, AliExpress…) bywa wysłana jako „plik” bez typu
    const withBytes = ctx.media
      .filter(m => m.bytes)
      .map(m => ({
        ...m,
        contentType: SUPPORTED.includes(m.contentType)
          ? m.contentType
          : (invoiceFileType(m.contentType, m.bytes!) ?? m.contentType),
      }))
    const files = withBytes
      .filter(m => SUPPORTED.includes(m.contentType) || m.contentType === 'application/xml')
      .slice(0, 5)
    // Excel, Word, CSV, ZIP…: zachowujemy oryginał w „Moje dokumenty” (bez odczytu AI)
    const others = withBytes.filter(m => !files.includes(m) && otherFileType(m)).slice(0, 5)
    const heic = withBytes.some(m => m.contentType === 'image/heic')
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
        // WhatsApp: plik zapisany, nic do zrobienia → bez odpowiedzi (każda jest płatna). Pytanie w podpisie i czat
        // w aplikacji dostają odpowiedź zawsze.
        const mayBeQuiet = ctx.channel !== 'app' && !ctx.text.includes('?')
        for (let i = 0; i < files.length; i++) {
          try {
            const outcome: { quiet?: boolean } = {}
            const line = await saveWhatsAppDocument(ctx, files[i], i, { startedAt, hint, outcome })
            if (!(mayBeQuiet && outcome.quiet)) lines.push(line)
          } catch (e) {
            console.error('[whatsapp/document]', (e as Error).message)
            lines.push(
              `❌ Не вдалося прочитати ${files[i].originalName ? `файл ${files[i].originalName}` : 'один із файлів'}. Надішліть його ще раз або додайте в застосунку.`,
            )
          }
        }
        for (const m of others) {
          const name = m.originalName || m.fileName || 'файл'
          const r = await saveOtherFile({
            companyId: ctx.company!.id,
            userId: ctx.user!.id,
            bytes: m.bytes!,
            contentType: otherFileType(m)!,
            fileName: name,
            note: ctx.text,
            source: 'whatsapp',
          })
          if (r.documentId && ctx.messageId) {
            await createServiceRoleClient()
              .from('whatsapp_messages')
              .update({
                processed: true,
                processed_at: new Date().toISOString(),
                document_type: 'other',
                document_id: r.documentId,
              })
              .eq('id', ctx.messageId)
          }
          const project = r.documentId
            ? await captionProject(ctx.company!.id, ctx.text || hint)
            : { id: null, missing: false }
          if (project.id && !r.duplicate)
            await createServiceRoleClient()
              .from('documents')
              .update({ project_id: project.id })
              .eq('id', r.documentId!)
              .eq('company_id', ctx.company!.id)
          if (project.missing) lines.push(PROJECT_MISSING)
          // Import zakupów z platform (Allegro) dopisuje własną linię przed „✅ …” – wynik importu wysyłamy
          const onlySaved = r.documentId && /^(✅ Додано файл|♻️)/.test(r.line) && !(project.id && r.duplicate)
          if (mayBeQuiet && onlySaved) continue
          lines.push(
            r.documentId
              ? `${r.line}\nУ застосунку: ${appLink(`/client/documents?doc=${r.documentId}`, ctx.company!.id)}`
              : r.line,
          )
        }
        for (const m of failed) lines.push(mediaErrorLine(m))
        if (rejected > 0)
          lines.push(
            heic
              ? '⏭️ Фото HEIC (iPhone) я пропустила – надішліть його як звичайне фото.'
              : '⏭️ Один із файлів має непідтримуваний формат – я його пропустила.',
          )
        return lines.length ? lines.join('\n\n') : null
      },
    }
  },
}

const plTime = (iso: string) =>
  new Date(iso).toLocaleString(APP_LOCALE, {
    timeZone: APP_TIME_ZONE,
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })

/**
 * Faktura ze zdjęcia: zwraca odpowiedź albo null (zwykły komunikat „Dodano”).
 * - dubel → informacja, że już jest (dokument oznaczony, nie liczy się drugi raz),
 * - ta sama faktura w KSeF / w Fakturach → powiązanie (wersja z KSeF jest ważniejsza, zdjęcie zostaje w historii),
 * - sprzedaż, której nigdzie nie ma → szkic z oryginalnym numerem i pytanie: zapisać, wysłać do KSeF?
 */
async function handleInvoiceDocument(
  ctx: WaContext,
  m: WaMedia,
  source: 'whatsapp' | 'email',
  doc: InvoiceDoc,
  note: SaveNote,
): Promise<string | null> {
  const supabase = createServiceRoleClient()
  const nr = doc.ai_invoice_number ? ` nr ${doc.ai_invoice_number}` : ''
  const dup = await findDuplicateDoc(doc)
  if (dup) {
    await supabase.from('documents').update({ duplicate_of: dup.id }).eq('id', doc.id)
    note.quiet = true
    return `♻️ Рахунок${nr} уже є (надіслано ${plTime(dup.created_at)}) – не враховую його вдруге.`
  }
  const match = await findInvoiceMatch(doc)
  if (match.ksef || match.sales) {
    await applyInvoiceMatch(doc, match)
    note.quiet = match.ksef ? true : match.sales!.status !== 'draft'
    if (match.ksef) {
      return match.ksef.sale
        ? `✅ Faktura sprzedaży${nr} jest już w KSeF (${match.ksef.ksefNumber}) i w Fakturach → Sprzedaż. Zdjęcie zachowałam w historii.`
        : `✅ Faktura zakupowa${nr} jest już pobrana z KSeF – ważniejsza jest wersja z KSeF (oryginał). Zdjęcie zachowałam w historii, nie liczy się drugi raz.`
    }
    return match.sales!.status === 'draft'
      ? `📝 Рахунок${nr} уже чекає як чернетка в «Рахунки → Продажі». Фото додала до історії.`
      : `✅ Рахунок${nr} уже є в «Рахунки → Продажі». Фото зберегла в історії.`
  }
  // Zakup spoza KSeF: zwykły komunikat „Dodano” (z oznaczeniem zapłaty) + dopisek o KSeF
  if (doc.document_type === 'cost_invoice') return null
  // Faktura sprzedaży z maila na adres firmy: nadawcy nie da się potwierdzić, więc bez korekty, szkicu
  // i pytania na WhatsAppie (S-02). Szkic tworzy osoba z fakturami w Faktury → Sprzedaż → „Ze zdjęć”.
  if (source === 'email') {
    await supabase
      .from('documents')
      .update({ photo_doubts: [EMAIL_SOURCE_DOUBT] })
      .eq('id', doc.id)
    return `✅ Додано: рахунок продажу${nr} з листа. Він чекає на перевірку в «Рахунки → Продажі → З фото» (сам не виставиться).`
  }
  // Sprzedaż spoza KSeF i spoza aplikacji: szkic do zatwierdzenia
  if (!ctx.permissions.includes('invoices') || !m.bytes) {
    return `✅ Додано: рахунок продажу${nr}. Зберегти його в Рахунках може особа з правом на рахунки («Рахунки → Продажі → З фото»).`
  }
  const company = ctx.company!
  const reading = await readSalesInvoicePhoto({
    file: { bytes: m.bytes, mime: m.contentType },
    company,
    companyId: company.id,
    userId: ctx.user!.id,
  })
  if ('error' in reading)
    return `✅ Додано: рахунок продажу${nr} (фото в «Мої документи»). ${reading.error} – чернетку створите в «Рахунки → Продажі → З фото».`
  if (!reading.number && doc.ai_invoice_number) reading.number = doc.ai_invoice_number
  // Faktura korygująca z innego programu: zapis jako korekta (bez szkicu i bez KSeF) i połączenie z fakturą pierwotną
  if (reading.isCorrection) {
    const { saveFileCorrection } = await import('@/lib/invoicing/sales-corrections')
    const { CORRECTION_TEXTS, fileCorrectionMessage } = await import('@/lib/invoicing/sales-corrections-core')
    const r = await saveFileCorrection({
      companyId: company.id,
      userId: ctx.user!.id,
      reading,
      fileName: reading.number ? `korekta-${reading.number}` : null,
      documentId: doc.id,
    })
    if ('error' in r) return CORRECTION_TEXTS.saveFailed(nr, r.error)
    await supabase
      .from('documents')
      .update({ photo_reviewed_at: new Date().toISOString(), photo_reviewed_by: 'auto', photo_doubts: [] })
      .eq('id', doc.id)
    return `✅ ${fileCorrectionMessage({ number: reading.number, correctedNumber: reading.correctedNumber, originalNumber: r.original?.number ?? null, reduced: r.reduced })}`
  }
  const draft = await createPhotoSalesDraft({
    companyId: company.id,
    userId: ctx.user!.id,
    reading,
    documentId: doc.id,
    file: { bytes: m.bytes, mime: m.contentType, name: `faktura-${doc.ai_invoice_number ?? 'zdjecie'}` },
  })
  if ('error' in draft)
    return `✅ Додано: рахунок продажу${nr} (фото в «Мої документи»). Чернетку підготувати не вдалося: ${draft.error}`
  // Paczka zdjęć: każdy szkic czeka na tę samą odpowiedź (TAK / TAK BEZ KSEF / NIE); starsze szkice z protokołów wygasają
  await supabase
    .from('whatsapp_pending_invoices')
    .update({ status: 'expired', decided_at: new Date().toISOString() })
    .eq('user_id', ctx.user!.id)
    .eq('status', 'pending')
    .neq('kind', 'photo')
  const { error } = await supabase.from('whatsapp_pending_invoices').insert({
    company_id: company.id,
    invoice_id: draft.invoiceId,
    user_id: ctx.user!.id,
    phone: ctx.phone,
    kind: 'photo',
  })
  if (error) console.error('[whatsapp/document] potwierdzenie szkicu:', error.message)
  return `${formatPhotoDraft(draft.line)}\n\n${error ? 'Затвердьте чернетку в застосунку (посилання вище).' : PHOTO_DRAFT_QUESTION}`
}
