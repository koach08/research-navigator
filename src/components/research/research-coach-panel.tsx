'use client';
import { useState } from 'react';
import { OUTPUTS, type OutputKind } from '@/lib/ai/research-output';

type Reply = {
  interpretation: string; questions: string[];
  critical_issues: { issue: string; reason: string; next_check: string }[];
  evidence_links: { quote: string; interpretation: string; title: string; locator: string }[];
  rejected_evidence_links: number;
  revision_proposals: { original: string; replacement: string; reason: string }[];
  next_steps: string[]; model: string; status: string;
};
type Turn = { output: OutputKind; projectTitle: string; note: string; mode: string; sourceTitle: string; sourceLocator: string; sourceText: string; reply: Reply };
const inputClass = 'w-full bg-zinc-900 border border-zinc-700 rounded p-2 text-sm text-white';
const modes = [
  ['discuss', '論点・構造を対話で固める'], ['read', '先行研究・分析結果を一緒に読む'],
  ['review-response', '査読コメントへの対応を検討'], ['style', '自分の文体を保つ差分校正'],
];

export function ResearchCoachPanel({ userId }: { userId: string | undefined }) {
  const [mode, setMode] = useState('discuss');
  const [output, setOutput] = useState<OutputKind>('article');
  const [projectTitle, setProjectTitle] = useState('');
  const [note, setNote] = useState('');
  const [sourceTitle, setSourceTitle] = useState('');
  const [sourceLocator, setSourceLocator] = useState('');
  const [sourceText, setSourceText] = useState('');
  const [styleSample, setStyleSample] = useState('');
  const [useStyleSample, setUseStyleSample] = useState(false);
  const [confirmSend, setConfirmSend] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const currentTurns = turns.filter(t => t.output === output && t.projectTitle === projectTitle.trim());

  async function submit() {
    if (!userId || !note.trim() || !confirmSend || loading) return;
    setLoading(true); setError(''); setConfirmSend(false);
    try {
      const response = await fetch('/api/ai/research-coach', {
        method: 'POST', headers: {'Content-Type': 'application/json', 'x-user-id': userId},
        body: JSON.stringify({ mode, output, note, sourceTitle, sourceLocator, sourceText, useStyleSample,
          styleSample: useStyleSample && mode === 'style' ? styleSample : '',
          authorHistory: currentTurns.slice(-6).map(t => t.note.slice(0,3000)), confirmSend }),
      });
      const json = await response.json();
      if (!response.ok || !json.data) throw new Error(json.error || '対話に失敗しました');
      setTurns(t => [...t, { mode, output, projectTitle: projectTitle.trim(), note, sourceTitle, sourceLocator, sourceText, reply: json.data }]);
      setNote(''); setConfirmSend(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : '対話に失敗しました');
    } finally { setLoading(false); }
  }
  function exportNotes() {
    const lines = ['# Research dialogue — 著者の記録', '', '成果物: ' + OUTPUTS[output].label, 'プロジェクト: ' + (projectTitle.trim() || '無題'), 'AIの提案は未検証。著者の原文と分離。', ''];
    currentTurns.forEach((t,i) => {
      lines.push(`## Round ${i+1} — ${t.mode}`, '### 著者の原文', t.note, '',
        '### 著者が提示した原典抜粋（独立検証なし）', t.sourceTitle, t.sourceLocator, t.sourceText, '',
        '### AIの暫定解釈', t.reply.interpretation, '',
        '### 問い', ...t.reply.questions.map(q => '- '+q),
        '### 批判的検討', ...t.reply.critical_issues.map(x => `- ${x.issue}: ${x.reason} / 確認: ${x.next_check}`),
        '### 抜粋と一致した引用候補', ...t.reply.evidence_links.map(x => `- ${x.title} ${x.locator}: “${x.quote}” / 解釈: ${x.interpretation}`),
        '### 文体修正候補（自動適用なし）', ...t.reply.revision_proposals.map(x => `- 原文: ${x.original}\n  提案: ${x.replacement}\n  理由: ${x.reason}`),
        '### 次の作業', ...t.reply.next_steps.map(x => '- '+x), '');
    });
    const url = URL.createObjectURL(new Blob([lines.join('\n')], {type: 'text/markdown;charset=utf-8'}));
    const a = document.createElement('a'); a.href = url; a.download = 'research-dialogue-' + output + '.md'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <details className="bg-zinc-800/50 border border-zinc-700/50 rounded-lg p-4 mb-6" open>
    <summary className="cursor-pointer text-sm font-semibold text-zinc-100">著者主導の研究対話・通読・査読対応</summary>
    <p className="text-xs text-zinc-400 mt-2 mb-3">著者の原文を変えずに記録し、AIは質問、反証、確認作業、短い差分案を提示します。入力欄ではOSの音声入力も利用できます。履歴はこの画面内のみ。終了前にMarkdownで保存してください。</p>
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="block text-xs text-zinc-300">成果物
          <select value={output} disabled={loading} onChange={e => { if ((note.trim() || sourceTitle || sourceLocator || sourceText || styleSample) && !window.confirm('未送信の入力を破棄して成果物を切り替えますか？ 保存していない原文がある場合はキャンセルしてください。')) return; setOutput(e.target.value as OutputKind); setConfirmSend(false); setNote(''); setSourceTitle(''); setSourceLocator(''); setSourceText(''); setStyleSample(''); setUseStyleSample(false); }} className={inputClass}>
            {Object.entries(OUTPUTS).map(([v,profile]) => <option key={v} value={v}>{profile.label}</option>)}
          </select>
        </label>
        <label className="block text-xs text-zinc-300">プロジェクト名（この画面内のみ）
          <input value={projectTitle} disabled={loading} onChange={e => { setProjectTitle(e.target.value); setConfirmSend(false); }} maxLength={120} placeholder="例：論文A、著書の第2章" className={inputClass}/>
        </label>
      </div>
      <div className="border border-zinc-700 rounded p-2">
        <p className="text-xs text-zinc-300">この成果物の確認観点（自動採点ではありません）</p>
        <ul className="list-disc pl-5 text-xs text-zinc-400">{OUTPUTS[output].criteria.map(x => <li key={x}>{x}</li>)}</ul>
        <p className="text-xs text-zinc-500 mt-1">成果物・プロジェクト名ごとに対話履歴を分離。切り替え前に未送信の入力を保存してください。</p>
      </div>
      <label className="block text-xs text-zinc-300">目的
        <select value={mode} disabled={loading} onChange={e => { setMode(e.target.value); setConfirmSend(false); }} className={inputClass}>
          {modes.map(([v,l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </label>
      <label className="block text-xs text-zinc-300">自分の考え・質問・分析結果（または査読コメントと自分の対応案）
        <textarea value={note} disabled={loading} onChange={e=>{setNote(e.target.value); setConfirmSend(false);}} maxLength={12000} rows={5} className={inputClass} />
      </label>
      <div className="space-y-2">
        <p className="text-xs text-zinc-300">原典の該当箇所（任意・引用候補を照合するための入力）</p>
        <input value={sourceTitle} disabled={loading} onChange={e=>{setSourceTitle(e.target.value); setConfirmSend(false);}} placeholder="文献名・DOI / データ出典" maxLength={500} className={inputClass}/>
        <input value={sourceLocator} disabled={loading} onChange={e=>{setSourceLocator(e.target.value); setConfirmSend(false);}} placeholder="ページ・節・表番号" maxLength={300} className={inputClass}/>
        <textarea value={sourceText} disabled={loading} onChange={e=>{setSourceText(e.target.value); setConfirmSend(false);}} maxLength={18000} rows={4} placeholder="確認する抜粋を貼り付ける" className={inputClass}/>
      </div>
      {mode === 'style' && <div className="space-y-2">
        <label className="text-xs text-zinc-300 flex gap-2"><input type="checkbox" checked={useStyleSample} disabled={loading} onChange={e=>{setUseStyleSample(e.target.checked); setConfirmSend(false);}}/> 自分が書いた既存文章の文体サンプルを今回の校正に使用</label>
        {useStyleSample && <textarea value={styleSample} disabled={loading} onChange={e=>{setStyleSample(e.target.value); setConfirmSend(false);}} maxLength={8000} rows={4} className={inputClass} placeholder="本人の書いた文章のみ。機密・第三者の文章は貼り付けない。"/>}
      </div>}
      <label className="flex gap-2 text-xs text-zinc-400"><input type="checkbox" checked={confirmSend} disabled={loading} onChange={e=>setConfirmSend(e.target.checked)}/> このメモ・指定した抜粋・選択した文体例を既存のClaude APIへ送信することを確認しました（学生の個人情報・未許諾資料を含めない）</label>
      <div className="flex gap-2 flex-wrap">
        <button type="button" disabled={!userId || !confirmSend || !note.trim() || loading} onClick={submit} className="rounded bg-blue-600 disabled:opacity-40 px-3 py-2 text-sm text-white">{loading ? '検討中…' : '対話する'}</button>
        <button type="button" disabled={!currentTurns.length} onClick={exportNotes} className="rounded border border-zinc-600 px-3 py-2 text-sm text-zinc-200 disabled:opacity-40">履歴をMarkdownで保存</button>
      </div>
      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
      {currentTurns.map((t,i) => <section key={i} className="border-t border-zinc-700 pt-3 space-y-2">
        <h3 className="text-sm font-semibold text-zinc-100">対話 {i+1} — 著者確認が必要</h3>
        <p className="text-xs text-zinc-500">著者の原文</p><p className="text-sm text-zinc-200 whitespace-pre-wrap">{t.note}</p>
        <p className="text-xs text-zinc-500">AIの暫定解釈（{t.reply.model}）</p><p className="text-sm text-zinc-300">{t.reply.interpretation}</p>
        <ul className="list-disc pl-5 text-sm text-zinc-300">{t.reply.questions.map((q,j)=><li key={j}>{q}</li>)}</ul>
        {t.reply.critical_issues.map((x,j)=><div key={j} className="rounded border border-amber-500/30 p-2 text-sm"><p className="text-amber-300">{x.issue}</p><p className="text-zinc-300">{x.reason}</p><p className="text-zinc-400">確認: {x.next_check}</p></div>)}
        {t.reply.evidence_links.map((x,j)=><blockquote key={j} className="border-l-2 border-zinc-600 pl-2 text-xs text-zinc-400">{x.title} {x.locator}: “{x.quote}”<p>AIの解釈: {x.interpretation}</p></blockquote>)}
        {!!t.reply.rejected_evidence_links && <p className="text-xs text-amber-400">原典抜粋と一致しない候補 {t.reply.rejected_evidence_links}件を除外しました。</p>}
        {t.reply.revision_proposals.map((x,j)=><div key={j} className="text-sm border border-zinc-700 rounded p-2"><p className="text-zinc-400">原文: {x.original}</p><p className="text-zinc-200">差分案: {x.replacement}</p><p className="text-xs text-zinc-500">{x.reason}</p></div>)}
        <p className="text-xs text-zinc-500">次の確認</p><ul className="list-disc pl-5 text-sm text-zinc-300">{t.reply.next_steps.map((x,j)=><li key={j}>{x}</li>)}</ul>
      </section>)}
    </div>
  </details>;
}
