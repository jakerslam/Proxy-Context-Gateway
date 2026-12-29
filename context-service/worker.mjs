export default {async fetch(req,env){
 const u=new URL(req.url),ip=req.headers.get('CF-Connecting-IP')
 if(u.origin!==env.PUBLIC_ORIGIN||!env.RELAY_KEY||!ip||!['GET','POST'].includes(req.method))return new Response(null,{status:403})
 const headers={}
 for(const name of ['authorization','origin','cookie','content-type']){
  const value=req.headers.get(name);if(value)headers[name]=value
 }
 let body='',size=0
 if(req.body){
  const reader=req.body.getReader(),decoder=new TextDecoder()
  while(true){
   const {value,done}=await reader.read();if(done)break
   size+=value.byteLength;if(size>32768){await reader.cancel();return new Response(null,{status:413})}
   body+=decoder.decode(value,{stream:true})
  }
  body+=decoder.decode()
 }
 const r=await fetch('https://umwjauzyrqtxczjiuack.supabase.co/functions/v1/context-service',{
  method:'POST',headers:{'x-context-relay':env.RELAY_KEY,'content-type':'application/json'},
  body:JSON.stringify({method:req.method,url:u.pathname+u.search,headers,body,ip}),redirect:'manual'
 })
 const out=new Headers({'cache-control':'no-store','referrer-policy':'no-referrer','x-content-type-options':'nosniff',
  'content-security-policy':"default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"})
 for(const name of ['location','www-authenticate','content-type','retry-after']){
  const v=r.headers.get(name);if(v)out.set(name,v)
 }
 if(r.headers.get('x-context-html')==='1'){
  out.set('content-type','text/html; charset=utf-8')
  const csp=r.headers.get('content-security-policy');if(csp)out.set('content-security-policy',csp)
 }
 const raw=r.headers.get('set-cookie')||''
 const match=raw.match(/(?:^|,\s*)(__Host-context=(?:[A-Za-z0-9_-]{43})?);[^,]*?Max-Age=(\d+)/i)
 if(match)out.set('set-cookie',match[1]+'; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age='+match[2])
 return new Response(r.body,{status:r.status,headers:out})
}}
