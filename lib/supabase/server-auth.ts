/**
 * Opcje auth dla każdego klienta supabase-js tworzonego na serwerze (service role, token osoby).
 *
 * Domyślne autoRefreshToken: true w Node uruchamia przy każdym kliencie setInterval co 30 s, którego nic nie
 * zatrzymuje: timer trzyma klienta w pamięci na zawsze (~11 KB) i co 30 s go „budzi”. Klienta tworzymy w każdym
 * żądaniu, więc w długo żyjącej instancji serwera pamięć rosła z każdym żądaniem (test).
 * Serwer nie ma sesji Supabase Auth do odświeżania – logowanie MiSK to własne ciasteczko (lib/auth/session-token.ts).
 */
export const SERVER_AUTH = { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } as const
