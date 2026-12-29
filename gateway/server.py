"""Local HTTP and MCP Streamable HTTP JSON response transport."""
import argparse
import json
import os
import secrets
import sys
import threading
import time
import urllib.request
import urllib.error
import tomllib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from .core import Store, Denied, encode
from . import adapters

TOOLS = {
    "discover_providers": ("Discover authorized knowledge providers", {}),
    "get_schema": ("Inspect provider domains and operations", {}),
    "get_knowledge": ("Retrieve scoped accepted knowledge", {"provider":"string","field":"string","entity":"string","query":"string","limit":"integer","budget":"integer"}),
    "search_context": ("Find relevant accepted context for a user-specific question. Returns record IDs and short excerpts.", {"query":"string","limit":"integer"}),
    "fetch_context": ("Read authorized accepted records by IDs returned by search_context.", {"ids":"array"}),
    "propose_knowledge": ("Propose a sourced assertion for owner review", {"item":"object"}),
    "propose_batch": ("Submit up to 50 independently reviewed assertions", {"items":"array"}),
    "get_permissions": ("Inspect your own permissions", {}),
}

def definitions():
    return [{"name":name,"description":desc,"annotations":{"readOnlyHint":not name.startswith("propose"),
            "destructiveHint":False},"inputSchema":{"type":"object",
            "properties":{"purpose":{"type":"string"},**{k:({"type":v,"items":{"type":"string"}} if k=="ids" else {"type":v}) for k,v in props.items()}},
            "required":["purpose"] + (["item"] if name=="propose_knowledge" else ["items"] if name=="propose_batch" else ["query"] if name=="search_context" else ["ids"] if name=="fetch_context" else [])}}
            for name,(desc,props) in TOOLS.items()]

class Service:
    def __init__(self, store, remotes=None):
        self.store = store
        self.remotes = remotes or {}
    def call(self, actor, name, a):
        purpose=a.get("purpose")
        if name=="search_context":
            return self.store.search_context(actor,a,exclude=self.remotes)
        if name=="fetch_context":
            return self.store.fetch_context(actor,a,exclude=self.remotes)
        if name in ("discover_providers","get_schema"):
            providers=self.store.discover(actor,purpose)
            if name=="get_schema":
                return {"version":"1","providers":providers,"assertion":{"required":["provider","field","entity","value","source","kind"],"kind":["statement","inference"],"sensitivity":["normal","restricted"]}}
            return providers
        if name=="get_permissions":
            return actor["policy"]
        if name=="get_knowledge":
            # Query local reference records and independently configured providers.
            local=self.store.read(actor,a)
            result=[r for r in local if r["provider"] not in self.remotes]
            for p in self.remotes:
                if a.get("provider") and a["provider"]!=p:
                    continue
                try:
                    with self.store.db() as db:
                        self.store.check(db,actor,"read",p,purpose=purpose)
                except Denied:
                    continue
                # Request only explicitly granted fields, never an unrestricted remote profile.
                fields=actor["policy"].get("fields",[]) if not actor["policy"].get("owner") else ([a["field"]] if a.get("field") else self.remotes[p].get("fields",[]))
                for field in fields:
                    if a.get("field") and a["field"]!=field:
                        continue
                    rows=adapters.read(self.remotes[p],p,field,purpose,max(1,min(int(a.get("limit",20)),100)),a.get("query",""))
                    for r in rows:
                        if r.get("field") != field or r.get("provider") != p:
                            continue
                        with self.store.db() as db:
                            try:
                                self.store.check(db,actor,"read",p,field,purpose,r.get("sensitivity","restricted"))
                            except Denied:
                                continue
                            self.store.audit(db,actor,"remote_read",p)
                        if a.get("entity") and r.get("entity")!=a["entity"]:
                            continue
                        if a.get("query") and a["query"].lower() not in encode(r).lower():
                            continue
                        result.append(r)
            return result[:max(1,min(int(a.get("limit",20)),100))]
        if name in ("propose_knowledge","propose_batch"):
            items=[a["item"]] if name=="propose_knowledge" else a["items"]
            if not isinstance(items,list) or len(items)>50:
                raise ValueError("Invalid batch")
            results=[]
            for item in items:
                p=item.get("provider")
                if p in self.remotes:
                    if not all(isinstance(item.get(k),str) and item[k] for k in ("provider","field","entity","source")) or item.get("kind") not in ("statement","inference") or "value" not in item:
                        raise ValueError("Invalid assertion")
                    if item["field"].split(".")[0] in ("health","finance","psychology") and item.get("sensitivity")!="restricted":
                        raise Denied("Restricted field requires restricted sensitivity")
                    with self.store.db() as db:
                        self.store.check(db,actor,"propose",p,item.get("field"),purpose,item.get("sensitivity","normal"))
                        self.store.audit(db,actor,"remote_propose",p)
                    results.append(adapters.propose(self.remotes[p],p,item,purpose))
                else:
                    results.append(self.store.propose(actor,item,purpose))
            return results[0] if name=="propose_knowledge" else results
        raise ValueError("Unknown tool")
    def rpc(self, actor, msg):
        if "id" not in msg:
            return None
        ident=msg["id"]
        method=msg.get("method")
        if method=="initialize":
            version=msg.get("params",{}).get("protocolVersion")
            result={"protocolVersion":version if version in ("2024-11-05","2025-03-26","2025-06-18","2025-11-25") else "2025-06-18",
                    "capabilities":{"tools":{}},"serverInfo":{"name":"knowledge-gateway","version":"0.1.0"}}
        elif method=="ping":
            result={}
        elif method=="tools/list":
            result={"tools":definitions()}
        elif method=="tools/call":
            p=msg.get("params",{})
            try:
                value=self.call(actor,p["name"],p.get("arguments",{}))
                result={"content":[{"type":"text","text":encode(value)}]}
            except (Denied,ValueError,KeyError,TypeError) as e:
                result={"isError":True,"content":[{"type":"text","text":str(e)}]}
        else:
            return {"jsonrpc":"2.0","id":ident,"error":{"code":-32601,"message":"Method not found"}}
        return {"jsonrpc":"2.0","id":ident,"result":result}

