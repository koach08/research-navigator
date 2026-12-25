// Fixed, bounded criteria shared by the author-led UI and coach API.
// Selecting a format changes questions, not evidence requirements or authority.
export const OUTPUTS = {
  article: { label: '論文', criteria: ['研究課題と独自性の根拠', '方法・分析の妥当性と再現性', '先行研究・反証・限界', '投稿先の実際の規程と査読対応'] },
  book: { label: '著書・章', criteria: ['読者と中心的な論旨', '章の構成・前後の整合', '事例・引用の根拠と権利', '結論と著者の独自の論考'] },
  report: { label: '研究報告書', criteria: ['目的・依頼事項・対象範囲', '分析・根拠・不確実性', '結論と実行可能な提案の区別', '報告先の要件・データ保護'] },
  essay: { label: 'レポート・論考', criteria: ['問い・対象読者・課題要件', '主張と先行研究・反証の関係', '論理構成・具体例・根拠', '独自の分析・引用と表現の確認'] },
} as const;
export type OutputKind = keyof typeof OUTPUTS;
export function outputKind(value: unknown): OutputKind | null {
  if (value === undefined) return 'article'; // backwards-compatible only
  return typeof value === 'string' && Object.hasOwn(OUTPUTS, value) ? value as OutputKind : null;
}
