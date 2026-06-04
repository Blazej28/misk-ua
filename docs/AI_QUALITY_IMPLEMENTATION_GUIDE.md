# AI Quality Assessment - Implementation Guide

## Quick Start (5 minutes)

### 1. Already Set Up ✓
The system is **already implemented** in SuperKsięgowa:

- Database: `ai_interactions`, `ai_intent_patterns`, `ai_phrase_stats`, `ai_settings`
- API: `/api/ai-stats` with 8 endpoints
- Helper: `/lib/ai-helper.ts` with confidence logic
- Dashboard: `/nimda/ai-quality` (new)

### 2. Start Recording Data

In your AI endpoint, add:

```typescript
// Example: In your WhatsApp AI response handler
import { createServiceRoleClient } from '@/lib/supabase/server'

export async function handleAIResponse(message: string, companyId: string, userId: string) {
  const startTime = Date.now()
  
  // 1. Call AI model
  const response = await getAIResponse(message)
  const responseTimeMs = Date.now() - startTime
  
  // 2. Record interaction
  const supabase = createServiceRoleClient()
  await fetch('/api/ai-stats', {
    method: 'POST',
    body: JSON.stringify({
      action: 'record-interaction',
      companyId,
      customerUserId: userId,
      conversationId: message.conversationId,
      messageId: message.id,
      customerMessage: message.text,
      detectedIntent: response.intent,
      confidence: response.confidence,
      aiDraftAnswer: response.text,
      answerSource: 'ai_auto',
      status: response.confidence >= 80 ? 'auto_sent' : 'pending_accountant_approval',
      responseTimeMs,
    })
  })
  
  return response
}
```

### 3. Track Accountant Feedback

When accountant approves/edits/rejects:

```typescript
// In your approval handler
await fetch('/api/ai-stats', {
  method: 'POST',
  body: JSON.stringify({
    action: 'update-interaction-status',
    interactionId,
    status: 'approved_by_accountant',
    accountantFeedback: 'approved',  // or 'edited', 'rejected', 'marked_wrong', 'marked_good'
    accountantUserId,
    finalAnswerSent: editedText,
    answerSource: 'accountant_approved',  // or 'accountant_edited'
  })
})
```

### 4. View Dashboard

Navigate to `/nimda/ai-quality` to see:
- Overall metrics
- Intent performance
- Responses needing improvement
- Settings

## Detailed Implementation

### Recording Types

#### Type 1: Initial AI Response

```typescript
{
  action: 'record-interaction',
  companyId: 'uuid',                    // Required
  customerUserId: 'uuid',               // Required
  conversationId: 'uuid',               // Optional: Group related messages
  messageId: 'uuid',                    // Optional: Message identifier
  customerMessage: string,              // Required: User's question
  detectedIntent: string,               // Required: From ai_intent_patterns.intent_key
  confidence: number,                   // Required: 0-100
  aiDraftAnswer: string,                // Required: AI's response
  finalAnswerSent: null,                // Will be filled later
  answerSource: 'ai_auto',              // Required
  status: 'draft_generated' | 'pending_accountant_approval' | 'auto_sent',
  responseTimeMs: number,               // Required: Latency in ms
}
```

#### Type 2: Accountant Review

```typescript
{
  action: 'update-interaction-status',
  interactionId: 'uuid',                // Required
  status: 'approved_by_accountant' | 'edited_by_accountant' | 'rejected_by_accountant',
  accountantFeedback: 'approved' | 'edited' | 'rejected' | 'marked_wrong' | 'marked_good',
  accountantFeedbackNote: string,       // Optional: Why edited/rejected
  accountantUserId: 'uuid',
  finalAnswerSent: string,              // If edited/approved
  answerSource: 'accountant_approved' | 'accountant_edited' | 'accountant_manual',
}
```

#### Type 3: Client Feedback

```typescript
{
  action: 'update-interaction-status',
  interactionId: 'uuid',
  status: 'client_confirmed' | 'client_questioned',
  clientFeedback: 'confirmed' | 'questioned',
}
```

### Example: Complete Flow

