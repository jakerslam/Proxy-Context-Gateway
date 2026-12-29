import {edge} from './edge.mjs'
import {postgres} from './store.mjs'
const env=Deno.env.toObject()
Deno.serve(edge(env,postgres(env.SUPABASE_URL,env.SUPABASE_SERVICE_ROLE_KEY,env.SESSION_KEY,env.PUBLIC_ORIGIN)))
