'use client'

import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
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

export function NimdaAddUserDialog({ a }: { a: NimdaAdmin }) {
  const { isAddUserDialogOpen, setIsAddUserDialogOpen, isSaving, newUser, setNewUser, handleAddUser } = a
  return (
    <Dialog open={isAddUserDialogOpen} onOpenChange={setIsAddUserDialogOpen}>
      <DialogContent className="bg-zinc-900 border-zinc-700 text-white">
        <DialogHeader>
          <DialogTitle className="text-white">Dodaj użytkownika</DialogTitle>
          <DialogDescription className="text-zinc-400">Utwórz nowego użytkownika w systemie</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="user-name" className="text-zinc-300">
              Imię i nazwisko *
            </Label>
            <Input
              id="user-name"
              value={newUser.name}
              onChange={e => setNewUser({ ...newUser, name: e.target.value })}
              placeholder="Олена Коваленко"
              className="bg-zinc-800 border-zinc-700 text-white placeholder:text-zinc-500"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="user-email" className="text-zinc-300">
              Email *
            </Label>
            <Input
              id="user-email"
              type="email"
              value={newUser.email}
              onChange={e => setNewUser({ ...newUser, email: e.target.value })}
              placeholder="jan@example.com"
              className="bg-zinc-800 border-zinc-700 text-white placeholder:text-zinc-500"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="user-role" className="text-zinc-300">
              Rola
            </Label>
            <Select value={newUser.role} onValueChange={v => setNewUser({ ...newUser, role: v })}>
              <SelectTrigger className="bg-zinc-800 border-zinc-700 text-white">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="bg-zinc-900 border-zinc-700">
                <SelectItem value="client" className="text-white hover:bg-zinc-800">
                  Klient
                </SelectItem>
                <SelectItem value="accountant" className="text-white hover:bg-zinc-800">
                  Księgowa
                </SelectItem>
                <SelectItem value="accountant_admin" className="text-white hover:bg-zinc-800">
                  Administrator biura
                </SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="user-phone" className="text-zinc-300">
              Telefon
            </Label>
            <Input
              id="user-phone"
              value={newUser.phone}
              onChange={e => setNewUser({ ...newUser, phone: e.target.value })}
              placeholder="+48 600 100 200"
              className="bg-zinc-800 border-zinc-700 text-white placeholder:text-zinc-500"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="user-password" className="text-zinc-300">
              Hasło (puste = losowe hasło tymczasowe)
            </Label>
            <Input
              id="user-password"
              type="password"
              value={newUser.password}
              onChange={e => setNewUser({ ...newUser, password: e.target.value })}
              placeholder="Zostaw puste – nadamy losowe"
              className="bg-zinc-800 border-zinc-700 text-white placeholder:text-zinc-500"
            />
          </div>
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => setIsAddUserDialogOpen(false)}
            className="border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700 hover:text-white"
          >
            Anuluj
          </Button>
          <Button onClick={handleAddUser} disabled={isSaving} className="bg-blue-600 hover:bg-blue-700 text-white">
            {isSaving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            Dodaj
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
