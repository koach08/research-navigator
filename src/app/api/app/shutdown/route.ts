import { NextRequest, NextResponse } from 'next/server';
import { getResearchUser } from '@/lib/ai/research-auth';

export async function POST(request: NextRequest) {
  const userId = await getResearchUser(request);
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  return NextResponse.json({ error: 'Server shutdown is disabled. Sign out instead.' }, { status: 410 });
}
