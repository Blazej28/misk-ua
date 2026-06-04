-- =====================================================
-- AI INTENT PATTERNS - SEED DATA
-- Run this script in Supabase SQL Editor AFTER migrate-ai-tables.sql
-- =====================================================

-- Drop existing patterns to refresh
DELETE FROM ai_intent_patterns;

-- Add answer_template column if it doesn't exist
ALTER TABLE ai_intent_patterns ADD COLUMN IF NOT EXISTS answer_template TEXT;
ALTER TABLE ai_intent_patterns ADD COLUMN IF NOT EXISTS min_confidence INTEGER DEFAULT 50;

-- Insert all AI intent patterns with templates
INSERT INTO ai_intent_patterns (intent_key, name, description, keywords, example_phrases, action_key, answer_template, priority, min_confidence, is_active) VALUES

-- 1. Tax obligations query (general)
('tax_obligations_query', 
 'Pytanie o wszystkie płatności', 
 'Klient pyta, ile ma łącznie do zapłaty.',
 '["ile do zapłaty", "co mam zapłacić", "płatności", "zaległości", "podatki", "do zapłaty", "ile mam zapłacić", "ile razem", "ile łącznie", "suma"]'::jsonb,
 '["Ile mam do zapłaty?", "Co mam zapłacić?", "Jakie mam zaległości?", "Ile łącznie do zapłaty?"]'::jsonb,
 'get_unpaid_tax_obligations',
 'Sprawdziłem płatności dla {{company_name}}. Do zapłaty są następujące zobowiązania: {{obligations_list}}. Łącznie: {{total_amount}} zł.',
 10, 60, true),

-- 2. ZUS query
('zus_amount_query',
 'Pytanie o ZUS',
 'Klient pyta o składki ZUS do zapłaty.',
 '["zus", "składki zus", "ile zus", "zus do zapłaty", "społeczne", "zdrowotna", "skladki"]'::jsonb,
 '["Ile mam ZUS?", "Ile ZUS do zapłaty?", "Jaka składka ZUS?", "Kiedy płacę ZUS?"]'::jsonb,
 'get_unpaid_tax_obligations',
 'Sprawdziłem ZUS dla {{company_name}}. {{obligations_list}}',
 10, 70, true),

-- 3. VAT query
('vat_amount_query',
 'Pytanie o VAT',
 'Klient pyta o VAT do zapłaty.',
 '["vat", "ile vat", "vat do zapłaty", "podatek vat"]'::jsonb,
 '["Ile mam VAT?", "Ile VAT do zapłaty?", "Jaki VAT?"]'::jsonb,
 'get_unpaid_tax_obligations',
 'Sprawdziłem VAT dla {{company_name}}. {{obligations_list}}',
 10, 70, true),

-- 4. PIT query
('pit_amount_query',
 'Pytanie o PIT',
 'Klient pyta o PIT do zapłaty.',
 '["pit", "zaliczka pit", "podatek dochodowy", "ile pit"]'::jsonb,
 '["Ile mam PIT?", "Jaki PIT do zapłaty?", "Ile podatku dochodowego?"]'::jsonb,
 'get_unpaid_tax_obligations',
 'Sprawdziłem PIT dla {{company_name}}. {{obligations_list}}',
 10, 70, true),

-- 5. CIT query
('cit_amount_query',
 'Pytanie o CIT',
 'Klient pyta o CIT do zapłaty.',
 '["cit", "podatek cit", "ile cit", "zaliczka cit"]'::jsonb,
 '["Ile mam CIT?", "Jaki CIT do zapłaty?"]'::jsonb,
 'get_unpaid_tax_obligations',
 'Sprawdziłem CIT dla {{company_name}}. {{obligations_list}}',
 10, 70, true),

-- 6. Missing documents query
('missing_documents_query',
 'Pytanie o brakujące dokumenty',
 'Klient pyta, czego brakuje w dokumentach.',
 '["czego brakuje", "brakujące dokumenty", "czy wszystko wysłałem", "czy są braki", "brakuje faktur", "co jeszcze", "jakie dokumenty"]'::jsonb,
 '["Czego brakuje?", "Czy wysłałem wszystko?", "Jakie dokumenty jeszcze potrzebujecie?"]'::jsonb,
 'get_missing_documents',
 'Sprawdziłem dokumenty za {{period}} dla {{company_name}}. Brakuje: {{missing_documents_list}}.',
 9, 65, true),

