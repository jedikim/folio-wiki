"""Deploy a previously built image. Never send the plaintext bootstrap password to Portainer."""

import re, os, sys, secrets, subprocess
from portainer import api, eid, host, pathlib, docker

tag = sys.argv[1]
assert re.fullmatch("[A-Za-z0-9_.-]+", tag)
name = "folio-wiki"
port = int(os.getenv("FOLIO_PORT", "18740"))
stack = next(
    (s for s in api("stacks") if s["Name"] == name and s["EndpointId"] == eid), None
)
assert any(
    f"{name}:{tag}" in (i["RepoTags"] or []) for i in api(docker + "images/json")
)
if stack:
    old = api(f"stacks/{stack['Id']}/file")["StackFileContent"]
    assert "# managed by folio-wiki" in old
    compose = re.sub(r"image: folio-wiki:[\w.-]+", f"image: {name}:{tag}", old)
    assert compose != old
    result = api(
        f"stacks/{stack['Id']}?endpointId={eid}",
        {"stackFileContent": compose, "env": [], "prune": False, "pullImage": False},
        "PUT",
    )
else:
    assert not any(
        p.get("PublicPort") == port
        for c in api(docker + "containers/json?all=true")
        for p in c["Ports"]
    )
    credentials = pathlib.Path(".env.admin")
    if not credentials.exists():
        with os.fdopen(
            os.open(credentials, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600), "w"
        ) as f:
            f.write(
                "ADMIN_USER=admin\nADMIN_PASSWORD=" + secrets.token_urlsafe(24) + "\n"
            )
    password = credentials.read_text().split("ADMIN_PASSWORD=")[1].strip()
    script = "const c=require('node:crypto'),s=c.randomBytes(32).toString('base64url'); console.log(s+'.'+c.scryptSync(require('node:fs').readFileSync(0,'utf8'),s,64).toString('hex'))"
    hashed = (
        subprocess.check_output(["node", "-e", script], input=password.encode())
        .decode()
        .strip()
    )
    compose = f"""# managed by folio-wiki
services:
  wiki:
    image: {name}:{tag}
    pull_policy: never
    restart: unless-stopped
    ports:
      - "{host}:{port}:18740"
    environment:
      ADMIN_HASH: "{hashed}"
    volumes:
      - library:/app/data
    security_opt:
      - no-new-privileges:true
    cap_drop: [ALL]
volumes:
  library:
"""
    result = api(
        "stacks/create/standalone/string?endpointId=" + str(eid),
        {"name": name, "stackFileContent": compose, "env": []},
    )
print("stack", result["Id"], result["Name"], result["Status"])
