"""Deploy a previously built image. Never send the plaintext bootstrap password to Portainer."""

import re, os, sys, secrets, subprocess, ipaddress
from portainer import api, eid, host, pathlib, docker, json

legacy = json.loads((pathlib.Path(__file__).resolve().parents[1] / "compat.json").read_text())["previousName"].lower()

tag = sys.argv[1]
assert re.fullmatch("[A-Za-z0-9_.-]+", tag)
name = "wikigent"
def configure_storage(compose):
    origin = os.environ.get("WIKIGENT_S3_HTTP_ORIGIN", os.getenv(legacy.upper()+"_S3_HTTP_ORIGIN", ""))
    if not origin:
        return compose
    match = re.fullmatch(r"http://([\d.]+):(\d{1,5})", origin)
    if not match or not ipaddress.IPv4Address(match[1]).is_private or not 0 < int(match[2]) <= 65535:
        raise ValueError("Expected a private IPv4 storage endpoint with a port")
    line = f'      WIKIGENT_S3_HTTP_ORIGIN: "{origin}"'
    if '      WIKIGENT_S3_HTTP_ORIGIN:' in compose:
        return re.sub(r'      WIKIGENT_S3_HTTP_ORIGIN: [^\n]*', line, compose)
    assert '    environment:\n' in compose
    return compose.replace('    environment:\n', '    environment:\n'+line+'\n', 1)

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
    if ':/app/keys' not in compose:
        assert '      - library:/app/data' in compose and '\nvolumes:\n  library:' in compose
        compose = compose.replace('      - library:/app/data', '      - library:/app/data\n      - keys:/app/keys').replace('\nvolumes:\n  library:', '\nvolumes:\n  keys:\n  library:')
    compose = configure_storage(compose)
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
      - keys:/app/keys
    security_opt:
      - no-new-privileges:true
    cap_drop: [ALL]
volumes:
  keys:
  library:
"""
    compose = configure_storage(compose)
    result = api(
        "stacks/create/standalone/string?endpointId=" + str(eid),
        {"name": name, "stackFileContent": compose, "env": []},
    )
print("stack", result["Id"], result["Name"], result["Status"])
