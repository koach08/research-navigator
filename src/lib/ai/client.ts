import Anthropic from '@anthropic-ai/sdk';
import { EXTRACTION_MODEL, EVIDENCE_SYSTEM, textBlocks, parseObject, str, strings } from './evidence';

let clientInstance: Anthropic | null = null;

export function getAnthropicClient(apiKey?: string): Anthropic | null {
  const key = apiKey || process.env.ANTHROPIC_API_KEY;
  if (!key) return null;

  // Do not put a user-supplied BYOK client in a shared singleton.
  if (apiKey) return new Anthropic({ apiKey: key, maxRetries: 0 });
  if (!clientInstance) {
    clientInstance = new Anthropic({ apiKey: key, maxRetries: 0 });
  }
  return clientInstance;
}

export async function generateSummary(
  abstract: string,
  title: string,
  apiKey?: string
): Promise<{ summary_ja: string; summary_en: string; key_findings: string[] } | null> {
  const client = getAnthropicClient(apiKey);
  if (!client || !abstract?.trim()) return null;

  const message = await client.messages.create({
    model: EXTRACTION_MODEL,
    max_tokens: 4096,
    system: EVIDENCE_SYSTEM,
    messages: [
      {
        role: 'user',
        content: `以下の学術論文のアブストラクトを分析してください。

タイトル: ${title}
アブストラクト: ${abstract}

以下のJSON形式で回答してください（JSONのみ、他のテキストは不要）:
{
  "summary_ja": "日本語での3行要約（研究目的、方法、主な知見）",
  "summary_en": "English summary in 3 sentences (purpose, method, key findings)",
  "key_findings": ["知見1", "知見2", "知見3"]
}`,
      },
    ],
  });

  try {
    const result = parseObject(textBlocks(message));
    return { summary_ja: str(result.summary_ja), summary_en: str(result.summary_en), key_findings: strings(result.key_findings) };
  } catch {
    return null;
  }
}
