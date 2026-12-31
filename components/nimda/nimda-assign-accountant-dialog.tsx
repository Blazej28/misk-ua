'use client'

import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { type NimdaAdmin } from './use-nimda-admin'

export function NimdaAssignAccountantDialog({ a }: { a: NimdaAdmin }) {
  const {
    isAssignDialogOpen,
    setIsAssignDialogOpen,
    selectedCompany,
    selectedAccountantId,
    setSelectedAccountantId,
    isSaving,
    availableAccountants,
    handleAssignAccountant,
  } = a
  return (
    <Dialog open={isAssignDialogOpen} onOpenChange={setIsAssignDialogOpen}>
      <DialogContent className="bg-zinc-900 border-zinc-700 text-white">
        <DialogHeader>
          <DialogTitle className="text-white">Przypisz księgową</DialogTitle>
          <DialogDescription className="text-zinc-400">
            Wybierz księgową dla firmy: {selectedCompany?.name}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <Select value={selectedAccountantId} onValueChange={setSelectedAccountantId}>
            <SelectTrigger className="bg-zinc-800 border-zinc-700 text-white">
              <SelectValue placeholder="Wybierz księgową" />
            </SelectTrigger>
            <SelectContent className="bg-zinc-900 border-zinc-700">
              {availableAccountants.length === 0 ? (
                <div className="p-2 text-zinc-400 text-sm">Wszystkie księgowe są już przypisane</div>
              ) : (
                availableAccountants.map(accountant => (
                  <SelectItem key={accountant.id} value={accountant.id} className="text-white hover:bg-zinc-800">
                    {accountant.name} ({accountant.email})
                  </SelectItem>
                ))
              )}
            </SelectContent>
          </Select>

          {selectedCompany && selectedCompany.owners.length > 0 && (
            <p className="text-xs text-zinc-400">Właściciele firmy mogą być również przypisani jako księgowi.</p>
          )}
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => setIsAssignDialogOpen(false)}
            className="border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700 hover:text-white"
          >
            Anuluj
          </Button>
          <Button
            onClick={handleAssignAccountant}
            disabled={!selectedAccountantId || isSaving}
            className="bg-blue-600 hover:bg-blue-700 text-white"
          >
            {isSaving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            Przypisz
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
