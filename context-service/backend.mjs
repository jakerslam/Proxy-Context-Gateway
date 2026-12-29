import {createHash,createHmac,randomBytes} from 'node:crypto'
const hash=s=>createHash('sha256').update(s).digest('hex')
const uuid=s=>typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)
export function backend(url,service,anon,request=fetch){
  if(!url||!service||!anon)throw Error('Missing configuration')
  async function json(endpoint,options={}){
    const r=await request(url+endpoint,{...options,redirect:'error',signal:AbortSignal.timeout(10000)})
    if(!r.ok)throw Error('Upstream request failed')
    const text=await r.text()
    return text?JSON.parse(text):null
  }
  async function db(table,query={},method='GET',body,prefer='return=representation'){
    const qs=new URLSearchParams(query)
    return json('/rest/v1/'+table+(qs.size?'?'+qs:''),{method,headers:{apikey:service,authorization:'Bearer '+service,
      'content-type':'application/json',prefer},body:body===undefined?undefined:JSON.stringify(body)})
  }
  async function auth(path,method,body,token){
    return json('/auth/v1/'+path,{method,headers:{apikey:anon,'content-type':'application/json',
      ...(token?{authorization:'Bearer '+token}:{})},body:body===undefined?undefined:JSON.stringify(body)})
  }
  return {
    async verify(token){
      if(typeof token!=='string'||token.length>8192||!/^[-_A-Za-z0-9]+\.[-_A-Za-z0-9]+\.[-_A-Za-z0-9]+$/.test(token))return null
      try{
        const user=await auth('user','GET',undefined,token)
        return uuid(user.id)&&!user.is_anonymous&&user.email_confirmed_at?user.id:null
      }finally{
        await auth('logout?scope=local','POST',undefined,token).catch(()=>{})
      }
    },
    async rate(ip,path){
      const category=path==='/signin'?'signin':'general'
      const key=createHmac('sha256',service).update('context-rate:'+category+':'+ip).digest('hex')
      const hits=await json('/rest/v1/rpc/gw_context_rate_hit',{method:'POST',headers:{apikey:service,authorization:'Bearer '+service,'content-type':'application/json'},body:JSON.stringify({p_key:key})})
      return typeof hits==='number'&&hits<=(category==='signin'?20:600)
    },
    async grant(owner,fields,purpose,write,ttl){
      if(!uuid(owner))throw Error('Invalid owner')
      await db('gw_providers',{on_conflict:'owner_id,provider'},'POST',
        {owner_id:owner,provider:'proxy_context',domains:['projects','skills','goals','preferences']},
        'resolution=ignore-duplicates,return=minimal')
      const token='pkgw_'+randomBytes(32).toString('hex')
      const policy={providers:['proxy_context'],fields,purposes:[purpose],
        operations:['discover','read',...(write?['propose']:[])],sensitivities:['normal']}
      await db('gw_grants',{},'POST',{owner_id:owner,app:'proxy-context',token_hash:hash(token),policy,
        expires_at:new Date(Date.now()+ttl*1000).toISOString()},'return=minimal')
      return token
    },
    async call(token,name,args){
      const r=await json('/functions/v1/knowledge-mcp',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},
        body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})})
      if(!r.result||r.result.isError)throw Error('Gateway request denied')
      return JSON.parse(r.result.content[0].text)
    },
    async valid(token,purpose){
      try{
        const p=await this.call(token,'get_permissions',{purpose})
        return p.providers?.length===1&&p.providers[0]==='proxy_context'&&Array.isArray(p.fields)&&
          Array.isArray(p.operations)&&p.purposes?.includes(purpose)&&p.operations.includes('read')
      }catch{return false}
    },
    async ownerView(owner){
      if(!uuid(owner))throw Error('Invalid owner')
      const common={owner_id:'eq.'+owner,provider:'eq.proxy_context',select:'id,body,state',limit:'100'}
      const [pending,accepted,grants]=await Promise.all([
        db('gw_records',{...common,state:'eq.pending'}),db('gw_records',{...common,state:'eq.accepted'}),
        db('gw_grants',{owner_id:'eq.'+owner,app:'eq.proxy-context',select:'id,app,expires_at,revoked',limit:'100'})])
      return {pending,accepted,grants}
    },
    async review(owner,id,state){
      if(!uuid(owner)||!uuid(id)||!['accepted','rejected'].includes(state))throw Error('Invalid review')
      const rows=await db('gw_records',{owner_id:'eq.'+owner,provider:'eq.proxy_context',id:'eq.'+id,state:'eq.pending'},'PATCH',{state})
      if(!rows.length)throw Error('Record unavailable')
    },
    async recordAction(owner,id,action){
      if(!uuid(owner)||!uuid(id)||!['retire','delete'].includes(action))throw Error('Invalid action')
      const q={owner_id:'eq.'+owner,provider:'eq.proxy_context',id:'eq.'+id}
      const rows=await db('gw_records',q,action==='delete'?'DELETE':'PATCH',action==='delete'?undefined:{state:'revoked'})
      if(!rows.length)throw Error('Record unavailable')
    },
    async revoke(owner,id){
      if(!uuid(owner)||!uuid(id))throw Error('Invalid grant')
      const rows=await db('gw_grants',{owner_id:'eq.'+owner,app:'eq.proxy-context',id:'eq.'+id},'PATCH',{revoked:true})
      if(!rows.length)throw Error('Grant unavailable')
    }
  }
}
