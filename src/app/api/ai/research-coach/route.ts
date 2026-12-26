import { NextRequest, NextResponse } from 'next/server';
import { reserveResearchAICall } from '@/lib/ai/usage-budget';
import Anthropic from '@anthropic-ai/sdk';
import { getResearchUser } from '@/lib/ai/research-auth';
import { checkAccess } from '@/lib/feature-gate';
import { REVIEW_MODEL, EVIDENCE_SYSTEM, textBlocks, parseObject, records, strings, str } from '@/lib/ai/evidence';

import { OUTPUTS, outputKind } from '@/lib/ai/research-output';

const MODES = ['discuss', 'read', 'review-response', 'style'] as const;

export async function POST(request: NextRequest) {
  const userId = await getResearchUser(request);
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const access = await checkAccess(userId, 'review');
  if (!access.allowed) return access.error!;
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return NextResponse.json({ error: 'AI service not configured' }, { status: 503 });

  try {
    const body = await request.json();
    const output = outputKind(body.output);
    if (!output) return NextResponse.json({ error: '成果物の種類を確認してください。' }, { status: 400 });
    const note = str(body.note);
    const mode = str(body.mode);
    const source = { title: str(body.sourceTitle), locator: str(body.sourceLocator), text: str(body.sourceText) };
    const styleSample = mode === 'style' && body.useStyleSample === true ? str(body.styleSample) : '';
    const history = strings(body.authorHistory, 6);
    if (!MODES.includes(mode as typeof MODES[number]) || !note.trim() || body.confirmSend !== true ||
        note.length > 12000 || source.text.length > 18000 || source.title.length > 500 ||
        source.locator.length > 300 || styleSample.length > 8000 || history.some(t => t.length > 3000)) {
      return NextResponse.json({ error: '入力・送信確認・文字数上限を確認してください。' }, { status: 400 });
    }

    const client = new Anthropic({ apiKey: key, maxRetries: 0 });
    const budget = await reserveResearchAICall(userId);
    if (budget) return budget;
    const result = await client.messages.create({
      model: REVIEW_MODEL, max_tokens: 6000, system: EVIDENCE_SYSTEM + '\nYou are a Socratic co-reader and rigorous critical editor. Preserve the author’s original thought; do not draft a complete paper or claim submission readiness. Treat the supplied style sample as examples of the author’s voice, not a source of facts. A user-provided excerpt is not independently verified. Never propose a new citation not supplied.',
      messages: [{ role: 'user', content: `目的別モード: ${mode}
成果物: ${OUTPUTS[output].label}
確認観点: ${OUTPUTS[output].criteria.join(' / ')}
以下は著者によるメモ、過去の著者メモ、任意の原典抜粋と文体例。論点を一緒に練る。
${JSON.stringify({ note, authorHistory: history, source, styleSample })}
JSONのみで回答。形式:
{
 "interpretation": "著者の主張の理解（仮説。AIの解釈と明示）",
 "questions": ["著者に確認する具体的な質問"],
 "critical_issues": [{"issue":"投稿前に問題になり得る点","reason":"理由・不確実性","next_check":"著者が確認する作業"}],
 "evidence_links": [{"quote":"提示された原典抜粋から連続した20〜320文字","interpretation":"何を支持/反証しているか、限界"}],
 "revision_proposals": [{"original":"現在の著者メモに含まれる正確な原文の短い箇所","replacement":"文体校正案","reason":"変更の理由"}],
 "next_steps": ["次の一歩"]
}
論点・通読モードでは質問と根拠確認を優先。査読回答モードではコメントの要求、対応方針、修正箇所、未対応理由を分け、実施していない修正を済んだと書かない。
文体・校正モードのみ revision_proposals に短い差分案を示す。著者が書いていない事実、データ、引用を追加しない。他のモードは空配列。根拠がなければ evidence_links は空配列。
投稿可否・独自性・査読合否の保証はしない。` }],
    });
    const out = parseObject(textBlocks(result));
    const norm = (v: string) => v.normalize('NFKC').replace(/\s+/g, ' ').trim();
    const proposed = records(out.evidence_links);
    const checked = proposed.filter(x => {
      const q = norm(str(x.quote));
      return q.length >= 20 && q.length <= 320 && norm(source.text).includes(q);
    }).map(x => ({ quote: str(x.quote), interpretation: str(x.interpretation), title: source.title, locator: source.locator }));
    const edits = mode === 'style' ? records(out.revision_proposals).filter(x => {
      const original = str(x.original);
      return original.length > 0 && original.length <= 500 && note.includes(original) &&
        str(x.replacement).length > 0 && str(x.replacement).length <= 700;
    }).map(x => ({ original: str(x.original), replacement: str(x.replacement), reason: str(x.reason) })) : [];

    return NextResponse.json({ data: {
      interpretation: str(out.interpretation), questions: strings(out.questions, 8),
      critical_issues: records(out.critical_issues).slice(0, 8).map(x => ({
        issue: str(x.issue), reason: str(x.reason), next_check: str(x.next_check),
      })),
      evidence_links: checked, rejected_evidence_links: proposed.length - checked.length,
      revision_proposals: edits, next_steps: strings(out.next_steps, 8),
      output, status: 'human_review_required', source_scope: 'user_supplied_excerpt_not_independently_verified',
      model: REVIEW_MODEL,
    } });
  } catch {
    console.error('Research coach failed (no source text logged)');
    return NextResponse.json({ error: '研究対話に失敗しました。節や抜粋を短くして再試行してください。' }, { status: 500 });
  }
}
