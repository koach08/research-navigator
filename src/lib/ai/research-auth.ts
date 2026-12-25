import { createServerClient } from '@supabase/ssr';
import type { NextRequest } from 'next/server';

// Never trust a caller-controlled x-user-id on service-role endpoints.
export async function getResearchUser(request: NextRequest): Promise<string | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  try {
    const supabase = createServerClient(url, key, {
      cookies: { getAll: () => request.cookies.getAll(), setAll: () => {} },
    });
    const { data: { user }, error } = await supabase.auth.getUser();
    const claimed = request.headers.get('x-user-id');
    if (error || !user || (claimed && claimed !== user.id)) return null;
    return user.id;
  } catch {
    return null;
  }
}
