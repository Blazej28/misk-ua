'use client'

import { APP_LOCALE } from '@/lib/country'
import { useState, useEffect, useCallback } from 'react'
import Link from 'next/link'
import {
  ArrowLeft,
  Brain,
  TrendingUp,
  TrendingDown,
  Minus,
  MessageSquare,
  Bot,
  User,
  CheckCircle,
  AlertTriangle,
  Clock,
  Search,
  Filter,
  BarChart3,
  LineChart,
  Settings,
  AlertCircle,
  Plus,
  Sparkles,
  ChevronRight,
  RefreshCw,
  Loader2,
  HelpCircle,
  Lightbulb,
  Play,
  Zap,
  ThumbsUp,
  ThumbsDown,
  Send,
} from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Progress } from '@/components/ui/progress'
import { toast } from 'sonner'
import type { AIIntentPattern, AIPhraseStats, AISettings } from '@/lib/types'
import type { MiskaDashboardStats, MiskaFrequentQuestion, MiskaResponseToImprove } from '@/lib/si-msk/analytics'

type DateRange = 'today' | '7days' | '30days' | '90days' | 'all'

export default function AIAnalyticsPage() {
  const [activeTab, setActiveTab] = useState('overview')
  const [isLoading, setIsLoading] = useState(true)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [isMock, setIsMock] = useState(false)

  // Filters
  const [dateRange, setDateRange] = useState<DateRange>('30days')
  const [companyFilter, setCompanyFilter] = useState<string>('')

  // Data
  const [stats, setStats] = useState<MiskaDashboardStats | null>(null)
  const [frequentQuestions, setFrequentQuestions] = useState<MiskaFrequentQuestion[]>([])
  const [phraseStats, setPhraseStats] = useState<Partial<AIPhraseStats>[]>([])
  const [intentPatterns, setIntentPatterns] = useState<Partial<AIIntentPattern>[]>([])
  const [responsesToImprove, setResponsesToImprove] = useState<MiskaResponseToImprove[]>([])
  const [conversations, setConversations] = useState<MiskaResponseToImprove[]>([])
  const [conversationQuery, setConversationQuery] = useState('')
  const [showReviewed, setShowReviewed] = useState(false)
  const [reviewingId, setReviewingId] = useState<string | null>(null)
  const [settings, setSettings] = useState<AISettings[]>([])

  // Settings state
  const [confidenceThreshold, setConfidenceThreshold] = useState(70)
  const [autoReplyEnabled, setAutoReplyEnabled] = useState(true)
  const [isSavingSettings, setIsSavingSettings] = useState(false)

  // Test pattern state
  const [testMessage, setTestMessage] = useState('')
  const [testResult, setTestResult] = useState<{
    originalMessage: string
    normalizedMessage: string
    hardRuleMatched: boolean
    hardRuleIntent: string | null
    intentKey: string
    intentName: string
    confidence: number
    matchedKeywords: string[]
    matchedPhrases: string[]
    actionKey: string
    priority: number
    minConfidence: number
    answerTemplate: string
    wouldAutoSend: boolean
    wouldEscalateToAccountant: boolean
    confidenceThreshold: number
    sampleResponse: string
    patternUsageCount: number
    patternAvgConfidence: number
    patternSuccessRate: number
  } | null>(null)
  const [isTestingPattern, setIsTestingPattern] = useState(false)

  // Fetch data
  const fetchData = useCallback(
    async (showLoading = true) => {
      if (showLoading) setIsLoading(true)
      else setIsRefreshing(true)

      try {
        // Fetch all data in parallel
        const r = `dateRange=${dateRange}`
        const get = (q: string) =>
          fetch(`/api/ai-stats?${q}`, { cache: 'no-store' })
            .then(res => res.json())
            .catch(() => ({}))
        const [statsData, questionsData, phrasesData, intentsData, improvementsData, settingsData, conversationsData] =
          await Promise.all([
            get(`type=dashboard-stats&${r}`),
            get(`type=frequent-questions&limit=50&${r}`),
            get(`type=phrase-stats&limit=50&${r}`),
            get(`type=intent-patterns&${r}`),
            get(`type=responses-to-improve&limit=100&${r}${showReviewed ? '&reviewed=1' : ''}`),
            get('type=settings'),
            get(`type=conversations&limit=300&${r}`),
          ])
        if (statsData.error) toast.error(statsData.error)
        if (conversationsData.conversations) setConversations(conversationsData.conversations)

        if (statsData.success) {
          setStats(statsData.stats)
          setIsMock(statsData.isMock || false)
        }
        if (questionsData.success) setFrequentQuestions(questionsData.questions || [])
        if (phrasesData.success) setPhraseStats(phrasesData.phrases || [])
        if (intentsData.success) setIntentPatterns(intentsData.patterns || [])
        if (improvementsData.success) setResponsesToImprove(improvementsData.responses || [])
        if (settingsData.success) {
          setSettings(settingsData.settings || [])
          // Set initial values from settings
          const threshold = settingsData.settings?.find(
            (s: AISettings) => s.key === 'ai_auto_reply_confidence_threshold',
          )
          const autoReply = settingsData.settings?.find((s: AISettings) => s.key === 'ai_enable_auto_reply')
          if (threshold) setConfidenceThreshold(parseInt(threshold.value) || 70)
          if (autoReply) setAutoReplyEnabled(autoReply.value === 'true')
        }
      } catch (error) {
        console.error('Error fetching AI stats:', error)
        toast.error('Błąd pobierania danych')
      } finally {
        setIsLoading(false)
        setIsRefreshing(false)
      }
    },
    [dateRange, showReviewed],
  )

  useEffect(() => {
    fetchData()
  }, [fetchData])

  const markReviewed = async (id: string, reviewed: boolean) => {
    setReviewingId(id)
    try {
      const res = await fetch('/api/ai-stats', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'mark-reviewed', id, reviewed }),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok || !d.success) throw new Error(d.error || 'Nie udało się zapisać')
      toast.success(reviewed ? 'Oznaczono jako sprawdzone' : 'Przywrócono do poprawy')
      fetchData(false)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setReviewingId(null)
    }
  }

  const intentName = (key?: string) => {
    if (!key) return 'nierozpoznana'
    if (key === 'unknown_intent') return 'Nierozpoznana'
    return intentPatterns.find(p => p.intent_key === key)?.name || key
  }

  // Save settings
  const handleSaveSettings = async () => {
    setIsSavingSettings(true)
    try {
      await Promise.all([
        fetch('/api/ai-stats', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'update-setting',
            key: 'ai_auto_reply_confidence_threshold',
            value: String(confidenceThreshold),
          }),
        }),
        fetch('/api/ai-stats', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'update-setting',
            key: 'ai_enable_auto_reply',
            value: String(autoReplyEnabled),
          }),
        }),
      ])

      toast.success('Ustawienia zapisane')
    } catch (error) {
      toast.error('Błąd zapisywania ustawień')
    } finally {
      setIsSavingSettings(false)
    }
  }

  // Test pattern
  const handleTestPattern = async () => {
    if (!testMessage.trim()) {
      toast.error('Wpisz wiadomość do przetestowania')
      return
    }

    setIsTestingPattern(true)
    setTestResult(null)

    try {
      const res = await fetch('/api/ai-stats/test-pattern', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: testMessage }),
      })

      const data = await res.json()

      if (data.success) {
        setTestResult(data.result)
      } else {
        toast.error(data.error || 'Błąd testowania wzorca')
      }
    } catch (error) {
      toast.error('Błąd połączenia z API')
    } finally {
      setIsTestingPattern(false)
    }
  }

  // Stats cards
  const renderStatsCards = () => {
    if (!stats) return null

    return (
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
        <Card className="bg-zinc-900 border-zinc-800">
          <CardContent className="p-4">
            <div className="flex items-center gap-2 text-zinc-400 text-sm">
              <MessageSquare className="h-4 w-4" />
              Pytania do MiSKi
            </div>
            <p className="text-2xl font-bold text-white mt-1">{stats.totalMessages.toLocaleString(APP_LOCALE)}</p>
            <p className="text-xs text-zinc-400 mt-1">
              {stats.uniqueUsers} os. · {stats.uniqueCompanies} firm
            </p>
          </CardContent>
        </Card>
        <Card className="bg-zinc-900 border-zinc-800">
          <CardContent className="p-4">
            <div className="flex items-center gap-2 text-zinc-400 text-sm">
              <Bot className="h-4 w-4" />
              Odpowiedzi MiSKi
            </div>
            <p className="text-2xl font-bold text-white mt-1">{stats.aiResponses.toLocaleString(APP_LOCALE)}</p>
            <p className="text-xs text-zinc-400 mt-1">{stats.errorCount} błędów technicznych</p>
          </CardContent>
        </Card>
        <Card className="bg-zinc-900 border-zinc-800">
          <CardContent className="p-4">
            <div className="flex items-center gap-2 text-zinc-400 text-sm">
              <ThumbsDown className="h-4 w-4" />
              Oznaczone jako błędne
            </div>
            <p className="text-2xl font-bold text-red-500 mt-1">{stats.wrongCount}</p>
            <p className="text-xs text-zinc-400 mt-1">
              {stats.commentedCount} z komentarzem · {stats.goodCount} 👍
            </p>
          </CardContent>
        </Card>
        <Card className="bg-zinc-900 border-zinc-800">
          <CardContent className="p-4">
            <div className="flex items-center gap-2 text-zinc-400 text-sm">
              <CheckCircle className="h-4 w-4" />
              Skuteczność MiSKi
            </div>
            <p className="text-2xl font-bold text-emerald-700 dark:text-emerald-400 mt-1">{stats.aiSuccessRate}%</p>
            <p className="text-xs text-zinc-400 mt-1">bez 👎 i bez automatycznych zgłoszeń</p>
          </CardContent>
        </Card>
        <Card className="bg-zinc-900 border-zinc-800">
          <CardContent className="p-4">
            <div className="flex items-center gap-2 text-zinc-400 text-sm">
              <BarChart3 className="h-4 w-4" />
              Śr. pewność intencji
            </div>
            <p className="text-2xl font-bold text-blue-500 mt-1">{stats.avgConfidence}%</p>
            <p className="text-xs text-zinc-400 mt-1">dopasowanie do wzorców FAQ</p>
          </CardContent>
        </Card>
      </div>
    )
  }

  // Secondary stats
  const renderSecondaryStats = () => {
    if (!stats) return null

    return (
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card className="bg-zinc-900/50 border-zinc-800">
          <CardContent className="p-4">
            <div className="flex items-center gap-2 text-zinc-400 text-sm">
              <Clock className="h-4 w-4" />
              Do poprawy (niesprawdzone)
            </div>
            <p className="text-xl font-bold text-amber-700 dark:text-amber-400 mt-1">{stats.openIssues}</p>
          </CardContent>
        </Card>
        <Card className="bg-zinc-900/50 border-zinc-800">
          <CardContent className="p-4">
            <div className="flex items-center gap-2 text-zinc-400 text-sm">
              <Sparkles className="h-4 w-4" />
              Top intencja
            </div>
            <p className="text-sm font-medium text-white truncate mt-1">{intentName(stats.topIntent)}</p>
          </CardContent>
        </Card>
        <Card className="bg-zinc-900/50 border-zinc-800">
          <CardContent className="p-4">
            <div className="flex items-center gap-2 text-zinc-400 text-sm">
              <AlertTriangle className="h-4 w-4" />
              Nierozpoznane intencje
            </div>
            <p className="text-xl font-bold text-red-500 mt-1">{stats.unknownIntentCount}</p>
          </CardContent>
        </Card>
        <Card className="bg-zinc-900/50 border-zinc-800">
          <CardContent className="p-4">
            <div className="flex items-center gap-2 text-zinc-400 text-sm">
              <User className="h-4 w-4" />
              Odesłane do księgowej
            </div>
            <p className="text-xl font-bold text-blue-500 mt-1">{stats.referredCount}</p>
          </CardContent>
        </Card>
      </div>
    )
  }

  // Overview tab content
  const renderOverviewTab = () => (
    <div className="space-y-6">
      {renderStatsCards()}
      {renderSecondaryStats()}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Top intents */}
        <Card className="bg-zinc-900 border-zinc-800">
          <CardHeader>
            <CardTitle className="text-white flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-purple-500" />
              Najczęstsze intencje
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {intentPatterns
                .filter(p => p.intent_key !== 'unknown_intent')
                .slice(0, 5)
                .map((pattern, i) => (
                  <div key={pattern.intent_key || i} className="flex items-center gap-3">
                    <div className="flex-1">
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-sm text-white">{pattern.name}</span>
                        <span className="text-xs text-zinc-400">{pattern.usage_count} użyć</span>
                      </div>
                      <Progress
                        value={stats?.totalMessages ? ((pattern.usage_count || 0) / stats.totalMessages) * 100 : 0}
                        className="h-1.5"
                      />
                    </div>
                    <Badge
                      variant={pattern.success_rate && pattern.success_rate > 80 ? 'default' : 'secondary'}
                      className="text-xs"
                    >
                      {pattern.success_rate?.toFixed(0)}%
                    </Badge>
                  </div>
                ))}
            </div>
          </CardContent>
        </Card>

        {/* Recent questions needing attention */}
        <Card className="bg-zinc-900 border-zinc-800">
          <CardHeader>
            <CardTitle className="text-white flex items-center gap-2">
              <AlertCircle className="h-5 w-5 text-amber-700 dark:text-amber-400" />
              Wymaga uwagi
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {responsesToImprove.length === 0 && (
                <p className="text-sm text-zinc-400">
                  Brak zgłoszeń. Gdy ktoś oznaczy odpowiedź MiSKi jako błędną, pojawi się tutaj.
                </p>
              )}
              {responsesToImprove.slice(0, 5).map((response, i) => (
                <button
                  type="button"
                  key={response.id || i}
                  onClick={() => setActiveTab('improvements')}
                  className="block w-full text-left p-3 bg-zinc-800/50 rounded-lg hover:bg-zinc-800"
                >
                  <p className="text-sm text-white line-clamp-1">{response.customerMessage}</p>
                  {response.userComment && (
                    <p className="text-xs text-amber-400 line-clamp-1 mt-1">„{response.userComment}”</p>
                  )}
                  <div className="flex flex-wrap items-center gap-2 mt-2">
                    {response.accountantFeedback && (
                      <Badge variant={response.rating === -1 ? 'destructive' : 'secondary'} className="text-xs">
                        {response.accountantFeedback}
                      </Badge>
                    )}
                    <span className="text-xs text-zinc-400">
                      {response.userName}
                      {response.companyName ? ` · ${response.companyName}` : ''}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )

  // Frequent questions tab
  const renderQuestionsTab = () => (
    <Card className="bg-zinc-900 border-zinc-800">
      <CardHeader>
        <CardTitle className="text-white">Najczęstsze pytania do MiSKi</CardTitle>
        <CardDescription className="text-zinc-400">
          Te same pytania zgrupowane razem; kto pytał, ile odpowiedzi oznaczono jako błędne
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow className="border-zinc-800 hover:bg-transparent">
              <TableHead className="text-zinc-400">Pytanie / Fraza</TableHead>
              <TableHead className="text-zinc-400 text-right">Wystąpienia</TableHead>
              <TableHead className="text-zinc-400">Intencja</TableHead>
              <TableHead className="text-zinc-400 text-right">Śr. pewność</TableHead>
              <TableHead className="text-zinc-400 text-right">Odp.</TableHead>
              <TableHead className="text-zinc-400 text-right">Do księgowej</TableHead>
              <TableHead className="text-zinc-400 text-right">Błędne</TableHead>
              <TableHead className="text-zinc-400">Kto pytał</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {frequentQuestions.length === 0 && (
              <TableRow className="border-zinc-800">
                <TableCell colSpan={8} className="text-center text-zinc-400">
                  Brak pytań w wybranym okresie
                </TableCell>
              </TableRow>
            )}
            {frequentQuestions.map((q, i) => (
              <TableRow key={i} className="border-zinc-800 hover:bg-zinc-800/50">
                <TableCell className="text-white font-medium max-w-[300px] truncate" title={q.question}>
                  {q.question}
                </TableCell>
                <TableCell className="text-right text-white">{q.count}</TableCell>
                <TableCell>
                  <Badge variant="outline" className="text-xs">
                    {intentName(q.relatedIntent)}
                  </Badge>
                </TableCell>
                <TableCell className="text-right">
                  <span
                    className={
                      q.avgConfidence >= 70
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : q.avgConfidence >= 50
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-red-500'
                    }
                  >
                    {q.avgConfidence.toFixed(0)}%
                  </span>
                </TableCell>
                <TableCell className="text-right text-emerald-700 dark:text-emerald-400">{q.autoSentCount}</TableCell>
                <TableCell className="text-right text-blue-500">{q.accountantRequiredCount}</TableCell>
                <TableCell className="text-right text-red-500">{q.wrongCount}</TableCell>
                <TableCell className="text-xs text-zinc-400 max-w-[220px] truncate" title={q.askers.join(', ')}>
                  {q.askers.join(', ')}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )

  // Phrases tab
  const renderPhrasesTab = () => (
    <Card className="bg-zinc-900 border-zinc-800">
      <CardHeader>
        <CardTitle className="text-white">Najczęstsze słowa i zwroty</CardTitle>
        <CardDescription className="text-zinc-400">Analiza słów kluczowych w wiadomościach klientów</CardDescription>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow className="border-zinc-800 hover:bg-transparent">
              <TableHead className="text-zinc-400">Słowo / Zwrot</TableHead>
              <TableHead className="text-zinc-400 text-right">Użycia</TableHead>
              <TableHead className="text-zinc-400 text-right">Firm</TableHead>
              <TableHead className="text-zinc-400 text-right">Użytkowników</TableHead>
              <TableHead className="text-zinc-400">Intencje</TableHead>
              <TableHead className="text-zinc-400">Trend</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {phraseStats.map((p, i) => (
              <TableRow key={i} className="border-zinc-800 hover:bg-zinc-800/50">
                <TableCell className="text-white font-medium">{p.phrase}</TableCell>
                <TableCell className="text-right text-white">{p.count}</TableCell>
                <TableCell className="text-right text-zinc-400">{p.company_count}</TableCell>
                <TableCell className="text-right text-zinc-400">{p.user_count}</TableCell>
                <TableCell>
                  <div className="flex flex-wrap gap-1">
                    {((p.related_intents as string[]) || []).slice(0, 2).map((intent, j) => (
                      <Badge key={j} variant="outline" className="text-xs">
                        {intent}
                      </Badge>
                    ))}
                  </div>
                </TableCell>
                <TableCell>
                  <div className="flex items-center gap-1">
                    {p.trend === 'rising' && <TrendingUp className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />}
                    {p.trend === 'falling' && <TrendingDown className="h-4 w-4 text-red-500" />}
                    {p.trend === 'stable' && <Minus className="h-4 w-4 text-zinc-400" />}
                    <span
                      className={`text-xs ${
                        p.trend === 'rising'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : p.trend === 'falling'
                            ? 'text-red-500'
                            : 'text-zinc-400'
                      }`}
                    >
                      {p.trend === 'rising' ? 'Rośnie' : p.trend === 'falling' ? 'Spada' : 'Stabilne'}
                    </span>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )

  // Intents tab
  const renderIntentsTab = () => (
    <Card className="bg-zinc-900 border-zinc-800">
      <CardHeader className="flex flex-row items-center justify-between">
        <div>
          <CardTitle className="text-white">Intencje AI</CardTitle>
          <CardDescription className="text-zinc-400">Zarządzaj wzorcami rozpoznawania intencji</CardDescription>
        </div>
        <Button asChild>
          <Link href="/nimda/faq-patterns">
            Zarządzaj wzorcami
            <ChevronRight className="h-4 w-4 ml-2" />
          </Link>
        </Button>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow className="border-zinc-800 hover:bg-transparent">
              <TableHead className="text-zinc-400">Intencja</TableHead>
              <TableHead className="text-zinc-400">Priorytet</TableHead>
              <TableHead className="text-zinc-400 text-right">Użycia</TableHead>
              <TableHead className="text-zinc-400 text-right">Śr. pewność</TableHead>
              <TableHead className="text-zinc-400 text-right">Skuteczność</TableHead>
              <TableHead className="text-zinc-400 text-right">Błędy</TableHead>
              <TableHead className="text-zinc-400">Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {intentPatterns.map((pattern, i) => (
              <TableRow key={pattern.intent_key || i} className="border-zinc-800 hover:bg-zinc-800/50">
                <TableCell>
                  <div>
                    <p className="text-white font-medium">{pattern.name}</p>
                    <p className="text-xs text-zinc-400">{pattern.intent_key}</p>
                  </div>
                </TableCell>
                <TableCell>
                  <Badge variant="outline">{pattern.priority}</Badge>
                </TableCell>
                <TableCell className="text-right text-white">{pattern.usage_count?.toLocaleString()}</TableCell>
                <TableCell className="text-right">
                  <span
                    className={
                      pattern.avg_confidence && pattern.avg_confidence >= 70
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }
                  >
                    {pattern.avg_confidence?.toFixed(1)}%
                  </span>
                </TableCell>
                <TableCell className="text-right">
                  <span
                    className={
                      pattern.success_rate && pattern.success_rate >= 80
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : pattern.success_rate && pattern.success_rate >= 60
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-red-500'
                    }
                  >
                    {pattern.success_rate?.toFixed(1)}%
                  </span>
                </TableCell>
                <TableCell className="text-right text-red-500">{pattern.wrong_classification_count}</TableCell>
                <TableCell>
                  <Badge variant={pattern.is_active ? 'default' : 'secondary'}>
                    {pattern.is_active ? 'Aktywna' : 'Nieaktywna'}
                  </Badge>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )

  // Effectiveness tab
  const renderEffectivenessTab = () => {
    if (!stats) return null

    const total = stats.totalMessages
    const pct = (n: number) => (total > 0 ? (n / total) * 100 : 0)
    const automationRate = pct(stats.aiResponses)
    const correctionRate = pct(stats.wrongCount)
    const unknownRate = stats.totalMessages > 0 ? (stats.unknownIntentCount / stats.totalMessages) * 100 : 0

    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <Card className="bg-zinc-900 border-zinc-800">
            <CardContent className="p-6">
              <div className="text-center">
                <p className="text-zinc-400 text-sm mb-2">Skuteczność AI</p>
                <p className="text-4xl font-bold text-emerald-700 dark:text-emerald-400">
                  {stats.aiSuccessRate.toFixed(1)}%
                </p>
                <p className="text-xs text-zinc-400 mt-2">Odpowiedzi bez 👎 i bez automatycznego zgłoszenia</p>
              </div>
            </CardContent>
          </Card>

          <Card className="bg-zinc-900 border-zinc-800">
            <CardContent className="p-6">
              <div className="text-center">
                <p className="text-zinc-400 text-sm mb-2">Odpowiedziano</p>
                <p className="text-4xl font-bold text-blue-500">{automationRate.toFixed(1)}%</p>
                <p className="text-xs text-zinc-400 mt-2">Pytania, na które MiSKa odpowiedziała</p>
              </div>
            </CardContent>
          </Card>

          <Card className="bg-zinc-900 border-zinc-800">
            <CardContent className="p-6">
              <div className="text-center">
                <p className="text-zinc-400 text-sm mb-2">Oznaczone jako błędne</p>
                <p className="text-4xl font-bold text-amber-700 dark:text-amber-400">{correctionRate.toFixed(1)}%</p>
                <p className="text-xs text-zinc-400 mt-2">Łapka w dół od użytkownika</p>
              </div>
            </CardContent>
          </Card>

          <Card className="bg-zinc-900 border-zinc-800">
            <CardContent className="p-6">
              <div className="text-center">
                <p className="text-zinc-400 text-sm mb-2">Nierozpoznane</p>
                <p className="text-4xl font-bold text-red-500">{unknownRate.toFixed(1)}%</p>
                <p className="text-xs text-zinc-400 mt-2">Wiadomości bez rozpoznanej intencji</p>
              </div>
            </CardContent>
          </Card>
        </div>

        <Card className="bg-zinc-900 border-zinc-800">
          <CardHeader>
            <CardTitle className="text-white">Rozkład odpowiedzi</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {[
                ['Ocenione 👍', stats.goodCount],
                ['Oznaczone jako błędne 👎', stats.wrongCount],
                ['Z komentarzem użytkownika', stats.commentedCount],
                ['Odesłane do księgowej (MiSKa nie wiedziała)', stats.referredCount],
                ['Zgłoszenia automatyczne (brak danych, błąd)', stats.flaggedCount],
                ['Do poprawy, niesprawdzone', stats.openIssues],
              ].map(([label, n]) => (
                <div key={label as string}>
                  <div className="flex justify-between mb-1">
                    <span className="text-sm text-zinc-400">{label}</span>
                    <span className="text-sm text-white">{n}</span>
                  </div>
                  <Progress value={pct(n as number)} className="h-2" />
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
    )
  }

  // Answer card (do poprawy + rozmowy)
  const renderAnswerCard = (response: MiskaResponseToImprove, withReview: boolean) => (
    <div key={response.id} className="p-4 bg-zinc-800/50 rounded-lg border border-zinc-800">
      <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <span className="text-sm font-medium text-white">{response.userName}</span>
            {response.userEmail && <span className="text-xs text-zinc-400">{response.userEmail}</span>}
            {response.companyName && (
              <Badge variant="outline" className="text-xs">
                {response.companyName}
              </Badge>
            )}
            <span className="text-xs text-zinc-400">
              {new Date(response.date).toLocaleString(APP_LOCALE, { dateStyle: 'short', timeStyle: 'short' })}
            </span>
          </div>

          <p className="text-white mb-2 whitespace-pre-wrap break-words">{response.customerMessage}</p>

          <details className="p-2 bg-zinc-900 rounded">
            <summary className="text-xs text-zinc-400 cursor-pointer">
              Odpowiedź MiSKi{response.aiDraftAnswer ? '' : ' (brak – błąd)'}
            </summary>
            {response.aiDraftAnswer && (
              <p className="text-sm text-zinc-300 mt-1 whitespace-pre-wrap break-words">{response.aiDraftAnswer}</p>
            )}
          </details>
          {response.userComment && (
            <div className="mt-2 p-2 bg-amber-900/20 border border-amber-800/30 rounded">
              <p className="text-xs text-amber-700 dark:text-amber-400 mb-1">Komentarz użytkownika:</p>
              <p className="text-sm text-zinc-200 whitespace-pre-wrap break-words">{response.userComment}</p>
            </div>
          )}
          {response.flagDetail && !response.userComment && (
            <p className="text-xs text-zinc-400 mt-2 line-clamp-2">{response.flagDetail}</p>
          )}
        </div>

        <div className="flex md:flex-col items-end gap-2 shrink-0">
          {response.rating === -1 && <Badge variant="destructive">👎 błędna</Badge>}
          {response.rating === 1 && <Badge className="bg-emerald-700">👍 dobra</Badge>}
          {response.flagReason && (
            <Badge variant="secondary" className="text-xs">
              {response.flagReason === 'no_data'
                ? 'Nie pobrano danych'
                : response.flagReason === 'unknown'
                  ? 'MiSKa nie wiedziała'
                  : 'Błąd MiSKi'}
            </Badge>
          )}
          {response.detectedIntent && (
            <Badge variant="outline" className="text-xs">
              {intentName(response.detectedIntent)}
            </Badge>
          )}
          {withReview &&
            (response.reviewedAt ? (
              <Button
                variant="outline"
                size="sm"
                disabled={reviewingId === response.id}
                onClick={() => markReviewed(response.id, false)}
              >
                Przywróć
              </Button>
            ) : (
              <Button size="sm" disabled={reviewingId === response.id} onClick={() => markReviewed(response.id, true)}>
                <CheckCircle className="h-4 w-4 mr-1" />
                Sprawdzone
              </Button>
            ))}
        </div>
      </div>
    </div>
  )

  // Improvements tab
  const renderImprovementsTab = () => (
    <Card className="bg-zinc-900 border-zinc-800">
      <CardHeader>
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <CardTitle className="text-white">Odpowiedzi MiSKi do poprawy</CardTitle>
            <CardDescription className="text-zinc-400">
              Oznaczone przez użytkowników jako błędne (z komentarzem) oraz zgłoszenia automatyczne. Po poprawieniu
              kliknij „Sprawdzone”.
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Switch id="show-reviewed" checked={showReviewed} onCheckedChange={setShowReviewed} />
            <Label htmlFor="show-reviewed" className="text-zinc-400 text-sm">
              Pokaż sprawdzone
            </Label>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <div className="space-y-4">
          {responsesToImprove.length === 0 && (
            <p className="text-sm text-zinc-400">Brak odpowiedzi do poprawy w wybranym okresie.</p>
          )}
          {responsesToImprove.map(r => renderAnswerCard(r, true))}
        </div>
      </CardContent>
    </Card>
  )

  // Conversations tab
  const renderConversationsTab = () => {
    const q = conversationQuery.trim().toLowerCase()
    const list = q
      ? conversations.filter(c =>
          [c.customerMessage, c.aiDraftAnswer, c.userComment, c.userName, c.userEmail, c.companyName].some(v =>
            v?.toLowerCase().includes(q),
          ),
        )
      : conversations
    return (
      <Card className="bg-zinc-900 border-zinc-800">
        <CardHeader>
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <CardTitle className="text-white">Rozmowy z MiSKą</CardTitle>
              <CardDescription className="text-zinc-400">
                Kto, w jakiej firmie, o co pytał i jaką odpowiedź dostał (najnowsze na górze)
              </CardDescription>
            </div>
            <div className="relative w-full md:w-72">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-zinc-400" />
              <Input
                value={conversationQuery}
                onChange={e => setConversationQuery(e.target.value)}
                placeholder="Szukaj: osoba, firma, treść…"
                className="pl-8 bg-zinc-900 border-zinc-700 text-white"
              />
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="space-y-3">
            {list.length === 0 && <p className="text-sm text-zinc-400">Brak rozmów w wybranym okresie.</p>}
            {list.map(c => renderAnswerCard(c, c.rating === -1 || !!c.userComment || !!c.flagReason))}
          </div>
        </CardContent>
      </Card>
    )
  }

  // Settings tab
  const renderSettingsTab = () => (
    <div className="space-y-6">
      <Card className="bg-zinc-900 border-zinc-800">
        <CardHeader>
          <CardTitle className="text-white">Próg automatycznej odpowiedzi AI</CardTitle>
          <CardDescription className="text-zinc-400">
            AI odpowiada automatycznie tylko wtedy, gdy pewność odpowiedzi jest równa lub wyższa od tego progu. Poniżej
            tego progu AI przygotowuje propozycję odpowiedzi dla księgowej.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <Label className="text-zinc-300">Minimalna pewność AI</Label>
              <span className="text-2xl font-bold text-white">{confidenceThreshold}%</span>
            </div>

            <Slider
              value={[confidenceThreshold]}
              onValueChange={values => setConfidenceThreshold(values[0])}
              min={50}
              max={99}
              step={1}
              className="w-full"
            />

            <div className="flex justify-between text-xs text-zinc-400">
              <span>50% (więcej auto)</span>
              <span>70% (domyślnie)</span>
              <span>99% (więcej kontroli)</span>
            </div>
          </div>

          <div className="p-4 bg-zinc-800/50 rounded-lg">
            <h4 className="text-sm font-medium text-white mb-2">Jak to działa:</h4>
            <ul className="space-y-2 text-sm text-zinc-400">
              <li className="flex items-start gap-2">
                <CheckCircle className="h-4 w-4 text-emerald-700 dark:text-emerald-400 mt-0.5" />
                <span>Pewność AI &gt;= {confidenceThreshold}% - AI odpowiada automatycznie</span>
              </li>
              <li className="flex items-start gap-2">
                <Clock className="h-4 w-4 text-amber-700 dark:text-amber-400 mt-0.5" />
                <span>Pewność AI &lt; {confidenceThreshold}% - propozycja trafia do księgowej</span>
              </li>
            </ul>
          </div>
        </CardContent>
      </Card>

      <Card className="bg-zinc-900 border-zinc-800">
        <CardHeader>
          <CardTitle className="text-white">Ogólne ustawienia AI</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <Label className="text-zinc-300">Automatyczne odpowiedzi AI</Label>
              <p className="text-sm text-zinc-400">
                Czy AI może wysyłać odpowiedzi automatycznie gdy pewność jest powyżej progu
              </p>
            </div>
            <Switch checked={autoReplyEnabled} onCheckedChange={setAutoReplyEnabled} />
          </div>
        </CardContent>
      </Card>

      <div className="flex justify-end">
        <Button onClick={handleSaveSettings} disabled={isSavingSettings}>
          {isSavingSettings && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
          Zapisz ustawienia
        </Button>
      </div>
    </div>
  )

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Loader2 className="h-8 w-8 animate-spin text-zinc-400" />
      </div>
    )
  }

  return (
    <div className="space-y-6 p-6">
      {/* Header */}
      <div className="flex flex-col gap-4">
        <Button variant="ghost" className="w-fit -ml-2" asChild>
          <Link href="/nimda">
            <ArrowLeft className="h-4 w-4 mr-2" />
            Wróć do panelu admina
          </Link>
        </Button>

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2 text-white">
              <Brain className="h-6 w-6 text-purple-500" />
              FAQ / AI Analytics
            </h1>
            <p className="text-zinc-400">
              Rozmowy z MiSKą: kto o co pyta, najczęstsze pytania i odpowiedzi oznaczone jako błędne
            </p>
          </div>

          <div className="flex items-center gap-3">
            {isMock && (
              <Badge variant="outline" className="text-amber-700 dark:text-amber-400 border-amber-500/50">
                <HelpCircle className="h-3 w-3 mr-1" />
                Dane przykładowe
              </Badge>
            )}

            <Select value={dateRange} onValueChange={v => setDateRange(v as DateRange)}>
              <SelectTrigger className="w-[140px] bg-zinc-900 border-zinc-700 text-white">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="bg-zinc-900 border-zinc-700">
                <SelectItem value="today">Dziś</SelectItem>
                <SelectItem value="7days">7 dni</SelectItem>
                <SelectItem value="30days">30 dni</SelectItem>
                <SelectItem value="90days">90 dni</SelectItem>
                <SelectItem value="all">Wszystko</SelectItem>
              </SelectContent>
            </Select>

            <Button
              aria-label="Odśwież"
              variant="outline"
              size="icon"
              onClick={() => fetchData(false)}
              disabled={isRefreshing}
            >
              <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />
            </Button>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="bg-zinc-900 border border-zinc-800">
          <TabsTrigger value="overview" className="data-[state=active]:bg-zinc-800">
            <BarChart3 className="h-4 w-4 mr-2" />
            Przegląd
          </TabsTrigger>
          <TabsTrigger value="conversations" className="data-[state=active]:bg-zinc-800">
            <Bot className="h-4 w-4 mr-2" />
            Rozmowy
          </TabsTrigger>
          <TabsTrigger value="questions" className="data-[state=active]:bg-zinc-800">
            <MessageSquare className="h-4 w-4 mr-2" />
            Pytania
          </TabsTrigger>
          <TabsTrigger value="phrases" className="data-[state=active]:bg-zinc-800">
            <Search className="h-4 w-4 mr-2" />
            Frazy
          </TabsTrigger>
          <TabsTrigger value="intents" className="data-[state=active]:bg-zinc-800">
            <Sparkles className="h-4 w-4 mr-2" />
            Intencje
          </TabsTrigger>
          <TabsTrigger value="effectiveness" className="data-[state=active]:bg-zinc-800">
            <LineChart className="h-4 w-4 mr-2" />
            Skuteczność
          </TabsTrigger>
          <TabsTrigger value="improvements" className="data-[state=active]:bg-zinc-800">
            <Lightbulb className="h-4 w-4 mr-2" />
            Do poprawy
            {!!stats?.openIssues && (
              <Badge variant="destructive" className="ml-2 h-5 px-1.5 text-xs">
                {stats.openIssues}
              </Badge>
            )}
          </TabsTrigger>
          <TabsTrigger value="test" className="data-[state=active]:bg-zinc-800">
            <Play className="h-4 w-4 mr-2" />
            Testuj
          </TabsTrigger>
          <TabsTrigger value="settings" className="data-[state=active]:bg-zinc-800">
            <Settings className="h-4 w-4 mr-2" />
            Ustawienia
          </TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="mt-6">
          {renderOverviewTab()}
        </TabsContent>

        <TabsContent value="conversations" className="mt-6">
          {renderConversationsTab()}
        </TabsContent>

        <TabsContent value="questions" className="mt-6">
          {renderQuestionsTab()}
        </TabsContent>

        <TabsContent value="phrases" className="mt-6">
          {renderPhrasesTab()}
        </TabsContent>

        <TabsContent value="intents" className="mt-6">
          {renderIntentsTab()}
        </TabsContent>

        <TabsContent value="effectiveness" className="mt-6">
          {renderEffectivenessTab()}
        </TabsContent>

        <TabsContent value="improvements" className="mt-6">
          {renderImprovementsTab()}
        </TabsContent>

        <TabsContent value="test" className="mt-6">
          <div className="space-y-6">
            {/* Test Input */}
            <Card className="bg-zinc-900 border-zinc-800">
              <CardHeader>
                <CardTitle className="text-white flex items-center gap-2">
                  <Play className="h-5 w-5 text-purple-500" />
                  Testuj wzorzec AI
                </CardTitle>
                <CardDescription className="text-zinc-400">
                  Wpisz przykładową wiadomość, aby sprawdzić jak AI ją zinterpretuje
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex gap-3">
                  <Input
                    placeholder='np. "Ile mam ZUS do zapłaty?" lub "Czego brakuje w dokumentach?"'
                    value={testMessage}
                    onChange={e => setTestMessage(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && handleTestPattern()}
                    className="flex-1 bg-zinc-800 border-zinc-700 text-white"
                  />
                  <Button onClick={handleTestPattern} disabled={isTestingPattern}>
                    {isTestingPattern ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <>
                        <Zap className="h-4 w-4 mr-2" />
                        Testuj
                      </>
                    )}
                  </Button>
                </div>

                {/* Quick test examples */}
                <div className="flex flex-wrap gap-2">
                  <span className="text-xs text-zinc-400">Szybkie testy:</span>
                  {[
                    'Ile mam ZUS?',
                    'Ile mam do zapłaty?',
                    'Czego brakuje?',
                    'Dlaczego taki podatek?',
                    'Chcę porozmawiać z księgową',
                    'Cześć',
                  ].map(example => (
                    <Button
                      key={example}
                      variant="outline"
                      size="sm"
                      className="text-xs h-7"
                      onClick={() => {
                        setTestMessage(example)
                        setTimeout(() => handleTestPattern(), 100)
                      }}
                    >
                      {example}
                    </Button>
                  ))}
                </div>
              </CardContent>
            </Card>

            {/* Test Results */}
            {testResult && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Left column - Detection results */}
                <Card className="bg-zinc-900 border-zinc-800">
                  <CardHeader>
                    <CardTitle className="text-white text-lg">Wynik analizy</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {/* Intent detected */}
                    <div className="p-4 bg-zinc-800/50 rounded-lg">
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-sm text-zinc-400">Rozpoznana intencja</span>
                        <Badge
                          variant={
                            testResult.confidence >= 70
                              ? 'default'
                              : testResult.confidence >= 50
                                ? 'secondary'
                                : 'destructive'
                          }
                        >
                          {testResult.confidence}% pewności
                        </Badge>
                      </div>
                      <p className="text-lg font-medium text-white">{testResult.intentName}</p>
                      <p className="text-xs text-zinc-400">{testResult.intentKey}</p>
                    </div>

                    {/* Hard rule */}
                    {testResult.hardRuleMatched && (
                      <div className="p-3 bg-amber-900/20 border border-amber-800/30 rounded-lg">
                        <div className="flex items-center gap-2">
                          <Zap className="h-4 w-4 text-amber-700 dark:text-amber-400" />
                          <span className="text-sm text-amber-700 dark:text-amber-400">Twarda reguła podatkowa</span>
                        </div>
                        <p className="text-xs text-zinc-400 mt-1">
                          Słowo kluczowe podatku wykryte - intencja przypisana automatycznie
                        </p>
                      </div>
                    )}

                    {/* Matched keywords */}
                    {testResult.matchedKeywords.length > 0 && (
                      <div>
                        <p className="text-sm text-zinc-400 mb-2">Dopasowane słowa kluczowe:</p>
                        <div className="flex flex-wrap gap-1">
                          {testResult.matchedKeywords.map((kw, i) => (
                            <Badge key={i} variant="outline" className="text-xs">
                              {kw}
                            </Badge>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Matched phrases */}
                    {testResult.matchedPhrases.length > 0 && (
                      <div>
                        <p className="text-sm text-zinc-400 mb-2">Dopasowane frazy:</p>
                        <div className="flex flex-wrap gap-1">
                          {testResult.matchedPhrases.map((phrase, i) => (
                            <Badge key={i} variant="secondary" className="text-xs">
                              {phrase}
                            </Badge>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Action key */}
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-zinc-400">Akcja systemowa:</span>
                      <code className="text-xs bg-zinc-800 px-2 py-1 rounded text-cyan-400">
                        {testResult.actionKey || 'brak'}
                      </code>
                    </div>

                    {/* Priority */}
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-zinc-400">Priorytet wzorca:</span>
                      <span className="text-white">{testResult.priority}</span>
                    </div>

                    {/* Pattern stats */}
                    {testResult.patternUsageCount > 0 && (
                      <div className="p-3 bg-zinc-800/50 rounded-lg">
                        <p className="text-xs text-zinc-400 mb-2">Statystyki wzorca:</p>
                        <div className="grid grid-cols-3 gap-2 text-center">
                          <div>
                            <p className="text-lg font-bold text-white">{testResult.patternUsageCount}</p>
                            <p className="text-xs text-zinc-400">użyć</p>
                          </div>
                          <div>
                            <p className="text-lg font-bold text-blue-500">
                              {testResult.patternAvgConfidence.toFixed(0)}%
                            </p>
                            <p className="text-xs text-zinc-400">śr. pewność</p>
                          </div>
                          <div>
                            <p className="text-lg font-bold text-emerald-700 dark:text-emerald-400">
                              {testResult.patternSuccessRate.toFixed(0)}%
                            </p>
                            <p className="text-xs text-zinc-400">skuteczność</p>
                          </div>
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>

                {/* Right column - Decision and response */}
                <Card className="bg-zinc-900 border-zinc-800">
                  <CardHeader>
                    <CardTitle className="text-white text-lg">Decyzja systemu</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {/* Decision */}
                    <div
                      className={`p-4 rounded-lg border ${
                        testResult.wouldAutoSend
                          ? 'bg-emerald-900/20 border-emerald-800/30'
                          : 'bg-amber-900/20 border-amber-800/30'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        {testResult.wouldAutoSend ? (
                          <>
                            <Send className="h-6 w-6 text-emerald-700 dark:text-emerald-400" />
                            <div>
                              <p className="font-medium text-emerald-700 dark:text-emerald-400">
                                Automatyczna odpowiedź
                              </p>
                              <p className="text-xs text-zinc-400">
                                Pewność {testResult.confidence}% &gt;= próg {testResult.confidenceThreshold}%
                              </p>
                            </div>
                          </>
                        ) : (
                          <>
                            <Clock className="h-6 w-6 text-amber-700 dark:text-amber-400" />
                            <div>
                              <p className="font-medium text-amber-700 dark:text-amber-400">
                                Do zatwierdzenia przez księgową
                              </p>
                              <p className="text-xs text-zinc-400">
                                {testResult.wouldEscalateToAccountant
                                  ? 'Intencja wymaga zatwierdzenia lub pewność poniżej progu'
                                  : `Pewność ${testResult.confidence}% < próg ${testResult.confidenceThreshold}%`}
                              </p>
                            </div>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Normalized message */}
                    <div>
                      <p className="text-sm text-zinc-400 mb-1">Znormalizowana wiadomość:</p>
                      <p className="text-sm text-zinc-300 bg-zinc-800/50 p-2 rounded">{testResult.normalizedMessage}</p>
                    </div>

                    {/* Answer template */}
                    {testResult.answerTemplate && (
                      <div>
                        <p className="text-sm text-zinc-400 mb-1">Szablon odpowiedzi:</p>
                        <p className="text-sm text-zinc-300 bg-zinc-800/50 p-2 rounded whitespace-pre-wrap">
                          {testResult.answerTemplate}
                        </p>
                      </div>
                    )}

                    {/* Sample response */}
                    {testResult.sampleResponse && (
                      <div>
                        <p className="text-sm text-zinc-400 mb-1">Przykładowa odpowiedź:</p>
                        <div className="p-3 bg-zinc-800 rounded-lg border border-zinc-700">
                          <p className="text-sm text-white whitespace-pre-wrap">{testResult.sampleResponse}</p>
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>
              </div>
            )}
          </div>
        </TabsContent>

        <TabsContent value="settings" className="mt-6">
          {renderSettingsTab()}
        </TabsContent>
      </Tabs>
    </div>
  )
}
