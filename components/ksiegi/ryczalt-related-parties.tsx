'use client'
import { APP_LOCALE } from '@/lib/country'
import { useState } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { BASIS_LABEL, type RelatedPartyRow } from '@/lib/ryczalt/book-split'
import type { RyczaltSplitResult } from '@/lib/ryczalt/pkt4'
import { LEGAL_RULES, legalRule, STATUS_LABEL } from '@/lib/legal/rules'

export interface RelatedHistoryRow {
  id: number
  party_id: string
  action: 'dodano' | 'zmieniono' | 'usunieto'
  before: Partial<RelatedPartyRow> | null
  after: Partial<RelatedPartyRow> | null
  changed_by: string | null
  changed_at: string
}

const selectCls = 'h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs'
const EMPTY = {
  id: '',
  counterparty_name: '',
  counterparty_nip: '',
  related: true,
  basis_code: 'udzial_25',
  basis_note: '',
  valid_from: '',
  valid_to: '',
}
const zl = (v: number) => `${v.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} грн`
const ACTION_LABEL = { dodano: 'Dodano', zmieniono: 'Zmieniono', usunieto: 'Usunięto' }

/**
 * Ryczałt od 2027 r.: lista podmiotów powiązanych z podstawą i okresem, dziennik zmian,
 * przychód z art. 12 ust. 1 pkt 4 narastająco i reguły użyte w obliczeniu (ze statusem weryfikacji).
 */
