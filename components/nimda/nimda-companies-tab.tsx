'use client'

import { Users, Plus, UserPlus, Search, ArrowUpDown, MoreHorizontal, Trash2, Pause, Play } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { TabsContent } from '@/components/ui/tabs'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { KsefXmlPanel } from '@/components/nimda/ksef-xml-panel'
import { NewAddressPushPanel } from '@/components/nimda/new-address-push-panel'
import { type NimdaAdmin } from './use-nimda-admin'

export function NimdaCompaniesTab({ a }: { a: NimdaAdmin }) {
  const {
    setTeamCompany,
    searchQuery,
    setSearchQuery,
    sortBy,
    setSortBy,
    filterStatus,
    setFilterStatus,
    setIsAssignDialogOpen,
    setIsManageDialogOpen,
    setIsAddCompanyDialogOpen,
    setSelectedCompany,
    filteredCompanies,
    companyStats,
    handleDeleteCompany,
    handleToggleSuspend,
  } = a
  return (
    <TabsContent value="companies" className="space-y-4">
      <NewAddressPushPanel />
      <KsefXmlPanel />
      {/* Filter Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card
          className={`cursor-pointer transition-all bg-zinc-900 border-zinc-800 hover:bg-zinc-800 ${filterStatus === 'all' ? 'ring-2 ring-blue-500' : ''}`}
          onClick={() => setFilterStatus('all')}
        >
          <CardContent className="pt-4 pb-4">
            <div className="text-center">
              <p className="text-2xl font-bold text-white">{companyStats.total}</p>
              <p className="text-sm text-zinc-400">Wszystkie</p>
            </div>
          </CardContent>
        </Card>

        <Card
          className={`cursor-pointer transition-all bg-zinc-900 border-zinc-800 hover:bg-zinc-800 ${filterStatus === 'problems' ? 'ring-2 ring-red-500' : ''}`}
          onClick={() => setFilterStatus('problems')}
        >
          <CardContent className="pt-4 pb-4">
            <div className="text-center">
              <p className="text-2xl font-bold text-red-400">{companyStats.withProblems}</p>
              <p className="text-sm text-zinc-400">Z problemami</p>
            </div>
          </CardContent>
        </Card>

        <Card
          className={`cursor-pointer transition-all bg-zinc-900 border-zinc-800 hover:bg-zinc-800 ${filterStatus === 'no-accountant' ? 'ring-2 ring-amber-500' : ''}`}
          onClick={() => setFilterStatus('no-accountant')}
        >
          <CardContent className="pt-4 pb-4">
            <div className="text-center">
              <p className="text-2xl font-bold text-amber-400">{companyStats.withoutAccountant}</p>
              <p className="text-sm text-zinc-400">Bez księgowej</p>
            </div>
          </CardContent>
        </Card>

        <Card
          className={`cursor-pointer transition-all bg-zinc-900 border-zinc-800 hover:bg-zinc-800 ${filterStatus === 'ok' ? 'ring-2 ring-emerald-500' : ''}`}
          onClick={() => setFilterStatus('ok')}
        >
          <CardContent className="pt-4 pb-4">
            <div className="text-center">
              <p className="text-2xl font-bold text-emerald-400">{companyStats.ok}</p>
              <p className="text-sm text-zinc-400">OK</p>
            </div>
          </CardContent>
        </Card>

        <Card
          className={`cursor-pointer transition-all bg-zinc-900 border-zinc-800 hover:bg-zinc-800 ${filterStatus === 'suspended' ? 'ring-2 ring-orange-500' : ''}`}
          onClick={() => setFilterStatus('suspended')}
        >
          <CardContent className="pt-4 pb-4">
            <div className="text-center">
              <p className="text-2xl font-bold text-orange-400">{companyStats.suspended}</p>
              <p className="text-sm text-zinc-400">Zawieszone</p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Search and Sort */}
      <div className="flex flex-col sm:flex-row gap-4">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
          <Input
            placeholder="Szukaj po nazwie lub NIP..."
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            className="pl-10 bg-zinc-900 border-zinc-700 text-white placeholder:text-zinc-500 focus:border-zinc-600"
          />
        </div>

        <Select value={sortBy} onValueChange={v => setSortBy(v as typeof sortBy)}>
          <SelectTrigger className="w-full sm:w-[200px] bg-zinc-900 border-zinc-700 text-white">
            <ArrowUpDown className="h-4 w-4 mr-2" />
            <SelectValue placeholder="Sortuj" />
          </SelectTrigger>
          <SelectContent className="bg-zinc-900 border-zinc-700">
            <SelectItem value="problems" className="text-white hover:bg-zinc-800">
              Problemy na górze
            </SelectItem>
            <SelectItem value="name" className="text-white hover:bg-zinc-800">
              Nazwa A-Z
            </SelectItem>
            <SelectItem value="newest" className="text-white hover:bg-zinc-800">
              Najnowsze
            </SelectItem>
            <SelectItem value="most-problems" className="text-white hover:bg-zinc-800">
              Najwięcej problemów
            </SelectItem>
          </SelectContent>
        </Select>

        <Button onClick={() => setIsAddCompanyDialogOpen(true)} className="bg-blue-600 hover:bg-blue-700 text-white">
          <Plus className="h-4 w-4 mr-2" />
          Dodaj firmę
        </Button>
      </div>

      {/* Companies Table */}
      <Card className="bg-zinc-900 border-zinc-800 overflow-hidden">
        <Table className="min-w-[640px] table-fixed">
          <TableHeader>
            <TableRow className="border-zinc-800 hover:bg-zinc-800/50">
              <TableHead className="w-[34%] text-zinc-400">Firma</TableHead>
              <TableHead className="w-[112px] text-zinc-400">NIP</TableHead>
              <TableHead className="w-[104px] text-zinc-400">Status</TableHead>
              <TableHead className="text-zinc-400">Księgowe</TableHead>
              <TableHead className="text-zinc-400">Właściciele</TableHead>
              <TableHead className="w-[64px] text-right text-zinc-400">Akcje</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredCompanies.map(company => (
              <TableRow key={company.id} className="border-zinc-800 hover:bg-zinc-800/50">
                <TableCell className="whitespace-normal">
                  <div className="min-w-0">
                    <p className="line-clamp-2 break-words font-medium leading-snug text-white" title={company.name}>
                      {company.name}
                    </p>
                    {company.problems.length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-1">
                        {company.problems.map((problem, idx) => (
                          <Badge
                            key={idx}
                            variant={problem.severity === 'critical' ? 'destructive' : 'secondary'}
                            className="text-xs"
                          >
                            {problem.label}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>
                </TableCell>
                <TableCell className="font-mono text-sm text-zinc-300">{company.nip || '-'}</TableCell>
                <TableCell>
                  <Badge
                    variant={
                      company.status === 'active'
                        ? 'default'
                        : company.status === 'suspended'
                          ? 'destructive'
                          : 'secondary'
                    }
                    className={
                      company.status === 'active'
                        ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30'
                        : company.status === 'suspended'
                          ? 'bg-orange-500/20 text-orange-400 border-orange-500/30'
                          : ''
                    }
                  >
                    {company.status === 'active'
                      ? 'Aktywna'
                      : company.status === 'suspended'
                        ? 'Zawieszona'
                        : 'Nieaktywna'}
                  </Badge>
                </TableCell>
                <TableCell className="whitespace-normal">
                  {company.accountants.length > 0 ? (
                    <div className="flex flex-wrap gap-1">
                      {company.accountants.map((acc, idx) => (
                        <Badge
                          key={idx}
                          variant="outline"
                          className="max-w-full border-zinc-700 text-zinc-300"
                          title={acc.name}
                        >
                          <span className="min-w-0 truncate">{acc.name}</span>
                        </Badge>
                      ))}
                    </div>
                  ) : (
                    <span className="text-amber-400 text-sm">Brak księgowej</span>
                  )}
                </TableCell>
                <TableCell className="whitespace-normal">
                  {company.owners.length > 0 ? (
                    <div className="flex flex-wrap gap-1">
                      {company.owners.map((owner, idx) => (
                        <Badge
                          key={idx}
                          variant="outline"
                          className="max-w-full border-zinc-700 text-zinc-300"
                          title={owner.name}
                        >
                          <span className="min-w-0 truncate">{owner.name}</span>
                        </Badge>
                      ))}
                    </div>
                  ) : (
                    <span className="text-red-400 text-sm">Brak właściciela</span>
                  )}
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
                      <DropdownMenuLabel className="text-zinc-400">Akcje</DropdownMenuLabel>
                      <DropdownMenuSeparator className="bg-zinc-700" />
                      <DropdownMenuItem
                        className="text-zinc-300 hover:bg-zinc-800 hover:text-white cursor-pointer"
                        onClick={() => setTeamCompany({ id: company.id, name: company.name })}
                      >
                        <Users className="h-4 w-4 mr-2" />
                        Użytkownicy i zaproszenia
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        className="text-zinc-300 hover:bg-zinc-800 hover:text-white cursor-pointer"
                        onClick={() => {
                          setSelectedCompany(company)
                          setIsAssignDialogOpen(true)
                        }}
                      >
                        <UserPlus className="h-4 w-4 mr-2" />
                        Przypisz księgową
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        className="text-zinc-300 hover:bg-zinc-800 hover:text-white cursor-pointer"
                        onClick={() => {
                          setSelectedCompany(company)
                          setIsManageDialogOpen(true)
                        }}
                      >
                        <Users className="h-4 w-4 mr-2" />
                        Zarządzaj użytkownikami
                      </DropdownMenuItem>
                      <DropdownMenuSeparator className="bg-zinc-700" />
                      <DropdownMenuItem
                        className={
                          company.status === 'suspended'
                            ? 'text-emerald-400 hover:bg-emerald-500/20 hover:text-emerald-300 cursor-pointer'
                            : 'text-orange-400 hover:bg-orange-500/20 hover:text-orange-300 cursor-pointer'
                        }
                        onClick={() => handleToggleSuspend(company.id, company.status, company.name)}
                      >
                        {company.status === 'suspended' ? (
                          <>
                            <Play className="h-4 w-4 mr-2" />
                            Odwieś firmę
                          </>
                        ) : (
                          <>
                            <Pause className="h-4 w-4 mr-2" />
                            Zawieś firmę
                          </>
                        )}
                      </DropdownMenuItem>
                      <DropdownMenuSeparator className="bg-zinc-700" />
                      <DropdownMenuItem
                        className="text-red-400 hover:bg-red-500/20 hover:text-red-300 cursor-pointer"
                        onClick={() => handleDeleteCompany(company.id, company.name)}
                      >
                        <Trash2 className="h-4 w-4 mr-2" />
                        Usuń firmę
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableCell>
              </TableRow>
            ))}

            {filteredCompanies.length === 0 && (
              <TableRow>
                <TableCell colSpan={6} className="text-center py-8 text-zinc-400">
                  Brak firm spełniających kryteria
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </Card>
    </TabsContent>
  )
}
