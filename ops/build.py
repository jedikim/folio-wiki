import io, tarfile, sys
from portainer import docker, request, json

archive = io.BytesIO()
with tarfile.open(fileobj=archive, mode="w:gz") as tar:
    for path in [
        "Dockerfile",
        "package.json",
        "package-lock.json",
        "server.mjs",
        "vault.mjs",
        "search.mjs",
        "boards.mjs",
        "review.mjs",
        "cc.mjs",
        "anchors.mjs",
        "site.mjs",
        "compat.mjs",
        "compat.json",
        "ops/clone-db.mjs",
        "ops/restore.mjs",
        "ops/recovery-key.mjs",
        "ops/backup.mjs",
        "ai",
        "dist",
    ]:
        tar.add(path)
tag = "wikigent:" + sys.argv[1]
print("Building", tag, flush=True)
with request(docker + "build?rm=1&t=" + tag, archive.getvalue()) as stream:
    for line in stream:
        if not line.strip():
            continue
        step = json.loads(line)
        if "error" in step:
            raise RuntimeError(step["error"])
        if "stream" in step:
            print(step["stream"].strip(), flush=True)
