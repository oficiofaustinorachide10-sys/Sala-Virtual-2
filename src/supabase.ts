import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';

export interface AppUser {
  uid: string;
  displayName: string | null;
  email: string | null;
  photoURL: string | null;
}

const rawUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() || '';
const rawAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() || '';

function isValidSupabaseUrl(value: string): boolean {
  if (!value || value.includes('MY_') || value.includes('YOUR_')) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isValidAnonKey(value: string): boolean {
  if (!value || value.includes('MY_') || value.includes('YOUR_')) return false;
  return value.length >= 20;
}

export const isSupabaseConfigured: boolean =
  isValidSupabaseUrl(rawUrl) && isValidAnonKey(rawAnonKey);

let client: SupabaseClient | null = null;
if (isSupabaseConfigured) {
  try {
    client = createClient(rawUrl, rawAnonKey, {
      auth: {
        flowType: 'pkce',
        detectSessionInUrl: true,
        persistSession: true,
        autoRefreshToken: true,
      },
    });
  } catch (err) {
    console.error('Supabase initialization error:', err);
    client = null;
  }
}

export const supabase: SupabaseClient | null = client;

export function requireSupabase(): SupabaseClient {
  if (!supabase) {
    throw new Error(
      'Supabase não configurado. Defina VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY.'
    );
  }
  return supabase;
}

export function mapSupabaseUser(user: User | null | undefined): AppUser | null {
  if (!user) return null;
  const meta = (user.user_metadata || {}) as Record<string, unknown>;
  const fullName =
    (typeof meta.full_name === 'string' && meta.full_name.trim()) ||
    (typeof meta.name === 'string' && meta.name.trim()) ||
    user.email?.split('@')[0] ||
    null;
  const photoURL =
    (typeof meta.avatar_url === 'string' && meta.avatar_url.trim()) ||
    (typeof meta.picture === 'string' && meta.picture.trim()) ||
    null;

  return {
    uid: user.id,
    displayName: fullName,
    email: user.email ?? null,
    photoURL,
  };
}

export function onAuthChange(callback: (user: AppUser | null) => void): () => void {
  if (!supabase) {
    callback(null);
    return () => {};
  }

  let active = true;

  supabase.auth
    .getSession()
    .then(({ data }) => {
      if (!active) return;
      callback(mapSupabaseUser(data.session?.user));
    })
    .catch(() => {
      if (!active) return;
      callback(null);
    });

  const {
    data: { subscription },
  } = supabase.auth.onAuthStateChange((_event, session) => {
    if (!active) return;
    callback(mapSupabaseUser(session?.user));
  });

  return () => {
    active = false;
    subscription.unsubscribe();
  };
}

export async function signInWithGoogle(): Promise<void> {
  const sb = requireSupabase();
  const redirectUrl = `${window.location.origin}${window.location.pathname}${window.location.search}`;
  const { error } = await sb.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: redirectUrl,
      queryParams: {
        prompt: 'select_account',
      },
    },
  });
  if (error) {
    throw error;
  }
}

export async function signOutUser(): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.auth.signOut();
  if (error) {
    throw error;
  }
}
