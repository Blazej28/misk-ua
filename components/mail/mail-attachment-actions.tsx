'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { appendUploadFile } from '@/lib/storage/staged-upload'
import { NA } from '@/lib/documents/next-actions-texts'
import type { DocAction } from '@/lib/documents/next-actions-core'
import { MT } from '@/lib/mail/texts'
import { attachmentBlob } from './mail-cache'
import { isProtocolName } from './mail-protocol-dialog'

export interface MailAtt {
  id: string
  filename: string
  contentType: string
}

interface Saved {
  docId: string
  file: File
}

/** Załącznik zapisany już w Moich dokumentach (na czas otwartej karty): drugi klik nie wysyła pliku jeszcze raz. */
const savedCache = new Map<string, Saved>()

/**
 * „Co z tym zrobić?” przy załącznikach maila: zaznaczanie, zapis w Moich dokumentach (po kolei – limit
 * zapytań Microsoft 365 i IMAP) i okno akcji MiSKi. Zwraca też pliki do „Prześlij dalej mailem” i protokołu.
 */
export function useMailAttachmentActions(opts: {
  companyId: string | null
  /** Klucz maila (skrzynka + folder + id), żeby zapamiętać zapisane załączniki */
  msgKey: string | null
  attUrl: (attId: string) => string
  description: string
}) {
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState<Set<string>>(new Set())
  const [docIds, setDocIds] = useState<string[]>([])
  const [preselect, setPreselect] = useState<DocAction | null>(null)
  const files = useRef(new Map<string, File>())
  const optsRef = useRef(opts)
  optsRef.current = opts
  // inny mail: zaznaczenie od nowa (id załączników powtarzają się między mailami)
  useEffect(() => setSelected(new Set()), [opts.msgKey])

  const toggle = useCallback(
    (id: string) =>
      setSelected(s => {
        const n = new Set(s)
        if (n.has(id)) n.delete(id)
        else n.add(id)
        return n
      }),
    [],
  )
  const clear = useCallback(() => setSelected(new Set()), [])
  const isSaved = (attId: string) => !!opts.msgKey && savedCache.has(`${opts.msgKey}|${attId}`)

  const saveOne = async (a: MailAtt): Promise<Saved> => {
    const { companyId, msgKey, attUrl, description } = optsRef.current
    const k = `${msgKey}|${a.id}`
    const hit = savedCache.get(k)
    if (hit) return hit
    const blob = await attachmentBlob(attUrl(a.id)).catch(e => {
      throw new Error((e as Error).message || MT.errAttachment)
    })
    const file = new File([blob], a.filename, { type: a.contentType || blob.type })
    const fd = new FormData()
    await appendUploadFile(fd, companyId!, file)
    fd.append('companyId', companyId!)
    // Protokół po nazwie pliku: zapis jako „Protokół” (nie faktura do Zakupów)
    fd.append('documentType', isProtocolName(a.filename) ? 'protocol' : 'auto')
    fd.append('description', description.slice(0, 500))
    const up = await fetch('/api/documents/upload', { method: 'POST', body: fd })
    const data = await up.json().catch(() => ({}))
    if (!up.ok || data.success === false) throw new Error(data.error || MT.errGeneric)
    if (data.warning) toast.warning(data.warning, { duration: 9000 })
    if (data.policyMessage) toast.success(data.policyMessage)
    const id = data.document?.id ? String(data.document.id) : null
    if (!id) throw new Error(data.message || NA.hiddenDuplicate)
    const saved = { docId: id, file }
    if (msgKey) savedCache.set(k, saved)
    return saved
  }

  /** Zapisuje załączniki (po kolei) i otwiera okno „Co z tym zrobić?”. */
  const analyze = async (atts: MailAtt[], action: DocAction | null = null) => {
    if (!atts.length) return
    if (!optsRef.current.companyId) return void toast.error(NA.noCompany)
    setBusy(new Set(atts.map(a => a.id)))
    const tid = toast.loading(atts.length > 1 ? NA.stepSaveMany(1, atts.length) : NA.stepSave(atts[0].filename))
    const ids: string[] = []
    try {
      for (const [i, a] of atts.entries()) {
        if (atts.length > 1) toast.loading(NA.stepSaveMany(i + 1, atts.length), { id: tid })
        try {
          const s = await saveOne(a)
          ids.push(s.docId)
          files.current.set(s.docId, s.file)
        } catch (e) {
          toast.error(NA.saveFailed(a.filename, (e as Error).message))
        } finally {
          setBusy(b => {
            const n = new Set(b)
            n.delete(a.id)
            return n
          })
        }
      }
    } finally {
      // Zamiana zamiast toast.dismiss: dismiss tuż po utworzeniu bywa gubiony i „Zapisuję…” wisiał bez końca
      if (ids.length) toast.success(NA.stepSaved(ids.length), { id: tid, duration: 2500 })
      else toast.error(NA.stepSavedNone, { id: tid, duration: 4000 })
      setBusy(new Set())
    }
    if (ids.length) {
      setPreselect(action)
      setDocIds([...new Set(ids)])
      setSelected(new Set())
    }
  }

  return {
    selected,
    toggle,
    clear,
    busy,
    isSaved,
    analyze,
    docIds,
    preselect,
    close: () => {
      setDocIds([])
      setPreselect(null)
    },
    /** Dokument usunięty z Moich dokumentów – załącznik znów można zapisać. */
    forget: (docId: string) => {
      for (const [k, v] of savedCache) if (v.docId === docId) savedCache.delete(k)
      files.current.delete(docId)
    },
    fileFor: (docId: string) => files.current.get(docId) ?? null,
    /** Okno „Co z tym zrobić?” dla dokumentu zapisanego gdzie indziej (np. PDF z zaznaczonego tekstu). */
    openDoc: (docId: string, file: File | null, action: DocAction | null = null) => {
      if (file) files.current.set(docId, file)
      setPreselect(action)
      setDocIds([docId])
    },
  }
}
