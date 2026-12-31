'use client'

import { APP_LOCALE } from '@/lib/country'
import { Plus, MoreHorizontal, Trash2, Edit, ShieldOff } from 'lucide-react'
import { Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { TabsContent } from '@/components/ui/tabs'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { USER_ROLE_LABELS } from '@/lib/types'
import { type NimdaAdmin, companyRolesLabel } from './use-nimda-admin'

export function NimdaUsersTab({ a }: { a: NimdaAdmin }) {
  const { users, setIsAddUserDialogOpen, handleDeleteUser, handleDisable2fa } = a
  return (
    <TabsContent value="users" className="space-y-4">
      <div className="flex justify-between items-center">
        <h2 className="text-xl font-semibold text-white">Wszyscy użytkownicy ({users.length})</h2>
        <Button onClick={() => setIsAddUserDialogOpen(true)} className="bg-blue-600 hover:bg-blue-700 text-white">
          <Plus className="h-4 w-4 mr-2" />
          Dodaj użytkownika
        </Button>
      </div>

      <Card className="bg-zinc-900 border-zinc-800 overflow-hidden">
        <Table className="min-w-[760px]">
          <TableHeader>
            <TableRow className="border-zinc-800 hover:bg-zinc-800/50">
              <TableHead className="text-zinc-400">Nazwa</TableHead>
              <TableHead className="text-zinc-400">Email</TableHead>
              <TableHead className="text-zinc-400">Rola</TableHead>
              <TableHead className="text-zinc-400">Telefon</TableHead>
              <TableHead className="text-zinc-400">Data utworzenia</TableHead>
              <TableHead className="text-right text-zinc-400">Akcje</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {users.map(user => (
              <TableRow key={user.id} className="border-zinc-800 hover:bg-zinc-800/50">
                <TableCell className="font-medium text-white">{user.name}</TableCell>
                <TableCell className="text-zinc-300">{user.email}</TableCell>
                <TableCell>
                  <Badge
                    variant={
                      user.role === 'super_admin'
                        ? 'destructive'
                        : user.role === 'accountant' || user.role === 'accountant_admin'
                          ? 'default'
                          : 'secondary'
                    }
                    className={
                      user.role === 'super_admin'
                        ? 'bg-red-500/20 text-red-400 border-red-500/30'
                        : user.role === 'accountant' || user.role === 'accountant_admin'
                          ? 'bg-purple-500/20 text-purple-400 border-purple-500/30'
                          : 'bg-zinc-700 text-zinc-300'
                    }
                  >
                    {companyRolesLabel(user) ??
                      (USER_ROLE_LABELS[user.role as keyof typeof USER_ROLE_LABELS] || user.role)}
                  </Badge>
                </TableCell>
                <TableCell className="text-zinc-300">{user.phone || '-'}</TableCell>
                <TableCell className="text-zinc-300">
                  {new Date(user.created_at).toLocaleDateString(APP_LOCALE)}
                </TableCell>
                <TableCell className="text-right">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        aria-label="Więcej opcji"
                        variant="ghost"
                        size="icon"
                        className="text-zinc-400 hover:text-white hover:bg-zinc-800"
                      >
                        <MoreHorizontal className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="bg-zinc-900 border-zinc-700">
                      <DropdownMenuItem className="text-zinc-300 hover:bg-zinc-800 hover:text-white cursor-pointer">
                        <Edit className="h-4 w-4 mr-2" />
                        Edytuj
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        className="text-zinc-300 hover:bg-zinc-800 hover:text-white cursor-pointer"
                        onClick={() => handleDisable2fa(user.id, user.name)}
                      >
                        <ShieldOff className="h-4 w-4 mr-2" />
                        Wyłącz 2FA
                      </DropdownMenuItem>
                      <DropdownMenuSeparator className="bg-zinc-700" />
                      <DropdownMenuItem
                        className="text-red-400 hover:bg-red-500/20 hover:text-red-300 cursor-pointer"
                        onClick={() => handleDeleteUser(user.id, user.name)}
                      >
                        <Trash2 className="h-4 w-4 mr-2" />
                        Usuń
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </TabsContent>
  )
}
