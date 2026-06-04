# AI Quality Assessment System - SuperKsięgowa

## Overview

This document describes the comprehensive system for assessing, monitoring, and improving AI response quality across all SuperKsięgowa AI features. The system is model-agnostic and designed to work with any AI provider (OpenAI, Anthropic, DeepSeek, etc.).

## System Architecture

### 1. Data Collection Layer

**Table: `ai_interactions`**
```
- customer_message: Raw user question
- detected_intent: Classified intent (from ai_intent_patterns)
- confidence: Model confidence score (0-100)
- ai_draft_answer: Initial AI response
- final_answer_sent: Response sent to client (may be edited by accountant)
- answer_source: 'ai_auto' | 'accountant_approved' | 'accountant_edited' | 'accountant_manual'
- status: Flow state (draft_generated → pending_approval → auto_sent → sent_to_client → client_confirmed/questioned)
- response_time_ms: Latency measurement
- accountant_feedback: 'approved' | 'edited' | 'rejected' | 'marked_wrong' | 'marked_good'
- client_feedback: 'confirmed' | 'questioned'
```

**Table: `ai_intent_patterns`**
```
- intent_key: Unique identifier (e.g., 'tax_obligations_query')
- keywords: Array of phrases that trigger this intent
- example_phrases: Successful customer messages
- usage_count: How many times detected
- avg_confidence: Average confidence for this intent
- success_rate: % approved by accountant or confirmed by client
- wrong_classification_count: Misclassifications tracked
```

**Table: `ai_phrase_stats`**
```
- phrase: Extracted phrase from customer messages
- count: Frequency
- trend: 'rising' | 'falling' | 'stable'
- related_intents: Intents this phrase triggers
```

### 2. Quality Metrics

#### A. Intent Recognition Quality

**Metric: Intent Accuracy**
```
success_rate = (intents_confirmed_by_accountant + intents_confirmed_by_client) / total_intents
```

**Metric: Intent Entropy**
```
entropy = -Σ(p * log(p)) where p = usage_count / total_usage
- Low entropy = model focuses on few intents (good for specialized system)
- High entropy = model detects diverse intents (good for versatility)
```

**Targets:**
- Minimum success rate: 85%
- Minimum for high-priority intents (tax queries): 95%
- Maximum for unknown_intent: 5%

#### B. Response Quality

**Metric: Confidence Calibration**
```
For each confidence bucket (50-60%, 60-70%, 70-80%, 80-90%, 90-100%):
  calibration = (approvals_in_bucket / total_responses_in_bucket) * 100
```

**Metric: Response Approval Rate by Accountant**
```
approval_rate = accountant_approved / total_responses
- Target: >85% for high-confidence responses (>80%)
- Target: >70% for medium-confidence responses (60-80%)
```

**Metric: Editing Frequency**
```
editing_rate = responses_edited / total_responses
- Low editing rate = good AI quality
- High editing rate = AI needs retraining or confidence threshold adjustment
```

#### C. Client Satisfaction

**Metric: Client Confirmation Rate**
```
confirmation_rate = client_confirmed_responses / client_responded_to_responses
```

**Metric: Client Question Rate**
```
question_rate = client_questioned_responses / client_responded_to_responses
- Indicates client is unsure about response
- Should trigger accountant review of similar responses
```

#### D. Latency Metrics

**Metric: P50, P95, P99 Response Time**
```
- Measured in milliseconds
- Target: P50 < 1000ms, P95 < 3000ms, P99 < 5000ms
```

### 3. Quality Tiers

```
TIER 1 - PRODUCTION READY (Green)
  - success_rate ≥ 95%
  - avg_confidence ≥ 85%
  - approval_rate ≥ 90%
  - editing_rate ≤ 5%
  - Can auto-send with high confidence threshold

TIER 2 - GOOD (Amber)
  - success_rate ≥ 85%
  - avg_confidence ≥ 75%
  - approval_rate ≥ 75%
  - editing_rate ≤ 15%
  - Requires accountant approval before sending

TIER 3 - NEEDS IMPROVEMENT (Red)
  - success_rate < 85%
  - avg_confidence < 75%
  - approval_rate < 75%
  - editing_rate > 15%
  - Should be disabled until improved
```

### 4. Tracking & Alerts

**Daily Quality Report**
- Intent accuracy for each pattern
- Top 10 customer questions
- Responses needing improvement
- Latency trends
- Confidence calibration drift

**Automated Alerts**
```
CRITICAL (Alert immediately):
  - Any intent drops below 80% success rate
  - Average latency exceeds 3000ms
  - More than 20% unknown_intent classification
  - Any model crash/timeout

WARNING (Review within 24h):
  - Intent success rate 80-85%
  - Editing rate > 20%
  - Response time P95 > 3000ms
  - New intent with <10 examples

INFO (Review weekly):
  - Trends in phrase popularity
  - Confidence calibration drift
  - New high-frequency customer questions
```

## Implementation Guide

### Step 1: Record AI Interaction

**When:** Every time AI generates a response

```typescript
// In your AI endpoint or handler
await fetch('/api/ai-stats', {
  method: 'POST',
  body: JSON.stringify({
    action: 'record-interaction',
    companyId: user.companyId,
    customerUserId: user.id,
    conversationId: conversation.id,
    messageId: message.id,
    customerMessage: message.content,
    detectedIntent: 'tax_obligations_query',
    confidence: 87.5,
    aiDraftAnswer: 'Based on your...',
    answerSource: 'ai_auto',
    status: 'draft_generated',
    responseTimeMs: 245,
  })
})
```

