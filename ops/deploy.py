"""Deploy a previously built image. Never send the plaintext bootstrap password to Portainer."""

import re, os, sys, secrets, subprocess
from portainer import api, eid, host, pathlib, docker, json

legacy = json.loads((pathlib.Path(__file__).resolve().parents[1] / "compat.json").read_text())["previousName"].lower()

tag = sys.argv[1]
assert re.fullmatch("[A-Za-z0-9_.-]+", tag)
name = "wikigent"
port = int(os.getenv("WIKIGENT_PORT", os.getenv(legacy.upper()+"_PORT", "18740")))
# New installations use Wikigent. Keep an existing stack's volume namespace.
stacks = {s["Name"]:s for s in api("stacks") if s["EndpointId"] == eid}
stack = stacks.get(name) or stacks.get(legacy)
assert any(
    f"{name}:{tag}" in (i["RepoTags"] or []) for i in api(docker + "images/json")
)
if stack:
    old = api(f"stacks/{stack['Id']}/file")["StackFileContent"]
    old = old.replace(f"# managed by {legacy}", "# managed by wikigent")
    old = old.replace(legacy.upper()+"_S3_HTTP_ORIGIN:", "WIKIGENT_S3_HTTP_ORIGIN:")
    assert "# managed by wikigent" in old
    compose = re.sub(rf"image: (?:wikigent|{legacy}):[\w.-]+", f"image: {name}:{tag}", old)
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
    compose = f"""# managed by wikigent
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
