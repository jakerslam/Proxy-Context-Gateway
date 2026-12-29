"""Run isolated synthetic LifeAtlas, PsychMap and gateway services."""
import json
import os
import secrets
import signal
import subprocess
import sys
import time
import urllib.request
from pathlib import Path
from .core import Store

ROOT=Path(__file__).resolve().parent.parent
LOCAL=ROOT/".local"
LIFE=Path(os.environ.get("LIFEATLAS_DIR",ROOT.parent/"LifeAtlas")).resolve()
PSYCH=Path(os.environ.get("PSYCHMAP_DIR",ROOT.parent/"psych map")).resolve()
CONTAINER="proxy-gateway-synthetic-pg"

def wait_http(url, process, token=None, body=None):
    for _ in range(120):
        if process.poll() is not None:
            raise RuntimeError("Service exited; inspect .local logs")
        try:
            req=urllib.request.Request(url,data=json.dumps(body).encode() if body else None,
                headers={"Authorization":"Bearer "+token,"Content-Type":"application/json"} if token else {})
            with urllib.request.urlopen(req,timeout=1) as r:
                return json.load(r)
        except (OSError,ValueError):
            time.sleep(.5)
    raise RuntimeError("Service readiness timed out: "+url)

def main():
    os.umask(0o077)
    LOCAL.mkdir(exist_ok=True)
    if (LOCAL/"running.lock").exists():
        raise SystemExit("Local stack lock exists. Check running processes and remove .local/running.lock if stale.")
    (LOCAL/"running.lock").write_text(str(os.getpid()))
    processes=[]
    logs=[]
    container_started=False
    def launch(label,cmd,cwd,env):
        log=(LOCAL/(label+".log")).open("w")
        logs.append(log)
        p=subprocess.Popen(cmd,cwd=cwd,env=env,stdout=log,stderr=subprocess.STDOUT)
        processes.append(p)
        return p
    def post(url,token,data):
        req=urllib.request.Request(url,data=json.dumps(data).encode(),method="POST",
            headers={"Authorization":"Bearer "+token,"Content-Type":"application/json"})
        with urllib.request.urlopen(req,timeout=20) as r:
            return json.load(r)
    try:
        import importlib.util
        if not (LIFE/"lifeatlas/core.py").exists() or not (PSYCH/"src/server.ts").exists():
            raise RuntimeError("Set LIFEATLAS_DIR and PSYCHMAP_DIR to the provider repositories")
        sys.path.insert(0,str(LIFE))
        from lifeatlas.core import Store as LifeStore
        life=LifeStore(str(LOCAL/"lifeatlas.db"))
        policy={"actions":["read","write"],"categories":["technology"],"purposes":["coding"]}
        life_token=life.grant("gateway-synthetic",policy)["token"]
        owner=life.auth(life.grant("synthetic-owner",{"actions":["*"]})["token"])
        life.batch(owner,[{"field":"technology.device.model","label":"Synthetic laptop",
                           "value":"ExampleBook","source":"synthetic:local-demo"}],"coding")
        for row in life.search(owner,{"field":"technology.device.model","limit":500}):
            if row["source"]=="synthetic:local-demo":
                life.review(owner,row["id"],"confirmed","Synthetic fixture")
        env=os.environ.copy()
        env["PYTHONPATH"]=str(LIFE)
        lp=launch("lifeatlas",[sys.executable,"-m","lifeatlas.server","serve","--db",str(LOCAL/"lifeatlas.db"),"--port","18765"],LIFE,env)
        wait_http("http://127.0.0.1:18765/v1/get_permissions",lp,life_token,{"purpose":"coding"})
        subprocess.run(["docker","run","-d","--rm","--name",CONTAINER,"-e","POSTGRES_USER=psychmap",
            "-e","POSTGRES_PASSWORD=synthetic-local-only","-e","POSTGRES_DB=psychmap",
            "-p","127.0.0.1:55434:5432","postgres:17"],check=True,stdout=subprocess.DEVNULL)
        container_started=True
        for _ in range(60):
            r=subprocess.run(["docker","exec",CONTAINER,"pg_isready","-U","psychmap"],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
            if r.returncode==0: break
            time.sleep(1)
        penv=os.environ.copy()
        penv.update(NODE_ENV="development",DATABASE_URL="postgres://psychmap:synthetic-local-only@127.0.0.1:55434/psychmap",
            PSYCHMAP_KEY_HEX=secrets.token_hex(32),PORT="13100")
        pt=secrets.token_urlsafe(32)
        po=secrets.token_urlsafe(32)
        penv["PSYCHMAP_DEV_IDENTITIES"]=json.dumps({po:{"subject":"synthetic","app":"owner"},pt:{"subject":"synthetic","app":"gateway"}})
        subprocess.run([str(PSYCH/"node_modules/.bin/tsx"),"src/migrate.ts"],cwd=PSYCH,env=penv,check=True)
        pp=launch("psychmap",[str(PSYCH/"node_modules/.bin/tsx"),"src/server.ts"],PSYCH,penv)
        wait_http("http://127.0.0.1:13100/health",pp)
        domains=["preferences","values","cognition"]
        post("http://127.0.0.1:13100/v1/grants",po,{"app":"gateway","capabilities":["read_domain","submit_observations","read_observations","request_analysis"],
            "domains":domains,"purposes":["coding"],"maxSensitivity":"sensitive","expiresAt":"2099-01-01T00:00:00.000Z"})
        post("http://127.0.0.1:13100/v1/observations",pt,{"purpose":"coding","observation":{
            "statement":"The synthetic user prefers concise explanations.","source_excerpt":"I prefer concise explanations.",
            "observation_type":"third_party_report","domain":"preferences","context":"Synthetic fixture",
            "external_source_id":"synthetic:preference-1"}})
        gs=Store(LOCAL/"gateway.sqlite")
        go=gs.auth(gs.grant("synthetic","owner",{},86400,owner=True)["token"])
        for provider,ds in [("lifeatlas",["technology"]),("psychmap",["psychology"])]:
            gs.register(go,provider,ds)
        fields=["technology.device.model","psychology.preferences","psychology.values","psychology.cognition"]
        grant=gs.grant("synthetic","local-codex",{"operations":["discover","read","propose"],"providers":["lifeatlas","psychmap"],
            "fields":fields,"purposes":["coding"],"sensitivities":["restricted"]},86400)
        config='[providers.lifeatlas]\ntype="lifeatlas"\nurl="http://127.0.0.1:18765"\ntoken_env="LIFE_TOKEN"\nfields=["technology.device.model"]\n[providers.psychmap]\ntype="psychmap"\nurl="http://127.0.0.1:13100"\ntoken_env="PSYCH_TOKEN"\nfields=["psychology.preferences","psychology.values","psychology.cognition"]\n'
        (LOCAL/"providers.toml").write_text(config)
        secrets_file=LOCAL/"credentials.json"
        secrets_file.write_text(json.dumps({"GATEWAY_TOKEN":grant["token"],"LIFE_TOKEN":life_token,"PSYCH_TOKEN":pt}))
        genv=os.environ.copy()
        genv.update(json.loads(secrets_file.read_text()))
        gp=launch("gateway",[sys.executable,"-m","gateway.server","serve","--db",str(LOCAL/"gateway.sqlite"),
                            "--port","18766","--config",str(LOCAL/"providers.toml")],ROOT,genv)
        result=wait_http("http://127.0.0.1:18766/v1/discover_providers",gp,grant["token"],{"purpose":"coding"})
        print("Synthetic stack ready at http://127.0.0.1:18766/mcp",flush=True)
        print("Providers:",", ".join(p["id"] for p in result),flush=True)
        print("Run python3 -m gateway.probe in another terminal. Ctrl-C stops the stack.",flush=True)
        while all(p.poll() is None for p in processes):
            time.sleep(1)
        raise RuntimeError("A service exited; inspect .local logs")
    finally:
        for p in reversed(processes):
            p.terminate()
        for p in processes:
            try: p.wait(timeout=5)
            except subprocess.TimeoutExpired: p.kill()
        for log in logs: log.close()
        if container_started:
            subprocess.run(["docker","stop",CONTAINER],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        (LOCAL/"running.lock").unlink(missing_ok=True)

if __name__=="__main__":
    try: main()
    except KeyboardInterrupt: pass