### Step 2: Track Accountant Feedback

**When:** Accountant approves/edits/rejects response

```typescript
await fetch('/api/ai-stats', {
  method: 'POST',
  body: JSON.stringify({
    action: 'update-interaction-status',
    interactionId: interaction.id,
    status: 'approved_by_accountant',
    accountantFeedback: 'approved',
    accountantUserId: accountant.id,
    finalAnswerSent: 'Based on your tax status...',
    answerSource: 'accountant_approved',
  })
})
```

### Step 3: Track Client Feedback

**When:** Client confirms/questions response

```typescript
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

### Step 4: Query Quality Metrics

```typescript
// Get dashboard stats
const stats = await fetch('/api/ai-stats?type=dashboard-stats&dateRange=30days').then(r => r.json())

// Get responses needing improvement
const toImprove = await fetch('/api/ai-stats?type=responses-to-improve&limit=50').then(r => r.json())

// Get intent patterns
const patterns = await fetch('/api/ai-stats?type=intent-patterns').then(r => r.json())
```

## Quality Improvement Workflow

### 1. Identify Problem Intents

Use `/nimda/ai-quality` dashboard to find intents with:
- success_rate < 85%
- high wrong_classification_count
- low avg_confidence

### 2. Add Better Examples

```typescript
await fetch('/api/ai-stats', {
  method: 'POST',
  body: JSON.stringify({
    action: 'add-to-pattern',
    intentKey: 'zus_amount_query',
    phrase: 'Ile mam do zapłaty ZUS?',
    keywords: ['ZUS', 'do zapłaty', 'składka'],
  })
})
```

### 3. Adjust Confidence Threshold

```typescript
await fetch('/api/ai-stats', {
  method: 'POST',
  body: JSON.stringify({
    action: 'update-setting',
    key: 'ai_auto_reply_confidence_threshold',
    value: '80',  // Increase from 70 to require higher confidence
  })
})
```

### 4. Test & Monitor

- Monitor same intent's success_rate daily
- Compare before/after metrics
- Gradually increase threshold as quality improves

## Dashboard & Visualization

**Location:** `/nimda/ai-quality`

**Sections:**
1. **Overview**
   - Total interactions
   - Overall success rate
   - Average confidence
   - Response time

2. **Intent Performance**
   - Table: Each intent with success_rate, usage_count, avg_confidence
   - Color coding: Green (>95%), Amber (85-95%), Red (<85%)

3. **Responses Needing Improvement**
   - Recent responses with confidence < 50% or rejected by accountant
   - Allow marking as "handled" or "reassign to accountant"

4. **Customer Questions Analysis**
   - Top 20 most frequent questions
   - Related intents
   - Success rate per question

5. **Phrase Trends**
   - Word clouds of common phrases
   - Trending phrases (rising/falling)

6. **Latency Metrics**
   - Response time histogram
   - P50/P95/P99 metrics
   - Trend over time

## Multi-Model Support

The system is designed to support multiple AI models simultaneously:

```typescript
// ai_interactions.model field (add to schema)
model: 'gpt-4' | 'claude-3-opus' | 'deepseek-chat' | 'custom-model'

// Compare model quality
const stats = await fetch('/api/ai-stats?type=dashboard-stats&model=gpt-4').then(r => r.json())
```

## A/B Testing Framework

```typescript
// Mark interaction as part of A/B test
{
  action: 'record-interaction',
  // ... other fields ...
  experimentId: 'model-comparison-v1',
  variant: 'gpt-4',  // or 'claude-3-opus'
}

// Query results
const comparison = await fetch(
  '/api/ai-stats?type=ab-test-results&experimentId=model-comparison-v1'
).then(r => r.json())
```

## Security & Privacy

1. **Data Retention**
   - Keep interactions for 1 year
   - Anonymize after 6 months for trending

2. **Access Control**
   - `/nimda/ai-quality`: Only super_admin, cto_role
   - Accountants can see intent patterns but not raw metrics
   - Clients never see interaction data

3. **Compliance**
   - GDPR compliant: Customer data marked for deletion after 30 days
   - Audit trail: All updates logged to `ai_audit_log`

## Example: Improving Tax Query Intent

### Scenario
ZUS query intent has 78% success rate (below 85% threshold).

### Investigation
1. Pull all ZUS interactions from last 7 days
   ```sql
   SELECT * FROM ai_interactions 
   WHERE detected_intent = 'zus_amount_query' 
   AND created_at > NOW() - INTERVAL 7 days
   ```

2. Analyze accountant feedback
   - 25% rejected: "Already paid ZUS, not calculating correctly"
   - 15% edited: "Added deadline info"
   - 60% approved

3. Review customer questions
   - "Ile mam ZUS do zapłaty?" (correct)
   - "Kiedy płacę ZUS?" (misclassified as payment_deadline)
   - "ZUS jest już zapłacony?" (misclassified as unknown)

### Solution
1. Add keyword "już zapłacony" to ZUS pattern
2. Increase confidence threshold: 70→75%
3. Add 5 new example phrases
4. Monitor for 3 days

### Result
- Success rate: 78% → 92%
- Alert clears: Pattern moves to Green tier

## Continuous Improvement

**Weekly:** Review dashboard for alerts
**Monthly:** Quality review meeting with engineering + accounting team
**Quarterly:** Model evaluation and potential provider migration
**Annually:** Full system audit and feature improvement planning

