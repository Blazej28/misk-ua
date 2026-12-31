'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { GRANT_STATUSES, STAKE_FLOW_KINDS } from '@/lib/investor/core'
import { FLOW_LABELS, GRANT_STATUS_LABELS, INV_T } from '@/lib/investor/texts'

/**
 * Panel inwestora – formularze Właściciela/Administratora: udziałowiec, wkład/wypłata, grant.
 * Jedno okno o stałej szerokości; pola w siatce, bez zmian układu przy wpisywaniu.
 */

export type RecordType = 'stake' | 'flow' | 'grant'
export interface EditTarget {
  type: RecordType
  id?: string
  values?: Record<string, unknown>
}

type Field = {
  key: string
  label: string
  kind?: 'text' | 'number' | 'date' | 'email' | 'select' | 'check' | 'area'
  options?: { value: string; label: string }[]
  wide?: boolean
}

export async function saveRecord(companyId: string, t: EditTarget, data: Record<string, unknown>) {
  const res = await fetch(`/api/inwestor/${companyId}/records`, {
    method: t.id ? 'PATCH' : 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: t.type, id: t.id, data }),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json.error || `${res.status}`)
}

export async function removeRecord(companyId: string, type: RecordType, id: string) {
  const res = await fetch(`/api/inwestor/${companyId}/records?type=${type}&id=${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json.error || `${res.status}`)
}

export function RecordDialog({
  companyId,
  target,
  stakes,
  projects,
  onClose,
  onSaved,
}: {
  companyId: string
  target: EditTarget | null
  stakes: { id: string; name: string }[]
  projects: { id: string; name: string }[]
  onClose: () => void
  onSaved: () => void
}) {
  const [values, setValues] = useState<Record<string, unknown>>({})
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!target) return
    // Dzisiejsza data lokalna (toISOString dawałby wczorajszą datę po północy czasu polskiego)
    const now = new Date()
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
    const defaults: Record<RecordType, Record<string, unknown>> = {
      stake: { panel_access: true },
      flow: { kind: 'contribution', flow_date: today, stake_id: stakes[0]?.id ?? '' },
      grant: { status: 'opportunity' },
    }
    setValues({ ...defaults[target.type], ...(target.values ?? {}) })
  }, [target, stakes])

  if (!target) return null
  const projectOpts = [{ value: '', label: INV_T.none }, ...projects.map(p => ({ value: p.id, label: p.name }))]
  const fields: Record<RecordType, Field[]> = {
    stake: [
      { key: 'name', label: INV_T.fName, wide: true },
      { key: 'email', label: INV_T.fEmail, kind: 'email', wide: true },
      { key: 'share_pct', label: INV_T.fShare, kind: 'number' },
      { key: 'role_label', label: INV_T.fRole },
      { key: 'responsibility', label: INV_T.fResponsibility, kind: 'area', wide: true },
      { key: 'panel_access', label: INV_T.fPanelAccess, kind: 'check', wide: true },
    ],
    flow: [
      {
        key: 'stake_id',
        label: INV_T.fStake,
        kind: 'select',
        options: stakes.map(s => ({ value: s.id, label: s.name })),
        wide: true,
      },
      {
        key: 'kind',
        label: INV_T.fKind,
        kind: 'select',
        options: STAKE_FLOW_KINDS.map(k => ({ value: k, label: FLOW_LABELS[k] })),
      },
      { key: 'amount', label: INV_T.fAmount, kind: 'number' },
      { key: 'flow_date', label: INV_T.fDate, kind: 'date' },
      { key: 'project_id', label: INV_T.fProject, kind: 'select', options: projectOpts },
      { key: 'note', label: INV_T.fNote, wide: true },
    ],
    grant: [
      { key: 'name', label: INV_T.fGrantName, wide: true },
      { key: 'program', label: INV_T.fProgram },
      {
        key: 'status',
        label: INV_T.fStatus,
        kind: 'select',
        options: GRANT_STATUSES.map(s => ({ value: s, label: GRANT_STATUS_LABELS[s] })),
      },
      { key: 'amount_requested', label: INV_T.fRequested, kind: 'number' },
      { key: 'amount_granted', label: INV_T.fGranted, kind: 'number' },
      { key: 'amount_received', label: INV_T.fReceived, kind: 'number' },
      { key: 'amount_spent', label: INV_T.fSpent, kind: 'number' },
      { key: 'own_share_pct', label: INV_T.fOwnShare, kind: 'number' },
      { key: 'project_id', label: INV_T.fProject, kind: 'select', options: projectOpts },
      { key: 'apply_deadline', label: INV_T.fApplyDeadline, kind: 'date' },
      { key: 'settle_deadline', label: INV_T.fSettleDeadline, kind: 'date' },
      { key: 'responsible', label: INV_T.fResponsible },
      { key: 'link', label: INV_T.fLink },
      { key: 'notes', label: INV_T.fNote, kind: 'area', wide: true },
    ],
  }
  const title = {
    stake: target.id ? INV_T.editStake : INV_T.addStake,
    flow: target.id ? INV_T.editFlow : INV_T.addFlow,
    grant: target.id ? INV_T.editGrant : INV_T.addGrant,
  }[target.type]
  const set = (k: string, v: unknown) => setValues(p => ({ ...p, [k]: v }))
  const input =
    'h-10 w-full rounded-xl border border-white/15 bg-white/5 px-3 text-sm text-white outline-none placeholder:text-white/30 focus:border-cyan-300/60 focus:ring-2 focus:ring-cyan-300/20 [color-scheme:dark]'

  const submit = async () => {
    setBusy(true)
    try {
      await saveRecord(companyId, target, values)
      toast.success(INV_T.saved)
      onSaved()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const field = (f: Field): ReactNode => {
    const v = values[f.key]
    const s = v == null ? '' : String(v)
    if (f.kind === 'check')
      return (
        <label className="flex h-10 cursor-pointer items-center gap-3 text-sm text-white/80">
          <input
            type="checkbox"
            checked={v !== false}
            onChange={e => set(f.key, e.target.checked)}
            className="h-4 w-4 accent-cyan-400"
          />
          {f.label}
        </label>
      )
    return (
      <label className="block">
        <span className="mb-1 block h-4 truncate text-[11px] uppercase tracking-wider text-white/50">{f.label}</span>
        {f.kind === 'select' ? (
          <select value={s} onChange={e => set(f.key, e.target.value)} className={input}>
            {f.options?.map(o => (
              <option key={o.value} value={o.value} className="bg-[#0d0d20]">
                {o.label}
              </option>
            ))}
          </select>
        ) : f.kind === 'area' ? (
          <textarea
            value={s}
            onChange={e => set(f.key, e.target.value)}
            rows={2}
            className={`${input} h-16 resize-none py-2`}
          />
        ) : (
          <input
            type={f.kind === 'number' ? 'text' : (f.kind ?? 'text')}
            inputMode={f.kind === 'number' ? 'decimal' : undefined}
            value={s}
            onChange={e => set(f.key, e.target.value)}
            className={input}
          />
        )}
      </label>
    )
  }

  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-h-[90vh] w-[min(640px,95vw)] max-w-none overflow-y-auto rounded-3xl border-white/15 bg-[#0b0b1a]/95 text-white shadow-[0_0_80px_-10px_rgba(139,92,246,0.6)] backdrop-blur-xl sm:max-w-none">
        <DialogHeader>
          <DialogTitle className="bg-gradient-to-r from-white to-cyan-200 bg-clip-text text-xl text-transparent">
            {title}
          </DialogTitle>
        </DialogHeader>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {fields[target.type].map(f => (
            <div key={f.key} className={f.wide ? 'sm:col-span-2' : ''}>
              {field(f)}
            </div>
          ))}
        </div>
        <div className="mt-2 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-10 w-28 rounded-full border border-white/15 text-sm text-white/70 hover:bg-white/5"
          >
            {INV_T.cancel}
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={busy}
            className="inline-flex h-10 w-32 items-center justify-center rounded-full bg-gradient-to-r from-cyan-400 to-violet-500 text-sm font-semibold text-white shadow-[0_0_24px_-4px_rgba(34,211,238,0.7)] disabled:opacity-60"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : INV_T.save}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** Przycisk „Usuń” z potwierdzeniem drugim kliknięciem (stała szerokość – bez skoku). */
export function RemoveButton({ onConfirm }: { onConfirm: () => Promise<void> }) {
  const [armed, setArmed] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!armed) return
    const t = setTimeout(() => setArmed(false), 4000)
    return () => clearTimeout(t)
  }, [armed])
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        if (!armed) return setArmed(true)
        setBusy(true)
        try {
          await onConfirm()
          toast.success(INV_T.removed)
        } catch (e) {
          toast.error((e as Error).message)
        } finally {
          setBusy(false)
          setArmed(false)
        }
      }}
      className={`h-7 w-20 shrink-0 rounded-full text-[11px] ${armed ? 'bg-rose-500/80 text-white' : 'text-white/55 hover:bg-white/10 hover:text-white/80'}`}
    >
      {armed ? INV_T.sure : INV_T.remove}
    </button>
  )
}
