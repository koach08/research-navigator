'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from '@/hooks/use-auth';

interface UsageInfo {
  used: number;
  limit: number;
}

interface LicenseState {
  plan: 'free' | 'pro';
  isPro: boolean;
  activatedAt: string | null;
  hasKey: boolean;
  usage: {
    search: UsageInfo;
    projects: UsageInfo;
  };
  loading: boolean;
}

const EMPTY: LicenseState = {
  plan: 'free', isPro: false, activatedAt: null, hasKey: false,
  usage: { search: { used: 0, limit: 10 }, projects: { used: 0, limit: 2 } },
  loading: false,
};

export function useLicense() {
  const { user, loading: authLoading } = useAuth();
  const userId = user?.id;
  const seq = useRef(0);
  const [result, setResult] = useState<{ userId: string; license: LicenseState } | null>(null);

  const fetchLicense = useCallback(async () => {
    const request = ++seq.current;
    if (!userId) return;
    let license = EMPTY;
    try {
      const res = await fetch('/api/license/verify', { headers: { 'x-user-id': userId } });
      if (res.ok) license = { ...await res.json(), loading: false };
    } catch {
      // Unknown entitlement is not a Pro entitlement.
    }
    if (request === seq.current) setResult({ userId, license });
  }, [userId]);

  useEffect(() => {
    void Promise.resolve().then(fetchLicense);
    return () => { seq.current++; };
  }, [fetchLicense]);

  const current = result?.userId === userId ? result?.license : null;
  return {
    ...(current ?? EMPTY),
    loading: authLoading || (!!userId && !current),
    refresh: fetchLicense,
  };
}
