import { insertDocuments } from '@/lib/documents/store'
import crypto from 'crypto'
import { get } from '@vercel/blob'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { putPrivateFile } from '@/lib/storage/private-blob'
import { metaFromNumber } from '../meta'
import { deliverWhatsApp } from '../send'
import { isDemoCompany } from '@/lib/demo/guard'
import { saveOutgoingWhatsApp, sessionOpen, whatsappConfigured } from '../send'
import {
  isPersonAnswer,
  parseForwardCommand,
  personMatches,
  splitRecipientCompany,
  type ForwardCommand,
} from '../forward-core'
import { matchCompanyInText } from '../company-match'
import type { WaContext, WaMedia, WhatsAppAction } from '../router'
import { safeErrorText } from '@/lib/security/safe-error'
import { allRows } from '@/lib/supabase/fetch-all'
import { todayInCountry } from '@/lib/today'

/**
 * „Wyślij do Andrii Kowalczuk i napisz podpisany tak jak chciałeś” + plik:
 * 1. szukamy osoby w firmie (konto z numerem telefonu, karta zleceniobiorcy),
 * 2. plik zapisujemy w kartotece tej osoby (Kadry → osoba → Dokumenty) albo w Dokumentach firmy
 *    jako zwykły dokument – BEZ odczytu kwot i bez księgowania (to nie jest koszt ani ZUS),
 * 3. wysyłamy plik z dopiskiem na WhatsApp tej osoby, jeśli pisała do MiSKi w ostatnich 24 h (zasada Meta);
 *    inaczej mówimy wprost, że wysłać się nie da i co zrobić.
 */

const BUCKET = 'invoice-attachments'
const SEND_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']

interface Person {
  name: string
  userId: string | null
  phone: string | null
  workerId: string | null
  companyId: string
  companyName: string
}

const safeName = (name: string) =>
  name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\w.() -]+/g, '_')
    .slice(-120) || 'dokument.pdf'

async function findPeople(companies: { id: string; name: string }[], query: string): Promise<Person[]> {
  const supabase = createServiceRoleClient()
  const ids = companies.map(c => c.id)
  const nameOf = (id: string) => companies.find(c => c.id === id)?.name ?? ''
  const [{ data: members }, { data: workers }] = await Promise.all([
    supabase.from('company_users').select('user_id, company_id').in('company_id', ids),
    allRows(
      supabase.from('attendance_workers').select('id, company_id, first_name, last_name, active').in('company_id', ids),
    ),
  ])
  const userIds = [...new Set((members ?? []).map(m => m.user_id as string))]
  const { data: users } = userIds.length
    ? await supabase.from('users').select('id, name, phone').in('id', userIds)
    : { data: [] }
  const out: Person[] = []
  for (const m of members ?? []) {
    const u = (users ?? []).find(x => x.id === m.user_id)
    if (u && personMatches(query, u.name))
      out.push({
        name: u.name,
        userId: u.id,
        phone: u.phone ?? null,
        workerId: null,
        companyId: m.company_id,
        companyName: nameOf(m.company_id),
      })
  }
  for (const w of workers ?? []) {
    const full = `${w.first_name ?? ''} ${w.last_name ?? ''}`.trim()
    if (!personMatches(query, full)) continue
    const same = out.find(p => p.companyId === w.company_id && personMatches(p.name, full))
    if (same) {
      same.workerId = same.workerId ?? (w.id as string)
      continue
    }
    out.push({
      name: full,
      userId: null,
      phone: null,
      workerId: w.id as string,
      companyId: w.company_id,
      companyName: nameOf(w.company_id),
    })
  }
  // Karta zleceniobiorcy bez konta w tej firmie: numer tylko z konta osoby o tym samym imieniu i nazwisku
  // w innej firmie tej samej osoby wysyłającej (nigdy z obcych firm)
  for (const p of out.filter(x => !x.phone)) {
    const twin = out.find(x => x.phone && x.userId && personMatches(x.name, p.name) && personMatches(p.name, x.name))
    if (twin) {
      p.userId = twin.userId
      p.phone = twin.phone
    }
  }
  return out
}

