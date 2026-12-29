import {contextEdge} from './edge.mjs'
import {configuration} from './config.mjs'
Deno.serve(contextEdge(Deno.env.toObject(),configuration))
