import { assertNoRecoveryWrite } from '@/lib/kopie/tryb-odtworzenia'
import { inlineCidImages } from './parse'
import { PAGE_SIZE, type MailListPage, type MailSession } from './provider'
import { MT } from './texts'
import { searchVariants } from './search-variants'
import {
  MailError,
  type FolderRole,
  type MailAddress,
  type MailFolder,
  type MailListItem,
  type MailMessage,
  type OutgoingMail,
} from './types'
import { sleep } from '@/lib/utils'

/**
 * Microsoft 365 / Outlook.com przez Microsoft Graph (logowanie OAuth, bez hasła w MiSK).
 * Aplikacja w Microsoft Entra (Azure): MS_MAIL_CLIENT_ID, MS_MAIL_CLIENT_SECRET, opcjonalnie MS_MAIL_TENANT (domyślnie „common”).
 * Adres zwrotny: https://<domena>/api/poczta/microsoft/callback
 * Aplikacja „MiSK Poczta” (wspólna dla PL/SK/UA); wydawca niezweryfikowany, więc obce firmy M365 potrzebują jednorazowej zgody administratora.
 * Zmienne MS_MAIL_* wchodzą do produkcji dopiero z nowym buildem (Vercel czyta env przy deployu).
 */
const GRAPH = 'https://graph.microsoft.com/v1.0'
/** Limit pojedynczego żądania do Microsoft Graph (także pobieranie załączników i wysyłka części pliku). */
const GRAPH_TIMEOUT_MS = 60_000
export const MS_SCOPES = 'offline_access openid email profile User.Read Mail.ReadWrite Mail.Send'

export const microsoftConfigured = () => !!process.env.MS_MAIL_CLIENT_ID && !!process.env.MS_MAIL_CLIENT_SECRET
/** Adres powrotu z logowania (musi być wpisany w aplikacji Microsoft Entra). */
export const msRedirectUri = (origin: string) =>
  `${process.env.MS_MAIL_REDIRECT_ORIGIN || origin}/api/poczta/microsoft/callback`
const tenant = () => process.env.MS_MAIL_TENANT || 'common'

export function microsoftAuthorizeUrl(redirectUri: string, state: string, loginHint?: string | null): string {
  const u = new URL(`https://login.microsoftonline.com/${tenant()}/oauth2/v2.0/authorize`)
  u.searchParams.set('client_id', process.env.MS_MAIL_CLIENT_ID!)
  u.searchParams.set('response_type', 'code')
  u.searchParams.set('redirect_uri', redirectUri)
  u.searchParams.set('response_mode', 'query')
  u.searchParams.set('scope', MS_SCOPES)
  u.searchParams.set('state', state)
  u.searchParams.set('prompt', 'select_account')
  if (loginHint) u.searchParams.set('login_hint', loginHint)
  return u.toString()
}

export interface MsTokens {
  access_token: string
  refresh_token: string
  expires_at: string
}

