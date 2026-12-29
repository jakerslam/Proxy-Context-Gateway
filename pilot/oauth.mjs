import {createHash,randomBytes} from 'node:crypto'
import {createServer} from 'node:http'
import {isDeepStrictEqual} from 'node:util'

const gateway='https://umwjauzyrqtxczjiuack.supabase.co/functions/v1/knowledge-mcp'
const redirect='https://chatgpt.com/connector_platform_oauth_redirect'
// Only literal IPv4 loopback callbacks with a local listener port are accepted.
const loopback=uri=>typeof uri==='string' && /^http:\/\/127\.0\.0\.1:([0-9]{1,5})\/callback(?:\/[A-Za-z0-9_-]+)?$/.test(uri) &&
  Number(uri.match(/:(\d+)\//)[1])>0 && Number(uri.match(/:(\d+)\//)[1])<=65535
const random=()=>randomBytes(32).toString('base64url')
const digest=s=>createHash('sha256').update(s).digest('base64url')
export const fixture={provider:'lifeatlas',field:'technology.device.model',entity:'test-laptop',
  value:'Example 42',source:'user supplied test fixture',kind:'statement',sensitivity:'normal'}
export const policy={providers:[fixture.provider],fields:[fixture.field],purposes:['coding'],
  operations:['discover','read','propose'],sensitivities:['normal']}
const names=['get_permissions','discover_providers','get_schema','get_knowledge','propose_knowledge','search_context','fetch_context']
const scope='fixture.read fixture.propose'
const refreshLifetime=30*24*60*60
const supportedScopes=scope+' offline_access'
const validScope=value=>{
  const parts=typeof value==='string'?value.split(' '):[]
  return new Set(parts).size===parts.length && scope.split(' ').every(s=>parts.includes(s)) &&
    parts.every(s=>supportedScopes.split(' ').includes(s))
}
const tools=names.map(name=>{
  const write=name==='propose_knowledge'
  const properties={purpose:{type:'string',enum:['coding']}}
  if(name==='search_context')Object.assign(properties,{query:{type:'string',minLength:1,maxLength:512},limit:{type:'integer',minimum:1,maximum:20}})
  if(name==='fetch_context')properties.ids={type:'array',items:{type:'string',format:'uuid'},minItems:1,maxItems:10}
  if(write) properties.item={type:'object',properties:Object.fromEntries(Object.entries(fixture)
    .map(([k,v])=>[k,{type:'string',enum:[v]}])),required:Object.keys(fixture),additionalProperties:false}
  const description=name==='search_context'?'Find relevant authorized synthetic device context by focused query. Pilot supports Example 42 only.':
    name==='fetch_context'?'Read synthetic device records by IDs returned by search_context.':name.replaceAll('_',' ')+' for the Example 42 synthetic laptop only'
  return {name,description,
    inputSchema:{type:'object',properties,required:Object.keys(properties).filter(k=>k!=='limit'),additionalProperties:false},
    annotations:{readOnlyHint:!write,destructiveHint:false,openWorldHint:false},
    securitySchemes:[{type:'oauth2',scopes:scope.split(' ')}]}
})
async function upstream(grant,name,args){
  const response=await fetch(gateway,{method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),
    headers:{authorization:'Bearer '+grant,'content-type':'application/json',accept:'application/json, text/event-stream'},
    body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:{purpose:'coding',...args}}})})
  if(!response.ok) throw Error()
  const {result}=await response.json()
  if(result.isError) throw Error()
  return JSON.parse(result.content[0].text)
}
export function pilot(origin,call,store){
  return createServer(handler(origin,call,store))
}
export function handler(origin,call=upstream,store){
  if(new URL(origin).origin!==origin||!origin.startsWith('https://')) throw Error('Set HTTPS PUBLIC_ORIGIN')
  const resource=origin+'/mcp', metadata=origin+'/.well-known/oauth-protected-resource/mcp'
  const sessions=new Map()
  function memoryIssue(type,data,seconds){
    for(const [id,s] of sessions) if(s.exp<=Date.now()) sessions.delete(id)
    if(sessions.size>=2000) throw Error()
    const key=random()
    sessions.set(digest(key),{...data,type,exp:Date.now()+seconds*1000})
    if(seconds*1000<=2147483647)setTimeout(()=>sessions.delete(digest(key)),seconds*1000).unref()
    return key
  }
  function memoryLookup(key,type,consume=false){
    const id=digest(key||''),s=sessions.get(id)
    if(!s||s.type!==type||s.exp<=Date.now()) return
    if(consume) sessions.delete(id)
    return s
  }
  const issue=store?.issue??memoryIssue
  const lookup=store?.lookup??memoryLookup
  const valid=async grant=>/^pkgw_[a-f0-9]{64}$/.test(grant)&&
    isDeepStrictEqual(await call(grant,'get_permissions',{}),policy)
  return async(req,res)=>{
    const send=(body,status=200,headers={})=>{
      res.writeHead(status,{'content-type':'application/json','cache-control':'no-store',
        'referrer-policy':'no-referrer','x-content-type-options':'nosniff',
        'content-security-policy':"default-src 'none'; frame-ancestors 'none'; base-uri 'none'",...headers})
      return res.end(typeof body==='string'?body:JSON.stringify(body))
    }
    const bad=()=>send({error:'invalid_request'},400)
    const denied=()=>send({error:'invalid_token'},401,{'www-authenticate':
      'Bearer resource_metadata="'+metadata+'", scope="'+scope+'"'})
    try{
      const u=new URL(req.url,origin),p=u.pathname
      if(u.origin!==origin) return bad()
      if(req.method==='GET'){
        if([ '/.well-known/oauth-protected-resource','/.well-known/oauth-protected-resource/mcp'].includes(p))
          return send({resource,authorization_servers:[origin],scopes_supported:scope.split(' ')})
        if(p==='/.well-known/oauth-authorization-server') return send({issuer:origin,
          authorization_endpoint:origin+'/authorize',token_endpoint:origin+'/token',
          registration_endpoint:origin+'/register',revocation_endpoint:origin+'/revoke',
          authorization_response_iss_parameter_supported:true,response_types_supported:['code'],
          grant_types_supported:['authorization_code','refresh_token'],token_endpoint_auth_methods_supported:['none'],
          code_challenge_methods_supported:['S256'],scopes_supported:supportedScopes.split(' ')})
        if(p==='/authorize'){
          const q=Object.fromEntries(u.searchParams)
          const registered=q.client_id?.startsWith('codex-') ? await lookup(q.client_id.slice(6),'client') : null
          const callbackOK=q.client_id==='chatgpt-pilot' ? q.redirect_uri===redirect :
            registered && loopback(q.redirect_uri) && registered.redirect_uri===q.redirect_uri
          if(!callbackOK||q.resource!==resource||
            q.response_type!=='code'||!q.state||q.code_challenge_method!=='S256'||
            !/^[\w-]{43}$/.test(q.code_challenge||'')||!validScope(q.scope)) return bad()
          const nonce=await issue('form',{q},300)
          return send('<title>Proxy Knowledge</title><h1>Connect ChatGPT?</h1>'+
            '<p>For up to 15 minutes ChatGPT can discover, read and propose the Example 42 test laptop for coding. Owner review remains required.</p>'+
            '<form method="post" action="/consent"><input type="hidden" name="nonce" value="'+nonce+'">'+
            '<label>Dedicated test grant (pkgw_ only) <input type="password" autocomplete="off" name="grant"></label>'+
            '<button name="decision" value="allow">Allow</button><button name="decision" value="deny">Deny</button></form>',
            200,{'content-type':'text/html; charset=utf-8','set-cookie':'__Host-pilot='+nonce+'; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age=300'})
        }
        return send({},405)
      }
      if(req.method!=='POST') return send({},405)
      let raw=''
      req.setEncoding('utf8')
      for await(const chunk of req){raw+=chunk;if(raw.length>32768)return bad()}
      if(p==='/register'){
        const d=JSON.parse(raw)
        if(d.token_endpoint_auth_method!=='none'||!Array.isArray(d.redirect_uris)||d.redirect_uris.length!==1)return bad()
        const uri=d.redirect_uris[0]
        if(uri!==redirect&&!loopback(uri))return bad()
        const client_id=uri===redirect?'chatgpt-pilot':'codex-'+await issue('client',{redirect_uri:uri},2592000)
        return send({client_id,redirect_uris:[uri],token_endpoint_auth_method:'none',
          grant_types:['authorization_code','refresh_token'],response_types:['code']},201)
      }
      if(p==='/mcp'){
        const m=JSON.parse(raw)
        const reply=result=>send({jsonrpc:'2.0',id:m.id,result})
        if(m.method==='initialize')return reply({protocolVersion:'2025-06-18',capabilities:{tools:{}},serverInfo:{name:'proxy-pilot',version:'0.1.0'}})
        if(m.method==='tools/list')return reply({tools})
        if(m.method==='ping')return reply({})
        if(!('id' in m))return send('',202)
        if(m.method!=='tools/call')return send({jsonrpc:'2.0',id:m.id,error:{code:-32601,message:'Unknown method'}})
        const token=await lookup(/^Bearer ([\w-]+)$/.exec(req.headers.authorization||'')?.[1],'access')
        if(!token||token.resource!==resource||token.scope!==scope||
          (token.family && !await lookup(token.family,'family'))||!await valid(token.grant).catch(()=>false))return denied()
        const {name,arguments:a}=m.params
        const write=name==='propose_knowledge'
        const search=name==='search_context',fetchContext=name==='fetch_context'
        const keys=Object.keys(a||{})
        const searchOK=search && a?.purpose==='coding' && typeof a.query==='string' && a.query.length<=512 && a.query.trim() &&
          keys.every(k=>['purpose','query','limit'].includes(k)) && (a.limit===undefined || Number.isInteger(a.limit)&&a.limit>=1&&a.limit<=20)
        const fetchOK=fetchContext && a?.purpose==='coding' && keys.every(k=>['purpose','ids'].includes(k)) &&
          Array.isArray(a.ids) && a.ids.length>=1 && a.ids.length<=10 && a.ids.every(id=>typeof id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
        if(!names.includes(name)||!(searchOK||fetchOK||(!search&&!fetchContext&&isDeepStrictEqual(a,write?{purpose:'coding',item:fixture}:{purpose:'coding'}))))return bad()
        let data=await call(token.grant,search||fetchContext?'get_knowledge':name,write?{item:fixture}:['get_knowledge','search_context','fetch_context'].includes(name)?
          {provider:fixture.provider,field:fixture.field,limit:100}:{})
        if(['get_knowledge','search_context','fetch_context'].includes(name))data=data.filter(r=>r.state==='accepted'&&
          Object.entries(fixture).every(([k,v])=>r[k]===v)).map(r=>({...fixture,id:r.id,state:'accepted'}))
        if(search){
          const words=s=>new Set(String(s).toLowerCase().match(/[\p{L}\p{N}]+/gu)||[])
          const q=words(a.query),label=words(fixture.field+' '+fixture.entity+' '+fixture.value)
          const matched=[...q].some(w=>!['a','an','and','are','for','i','is','my','of','the','what','you','your'].includes(w)&&label.has(w))
          data={matches:matched?data.map(r=>({id:r.id,field:r.field,entity:r.entity,excerpt:r.value,state:r.state})):[],scan_truncated:false}
        }
        if(fetchContext)data=data.filter(r=>a.ids.includes(r.id))
        if(name==='discover_providers'||name==='get_schema'){
          const providers=(data.providers??data).filter(r=>r.provider===fixture.provider&&r.domains.includes('technology'))
            .map(()=>({provider:fixture.provider,domains:['technology']}))
          data=name==='get_schema'?{providers,fixture}:providers
        }
        return reply({content:[{type:'text',text:JSON.stringify(data)}]})
      }
      if(req.headers['content-type']?.split(';')[0]!=='application/x-www-form-urlencoded')return bad()
      const f=Object.fromEntries(new URLSearchParams(raw))
      if(p==='/consent'){
        if(req.headers.origin!==origin||!req.headers.cookie?.split('; ').includes('__Host-pilot='+f.nonce))return bad()
        const form=await lookup(f.nonce,'form',true)
        if(!form)return bad()
        const {q}=form
        const params=new URLSearchParams({state:q.state,iss:origin})
        if(f.decision==='allow'&&await valid(f.grant))
          params.set('code',await issue('code',{q,grant:f.grant},60))
        else params.set('error','access_denied')
        return send('',303,{location:q.redirect_uri+'?'+params})
      }
      if(p==='/token'){
        const invalid=()=>send({error:'invalid_grant'},400)
        const tokens=async (familyKey,family)=>{
          const remaining=Math.floor((family.exp-Date.now())/1000)
          if(remaining<=0)return invalid()
          const refresh=await issue('refresh',{family:familyKey},remaining)
          const access=await issue('access',{grant:family.grant,resource,scope,family:familyKey},Math.min(900,remaining))
          return send({access_token:access,refresh_token:familyKey+'.'+refresh,scope:family.requestedScope,
            token_type:'Bearer',expires_in:Math.min(900,remaining)})
        }
        if(f.grant_type==='refresh_token'){
          const parts=(f.refresh_token||'').split('.')
          if(parts.length!==2)return invalid()
          const [familyKey,refresh]=parts, family=await lookup(familyKey,'family')
          if(!family||family.client_id!==f.client_id||f.resource!==resource||
            (f.scope && f.scope!==family.requestedScope)||!await valid(family.grant).catch(()=>false))return invalid()
          const used=await lookup(refresh,'refresh',true)
          if(!used||used.family!==familyKey){
            // A replay of a consumed token invalidates the entire family.
            if(!used)await lookup(familyKey,'family',true)
            return invalid()
          }
          return tokens(familyKey,family)
        }
        const c=await lookup(f.code,'code',true)
        if(!c||f.client_id!==c.q.client_id||f.redirect_uri!==c.q.redirect_uri||f.resource!==resource||
          f.grant_type!=='authorization_code'||!/^[-\w.~]{43,128}$/.test(f.code_verifier||'')||
          digest(f.code_verifier)!==c.q.code_challenge||!await valid(c.grant).catch(()=>false))return invalid()
        const familyKey=await issue('family',{grant:c.grant,client_id:c.q.client_id,requestedScope:c.q.scope},refreshLifetime)
        return tokens(familyKey,await lookup(familyKey,'family'))
      }
      if(p==='/revoke'){
        const familyKey=(f.token||'').split('.')[0]
        const access=await lookup(f.token,'access',true)
        if(access?.family)await lookup(access.family,'family',true)
        if((f.token||'').includes('.') && await lookup(familyKey,'family'))await lookup(familyKey,'family',true)
        return send('')
      }
      return send({},404)
    }catch{return bad()}
  }
}
if(import.meta.main)pilot(process.env.PUBLIC_ORIGIN).listen(8787,'127.0.0.1')
