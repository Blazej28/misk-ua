# Security Checklist - SuperKsięgowa

Pełna lista kontroli bezpieczeństwa dla bazy danych i aplikacji.

## 📋 RLS (Row Level Security)

### Current Status: ⚠️ IN PROGRESS

- [ ] **Migracja wykonana** - `scripts/migrate-enable-rls-all-tables.sql`
- [ ] **RLS włączony** na wszystkich tabelach (verify: `SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname = 'public'`)
- [ ] **Polityki zainstalowane** - Service role + Authenticated users + Specific roles
- [ ] **Verification Tests PASSED** - 8/8 tests z `docs/RLS_VERIFICATION_TESTS.sql`
- [ ] **Data Isolation Verified** - Users z różnych firm nie widzą nawzajem danych
- [ ] **Production Deployment** - RLS wdrożony na prod

### Tabele Wymagające RLS (Priority)

**🔴 CRITICAL - Wrażliwe dane użytkownika**
- [ ] `public.intent_usage_logs` - Logi interakcji użytkownika
- [ ] `public.client_notifications` - Notyfikacje dla klienta
- [ ] `public.notification_history` - Historia powiadomień

**🟠 HIGH - Dane biznesowe**
- [ ] `public.invoices` - Faktury
- [ ] `public.documents` - Dokumenty
- [ ] `public.companies` - Dane firm
- [ ] `public.accounting_profiles` - Profile księgowych
- [ ] `public.tax_obligations` - Zobowiązania podatkowe

**🟡 MEDIUM - Konfiguracja**
- [ ] `public.message_templates` - Szablony wiadomości
- [ ] `public.conversations` - Rozmowy
- [ ] `public.monthly_checklists` - Checklisty
- [ ] `public.ksef_integrations` - Konfiguracja KSeF

---

## 🔐 GRANT Statements & Role Permissions

### Current Status: ⚠️ NEEDS REVIEW

**Wymagane Audyty:**

- [ ] Service role permissions - powinien mieć SELECT/INSERT/UPDATE/DELETE na wszystkich tabelach
  ```sql
  SELECT * FROM information_schema.role_table_grants 
  WHERE grantee = 'service_role';
  ```

- [ ] Authenticated role permissions - powinien być ograniczony (głównie SELECT)
  ```sql
  SELECT * FROM information_schema.role_table_grants 
  WHERE grantee = 'postgres' OR grantee = 'authenticated';
  ```

- [ ] Anon role permissions - powinien mieć ZERO dostępu do danych wrażliwych
  ```sql
  SELECT * FROM information_schema.role_table_grants 
  WHERE grantee = 'anon';
  ```

**Wymagane GRANT Statements:**

```sql
-- Service Role (Backend operations)
GRANT USAGE ON SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO service_role;

-- Authenticated Users (Frontend access - kontrolowany przez RLS)
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT INSERT, UPDATE, DELETE ON 
  public.client_notifications,
  public.monthly_checklists,
  public.checklist_items
TO authenticated;

-- Anon Users (should have NO access - controlled by RLS)
-- Celowo: nie dajemy dostępu anonimowym
```

---

## 🛡️ API Security

### Current Status: ⚠️ NEEDS REVIEW

- [ ] **JWT Validation** - Wszystkie API endpoints weryfikują JWT token
  ```typescript
  // Sprawdź: lib/supabase/server.ts
  const user = await auth.getUser();
  if (!user) return Response.unauthorized();
  ```

- [ ] **Service Role Usage** - Service role używany TYLKO w backend operations
  ```typescript
  // ✅ Correct - Backend logging
  const sr = createServiceRoleClient();
  sr.from('intent_usage_logs').insert(log);
  
  // ❌ Wrong - Frontend trying to log
  // const client = createClientComponent();
  // client.from('intent_usage_logs').insert(log);
  ```

- [ ] **Company Isolation** - Każdy request filtruje po company_id użytkownika
  ```typescript
  const userCompanies = await getUserCompanies(userId);
  const filtered = data.filter(d => userCompanies.includes(d.company_id));
  ```

- [ ] **Input Validation** - Wszystkie inputy są validowane
  ```typescript
  const schema = z.object({
    company_id: z.string().uuid(),
    invoice_number: z.string().min(1),
  });
  ```

- [ ] **SQL Injection Prevention** - Wszędzie używane prepared statements
  ```typescript
  // ✅ Safe
  supabase.from('invoices').select().eq('id', id);
  
  // ❌ Dangerous (never do this)
  // database.query(`SELECT * FROM invoices WHERE id = '${id}'`);
  ```

---

## 📊 Audit Logging

### Current Status: ⚠️ INCOMPLETE

**Tabele Audit Log:**
- [ ] `public.audit_logs` - Centralne logi zmian
- [ ] `public.intent_usage_logs` - Logi intencji użytkownika
- [ ] `public.activity_logs` - Logi aktywności

