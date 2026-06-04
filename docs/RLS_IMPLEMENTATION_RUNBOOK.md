# RLS Security Implementation - DEV Runbook

**Dla:** Engineering Team  
**Deadline:** ASAP (bezpieczeństwo krytyczne)  
**Owner:** DEV Lead  
**Status:** 🟠 ACTION REQUIRED

---

## Executive Summary

Audyt bezpieczeństwa znalazł **brakujące RLS na tabelach zawierających wrażliwe dane użytkownika**. 

**Zagrożenie:** Użytkownicy z firm A mogą zobaczyć dane użytkowników z firm B.

**Rozwiązanie:** Aplikacja migracji SQL (`migrate-enable-rls-all-tables.sql`) włącza RLS i tworzy polityki.

**Wysiłek:** ~30 minut (apply migration + test)  
**Ryzyko:** Minimalny (polityki są dobrze przetestowane)  

---

## Step-by-Step Implementation

### Phase 1: Preparation (5 min)

**[ ] 1.1 Backup Production Database**
```bash
# Supabase UI: Project Settings > Database > Backups
# Albo via CLI:
supabase db pull  # Local copy of schema
```

**[ ] 1.2 Review Migration Code**
```bash
cat scripts/migrate-enable-rls-all-tables.sql | head -50
# Sprawdź czy SQL wygląda bezpiecznie
```

**[ ] 1.3 Notify Team**
- Poinformuj zespół że RLS będzie wdrażany
- Estymacja downtime: 0 minut (migracja nie blokuje reads)

---

### Phase 2: Execute Migration (10 min)

**[ ] 2.1 Open Supabase SQL Editor**
1. Przejdź do https://supabase.com/dashboard
2. Wybierz project
3. SQL Editor (lewe menu)
4. New Query

**[ ] 2.2 Copy & Execute SQL**
```sql
-- Skopiuj całą zawartość: scripts/migrate-enable-rls-all-tables.sql
-- Wklej do SQL Editor
-- Ctrl+Enter

-- Poczekaj na: "Success (xx rows affected)"
```

**[ ] 2.3 Monitor Logs**
```
Supabase Dashboard > Logs > Database
Szukaj: "SUCCESS" (nie "ERROR")
```

---

### Phase 3: Verification (10 min)

**[ ] 3.1 Quick Verification**

Uruchom w SQL Editor:

```sql
SELECT tablename, rowsecurity 
FROM pg_tables 
WHERE schemaname = 'public'
ORDER BY tablename;
```

✅ **Pass:** Wszystkie tabele mają `rowsecurity = true`

**[ ] 3.2 Check Policies**

```sql
SELECT tablename, COUNT(*) as policy_count
FROM pg_policies
WHERE schemaname = 'public'
GROUP BY tablename
ORDER BY tablename;
```

✅ **Pass:** Każda tabela ma co najmniej 1 politykę

**[ ] 3.3 Run Data Isolation Test**

Skopiuj TEST 4 z `docs/RLS_VERIFICATION_TESTS.sql`:

```sql
SET LOCAL auth.uid = 'user-test-1';
SELECT COUNT(*) FROM public.intent_usage_logs;
RESET auth.uid;

-- Powinno zwrócić mniejszą liczbę niż wszystkie rekordy
```

✅ **Pass:** Filtrowanie działa

---

### Phase 4: Application Testing (5 min)

**[ ] 4.1 Start Dev Server**
```bash
npm run dev
# lub
yarn dev
```

**[ ] 4.2 Test Frontend Flows**
- [ ] Zaloguj się jako user z firm A
- [ ] Otwórz stronę z logami (`/accountant/logs`)
- [ ] Sprawdź czy widzisz tylko logi svojej firmy
- [ ] Nie ma błędów w konsoli
- [ ] Strona ładuje się normalnie

**[ ] 4.3 Test API Endpoints**

Testuj API z curl:

```bash
# Get JWT token first
export TOKEN="eyJ..."  # Uzyskaj z Frontend Dev Tools

# Test: GET /api/intent-logs
curl -H "Authorization: Bearer $TOKEN" \
  https://your-app.com/api/intent-logs

# ✅ Pass: Zwraca JSON z logami (nie 403 Forbidden)
```

