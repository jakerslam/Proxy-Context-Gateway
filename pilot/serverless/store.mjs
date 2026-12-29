import {createCipheriv,createDecipheriv,createHash,randomBytes} from 'node:crypto'
import {Buffer} from 'node:buffer'

const digest=value=>createHash('sha256').update(value).digest('hex')
export function postgres(url,service,keyHex,origin,request=fetch,table='gw_pilot_sessions'){
  if(!/^[0-9a-f]{64}$/.test(keyHex)||!service||!origin)throw Error('Missing configuration')
  if(!['gw_pilot_sessions','gw_context_sessions'].includes(table))throw Error('Invalid session table')
  const key=Buffer.from(keyHex,'hex')
  async function run(method,query,body){
    const r=await request(url+'/rest/v1/'+table+query,{
      method,headers:{apikey:service,authorization:'Bearer '+service,'content-type':'application/json',
        prefer:method==='POST'?'return=minimal':'return=representation'},
      body:body&&JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(5000)})
    if(!r.ok) throw Error('Session storage unavailable')
    return method==='POST'?null:r.json()
  }
  return {
    async issue(type,data,seconds){
      const token=randomBytes(32).toString('base64url'),id=digest(token)
      const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv)
      cipher.setAAD(Buffer.from([origin,id,type].join('|')))
      const exp=Date.now()+seconds*1000
      const payload=Buffer.concat([iv,cipher.update(JSON.stringify({...data,type,exp})),cipher.final(),cipher.getAuthTag()])
      await run('POST','',{id,kind:type,payload:payload.toString('base64'),expires_at:new Date(exp).toISOString()})
      return token
    },
    async lookup(token,type,consume=false){
      if(!/^[A-Za-z0-9_-]{43}$/.test(token||''))return
      const id=digest(token)
      // DELETE RETURNING atomically consumes forms and codes across workers.
      const [row]=await run(consume?'DELETE':'GET','?id=eq.'+id+'&kind=eq.'+type+'&select=payload')
      if(!row)return
      const bytes=Buffer.from(row.payload,'base64')
      const cipher=createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12))
      cipher.setAAD(Buffer.from([origin,id,type].join('|')))
      cipher.setAuthTag(bytes.subarray(-16))
      const data=JSON.parse(Buffer.concat([cipher.update(bytes.subarray(12,-16)),cipher.final()]).toString())
      if(data.exp>Date.now()&&data.type===type)return data
    }
  }
}
