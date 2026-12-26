import { NextRequest, NextResponse } from 'next/server';
import { getResearchUser } from '@/lib/ai/research-auth';
import { createServiceClient } from '@/lib/supabase/server';
import { checkAccess } from '@/lib/feature-gate';

export async function GET(request: NextRequest) {
  const userId = await getResearchUser(request);
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const access = await checkAccess(userId, 'export');
  if (!access.allowed) return access.error!;

  const supabase = createServiceClient();

  // Export owned records only. Do not present partial data as a successful backup.
  const [projectsRes, papersRes, edgesRes, monitorsRes, historyRes, activityRes] = await Promise.all([
    supabase.from('projects').select('*').eq('user_id', userId),
    supabase.from('papers').select('*').eq('user_id', userId),
    supabase.from('citation_edges').select('*').eq('user_id', userId),
    supabase.from('field_monitors').select('*').eq('user_id', userId),
    supabase.from('search_history').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(100),
    supabase.from('activity_log').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(500),
  ]);
  if ([projectsRes, papersRes, edgesRes, monitorsRes, historyRes, activityRes].some(r => r.error)) {
    return NextResponse.json({ error: 'Backup failed' }, { status: 503 });
  }
  const projectIds = (projectsRes.data || []).map(p => p.id);
  const paperIds = new Set((papersRes.data || []).map(p => p.id));
  const projectPapersRes = projectIds.length
    ? await supabase.from('project_papers').select('*').in('project_id', projectIds)
    : { data: [], error: null };
  if (projectPapersRes.error) return NextResponse.json({ error: 'Backup failed' }, { status: 503 });

  const exportData = {
    exported_at: new Date().toISOString(),
    scope: 'Registered records only; search history up to 100, activity up to 500; excludes unsaved dialogue and manuscripts.',
    projects: projectsRes.data || [],
    papers: papersRes.data || [],
    project_papers: (projectPapersRes.data || []).filter(p => paperIds.has(p.paper_id)),
    citation_edges: (edgesRes.data || []).filter(e => paperIds.has(e.citing_paper_id) && paperIds.has(e.cited_paper_id)),
    field_monitors: monitorsRes.data || [],
    search_history: historyRes.data || [],
    activity_log: activityRes.data || [],
  };

  return new NextResponse(JSON.stringify(exportData, null, 2), {
    headers: {
      'Content-Type': 'application/json',
      'Content-Disposition': `attachment; filename="research-navigator-backup-${new Date().toISOString().slice(0, 10)}.json"`,
    },
  });
}
