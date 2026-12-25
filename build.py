from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
import json, subprocess, hashlib

root = Path(__file__).resolve().parent
src = root / "src"
manifest = (src / "manifest.json").read_bytes()
meta = json.loads(manifest)
version = meta["version"]
addon = meta["applications"]["zotero"]
assert addon["update_url"].startswith("https://")
code = '"use strict";\n' + '\n'.join((src / (name + ".js")).read_text(encoding="utf8")
                                      for name in ["theme", "dom", "templates", "vault", "core", "notes", "paper", "mindmap", "discovery", "quality", "metrics", "smart", "explore", "watch", "digest", "library", "tags", "mcp", "journal", "popup", "reader", "settings", "workbench", "lifecycle"])
subprocess.run(["node", "--check"], input=code.encode(), check=True)
target = root / "dist" / f"ScholarRill-{version}.xpi"
target.parent.mkdir(exist_ok=True)
with ZipFile(target, "w") as archive:
    files = [("manifest.json", manifest), ("bootstrap.js", code.encode())]
    for locale in ("zh-CN", "en-US"):
        files.append((f"locale/{locale}/leafread.ftl", (src / "locale" / locale / "leafread.ftl").read_bytes()))
    for name, payload in files:
        archive.writestr(ZipInfo(name), payload, compress_type=ZIP_DEFLATED)
with ZipFile(target) as archive:
    assert archive.testzip() is None and archive.read("bootstrap.js") == code.encode()
    assert archive.read("locale/zh-CN/leafread.ftl") == files[2][1]
digest = hashlib.sha256(target.read_bytes()).hexdigest()
update_manifest = {
    "addons": {
        addon["id"]: {
            "updates": [
                {
                    "version": version,
                    "update_link": f"https://github.com/YanSH258/ScholarRill/releases/download/v{version}/ScholarRill-{version}.xpi",
                    "update_hash": f"sha256:{digest}",
                    "applications": {
                        "zotero": {
                            "strict_min_version": addon["strict_min_version"],
                            "strict_max_version": addon["strict_max_version"],
                        }
                    },
                }
            ]
        }
    }
}
update_path = root / "dist" / "update.json"
update_path.write_text(json.dumps(update_manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf8")
print(target, digest)
print(update_path)