```typescript
// Step 1: User sends message
const interaction = await fetch('/api/ai-stats', {
  method: 'POST',
  body: JSON.stringify({
    action: 'record-interaction',
    companyId: company.id,
    customerUserId: user.id,
    conversationId: conversation.id,
    customerMessage: "Ile mam ZUS do zapłaty?",
    detectedIntent: 'zus_amount_query',
    confidence: 78,
    aiDraftAnswer: "Na podstawie Twojej...",
    status: 'pending_accountant_approval',
    responseTimeMs: 234,
  })
})

// Step 2: Accountant reviews
await fetch('/api/ai-stats', {
  method: 'POST',
  body: JSON.stringify({
    action: 'update-interaction-status',
    interactionId: interaction.id,
    status: 'approved_by_accountant',
    accountantFeedback: 'approved',
    accountantUserId: accountant.id,
  })
})

// Step 3: Response is sent to client
await fetch('/api/ai-stats', {
  method: 'POST',
  body: JSON.stringify({
    action: 'update-interaction-status',
    interactionId: interaction.id,
    status: 'sent_to_client',
    finalAnswerSent: "Na podstawie Twojej sytuacji finansowej...",
  })
})

// Step 4: Client confirms
await fetch('/api/ai-stats', {
  method: 'POST',
  body: JSON.stringify({
    action: 'update-interaction-status',
    interactionId: interaction.id,
    status: 'client_confirmed',
    clientFeedback: 'confirmed',
  })
})
```

### Querying Metrics

#### Get Dashboard Stats

```typescript
const response = await fetch('/api/ai-stats?type=dashboard-stats&dateRange=30days')
const stats = await response.json()

// Returns:
{
  stats: {
    totalMessages: 450,
    aiResponses: 380,
    autoSentResponses: 285,
    avgConfidence: 82.3,
    aiSuccessRate: 87.2,
    unknownIntentCount: 32,
  }
}
```

#### Get Frequent Questions

```typescript
const response = await fetch('/api/ai-stats?type=frequent-questions&limit=20')
const { questions } = await response.json()

// Returns top 20 customer questions with aggregated stats
```

#### Get Responses Needing Improvement

```typescript
const response = await fetch('/api/ai-stats?type=responses-to-improve&limit=50')
const { responses } = await response.json()

// Returns responses with:
// - confidence < 50%
// - status = rejected_by_accountant
// - status = client_questioned
// - accountant_feedback = marked_wrong
```

#### Get Intent Patterns

```typescript
const response = await fetch('/api/ai-stats?type=intent-patterns')
const { patterns } = await response.json()

// Returns all intent patterns with:
// - name, keywords, example_phrases
// - usage_count, avg_confidence, success_rate
// - wrong_classification_count
```

## Quality Targets by Intent

```typescript
const qualityTargets = {
  'tax_obligations_query': { minSuccessRate: 95, minConfidence: 85 },
  'zus_amount_query': { minSuccessRate: 95, minConfidence: 80 },
  'vat_amount_query': { minSuccessRate: 95, minConfidence: 80 },
  'pit_amount_query': { minSuccessRate: 95, minConfidence: 80 },
  'payment_deadline': { minSuccessRate: 90, minConfidence: 75 },
  'missing_documents': { minSuccessRate: 85, minConfidence: 70 },
  'document_upload': { minSuccessRate: 80, minConfidence: 65 },
  'unknown_intent': { maxUsage: 50 },  // Should be < 5% of total
}
```

## Improving Specific Intents

### Step-by-Step: Improve "zus_amount_query"

```typescript
// 1. Find problem cases
const response = await fetch('/api/ai-stats?type=responses-to-improve')
const problems = await response.json()

const zusProblem = problems.filter(r => r.detectedIntent === 'zus_amount_query')
// Analyze: Are responses being rejected? Edited?

// 2. Add better keywords
await fetch('/api/ai-stats', {
  method: 'POST',
  body: JSON.stringify({
    action: 'add-to-pattern',
    intentKey: 'zus_amount_query',
    phrase: "Ile mam ZUS do zapłaty tego miesiąca?",
    keywords: ['ZUS', 'do zapłaty', 'składka', 'socialny', 'zdrowotny'],
  })
})

// 3. Increase confidence threshold
await fetch('/api/ai-stats', {
  method: 'POST',
  body: JSON.stringify({
    action: 'update-setting',
    key: 'ai_auto_reply_confidence_threshold',
    value: '80',  // Require higher confidence before auto-sending
  })
})

// 4. Monitor for 3 days
setInterval(async () => {
  const newStats = await fetch('/api/ai-stats?type=dashboard-stats').then(r => r.json())
  console.log('ZUS success rate:', newStats.stats.zus_success_rate)
}, 24 * 60 * 60 * 1000)
```

