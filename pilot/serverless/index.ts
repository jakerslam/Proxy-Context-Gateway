import {edge} from './edge.mjs'
import {postgres} from './store.mjs'
import {createHash} from 'node:crypto'
import {deployment} from './config.mjs'
const env={...Deno.env.toObject(),...deployment}
const key=createHash('sha256').update('gateway-pilot-session:'+env.SUPABASE_SERVICE_ROLE_KEY).digest('hex')
Deno.serve(edge(env,postgres(env.SUPABASE_URL,env.SUPABASE_SERVICE_ROLE_KEY,key,env.PUBLIC_ORIGIN)))
