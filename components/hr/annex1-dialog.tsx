'use client'

import { APP_LOCALE } from '@/lib/country'
import { useEffect, useMemo, useState } from 'react'
import { Copy, ExternalLink, FileText, Printer } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import type { Company } from '@/lib/types'
import type { Worker } from '@/lib/hr/attendance/types'
import {
  ANNEX1_STATEMENTS,
  ANNEX1_TITLE,
  annex1PlainText,
  buildAnnex1,
  type Annex1Section,
} from '@/lib/hr/legalization/annex1'
import { ANNEX1_DRAFT_PREFIX } from '@/lib/hr/legalization/annex1-drafts'
const MOS_URL = 'https://mos.cudzoziemcy.gov.pl'
const storageKey = (workerId: string) => `${ANNEX1_DRAFT_PREFIX}${workerId}`

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

function copy(text: string, what = 'Skopiowano') {
  navigator.clipboard
    .writeText(text)
    .then(() => toast.success(what))
    .catch(() => toast.error('Nie udało się skopiować'))
}

/** Przycisk „Załącznik nr 1” przy cudzoziemcu: gotowe odpowiedzi do formularza pracodawcy w MOS + wydruk/PDF. */
export function Annex1Dialog({ company, worker }: { company: Company; worker: Worker }) {
  const [open, setOpen] = useState(false)
  const base = useMemo(() => buildAnnex1(company, worker), [company, worker])
  const [sections, setSections] = useState<Annex1Section[]>(base)
  const [signer, setSigner] = useState('')
  const name = `${worker.first_name} ${worker.last_name}`

  // Poprawki ręczne (PESEL, telefon, obowiązki…) pamiętamy w przeglądarce dla tej osoby.
  useEffect(() => {
    if (!open) return
    let saved: Record<string, string> = {}
    try {
      saved = JSON.parse(localStorage.getItem(storageKey(worker.id)) ?? '{}')
    } catch {}
    setSections(
      base.map(s => ({
        ...s,
        fields: s.fields.map(f => (saved[f.key] !== undefined ? { ...f, value: saved[f.key] } : f)),
      })),
    )
    setSigner(saved.__signer ?? '')
  }, [open, base, worker.id])

  const save = (next: Annex1Section[], nextSigner = signer) => {
    const values: Record<string, string> = { __signer: nextSigner }
    for (const s of next) for (const f of s.fields) values[f.key] = f.value
    try {
      localStorage.setItem(storageKey(worker.id), JSON.stringify(values))
    } catch {}
  }

  const setValue = (key: string, value: string) => {
    const next = sections.map(s => ({ ...s, fields: s.fields.map(f => (f.key === key ? { ...f, value } : f)) }))
    setSections(next)
    save(next)
  }

  const print = () => {
    const w = window.open('', '_blank')
    if (!w) return toast.error('Przeglądarka zablokowała nowe okno')
    const rows = sections
      .map(
        s =>
          `<h2>${esc(s.title)}</h2><table>${s.fields
            .map(f => `<tr><th>${esc(f.label)}</th><td>${esc(f.value || '—').replace(/\n/g, '<br>')}</td></tr>`)
            .join('')}</table>`,
      )
      .join('')
    const statements = ANNEX1_STATEMENTS.map((t, i) => `<li><b>${i + 1}) a.</b> ${esc(t)}</li>`).join('')
    const today = new Date().toLocaleDateString(APP_LOCALE)
    w.document
      .write(`<!DOCTYPE html><html lang="pl"><head><meta charset="utf-8"><title>${esc(ANNEX1_TITLE)} – ${esc(name)}</title>
<style>body{font-family:Arial,sans-serif;font-size:11pt;margin:24px;color:#111}h1{font-size:14pt}h2{font-size:12pt;margin-top:18px;border-bottom:1px solid #999}
table{border-collapse:collapse;width:100%}th,td{border:1px solid #bbb;padding:5px 7px;vertical-align:top;text-align:left}th{width:38%;background:#f4f4f4;font-weight:normal}
.note{font-size:9pt;color:#555;border:1px solid #ccc;padding:6px;margin:8px 0}ol{padding-left:0;list-style:none}li{margin:3px 0}.sign{margin-top:30px}</style></head><body>
<h1>${esc(ANNEX1_TITLE)}</h1>
<p>Cudzoziemiec: <b>${esc(name)}</b></p>
<div class="note">Kopia robocza do archiwum firmy. Urząd przyjmuje ten załącznik wyłącznie w MOS (mos.cudzoziemcy.gov.pl) z linku wysłanego przez cudzoziemca, podpisany profilem zaufanym, podpisem osobistym albo kwalifikowanym.</div>
${rows}
<h2>Oświadczenia podmiotu powierzającego pracę (zaznaczona odpowiedź „a”, sprawdź zgodność z prawdą)</h2><ol>${statements}</ol>
<p>Świadomy odpowiedzialności karnej z art. 233 Kodeksu karnego oświadczam, że dane zawarte w załączniku są prawdziwe.</p>
<p class="sign">Data: ${today}&nbsp;&nbsp;&nbsp;&nbsp;Podpisuje: ${esc(signer || '……………………………')}</p>
<script>window.onload=()=>window.print()</script></body></html>`)
    w.document.close()
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <FileText className="mr-1 h-4 w-4" /> Załącznik nr 1
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{ANNEX1_TITLE}</DialogTitle>
          <DialogDescription>
            {name}. Dane z firmy i z kartoteki osoby. Popraw, co trzeba – zmiany zapamiętamy dla tej osoby.
          </DialogDescription>
        </DialogHeader>

        <div className="rounded-md border border-sky-300 bg-sky-50 p-3 text-sm text-sky-950 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-100">
          <b>Jak złożyć:</b> od 27.04.2026 r. ten załącznik wypełnia się tylko w MOS. 1) Cudzoziemiec składa wniosek w
          MOS i podaje e-mail firmy. 2) Na ten e-mail przychodzi link (ważny 30 dni). 3) Otwórz link i przepisz poniższe
          dane przyciskami „Kopiuj” – w MOS nie da się zapisać formularza w połowie. 4) Podpisz profilem zaufanym,
          podpisem osobistym albo kwalifikowanym. 5) Poproś cudzoziemca o UPO wniosku. Papierowego ani PDF załącznika
          urząd nie przyjmie.{' '}
          <a href={MOS_URL} target="_blank" rel="noreferrer" className="inline-flex items-center underline">
            MOS <ExternalLink className="ml-0.5 h-3 w-3" />
          </a>
        </div>

        {sections.map(s => (
          <div key={s.id} className="space-y-3">
            <h3 className="font-semibold">{s.title}</h3>
            {s.fields.map(f => (
              <div key={f.key} className="space-y-1">
                <Label htmlFor={`a1-${f.key}`}>{f.label}</Label>
                <div className="flex items-start gap-2">
                  {f.multiline ? (
                    <Textarea
                      id={`a1-${f.key}`}
                      rows={8}
                      value={f.value}
                      onChange={e => setValue(f.key, e.target.value)}
                    />
                  ) : (
                    <Input id={`a1-${f.key}`} value={f.value} onChange={e => setValue(f.key, e.target.value)} />
                  )}
                  <Button
                    variant="outline"
                    size="icon"
                    title="Kopiuj"
                    disabled={!f.value}
                    onClick={() => copy(f.value)}
                  >
                    <Copy className="h-4 w-4" />
                  </Button>
                </div>
                {f.hint && <p className="text-xs text-muted-foreground">{f.hint}</p>}
              </div>
            ))}
          </div>
        ))}

        <div className="space-y-2">
          <h3 className="font-semibold">Oświadczenia (w MOS zaznacz „a” lub „b” zgodnie z prawdą)</h3>
          <ol className="list-decimal space-y-1 pl-5 text-sm">
            {ANNEX1_STATEMENTS.map(t => (
              <li key={t}>
                <b>a.</b> {t}
              </li>
            ))}
          </ol>
          <p className="text-xs text-muted-foreground">Pkt 1–6 zaznacza osoba fizyczna (JDG), pkt 7 – spółka.</p>
        </div>

        <div className="space-y-1">
          <Label htmlFor="a1-signer">Kto podpisuje (imię i nazwisko)</Label>
          <Input
            id="a1-signer"
            value={signer}
            placeholder="np. właściciel albo członek zarządu"
            onChange={e => {
              setSigner(e.target.value)
              save(sections, e.target.value)
            }}
          />
        </div>

        <div className="flex flex-wrap gap-2 pt-2">
          <Button onClick={() => copy(annex1PlainText(sections, name), 'Skopiowano wszystkie dane')}>
            <Copy className="mr-1 h-4 w-4" /> Kopiuj wszystko
          </Button>
          <Button variant="outline" onClick={print}>
            <Printer className="mr-1 h-4 w-4" /> Drukuj / zapisz PDF
          </Button>
          <Button variant="outline" asChild>
            <a href={MOS_URL} target="_blank" rel="noreferrer">
              <ExternalLink className="mr-1 h-4 w-4" /> Otwórz MOS
            </a>
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
