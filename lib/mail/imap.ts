import { ImapFlow, type FetchMessageObject, type MessageStructureObject, type ListResponse } from 'imapflow'
import nodemailer from 'nodemailer'
import MailComposer from 'nodemailer/lib/mail-composer'
import { assertPublicMailHost } from './host-guard'
import { formatAddress, inlineCidImages, parseRawMail } from './parse'
import { PAGE_SIZE, type MailListPage, type MailSession } from './provider'
import { MT } from './texts'
import { MailError, type FolderRole, type MailAddress, type MailFolder, type MailListItem, type MailMessage, type OutgoingMail } from './types'

export interface ImapConfig {
  email: string
  username: string
  password: string
  imap: { host: string; port: number; secure: boolean }
  smtp: { host: string; port: number; secure: boolean }
}

const ROLE_BY_USE: Record<string, FolderRole> = {
  '\\Inbox': 'inbox',
  '\\Sent': 'sent',
  '\\Drafts': 'drafts',
  '\\Trash': 'trash',
  '\\Junk': 'junk',
  '\\Archive': 'archive',
}
const ROLE_ORDER: (FolderRole | null)[] = ['inbox', 'drafts', 'sent', 'archive', 'junk', 'trash', null]

function imapClient(c: ImapConfig) {
  return new ImapFlow({
    host: c.imap.host,
    port: c.imap.port,
    secure: c.imap.secure,
    auth: { user: c.username, pass: c.password },
    logger: false,
    disableAutoIdle: true,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 60_000,
    clientInfo: { name: 'MiSK' },
  })
}

/** Błąd biblioteki IMAP/SMTP → czytelny komunikat. */
export function friendlyMailError(e: unknown, host: string): MailError {
  if (e instanceof MailError) return e
  const err = e as { authenticationFailed?: boolean; code?: string; responseCode?: number; message?: string; response?: string }
  const msg = `${err.message ?? ''} ${err.response ?? ''}`
  if (err.authenticationFailed || err.code === 'EAUTH' || /AUTHENTICATIONFAILED|Invalid credentials|authentication failed|LOGIN failed|535/i.test(msg)) {
    return new MailError(MT.errAuth, 400, 'auth')
  }
  if (['ENOTFOUND', 'ECONNREFUSED', 'ETIMEDOUT', 'ECONNRESET', 'EHOSTUNREACH', 'ESOCKET', 'ETIMEOUT', 'CONNECT_TIMEOUT', 'GREETING_TIMEOUT'].includes(err.code ?? '')) {
    return new MailError(MT.errConnect(host), 502, 'connect')
  }
  return new MailError(err.message || MT.errGeneric, 502)
}

/** Sprawdzenie loginu i hasła przy podłączaniu skrzynki: IMAP i SMTP. */
export async function verifyImapConfig(c: ImapConfig): Promise<void> {
  await assertPublicMailHost(c.imap.host, c.imap.port)
  await assertPublicMailHost(c.smtp.host, c.smtp.port)
  const client = imapClient(c)
  try {
    await client.connect()
  } catch (e) {
    throw friendlyMailError(e, c.imap.host)
  } finally {
    await client.logout().catch(() => null)
  }
  const t = smtpTransport(c)
  try {
    await t.verify()
  } catch (e) {
    const f = friendlyMailError(e, c.smtp.host)
    throw f.code === 'auth' ? f : new MailError(MT.errSmtp(f.message), 502)
  } finally {
    t.close()
  }
}

function smtpTransport(c: ImapConfig) {
  return nodemailer.createTransport({
    host: c.smtp.host,
    port: c.smtp.port,
    secure: c.smtp.secure,
    requireTLS: !c.smtp.secure,
    auth: { user: c.username, pass: c.password },
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 60_000,
  })
}

function hasAttachments(node: MessageStructureObject | undefined): boolean {
  if (!node) return false
  if (node.childNodes?.length) return node.childNodes.some(hasAttachments)
  if (node.disposition === 'attachment') return true
  const name = node.dispositionParameters?.filename || node.parameters?.name
  return !!name && !/^text\//i.test(node.type) && node.disposition !== 'inline'
}

const envAddr = (a?: { name?: string; address?: string }[]): MailAddress[] =>
  (a ?? []).filter(x => x.address).map(x => ({ name: x.name || null, address: x.address! }))

