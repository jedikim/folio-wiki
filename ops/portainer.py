import json, urllib.request as http, urllib.parse as url, pathlib

env = dict(l.strip().split("=", 1) for l in open(".env") if l.startswith("portainer_"))
base = env["portainer_server"].strip("\"' ").rstrip("/").removesuffix("/api")
host = url.urlsplit(base).hostname


def request(path, data=None, method=None):
    binary = isinstance(data, bytes)
    req = http.Request(
        base + "/api/" + path,
        data if binary or data is None else json.dumps(data).encode(),
        headers={
            "X-API-Key": env["portainer_token"].strip("\"' "),
            "Content-Type": "application/x-tar" if binary else "application/json",
        },
        method=method,
    )
    return http.build_opener(http.ProxyHandler({})).open(req, timeout=600)


def api(*args):
    return json.load(request(*args))


ends = api("endpoints")
assert len(ends) == 1
eid = ends[0]["Id"]
docker = f"endpoints/{eid}/docker/"
if __name__ == "__main__":
    info = api(docker + "info")
    print(
        host,
        eid,
        info["Architecture"],
        info["Swarm"]["LocalNodeState"],
        info["ServerVersion"],
    )
    print(
        "ports",
        sorted(
            set(
                p["PublicPort"]
                for c in api(docker + "containers/json?all=true")
                for p in c["Ports"]
                if "PublicPort" in p
            )
        ),
    )
    print([x["Name"] for x in api("stacks") if "wiki" in x["Name"]])
    print(
        [
            t
            for x in api(docker + "images/json")
            for t in x["RepoTags"] or []
            if t.startswith("node:") or "drawio" in t
        ]
    )
