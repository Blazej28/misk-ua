'use client'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { RETYPE_KINDS } from '@/components/client-documents/documents-model'
import type { ClientDocuments } from './use-client-documents'

export function DocumentRetypeDialog({ a }: { a: ClientDocuments }) {
  const { retypeDoc, setRetypeDoc, retypeValue, setRetypeValue, patchRecord, getCategoryLabel } = a
  return (
    <Dialog open={!!retypeDoc} onOpenChange={open => !open && setRetypeDoc(null)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Zmień rodzaj dokumentu</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">{retypeDoc?.file_name}</p>
          <select
            aria-label="Rodzaj dokumentu"
            value={retypeValue}
            onChange={e => setRetypeValue(e.target.value)}
            className="h-9 w-full rounded-md border bg-background px-2 text-sm"
          >
            {RETYPE_KINDS.map(k => (
              <option key={k.value} value={k.value}>
                {k.label}
              </option>
            ))}
          </select>
          <p className="text-xs text-muted-foreground">
            Faktura kosztowa i paragon trafią do opisu w Faktury → Zakupy, faktura sprzedaży – jako szkic do Faktury →
            Sprzedaż.
          </p>
          <div className="flex gap-2">
            <Button
              className="flex-1"
              onClick={async () => {
                const d = retypeDoc
                if (!d?.record) return
                setRetypeDoc(null)
                await patchRecord(
                  d.record.id,
                  { document_type: retypeValue },
                  `Zmieniono rodzaj: ${getCategoryLabel(retypeValue)}`,
                )
              }}
            >
              Zapisz
            </Button>
            <Button variant="outline" className="flex-1" onClick={() => setRetypeDoc(null)}>
              Anuluj
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
