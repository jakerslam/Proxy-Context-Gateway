import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash,randomBytes} from 'node:crypto'
import {contextHandler} from './service.mjs'
const origin='https://context.example', owner='11111111-1111-4111-8111-111111111111'
function fixture(){
 const rows=new Map(), grants=new Map()
 const store={
  async issue(type,data){const id=randomBytes(32).toString('base64url');rows.set(id,{...data,type,exp:Date.now()+86400000});return id},
  async lookup(id,type,consume=false){const r=rows.get(id);if(!r||r.type!==type)return;if(consume)rows.delete(id);return r}
 }
 const backend={
  async verify(t){return t==='test-token'?owner:null},
  async grant(o,fields,purpose,write){assert.equal(o,owner);const token='grant-'+grants.size;grants.set(token,{fields,purposes:[purpose],operations:['read',...(write?['propose']:[])]});return token},
  async valid(t,p){return !!grants.get(t)?.purposes.includes(p)},
  async call(t,n,a){const p=grants.get(t);if(!p)throw Error();if(n==='get_permissions')return p;return {name:n,args:a}},
  async ownerView(){return {pending:[],accepted:[],grants:[]}}
 }
 const handle=contextHandler(origin,{store,backend,rate:async()=>true,authPublic:{url:'https://example.supabase.co',key:'public'}})
 async function req(path,{method='GET',cookie='',body,auth,originHeader=origin,kind='form'}={}){
  const headers={origin:originHeader,cookie:cookie?'__Host-context='+cookie:'',...(auth?{authorization:'Bearer '+auth}:{}),
   ...(body!==undefined?{'content-type':kind==='json'?'application/json':'application/x-www-form-urlencoded'}:{})}
  return handle({method,url:origin+path,headers,ip:'127.0.0.1',body:body===undefined?undefined:kind==='json'?JSON.stringify(body):new URLSearchParams(body).toString()})
 }
 const cookie=r=>r.headers.get('set-cookie')?.match(/__Host-context=([\w-]+)/)?.[1]
 return {req,cookie,rows,grants}
}
test('OAuth PKCE consent, scoped tools, rotation and revocation',async()=>{
 const {req,cookie}=fixture()
 const verifier='x'.repeat(43),challenge=createHash('sha256').update(verifier).digest('base64url')
 const resource=origin+'/mcp',redirect='http://127.0.0.1:12345/callback/test'
 const registration=await req('/register',{method:'POST',kind:'json',body:{redirect_uris:[redirect],token_endpoint_auth_method:'none'}})
 const {client_id}=await registration.json()
 const q=new URLSearchParams({client_id,redirect_uri:redirect,resource,response_type:'code',scope:'context.read context.propose offline_access',state:'state',code_challenge:challenge,code_challenge_method:'S256'})
 let r=await req('/authorize?'+q);assert.equal(r.status,200);assert.match(r.headers.get('content-security-policy'),/script-src 'sha256-/)
 let nonce=cookie(r)
 r=await req('/signin',{method:'POST',cookie:nonce,body:{nonce,access_token:'test-token'},originHeader:'https://evil.example'});assert.equal(r.status,400)
 r=await req('/signin',{method:'POST',cookie:nonce,body:{nonce,access_token:'test-token'}});nonce=cookie(r)
 r=await req('/consent',{method:'POST',cookie:nonce,body:{nonce,field:'projects.current',purpose:'coding',write:'yes',decision:'allow'}})
 const code=new URL(r.headers.get('location')).searchParams.get('code')
 const exchange={grant_type:'authorization_code',code,client_id,redirect_uri:redirect,resource,code_verifier:verifier}
 r=await req('/token',{method:'POST',body:exchange});assert.equal(r.status,200);const tokens=await r.json()
 assert.equal((await req('/token',{method:'POST',body:exchange})).status,400)
 const call=(name,args,auth=tokens.access_token)=>req('/mcp',{method:'POST',kind:'json',auth,body:{jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}}})
 assert.equal((await call('search_context',{purpose:'coding',query:'project'})).status,200)
 assert.equal((await call('search_context',{purpose:'planning',query:'project'})).status,400)
 const item={provider:'proxy_context',field:'goals.current',entity:'test',value:'test',source:'user',kind:'statement',sensitivity:'normal'}
 assert.equal((await call('propose_knowledge',{purpose:'coding',item})).status,403)
 assert.equal((await call('propose_knowledge',{purpose:'coding',item:{...item,field:'projects.current'}})).status,200)
 const refresh={grant_type:'refresh_token',client_id,resource,refresh_token:tokens.refresh_token}
 assert.equal((await req('/token',{method:'POST',body:refresh})).status,200)
 assert.equal((await req('/token',{method:'POST',body:refresh})).status,400)
 assert.equal((await call('search_context',{purpose:'coding',query:'project'})).status,401)
})
test('reject untrusted redirects and unauthenticated calls',async()=>{
 const {req}=fixture()
 assert.equal((await req('/register',{method:'POST',kind:'json',body:{redirect_uris:['https://evil.example/callback'],token_endpoint_auth_method:'none'}})).status,400)
 assert.equal((await req('/mcp',{method:'POST',kind:'json',body:{jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'search_context',arguments:{purpose:'coding',query:'x'}}}})).status,401)
})
