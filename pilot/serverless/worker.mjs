// Public HTTPS entry point. Never forward caller-supplied internal headers.
export default {async fetch(req,env){
  const u=new URL(req.url)
  if(u.origin!==env.PUBLIC_ORIGIN||!env.RELAY_KEY)return new Response(null,{status:403})
  if(!['GET','POST'].includes(req.method))return new Response(null,{status:405})
  const metadata={method:req.method,url:u.pathname+u.search,headers:{}}
  for(const name of ['authorization','origin','cookie','content-type']){
    const value=req.headers.get(name)
    if(value)metadata.headers[name]=value
  }
  let body=''
  if(req.body)for await(const chunk of req.body.pipeThrough(new TextDecoderStream())){
    body+=chunk
    if(body.length>32768)return new Response(null,{status:413})
  }
  const headers={'x-pilot-key':env.RELAY_KEY,'content-type':'application/json'}
  const r=await fetch('https://umwjauzyrqtxczjiuack.supabase.co/functions/v1/gateway-pilot',{
    method:'POST',headers,body:JSON.stringify({...metadata,body}),redirect:'manual'})
  const out=new Headers({'cache-control':'no-store','referrer-policy':'no-referrer',
    'x-content-type-options':'nosniff','content-security-policy':"default-src 'none'; frame-ancestors 'none'; base-uri 'none'"})
  for(const name of ['location','www-authenticate','content-type']){
    const v=r.headers.get(name)
    if(v)out.set(name,v)
  }
  if(u.pathname==='/authorize'&&req.method==='GET'&&r.ok&&r.headers.get('x-pilot-form')==='1'){
    out.set('content-type','text/html; charset=utf-8')
    const cookie=(r.headers.get('set-cookie')||'').match(/(?:^|,\s*)(__Host-pilot=[A-Za-z0-9_-]{43})(?=;)/)
    if(!cookie)return new Response(null,{status:502})
    out.set('set-cookie',cookie[1]+'; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age=300')
  }
  return new Response(r.body,{status:r.status,headers:out})
}}
