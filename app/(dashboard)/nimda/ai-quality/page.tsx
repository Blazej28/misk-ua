'use client'

import { useState, useEffect } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { Input } from '@/components/ui/input'
import {
  BarChart,
  Bar,
  LineChart,
  Line,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  RadarChart,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  Radar,
} from 'recharts'
import {
  AlertCircle,
  TrendingUp,
  TrendingDown,
  Activity,
  Zap,
  Clock,
  Eye,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  HelpCircle,
  Download,
  RefreshCw,
} from 'lucide-react'

interface AIMetrics {
  totalMessages: number
  aiResponses: number
  accountantResponses: number
  autoSentResponses: number
  pendingApproval: number
  editedByAccountant: number
  avgConfidence: number
  aiSuccessRate: number
  topIntent: string
  unknownIntentCount: number
}

interface IntentPerformance {
  intent_key: string
  name: string
  usage_count: number
  avg_confidence: number
  success_rate: number
  wrong_classification_count: number
  lastUsedAt: string
  tier: 'green' | 'amber' | 'red'
}

export default function AIQualityDashboard() {
  const [metrics, setMetrics] = useState<AIMetrics | null>(null)
  const [intents, setIntents] = useState<IntentPerformance[]>([])
  const [responsesNeeded, setResponsesNeeded] = useState([])
  const [loading, setLoading] = useState(true)
  const [dateRange, setDateRange] = useState('30days')
  const [refreshing, setRefreshing] = useState(false)
  const [threshold, setThreshold] = useState(70)
  const [thresholdSaved, setThresholdSaved] = useState(false)

  useEffect(() => {
    fetchMetrics()
  }, [dateRange])

  const handleSaveThreshold = async () => {
    setThresholdSaved(false)
    try {
      await fetch('/api/ai-suggestions/stats', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ setting: 'automation_threshold', value: threshold }),
      })
      setThresholdSaved(true)
      // toast.success('Próg automatyzacji zapisany')
      setTimeout(() => setThresholdSaved(false), 3000)
    } catch {
      // toast.error('Błąd zapisu ustawienia')
    }
  }

  const fetchMetrics = async () => {
    setLoading(true)
    try {
      const [metricsRes, intentsRes, responsesRes] = await Promise.all([
        fetch(`/api/ai-suggestions/stats?company_id=all&date_range=${dateRange}`),
        fetch(`/api/ai-stats?type=intent-patterns`),
        fetch(`/api/ai-stats?type=responses-to-improve&limit=20`),
      ])

      const metricsData = await metricsRes.json()
      const intentsData = await intentsRes.json()
      const responsesData = await responsesRes.json()

      setMetrics(metricsData.stats)
      setIntents(calculateIntentTiers(intentsData.patterns || []))
      setResponsesNeeded(responsesData.responses || [])
    } catch (error) {
      console.error('Error fetching metrics:', error)
    } finally {
      setLoading(false)
    }
  }

  const calculateIntentTiers = (patterns: any[]): IntentPerformance[] => {
    return patterns.map(p => ({
      ...p,
      tier: p.success_rate >= 95 ? 'green' : p.success_rate >= 85 ? 'amber' : 'red',
    }))
  }

  const getIntentTierColor = (tier: string) => {
    switch (tier) {
      case 'green':
        return '#22c55e'
      case 'amber':
        return '#f59e0b'
      case 'red':
        return '#ef4444'
      default:
        return '#6b7280'
    }
  }

  const getTierIcon = (tier: string) => {
    switch (tier) {
      case 'green':
        return <CheckCircle2 className="h-4 w-4 text-green-700 dark:text-green-400" />
      case 'amber':
        return <AlertTriangle className="h-4 w-4 text-amber-700 dark:text-amber-400" />
      case 'red':
        return <XCircle className="h-4 w-4 text-red-600" />
    }
  }

  if (loading) {
    return <div className="text-center py-12">Ładowanie metryk...</div>
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold">AI Quality Dashboard</h1>
          <p className="text-muted-foreground">Monitoring jakości odpowiedzi AI</p>
        </div>
        <div className="flex gap-2">
          <select
            aria-label="Okres"
            value={dateRange}
            onChange={e => setDateRange(e.target.value)}
            className="px-3 py-2 rounded-md border bg-background"
          >
            <option value="today">Dziś</option>
            <option value="7days">Ostatnie 7 dni</option>
            <option value="30days">Ostatnie 30 dni</option>
            <option value="90days">Ostatnie 90 dni</option>
            <option value="all">Wszystkie</option>
          </select>
          <Button
            onClick={() => {
              setRefreshing(true)
              fetchMetrics().then(() => setRefreshing(false))
            }}
            disabled={refreshing}
          >
            <RefreshCw className="h-4 w-4 mr-2" />
            Odśwież
          </Button>
        </div>
      </div>

      {/* Alerts */}
      {metrics && metrics.aiSuccessRate < 85 && (
        <Card className="border-red-200 bg-red-50">
          <CardContent className="pt-6 flex items-center gap-3">
            <AlertCircle className="h-6 w-6 text-red-600" />
            <div>
              <p className="font-semibold text-red-900">Ostrzeżenie: Niska jakość AI</p>
              <p className="text-sm text-red-800">
                Wskaźnik powodzenia AI ({metrics.aiSuccessRate.toFixed(1)}%) poniżej 85%
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {metrics && metrics.unknownIntentCount > metrics.totalMessages * 0.2 && (
        <Card className="border-amber-200 bg-amber-50">
          <CardContent className="pt-6 flex items-center gap-3">
            <AlertTriangle className="h-6 w-6 text-amber-700 dark:text-amber-400" />
            <div>
              <p className="font-semibold text-amber-900">Uwaga: Wysoki odsetek niezidentyfikowanych intencji</p>
              <p className="text-sm text-amber-800">
                {metrics.unknownIntentCount} z {metrics.totalMessages} wiadomości nie zostały zakwalifikowane
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Key Metrics Grid */}
      {metrics && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">Łączne wiadomości</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{metrics.totalMessages}</div>
              <p className="text-xs text-muted-foreground">
                {(
                  {
                    today: 'dziś',
                    '7days': 'z ostatnich 7 dni',
                    '30days': 'z ostatnich 30 dni',
                    '90days': 'z ostatnich 90 dni',
                    all: 'od początku',
                  } as Record<string, string>
                )[dateRange] ?? dateRange}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">Odpowiedzi AI</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{metrics.aiResponses}</div>
              <Progress value={(metrics.aiResponses / metrics.totalMessages) * 100} className="mt-2" />
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">Średnia pewność</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{metrics.avgConfidence}%</div>
              <div
                className={`text-xs font-semibold mt-1 ${metrics.avgConfidence >= 75 ? 'text-green-700 dark:text-green-400' : 'text-amber-700 dark:text-amber-400'}`}
              >
                {metrics.avgConfidence >= 75 ? '✓ Dobra' : '⚠ Wymaga poprawy'}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">Wskaźnik powodzenia AI</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{metrics.aiSuccessRate}%</div>
              <div
                className={`text-xs font-semibold mt-1 ${metrics.aiSuccessRate >= 85 ? 'text-green-700 dark:text-green-400' : metrics.aiSuccessRate >= 70 ? 'text-amber-700 dark:text-amber-400' : 'text-red-600'}`}
              >
                {metrics.aiSuccessRate >= 85
                  ? '✓ Production'
                  : metrics.aiSuccessRate >= 70
                    ? '⚠ Staging'
                    : '✗ Disabled'}
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Intent Performance */}
      <Card>
        <CardHeader>
          <CardTitle>Wydajność intencji</CardTitle>
          <CardDescription>Jakość klasyfikacji dla każdego rodzaju pytania</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b">
                  <th className="text-left py-3 px-2">Intencja</th>
                  <th className="text-right py-3 px-2">Użycia</th>
                  <th className="text-right py-3 px-2">Pewność</th>
                  <th className="text-right py-3 px-2">Powodzenie</th>
                  <th className="text-right py-3 px-2">Błędy</th>
                  <th className="text-right py-3 px-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {intents.slice(0, 10).map(intent => (
                  <tr
                    key={intent.intent_key}
                    className="border-b hover:bg-row-hover [&:hover>td:first-child]:shadow-[inset_3px_0_0_0_var(--row-hover-bar)]"
                  >
                    <td className="py-3 px-2">{intent.name}</td>
                    <td className="text-right py-3 px-2">{intent.usage_count}</td>
                    <td className="text-right py-3 px-2">{Math.round(intent.avg_confidence * 10) / 10}%</td>
                    <td className="text-right py-3 px-2">{Math.round(intent.success_rate)}%</td>
                    <td className="text-right py-3 px-2 text-red-600">{intent.wrong_classification_count}</td>
                    <td className="text-right py-3 px-2">
                      <div className="flex justify-end">{getTierIcon(intent.tier)}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Responses Needing Improvement */}
      <Card>
        <CardHeader>
          <CardTitle>Odpowiedzi do poprawy</CardTitle>
          <CardDescription>Odpowiedzi z niską pewnością lub odrzucone przez księgową</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-3">
            {responsesNeeded.slice(0, 5).map((response: any) => (
              <div key={response.id} className="p-3 rounded-lg border hover:bg-muted/50 cursor-pointer">
                <div className="flex items-start justify-between">
                  <div className="flex-1">
                    <p className="font-medium text-sm">{response.customerMessage.substring(0, 50)}...</p>
                    <p className="text-xs text-muted-foreground mt-1">
                      Intencja: {response.detectedIntent} • Pewność: {response.confidence}%
                    </p>
                  </div>
                  <Badge variant="outline">{response.confidence < 50 ? 'Niska pewność' : 'Odrzucona'}</Badge>
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Response Flow Chart */}
      {metrics && (
        <Card>
          <CardHeader>
            <CardTitle>Przepływ odpowiedzi</CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={300}>
              <BarChart
                data={[
                  { name: 'Odpowiedzi AI', value: metrics.aiResponses },
                  { name: 'Zatwierdzono automatycznie', value: metrics.autoSentResponses },
                  { name: 'Oczekuje na zatwierdzenie', value: metrics.pendingApproval },
                  { name: 'Edytowano', value: metrics.editedByAccountant },
                ]}
              >
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="name" angle={-45} textAnchor="end" height={100} interval={0} />
                <YAxis />
                <Tooltip />
                <Bar dataKey="value" fill="#3b82f6" />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      )}

      {/* Intent Distribution */}
      {intents.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Rozkład intencji</CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={300}>
              <PieChart>
                <Pie
                  data={intents.slice(0, 8).map(i => ({
                    name: i.name.substring(0, 20),
                    value: i.usage_count,
                  }))}
                  cx="50%"
                  cy="50%"
                  labelLine={false}
                  label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}
                  outerRadius={100}
                  fill="#8884d8"
                  dataKey="value"
                >
                  {intents.slice(0, 8).map((_, idx) => (
                    <Cell
                      key={idx}
                      fill={
                        ['#3b82f6', '#ef4444', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#14b8a6', '#f97316'][idx]
                      }
                    />
                  ))}
                </Pie>
                <Tooltip />
              </PieChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      )}

      {/* Settings */}
      <Card>
        <CardHeader>
          <CardTitle>Ustawienia AI</CardTitle>
          <CardDescription>Dostrajanie progu pewności i limitów</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div>
            <label className="text-sm font-medium">Próg pewności do automatycznej odpowiedzi</label>
            <div className="flex gap-2 mt-2">
              <Input
                aria-label="Próg pewności do automatycznej odpowiedzi"
                type="number"
                min="0"
                max="100"
                value={threshold}
                onChange={e => setThreshold(Number(e.target.value))}
                className="max-w-[120px]"
              />
              <Button variant="outline" onClick={handleSaveThreshold}>
                Zapisz
              </Button>
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Tylko odpowiedzi z pewością powyżej tego progu będą wysyłane automatycznie
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
