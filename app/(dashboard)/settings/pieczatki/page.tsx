'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, FileUp, History, Loader2, Pencil, Plus, ShieldAlert, Stamp, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { StampPdfDialog, type StampInfo, type StampSource } from '@/components/stamps/stamp-pdf-dialog'
import { CHECKER, StampEditor, type StampMember } from '@/components/stamps/stamp-editor'
import { ST } from '@/lib/stamps/texts'

type Stamp = StampInfo & { allowed_user_ids?: string[] }
type Member = StampMember
type Use = {
  id: string
  created_at: string
  who: string
  stamps: string[]
  source_name: string | null
  result_kind: string
  file_name: string | null
}

/** Ustawienia → „Pieczątki i podpisy”: skany pieczątek i podpisów odręcznych, kto może ich używać, podpisywanie PDF i historia. */
export default function StampsSettingsPage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const [stamps, setStamps] = useState<Stamp[] | null>(null)
  const [members, setMembers] = useState<Member[]>([])
  const [canManage, setCanManage] = useState(false)
  const [me, setMe] = useState('')
  const [missing, setMissing] = useState<string | null>(null)
  const [imgs, setImgs] = useState<Record<string, string>>({})
  const [editing, setEditing] = useState<Stamp | 'new' | null>(null)
  const [source, setSource] = useState<StampSource | null>(null)
  const [uses, setUses] = useState<Use[]>([])
  const pdfInput = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    if (!companyId) return
    const r = await fetch(`/api/stamps?companyId=${encodeURIComponent(companyId)}`)
    const j = await r.json().catch(() => ({}))
    if (!r.ok) {
      setStamps([])
      return toast.error(j.error || ST.errSave)
    }
    setStamps(j.stamps ?? [])
    setMembers(j.members ?? [])
    setCanManage(!!j.canManage)
    setMe(j.me ?? '')
    setMissing(j.missing ? j.error : null)
    fetch(`/api/stamps/history?companyId=${encodeURIComponent(companyId)}`)
      .then(x => x.json())
      .then(h => setUses(h.uses ?? []))
      .catch(() => undefined)
  }, [companyId])

  useEffect(() => {
    setStamps(null)
    load()
  }, [load])

  // obrazy (tylko przez API z kontrolą dostępu)
  useEffect(() => {
    const urls: string[] = []
    let off = false
    Promise.all(
      (stamps ?? []).map(async s => {
        const r = await fetch(`/api/stamps/${s.id}/image`)
        if (!r.ok) return [s.id, ''] as const
        const u = URL.createObjectURL(await r.blob())
        urls.push(u)
        return [s.id, u] as const
      }),
    ).then(list => !off && setImgs(Object.fromEntries(list)))
    return () => {
      off = true
      urls.forEach(u => URL.revokeObjectURL(u))
    }
  }, [stamps])

  const remove = async (s: Stamp) => {
    if (!window.confirm(ST.removeConfirm)) return
    const r = await fetch(`/api/stamps/${s.id}`, { method: 'DELETE' })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) return toast.error(j.error || ST.errSave)
    toast.success(ST.removed)
    load()
  }

  const usable = (stamps ?? []).filter(s => s.can_use)

  return (
    <div className="flex-1 space-y-6 p-6">
      <div>
        <Link href="/settings" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="mr-1 h-4 w-4" /> {ST.back}
        </Link>
        <h1 className="mt-2 flex items-center gap-2 text-3xl font-bold tracking-tight">
          <Stamp className="h-7 w-7" /> {ST.title}
        </h1>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{ST.intro}</p>
      </div>

      <div className="flex max-w-3xl items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
        <span>{ST.legalNote}</span>
      </div>

      {!companyId ? (
        <p className="text-sm text-muted-foreground">{ST.pickCompany}</p>
      ) : stamps === null ? (
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      ) : (
        <>
          {missing && <p className="text-sm text-red-600">{missing}</p>}
          <Card>
            <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
              <div>
                <CardTitle className="text-lg">{ST.title}</CardTitle>
                <CardDescription>{canManage ? ST.whoCanUseHint : ST.onlyAdmins}</CardDescription>
              </div>
              {canManage && (
                <Button onClick={() => setEditing('new')} disabled={!!missing}>
                  <Plus className="mr-2 h-4 w-4" /> {ST.add}
                </Button>
              )}
            </CardHeader>
            <CardContent>
              {stamps.length === 0 ? (
                <p className="text-sm text-muted-foreground">{canManage ? ST.none : ST.noneForMe}</p>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {stamps.map(s => (
                    <div key={s.id} className="flex flex-col gap-2 rounded-lg border p-3">
                      <div className={`flex h-28 items-center justify-center rounded ${CHECKER}`}>
                        {imgs[s.id] ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={imgs[s.id]} alt={s.label} className="max-h-24 max-w-[90%] object-contain" />
                        ) : (
                          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                        )}
                      </div>
                      <div className="text-sm">
                        <div className="font-medium">{s.label}</div>
                        <div className="text-muted-foreground">
                          {ST.kinds[s.kind]}
                          {s.person_name ? ` · ${s.person_name}` : ''}
                          {s.person_function ? `, ${s.person_function}` : ''}
                        </div>
                        {canManage && s.allowed_user_ids && (
                          <div className="text-xs text-muted-foreground">
                            {ST.whoCanUse}:{' '}
                            {s.allowed_user_ids.length === 1 && s.allowed_user_ids[0] === me
                              ? ST.onlyMe
                              : s.allowed_user_ids
                                  .map(id => members.find(m => m.user_id === id)?.name ?? '—')
                                  .join(', ') || '—'}
                          </div>
                        )}
                      </div>
                      {canManage && (
                        <div className="mt-auto flex gap-2">
                          <Button variant="outline" size="sm" onClick={() => setEditing(s)}>
                            <Pencil className="mr-1 h-3.5 w-3.5" /> {ST.edit}
                          </Button>
                          <Button variant="ghost" size="sm" className="text-red-600" onClick={() => remove(s)}>
                            <Trash2 className="mr-1 h-3.5 w-3.5" /> {ST.remove}
                          </Button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-lg">{ST.signPdf}</CardTitle>
              <CardDescription>{ST.signPdfHint}</CardDescription>
            </CardHeader>
            <CardContent>
              <input
                ref={pdfInput}
                type="file"
                accept="application/pdf,.pdf"
                className="hidden"
                onChange={e => {
                  const f = e.target.files?.[0]
                  e.target.value = ''
                  if (!f) return
                  if (!/\.pdf$/i.test(f.name) && f.type !== 'application/pdf') return toast.error(ST.onlyPdf)
                  setSource({ kind: 'upload', file: f })
                }}
              />
              <Button onClick={() => pdfInput.current?.click()} disabled={!usable.length}>
                <FileUp className="mr-2 h-4 w-4" /> {ST.choosePdf}
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg">
                <History className="h-5 w-5" /> {ST.history}
              </CardTitle>
            </CardHeader>
            <CardContent>
              {uses.length === 0 ? (
                <p className="text-sm text-muted-foreground">{ST.historyEmpty}</p>
              ) : (
                <ul className="divide-y text-sm">
                  {uses.map(u => (
                    <li key={u.id} className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-2">
                      <span className="min-w-0">
                        <span className="font-medium">{u.file_name || u.source_name}</span>
                        <span className="block text-xs text-muted-foreground">{u.stamps.join(', ')}</span>
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {ST.historyRow(
                          u.who,
                          new Date(u.created_at).toLocaleString(ST.locale, { dateStyle: 'short', timeStyle: 'short' }),
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </>
      )}

      {editing && companyId && (
        <StampEditor
          companyId={companyId}
          stamp={editing === 'new' ? null : editing}
          image={editing === 'new' ? null : imgs[editing.id]}
          members={members}
          me={me}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            load()
          }}
        />
      )}
      {source && companyId && (
        <StampPdfDialog companyId={companyId} source={source} onClose={() => setSource(null)} onDone={() => load()} />
      )}
    </div>
  )
}
