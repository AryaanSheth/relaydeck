import argparse
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import subprocess
import tarfile
import tempfile

root = Path(__file__).resolve().parent.parent
home = Path(os.environ.get("RELAYDECK_HOME") or Path.home() / ".relaydeck").resolve()
dest = home / "skills"
records = json.loads((root / "extras/skills.lock.json").read_text())
descriptions = json.loads((root / "extras/descriptions.json").read_text())
parser = argparse.ArgumentParser(description="Install locked skills into the Relaydeck profile")
parser.add_argument("names", nargs="*")
parser.add_argument("--list", action="store_true")
parser.add_argument("--archives", type=Path)
args = parser.parse_args()
if args.list:
    for entry in records:
        print(entry["name"].ljust(34), entry["repository"], entry["commit"][:12])
    raise SystemExit()
unknown = set(args.names) - {r["name"] for r in records}
if unknown:
    parser.error("Unknown skills: " + ", ".join(sorted(unknown)))
groups = {}
for entry in records:
    if not args.names or entry["name"] in args.names:
        groups.setdefault((entry["repository"], entry["commit"]), []).append(entry)

def content(archive, members, entry, filename, digest):
    rel = PurePosixPath(filename)
    if rel.is_absolute() or any(p.startswith(".") for p in rel.parts) or rel.name == "mcp.json":
        raise ValueError("Unexpected path in skill lock")
    source = filename[9:] if filename.startswith("UPSTREAM-") else entry["source_path"] + "/" + filename
    member = members[source]
    if not member.isfile() or member.size > 15_000_000:
        raise ValueError("Unexpected archive member")
    data = archive.extractfile(member).read()
    if hashlib.sha256(data).hexdigest() != digest:
        raise ValueError("Digest mismatch for " + source)
    if filename == "SKILL.md":
        front, body = data.decode().split("\n---", 1)
        description = json.dumps(descriptions[entry["name"]])
        front = re.sub(r"^description:[^\r\n]*(?:\r?\n[ \t]+[^\r\n]*)*", lambda _: "description: " + description, front, count=1, flags=re.M)
        data = (front + "\n---" + body).encode()
    return data

def install(archive, members, entry):
    name = entry["name"]
    if not re.fullmatch("[a-z0-9-]+", name):
        raise ValueError("Unexpected skill name")
    target = dest / name
    with tempfile.TemporaryDirectory(dir=dest) as tmp:
        stage = Path(tmp) / name
        for filename, digest in entry["files"].items():
            data = content(archive, members, entry, filename, digest)
            path = stage / filename
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
        if target.is_symlink():
            raise ValueError("Refusing a linked skill directory")
        if target.exists():
            expected = set(entry["files"])
            actual = {p.relative_to(target).as_posix() for p in target.rglob("*") if p.is_file() or p.is_symlink()}
            if actual != expected or any((target / f).is_symlink() or (target / f).read_bytes() != (stage / f).read_bytes() for f in expected):
                raise ValueError("Existing skill differs. Preserving " + name)
        else:
            stage.rename(target)
    print("Verified", name)

os.umask(0o077)
dest.mkdir(parents=True, exist_ok=True)
for (repo, commit), selected in groups.items():
    if not re.fullmatch(r"[a-zA-Z0-9_-]+/[a-zA-Z0-9_-]+", repo) or not re.fullmatch("[0-9a-f]{40}", commit):
        raise ValueError("Invalid upstream reference")
    with tempfile.TemporaryDirectory() as tmp:
        filename = repo.replace("/", "_") + "-" + commit[:12] + ".tar.gz"
        path = (args.archives or Path(tmp)) / filename
        if not args.archives:
            url = "https://codeload.github.com/" + repo + "/tar.gz/" + commit
            subprocess.run(["curl", "-q", "--proto", "=https", "-fsSL", "--max-time", "120", "--max-filesize", "80000000", url, "-o", str(path)], check=True)
        with tarfile.open(path, "r:gz") as archive:
            members = {m.name.split("/", 1)[1]: m for m in archive if m.isfile() and "/" in m.name}
            for entry in selected:
                install(archive, members, entry)
