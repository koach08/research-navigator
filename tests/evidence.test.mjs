import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validPaperEvidence, sourceList, safeQueries, parseObject, textBlocks, journalCandidates } from '../src/lib/ai/evidence.ts';

const papers = [{ title: 'Real article', abstract: 'This study examines the role of media use in everyday public deliberation. Another sentence.', doi: '10.1234/example', venue: 'Test Review' },
  { title: 'No abstract', venue:'Other' }];
const valid = { paper_index: 1, paper_title:'Real article', evidence_quote:'This study examines the role of media use' };
test('Only an exact title, index and excerpt can become a reference', () => {
  assert.equal(validPaperEvidence(valid,papers),true);
  assert.equal(validPaperEvidence({...valid,paper_index:99},papers),false);
  assert.equal(validPaperEvidence({...valid,paper_title:'Invented title'},papers),false);
  assert.equal(validPaperEvidence({...valid,evidence_quote:'This study establishes causality without a doubt.'},papers),false);
  assert.equal(validPaperEvidence({...valid,paper_index:2,paper_title:'No abstract'},papers),false);
});
test('Quotes beyond the supplied excerpt are not verified', () => {
  const list = [{title:'Real article',abstract:'a'.repeat(1600)+' outside excerpt evidence source'}];
  assert.equal(validPaperEvidence({...valid,evidence_quote:'outside excerpt evidence source'},list),false);
  assert.equal(JSON.parse(sourceList(list))[0].abstract_excerpt.length,1500);
});
test('Extract text after adaptive thinking and refuse truncated/model malformed output', () => {
  assert.deepEqual(parseObject(textBlocks({content:[{type:'thinking',text:'not output'},{type:'text',text:'{"ok":true}'}]})),{ok:true});
  assert.throws(()=>textBlocks({content:[{type:'text',text:'{"ok":'}],stop_reason:'max_tokens'}));
  assert.throws(()=>parseObject('{"ok":true} other text'));
});
test('Bound and sanitize query list; journal candidate comes from retrieved metadata', () => {
  assert.equal(safeQueries([{query:'private@example.com'},{query:'a b c'}, {query:'a b c'},...Array.from({length:10},(_,i)=>({query:'research topic '+i}))]).length,6);
  const result = journalCandidates(papers);
  assert.deepEqual(result, [{venue:'Test Review',count:1,sample_doi:'10.1234/example'}]);
});
