'use client'

import { useEffect, useState } from 'react'
import { AlertTriangle, Download, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import type { EsfIntro } from '@/lib/gl/e-sprawozdanie'

interface Data { missing: string[]; intro: EsfIntro }

/** Teksty wprowadzenia zapamiętujemy w przeglądarce (per firma i rok) – to robocze notatki do sprawozdania. */
const storeKey = (cid: string, year: number) => `esf:${cid}:${year}`

export function ESprawozdaniePanel({ companyId, year, onGoToJpk }: { companyId: string; year: number; onGoToJpk: () => void }) {
  const [data, setData] = useState<Data | null>(null)
  const [intro, setIntro] = useState<EsfIntro | null>(null)
  const [notes, setNotes] = useState('')
  const [preparedAt, setPreparedAt] = useState(() => new Date().toISOString().slice(0, 10))
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let off = false
    fetch(`/api/ksiegowosc/e-sprawozdanie?company_id=${companyId}&year=${year}`, { cache: 'no-store' })
      .then(r => r.json())
      .then((json: Data & { error?: string }) => {
        if (off) return
        if (json.error) return toast.error(json.error)
        setData(json)
        let saved: { intro?: EsfIntro; notes?: string } = {}
        try {
          saved = JSON.parse(localStorage.getItem(storeKey(companyId, year)) ?? '{}')
        } catch {}
        setIntro({ ...json.intro, ...(saved.intro ?? {}) })
        setNotes(saved.notes ?? '')
      })
    return () => {
      off = true
    }
  }, [companyId, year])

  useEffect(() => {
    if (!intro) return
    try {
      localStorage.setItem(storeKey(companyId, year), JSON.stringify({ intro, notes }))
    } catch {}
  }, [intro, notes, companyId, year])

  const download = async () => {
    if (!intro) return
    setBusy(true)
    try {
      const opts = { intro, preparedAt, notes: notes.split(/\n{2,}/).map(t => ({ text: t.trim() })).filter(n => n.text) }
      const res = await fetch(`/api/ksiegowosc/e-sprawozdanie?company_id=${companyId}&year=${year}&format=xml&opts=${encodeURIComponent(JSON.stringify(opts))}`, { cache: 'no-store' })
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Nie udało się utworzyć pliku')
      const warnings = decodeURIComponent(res.headers.get('X-Esf-Warnings') ?? '')
      const url = URL.createObjectURL(await res.blob())
      const a = document.createElement('a')
      a.href = url
      a.download = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? `e-Sprawozdanie-${year}.xml`
      a.click()
      URL.revokeObjectURL(url)
      toast.success('Pobrano e-Sprawozdanie finansowe')
      for (const w of warnings.split(' | ').filter(Boolean)) toast.warning(w, { duration: 10000 })
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (!data || !intro) return <p className="p-4 text-sm text-muted-foreground"><Loader2 className="mr-2 inline h-4 w-4 animate-spin" />Wczytywanie…</p>
  const set = <K extends keyof EsfIntro>(k: K, v: EsfIntro[K]) => setIntro({ ...intro, [k]: v })

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">e-Sprawozdanie finansowe {year} (jednostka mała, w złotych)</CardTitle>
        <CardDescription>Plik XML w strukturze MF SFJMAZ(2): wprowadzenie, bilans i rachunek zysków i strat (wariant porównawczy) z ksiąg, z porównaniem do roku poprzedniego, oraz informacja dodatkowa. Plik podpisuje zarząd (podpis kwalifikowany albo profil zaufany) i składa się go w e-KRS (spółki z KRS) albo u Szefa KAS. Termin sporządzenia: 31 marca.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {data.missing.length > 0 && (
          <p className="flex flex-wrap items-center gap-2 text-sm text-amber-700"><AlertTriangle className="h-4 w-4" /> Brakuje: {data.missing.join(', ')}. Adres (województwo, powiat, gmina) wpiszesz w zakładce <button type="button" className="underline" onClick={onGoToJpk}>JPK_KR_PD</button>, formę prawną w danych firmy.</p>
        )}
        <div className="grid gap-3 md:grid-cols-2">
          <div><Label className="text-xs">Zastosowane uproszczenia (P_4)</Label><Textarea rows={3} value={intro.simplifications} onChange={e => set('simplifications', e.target.value)} /></div>
          <div><Label className="text-xs">Metody wyceny aktywów i pasywów (P_6A)</Label><Textarea rows={3} value={intro.valuation} onChange={e => set('valuation', e.target.value)} /></div>
          <div><Label className="text-xs">Ustalenie wyniku finansowego (P_6B)</Label><Textarea rows={2} value={intro.result} onChange={e => set('result', e.target.value)} /></div>
          <div><Label className="text-xs">Sposób sporządzenia sprawozdania (P_6C)</Label><Textarea rows={2} value={intro.statements} onChange={e => set('statements', e.target.value)} /></div>
        </div>
        <div className="flex flex-wrap items-end gap-4">
          <div className="w-44"><Label className="text-xs">Średnie zatrudnienie (etaty)</Label><Input inputMode="decimal" value={String(intro.employment).replace('.', ',')} onChange={e => set('employment', Number(e.target.value.replace(',', '.')) || 0)} /></div>
          <div className="w-44"><Label className="text-xs">Data sporządzenia</Label><Input type="date" value={preparedAt} onChange={e => setPreparedAt(e.target.value)} /></div>
          <label className="flex items-center gap-2 pb-2 text-sm"><Switch checked={intro.audited} onCheckedChange={v => set('audited', v)} /> podlega badaniu biegłego rewidenta</label>
          <label className="flex items-center gap-2 pb-2 text-sm"><Switch checked={!intro.goingConcern} onCheckedChange={v => set('goingConcern', !v)} /> sporządzone bez założenia kontynuacji działalności</label>
        </div>
        <div><Label className="text-xs">Zagrożenia kontynuacji działalności (puste = brak)</Label><Textarea rows={2} value={intro.threats ?? ''} onChange={e => set('threats', e.target.value || null)} /></div>
        <div><Label className="text-xs">Informacja dodatkowa (akapity oddziel pustą linią; puste = standardowa formuła „brak istotnych zdarzeń”)</Label><Textarea rows={5} value={notes} onChange={e => setNotes(e.target.value)} /></div>
        <Button onClick={download} disabled={busy || data.missing.length > 0}>{busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />} Pobierz e-Sprawozdanie (XML)</Button>
        <p className="text-xs text-muted-foreground">Kwoty bierzemy z zaksięgowanych dowodów (bez bufora i bez dekretu ZAM), więc najpierw zamknij rok. Teksty wprowadzenia zapamiętuje ta przeglądarka. Rachunek przepływów i zestawienie zmian w kapitale nie są wymagane od jednostek małych.</p>
      </CardContent>
    </Card>
  )
}
