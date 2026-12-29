import test from 'node:test'
import assert from 'node:assert/strict'
import {postgres} from './store.mjs'
import {edge} from './edge.mjs'
import worker from './worker.mjs'
import {policy} from '../oauth.mjs'
import {createHash} from 'node:crypto'

test('fresh edge instance per request with simulated REST storage',async t=>{
  const rows=new Map(),origin='https://pilot.example.org'
  const env={PUBLIC_ORIGIN:origin,RELAY_KEY:'c'.repeat(64)}
  function db(url,o){
    if(o.method==='POST'){
      const row=JSON.parse(o.body)
      rows.set(row.id,row)
      return new Response('')
    }
    const q=new URL(url).searchParams,id=q.get('id').slice(3),row=rows.get(id)
    if(!row||q.get('kind')!=='eq.'+row.kind)return Response.json([])
    if(o.method==='DELETE')rows.delete(id)
    return Response.json([row])
  }
  const grant='pkgw_'+'d'.repeat(64)
  const make=()=>edge(env,postgres(origin,'mock','a'.repeat(64),origin,db),
    async g=>{assert.equal(g,grant);return policy})
  assert.equal((await make()(new Request(origin))).status,403)
  t.mock.method(globalThis,'fetch',(url,opts)=>make()(new Request(url,{...opts,duplex:'half'})))
  const send=(path,opts)=>worker.fetch(new Request(origin+path,opts),env)
  const post=(path,data,headers={})=>send(path,{method:'POST',headers,body:new URLSearchParams(data)})
  const verifier='v'.repeat(64)
  const q={client_id:'chatgpt-pilot',redirect_uri:'https://chatgpt.com/connector_platform_oauth_redirect',
    resource:origin+'/mcp',state:'abc',scope:'fixture.read fixture.propose',response_type:'code',
    code_challenge_method:'S256',code_challenge:createHash('sha256').update(verifier).digest('base64url')}
  const page=await send('/authorize?'+new URLSearchParams(q))
  assert.match(page.headers.get('content-type'),/text\/html/)
  const cookie=page.headers.get('set-cookie').split(';')[0]
  const consent=await post('/consent',{decision:'allow',grant,nonce:cookie.split('=')[1]},{origin,cookie})
  const code=new URL(consent.headers.get('location')).searchParams.get('code')
  assert.ok(code)
  assert.ok(!JSON.stringify([...rows.values()]).includes(grant))
  const exchange=()=>post('/token',{...q,code,code_verifier:verifier,grant_type:'authorization_code'})
  const replies=await Promise.all([exchange(),exchange()])
  assert.deepEqual(replies.map(r=>r.status).sort(),[200,400])
  const token=(await replies.find(r=>r.ok).json()).access_token
  const rpc=()=>send('/mcp',{method:'POST',headers:{authorization:'Bearer '+token},
    body:JSON.stringify({id:1,method:'tools/call',params:{name:'get_permissions',arguments:{purpose:'coding'}}})})
  assert.deepEqual(JSON.parse((await (await rpc()).json()).result.content[0].text),policy)
  await post('/revoke',{token})
  assert.equal((await rpc()).status,401)
})