**Wymagane Informacje w Audit Log:**
- [ ] `timestamp` - Kiedy
- [ ] `user_id` - Kto
- [ ] `company_id` - Której firmy
- [ ] `action` (CREATE/READ/UPDATE/DELETE)
- [ ] `table_name` - Która tabela
- [ ] `record_id` - Który rekord
- [ ] `old_values` - Stare dane (dla UPDATE/DELETE)
- [ ] `new_values` - Nowe dane (dla UPDATE/INSERT)
- [ ] `ip_address` - IP użytkownika
- [ ] `user_agent` - Browser/Client info

**Wymagane Triggers:**
- [ ] Trigger na `invoices` tabeli
- [ ] Trigger na `documents` tabeli
- [ ] Trigger na `company_users` tabeli (zmiany dostępu)
- [ ] Trigger na `ksef_integrations` tabeli (zmiany konfiguracji)

---

## 🔐 Sensitive Data Protection

### Current Status: ⚠️ NEEDS IMPLEMENTATION

- [ ] **Encryption at Rest**
  - [ ] KSeF tokens szyfrowane w bazie
  - [ ] API keys szyfrowane
  - [ ] Hasła szyfrowane (bcrypt minimum)

- [ ] **Encryption in Transit**
  - [ ] HTTPS enforced everywhere
  - [ ] TLS 1.2+ required

- [ ] **PII Protection**
  - [ ] NIP numbers - dostęp ograniczony
  - [ ] Email addresses - logowanie do audit log
  - [ ] Phone numbers - dostęp ograniczony
  - [ ] Passwords - nigdy w logach

- [ ] **Data Retention**
  - [ ] Logs usuwane po 90 dniach (compliance)
  - [ ] Test data usuwane z prod
  - [ ] Backups szyfrowane

---

## 🚨 Security Incidents

### Current Status: 📋 MONITORING

**Alerty Ustawić:**
- [ ] Niezdane login attempts (> 5 w 5 minut)
- [ ] Masowe SELECTy na sensytywnych tabelach
- [ ] INSERT do audit_logs z NULL user_id
- [ ] DELETE na production data
- [ ] Zmiany w RLS politykach

**Monitoring Tools:**
- [ ] Supabase Logs - monitoruj dla RLS violations
- [ ] Sentry - catch errors w aplikacji
- [ ] CloudWatch - monitor database performance

---

## 👥 Access Control

### Current Status: ✅ CONFIGURED

- [x] **Role-Based Access Control (RBAC)**
  - [x] `admin` - Full access
  - [x] `accountant` - Firmy assigned, full access
  - [x] `client` - Only own data read-only

- [ ] **Company-Level Isolation**
  - [ ] Users z Company A nie mogą dostać do Company B danych
  - [ ] Każdy query zawiera filtr `company_id`
  - [ ] RLS enforcement na DB level

- [ ] **User Status Checks**
  - [ ] Blocked users nie mogą się logować
  - [ ] Inactive users nie mogą pisać danych
  - [ ] Expired passwords force reset

---

## 🧪 Testing

### Current Status: ⚠️ NEEDS IMPLEMENTATION

**Wymagane Testy:**
- [ ] Unit tests - RLS policies
  ```typescript
  test('User A cannot read User B company data', async () => {
    // Setup: User A in Company A, User B in Company B
    // Assert: User A SELECT returns empty for Company B data
  });
  ```

- [ ] Integration tests - API endpoints
  ```typescript
  test('GET /invoices returns only company invoices', async () => {
    // Auth as Company A user
    // Assert: Response only has Company A invoices
  });
  ```

- [ ] Load tests - Database performance
  - [ ] 1000 concurrent users reading invoices
  - [ ] RLS policy performance < 100ms

- [ ] Security tests - Penetration testing
  - [ ] SQLi attempts blocked
  - [ ] Unauthorized access rejected
  - [ ] Rate limiting works

---

## 📝 Documentation

### Current Status: ✅ IN PROGRESS

- [x] RLS Audit Documentation - `docs/SECURITY_RLS_AUDIT.md`
- [x] Quick Fix Guide - `docs/RLS_QUICK_FIX.md`
- [x] Verification Tests - `docs/RLS_VERIFICATION_TESTS.sql`
- [x] This Checklist - `docs/SECURITY_CHECKLIST.md`

**Wymagane Dokumenty:**
- [ ] Security Policy - `docs/SECURITY_POLICY.md`
- [ ] Incident Response Plan - `docs/INCIDENT_RESPONSE.md`
- [ ] Backup & Recovery Plan - `docs/BACKUP_RECOVERY.md`
- [ ] API Security Guide - `docs/API_SECURITY.md`

---

## 📅 Quarterly Review Schedule

- [ ] Q2 2026 - RLS Implementation ✅ (to now)
- [ ] Q3 2026 - Grant audit & production deployment
- [ ] Q4 2026 - Penetration testing & incident simulations
- [ ] Q1 2027 - Compliance audit (GDPR, local regulations)

---

## Contact & Escalation

**Security Issues:** Zgłoś na DEV team
**Urgent (P0):** Security@company.com
**Normal (P1-P2):** GitHub Issue z tag `security`

**Last Updated:** 2026-06-04
**Status:** ⚠️ In Progress
**Next Review:** 2026-06-11

