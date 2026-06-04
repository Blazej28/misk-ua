# AI Quality Assessment System - Deployment Checklist

## Pre-Deployment (Engineering Team)

### Database Migrations

- [ ] Run migration: `scripts/migrate-ai-tables.sql`
  - Creates: `ai_interactions`, `ai_intent_patterns`, `ai_phrase_stats`, `ai_settings`
  - Status in Supabase: Check table count
  
- [ ] Run migration: `scripts/migrate-ai-patterns.sql`
  - Creates 14 default intent patterns
  - Check: SELECT COUNT(*) FROM ai_intent_patterns; → Should be 14

- [ ] Run migration: `scripts/migrate-ai-answer-feedback.sql`
  - Creates feedback tracking
  - Check: Verify RLS policies enabled

### Code Integration

- [ ] Update AI endpoints to record interactions
  - [ ] `/api/ai/chat` → Add `record-interaction` call
  - [ ] `/api/whatsapp/message` → Add `record-interaction` call
  - [ ] Any other AI endpoints

- [ ] Update approval handler
  - [ ] When accountant approves → Call `update-interaction-status` with `accountantFeedback: 'approved'`
  - [ ] When accountant edits → Call `update-interaction-status` with `accountantFeedback: 'edited'`
  - [ ] When accountant rejects → Call `update-interaction-status` with `accountantFeedback: 'rejected'`

- [ ] Update client feedback handler
  - [ ] When client confirms → Call `update-interaction-status` with `clientFeedback: 'confirmed'`
  - [ ] When client questions → Call `update-interaction-status` with `clientFeedback: 'questioned'`

- [ ] Verify imports
  - [ ] Charts library (recharts) is installed
  - [ ] Icons library (lucide-react) is installed
  - [ ] UI components (card, badge, button, etc.) exist

### Testing (Local)

- [ ] Build succeeds: `pnpm build` ✓
- [ ] No TypeScript errors
- [ ] Dashboard route shows: `/nimda/ai-quality`
- [ ] Manual testing:
  - [ ] Navigate to dashboard
  - [ ] Check mock data displays correctly
  - [ ] Date range filter works
  - [ ] Refresh button works

### Staging Deployment

- [ ] Deploy to staging environment
- [ ] Verify database is connected
- [ ] Run test interaction flow:
  - [ ] POST to `/api/ai-stats` with `record-interaction` → Should return success
  - [ ] POST to `/api/ai-stats` with `update-interaction-status` → Should return success
  - [ ] GET from `/api/ai-stats?type=dashboard-stats` → Should return stats

- [ ] Check dashboard
  - [ ] Navigate to `/nimda/ai-quality`
  - [ ] Verify super_admin access control works
  - [ ] Check metrics display (may show mock data if no interactions yet)

### Production Deployment

- [ ] Create deployment PR
- [ ] Code review completed
- [ ] Migrations tested in staging
- [ ] Deploy to production
  - [ ] Monitor Sentry/error tracking
  - [ ] Monitor database performance
  - [ ] Check API response times

## Post-Deployment (Week 1)

### Monitoring

- [ ] Daily dashboard check
  - [ ] Any critical alerts?
  - [ ] Are interactions being recorded?
  - [ ] Confidence scores making sense?

- [ ] Monitor metrics (3 points per day)
  - [ ] Morning: Check overnight interactions
  - [ ] Afternoon: Check daily trends
  - [ ] Evening: Review problem cases

- [ ] Track performance
  - [ ] API response time: Should be < 500ms
  - [ ] Database queries: Should be < 100ms
  - [ ] Dashboard load time: Should be < 2s

### Data Validation

- [ ] Verify data is being recorded
  ```sql
  SELECT COUNT(*) FROM ai_interactions;  -- Should be > 0 after 24h
  ```

- [ ] Verify intent patterns have usage
  ```sql
  SELECT intent_key, usage_count FROM ai_intent_patterns 
  WHERE usage_count > 0 
  ORDER BY usage_count DESC;
  ```

- [ ] Verify confidence distribution
  ```sql
  SELECT 
    FLOOR(confidence / 10) * 10 as confidence_bucket,
    COUNT(*) as count
  FROM ai_interactions
  GROUP BY confidence_bucket
  ORDER BY confidence_bucket;
  ```

