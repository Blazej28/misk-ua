-- Wycofanie 131: usuwa historię rozmów z MiSKĄ (aplikacja wraca do pamiętania rozmowy tylko w karcie przeglądarki)
drop table if exists public.miska_chat_history;