/** Zapis w kartotece osoby (Kadry) albo w Dokumentach firmy – bez kwot i bez księgowania. Zwraca ścieżkę w magazynie. */
async function saveFile(
  ctx: WaContext,
  m: WaMedia,
  person: Person,
  fileName: string,
  note: string | null,
): Promise<{ where: string; storagePath: string } | { error: string }> {
  const supabase = createServiceRoleClient()
  const bytes = m.bytes!
  const companyPerms =
    person.companyId === ctx.company?.id
      ? ctx.permissions
      : (ctx.companies.find(c => c.id === person.companyId)?.permissions ?? [])
  // Zapis tylko z uprawnieniami nadawcy w firmie tej osoby: kartoteka – Kadry, Dokumenty firmy – dokumenty (F-7)
  if (!(person.workerId && companyPerms.includes('hr')) && !companyPerms.includes('documents'))
    return { error: 'У вас немає прав на документи в цій компанії' }
  const folder = person.workerId ? `hr/${person.companyId}/${person.workerId}` : `whatsapp-forward/${person.companyId}`
  const storagePath = `${folder}/${crypto.randomUUID().slice(0, 8)}/${safeName(fileName)}`
  const up = await supabase.storage.from(BUCKET).upload(storagePath, Buffer.from(bytes), { contentType: m.contentType })
  if (up.error) return { error: up.error.message }

  if (person.workerId && companyPerms.includes('hr')) {
    const { error } = await supabase.from('attendance_worker_documents').insert({
      company_id: person.companyId,
      worker_id: person.workerId,
      name: fileName.slice(0, 200),
      kind: 'other',
      storage_path: storagePath,
      mime_type: m.contentType,
      size_bytes: bytes.length,
      created_by: ctx.user!.id,
      signed: /podpisan/i.test(`${fileName} ${note ?? ''}`),
    })
    if (!error) return { where: `у Кадрах, у документах особи ${person.name}`, storagePath }
    console.error('[whatsapp/forward] dokument osoby:', error.message)
  }
  // Dokumenty firmy: zwykły dokument („inne”), bez kwoty – nie trafia do kosztów ani do ZUS
  const now = new Date()
  const ext = m.contentType === 'application/pdf' ? 'pdf' : m.contentType.split('/')[1] || 'bin'
  const path = `documents/${person.companyId}/${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, '0')}/whatsapp-forward-${Date.now()}.${ext}`
  const blob = await putPrivateFile(path, Buffer.from(bytes), m.contentType)
  const { error } = await insertDocuments(supabase, {
    company_id: person.companyId,
    file_name: fileName.slice(0, 200),
    original_file_name: fileName.slice(0, 200),
    document_type: 'other',
    description: `Передано через WhatsApp для: ${person.name}${note ? ` – „${note}”` : ''}`.slice(0, 5000),
    file_path: path,
    file_url: blob.url,
    mime_type: m.contentType,
    file_size: bytes.length,
    status: 'received',
    source: 'whatsapp',
    uploaded_by: ctx.user!.id,
    month: todayInCountry(now).slice(0, 7),
    is_test_data: false,
  })
  if (error) return { error: safeErrorText(error.message) }
  const { notifyAccountantsNewDocuments } = await import('@/lib/documents/flow-server')
  await notifyAccountantsNewDocuments({
    companyId: person.companyId,
    actorId: ctx.user!.id,
    source: 'whatsapp',
    name: fileName,
  })
  return { where: 'у Документах компанії (як документ «інше», без сум)', storagePath }
}

const PENDING = 'forward_pending'
const PENDING_MS = 30 * 60 * 1000

