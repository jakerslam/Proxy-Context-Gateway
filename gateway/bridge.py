"""Local MCP stdio entry point. Reads credentials from ignored runtime files."""
import json
import os
import sys
from .local import ROOT, LOCAL

def main():
    env=os.environ.copy()
    env.update(json.loads((LOCAL/"credentials.json").read_text()))
    os.chdir(ROOT)
    os.execve(sys.executable,[sys.executable,"-m","gateway.server","stdio","--db",str(LOCAL/"gateway.sqlite"),
                              "--config",str(LOCAL/"providers.toml")],env)

if __name__=="__main__": main()
