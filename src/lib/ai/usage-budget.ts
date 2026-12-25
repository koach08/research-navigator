import { NextResponse } from 'next/server';
import { createServiceClient } from '@/lib/supabase/server';

// Reserve each attempted upstream call atomically; never call the provider
// if the counter cannot be checked. This is a call cap, not a currency cap.
export async function reserveResearchAICall(userId: string): Promise<NextResponse | null> {
  const limit = Number(process.env.RESEARCH_AI_MONTHLY_CALL_LIMIT ?? '60');
  if (!Number.isSafeInteger(limit) || limit < 0 || limit === 0) {
    return NextResponse.json({ error: 'AI利用上限の設定により停止中です。' }, { status: 503 });
  }
  try {
    const { data, error } = await createServiceClient().rpc('increment_usage', {
      p_user_id: userId, p_feature: 'research_ai_calls',
      p_period: new Date().toISOString().slice(0, 7),
    });
    if (error || !Number.isSafeInteger(data) || data < 1) {
      return NextResponse.json({ error: 'AI利用回数を確認できません。管理者に確認してください。' }, { status: 503 });
    }
    if (data > limit) return NextResponse.json({ error: '今月のAI呼び出し上限に達しました。', limit }, { status: 429 });
    return null;
  } catch {
    return NextResponse.json({ error: 'AI利用回数を確認できません。' }, { status: 503 });
  }
}
