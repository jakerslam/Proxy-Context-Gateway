import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {pilot,fixture,policy} from './oauth.mjs'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'

test('two scoped grants through OAuth and the actual Edge handler with simulated PostgREST',async t=>{
  const hash=(s,fmt='hex')=>createHash('sha256').update(s).digest(fmt)
  const grants=['a','b'].map(x=>'pkgw_'+x.repeat(64))
  const tables={gw_grants:grants.map((g,i)=>({token_hash:hash(g),owner_id:String(i),app:'pilot',
    policy,revoked:false,expires_at:new Date(Date.now()+3600000).toISOString()})),
    gw_providers:['0','1'].map(owner_id=>({owner_id,provider:'lifeatlas',domains:['technology']})),
    gw_records:[],gw_audit:[]}
  async function db(url,opts){
    const rows=tables[url.pathname.split('/').pop()]
    if(opts.method==='POST'){
      const row={...JSON.parse(opts.body),id:'00000000-0000-4000-8000-'+String(rows.length).padStart(12,'0')}
      rows.push(row)
      return Response.json([row])
    }
    return Response.json(rows.filter(row=>[...url.searchParams].every(([k,v])=>
      ['select','limit','order'].includes(k)||(v.startsWith('in.(')?v.slice(4,-1).split(',').includes(row[k]):v==='eq.'+row[k]))))
  }
  let handler
  const src=readFileSync(new URL('../supabase/functions/knowledge-mcp/index.ts',import.meta.url),'utf8')
  Function('Deno','fetch',stripTypeScriptTypes(src,{mode:'transform'}))(
    {env:{get:()=> 'https://mock.invalid'},serve:f=>handler=f},db)
  async function call(g,name,args){
    const r=await handler(new Request('https://mock.invalid/mcp',{method:'POST',headers:{authorization:'Bearer '+g},
      body:JSON.stringify({id:1,method:'tools/call',params:{name,arguments:{purpose:'coding',...args}}})}))
    const {result}=await r.json()
    return JSON.parse(result.content[0].text)
  }
  const origin='https://test.invalid',server=pilot(origin,call)
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(()=>server.close())
  const base='http://127.0.0.1:'+server.address().port
  const post=(path,body,headers={})=>fetch(base+path,{method:'POST',redirect:'manual',headers,body:new URLSearchParams(body)})
  const verifier='z'.repeat(64)
  const params={client_id:'chatgpt-pilot',redirect_uri:'https://chatgpt.com/connector_platform_oauth_redirect',
    resource:origin+'/mcp',response_type:'code',scope:'fixture.read fixture.propose',state:'abc',
    code_challenge_method:'S256',code_challenge:hash(verifier,'base64url')}
  const authorize=q=>fetch(base+'/authorize?'+new URLSearchParams(q))
  assert.equal((await authorize({...params,redirect_uri:'https://other.invalid'})).status,400)
  const register=redirect_uri=>fetch(base+'/register',{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({redirect_uris:[redirect_uri],token_endpoint_auth_method:'none'})})
  for(const uri of ['http://127.0.0.1.evil.test:1234/callback','http://localhost:1234/callback',
    'http://127.0.0.1:1234/other','https://evil.test/callback'])assert.equal((await register(uri)).status,400)
  const loop='http://127.0.0.1:43127/callback/abc_123'
  const client=await (await register(loop)).json()
  const local={...params,client_id:client.client_id,redirect_uri:loop}
  assert.equal((await authorize({...local,redirect_uri:loop+'x'})).status,400)
  const localPage=await authorize(local),localCookie=localPage.headers.get('set-cookie').split(';')[0]
  const localConsent=await post('/consent',{nonce:localCookie.split('=')[1],grant:grants[0],decision:'allow'},
    {cookie:localCookie,origin})
  const localRedirect=new URL(localConsent.headers.get('location'))
  assert.equal(localRedirect.origin,'http://127.0.0.1:43127')
  const localToken=await post('/token',{...local,code:localRedirect.searchParams.get('code'),
    grant_type:'authorization_code',code_verifier:verifier})
  assert.ok((await localToken.json()).access_token)
  async function login(grant,code_verifier=verifier,raw=false){
    const page=await authorize(params)
    const cookie=page.headers.get('set-cookie').split(';')[0]
    const r=await post('/consent',{nonce:cookie.split('=')[1],grant,decision:'allow'},{cookie,origin})
    const result=new URL(r.headers.get('location')).searchParams
    assert.equal(result.get('iss'),origin)
    const body={...params,code:result.get('code'),grant_type:'authorization_code',code_verifier}
    const token=await (await post('/token',body)).json()
    assert.equal((await post('/token',body)).status,400)
    return raw?token:token.access_token
  }
  assert.equal(await login(grants[0],'x'.repeat(64)),undefined)
  const a=await login(grants[0]),b=await login(grants[1])
  const rpc=(token,item)=>fetch(base+'/mcp',{method:'POST',headers:{authorization:'Bearer '+token},
    body:JSON.stringify({id:1,method:'tools/call',params:{name:item?'propose_knowledge':'get_knowledge',
      arguments:{purpose:'coding',item}}})})
  const data=async(...args)=>JSON.parse((await (await rpc(...args)).json()).result.content[0].text)
  const initial=await login(grants[0],verifier,true)
  const refresh=(token,extra={})=>post('/token',{grant_type:'refresh_token',client_id:params.client_id,
    resource:params.resource,refresh_token:token,...extra})
  assert.ok(initial.refresh_token)
  assert.equal((await refresh(initial.refresh_token,{client_id:'wrong'})).status,400)
  const rotated=await (await refresh(initial.refresh_token)).json()
  assert.ok(rotated.refresh_token && rotated.refresh_token!==initial.refresh_token)
  assert.equal((await rpc(rotated.access_token)).status,200)
  assert.equal((await refresh(initial.refresh_token)).status,400)
  assert.equal((await rpc(rotated.access_token)).status,401)
  assert.equal((await refresh(rotated.refresh_token)).status,400)
  assert.equal((await rpc(a,{...fixture,value:'unapproved'})).status,400)
  assert.equal((await data(a,fixture)).state,'pending')
  assert.deepEqual(await data(a),[])
  tables.gw_records[0].state='accepted' // simulate independent owner review
  assert.equal((await data(a))[0].value,'Example 42')
  assert.deepEqual(await data(b),[])
  const tool=async(token,name,args)=>{
    const r=await fetch(base+'/mcp',{method:'POST',headers:{authorization:'Bearer '+token},
      body:JSON.stringify({id:1,method:'tools/call',params:{name,arguments:{purpose:'coding',...args}}})})
    return JSON.parse((await r.json()).result.content[0].text)
  }
  const matches=await tool(a,'search_context',{query:'test laptop model'})
  assert.equal(matches.matches[0].id,tables.gw_records[0].id)
  assert.equal((await tool(a,'fetch_context',{ids:[matches.matches[0].id]}))[0].value,'Example 42')
  assert.deepEqual(await tool(b,'fetch_context',{ids:[matches.matches[0].id]}),[])
  assert.deepEqual((await tool(b,'search_context',{query:'laptop'})).matches,[])
  const hostedSearch=await call(grants[0],'search_context',{query:'laptop model'})
  assert.equal(hostedSearch.matches[0].id,tables.gw_records[0].id)
  assert.equal((await call(grants[0],'fetch_context',{ids:[hostedSearch.matches[0].id]}))[0].value,'Example 42')
  assert.deepEqual(await call(grants[1],'fetch_context',{ids:[hostedSearch.matches[0].id]}),[])
  assert.deepEqual((await call(grants[1],'search_context',{query:'laptop'})).matches,[])
  await post('/revoke',{token:a})
  assert.equal((await rpc(a)).status,401)
  tables.gw_grants[1].revoked=true
  assert.equal((await rpc(b)).status,401)
})