def handler(service):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self,*args):
            pass
        def send(self,status,data,ctype="application/json"):
            raw=(encode(data) if ctype=="application/json" else data).encode()
            self.send_response(status)
            self.send_header("Content-Type",ctype)
            self.send_header("Content-Length",str(len(raw)))
            self.send_header("Cache-Control","no-store")
            self.send_header("X-Content-Type-Options","nosniff")
            self.end_headers()
            self.wfile.write(raw)
        def do_GET(self):
            if self.path=="/":
                return self.send(200,Path(__file__).with_name("dashboard.html").read_text(),"text/html; charset=utf-8")
            self.send(404,{"error":"Not found"})
        def do_POST(self):
            try:
                host=self.headers.get("Host","").split(":")[0]
                origin=self.headers.get("Origin")
                if host not in ("127.0.0.1","localhost") or (origin and origin not in ("http://"+self.headers["Host"],)):
                    raise Denied("Origin denied")
                auth=self.headers.get("Authorization","")
                if not auth.startswith("Bearer "):
                    raise Denied("Bearer credential required")
                actor=service.store.auth(auth[7:])
                length=int(self.headers.get("Content-Length","0"))
                if not 0 < length <= 1_000_000:
                    raise ValueError("Invalid body size")
                a=json.loads(self.rfile.read(length))
                if not isinstance(a,dict):
                    raise ValueError("Expected object")
                if self.path=="/mcp":
                    result=service.rpc(actor,a)
                    if result is None:
                        return self.send(202,{})
                elif self.path.startswith("/v1/"):
                    op=self.path[4:]
                    if op=="admin/grant":
                        service.store.owner(actor)
                        result=service.store.grant(actor["user"],a["app"],a["policy"],int(a["ttl"]))
                    elif op=="admin/register":
                        result=service.store.register(actor,a["id"],a["domains"]) or {"ok":True}
                    elif op=="admin/revoke":
                        result=service.store.revoke(actor,a["id"]) or {"ok":True}
                    elif op=="admin/review":
                        result=service.store.review(actor,a["id"],a["state"]) or {"ok":True}
                    elif op=="admin/erase":
                        result=service.store.erase(actor,a["id"]) or {"ok":True}
                    elif op=="admin/activity":
                        result=service.store.activity(actor)
                    elif op=="admin/pending":
                        result=service.store.pending(actor)
                    elif op=="admin/grants":
                        result=service.store.grants(actor)
                    else:
                        result=service.call(actor,op,a)
                else:
                    return self.send(404,{"error":"Not found"})
                self.send(200,result)
            except Denied as e:
                self.send(403,{"error":str(e)})
            except (ValueError,KeyError,TypeError) as e:
                self.send(400,{"error":str(e)})
            except (OSError,urllib.error.URLError):
                self.send(502,{"error":"Provider unavailable"})
    return Handler

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("mode",choices=["init","serve","stdio"])
    parser.add_argument("--db",default="gateway.sqlite")
    parser.add_argument("--user",default="local")
    parser.add_argument("--port",type=int,default=8766)
    parser.add_argument("--config")
    args=parser.parse_args()
    os.umask(0o077)
    store=Store(args.db)
    if args.mode=="init":
        path=Path(args.db+".secret")
        if path.exists():
            raise SystemExit("Owner credential already exists")
        grant=store.grant(args.user,"owner",{},31536000,owner=True)
        with path.open("x") as f:
            f.write(grant["token"])
        print("Owner credential saved to",path)
        return
    config=tomllib.loads(Path(args.config).read_text()) if args.config else {}
    service=Service(store,config.get("providers",{}))
    if args.mode=="stdio":
        token=os.environ.get("GATEWAY_TOKEN","")
        for line in sys.stdin:
            try:
                response=service.rpc(store.auth(token),json.loads(line))
                if response is not None:
                    print(encode(response),flush=True)
            except (ValueError,Denied,KeyError,TypeError):
                print(encode({"jsonrpc":"2.0","id":None,"error":{"code":-32600,"message":"Invalid request"}}),flush=True)
        return
    server=ThreadingHTTPServer(("127.0.0.1",args.port),handler(service))
    print("Listening on http://127.0.0.1:"+str(args.port),flush=True)
    server.serve_forever()

if __name__=="__main__":
    main()
