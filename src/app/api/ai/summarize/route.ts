import { NextRequest, NextResponse } from 'next/server';
import { reserveResearchAICall } from '@/lib/ai/usage-budget';
import { getResearchUser } from '@/lib/ai/research-auth';
import { generateSummary } from '@/lib/ai/client';
import { createServiceClient } from '@/lib/supabase/server';
import { logActivityServer } from '@/lib/activity-logger-server';

export async function POST(request: NextRequest) {
  const userId = await getResearchUser(request);
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { abstract, title, paper_id } = await request.json().catch(() => ({}));

  if (typeof abstract !== 'string' || typeof title !== 'string' || !abstract.trim() || !title.trim() || abstract.length > 18000 || title.length > 1000) {
    return NextResponse.json({ error: 'Title and abstract are required' }, { status: 400 });
  }

  try {
    const budget = await reserveResearchAICall(userId);
    if (budget) return budget;
    const summary = await generateSummary(abstract, title);

    if (!summary) {
      return NextResponse.json(
        { error: 'AI summarization failed. Check your ANTHROPIC_API_KEY.' },
        { status: 500 }
      );
    }

    // Update paper record if paper_id provided
    if (paper_id) {
      const supabase = createServiceClient();
      await supabase
        .from('papers')
        .update({
          ai_summary_ja: summary.summary_ja,
          ai_summary_en: summary.summary_en,
          ai_key_findings: summary.key_findings,
        })
        .eq('id', paper_id)
        .eq('user_id', userId);
    }

    // Log activity (fire-and-forget)
    logActivityServer(userId, 'summarize', 'paper', paper_id || undefined, {
      title,
    });

    return NextResponse.json({ data: summary });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Summarization failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
