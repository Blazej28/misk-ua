'use client'

import { useCallback, useEffect, useState } from 'react'
import { Loader2, Sparkles, Trophy } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import type { CompareResult } from '@/lib/tax-form-compare'

interface AnalysisResponse {
  company: { name: string; pkd: string | null }
  dataSource: { months: number; revenue12: number; costs12: number }
  ryczaltHint: { rate: number; reason: string } | null
  result: CompareResult
  ai: string | null
  aiError: string | null
  error?: string
}

const zl = (n: number) => `${Math.round(n).toLocaleString('pl-PL')} zł`

/**
 * Analiza formy opodatkowania dla księgowej: wyliczenie wszystkich dostępnych form na danych z księgi
 * (ostatnie 12 miesięcy, do poprawienia ręcznie) i komentarz AI z rekomendacją.
 */
export function TaxFormAnalysisDialog({
  companyId,
  companyName,
  open,
  onOpenChange,
}: {
  companyId: string | null
  companyName?: string
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const [data, setData] = useState<AnalysisResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [aiLoading, setAiLoading] = useState(false)
  const [form, setForm] = useState({ revenue: '', costs: '', social: '', ryczaltRate: '', ipBoxShare: '', notes: '' })

  const run = useCallback(
    async (withAi: boolean, overrides?: typeof form) => {
      if (!companyId) return
      const f = overrides ?? form
      withAi ? setAiLoading(true) : setLoading(true)
      try {
        const res = await fetch('/api/tax-form-analysis', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            companyId,
            withAi,
            revenue: f.revenue || undefined,
            costs: f.costs || undefined,
            social: f.social || undefined,
            ryczaltRate: f.ryczaltRate ? f.ryczaltRate.replace(',', '.') : undefined,
            ipBoxShare: f.ipBoxShare ? Number(f.ipBoxShare.replace(',', '.')) / 100 : undefined,
            notes: f.notes || undefined,
          }),
        })
        const d = (await res.json()) as AnalysisResponse
        if (!res.ok) throw new Error(d.error || 'Nie udało się policzyć')
        setData(d)
        if (!overrides) {
          setForm(prev => ({
            ...prev,
            revenue: String(d.result.input.revenue),
            costs: String(d.result.input.costs),
            social: String(d.result.input.social),
            ryczaltRate: d.result.input.ryczaltRate != null ? String(d.result.input.ryczaltRate).replace('.', ',') : '',
            ipBoxShare: d.result.input.ipBoxShare ? String(Math.round(d.result.input.ipBoxShare * 100)) : '',
          }))
        }
        if (d.aiError) toast.error(d.aiError)
      } catch (e) {
        toast.error(e instanceof Error ? e.message : 'Nie udało się policzyć')
      } finally {
        withAi ? setAiLoading(false) : setLoading(false)
      }
    },
    [companyId, form],
  )

  useEffect(() => {
    if (open && companyId) {
      setData(null)
      setForm({ revenue: '', costs: '', social: '', ryczaltRate: '', ipBoxShare: '', notes: '' })
      void run(false, { revenue: '', costs: '', social: '', ryczaltRate: '', ipBoxShare: '', notes: '' })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, companyId])

  const field = (key: keyof typeof form, label: string, suffix: string) => (
    <div className="space-y-1">
      <Label htmlFor={`tfa-${key}`} className="text-xs">{label}</Label>
      <div className="relative">
        <Input
          id={`tfa-${key}`}
          inputMode="decimal"
          value={form[key]}
          onChange={e => setForm({ ...form, [key]: e.target.value })}
          className="pr-10"
        />
        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">{suffix}</span>
      </div>
    </div>
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-primary" />
            Najlepsza forma opodatkowania
          </DialogTitle>
          <DialogDescription>
            {companyName ?? data?.company.name}: porównanie form dostępnych dla tej formy prawnej. Kwoty roczne, orientacyjne.
          </DialogDescription>
        </DialogHeader>

        {loading && !data ? (
          <div className="flex items-center justify-center py-10 text-muted-foreground">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Liczę na danych z księgi…
          </div>
        ) : data ? (
          <div className="space-y-5">
            <div className="space-y-2">
              <p className="text-xs text-muted-foreground">
                Dane z ostatnich 12 pełnych miesięcy ({data.dataSource.months} mies. z zapisami): przychód {zl(data.dataSource.revenue12)}, koszty{' '}
                {zl(data.dataSource.costs12)}. Popraw kwoty, żeby policzyć prognozę.
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                {field('revenue', 'Przychód roczny', 'zł')}
                {field('costs', 'Koszty roczne', 'zł')}
                {field('social', 'ZUS społeczny / rok', 'zł')}
                {field('ryczaltRate', 'Stawka ryczałtu', '%')}
                {field('ipBoxShare', 'IP Box: dochód kwalif.', '%')}
              </div>
              {data.ryczaltHint && (
                <p className="text-xs text-muted-foreground">
                  PKD {data.company.pkd}: {data.ryczaltHint.reason}.
                </p>
              )}
              <Button size="sm" variant="outline" onClick={() => run(false)} disabled={loading}>
                {loading && <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />}
                Przelicz
              </Button>
            </div>

            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-xs text-muted-foreground">
                  <tr>
                    <th className="p-2 text-left font-medium">Forma</th>
                    <th className="p-2 text-right font-medium">Podatek</th>
                    <th className="p-2 text-right font-medium">Zdrowotna</th>
                    <th className="p-2 text-right font-medium">Dywidenda</th>
                    <th className="p-2 text-right font-medium">Razem</th>
                    <th className="p-2 text-right font-medium">Na rękę</th>
                  </tr>
                </thead>
                <tbody>
                  {data.result.options.map(o => (
                    <tr key={o.key} className={`border-t ${o.key === data.result.best ? 'bg-emerald-50 dark:bg-emerald-950/30' : ''} ${o.available ? '' : 'opacity-50'}`}>
                      <td className="p-2 align-top">
                        <div className="flex items-center gap-1.5 font-medium">
                          {o.key === data.result.best && <Trophy className="h-3.5 w-3.5 text-emerald-600" />}
                          {o.label}
                          {!o.available && <Badge variant="outline" className="text-[10px]">niedostępna</Badge>}
                        </div>
                        {o.note && <p className="text-xs text-muted-foreground">{o.note}</p>}
                      </td>
                      <td className="p-2 text-right align-top tabular-nums">{zl(o.incomeTax)}</td>
                      <td className="p-2 text-right align-top tabular-nums">{o.health ? zl(o.health) : '–'}</td>
                      <td className="p-2 text-right align-top tabular-nums">{o.dividendTax ? zl(o.dividendTax) : '–'}</td>
                      <td className="p-2 text-right align-top font-semibold tabular-nums">{zl(o.total)}</td>
                      <td className="p-2 text-right align-top tabular-nums">{zl(o.net)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="space-y-2 rounded-lg border p-3">
              <Label htmlFor="tfa-notes" className="text-xs">Dodatkowe informacje dla AI (opcjonalnie)</Label>
              <Textarea
                id="tfa-notes"
                rows={2}
                placeholder="np. małżonek bez dochodów, dwoje dzieci, planowane zatrudnienie 3 osób, inwestycja w sprzęt"
                value={form.notes}
                onChange={e => setForm({ ...form, notes: e.target.value })}
              />
              <Button size="sm" onClick={() => run(true)} disabled={aiLoading}>
                {aiLoading ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : <Sparkles className="mr-2 h-3.5 w-3.5" />}
                {data.ai ? 'Przeanalizuj ponownie z AI' : 'Analiza AI'}
              </Button>
              {data.ai && <div className="whitespace-pre-wrap pt-2 text-sm leading-relaxed">{data.ai}</div>}
            </div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