-- 7. Month ready confirmation
('month_ready_confirmation',
 'Klient potwierdza komplet dokumentów',
 'Klient informuje, że wysłał wszystkie dokumenty za miesiąc.',
 '["to już wszystkie dokumenty", "wszystko wysłałem", "komplet", "nie mam więcej dokumentów", "wszystkie faktury wysłane", "to wszystko", "koniec dokumentów"]'::jsonb,
 '["To wszystkie dokumenty", "Wysłałem już wszystko", "Komplet za ten miesiąc"]'::jsonb,
 'mark_month_ready_for_accounting',
 'Dziękuję. Oznaczam miesiąc {{period}} jako gotowy do księgowania dla firmy {{company_name}}. Jeśli księgowa zauważy braki, dostaniesz informację.',
 8, 60, true),

-- 8. Why such ZUS amount
('why_zus_amount',
 'Dlaczego taki ZUS',
 'Klient pyta, skąd taka wysokość składki ZUS.',
 '["dlaczego taki zus", "czemu taki zus", "czemu zus jest taki wysoki", "skąd taka składka", "wysoki zus"]'::jsonb,
 '["Dlaczego taki ZUS?", "Czemu ZUS jest taki wysoki?", "Skąd taka składka?"]'::jsonb,
 'faq_answer_requires_context',
 'Wysokość ZUS zależy m.in. od rodzaju składek, okresu prowadzenia działalności, podstawy składki i ewentualnych ulg. Mogę przygotować wyjaśnienie na podstawie Twoich danych, ale jeśli sprawa wymaga interpretacji, odpowiedź powinna zatwierdzić księgowa.',
 7, 55, true),

-- 9. Why such tax amount
('why_tax_amount',
 'Dlaczego taki podatek',
 'Klient pyta, skąd taka wysokość podatku.',
 '["dlaczego taki podatek", "czemu taki podatek", "skąd taki pit", "skąd taki vat", "dlaczego tyle do zapłaty", "wysoki podatek"]'::jsonb,
 '["Dlaczego taki podatek?", "Skąd taki PIT?", "Czemu tyle do zapłaty?"]'::jsonb,
 'faq_answer_requires_context',
 'Wysokość podatku zależy od przychodów, kosztów, formy opodatkowania, VAT oraz dokumentów zaksięgowanych w danym miesiącu. Przygotuję wyjaśnienie na podstawie danych firmy i przekażę je do zatwierdzenia księgowej, jeśli pewność odpowiedzi będzie zbyt niska.',
 7, 55, true),

-- 10. Cost not allowed
('cost_not_allowed',
 'Dlaczego coś nie może być kosztem',
 'Klient pyta, dlaczego wydatek nie może być kosztem.',
 '["dlaczego to nie może być kosztem", "czemu nie koszt", "czy to może być kosztem", "nie wrzucone w koszty", "odliczyć"]'::jsonb,
 '["Dlaczego to nie może być kosztem?", "Czy mogę to odliczyć?", "Czemu nie wrzuciliście w koszty?"]'::jsonb,
 'faq_answer_requires_accountant_approval',
 'Nie każdy wydatek można automatycznie zaliczyć do kosztów. Zależy to od związku wydatku z działalnością, rodzaju dokumentu, danych na fakturze i przepisów podatkowych. Przygotuję propozycję odpowiedzi dla księgowej do zatwierdzenia.',
 7, 50, true),

-- 11. Car expense question
('car_expense_question',
 'Faktury za auto',
 'Klient pyta o koszty związane z samochodem.',
 '["auto", "samochód", "paliwo", "faktury za auto", "koszty auta", "ubezpieczenie auta", "polisa", "serwis auta"]'::jsonb,
 '["Czy paliwo jest kosztem?", "Jak rozliczyć auto?", "Co z fakturą za serwis?"]'::jsonb,
 'faq_answer_requires_accountant_approval',
 'Koszty samochodu mogą być rozliczane różnie w zależności od sposobu używania auta, własności pojazdu, leasingu, VAT oraz limitów podatkowych. Przygotuję odpowiedź dla księgowej do zatwierdzenia.',
 7, 50, true),

