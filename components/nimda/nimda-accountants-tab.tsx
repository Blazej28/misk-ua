'use client'

import { Building2 } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { TabsContent } from '@/components/ui/tabs'
import { USER_ROLE_LABELS } from '@/lib/types'
import { type NimdaAdmin } from './use-nimda-admin'

export function NimdaAccountantsTab({ a }: { a: NimdaAdmin }) {
  const { companies, accountants } = a
  return (
    <TabsContent value="accountants" className="space-y-4">
      <h2 className="text-xl font-semibold text-white">Księgowe ({accountants.length})</h2>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {accountants.map(accountant => {
          const clientCount = companies.filter(c => c.accountants.some(a => a.id === accountant.id)).length

          return (
            <Card key={accountant.id} className="bg-zinc-900 border-zinc-800">
              <CardHeader className="pb-2">
                <CardTitle className="text-lg text-white">{accountant.name}</CardTitle>
                <CardDescription className="text-zinc-400">{accountant.email}</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Building2 className="h-4 w-4 text-zinc-400" />
                    <span className="text-sm text-zinc-300">{clientCount} firm</span>
                  </div>
                  <Badge
                    variant={
                      accountant.role === 'super_admin'
                        ? 'destructive'
                        : accountant.role === 'accountant_admin'
                          ? 'default'
                          : 'secondary'
                    }
                    className={
                      accountant.role === 'super_admin'
                        ? 'bg-red-500/20 text-red-400 border-red-500/30'
                        : accountant.role === 'accountant_admin'
                          ? 'bg-purple-500/20 text-purple-400 border-purple-500/30'
                          : 'bg-zinc-700 text-zinc-300'
                    }
                  >
                    {USER_ROLE_LABELS[
                      (['super_admin', 'accountant_admin'].includes(accountant.role)
                        ? accountant.role
                        : 'accountant') as keyof typeof USER_ROLE_LABELS
                    ] || accountant.role}
                  </Badge>
                </div>
              </CardContent>
            </Card>
          )
        })}
      </div>
    </TabsContent>
  )
}
