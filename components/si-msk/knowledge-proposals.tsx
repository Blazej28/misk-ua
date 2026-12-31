'use client'

import { useState } from 'react'
import { CheckCircle2, Loader2, XCircle } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Checkbox } from '@/components/ui/checkbox'
import { personalDataHits } from '@/lib/si-msk/answer-quality-core'
import { AQ_LOCALE, AQ_UI, PERSONAL_DATA_LABELS } from '@/lib/si-msk/answer-quality-texts'

export interface KnowledgeProposal {
  id: string
  question: string
  answer: string
  company_id: string | null
  proposed_at?: string | null
  created_at: string
  companies?: { name: string | null } | null
}

/**
 * Baza wiedzy MiSKi → „Propozycje z korekt księgowych”: superadmin sprawdza, anonimizuje i publikuje
 * (dla tej firmy albo dla wszystkich) albo odrzuca. Dopóki nie opublikuje, MiSKa z propozycji nie korzysta.
 */
export function KnowledgeProposals({ items, onChanged }: { items: KnowledgeProposal[]; onChanged: () => void }) {
  const [form, setForm] = useState<
    Record<string, { question: string; answer: string; scope: 'company' | 'all'; anonymized: boolean }>
  >({})
  const [busy, setBusy] = useState<string | null>(null)
  if (!items.length) return null

  const call = async (body: unknown) => {
    const r = await fetch('/api/nimda/si-msk/knowledge', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const d = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(d.error || 'Błąd')
  }

  return (
    <Card className="border-amber-700/50 bg-zinc-900">
      <CardContent className="space-y-3 p-4">
        <div>
          <div className="text-sm font-semibold">
            {AQ_UI.proposalsTitle} ({items.length})
          </div>
          <p className="text-xs text-zinc-400">{AQ_UI.proposalsIntro}</p>
        </div>
        {items.map(it => {
          const f = form[it.id] ?? {
            question: it.question,
            answer: it.answer,
            scope: 'company' as const,
            anonymized: false,
          }
          const set = (patch: Partial<typeof f>) => setForm(p => ({ ...p, [it.id]: { ...f, ...patch } }))
          const hits = personalDataHits(`${f.question}\n${f.answer}`, [it.companies?.name])
          const run = async (body: unknown) => {
            setBusy(it.id)
            try {
              await call(body)
              onChanged()
            } catch (e) {
              toast.error((e as Error).message)
            } finally {
              setBusy(null)
            }
          }
          return (
            <div key={it.id} className="space-y-2 rounded-md border border-zinc-800 p-3 text-sm">
              <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                <Badge variant="outline" className="border-zinc-600">
                  {it.companies?.name ?? it.company_id ?? '—'}
                </Badge>
                <span>{new Date(it.proposed_at ?? it.created_at).toLocaleString(AQ_LOCALE)}</span>
              </div>
              <Input
                value={f.question}
                onChange={e => set({ question: e.target.value })}
                maxLength={1000}
                className="border-zinc-700 bg-zinc-950"
              />
              <Textarea
                value={f.answer}
                onChange={e => set({ answer: e.target.value })}
                maxLength={4000}
                rows={4}
                className="border-zinc-700 bg-zinc-950"
              />
              {hits.length > 0 && (
                <p className="text-xs text-amber-400">
                  {AQ_UI.personalHint}: {hits.map(h => PERSONAL_DATA_LABELS[h] ?? h).join(', ')}
                </p>
              )}
              <div className="flex flex-col gap-2 text-xs sm:flex-row sm:flex-wrap sm:items-center sm:gap-4">
                <label className="flex items-center gap-2">
                  <input type="radio" checked={f.scope === 'company'} onChange={() => set({ scope: 'company' })} />{' '}
                  {AQ_UI.scopeCompany}
                </label>
                <label className="flex items-center gap-2">
                  <input type="radio" checked={f.scope === 'all'} onChange={() => set({ scope: 'all' })} />{' '}
                  {AQ_UI.scopeAll}
                </label>
                <label className="flex items-center gap-2">
                  <Checkbox checked={f.anonymized} onCheckedChange={v => set({ anonymized: v === true })} />{' '}
                  {AQ_UI.anonymized}
                </label>
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-red-400"
                  disabled={busy === it.id}
                  onClick={() => run({ id: it.id, reject: true })}
                >
                  <XCircle className="mr-1 h-4 w-4" /> {AQ_UI.reject}
                </Button>
                <Button
                  size="sm"
                  disabled={busy === it.id || (f.scope === 'all' && (!f.anonymized || hits.length > 0))}
                  onClick={() => run({ id: it.id, publish: f })}
                >
                  {busy === it.id ? (
                    <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="mr-1 h-4 w-4" />
                  )}{' '}
                  {AQ_UI.publish}
                </Button>
              </div>
            </div>
          )
        })}
      </CardContent>
    </Card>
  )
}