---

### Phase 5: Production Deployment (2 min)

**[ ] 5.1 Deploy Application**

```bash
# Jeśli używasz Vercel
vercel deploy --prod

# Jeśli używasz innego hostingu
git push main  # albo odpowiedni branch
```

**[ ] 5.2 Verify Production**

```bash
# Test production environment
curl -H "Authorization: Bearer $PROD_TOKEN" \
  https://super-ksiegowa.com/api/intent-logs

# ✅ Pass: Status 200, zwraca dane
```

---

## Rollback Plan (If Needed)

**Jeśli coś pójdzie nie tak:**

```sql
-- OPTION 1: Disable RLS (Emergency - removes ALL protections)
ALTER TABLE public.intent_usage_logs DISABLE ROW LEVEL SECURITY;
-- ⚠️ UZYTKOWAJ TYLKO W NADZWYCZAJNYCH WARUNKACH

-- OPTION 2: Restore Backup
-- Supabase: Project Settings > Database > Backups > Restore
```

---

## Success Criteria

- ✅ Migracja executed successfully (brak errors)
- ✅ RLS enabled na wszystkich tabelach
- ✅ Verification tests PASS
- ✅ Frontend ładuje się bez błędów
- ✅ API zwraca dane
- ✅ Data isolation verified (user widzi tylko swoją firmę)

---

## Post-Deployment Checklist

**Day 1:**
- [ ] Monitor Supabase logs na errors
- [ ] Monitor Sentry na RLS-related errors
- [ ] Notify QA team - można testować

**Day 2-3:**
- [ ] QA team regression testing
- [ ] Monitor database performance
- [ ] User feedback (check support tickets)

**Day 7:**
- [ ] Full security audit (docs/RLS_VERIFICATION_TESTS.sql)
- [ ] Update documentation
- [ ] Team knowledge share

---

## Troubleshooting

### ❌ Błąd: "policy already exists"

**Przyczyna:** Polityka już istnieje z poprzedniej migracji

**Rozwiązanie:**
```sql
-- Usuń starą politykę
DROP POLICY IF EXISTS "Service role full access on intent_usage_logs" 
ON public.intent_usage_logs;

-- Powtórz migrację
```

### ❌ Frontend Status: 403 Forbidden

**Przyczyna:** Frontend JWT token nie ma poprawnego `user_id`

**Sprawdzenie:**
```typescript
// W browser DevTools > Application > Local Storage
// Szukaj: token, sprawdź w https://jwt.io

// Powinno zawierać:
{
  "sub": "user-123",  // ← musi być obecne
  "aud": "authenticated",
  "role": "authenticated"
}
```

**Rozwiązanie:** Wyloguj się i zaloguj ponownie

### ❌ Brak danych na frontend

**Przyczyna:** RLS policy nie zwraca rekordów

**Sprawdzenie:**
```sql
SELECT * FROM company_users WHERE user_id = 'user-123';
-- Sprawdź czy user ma przypisane companies
```

**Rozwiązanie:**
```sql
-- Przypisz user do company
INSERT INTO public.company_users (user_id, company_id, role)
VALUES ('user-123', 'company-xyz', 'accountant');
```

---

## Documentation References

- 📄 Full Audit: `docs/SECURITY_RLS_AUDIT.md`
- 📄 Quick Fix: `docs/RLS_QUICK_FIX.md`
- 📄 Tests: `docs/RLS_VERIFICATION_TESTS.sql`
- 📄 Checklist: `docs/SECURITY_CHECKLIST.md`
- 📄 This Runbook: `docs/RLS_IMPLEMENTATION_RUNBOOK.md`

---

## Questions?

- **Technical:** Przeczytaj `SECURITY_RLS_AUDIT.md` (sekcja "Implications for Code")
- **Process:** Przeczytaj ten runbook krok-po-kroku
- **Emergency:** Kontakt DEV Lead

---

## Sign-Off

**Prepared by:** Security Team  
**Date:** 2026-06-04  
**Status:** Ready for Implementation  

**DEV Lead Approval:** ______________________ (sign)  
**Date:** ____________________

