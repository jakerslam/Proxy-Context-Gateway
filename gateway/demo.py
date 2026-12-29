"""Synthetic end-to-end HTTP demonstration using two independent credentials."""
import json
import tempfile
import threading
import urllib.request
from pathlib import Path
from http.server import ThreadingHTTPServer
from .core import Store
from .server import Service, handler

def main():
    with tempfile.TemporaryDirectory() as directory:
        store=Store(Path(directory)/"demo.sqlite")
        owner=store.grant("synthetic","owner",{},3600,owner=True)
        policy={"operations":["discover","read","propose"],"providers":["lifeatlas"],
                "fields":["technology.device.model"],"purposes":["coding"]}
        first=store.grant("synthetic","agent-a",policy,3600)
        second=store.grant("synthetic","agent-b",policy,3600)
        server=ThreadingHTTPServer(("127.0.0.1",0),handler(Service(store)))
        thread=threading.Thread(target=server.serve_forever,daemon=True)
        thread.start()
        def request(token,path,body):
            req=urllib.request.Request(f"http://127.0.0.1:{server.server_port}"+path,
                data=json.dumps(body).encode(),headers={"Authorization":"Bearer "+token,
                "Content-Type":"application/json"},method="POST")
            with urllib.request.urlopen(req) as r:
                return json.load(r)
        try:
            request(owner["token"],"/v1/admin/register",{"id":"lifeatlas","domains":["technology"]})
            item={"provider":"lifeatlas","field":"technology.device.model","entity":"work laptop",
                  "value":"ExampleBook","source":"synthetic:statement-1","kind":"statement"}
            proposal=request(first["token"],"/v1/propose_knowledge",{"purpose":"coding","item":item})
            assert request(second["token"],"/v1/get_knowledge",{"purpose":"coding"})==[]
            request(owner["token"],"/v1/admin/review",{"id":proposal["id"],"state":"accepted"})
            result=request(second["token"],"/v1/get_knowledge",{"purpose":"coding"})
            assert result[0]["value"]=="ExampleBook"
            print("REST acquisition, owner review and second agent retrieval:",result[0]["value"])
            rpc=request(second["token"],"/mcp",{"jsonrpc":"2.0","id":1,"method":"tools/call",
                "params":{"name":"get_knowledge","arguments":{"purpose":"coding"}}})
            assert "ExampleBook" in rpc["result"]["content"][0]["text"]
            print("MCP retrieval passed")
        finally:
            server.shutdown()
            server.server_close()
            thread.join()
if __name__=="__main__":
    main()
