import crypto from 'crypto'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { putPrivateFile } from '@/lib/storage/private-blob'
import { metaFromNumber, metaSendMedia } from '../meta'
import { isDemoCompany } from '@/lib/demo/guard'
import { saveOutgoingWhatsApp, sessionOpen, whatsappConfigured } from '../send'
import { parseForwardCommand, personMatches } from '../forward-core'
import type { WaContext, WaMedia, WhatsAppAction } from '../router'

/**
 * „Wyślij do Andrii Demchuk i napisz podpisany tak jak chciałeś” + plik:
 * 1. szukamy osoby w firmie (konto z numerem telefonu, karta zleceniobiorcy),
 * 2. plik zapisujemy w kartotece tej osoby (Kadry → osoba → Dokumenty) albo w Dokumentach firmy
 *    jako zwykły dokument – BEZ odczytu kwot i bez księgowania (to nie jest koszt ani ZUS),
 * 3. wysyłamy plik z dopiskiem na WhatsApp tej osoby, jeśli pisała do MiSKI w ostatnich 24 h (zasada Meta);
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
    supabase.from('attendance_workers').select('id, company_id, first_name, last_name, active').in('company_id', ids).limit(5000),
  ])
  const userIds = [...new Set((members ?? []).map(m => m.user_id as string))]
  const { data: users } = userIds.length ? await supabase.from('users').select('id, name, phone').in('id', userIds) : { data: [] }
  const out: Person[] = []
  for (const m of members ?? []) {
    const u = (users ?? []).find(x => x.id === m.user_id)
    if (u && personMatches(query, u.name)) out.push({ name: u.name, userId: u.id, phone: u.phone ?? null, workerId: null, companyId: m.company_id, companyName: nameOf(m.company_id) })
  }
  for (const w of workers ?? []) {
    const full = `${w.first_name ?? ''} ${w.last_name ?? ''}`.trim()
    if (!personMatches(query, full)) continue
    const same = out.find(p => p.companyId === w.company_id && personMatches(p.name, full))
    if (same) {
      same.workerId = same.workerId ?? (w.id as string)
      continue
    }
    out.push({ name: full, userId: null, phone: null, workerId: w.id as string, companyId: w.company_id, companyName: nameOf(w.company_id) })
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
async function saveFile(ctx: WaContext, m: WaMedia, person: Person, fileName: string, note: string | null): Promise<{ where: string; storagePath: string } | { error: string }> {
  const supabase = createServiceRoleClient()
  const bytes = m.bytes!
  const companyPerms = person.companyId === ctx.company?.id ? ctx.permissions : ctx.companies.find(c => c.id === person.companyId)?.permissions ?? []
  const folder = person.workerId ? `hr/${person.companyId}/${person.workerId}` : `whatsapp-forward/${person.companyId}`
  const storagePath = `${folder}/${crypto.randomUUID().slice(0, 8)}-${safeName(fileName)}`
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
    if (!error) return { where: `w Kadrach, w dokumentach osoby ${person.name}`, storagePath }
    console.error('[whatsapp/forward] dokument osoby:', error.message)
  }
  // Dokumenty firmy: zwykły dokument („inne”), bez kwoty – nie trafia do kosztów ani do ZUS
  const now = new Date()
  const ext = m.contentType === 'application/pdf' ? 'pdf' : m.contentType.split('/')[1] || 'bin'
  const path = `documents/${person.companyId}/${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, '0')}/whatsapp-forward-${Date.now()}.${ext}`
  const blob = await putPrivateFile(path, Buffer.from(bytes), m.contentType)
  const { error } = await supabase.from('documents').insert({
    company_id: person.companyId,
    file_name: fileName.slice(0, 200),
    original_file_name: fileName.slice(0, 200),
    document_type: 'other',
    description: `Przekazano przez WhatsApp do: ${person.name}${note ? ` – „${note}”` : ''}`.slice(0, 5000),
    file_path: path,
    file_url: blob.url,
    mime_type: m.contentType,
    file_size: bytes.length,
    status: 'received',
    source: 'whatsapp',
    uploaded_by: ctx.user!.id,
    month: now.toISOString().slice(0, 7),
    is_test_data: false,
  })
  if (error) return { error: error.message }
  return { where: 'w Dokumentach firmy (jako dokument „inne”, bez kwot)', storagePath }
}

export const forwardFileAction: WhatsAppAction = {
  key: 'forward_file',
  // Przed protokołem (40) i dokumentami (10): „wyślij do X” przy pliku to przekazanie, nie dokument do zaksięgowania
  priority: 55,
  match: ctx => !!ctx.user && !!ctx.company && ctx.media.length > 0 && parseForwardCommand(ctx.text) !== null,
  handle: async ctx => {
    const cmd = parseForwardCommand(ctx.text)
    if (!cmd || !ctx.user || !ctx.company) return null
    if (!['documents', 'hr', 'invoices'].some(p => ctx.permissions.includes(p as never))) {
      return { intent: 'forward_file', reply: `Nie masz w firmie ${ctx.company.name} uprawnień do dokumentów, więc nie mogę zapisać ani przekazać pliku.` }
    }
    const file = ctx.media.find(m => m.bytes)
    if (!file) return { intent: 'forward_file', reply: '❌ Nie udało się pobrać pliku z WhatsApp. Wyślij go jeszcze raz.' }

    const companies = [ctx.company, ...ctx.companies.filter(c => c.id !== ctx.company!.id)]
    let people = await findPeople([ctx.company], cmd.recipient)
    if (!people.length) people = await findPeople(companies, cmd.recipient)
    if (!people.length) {
      return {
        intent: 'forward_file',
        reply: `❓ Nie znalazłem osoby „${cmd.recipient}” w firmie ${ctx.company.name}. Napisz imię i nazwisko tak, jak w Kadrach albo w Dostępach firmy. Pliku nie zapisałem.`,
      }
    }
    const uniq = new Map(people.map(p => [`${p.companyId}:${p.userId ?? p.workerId}`, p]))
    people = [...uniq.values()]
    const inCompany = people.filter(p => p.companyId === ctx.company!.id)
    const person = (inCompany.length ? inCompany : people).sort((a, b) => Number(!!b.phone) - Number(!!a.phone))[0]
    if ((inCompany.length ? inCompany : people).filter(p => p.phone && p.phone !== person.phone).length) {
      return { intent: 'forward_file', reply: `❓ Jest kilka osób „${cmd.recipient}”. Napisz pełne imię i nazwisko.` }
    }

    const fileName = file.originalName?.trim() || `${person.name} – ${new Date().toISOString().slice(0, 10)}.${file.contentType === 'application/pdf' ? 'pdf' : 'jpg'}`
    const saved = await saveFile(ctx, file, person, fileName, cmd.note)
    if ('error' in saved) {
      console.error('[whatsapp/forward] zapis:', saved.error)
      return { intent: 'forward_file', reply: '❌ Nie udało się zapisać pliku. Spróbuj ponownie albo dodaj go w aplikacji.' }
    }
    const supabase = createServiceRoleClient()
    if (ctx.messageId) {
      await supabase.from('whatsapp_messages').update({ processed: true, processed_at: new Date().toISOString(), document_type: 'forwarded' }).eq('id', ctx.messageId)
    }
    const savedLine = `📁 Zapisałem plik ${saved.where} (nie księguję go jako koszt ani ZUS).`

    if (!person.phone) {
      return { intent: 'forward_file', reply: `${savedLine}\n⚠️ ${person.name} nie ma numeru WhatsApp w aplikacji, więc nie wysłałem pliku. Dopisz numer w jego koncie albo zaproś go do aplikacji.` }
    }
    if (person.userId === ctx.user.id) {
      return { intent: 'forward_file', reply: `${savedLine}\nTo Twój numer, więc niczego nie wysyłałem.` }
    }
    if (!whatsappConfigured() || !SEND_TYPES.includes(file.contentType) || (await isDemoCompany(person.companyId))) {
      return { intent: 'forward_file', reply: `${savedLine}\n⚠️ Tego rodzaju pliku nie mogę wysłać przez WhatsApp.` }
    }
    if (!(await sessionOpen(person.phone))) {
      return {
        intent: 'forward_file',
        reply:
          `${savedLine}\n⚠️ Nie wysłałem pliku do ${person.name}: nie pisał do MiSKI w ostatnich 24 godzinach, a WhatsApp pozwala firmom wysłać plik tylko w tym czasie. ` +
          `Poproś go, żeby napisał cokolwiek do MiSKI na WhatsAppie, i wyślij plik jeszcze raz.`,
      }
    }

    const { data: signed } = await supabase.storage.from(BUCKET).createSignedUrl(saved.storagePath, 3600)
    if (!signed?.signedUrl) return { intent: 'forward_file', reply: `${savedLine}\n❌ Nie udało się przygotować pliku do wysłania. Spróbuj ponownie.` }
    const caption = `${cmd.note ? `${cmd.note}\n\n` : ''}— ${ctx.user.name}, ${person.companyName || ctx.company.name} (przez MiSKA)`
    const to = person.phone.startsWith('whatsapp:') ? person.phone : `whatsapp:${person.phone}`
    const r = await metaSendMedia(to, signed.signedUrl, { caption, fileName, image: file.contentType.startsWith('image/') })
    if (!r.ok) {
      console.error('[whatsapp/forward] wysyłka:', r.error)
      return { intent: 'forward_file', reply: `${savedLine}\n❌ WhatsApp odrzucił wysyłkę do ${person.name} (${String(r.error).slice(0, 120)}). Plik jest zapisany w aplikacji.` }
    }
    await saveOutgoingWhatsApp({ sid: r.id, from: metaFromNumber(), to, body: `📎 ${fileName}\n${caption}`, companyId: person.companyId, companyName: person.companyName, userName: person.name })
    return { intent: 'forward_file', reply: `✅ Wysłałem plik do ${person.name}${cmd.note ? ` z dopiskiem „${cmd.note}”` : ''}.\n${savedLine}` }
  },
}
