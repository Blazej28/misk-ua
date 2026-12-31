'use client'

import { useRef, useState } from 'react'
import { FileSpreadsheet, Plus } from 'lucide-react'
import { toast } from 'sonner'
import type { MailingAct } from '@/components/mailing/mailing-app'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { readImportFile } from '@/lib/import/read-file'
import { rowsFromTable, rowsFromText, type ImportRow } from '@/lib/mailing/core'

/** Dodawanie adresów: Excel / CSV (kolumny rozpoznawane po nagłówkach) albo wklejone adresy ze wspólnym źródłem. */
export function MailingImport({ act, busy }: { act: MailingAct; busy: boolean }) {
  const file = useRef<HTMLInputElement>(null)
  const [text, setText] = useState('')
  const [source, setSource] = useState('')

  const add = async (rows: ImportRow[], skipped = 0) => {
    if (!rows.length) {
      toast.error('Nie znalazłem adresów e-mail')
      return false
    }
    const r = await act({ action: 'import', rows })
    if (!r) return false
    toast.success(
      [
        `Dodane: ${r.added}`,
        r.known ? `były już na liście: ${r.known}` : '',
        r.sentBefore ? `już do nich pisano: ${r.sentBefore}` : '',
        skipped ? `wiersze bez poprawnego adresu: ${skipped}` : '',
      ]
        .filter(Boolean)
        .join(', '),
    )
    if (r.blocked) toast.warning(`Zablokowane, nie wolno do nich pisać: ${r.blocked}`)
    if (r.consentWithoutProof)
      toast.warning(`Zgoda bez opisu, skąd jest: ${r.consentWithoutProof}. Te firmy najpierw dostaną pytanie o zgodę`)
    return true
  }
  const onFile = async (f: File | undefined) => {
    if (!f) return
    try {
      const r = await readImportFile(f)
      if (r.kind !== 'table') throw new Error('Wgraj plik Excel (.xlsx) albo CSV z adresami')
      const { rows, skipped } = rowsFromTable(r.rows)
      await add(rows, skipped)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      if (file.current) file.current.value = ''
    }
  }

  return (
    <Card data-tour="mailing-import">
      <CardHeader>
        <CardTitle className="text-base">Dodaj adresy</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-5 md:grid-cols-2">
        <div className="space-y-2">
          <input
            ref={file}
            type="file"
            accept=".xlsx,.csv"
            className="hidden"
            aria-label="Plik z adresami"
            onChange={e => void onFile(e.target.files?.[0])}
          />
          <Button variant="outline" disabled={busy} onClick={() => file.current?.click()}>
            <FileSpreadsheet className="mr-2 h-4 w-4" />
            Wgraj Excel lub CSV
          </Button>
          <p className="text-sm text-muted-foreground">
            MiSK sam znajdzie kolumny z adresem, nazwą firmy, miastem i źródłem kontaktu, np. „Strona”.
          </p>
        </div>
        <form
          className="space-y-2"
          onSubmit={async e => {
            e.preventDefault()
            if (await add(rowsFromText(text, source))) setText('')
          }}
        >
          <Label htmlFor="mailing-paste">Wklej adresy</Label>
          <Textarea
            id="mailing-paste"
            rows={2}
            value={text}
            onChange={e => setText(e.target.value)}
            placeholder="biuro@firma.pl, kontakt@innafirma.pl"
          />
          <Label htmlFor="mailing-source">Skąd masz te adresy?</Label>
          <div className="flex gap-2">
            <Input
              id="mailing-source"
              value={source}
              onChange={e => setSource(e.target.value)}
              placeholder="np. firma.pl"
            />
            <Button type="submit" disabled={busy || !text.trim() || !source.trim()}>
              <Plus className="mr-1 h-4 w-4" />
              Dodaj
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}