## Multi-Model Comparison (Future)

```typescript
// Record which model generated response
{
  action: 'record-interaction',
  // ... other fields ...
  model: 'gpt-4',  // Add to schema
  experimentId: 'model-v1',  // Track A/B test
  variant: 'treatment',  // vs 'control'
}

// Compare results
const comparison = await fetch(
  '/api/ai-stats?type=ab-test-results&experimentId=model-v1'
).then(r => r.json())

// { 
//   control: { avgConfidence: 75, successRate: 82 },
//   treatment: { avgConfidence: 88, successRate: 91 }
// }
```

## Monitoring & Alerts

### Alert Rules

```typescript
const alertRules = {
  'CRITICAL': [
    { condition: 'successRate < 80', action: 'disable_auto_send' },
    { condition: 'responseTime.p95 > 5000', action: 'page_on_call' },
    { condition: 'unknownIntentRate > 25%', action: 'review_classification' },
  ],
  'WARNING': [
    { condition: 'successRate < 85', action: 'notify_team' },
    { condition: 'editingRate > 20%', action: 'review_responses' },
    { condition: 'newIntentWithLowConfidence', action: 'log_for_review' },
  ],
  'INFO': [
    { condition: 'trending_phrase_new', action: 'log_daily_report' },
    { condition: 'intent_classification_shift', action: 'log_weekly_report' },
  ],
}
```

### Daily Report Email

```typescript
// Should be sent to team lead daily
{
  subject: 'AI Quality Report - ' + date,
  body: `
    Daily Summary:
    - Total interactions: 145
    - Success rate: 87.2% (↑0.5% from yesterday)
    - Avg confidence: 82.1% (↓1.2% from yesterday)
    - Responses to review: 12
    
    Critical: None
    Warnings:
      - 'zus_amount_query' success rate: 79% (below 85%)
      - Response editing rate: 22% (above 20%)
  `
}
```

## Security & Compliance

### Data Retention

```sql
-- Keep full data for 6 months
DELETE FROM ai_interactions 
WHERE created_at < NOW() - INTERVAL '6 months'
  AND company_id NOT IN (SELECT id FROM companies WHERE is_active = true)

-- Archive older data (anonymized)
CREATE TABLE ai_interactions_archive AS
SELECT 
  id, created_at, detected_intent, confidence, status, 
  account ant_feedback, client_feedback, response_time_ms,
  NULL::uuid as company_id,  -- Anonymized
  NULL::uuid as customer_user_id,  -- Anonymized
FROM ai_interactions 
WHERE created_at < NOW() - INTERVAL '6 months'
```

### Access Control

```typescript
// Only super_admin can access /nimda/ai-quality
export const metadata = {
  middleware: [requireRole('super_admin', 'cto_role')]
}
```

### Audit Logging

```typescript
// Log all changes to ai_interactions
CREATE TABLE ai_audit_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  table_name TEXT,
  record_id UUID,
  action TEXT,  -- 'INSERT', 'UPDATE', 'DELETE'
  old_values JSONB,
  new_values JSONB,
  changed_by UUID REFERENCES users(id),
  changed_at TIMESTAMPTZ DEFAULT NOW()
)
```

## Dashboard Access

- **URL**: `/nimda/ai-quality`
- **Role**: `super_admin` only
- **Sections**:
  1. Overview - Key metrics
  2. Intent Performance - Success rates
  3. Responses to Improve - Low confidence/rejected
  4. Customer Questions - Frequent questions
  5. Phrase Trends - Popular phrases
  6. Settings - Thresholds

---

**Questions?** Check `/docs/AI_QUALITY_ASSESSMENT_SYSTEM.md` for detailed theory and examples.
