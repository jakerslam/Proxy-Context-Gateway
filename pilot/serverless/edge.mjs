import {createHash,timingSafeEqual} from 'node:crypto'
import {Buffer} from 'node:buffer'
import {handler} from '../oauth.mjs'
import {postgres} from './store.mjs'
export function edge(env,store,call){
  const expected=env.RELAY_KEY_HASH || (/^[a-f0-9]{64}$/.test(env.RELAY_KEY||'') ? createHash('sha256').update(env.RELAY_KEY).digest('hex') : '')
  if(!/^[a-f0-9]{64}$/.test(expected))throw Error('Missing relay key hash')
  return async request=>{
    const h=request.headers
    const supplied=h.get('x-pilot-key')||''
    if(!/^[a-f0-9]{64}$/.test(supplied)||!timingSafeEqual(createHash('sha256').update(supplied).digest(),Buffer.from(expected,'hex')))return new Response(null,{status:403})
    const {method,url,headers,body}=await request.json()
    const req={method,url,headers,setEncoding(){},async *[Symbol.asyncIterator](){yield body}}
    let status,output
    return handler(env.PUBLIC_ORIGIN,call,store)(req,{
      writeHead(code,values){status=code;output=new Headers(values)},
      end(body){
        if(output.get('content-type').startsWith('text/html')){
          output.set('content-type','text/plain')
          output.set('x-pilot-form','1')
        }
        return new Response(body,{status,headers:output})
      }
    })
  }
}