function toListItem(m: FetchMessageObject): MailListItem {
  const env = m.envelope
  const flags = m.flags ?? new Set<string>()
  const date = env?.date ?? m.internalDate
  return {
    id: String(m.uid),
    from: envAddr(env?.from)[0] ?? null,
    to: envAddr(env?.to),
    subject: env?.subject ?? '',
    date: date ? new Date(date).toISOString() : null,
    seen: flags.has('\\Seen'),
    flagged: flags.has('\\Flagged'),
    answered: flags.has('\\Answered'),
    hasAttachments: hasAttachments(m.bodyStructure),
  }
}

function buildRaw(options: ConstructorParameters<typeof MailComposer>[0], keepBcc: boolean): Promise<Buffer> {
  const node = new MailComposer(options).compile()
  ;(node as unknown as { keepBcc: boolean }).keepBcc = keepBcc
  return new Promise((resolve, reject) => node.build((err, msg) => (err ? reject(err) : resolve(msg))))
}

const uidOf = (id: string) => {
  if (!/^\d{1,10}$/.test(id)) throw new MailError(MT.errMessage, 404)
  return id
}

export async function openImapSession(c: ImapConfig): Promise<MailSession> {
  await assertPublicMailHost(c.imap.host, c.imap.port)
  const client = imapClient(c)
  try {
    await client.connect()
  } catch (e) {
    throw friendlyMailError(e, c.imap.host)
  }
  let listCache: ListResponse[] | null = null
  const listAll = async () => (listCache ??= await client.list())
  const folderByRole = async (role: FolderRole) => (await listAll()).find(f => ROLE_BY_USE[f.specialUse ?? ''] === role)?.path ?? null

  async function withFolder<T>(folder: string, fn: () => Promise<T>): Promise<T> {
    const lock = await client.getMailboxLock(folder || 'INBOX')
    try {
      return await fn()
    } finally {
      lock.release()
    }
  }

  async function fetchSource(folder: string, id: string) {
    return withFolder(folder, async () => {
      const m = await client.fetchOne(uidOf(id), { source: true, flags: true, uid: true }, { uid: true })
      if (!m || !m.source) throw new MailError(MT.errMessage, 404)
      return m
    })
  }

  const session: MailSession = {
    async folders(): Promise<MailFolder[]> {
      const list = await client.list({ statusQuery: { messages: true, unseen: true } })
      listCache = list
      return list
        .filter(f => !f.flags.has('\\Noselect') && !f.flags.has('\\NonExistent'))
        .map(f => ({
          id: f.path,
          name: f.path.toUpperCase() === 'INBOX' ? MT.folderRole.inbox : f.name,
          role: f.path.toUpperCase() === 'INBOX' ? 'inbox' : ROLE_BY_USE[f.specialUse ?? ''] ?? null,
          unread: f.status?.unseen ?? null,
          total: f.status?.messages ?? null,
        }))
        .map(f => (f.role && f.role !== 'inbox' ? { ...f, name: MT.folderRole[f.role] ?? f.name } : f))
        .sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role) || a.id.localeCompare(b.id))
    },

    async list(folder, page, q): Promise<MailListPage> {
      return withFolder(folder, async () => {
        const box = client.mailbox
        const exists = box && typeof box === 'object' ? box.exists : 0
        const query = { flags: true, envelope: true, bodyStructure: true, internalDate: true, uid: true } as const
        if (q && q.trim()) {
          const s = q.trim().slice(0, 100)
          const uids = ((await client.search({ or: [{ subject: s }, { from: s }, { to: s }, { body: s }] }, { uid: true })) || []).sort((a, b) => b - a)
          const slice = uids.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)
          if (!slice.length) return { items: [], total: uids.length, hasMore: false }
          const rows = await client.fetchAll(slice.join(','), query, { uid: true })
          return { items: rows.sort((a, b) => b.uid - a.uid).map(toListItem), total: uids.length, hasMore: uids.length > (page + 1) * PAGE_SIZE }
        }
        if (!exists) return { items: [], total: 0, hasMore: false }
        const to = exists - page * PAGE_SIZE
        if (to < 1) return { items: [], total: exists, hasMore: false }
        const from = Math.max(1, to - PAGE_SIZE + 1)
        const rows = await client.fetchAll(`${from}:${to}`, query)
        return { items: rows.sort((a, b) => b.seq - a.seq).map(toListItem), total: exists, hasMore: from > 1 }
      })
    },

    async get(folder, id): Promise<MailMessage> {
      const m = await fetchSource(folder, id)
      const p = await parseRawMail(m.source!)
      const flags = m.flags ?? new Set<string>()
      if (!flags.has('\\Seen')) await withFolder(folder, () => client.messageFlagsAdd(id, ['\\Seen'], { uid: true })).catch(() => null)
      return {
        id,
        from: p.from,
        to: p.to,
        cc: p.cc,
        bcc: p.bcc,
        replyTo: p.replyTo,
        subject: p.subject,
        date: p.date,
        seen: true,
        flagged: flags.has('\\Flagged'),
        answered: flags.has('\\Answered'),
        hasAttachments: p.attachments.some(a => !a.inline),
        messageId: p.messageId,
        references: p.references,
        html: inlineCidImages(p.html, p.attachments),
        text: p.text,
        attachments: p.attachments.map(({ content: _c, ...a }) => a),
      }
    },

    async attachment(folder, id, attachmentId) {
      const m = await fetchSource(folder, id)
      const p = await parseRawMail(m.source!)
      const a = p.attachments.find(x => x.id === attachmentId)
      if (!a) throw new MailError(MT.errAttachment, 404)
      return { filename: a.filename, contentType: a.contentType, content: a.content }
    },

    async setFlags(folder, id, flags) {
      await withFolder(folder, async () => {
        const uid = uidOf(id)
        if (flags.seen === true) await client.messageFlagsAdd(uid, ['\\Seen'], { uid: true })
        if (flags.seen === false) await client.messageFlagsRemove(uid, ['\\Seen'], { uid: true })
        if (flags.flagged === true) await client.messageFlagsAdd(uid, ['\\Flagged'], { uid: true })
        if (flags.flagged === false) await client.messageFlagsRemove(uid, ['\\Flagged'], { uid: true })
      })
    },

    async remove(folder, id) {
      const trash = await folderByRole('trash')
      return withFolder(folder, async () => {
        const uid = uidOf(id)
        if (trash && trash !== folder) {
          const moved = await client.messageMove(uid, trash, { uid: true })
          if (moved) return 'trash' as const
        }
        await client.messageDelete(uid, { uid: true })
        return 'deleted' as const
      })
    },

    async send(mail: OutgoingMail, fromAddr: MailAddress) {
      let inReplyTo: string | undefined
      let references: string[] = []
      const extra: { filename: string; contentType: string; content: Buffer }[] = []
      if (mail.source) {
        const src = await fetchSource(mail.source.folder, mail.source.id)
        const p = await parseRawMail(src.source!)
        if (mail.source.mode !== 'forward' && p.messageId) {
          inReplyTo = p.messageId
          references = [...p.references, p.messageId].slice(-20)
        }
        if (mail.source.mode === 'forward') {
          for (const a of p.attachments.filter(x => !x.inline)) extra.push({ filename: a.filename, contentType: a.contentType, content: Buffer.from(a.content) })
        }
      }
      const mailOptions = {
        from: formatAddress(fromAddr),
        to: mail.to.map(formatAddress),
        cc: mail.cc.map(formatAddress),
        bcc: mail.bcc.map(formatAddress),
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
        inReplyTo,
        references: references.length ? references : undefined,
        attachments: [...mail.attachments, ...extra].map(a => ({ filename: a.filename, contentType: a.contentType, content: a.content })),
      }
      // Do adresatów bez nagłówka UDW (koperta SMTP ma wszystkich); kopia w „Wysłanych” z UDW, jak w Outlooku
      const rawForSmtp = await buildRaw(mailOptions, false)
      const raw = await buildRaw(mailOptions, true)
      const envelope = { from: fromAddr.address, to: [...mail.to, ...mail.cc, ...mail.bcc].map(a => a.address) }
      await assertPublicMailHost(c.smtp.host, c.smtp.port)
      const t = smtpTransport(c)
      try {
        await t.sendMail({ envelope, raw: rawForSmtp })
      } catch (e) {
        throw new MailError(MT.errSend(friendlyMailError(e, c.smtp.host).message), 502)
      } finally {
        t.close()
      }
      // Kopia w „Wysłanych” (jak Outlook); serwery typu Gmail robią to same – wtedy pomijamy
      const sent = await folderByRole('sent').catch(() => null)
      if (sent && !/gmail\.com$/i.test(c.imap.host)) await client.append(sent, raw, ['\\Seen']).catch(() => null)
      if (mail.source && mail.source.mode !== 'forward') {
        await withFolder(mail.source.folder, () => client.messageFlagsAdd(uidOf(mail.source!.id), ['\\Answered'], { uid: true })).catch(() => null)
      }
    },

    async close() {
      await client.logout().catch(() => null)
    },
  }
  return session
}
