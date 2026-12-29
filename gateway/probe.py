"""Exercise the running synthetic stack using the MCP HTTP protocol."""
import json
import urllib.request
import urllib.error
from pathlib import Path
from .local import LOCAL

def main():
    token=json.loads((LOCAL/"credentials.json").read_text())["GATEWAY_TOKEN"]
    url="http://127.0.0.1:18766/mcp"
    def rpc(method,params=None,ident=1):
        body={"jsonrpc":"2.0","method":method}
        if ident is not None: body["id"]=ident
        if params is not None: body["params"]=params
        req=urllib.request.Request(url,data=json.dumps(body).encode(),method="POST",headers={
            "Authorization":"Bearer "+token,"Content-Type":"application/json",
            "Accept":"application/json, text/event-stream"})
        with urllib.request.urlopen(req,timeout=20) as response:
            data=response.read()
            return json.loads(data) if data else None
    def tool(name,**args):
        result=rpc("tools/call",{"name":name,"arguments":{"purpose":"coding",**args}})["result"]
        if result.get("isError"): raise RuntimeError(result)
        return json.loads(result["content"][0]["text"])
    init=rpc("initialize",{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"local-probe","version":"1"}})
    print("MCP negotiated:",init["result"]["protocolVersion"])
    rpc("notifications/initialized",ident=None)
    print("Tools:",", ".join(t["name"] for t in rpc("tools/list")["result"]["tools"]))
    print("Providers:",", ".join(p["id"] for p in tool("discover_providers")))
    for provider,field in [("lifeatlas","technology.device.model"),("psychmap","psychology.preferences")]:
        rows=tool("get_knowledge",provider=provider,field=field)
        print(provider,"records:",len(rows))
        if not rows: raise RuntimeError("Expected synthetic fixture from "+provider)
        print("  ",rows[0]["state"],rows[0]["kind"],rows[0]["value"])
    proposal=tool("propose_knowledge",item={"provider":"lifeatlas","field":"technology.device.model",
        "entity":"Synthetic second laptop","value":"ExampleBook Two","source":"synthetic:probe","kind":"statement"})
    print("LifeAtlas proposal:",proposal)
    proposal=tool("propose_knowledge",item={"provider":"psychmap","field":"psychology.preferences",
        "entity":"synthetic","value":"The synthetic user prefers examples.","source":"synthetic:probe-psych",
        "evidence":"I prefer examples.","kind":"inference","sensitivity":"restricted"})
    print("PsychMap proposal:",proposal)
    try:
        tool("get_knowledge",purpose="unauthorized",field="technology.device.model")
    except RuntimeError:
        print("Unauthorized purpose denied")
    else: raise RuntimeError("Expected denial")

if __name__=="__main__": main()
