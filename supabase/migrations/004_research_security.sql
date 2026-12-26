-- Apply before exposing the research AI endpoints. Service role only:
-- ordinary authenticated clients must not alter anyone's usage counter.
REVOKE EXECUTE ON FUNCTION public.increment_usage(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increment_usage(uuid, text, text) TO service_role;
ALTER FUNCTION public.increment_usage(uuid, text, text) SET search_path = public, pg_temp;

-- Restrict direct client-side database access, including existing invalid links.
DROP POLICY IF EXISTS "Users CRUD own project_papers" ON public.project_papers;
CREATE POLICY "Users CRUD own project_papers" ON public.project_papers
 FOR ALL TO authenticated
 USING (EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_id AND p.user_id = auth.uid())
    AND EXISTS (SELECT 1 FROM public.papers p WHERE p.id = paper_id AND p.user_id = auth.uid()))
 WITH CHECK (EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_id AND p.user_id = auth.uid())
    AND EXISTS (SELECT 1 FROM public.papers p WHERE p.id = paper_id AND p.user_id = auth.uid()));
