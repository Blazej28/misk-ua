'use client'

import { useState, useEffect, useCallback } from 'react'
import Link from 'next/link'
import { 
  ArrowLeft, Brain, TrendingUp, TrendingDown, Minus, MessageSquare, 
  Bot, User, CheckCircle, AlertTriangle, Clock, Search, Filter,
  BarChart3, LineChart, Settings, AlertCircle, Plus, Sparkles,
  ChevronRight, RefreshCw, Loader2, HelpCircle, Lightbulb, Play,
  Zap, ThumbsUp, ThumbsDown, Send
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
import { 
  Table, 
  TableBody, 
  TableCell, 
  TableHead, 
  TableHeader, 
  TableRow 
} from '@/components/ui/table'
import { Progress } from '@/components/ui/progress'
import { toast } from 'sonner'
import type { 
  AIDashboardStats, 
  AIFrequentQuestion, 
  AIIntentPattern,
  AIPhraseStats,
  AIResponseToImprove,
  AISettings,
} from '@/lib/types'
import { AI_RESPONSE_STATUS_LABELS, AI_ANSWER_SOURCE_LABELS } from '@/lib/types'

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
  const [stats, setStats] = useState<AIDashboardStats | null>(null)
  const [frequentQuestions, setFrequentQuestions] = useState<AIFrequentQuestion[]>([])
  const [phraseStats, setPhraseStats] = useState<Partial<AIPhraseStats>[]>([])
  const [intentPatterns, setIntentPatterns] = useState<Partial<AIIntentPattern>[]>([])
  const [responsesToImprove, setResponsesToImprove] = useState<AIResponseToImprove[]>([])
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
  const fetchData = useCallback(async (showLoading = true) => {
    if (showLoading) setIsLoading(true)
    else setIsRefreshing(true)
    
    try {
      // Fetch all data in parallel
      const [statsRes, questionsRes, phrasesRes, intentsRes, improvementsRes, settingsRes] = await Promise.all([
        fetch(`/api/ai-stats?type=dashboard-stats&dateRange=${dateRange}`),
        fetch('/api/ai-stats?type=frequent-questions&limit=20'),
        fetch('/api/ai-stats?type=phrase-stats&limit=50'),
        fetch('/api/ai-stats?type=intent-patterns'),
        fetch('/api/ai-stats?type=responses-to-improve&limit=20'),
        fetch('/api/ai-stats?type=settings'),
      ])
      
      const [statsData, questionsData, phrasesData, intentsData, improvementsData, settingsData] = await Promise.all([
        statsRes.json(),
        questionsRes.json(),
        phrasesRes.json(),
        intentsRes.json(),
        improvementsRes.json(),
        settingsRes.json(),
      ])
      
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
        const threshold = settingsData.settings?.find((s: AISettings) => s.key === 'ai_auto_reply_confidence_threshold')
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
  }, [dateRange])
  
  useEffect(() => {
    fetchData()
  }, [fetchData])
  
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
              Wiadomości
            </div>
            <p className="text-2xl font-bold text-white mt-1">{stats.totalMessages.toLocaleString()}</p>
            {stats.trends && (
              <div className={`flex items-center gap-1 text-xs mt-1 ${stats.trends.messages >= 0 ? 'text-emerald-500' : 'text-red-500'}`}>
                {stats.trends.messages >= 0 ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
                {Math.abs(stats.trends.messages)}%
              </div>
            )}
          </CardContent>
        </Card>
        
        <Card className="bg-zinc-900 border-zinc-800">
          <CardContent className="p-4">
            <div className="flex items-center gap-2 text-zinc-400 text-sm">
              <Bot className="h-4 w-4" />
              Odpowiedzi AI
            </div>
            <p className="text-2xl font-bold text-white mt-1">{stats.aiResponses.toLocaleString()}</p>
            <p className="text-xs text-zinc-500 mt-1">
              {stats.autoSentResponses} auto
            </p>
          </CardContent>
        </Card>
        
        <Card className="bg-zinc-900 border-zinc-800">
          <CardContent className="p-4">
            <div className="flex items-center gap-2 text-zinc-400 text-sm">
              <User className="h-4 w-4" />
              Odpowiedzi księgowej
            </div>
            <p className="text-2xl font-bold text-white mt-1">{stats.accountantResponses.toLocaleString()}</p>
            <p className="text-xs text-zinc-500 mt-1">
              {stats.editedByAccountant} poprawione
            </p>
          </CardContent>
        </Card>
        
        <Card className="bg-zinc-900 border-zinc-800">
          <CardContent className="p-4">
            <div className="flex items-center gap-2 text-zinc-400 text-sm">
              <CheckCircle className="h-4 w-4" />
              Skuteczność AI
            </div>
            <p className="text-2xl font-bold text-emerald-500 mt-1">{stats.aiSuccessRate}%</p>
            {stats.trends && (
              <div className={`flex items-center gap-1 text-xs mt-1 ${stats.trends.aiSuccessRate >= 0 ? 'text-emerald-500' : 'text-red-500'}`}>
                {stats.trends.aiSuccessRate >= 0 ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
                {Math.abs(stats.trends.aiSuccessRate)}%
              </div>
            )}
          </CardContent>
        </Card>
        
        <Card className="bg-zinc-900 border-zinc-800">
          <CardContent className="p-4">
            <div className="flex items-center gap-2 text-zinc-400 text-sm">
              <BarChart3 className="h-4 w-4" />
              Śr. pewność AI
            </div>
            <p className="text-2xl font-bold text-blue-500 mt-1">{stats.avgConfidence}%</p>
            {stats.trends && (
              <div className={`flex items-center gap-1 text-xs mt-1 ${stats.trends.avgConfidence >= 0 ? 'text-emerald-500' : 'text-red-500'}`}>
                {stats.trends.avgConfidence >= 0 ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
                {Math.abs(stats.trends.avgConfidence)}%
              </div>
            )}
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
              Oczekujące
            </div>
            <p className="text-xl font-bold text-amber-500 mt-1">{stats.pendingApproval}</p>
          </CardContent>
        </Card>
        
        <Card className="bg-zinc-900/50 border-zinc-800">
          <CardContent className="p-4">
            <div className="flex items-center gap-2 text-zinc-400 text-sm">
              <Sparkles className="h-4 w-4" />
              Top intencja
            </div>
            <p className="text-sm font-medium text-white mt-1 truncate">{stats.topIntent}</p>
          </CardContent>
        </Card>
        
        <Card className="bg-zinc-900/50 border-zinc-800">
          <CardContent className="p-4">
            <div className="flex items-center gap-2 text-zinc-400 text-sm">
              <AlertTriangle className="h-4 w-4" />
              Nierozpoznane
            </div>
            <p className="text-xl font-bold text-red-500 mt-1">{stats.unknownIntentCount}</p>
          </CardContent>
        </Card>
        
        <Card className="bg-zinc-900/50 border-zinc-800">
          <CardContent className="p-4">
            <div className="flex items-center gap-2 text-zinc-400 text-sm">
              <LineChart className="h-4 w-4" />
              Auto wysłane
            </div>
            <p className="text-xl font-bold text-emerald-500 mt-1">{stats.autoSentResponses}</p>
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
              {intentPatterns.slice(0, 5).map((pattern, i) => (
                <div key={pattern.intent_key || i} className="flex items-center gap-3">
                  <div className="flex-1">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-sm text-white">{pattern.name}</span>
                      <span className="text-xs text-zinc-400">{pattern.usage_count} użyć</span>
                    </div>
                    <Progress value={pattern.success_rate || 0} className="h-1.5" />
                  </div>
                  <Badge variant={pattern.success_rate && pattern.success_rate > 80 ? 'default' : 'secondary'} className="text-xs">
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
              <AlertCircle className="h-5 w-5 text-amber-500" />
              Wymaga uwagi
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {responsesToImprove.slice(0, 5).map((response, i) => (
                <div key={response.id || i} className="p-3 bg-zinc-800/50 rounded-lg">
                  <p className="text-sm text-white line-clamp-1">{response.customerMessage}</p>
                  <div className="flex items-center gap-2 mt-2">
                    <Badge variant="outline" className="text-xs">
                      {response.confidence.toFixed(0)}% pewności
                    </Badge>
                    {response.accountantFeedback && (
                      <Badge variant="secondary" className="text-xs">
                        {response.accountantFeedback}
                      </Badge>
                    )}
                  </div>
                </div>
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
        <CardTitle className="text-white">Najczęstsze pytania klientów</CardTitle>
        <CardDescription className="text-zinc-400">
          Pytania pogrupowane według częstości występowania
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
              <TableHead className="text-zinc-400 text-right">Auto</TableHead>
              <TableHead className="text-zinc-400 text-right">Księgowa</TableHead>
              <TableHead className="text-zinc-400 text-right">Poprawione</TableHead>
              <TableHead className="text-zinc-400"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {frequentQuestions.map((q, i) => (
              <TableRow key={i} className="border-zinc-800 hover:bg-zinc-800/50">
                <TableCell className="text-white font-medium max-w-[300px] truncate">
                  {q.question}
                </TableCell>
                <TableCell className="text-right text-white">{q.count}</TableCell>
                <TableCell>
                  <Badge variant="outline" className="text-xs">
                    {q.relatedIntent || 'unknown'}
                  </Badge>
                </TableCell>
                <TableCell className="text-right">
                  <span className={q.avgConfidence >= 70 ? 'text-emerald-500' : q.avgConfidence >= 50 ? 'text-amber-500' : 'text-red-500'}>
                    {q.avgConfidence.toFixed(0)}%
                  </span>
                </TableCell>
                <TableCell className="text-right text-emerald-500">{q.autoSentCount}</TableCell>
                <TableCell className="text-right text-blue-500">{q.accountantRequiredCount}</TableCell>
                <TableCell className="text-right text-amber-500">{q.editedCount}</TableCell>
                <TableCell>
                  <Button variant="ghost" size="sm" className="text-zinc-400 hover:text-white">
                    <Plus className="h-4 w-4" />
                  </Button>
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
        <CardDescription className="text-zinc-400">
          Analiza słów kluczowych w wiadomościach klientów
        </CardDescription>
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
                    {(p.related_intents as string[] || []).slice(0, 2).map((intent, j) => (
                      <Badge key={j} variant="outline" className="text-xs">
                        {intent}
                      </Badge>
                    ))}
                  </div>
                </TableCell>
                <TableCell>
                  <div className="flex items-center gap-1">
                    {p.trend === 'rising' && <TrendingUp className="h-4 w-4 text-emerald-500" />}
                    {p.trend === 'falling' && <TrendingDown className="h-4 w-4 text-red-500" />}
                    {p.trend === 'stable' && <Minus className="h-4 w-4 text-zinc-500" />}
                    <span className={`text-xs ${
                      p.trend === 'rising' ? 'text-emerald-500' : 
                      p.trend === 'falling' ? 'text-red-500' : 'text-zinc-500'
                    }`}>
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
          <CardDescription className="text-zinc-400">
            Zarządzaj wzorcami rozpoznawania intencji
          </CardDescription>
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
                    <p className="text-xs text-zinc-500">{pattern.intent_key}</p>
                  </div>
                </TableCell>
                <TableCell>
                  <Badge variant="outline">{pattern.priority}</Badge>
                </TableCell>
                <TableCell className="text-right text-white">{pattern.usage_count?.toLocaleString()}</TableCell>
                <TableCell className="text-right">
                  <span className={pattern.avg_confidence && pattern.avg_confidence >= 70 ? 'text-emerald-500' : 'text-amber-500'}>
                    {pattern.avg_confidence?.toFixed(1)}%
                  </span>
                </TableCell>
                <TableCell className="text-right">
                  <span className={pattern.success_rate && pattern.success_rate >= 80 ? 'text-emerald-500' : pattern.success_rate && pattern.success_rate >= 60 ? 'text-amber-500' : 'text-red-500'}>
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
    
    const totalEvaluated = stats.aiResponses
    const automationRate = totalEvaluated > 0 ? (stats.autoSentResponses / totalEvaluated) * 100 : 0
    const escalationRate = totalEvaluated > 0 ? (stats.pendingApproval / totalEvaluated) * 100 : 0
    const correctionRate = totalEvaluated > 0 ? (stats.editedByAccountant / totalEvaluated) * 100 : 0
    const unknownRate = stats.totalMessages > 0 ? (stats.unknownIntentCount / stats.totalMessages) * 100 : 0
    
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <Card className="bg-zinc-900 border-zinc-800">
            <CardContent className="p-6">
              <div className="text-center">
                <p className="text-zinc-400 text-sm mb-2">Skuteczność AI</p>
                <p className="text-4xl font-bold text-emerald-500">{stats.aiSuccessRate.toFixed(1)}%</p>
                <p className="text-xs text-zinc-500 mt-2">
                  Zatwierdzone przez księgową + potwierdzone przez klienta
                </p>
              </div>
            </CardContent>
          </Card>
          
          <Card className="bg-zinc-900 border-zinc-800">
            <CardContent className="p-6">
              <div className="text-center">
                <p className="text-zinc-400 text-sm mb-2">Automatyzacja</p>
                <p className="text-4xl font-bold text-blue-500">{automationRate.toFixed(1)}%</p>
                <p className="text-xs text-zinc-500 mt-2">
                  Odpowiedzi wysłane automatycznie
                </p>
              </div>
            </CardContent>
          </Card>
          
          <Card className="bg-zinc-900 border-zinc-800">
            <CardContent className="p-6">
              <div className="text-center">
                <p className="text-zinc-400 text-sm mb-2">Korekty</p>
                <p className="text-4xl font-bold text-amber-500">{correctionRate.toFixed(1)}%</p>
                <p className="text-xs text-zinc-500 mt-2">
                  Odpowiedzi poprawione przez księgową
                </p>
              </div>
            </CardContent>
          </Card>
          
          <Card className="bg-zinc-900 border-zinc-800">
            <CardContent className="p-6">
              <div className="text-center">
                <p className="text-zinc-400 text-sm mb-2">Nierozpoznane</p>
                <p className="text-4xl font-bold text-red-500">{unknownRate.toFixed(1)}%</p>
                <p className="text-xs text-zinc-500 mt-2">
                  Wiadomości bez rozpoznanej intencji
                </p>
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
              <div>
                <div className="flex justify-between mb-1">
                  <span className="text-sm text-zinc-400">Auto wysłane</span>
                  <span className="text-sm text-white">{stats.autoSentResponses}</span>
                </div>
                <Progress value={automationRate} className="h-2" />
              </div>
              <div>
                <div className="flex justify-between mb-1">
                  <span className="text-sm text-zinc-400">Zatwierdzone przez księgową</span>
                  <span className="text-sm text-white">{stats.accountantResponses - stats.editedByAccountant}</span>
                </div>
                <Progress value={((stats.accountantResponses - stats.editedByAccountant) / stats.aiResponses) * 100} className="h-2" />
              </div>
              <div>
                <div className="flex justify-between mb-1">
                  <span className="text-sm text-zinc-400">Poprawione przez księgową</span>
                  <span className="text-sm text-white">{stats.editedByAccountant}</span>
                </div>
                <Progress value={correctionRate} className="h-2" />
              </div>
              <div>
                <div className="flex justify-between mb-1">
                  <span className="text-sm text-zinc-400">Oczekujące na zatwierdzenie</span>
                  <span className="text-sm text-white">{stats.pendingApproval}</span>
                </div>
                <Progress value={escalationRate} className="h-2" />
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    )
  }
  
  // Improvements tab
  const renderImprovementsTab = () => (
    <Card className="bg-zinc-900 border-zinc-800">
      <CardHeader>
        <CardTitle className="text-white">Odpowiedzi wymagające poprawy</CardTitle>
        <CardDescription className="text-zinc-400">
          Przypadki z niską pewnością, poprawione lub odrzucone przez księgową
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="space-y-4">
          {responsesToImprove.map((response) => (
            <div key={response.id} className="p-4 bg-zinc-800/50 rounded-lg border border-zinc-800">
              <div className="flex items-start justify-between gap-4">
                <div className="flex-1">
                  <div className="flex items-center gap-2 mb-2">
                    {response.companyName && (
                      <Badge variant="outline" className="text-xs">
                        {response.companyName}
                      </Badge>
                    )}
                    <span className="text-xs text-zinc-500">
                      {new Date(response.date).toLocaleDateString('pl-PL')}
                    </span>
                  </div>
                  
                  <p className="text-white mb-2">{response.customerMessage}</p>
                  
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-3">
                    {response.aiDraftAnswer && (
                      <div className="p-2 bg-zinc-900 rounded">
                        <p className="text-xs text-zinc-500 mb-1">Odpowiedź AI:</p>
                        <p className="text-sm text-zinc-300 line-clamp-2">{response.aiDraftAnswer}</p>
                      </div>
                    )}
                    {response.finalAnswer && (
                      <div className="p-2 bg-emerald-900/20 border border-emerald-800/30 rounded">
                        <p className="text-xs text-emerald-500 mb-1">Odpowiedź finalna:</p>
                        <p className="text-sm text-zinc-300 line-clamp-2">{response.finalAnswer}</p>
                      </div>
                    )}
                  </div>
                </div>
                
                <div className="flex flex-col items-end gap-2">
                  <Badge variant={response.confidence >= 50 ? 'secondary' : 'destructive'}>
                    {response.confidence.toFixed(0)}%
                  </Badge>
                  {response.detectedIntent && (
                    <Badge variant="outline" className="text-xs">
                      {response.detectedIntent}
                    </Badge>
                  )}
                  <Button variant="outline" size="sm" className="mt-2">
                    <Plus className="h-4 w-4 mr-1" />
                    Do wzorca
                  </Button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  )
  
  // Settings tab
  const renderSettingsTab = () => (
    <div className="space-y-6">
      <Card className="bg-zinc-900 border-zinc-800">
        <CardHeader>
          <CardTitle className="text-white">Próg automatycznej odpowiedzi AI</CardTitle>
          <CardDescription className="text-zinc-400">
            AI odpowiada automatycznie tylko wtedy, gdy pewność odpowiedzi jest równa lub wyższa od tego progu. 
            Poniżej tego progu AI przygotowuje propozycję odpowiedzi dla księgowej.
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
              onValueChange={(values) => setConfidenceThreshold(values[0])}
              min={50}
              max={99}
              step={1}
              className="w-full"
            />
            
            <div className="flex justify-between text-xs text-zinc-500">
              <span>50% (więcej auto)</span>
              <span>70% (domyślnie)</span>
              <span>99% (więcej kontroli)</span>
            </div>
          </div>
          
          <div className="p-4 bg-zinc-800/50 rounded-lg">
            <h4 className="text-sm font-medium text-white mb-2">Jak to działa:</h4>
            <ul className="space-y-2 text-sm text-zinc-400">
              <li className="flex items-start gap-2">
                <CheckCircle className="h-4 w-4 text-emerald-500 mt-0.5" />
                <span>Pewność AI &gt;= {confidenceThreshold}% - AI odpowiada automatycznie</span>
              </li>
              <li className="flex items-start gap-2">
                <Clock className="h-4 w-4 text-amber-500 mt-0.5" />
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
              <p className="text-sm text-zinc-500">
                Czy AI może wysyłać odpowiedzi automatycznie gdy pewność jest powyżej progu
              </p>
            </div>
            <Switch
              checked={autoReplyEnabled}
              onCheckedChange={setAutoReplyEnabled}
            />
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
        <Loader2 className="h-8 w-8 animate-spin text-zinc-500" />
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
              Statystyki AI, najczęstsze pytania i ustawienia automatycznych odpowiedzi
            </p>
          </div>
          
          <div className="flex items-center gap-3">
            {isMock && (
              <Badge variant="outline" className="text-amber-500 border-amber-500/50">
                <HelpCircle className="h-3 w-3 mr-1" />
                Dane przykładowe
              </Badge>
            )}
            
            <Select value={dateRange} onValueChange={(v) => setDateRange(v as DateRange)}>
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
            
            <Button variant="outline" size="icon" onClick={() => fetchData(false)} disabled={isRefreshing}>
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
                    onChange={(e) => setTestMessage(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleTestPattern()}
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
                  <span className="text-xs text-zinc-500">Szybkie testy:</span>
                  {[
                    'Ile mam ZUS?',
                    'Ile mam do zapłaty?',
                    'Czego brakuje?',
                    'Dlaczego taki podatek?',
                    'Chcę porozmawiać z księgową',
                    'Cześć',
                  ].map((example) => (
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
                        <Badge variant={testResult.confidence >= 70 ? 'default' : testResult.confidence >= 50 ? 'secondary' : 'destructive'}>
                          {testResult.confidence}% pewności
                        </Badge>
                      </div>
                      <p className="text-lg font-medium text-white">{testResult.intentName}</p>
                      <p className="text-xs text-zinc-500">{testResult.intentKey}</p>
                    </div>
                    
                    {/* Hard rule */}
                    {testResult.hardRuleMatched && (
                      <div className="p-3 bg-amber-900/20 border border-amber-800/30 rounded-lg">
                        <div className="flex items-center gap-2">
                          <Zap className="h-4 w-4 text-amber-500" />
                          <span className="text-sm text-amber-500">Twarda reguła podatkowa</span>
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
                            <p className="text-xs text-zinc-500">użyć</p>
                          </div>
                          <div>
                            <p className="text-lg font-bold text-blue-500">{testResult.patternAvgConfidence.toFixed(0)}%</p>
                            <p className="text-xs text-zinc-500">śr. pewność</p>
                          </div>
                          <div>
                            <p className="text-lg font-bold text-emerald-500">{testResult.patternSuccessRate.toFixed(0)}%</p>
                            <p className="text-xs text-zinc-500">skuteczność</p>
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
                    <div className={`p-4 rounded-lg border ${
                      testResult.wouldAutoSend 
                        ? 'bg-emerald-900/20 border-emerald-800/30' 
                        : 'bg-amber-900/20 border-amber-800/30'
                    }`}>
                      <div className="flex items-center gap-3">
                        {testResult.wouldAutoSend ? (
                          <>
                            <Send className="h-6 w-6 text-emerald-500" />
                            <div>
                              <p className="font-medium text-emerald-500">Automatyczna odpowiedź</p>
                              <p className="text-xs text-zinc-400">
                                Pewność {testResult.confidence}% &gt;= próg {testResult.confidenceThreshold}%
                              </p>
                            </div>
                          </>
                        ) : (
                          <>
                            <Clock className="h-6 w-6 text-amber-500" />
                            <div>
                              <p className="font-medium text-amber-500">Do zatwierdzenia przez księgową</p>
                              <p className="text-xs text-zinc-400">
                                {testResult.wouldEscalateToAccountant 
                                  ? 'Intencja wymaga zatwierdzenia lub pewność poniżej progu'
                                  : `Pewność ${testResult.confidence}% < próg ${testResult.confidenceThreshold}%`
                                }
                              </p>
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                    
                    {/* Normalized message */}
                    <div>
                      <p className="text-sm text-zinc-400 mb-1">Znormalizowana wiadomość:</p>
                      <p className="text-sm text-zinc-300 bg-zinc-800/50 p-2 rounded">
                        {testResult.normalizedMessage}
                      </p>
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
                          <p className="text-sm text-white whitespace-pre-wrap">
                            {testResult.sampleResponse}
                          </p>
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