async function tokenRequest(body: Record<string, string>): Promise<MsTokens> {
  const res = await fetch(`https://login.microsoftonline.com/${tenant()}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    signal: AbortSignal.timeout(15_000),
    body: new URLSearchParams({
      client_id: process.env.MS_MAIL_CLIENT_ID!,
      client_secret: process.env.MS_MAIL_CLIENT_SECRET!,
      scope: MS_SCOPES,
      ...body,
    }),
  })
  const j = (await res.json().catch(() => ({}))) as {
    access_token?: string
    refresh_token?: string
    expires_in?: number
    error?: string
    error_description?: string
  }
  if (!res.ok || !j.access_token) {
    if (j.error === 'invalid_grant' || j.error === 'interaction_required')
      throw new MailError(MT.errMicrosoftExpired, 401, 'expired')
    if (/AADSTS65001|AADSTS90094|consent/i.test(j.error_description ?? ''))
      throw new MailError(MT.errMicrosoftConsent, 403)
    throw new MailError(
      `${MT.errMicrosoft}: ${(j.error_description ?? j.error ?? res.status).toString().split('\n')[0]}`,
      502,
    )
  }
  return {
    access_token: j.access_token,
    refresh_token: j.refresh_token ?? body.refresh_token ?? '',
    expires_at: new Date(Date.now() + Math.max(60, (j.expires_in ?? 3600) - 120) * 1000).toISOString(),
  }
}

export const exchangeMicrosoftCode = (code: string, redirectUri: string) =>
  tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: redirectUri })
export const refreshMicrosoftToken = (refreshToken: string) =>
  tokenRequest({ grant_type: 'refresh_token', refresh_token: refreshToken })

/**
 * Microsoft pozwala na 4 równoczesne żądania na skrzynkę (MailboxConcurrency), nadmiar dostaje 429.
 * Kolejka per skrzynka (klucz = token, w obrębie jednej instancji funkcji): najwyżej 2 żądania naraz,
 * a 429/503 ponawiamy po Retry-After (z rosnącą przerwą), zanim pokażemy „Microsoft prosi o chwilę przerwy”.
 */
const MAX_PARALLEL = 2
const lanes = new Map<string, { active: number; queue: (() => void)[] }>()

async function inLane<T>(key: string, fn: () => Promise<T>): Promise<T> {
  let lane = lanes.get(key)
  if (!lane) lanes.set(key, (lane = { active: 0, queue: [] }))
  if (lane.active >= MAX_PARALLEL) await new Promise<void>(resolve => lane!.queue.push(resolve))
  lane.active++
  try {
    return await fn()
  } finally {
    lane.active--
    const next = lane.queue.shift()
    if (next) next()
    else if (!lane.active) lanes.delete(key)
  }
}

const THROTTLE_BUDGET_MS = 8_000

/** fetch do Graph w kolejce skrzynki, z ponawianiem przy 429 / 503 / 504. */
async function graphFetch(token: string, url: string, init?: RequestInit): Promise<Response> {
  assertNoRecoveryWrite(init?.method)
  const started = Date.now()
  for (let attempt = 0; ; attempt++) {
    // slot zajęty do końca odczytu odpowiedzi – Microsoft liczy żądanie, dopóki trwa przesyłanie
    const res = await inLane(token, async () => {
      const r = await fetch(url, {
        ...init,
        signal: init?.signal ?? AbortSignal.timeout(GRAPH_TIMEOUT_MS),
        headers: { Authorization: `Bearer ${token}`, ...(init?.headers ?? {}) },
      })
      const body = r.status === 204 ? null : await r.arrayBuffer()
      return new Response(body, { status: r.status, headers: r.headers })
    })
    if (res.status !== 429 && res.status !== 503 && res.status !== 504) return res
    const after = Number(res.headers.get('retry-after'))
    const wait =
      Math.min(Number.isFinite(after) && after > 0 ? after * 1000 : 800 * 2 ** attempt, 5000) +
      Math.floor(Math.random() * 300)
    if (attempt >= 4 || Date.now() - started + wait > THROTTLE_BUDGET_MS) {
      console.warn('[poczta] Microsoft Graph ograniczenie', res.status, url.replace(/\?.*$/, ''))
      throw new MailError(MT.errMicrosoftBusy, 503, 'busy')
    }
    await sleep(wait)
  }
}

async function graph<T>(token: string, path: string, init?: RequestInit & { raw?: boolean }): Promise<T> {
  const res = await graphFetch(token, path.startsWith('http') ? path : `${GRAPH}${path}`, {
    ...init,
    headers: {
      ...(init?.body && typeof init.body === 'string' ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers ?? {}),
    },
  })
  if (res.status === 401) throw new MailError(MT.errMicrosoftExpired, 401, 'expired')
  if (res.status === 404) throw new MailError(MT.errMessage, 404)
  if (!res.ok) {
    const j = (await res.json().catch(() => ({}))) as { error?: { code?: string; message?: string } }
    if (/concurrency|throttl/i.test(`${j.error?.code ?? ''} ${j.error?.message ?? ''}`))
      throw new MailError(MT.errMicrosoftBusy, 503, 'busy')
    throw new MailError(j.error?.message ?? `Microsoft Graph ${res.status}`, 502)
  }
  if (init?.raw) return res as unknown as T
  if (res.status === 202 || res.status === 204) return undefined as T
  return (await res.json()) as T
}

/** Id folderów specjalnych (Odebrane, Wysłane…) – stałe dla skrzynki, pamiętane 30 min zamiast 6 żądań przy każdej liście folderów. */
const ROLE_CACHE = new Map<string, { at: number; roles: Map<string, FolderRole> }>()

export async function microsoftProfile(token: string): Promise<{ email: string; name: string | null }> {
  const me = await graph<{ mail?: string | null; userPrincipalName?: string; displayName?: string | null }>(
    token,
    '/me?$select=mail,userPrincipalName,displayName',
  )
  return { email: (me.mail || me.userPrincipalName || '').toLowerCase(), name: me.displayName ?? null }
}

type GAddr = { emailAddress?: { name?: string; address?: string } }
const gAddr = (a?: GAddr | null): MailAddress | null =>
  a?.emailAddress?.address ? { name: a.emailAddress.name || null, address: a.emailAddress.address } : null
const gList = (l?: GAddr[] | null): MailAddress[] => (l ?? []).map(gAddr).filter((x): x is MailAddress => !!x)
const toG = (l: MailAddress[]) =>
  l.map(a => ({ emailAddress: { address: a.address, ...(a.name ? { name: a.name } : {}) } }))

interface GMessage {
  id: string
  subject?: string | null
  from?: GAddr | null
  toRecipients?: GAddr[]
  ccRecipients?: GAddr[]
  bccRecipients?: GAddr[]
  replyTo?: GAddr[]
  receivedDateTime?: string | null
  sentDateTime?: string | null
  isRead?: boolean
  isDraft?: boolean
  flag?: { flagStatus?: string }
  hasAttachments?: boolean
  bodyPreview?: string | null
  body?: { contentType?: string; content?: string }
  internetMessageId?: string | null
  lastModifiedDateTime?: string
}

const LIST_SELECT = 'id,subject,from,toRecipients,receivedDateTime,sentDateTime,isRead,flag,hasAttachments,bodyPreview'

function toItem(m: GMessage): MailListItem {
  return {
    id: m.id,
    from: gAddr(m.from),
    to: gList(m.toRecipients),
    subject: m.subject ?? '',
    date: m.receivedDateTime ?? m.sentDateTime ?? null,
    seen: m.isRead ?? true,
    flagged: m.flag?.flagStatus === 'flagged',
    answered: false,
    hasAttachments: !!m.hasAttachments,
    preview: m.bodyPreview ?? null,
  }
}

const WELL_KNOWN: [string, FolderRole][] = [
  ['inbox', 'inbox'],
  ['drafts', 'drafts'],
  ['sentitems', 'sent'],
  ['archive', 'archive'],
  ['junkemail', 'junk'],
  ['deleteditems', 'trash'],
]
const enc = encodeURIComponent

/** Sesja Graph: token odświeżany przez wywołującego (lib/mail/session.ts). */
export function openGraphSession(token: string): MailSession {
  let roles: Map<string, FolderRole> | null = null
  const roleIds = async () => {
    if (roles) return roles
    const cached = ROLE_CACHE.get(token)
    if (cached && Date.now() - cached.at < 30 * 60_000) return (roles = cached.roles)
    const found = new Map<string, FolderRole>()
    // po kolei (kolejka i tak przepuszcza 2 naraz), błąd „busy” przerywa – nie zapamiętujemy niepełnej listy
    for (const [wk, role] of WELL_KNOWN) {
      try {
        const f = await graph<{ id: string }>(token, `/me/mailFolders/${wk}?$select=id`)
        found.set(f.id, role)
      } catch (e) {
        if (e instanceof MailError && e.code === 'busy') throw e
      }
    }
    roles = found
    ROLE_CACHE.set(token, { at: Date.now(), roles: found })
    if (ROLE_CACHE.size > 200) ROLE_CACHE.delete(ROLE_CACHE.keys().next().value as string)
    return roles
  }
  const idOf = async (role: FolderRole) => [...(await roleIds()).entries()].find(([, r]) => r === role)?.[0] ?? null

  return {
    async folders(): Promise<MailFolder[]> {
      const [r, list] = await Promise.all([
        roleIds(),
        graph<{ value: { id: string; displayName: string; unreadItemCount: number; totalItemCount: number }[] }>(
          token,
          '/me/mailFolders?$top=100&$select=id,displayName,unreadItemCount,totalItemCount',
        ),
      ])
      const order: (FolderRole | null)[] = ['inbox', 'drafts', 'sent', 'archive', 'junk', 'trash', null]
      return list.value
        .map(f => {
          const role = r.get(f.id) ?? null
          return {
            id: f.id,
            name: role ? (MT.folderRole[role] ?? f.displayName) : f.displayName,
            role,
            unread: f.unreadItemCount,
            total: f.totalItemCount,
          }
        })
        .sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role) || a.name.localeCompare(b.name))
    },

    async list(folder, page, q): Promise<MailListPage> {
      const f = folder || 'inbox'
      const top = PAGE_SIZE + 1
      if (q && q.trim()) {
        // warianty z ogonkami i bez, po kolei (limit zapytań Microsoft na skrzynkę), wyniki scalone bez dubli
        const seen = new Map<string, GMessage>()
        let more = false
        for (const v of searchVariants(q, 3)) {
          const url = `/me/mailFolders/${enc(f)}/messages?$search=${enc(`"${v.replace(/"/g, '')}"`)}&$top=${top}&$skip=${page * PAGE_SIZE}&$select=${LIST_SELECT}`
          const r = await graph<{ value: GMessage[] }>(token, url, { headers: { ConsistencyLevel: 'eventual' } })
          if (r.value.length > PAGE_SIZE) more = true
          for (const m of r.value.slice(0, PAGE_SIZE)) if (!seen.has(m.id)) seen.set(m.id, m)
        }
        const items = [...seen.values()].map(toItem).sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''))
        return { items, total: page * PAGE_SIZE + items.length + (more ? 1 : 0), hasMore: more }
      }
      const url = `/me/mailFolders/${enc(f)}/messages?$orderby=receivedDateTime desc&$top=${top}&$skip=${page * PAGE_SIZE}&$select=${LIST_SELECT}&$count=true`
      const r = await graph<{ value: GMessage[]; '@odata.count'?: number }>(token, url)
      const items = r.value.slice(0, PAGE_SIZE).map(toItem)
      return { items, total: r['@odata.count'] ?? page * PAGE_SIZE + items.length, hasMore: r.value.length > PAGE_SIZE }
    },

    async get(_folder, id, peek): Promise<MailMessage> {
      const [m, atts] = await Promise.all([
        graph<GMessage>(
          token,
          `/me/messages/${enc(id)}?$select=${LIST_SELECT},ccRecipients,bccRecipients,replyTo,body,internetMessageId`,
        ),
        graph<{
          value: {
            id: string
            name: string
            contentType: string
            size: number
            isInline: boolean
            contentId?: string | null
            '@odata.type': string
          }[]
        }>(token, `/me/messages/${enc(id)}/attachments?$select=id,name,contentType,size,isInline`),
      ])
      const markRead =
        m.isRead || peek
          ? null
          : graph(token, `/me/messages/${enc(id)}`, { method: 'PATCH', body: JSON.stringify({ isRead: true }) }).catch(
              () => null,
            )
      let html = m.body?.contentType?.toLowerCase() === 'html' ? (m.body.content ?? null) : null
      // obraz osadzony w treści = tylko obraz z Content-ID użytym w HTML (cid:); PDF oznaczony „isInline” to zwykły plik
      // obraz osadzony w treści = obraz z isInline; PDF czy dokument oznaczony „isInline” to zwykły plik (dawniej znikał)
      const isEmbedded = (a: { isInline: boolean; contentType: string }) =>
        a.isInline && /^image\//i.test(a.contentType ?? '')
      const inline = atts.value.filter(a => isEmbedded(a) && a.size < 1024 * 1024).slice(0, 8)
      if (html && inline.length) {
        const parts = await Promise.all(
          inline.map(a =>
            graph<{ contentId?: string; contentType: string; contentBytes?: string }>(
              token,
              `/me/messages/${enc(id)}/attachments/${enc(a.id)}`,
            )
              .then(x => ({
                contentId: x.contentId ?? null,
                contentType: x.contentType,
                content: new Uint8Array(Buffer.from(x.contentBytes ?? '', 'base64')),
              }))
              .catch(() => null),
          ),
        )
        html = inlineCidImages(
          html,
          parts.filter((x): x is NonNullable<typeof x> => !!x),
        )
      }
      await markRead
      return {
        ...toItem(m),
        seen: true,
        cc: gList(m.ccRecipients),
        bcc: gList(m.bccRecipients),
        replyTo: gList(m.replyTo),
        messageId: m.internetMessageId ?? null,
        references: [],
        html,
        text: html ? null : (m.body?.content ?? null),
        // pliki i załączone maile (itemAttachment → .eml); odnośniki do OneDrive (referenceAttachment) pomijamy
        attachments: atts.value
          .filter(
            a =>
              a['@odata.type'] === '#microsoft.graph.fileAttachment' ||
              a['@odata.type'] === '#microsoft.graph.itemAttachment',
          )
          .map(a => {
            const item = a['@odata.type'] === '#microsoft.graph.itemAttachment'
            return {
              id: a.id,
              filename: item ? `${(a.name || 'wiadomosc').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 120)}.eml` : a.name,
              contentType: item ? 'message/rfc822' : a.contentType || 'application/octet-stream',
              size: a.size ?? null,
              inline: !item && isEmbedded(a),
              contentId: a.contentId ?? null,
            }
          }),
      }
    },

    async attachment(_folder, id, attachmentId) {
      // metadane bez treści + surowe bajty z /$value (bez base64 w JSON; załączony mail jako MIME .eml)
      const base = `/me/messages/${enc(id)}/attachments/${enc(attachmentId)}`
      const meta = await graph<{ name: string; contentType: string; '@odata.type': string }>(
        token,
        `${base}?$select=name,contentType`,
      )
      const res = await graphFetch(token, `${GRAPH}${base}/$value`)
      if (!res.ok) throw new MailError(MT.errAttachment, res.status === 404 ? 404 : 502)
      const item = meta['@odata.type'] === '#microsoft.graph.itemAttachment'
      return {
        filename: item ? `${(meta.name || 'wiadomosc').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 120)}.eml` : meta.name,
        contentType: item ? 'message/rfc822' : meta.contentType || 'application/octet-stream',
        content: new Uint8Array(await res.arrayBuffer()),
      }
    },

    async setFlags(_folder, id, flags) {
      const body: Record<string, unknown> = {}
      if (flags.seen !== undefined) body.isRead = flags.seen
      if (flags.flagged !== undefined) body.flag = { flagStatus: flags.flagged ? 'flagged' : 'notFlagged' }
      await graph(token, `/me/messages/${enc(id)}`, { method: 'PATCH', body: JSON.stringify(body) })
    },

    async remove(folder, id) {
      const trash = await idOf('trash')
      if (trash && folder !== trash && folder !== 'deleteditems') {
        await graph(token, `/me/messages/${enc(id)}/move`, {
          method: 'POST',
          body: JSON.stringify({ destinationId: 'deleteditems' }),
        })
        return 'trash'
      }
      await graph(token, `/me/messages/${enc(id)}`, { method: 'DELETE' })
      return 'deleted'
    },

    async send(mail: OutgoingMail) {
      // Szkic (nowy albo odpowiedź/przekazanie z wątkiem), załączniki, wysyłka – kopia trafia do „Elementów wysłanych”
      let draft: { id: string }
      if (mail.source) {
        const action =
          mail.source.mode === 'forward'
            ? 'createForward'
            : mail.source.mode === 'replyAll'
              ? 'createReplyAll'
              : 'createReply'
        draft = await graph<{ id: string }>(token, `/me/messages/${enc(mail.source.id)}/${action}`, {
          method: 'POST',
          body: '{}',
        })
      } else {
        draft = await graph<{ id: string }>(token, '/me/messages', {
          method: 'POST',
          body: JSON.stringify({ subject: mail.subject }),
        })
      }
      const did = enc(draft.id)
      try {
        await graph(token, `/me/messages/${did}`, {
          method: 'PATCH',
          body: JSON.stringify({
            subject: mail.subject,
            body: { contentType: 'HTML', content: mail.html },
            toRecipients: toG(mail.to),
            ccRecipients: toG(mail.cc),
            bccRecipients: toG(mail.bcc),
          }),
        })
        for (const a of mail.attachments) {
          if (a.content.length <= 3 * 1024 * 1024) {
            await graph(token, `/me/messages/${did}/attachments`, {
              method: 'POST',
              body: JSON.stringify({
                '@odata.type': '#microsoft.graph.fileAttachment',
                name: a.filename,
                contentType: a.contentType,
                contentBytes: a.content.toString('base64'),
              }),
            })
            continue
          }
          // Większy plik: sesja wysyłki w kawałkach (limit Graph dla jednego żądania to ok. 4 MB)
          const up = await graph<{ uploadUrl: string }>(token, `/me/messages/${did}/attachments/createUploadSession`, {
            method: 'POST',
            body: JSON.stringify({
              AttachmentItem: {
                attachmentType: 'file',
                name: a.filename,
                size: a.content.length,
                contentType: a.contentType,
              },
            }),
          })
          const CHUNK = 3 * 1024 * 1024
          for (let start = 0; start < a.content.length; start += CHUNK) {
            const end = Math.min(a.content.length, start + CHUNK)
            const res = await fetch(up.uploadUrl, {
              method: 'PUT',
              headers: {
                'Content-Range': `bytes ${start}-${end - 1}/${a.content.length}`,
                'Content-Type': 'application/octet-stream',
              },
              body: new Uint8Array(a.content.subarray(start, end)),
              signal: AbortSignal.timeout(GRAPH_TIMEOUT_MS),
            })
            if (!res.ok) throw new MailError(MT.errSend(`${a.filename} (${res.status})`), 502)
          }
        }
        await graph(token, `/me/messages/${did}/send`, { method: 'POST' })
      } catch (e) {
        await graph(token, `/me/messages/${did}`, { method: 'DELETE' }).catch(() => null)
        throw e instanceof MailError ? new MailError(MT.errSend(e.message), e.status) : e
      }
    },

    async close() {},
  }
}