### Team Training

- [ ] Share documentation with team
  - [ ] AI_QUALITY_ASSESSMENT_SYSTEM.md → Engineering
  - [ ] AI_QUALITY_IMPLEMENTATION_GUIDE.md → Developers
  - [ ] AI_QUALITY_SUMMARY.md → Product Team

- [ ] Hold team meeting
  - [ ] Review metrics and targets
  - [ ] Explain dashboard navigation
  - [ ] Set up on-call rotation for alerts

## Post-Deployment (Week 2-4)

### Refine Quality Targets

- [ ] Analyze actual intent distribution
  - [ ] Are targets realistic?
  - [ ] Adjust if needed

- [ ] Set per-intent thresholds
  - [ ] tax_obligations_query: 95%
  - [ ] zus_amount_query: 95%
  - [ ] vat_amount_query: 95%
  - [ ] etc.

- [ ] Configure alert thresholds
  - [ ] When to alert: < 85% success rate
  - [ ] Who to notify: Engineering lead
  - [ ] Escalation: If < 80%, disable auto-send

### Optimization

- [ ] Identify problem intents (< 85% success)
  - [ ] Review responses
  - [ ] Add better keywords
  - [ ] Adjust confidence threshold
  - [ ] Re-monitor

- [ ] Identify frequently asked questions
  - [ ] Ensure intents cover them
  - [ ] Add patterns if needed

- [ ] Optimize response time
  - [ ] Target: P95 < 3000ms
  - [ ] If exceeding: Profile AI model

### Documentation

- [ ] Create playbook for improving intents (link to doc)
- [ ] Document quality targets (spreadsheet)
- [ ] Set up weekly/monthly review schedule

## Ongoing (Monthly)

### Dashboard Review

- [ ] Check metrics dashboard
  - [ ] Success rates by intent
  - [ ] Response times
  - [ ] Error rates
  - [ ] Unknown intent rate

- [ ] Review alert log
  - [ ] Were alerts accurate?
  - [ ] Were they actionable?
  - [ ] Any false positives?

### Model Evaluation

- [ ] Average confidence calibrated?
- [ ] Are high-confidence responses approved more?
- [ ] Are low-confidence responses rejected?

### Process Improvement

- [ ] Any bottlenecks in the workflow?
- [ ] Are accountants spending too much time reviewing?
- [ ] Can we auto-send higher confidence threshold?

## Rollback Plan

If something goes wrong:

### Option 1: Disable Auto-Send (Temporary)
```typescript
await fetch('/api/ai-stats', {
  method: 'POST',
  body: JSON.stringify({
    action: 'update-setting',
    key: 'ai_enable_auto_reply',
    value: 'false',
  })
})
```
All AI responses will require accountant approval.

### Option 2: Revert Dashboard
```bash
git revert <dashboard-commit>
pnpm build && git push
```
Dashboard will be unavailable, but AI continues working.

### Option 3: Full Rollback
```bash
git revert <migration-commit>
# Run reverse migration in Supabase
pnpm build && git push
```
Back to state before deployment.

## Success Criteria

After deployment (Week 1):

- ✓ Dashboard is accessible at `/nimda/ai-quality`
- ✓ Data is being recorded (> 100 interactions)
- ✓ Metrics are calculating correctly
- ✓ No critical errors in Sentry
- ✓ API response time < 500ms
- ✓ Team has been trained

After 1 month:

- ✓ Quality targets identified per intent
- ✓ Problem intents identified and being improved
- ✓ Dashboard is being used daily
- ✓ Accountant feedback is being tracked
- ✓ At least 1 successful intent improvement cycle completed

## Support & Questions

**Dashboard not showing data?**
- Check: Is data being recorded? (`SELECT COUNT(*) FROM ai_interactions`)
- Check: Are filters too restrictive? (Try "all" date range)
- Check: Is user super_admin role?

**API errors?**
- Check: Are field names correct? (See implementation guide)
- Check: Is interactionId valid UUID?
- Check: Is companyId valid?

**Performance issues?**
- Check: Database query times
- Check: API endpoint latency
- Consider: Adding indexes for common queries

---

**Questions?** 
- Contact: Engineering Lead
- Slack: #ai-quality
- Docs: `/docs/AI_QUALITY_*.md`
