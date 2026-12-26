// Integration smoke test against the production build; no external API or real research data.
// Run from repository root after building with NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321,
// NEXT_PUBLIC_SUPABASE_ANON_KEY=synthetic-anon and SUPABASE_SERVICE_ROLE_KEY=synthetic-service.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';

const owner = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
const project = '33333333-3333-4333-8333-333333333333';
const foreignProject = '44444444-4444-4444-8444-444444444444';
const foreignPaper = '55555555-5555-4555-8555-555555555555';
const quote = 'The supplied source contains this exact synthetic evidence sentence.';
let count = 0, calls = 0, writes = 0, checks = 0, failCounter = false;
const user = { id: owner, aud: 'authenticated', role: 'authenticated', email: 'test@example.invalid', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
const enc = v => Buffer.from(JSON.stringify(v)).toString('base64url');
const exp = Math.floor(Date.now() / 1000) + 3600;
const token = [enc({alg:'HS256', typ:'JWT'}), enc({sub:owner, exp, aud:'authenticated',role:'authenticated'}), 'testsignature'].join('.');
const cookie = 'sb-127-auth-token=base64-' + enc({access_token:token, refresh_token:'fake-refresh', expires_at:exp, expires_in:3600, token_type:'bearer',user});
const mock = createServer(async (req,res) => {
  const url = new URL(req.url, 'http://127.0.0.1:54321');
  const q = url.searchParams;
  const cors = {'access-control-allow-origin':'http://127.0.0.1:3100','access-control-allow-headers':'*','access-control-allow-methods':'GET, POST, PATCH, DELETE, OPTIONS'};
  if (req.method === 'OPTIONS') { res.writeHead(204,cors); res.end(); return; }
  const send = (status, data) => { res.writeHead(status, {...cors,'content-type':'application/json'}); res.end(JSON.stringify(data)); };
  let body = ''; for await (const chunk of req) body += chunk;
  if (url.pathname === '/auth/v1/user') return req.headers.authorization === 'Bearer '+token ? send(200,user) : send(401,{message:'bad token'});
  if (url.pathname === '/rest/v1/user_licenses') return send(200,{is_active:true,activated_at:'2026-01-01T00:00:00Z'});
  if (url.pathname === '/rest/v1/usage_counts') return send(200,{count});
  if (url.pathname === '/rest/v1/rpc/increment_usage') {
    const p = JSON.parse(body);
    assert.equal(p.p_user_id,owner); assert.equal(p.p_feature,'research_ai_calls');
    if (failCounter) return send(503,{message:'fixture counter unavailable'});
    return send(200,++count);
  }
  if (url.pathname === '/rest/v1/projects' || url.pathname === '/rest/v1/papers') {
    if (req.method === 'HEAD') { res.writeHead(200,{'content-range':'0-0/1'}); res.end(); return; }
    if (req.method !== 'GET') { writes++; return send(200,[]); }
    assert.equal(q.get('user_id'),'eq.'+owner);
    if (q.get('id') === 'eq.'+project) return send(200,{id:project});
    return req.headers.accept?.includes('object') ? send(406,{code:'PGRST116',message:'no rows'}) : send(200,[]);
  }
  if (url.pathname === '/rest/v1/project_papers') {
    if (req.method !== 'GET') { writes++; return send(200,[]); }
    assert.equal(q.get('paper.user_id'),'eq.'+owner); return send(200,[]);
  }
  if (url.pathname === '/v1/messages') {
    calls++;
    return send(200,{id:'msg_fixture',type:'message',role:'assistant',model:'fixture',stop_reason:'end_turn',stop_sequence:null,usage:{input_tokens:1,output_tokens:1},content:[{type:'text',text:JSON.stringify({interpretation:'fixture',questions:['What is the evidence?'],critical_issues:[],evidence_links:[{quote,interpretation:'supported'},{quote:'This quotation was invented by the synthetic model.',interpretation:'unsupported'}],revision_proposals:[],next_steps:['Check the source']})}]});
  }
  return send(500,{message:'Unexpected local fixture request: '+url.pathname});
});
mock.listen(54321,'127.0.0.1'); await once(mock,'listening');
const app = spawn(process.execPath, ['node_modules/next/dist/bin/next','start','-p','3100','-H','127.0.0.1'],{env:{...process.env,NEXT_PUBLIC_SUPABASE_URL:'http://127.0.0.1:54321',NEXT_PUBLIC_SUPABASE_ANON_KEY:'synthetic-anon',SUPABASE_SERVICE_ROLE_KEY:'synthetic-service',ANTHROPIC_API_KEY:'synthetic-key',ANTHROPIC_BASE_URL:'http://127.0.0.1:54321',RESEARCH_AI_MONTHLY_CALL_LIMIT:'1',NEXT_TELEMETRY_DISABLED:'1'},stdio:['ignore','pipe','pipe']});
let logs=''; app.stdout.on('data',d=>logs+=d); app.stderr.on('data',d=>logs+=d);
const base='http://127.0.0.1:3100';
async function check(path, status, {method='GET',auth=false,claim=owner,body,rawBody}={}) {
  const response=await fetch(base+path,{method,headers:{'x-user-id':claim,...(auth?{cookie}:{}),...(body!==undefined?{'content-type':'application/json'}:{})},body:rawBody??(body===undefined?undefined:JSON.stringify(body)),redirect:'manual'});
  const value=await response.text(); assert.equal(response.status,status,path+' '+value.slice(0,300)); checks++;
  console.log('PASS',method,path,status); return value;
}
try {
  for(let i=0;i<80;i++){try {await fetch(base+'/login'); break;}catch{await delay(250);}}
  await check('/login',200);
  await check('/review',307);
  const routes=[
    ['GET','/api/activity'],['POST','/api/activity'],['GET','/api/activity/stats'],
    ['POST','/api/ai/research-advisor'],['POST','/api/ai/research-coach'],['POST','/api/ai/review'],['POST','/api/ai/summarize'],
    ['GET','/api/app/export'],['POST','/api/app/shutdown'],['GET','/api/citation-graph'],
    ['GET','/api/license/verify'],['POST','/api/license/verify'],['DELETE','/api/license/verify'],
    ['GET','/api/papers'],['POST','/api/papers/access-check'],
    ['GET','/api/projects'],['POST','/api/projects'],
    ['GET','/api/projects/'+project],['PATCH','/api/projects/'+project],['DELETE','/api/projects/'+project],
    ['GET','/api/projects/'+project+'/papers'],['POST','/api/projects/'+project+'/papers'],['PATCH','/api/projects/'+project+'/papers'],
    ['POST','/api/search/expand'],['GET','/api/search/unified'],['GET','/api/trends'],
    ['GET','/api/trends/monitors'],['POST','/api/trends/monitors'],['DELETE','/api/trends/monitors'],['POST','/api/upload/parse']
  ];
  for (const [method,path] of routes) await check(path,401,{method});
  assert.equal(calls,0);
  await check('/api/projects',401,{auth:true,claim:other});
  await check('/api/projects/'+foreignProject+'/papers',404,{auth:true});
  await check('/api/projects/'+foreignProject+'/papers',404,{auth:true,method:'POST',body:{paper_id:foreignPaper}});
  await check('/api/projects/'+project+'/papers',404,{auth:true,method:'POST',body:{paper_id:foreignPaper}});
  await check('/api/projects/'+foreignProject+'/papers',404,{auth:true,method:'PATCH',body:{id:foreignPaper,status:'read'}});
  await check('/api/citation-graph?project_id='+foreignProject,404,{auth:true});
  assert.equal(writes,0);
  await check('/api/app/shutdown',410,{auth:true,method:'POST'});
  await check('/login',200);
  await check('/api/ai/review',400,{auth:true,method:'POST',body:{text:'fixture'}});
  await check('/api/ai/research-advisor',400,{auth:true,method:'POST',body:{text:'fixture'}});
  const coach={note:'Test my argument',mode:'read',output:'article',sourceText:quote,sourceTitle:'Fixture',sourceLocator:'page 1',confirmSend:true};
  await check('/api/ai/research-coach',400,{auth:true,method:'POST',body:{...coach,confirmSend:false}});
  const full=new FormData(); full.append('file',new Blob(['x'.repeat(60001)]),'long.txt');
  await check('/api/upload/parse',413,{auth:true,method:'POST',rawBody:full});
  const txt=new FormData(); txt.append('file',new Blob(['synthetic test text']),'test.txt');
  const parsed=JSON.parse(await check('/api/upload/parse',200,{auth:true,method:'POST',rawBody:txt}));
  assert.equal(parsed.text,'synthetic test text');
  failCounter=true;
  await check('/api/ai/research-coach',503,{auth:true,method:'POST',body:coach});
  assert.equal(calls,0);
  failCounter=false;
  const coached = JSON.parse(await check('/api/ai/research-coach',200,{auth:true,method:'POST',body:coach})).data;
  assert.equal(coached.evidence_links.length,1); assert.equal(coached.evidence_links[0].quote,quote);
  assert.equal(coached.rejected_evidence_links,1); assert.equal(coached.status,'human_review_required');
  await check('/api/ai/research-coach',429,{auth:true,method:'POST',body:coach}); assert.equal(calls,1);
  console.log('PASS',checks,'HTTP checks; mock model calls:',calls);

} catch (err) { console.error(logs); throw err; }
finally { app.kill('SIGTERM'); await once(app,'exit').catch(()=>{}); mock.close(); }
