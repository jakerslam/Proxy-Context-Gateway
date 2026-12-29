import {createHash,timingSafeEqual} from 'node:crypto'
import {Buffer} from 'node:buffer'
import {contextHandler} from './service.mjs'
import {postgres} from '../pilot/serverless/store.mjs'
import {backend} from './backend.mjs'
export function contextEdge(env,config){
 const expected=Buffer.from(config.relayHash,'hex')
 if(expected.length!==32)throw Error('Invalid relay configuration')
 const b=backend(env.SUPABASE_URL,env.SUPABASE_SERVICE_ROLE_KEY,env.SUPABASE_ANON_KEY)
 const key=createHash('sha256').update('proxy-context-session:'+env.SUPABASE_SERVICE_ROLE_KEY).digest('hex')
 const store=postgres(env.SUPABASE_URL,env.SUPABASE_SERVICE_ROLE_KEY,key,config.origin,fetch,'gw_context_sessions')
 const handle=contextHandler(config.origin,{store,backend:b,authPublic:{url:env.SUPABASE_URL,key:env.SUPABASE_ANON_KEY},rate:(ip,path)=>b.rate(ip,path)})
 return async request=>{
  const key=request.headers.get('x-context-relay')||''
  if(!/^[0-9a-f]{64}$/.test(key)||!timingSafeEqual(createHash('sha256').update(key).digest(),expected))return new Response(null,{status:403})
  const envelope=await request.json()
  if(typeof envelope.ip!=='string'||envelope.ip.length>64||!envelope.ip)return new Response(null,{status:403})
  const result=await handle({...envelope,url:config.origin+envelope.url})
  const headers=new Headers(result.headers)
  if(headers.get('content-type')?.startsWith('text/html')){
   headers.set('content-type','text/plain; charset=utf-8');headers.set('x-context-html','1')
  }
  return new Response(result.body,{status:result.status,headers})
 }
}