export function RyczaltRelatedParties({
  year,
  canEdit,
  busy,
  parties,
  history,
  pkt4,
  ip17,
  rulesUsed,
  onSave,
  onRemove,
}: {
  year: number
  canEdit: boolean
  busy: boolean
  parties: RelatedPartyRow[]
  history: RelatedHistoryRow[]
  pkt4: RyczaltSplitResult['pkt4'] | null
  ip17?: RyczaltSplitResult['ip17'] | null
  rulesUsed: string[]
  onSave: (party: typeof EMPTY) => Promise<boolean>
  onRemove: (id: string) => void
}) {
  const [f, setF] = useState(EMPTY)
  const [open, setOpen] = useState(false)
  const set = (k: keyof typeof EMPTY, v: string | boolean) => setF(s => ({ ...s, [k]: v }))
  const edit = (p: RelatedPartyRow) => {
    setF({
      id: p.id,
      counterparty_name: p.counterparty_name,
      counterparty_nip: p.counterparty_nip ?? '',
      related: p.related,
      basis_code: p.basis_code,
      basis_note: p.basis_note ?? '',
      valid_from: p.valid_from,
      valid_to: p.valid_to ?? '',
    })
    setOpen(true)
  }
  // wszystkie reguły ryczałtu i JPK_EWP ze źródłem, wersją i statusem (także robocze interpretacje)
  const rules = LEGAL_RULES.filter(r => r.id.startsWith('RYCZ-') || r.id.startsWith('JPK-EWP')).map(r => r.id)
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Podmioty powiązane – ryczałt od 2027 r.</CardTitle>
        <CardDescription>
          Przychód od podmiotu powiązanego (art. 23m ust. 1 pkt 4 ustawy o PIT, np. własna spółka, małżonek, udział od
          25%): nadwyżka ponad 100 000 грн przychodów z art. 12 ust. 1 pkt 4 (najem nieruchomości, zakwaterowanie,
          wynajem pojazdów, B+R) – 15% zamiast 12,5%; najem i dzierżawa znaku towarowego i innej własności
          intelektualnej – 17% całości (bez praw autorskich). Próg jest jeden na sumę przychodów w roku. Zapis ewidencji
          z NIP-em z tej listy oznacza się sam wg daty przychodu.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {pkt4 && (
          <div className="grid gap-2 text-sm sm:grid-cols-4">
            <div className="rounded-md border p-3">
              <div className="text-xs text-muted-foreground">Przychód z pkt 4 w {year} r.</div>
              <div className="font-semibold tabular-nums">{zl(pkt4.business.total)}</div>
            </div>
            <div className="rounded-md border p-3">
              <div className="text-xs text-muted-foreground">Próg</div>
              <div className="font-semibold tabular-nums">{zl(pkt4.business.threshold)}</div>
            </div>
            <div className="rounded-md border p-3">
              <div className="text-xs text-muted-foreground">Ponad próg (12,5% / 15%)</div>
              <div className="font-semibold tabular-nums">{zl(pkt4.business.above)}</div>
            </div>
            <div
              className="rounded-md border p-3"
              title="Osobny licznik – poza progiem 100 000 грн (robocza interpretacja)"
            >
              <div className="text-xs text-muted-foreground">IP od powiązanych (17%, poza progiem)</div>
              <div className="font-semibold tabular-nums">{zl(ip17?.business ?? 0)}</div>
            </div>
          </div>
        )}

        <div className="space-y-2">
          {parties.length === 0 && <p className="text-sm text-muted-foreground">Brak podmiotów powiązanych.</p>}
          {parties.map(p => (
            <div key={p.id} className="flex flex-wrap items-center gap-2 rounded-md border p-2 text-sm">
              <div className="min-w-0 flex-1">
                <div className="font-medium">
                  {p.counterparty_name}
                  {p.counterparty_nip && (
                    <span className="ml-2 text-xs text-muted-foreground">NIP {p.counterparty_nip}</span>
                  )}
                </div>
                <div className="text-xs text-muted-foreground">
                  {p.related ? (BASIS_LABEL[p.basis_code] ?? p.basis_code) : 'niepowiązany w tym okresie'}
                  {p.basis_note ? ` – ${p.basis_note}` : ''} · od {p.valid_from}
                  {p.valid_to ? ` do ${p.valid_to}` : ' (bez daty końcowej)'}
                </div>
              </div>
              <Badge variant={p.related ? 'default' : 'outline'}>{p.related ? 'powiązany' : 'niepowiązany'}</Badge>
              {canEdit && (
                <>
                  <Button size="icon" variant="ghost" className="h-7 w-7" title="Zmień" onClick={() => edit(p)}>
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7"
                    title="Usuń pomyłkowy wpis (zostaje w historii)"
                    disabled={busy}
                    onClick={() => confirm('Usunąć wpis? Zostanie w historii zmian.') && onRemove(p.id)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </>
              )}
            </div>
          ))}
        </div>

        {canEdit && !open && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setF(EMPTY)
              setOpen(true)
            }}
          >
            <Plus className="mr-1 h-4 w-4" /> Dodaj podmiot powiązany
          </Button>
        )}
        {canEdit && open && (
          <div className="grid gap-3 rounded-md border p-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>Kontrahent</Label>
              <Input
                aria-label="Kontrahent"
                value={f.counterparty_name}
                onChange={e => set('counterparty_name', e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label>NIP kontrahenta</Label>
              <Input
                aria-label="NIP kontrahenta"
                value={f.counterparty_nip}
                onChange={e => set('counterparty_nip', e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label>Podstawa powiązania</Label>
              <select
                aria-label="Podstawa powiązania"
                className={selectCls}
                value={f.basis_code}
                onChange={e => set('basis_code', e.target.value)}
              >
                {Object.entries(BASIS_LABEL).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label>Opis podstawy (np. „udział 40% w kapitale spółki”)</Label>
              <Input
                aria-label="Opis podstawy (np. „udział 40% w kapitale spółki”)"
                value={f.basis_note}
                onChange={e => set('basis_note', e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label>Powiązany od</Label>
              <Input
                aria-label="Powiązany od"
                type="date"
                value={f.valid_from}
                onChange={e => set('valid_from', e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label>Powiązany do (puste = nadal)</Label>
              <Input
                aria-label="Powiązany do (puste = nadal)"
                type="date"
                value={f.valid_to}
                onChange={e => set('valid_to', e.target.value)}
              />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <Label>Stan w tym okresie</Label>
              <select
                aria-label="Stan w tym okresie"
                className={selectCls}
                value={f.related ? '1' : '0'}
                onChange={e => set('related', e.target.value === '1')}
              >
                <option value="1">Podmiot powiązany</option>
                <option value="0">Niepowiązany (np. po sprzedaży udziałów)</option>
              </select>
            </div>
            <div className="flex gap-2 sm:col-span-2">
              <Button
                size="sm"
                disabled={busy}
                onClick={async () => {
                  if (await onSave(f)) {
                    setOpen(false)
                    setF(EMPTY)
                  }
                }}
              >
                {f.id ? 'Zapisz zmianę' : 'Dodaj'}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
                Anuluj
              </Button>
            </div>
          </div>
        )}

        <details className="rounded-md border p-2 text-sm">
          <summary className="cursor-pointer font-medium">Podstawa prawna i status reguł</summary>
          <ul className="mt-2 space-y-2 text-xs">
            {rules.map(id => {
              const r = legalRule(id)
              if (!r) return null
              return (
                <li key={id}>
                  <span className="font-medium">{r.title}</span>
                  {rulesUsed.includes(id) ? ' (użyta w tym roku)' : ''}: {r.value}. {r.source}, od {r.effectiveFrom},
                  wersja {r.version} –{' '}
                  <span className={r.status === 'VERIFIED' ? 'text-emerald-700' : 'text-amber-700'}>
                    {STATUS_LABEL[r.status]}
                  </span>
                  {r.note ? `. ${r.note}` : ''}
                </li>
              )
            })}
          </ul>
        </details>

        {history.length > 0 && (
          <details className="rounded-md border p-2 text-sm">
            <summary className="cursor-pointer font-medium">Historia zmian ({history.length})</summary>
            <ul className="mt-2 space-y-1 text-xs">
              {history.map(h => {
                const a = h.after ?? h.before
                return (
                  <li key={h.id}>
                    {new Date(h.changed_at).toLocaleString(APP_LOCALE)} – {ACTION_LABEL[h.action]}:{' '}
                    {a?.counterparty_name ?? '—'} ({a?.related ? 'powiązany' : 'niepowiązany'}, od {a?.valid_from}
                    {a?.valid_to ? ` do ${a.valid_to}` : ''})
                    {h.action === 'zmieniono' && h.before?.valid_from !== h.after?.valid_from
                      ? `, wcześniej od ${h.before?.valid_from}`
                      : ''}
                  </li>
                )
              })}
            </ul>
          </details>
        )}
      </CardContent>
    </Card>
  )
}
