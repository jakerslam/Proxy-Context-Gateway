import {mkdirSync, readFileSync, writeFileSync} from 'node:fs'
const [host,dir]=process.argv.slice(2)
if(!dir || !host || host.length>253 || !host.includes('.') ||
   !host.split('.').every(label=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) ||
   !/^[a-z]+$/.test(host.split('.').at(-1))) throw Error('Usage: node prepare.mjs lowercase.dns.name NEW_DIRECTORY')
const read=file=>readFileSync(new URL(file,import.meta.url),'utf8')
const files={
  'proxy-knowledge.env':'PUBLIC_ORIGIN=https://'+host+'\n',
  'proxy-knowledge.conf':read('nginx.conf.template').replaceAll('__HOST__',host)
    .replaceAll('__HOST_REGEX__',host.replaceAll('.','[.]')),
  'proxy-knowledge.service':read('proxy-knowledge.service'),
  'oauth.mjs':read('../oauth.mjs')
}
mkdirSync(dir,{mode:0o700})
for(const [name,body] of Object.entries(files))writeFileSync(dir+'/'+name,body,{flag:'wx'})