-- 12. Leasing cost question
('leasing_cost_question',
 'Leasing a koszty',
 'Klient pyta o rozliczenie leasingu.',
 '["leasing", "rata leasingu", "czemu leasing", "wysoki leasing", "mało kosztów", "amortyzacja"]'::jsonb,
 '["Dlaczego leasing tak mało obniża podatek?", "Jak rozliczyć leasing?"]'::jsonb,
 'faq_answer_requires_accountant_approval',
 'Leasing nie zawsze w całości obniża podatek w sposób, którego klient się spodziewa. Znaczenie mają m.in. część kapitałowa, odsetkowa, VAT, limity i sposób użytkowania pojazdu. Przygotuję propozycję wyjaśnienia dla księgowej.',
 7, 50, true),

-- 13. Foreign subscription
('foreign_subscription_missing',
 'Subskrypcje zagraniczne',
 'Klient pyta o subskrypcje zagraniczne lub przesyła dokument z takiej usługi.',
 '["chatgpt", "openai", "canva", "google", "meta", "facebook", "microsoft", "apple", "subskrypcja", "zagraniczna faktura", "netflix", "spotify"]'::jsonb,
 '["Mam fakturę za ChatGPT", "Czy Canva może być kosztem?", "Subskrypcja Google"]'::jsonb,
 'detect_foreign_subscription_document',
 'Widzę, że może chodzić o subskrypcję zagraniczną. Takie dokumenty często są pomijane, a mogą mieć znaczenie dla rozliczenia. Dodaj fakturę lub potwierdzenie z danej usługi, jeśli dotyczy tego miesiąca.',
 6, 60, true),

-- 14. Accountant contact
('accountant_contact',
 'Kontakt z księgową',
 'Klient chce porozmawiać z księgową bezpośrednio.',
 '["chcę porozmawiać z księgową", "kontakt z księgową", "niech księgowa odpowie", "potrzebuję księgowej", "zadzwonić do księgowej", "połącz z księgową"]'::jsonb,
 '["Chcę porozmawiać z księgową", "Proszę o kontakt z księgową", "Niech księgowa odpowie"]'::jsonb,
 'escalate_to_accountant',
 'Przekazuję sprawę do księgowej. Odpowie po sprawdzeniu danych.',
 5, 70, true),

-- 15. Payment deadline
('payment_deadline',
 'Termin płatności',
 'Klient pyta o termin płatności podatków.',
 '["termin", "kiedy zapłacić", "do kiedy", "termin płatności", "deadline"]'::jsonb,
 '["Do kiedy muszę zapłacić?", "Jaki jest termin płatności?", "Kiedy upływa termin?"]'::jsonb,
 'get_payment_deadlines',
 'Terminy płatności dla {{company_name}}: {{deadlines_list}}.',
 8, 65, true),

-- 16. Document upload
('document_upload',
 'Przesłanie dokumentu',
 'Klient przesyła dokument lub informuje o przesyłce.',
 '["przesyłam", "wysyłam", "załączam", "oto faktura", "dokument", "faktura"]'::jsonb,
 '["Przesyłam fakturę", "Wysyłam dokumenty", "Załączam rachunek"]'::jsonb,
 'handle_document_upload',
 'Dziękuję za dokument. Został zapisany i przekazany do weryfikacji.',
 5, 70, true),

-- 17. Company selection required
('company_selection_required',
 'Wymagany wybór firmy',
 'Użytkownik ma wiele firm i trzeba dopytać, której dotyczy sprawa.',
 '[]'::jsonb,
 '[]'::jsonb,
 'ask_company_selection',
 'Widzę, że masz więcej niż jedną firmę. Której firmy dotyczy Twoje pytanie? {{company_list}}',
 1, 100, true),

-- 18. Unknown intent
('unknown_intent',
 'Nierozpoznana intencja',
 'Nie udało się rozpoznać intencji wiadomości.',
 '[]'::jsonb,
 '[]'::jsonb,
 'escalate_to_accountant',
 'Nie mam wystarczającej pewności, żeby odpowiedzieć automatycznie. Przygotuję sprawę dla księgowej.',
 0, 100, true),

