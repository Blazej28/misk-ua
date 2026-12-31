'use client'

import { browserSupabase } from '@/lib/supabase/lazy-client'
import { MAX_UPLOAD_BYTES, STAGING_BUCKET } from '@/lib/storage/upload-limits'
import { tooBigMessage } from '@/lib/storage/staged-upload'
import type { PackAnalysis } from '@/lib/projects/file-pack-core'

/** Plik paczki w magazynie albo dokument z „Moich dokumentów” – tak, jak przyjmuje go /api/projects/from-files. */
export type PackSourceRef = { path: string; name: string; type: string } | { documentId: string }

/** Wysyła plik do magazynu „upload-staging” (zawsze, także mały – serwer czyta go dwa razy: opis i zapis). */
export async function stagePackFile(companyId: string, file: File): Promise<PackSourceRef> {
  if (file.size > MAX_UPLOAD_BYTES) throw new Error(tooBigMessage(file.name))
  const res = await fetch('/api/uploads/prepare', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ company_id: companyId, file_name: file.name, size: file.size }),
  })
  const prep = (await res.json().catch(() => ({}))) as { path?: string; token?: string; error?: string }
  if (!res.ok || !prep.path || !prep.token)
    throw new Error(prep.error || `${file.name}: nie udało się przygotować wysyłki pliku`)
  const { error } = await (
    await browserSupabase()
  ).storage
    .from(STAGING_BUCKET)
    .uploadToSignedUrl(prep.path, prep.token, file, { contentType: file.type || 'application/octet-stream' })
  if (error) throw new Error(`${file.name}: nie udało się wysłać pliku (${error.message})`)
  return { path: prep.path, name: file.name, type: file.type }
}

/** Krok 1: MiSKa otwiera paczkę i opisuje, co w niej jest. Nic nie zapisuje. */
export async function analyzePackSources(
  companyId: string,
  sources: PackSourceRef[],
  note = '',
  emailText?: string | null,
): Promise<PackAnalysis> {
  const res = await fetch('/api/projects/from-files', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'analyze', company_id: companyId, sources, note, email_text: emailText ?? null }),
  })
  const d = (await res.json().catch(() => ({}))) as { analysis?: PackAnalysis; error?: string }
  if (!res.ok || !d.analysis) throw new Error(d.error || 'Nie udało się otworzyć paczki')
  return d.analysis
}

/** Pliki z czatu: do magazynu, potem opis. */
export async function analyzePackFiles(companyId: string, files: File[], note = '') {
  const sources: PackSourceRef[] = []
  for (const f of files) sources.push(await stagePackFile(companyId, f))
  return { sources, analysis: await analyzePackSources(companyId, sources, note) }
}
