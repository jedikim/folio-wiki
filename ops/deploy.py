"""Deploy a previously built image. Never send the plaintext bootstrap password to Portainer."""

import re, os, sys, secrets, subprocess
from portainer import api, eid, host, pathlib, docker

tag = sys.argv[1]
assert re.fullmatch("[A-Za-z0-9_.-]+", tag)
name = "wikicrew"
port = int(os.getenv("WIKICREW_PORT", "18740"))
stack = next(
    (s for s in api("stacks") if s["Name"] == name and s["EndpointId"] == eid), None
)
assert any(
    f"{name}:{tag}" in (i["RepoTags"] or []) for i in api(docker + "images/json")
)
if stack:
    old = api(f"stacks/{stack['Id']}/file")["StackFileContent"]
    assert "# managed by wikicrew" in old
    compose = re.sub(r"image: wikicrew:[\w.-]+", f"image: {name}:{tag}", old)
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
    admin = dict(line.split("=", 1) for line in credentials.read_text().splitlines() if "=" in line)
    username = admin.get("ADMIN_USER", "admin")
    assert re.fullmatch("[A-Za-z0-9_-]{1,32}", username)
    password = admin["ADMIN_PASSWORD"]
    assert 10 <= len(password) <= 200
    script = "const c=require('node:crypto'),s=c.randomBytes(32).toString('base64url'); console.log(s+'.'+c.scryptSync(require('node:fs').readFileSync(0,'utf8'),s,64).toString('hex'))"
    hashed = (
        subprocess.check_output(["node", "-e", script], input=password.encode())
        .decode()
        .strip()
    )
    compose = f"""# managed by wikicrew
services:
  wiki:
    image: {name}:{tag}
    pull_policy: never
    restart: unless-stopped
    ports:
      - "{host}:{port}:18740"
    environment:
      ADMIN_USER: "{username}"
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
