import { NextRequest, NextResponse } from 'next/server';
import { reserveResearchAICall } from '@/lib/ai/usage-budget';
import Anthropic from '@anthropic-ai/sdk';
import { searchSemanticScholar } from '@/lib/api-clients/semantic-scholar';
import { searchOpenAlex } from '@/lib/api-clients/openalex';
import { logActivityServer } from '@/lib/activity-logger-server';
import { checkAccess } from '@/lib/feature-gate';
import type { SearchResult } from '@/types/paper';
import { getResearchUser } from '@/lib/ai/research-auth';
import { MAX_MANUSCRIPT, EXTRACTION_MODEL, REVIEW_MODEL, EVIDENCE_SYSTEM, textBlocks, parseObject, safeQueries, sourceList, validPaperEvidence, strings, str, records, journalCandidates } from '@/lib/ai/evidence';

export async function POST(request: NextRequest) {
  const userId = await getResearchUser(request);
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const access = await checkAccess(userId, 'review');
  if (!access.allowed) return access.error!;

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return NextResponse.json({ error: 'ANTHROPIC_API_KEY not configured' }, { status: 500 });
  }

  const { text, confirmSend } = await request.json().catch(() => ({}));
  if (confirmSend !== true) return NextResponse.json({ error: '外部AI・文献検索への送信確認が必要です。' }, { status: 400 });
  if (typeof text !== 'string' || !text.trim()) {
    return NextResponse.json({ error: 'Text is required' }, { status: 400 });
  }

  if (text.length > MAX_MANUSCRIPT) {
    return NextResponse.json({ error: '原稿が長すぎます。6万文字以内の章・節に分けてください。全文読了とは扱いません。' }, { status: 413 });
  }
  try {
    const client = new Anthropic({ apiKey, maxRetries: 0 });

    // Step 1: Extract key claims, methodology, and generate search queries
    const budget = await reserveResearchAICall(userId);
    if (budget) return budget;
    const extractionMessage = await client.messages.create({
      model: EXTRACTION_MODEL,
      max_tokens: 4096,
      system: EVIDENCE_SYSTEM,
      messages: [
        {
          role: 'user',
          content: `あなたは学術論文の査読者です。以下の研究テキストから、主要な主張、方法論、研究課題を抽出し、関連する先行研究を見つけるための検索クエリを生成してください。

テキスト:
${text}

以下のJSON形式で回答してください（JSONのみ）:
{
  "title_guess": "この研究のタイトル推測",
  "research_questions": ["研究課題1", "研究課題2"],
  "key_claims": ["主要な主張1", "主要な主張2", "主要な主張3"],
  "methodology": "使用されている研究方法の概要",
  "field": "研究分野",
  "search_queries": [
    {
      "query": "英語の検索クエリ（先行研究検索用）",
      "purpose": "何を探すためのクエリか（日本語）"
    }
  ]
}

search_queries は最大6個。一般的な概念・方法の語のみ。この研究の独自性を検証するために、類似研究や関連する先行研究を幅広く検索できるクエリにしてください。`,
        },
      ],
    });

    const raw = parseObject(textBlocks(extractionMessage));
    const extraction = {
      title_guess: str(raw.title_guess), research_questions: strings(raw.research_questions),
      key_claims: strings(raw.key_claims), methodology: str(raw.methodology, '未記載'),
      field: str(raw.field, '未確認'), search_queries: safeQueries(raw.search_queries),
    };
    if (!extraction.search_queries.length) {
      return NextResponse.json({ error: '検証できる一般的な検索語を抽出できませんでした。テーマを短く整理してください。' }, { status: 422 });
    }

    // Step 2: Search for related work using generated queries
    const searchPromises = (extraction.search_queries || []).map(
      async (sq: { query: string; purpose: string }) => {
        const [s2Result, oaResult] = await Promise.allSettled([
          searchSemanticScholar(sq.query, { limit: 8 }),
          searchOpenAlex(sq.query, { limit: 8 }),
        ]);

        const results: SearchResult[] = [];
        if (s2Result.status === 'fulfilled') results.push(...s2Result.value.results);
        if (oaResult.status === 'fulfilled') results.push(...oaResult.value.results);

        // DOI dedup
        const seen = new Set<string>();
        const unique = results.filter(r => {
          if (r.doi) {
            const key = r.doi.toLowerCase();
            if (seen.has(key)) return false;
            seen.add(key);
          }
          return true;
        });

        return {
          query: sq.query,
          purpose: sq.purpose,
          papers: unique.slice(0, 6),
        };
      }
    );

    const searchResults = await Promise.allSettled(searchPromises);
    const queryResults = searchResults
      .filter((r): r is PromiseFulfilledResult<{
        query: string;
        purpose: string;
        papers: SearchResult[];
      }> => r.status === 'fulfilled')
      .map(r => r.value);

    // Collect all papers and deduplicate globally
    const allPapers = queryResults.flatMap(qr => qr.papers);
    const globalSeen = new Set<string>();
    const uniquePapers = allPapers.filter(p => {
      const key = p.doi?.toLowerCase() || `${p.title.toLowerCase().slice(0, 50)}`;
      if (globalSeen.has(key)) return false;
      globalSeen.add(key);
      return true;
    });

    const topPapers = uniquePapers.slice(0, 25);

    if (!topPapers.some(p => p.abstract && p.abstract.length >= 20)) {
      return NextResponse.json({ error: '要旨を確認できる先行研究が得られませんでした。独自性や引用を推測せず、検索条件または原典を確認してください。' }, { status: 422 });
    }

    // Step 3: Critical review (preliminary, abstract evidence only)
    const nextBudget = await reserveResearchAICall(userId);
    if (nextBudget) return nextBudget;
    const reviewMessage = await client.messages.create({
      model: REVIEW_MODEL,
      max_tokens: 8192,
      system: EVIDENCE_SYSTEM,
      messages: [
        {
          role: 'user',
          content: `あなたは経験豊富な学術査読者です。以下の研究テキストと、検索で見つかった関連文献リストに基づいて、詳細な査読レビューを行ってください。

## 研究テキスト:
${text}

## 抽出された情報:
- 研究課題: ${extraction.research_questions?.join(', ') || 'N/A'}
- 主要な主張: ${extraction.key_claims?.join(', ') || 'N/A'}
- 方法論: ${extraction.methodology || 'N/A'}
- 分野: ${extraction.field || 'N/A'}

## 関連文献リスト:
${sourceList(topPapers)}

以下のJSON形式で回答してください（JSONのみ）:
{
  "research_positioning": "この研究が学術分野でどこに位置づけられるか。どの研究の流れに属し、どのギャップを埋めようとしているか（3-5文）",
  "originality_explanation": "独自性の仮説、反証候補、未確認の範囲。数値採点や査読合否予測はしない。",
  "comparison_with_prior_work": [
    {
      "paper_index": 1,
      "paper_title": "リストの完全一致タイトル",
      "evidence_quote": "提示された要旨からそのまま抜き出した20〜320文字",
      "similarity": "どこが類似しているか",
      "difference": "どこが異なるか",
      "relation": "complementary | overlapping | extending | contrasting"
    }
  ],
  "strengths": [
    {
      "point": "強みのポイント",
      "explanation": "なぜこれが強みか（1-2文）"
    }
  ],
  "improvements": [
    {
      "point": "改善提案のポイント",
      "explanation": "具体的にどう改善すべきか（1-2文）",
      "priority": "high | medium | low"
    }
  ],
  "papers_to_cite": [
    {
      "paper_index": 1,
      "paper_title": "リストの完全一致タイトル",
      "evidence_quote": "提示された要旨からそのまま抜き出した20〜320文字",
      "reason": "なぜ引用すべきか（1文）"
    }
  ],
  "overall_assessment": "総合的な評価コメント（3-5文）"
}

採点や採否予測はしない。要旨で支持される仮説と原典通読が必要な論点を分ける。
paper_index・paper_title・evidence_quote が一致する場合のみ比較・引用候補を作る。根拠がなければ空配列。
方法の妥当性、代替説明、反証可能性、限界、研究倫理、構造と結論のつながりについて厳しく改善案を挙げる。
原稿にない結果を補わず、改善点は著者が確認できる質問・行動にする。`,
        },
      ],
    });

    const review = parseObject(textBlocks(reviewMessage));
    const proposed = [...records(review.comparison_with_prior_work), ...records(review.papers_to_cite)];
    const enrichPaperRef = (ref: Record<string, unknown>) => {
      const paper = topPapers[(ref.paper_index as number) - 1];
      return {
        ...ref, paper_title: paper.title, title: paper.title, authors: paper.authors,
        year: paper.year, doi: paper.doi, venue: paper.venue, is_open_access: paper.is_open_access,
        pdf_url: paper.pdf_url, citation_count: paper.citation_count,
        evidence_scope: 'abstract_excerpt_only',
      };
    };
    const enrichedComparisons = records(review.comparison_with_prior_work)
      .filter(ref => validPaperEvidence(ref, topPapers))
      .map(ref => enrichPaperRef({ ...ref, similarity: str(ref.similarity), difference: str(ref.difference),
        relation: ['complementary','overlapping','extending','contrasting'].includes(str(ref.relation)) ? ref.relation : 'complementary' }));
    const enrichedCitations = records(review.papers_to_cite)
      .filter(ref => validPaperEvidence(ref, topPapers))
      .map(ref => enrichPaperRef({ ...ref, reason: str(ref.reason) }));
    const evidence = {
      scope: 'abstract_excerpt_only', retrieved: topPapers.length,
      with_abstract: topPapers.filter(p => !!p.abstract).length,
      grounded_references: enrichedComparisons.length + enrichedCitations.length,
      rejected_references: proposed.length - enrichedComparisons.length - enrichedCitations.length,
      submission_status: 'human_review_required',
      model: REVIEW_MODEL,
    };

    // Log activity
    logActivityServer(userId, 'review_query', 'review', undefined, {
      text_length: text.length,
      evidence_scope: evidence.scope,
      related_papers_found: topPapers.length,
    });

    return NextResponse.json({
      data: {
        extraction: {
          title_guess: extraction.title_guess,
          research_questions: extraction.research_questions,
          key_claims: extraction.key_claims,
          methodology: extraction.methodology,
          field: extraction.field,
        },
        review: {
          research_positioning: str(review.research_positioning, '未確認'),
          originality_score: null,
          originality_explanation: str(review.originality_explanation, '全文・研究方法の確認が必要です。'),
          comparison_with_prior_work: enrichedComparisons,
          strengths: records(review.strengths).map(x => ({ point: str(x.point), explanation: str(x.explanation) })),
          improvements: records(review.improvements).map(x => ({ point: str(x.point), explanation: str(x.explanation), priority: ['high','medium','low'].includes(str(x.priority)) ? x.priority : 'high' })),
          papers_to_cite: enrichedCitations,
          overall_assessment: str(review.overall_assessment, '人による追加検証が必要です。'),
        },
        search_queries: extraction.search_queries,
        related_papers_count: topPapers.length,
        evidence,
        journal_candidates: journalCandidates(topPapers),
      },
    });
  } catch (error) {
    console.error('Review analysis failed (no manuscript logged)');
    return NextResponse.json({ error: '査読支援に失敗しました。原稿を短い節に分けて再試行してください。' }, { status: 500 });
  }
}
