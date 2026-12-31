import { get, list, put } from '@vercel/blob'

/** Gotowe nagrania samouczków w magazynie plików (Vercel Blob). Nie ma w nich danych klientów – tylko teksty z programu. */
const PREFIX = 'samouczki/glos/'
const pathOf = (id: string) => `${PREFIX}${id}.mp3`

/** Numery nagranych tekstów z datą nagrania. */
export async function recordedClips(): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  let cursor: string | undefined
  do {
    const page = await list({ prefix: PREFIX, limit: 1000, cursor })
    for (const b of page.blobs) {
      const m = /([0-9a-f]{16})\.mp3$/.exec(b.pathname)
      if (m) out.set(m[1], new Date(b.uploadedAt).toISOString())
    }
    cursor = page.hasMore ? page.cursor : undefined
  } while (cursor)
  return out
}

export async function saveClip(id: string, audio: ArrayBuffer) {
  await put(pathOf(id), Buffer.from(audio), {
    access: 'private',
    contentType: 'audio/mpeg',
    addRandomSuffix: false,
    allowOverwrite: true,
  })
}

export async function readClip(id: string): Promise<ArrayBuffer | null> {
  const file = await get(pathOf(id), { access: 'private' })
  if (!file || file.statusCode !== 200 || !file.stream) return null
  return new Response(file.stream).arrayBuffer()
}