/** Plik z wcześniejszej wiadomości, przy której MiSKa dopytała o osobę („Nie znalazłem osoby…”). */
async function pendingForward(ctx: WaContext): Promise<{ messageId: string; text: string; media: WaMedia } | null> {
  const supabase = createServiceRoleClient()
  const { data } = await supabase
    .from('whatsapp_messages')
    .select('id, body, stored_file_url, media_content_type, file_name, raw_payload, created_at')
    .eq('user_phone', ctx.phone)
    .eq('direction', 'incoming')
    .eq('document_type', PENDING)
    .gte('created_at', new Date(Date.now() - PENDING_MS).toISOString())
    .order('created_at', { ascending: false })
    .limit(1)
  const row = data?.[0]
  if (!row?.stored_file_url) return null
  const path = String(row.stored_file_url).replace(/^\/api\/files\//, '')
  const file = await get(path, { access: 'private' }).catch(() => null)
  if (!file || file.statusCode !== 200 || !file.stream) return null
  const bytes = new Uint8Array(await new Response(file.stream).arrayBuffer())
  const raw = (row.raw_payload ?? {}) as { media?: { fileName?: string | null }[] }
  return {
    messageId: row.id as string,
    text: String(row.body ?? ''),
    media: {
      bytes,
      contentType: (row.media_content_type as string) || file.blob.contentType || 'application/pdf',
      fileName: (row.file_name as string) || 'dokument.pdf',
      storedUrl: row.stored_file_url as string,
      originalName: raw.media?.[0]?.fileName ?? null,
    },
  }
}

type Companies = WaContext['companies']

/** Firma wymieniona przy osobie („Andrii kowalczuk kupcy”) i sama osoba. */
function recipientAndCompany(recipient: string, companies: Companies, senderName: string | null) {
  const isCompanyWord = (w: string) => !!matchCompanyInText(w, companies, [senderName])
  const { person, companyWords } = splitRecipientCompany(recipient, isCompanyWord)
  const company = companyWords.length ? matchCompanyInText(companyWords.join(' '), companies) : null
  return { person: person || recipient, company }
}

async function forward(ctx: WaContext, cmd: ForwardCommand, file: WaMedia, pendingId: string | null) {
  const sender = ctx.user!
  const named = recipientAndCompany(cmd.recipient, ctx.companies, sender.name)
  const target = named.company ? { id: named.company.id, name: named.company.name } : ctx.company!
  const perms =
    target.id === ctx.company?.id ? ctx.permissions : (ctx.companies.find(c => c.id === target.id)?.permissions ?? [])
  if (!['documents', 'hr', 'invoices'].some(p => perms.includes(p as never))) {
    return {
      intent: 'forward_file',
      reply: `У вас немає прав на документи в компанії ${target.name}, тож я не можу зберегти чи передати файл.`,
    }
  }
  const supabase = createServiceRoleClient()
  const markPending = async () => {
    // zapamiętujemy plik: odpowiedź z samą osobą („Andrii Kowalczuk w Kupcach”) dokończy przekazanie
    const id = pendingId ?? ctx.messageId
    if (id) await supabase.from('whatsapp_messages').update({ document_type: PENDING }).eq('id', id)
  }

  // Szukanie osoby w innych firmach nadawcy tylko tam, gdzie ma uprawnienia do dokumentów albo Kadr (F-7, przegląd 15.12)
  const companies = [
    target,
    ...ctx.companies.filter(
      c => c.id !== target.id && ['documents', 'hr'].some(p => (c.permissions ?? []).includes(p as never)),
    ),
  ]
  let people = await findPeople([target], named.person)
  if (!people.length && !named.company) people = await findPeople(companies, named.person)
  if (!people.length) {
    await markPending()
    return {
      intent: 'forward_file',
      reply: `❓ Не знайшла особу «${named.person}» у компанії ${target.name}. Напишіть лише ім’я та прізвище так, як у Кадрах або в Доступах компанії (можна додати назву компанії) – файл пам’ятаю 30 хвилин.`,
    }
  }
  const uniq = new Map(people.map(p => [`${p.companyId}:${p.userId ?? p.workerId}`, p]))
  people = [...uniq.values()]
  const inCompany = people.filter(p => p.companyId === target.id)
  const pool = inCompany.length ? inCompany : people
  // ta sama osoba z kartą w Kadrach ma pierwszeństwo, gdy prosi o kopię w kartotece
  const person = [...pool].sort(
    (a, b) => Number(!!b.phone) - Number(!!a.phone) || (cmd.hrCopy ? Number(!!b.workerId) - Number(!!a.workerId) : 0),
  )[0]
  if (
    pool.filter(p => p.phone && p.phone !== person.phone).length ||
    pool.filter(p => !personMatches(p.name, person.name)).length
  ) {
    await markPending()
    return {
      intent: 'forward_file',
      reply: `❓ Є кілька осіб «${named.person}» (${pool.map(p => `${p.name}, ${p.companyName}`).join('; ')}). Напишіть повне ім’я та прізвище або назву компанії.`,
    }
  }

  const fileName =
    file.originalName?.trim() ||
    `${person.name} – ${todayInCountry()}.${file.contentType === 'application/pdf' ? 'pdf' : 'jpg'}`
  const saved = await saveFile(
    { ...ctx, company: { ...target, nip: null }, permissions: perms },
    file,
    person,
    fileName,
    cmd.note,
  )
  if ('error' in saved) {
    console.error('[whatsapp/forward] zapis:', saved.error)
    return {
      intent: 'forward_file',
      reply: '❌ Не вдалося зберегти файл. Спробуйте ще раз або додайте його в застосунку.',
    }
  }
  const done = { processed: true, processed_at: new Date().toISOString(), document_type: 'forwarded' }
  for (const id of [ctx.messageId, pendingId].filter(Boolean) as string[])
    await supabase.from('whatsapp_messages').update(done).eq('id', id)
  const hrMissing =
    cmd.hrCopy && !saved.where.startsWith('w Kadrach')
      ? person.workerId
        ? ' До особової картки в Кадрах не додала, бо у вас немає прав на Кадри в цій компанії.'
        : ` ${person.name} не має картки в Кадрах цієї компанії, тож копія є в Документах.`
      : ''
  const savedLine = `📁 Зберегла файл ${saved.where} (не проводжу його як витрату).${hrMissing}`

  if (!person.phone) {
    return {
      intent: 'forward_file',
      reply: `${savedLine}\n⚠️ ${person.name} не має номера WhatsApp у застосунку, тож файл не надіслано. Допишіть номер у його обліковому записі або запросіть цю особу до застосунку.`,
    }
  }
  if (person.userId === sender.id) {
    return { intent: 'forward_file', reply: `${savedLine}\nЦе ваш номер, тож нічого не надсилала.` }
  }
  if (!whatsappConfigured() || !SEND_TYPES.includes(file.contentType) || (await isDemoCompany(person.companyId))) {
    return { intent: 'forward_file', reply: `${savedLine}\n⚠️ Файл такого типу не можна надіслати через WhatsApp.` }
  }
  if (!(await sessionOpen(person.phone))) {
    return {
      intent: 'forward_file',
      reply:
        `${savedLine}\n⚠️ Файл для ${person.name} не надіслано: ця особа не писала MiSKa протягом останніх 24 годин, а WhatsApp дозволяє компаніям надсилати файли лише в цей час. ` +
        `Попросіть її написати будь-що MiSKa у WhatsApp і надішліть файл ще раз.`,
    }
  }

  const { data: signed } = await supabase.storage.from(BUCKET).createSignedUrl(saved.storagePath, 3600)
  if (!signed?.signedUrl)
    return {
      intent: 'forward_file',
      reply: `${savedLine}\n❌ Не вдалося підготувати файл до надсилання. Спробуйте ще раз.`,
    }
  const caption = `${cmd.note ? `${cmd.note}\n\n` : ''}— ${sender.name}, ${person.companyName || target.name} (через MiSKa)`
  const to = person.phone.startsWith('whatsapp:') ? person.phone : `whatsapp:${person.phone}`
  const r = await deliverWhatsApp(
    to,
    { mediaUrl: signed.signedUrl, caption, fileName, image: file.contentType.startsWith('image/') },
    { companyId: target.id },
  )
  if (!r.ok) {
    console.error('[whatsapp/forward] wysyłka:', r.error)
    return {
      intent: 'forward_file',
      reply: `${savedLine}\n❌ WhatsApp відхилив надсилання для ${person.name} (${String(r.error).slice(0, 120)}). Файл збережено в застосунку.`,
    }
  }
  await saveOutgoingWhatsApp({
    sid: r.id,
    from: metaFromNumber(),
    to,
    body: `📎 ${fileName}\n${caption}`,
    companyId: person.companyId,
    companyName: person.companyName,
    userName: person.name,
  })
  return {
    intent: 'forward_file',
    reply: `✅ Надіслала файл для ${person.name} (${person.companyName || target.name})${cmd.note ? ` з припискою «${cmd.note}»` : ''}.\n${savedLine}`,
  }
}

export const forwardFileAction: WhatsAppAction = {
  key: 'forward_file',
  // Przed protokołem (40) i dokumentami (10): „wyślij do X” przy pliku to przekazanie, nie dokument do zaksięgowania.
  // Bez pliku: krótka odpowiedź z osobą po pytaniu „Nie znalazłem osoby…” dokańcza przekazanie zapamiętanego pliku.
  priority: 55,
  match: async ctx => {
    if (!ctx.user || !ctx.company) return false
    if (ctx.media.length > 0) return parseForwardCommand(ctx.text) !== null
    return isPersonAnswer(ctx.text) && !!(await pendingForward(ctx).catch(() => null))
  },
  handle: async full => {
    if (!full.user || !full.company) return null
    // Plik może trafić do innej firmy nadawcy: tam, gdzie zmiany są wstrzymane (zawieszone biuro), bez uprawnień
    const ctx: WaContext = {
      ...full,
      companies: full.companies.map(c =>
        full.writeBlocked?.companyIds.includes(c.id) ? { ...c, permissions: [] } : c,
      ),
    }
    if (ctx.media.length > 0) {
      const cmd = parseForwardCommand(ctx.text)
      if (!cmd) return null
      const file = ctx.media.find(m => m.bytes)
      if (!file)
        return { intent: 'forward_file', reply: '❌ Не вдалося завантажити файл із WhatsApp. Надішліть його ще раз.' }
      return forward(ctx, cmd, file, null)
    }
    const pending = await pendingForward(ctx)
    if (!pending) return null
    const first = parseForwardCommand(pending.text)
    // nowa odpowiedź podaje osobę (i ewentualnie firmę); dopisek i prośba o Kadry zostają z pierwszego polecenia
    const cmd: ForwardCommand = {
      recipient: ctx.text.trim().replace(/^(do|dla)\s+/i, ''),
      note: first?.note ?? null,
      hrCopy: first?.hrCopy ?? false,
    }
    return forward(ctx, cmd, pending.media, pending.messageId)
  },
}