-- 19. PPE/PPK query
('ppe_ppk_query',
 'Pytanie o PPE/PPK',
 'Klient pyta o składki PPE lub PPK.',
 '["ppe", "ppk", "pracownicze plany", "emerytalne"]'::jsonb,
 '["Ile mam PPE?", "Jaka składka PPK?"]'::jsonb,
 'get_unpaid_tax_obligations',
 'Sprawdziłem PPE/PPK dla {{company_name}}. {{obligations_list}}',
 10, 70, true),

-- 20. PFRON query
('pfron_query',
 'Pytanie o PFRON',
 'Klient pyta o składki PFRON.',
 '["pfron"]'::jsonb,
 '["Ile mam PFRON?", "Jaka składka PFRON?"]'::jsonb,
 'get_unpaid_tax_obligations',
 'Sprawdziłem PFRON dla {{company_name}}. {{obligations_list}}',
 10, 70, true),

-- 21. Greeting
('greeting',
 'Powitanie',
 'Klient wita się bez konkretnego pytania.',
 '["cześć", "hej", "dzień dobry", "siema", "witam", "hello", "hi"]'::jsonb,
 '["Cześć", "Dzień dobry", "Hej"]'::jsonb,
 'send_greeting',
 'Dzień dobry! Jestem asystentem AI Twojej Super Księgowej. Jak mogę Ci pomóc? Możesz zapytać o ZUS, VAT, PIT lub wysłać zdjęcie dokumentu.',
 1, 80, true),

-- 22. Help request
('help_request',
 'Prośba o pomoc',
 'Klient prosi o pomoc lub instrukcję.',
 '["pomoc", "help", "jak", "instrukcja", "co mogę"]'::jsonb,
 '["Pomoc", "Help", "Jak to działa?", "Co mogę zrobić?"]'::jsonb,
 'send_help',
 'Twoja Super Księgowa - Pomoc\n\nMożesz:\n- Zapytać "ile ZUS?" lub "ile VAT?"\n- Zapytać "ile mam do zapłaty?"\n- Wysłać zdjęcie faktury lub paragonu\n- Zapytać o status rozliczenia\n\nJak mogę Ci pomóc?',
 2, 80, true),

-- 23. Insurance policy query
('insurance_query',
 'Zapytanie o polisę ubezpieczeniową',
 'Klient pyta o swoją polisę, numer polisy, kiedy wygasa, ile kosztuje',
 '["polisa", "ubezpieczenie", "OC", "AC", "autocasco", "wygasa", "składka", "numer polisy", "agent", "towarzystwo"]'::jsonb,
 '["Kiedy wygasa moje OC?", "Jaki jest numer mojej polisy?", "Polisa nr 123456", "Ile wynosi moja składka?", "Dane agenta ubezpieczeniowego"]'::jsonb,
 'insurance_query',
 'Sprawdzam Twoje polisy ubezpieczeniowe...',
 80, 55, true),

-- 24. Monthly payments query (including insurance)
('monthly_payments_query',
 'Co mam zapłacić w tym miesiącu',
 'Klient pyta co ma zapłacić w bieżącym miesiącu — podatki i polisy',
 '["co zapłacić", "ile zapłacić", "płatności", "termin płatności", "ten miesiąc", "bieżący miesiąc", "do zapłaty", "co muszę zapłacić"]'::jsonb,
 '["Co mam zapłacić w tym miesiącu?", "Jakie mam płatności?", "Ile muszę zapłacić?", "Terminy płatności", "Co jest do zapłaty?"]'::jsonb,
 'monthly_payments_query',
 'Sprawdzam Twoje płatności na ten miesiąc...',
 90, 60, true)

ON CONFLICT (intent_key) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  keywords = EXCLUDED.keywords,
  example_phrases = EXCLUDED.example_phrases,
  action_key = EXCLUDED.action_key,
  answer_template = EXCLUDED.answer_template,
  priority = EXCLUDED.priority,
  min_confidence = EXCLUDED.min_confidence,
  is_active = EXCLUDED.is_active,
  updated_at = NOW();

-- Verification
SELECT intent_key, name, priority, min_confidence, is_active 
FROM ai_intent_patterns 
ORDER BY priority DESC, intent_key;
