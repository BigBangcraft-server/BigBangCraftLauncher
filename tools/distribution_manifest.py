"""Convert a checked BigMonCraft export into Helios distribution metadata."""

import hashlib
import json
import re
from pathlib import PurePosixPath
from urllib.parse import quote
from urllib.request import urlopen


def digest(data, algorithm):
    return hashlib.new(algorithm, data, usedforsecurity=False).hexdigest()


def artifact(data, url, path=None):
    result = {"size": len(data), "MD5": digest(data, "md5"), "sha256": digest(data, "sha256"), "url": url}
    if path is not None:
        result["path"] = path
    return result


def library_module(entry, kind):
    group, name, version = entry["name"].split(":")
    relative = f"{group.replace('.', '/')}/{name}/{version}/{name}-{version}.jar"
    if entry["url"] != "https://maven.fabricmc.net/":
        raise ValueError(f"Unexpected Fabric Maven origin for {entry['name']}")
    url = entry["url"] + quote(relative, safe="/")
    if "md5" in entry and "sha256" in entry and "size" in entry:
        info = {"url": url, "MD5": entry["md5"], "sha256": entry["sha256"], "size": entry["size"]}
    else:
        with urlopen(url, timeout=20) as response:
            info = artifact(response.read(16 * 1024 * 1024), url)
    return {"type": kind, "id": entry["name"], "name": name, "artifact": info}


def verify_export(path):
    match = re.fullmatch(r"BigMonCraft-(\d+\.\d+\.\d+(?:-[\w.-]+)?)-Technic\.zip", path.name)
    if match is None:
        raise ValueError("Expected a versioned BigMonCraft Technic export")
    with path.open("rb") as stream:
        actual = hashlib.file_digest(stream, "sha256").hexdigest()
    expected_record = f"{actual}  {path.name}"
    if expected_record not in path.with_name("SHA256SUMS").read_text().splitlines():
        raise ValueError(f"{path.name} fails its release checksum")
    return match[1]


def read_notes(export):
    notes = export.with_name("alteracoes.md")
    return notes.read_text(encoding="utf-8").strip() if notes.is_file() else ""


def prepare_distribution(archive, version, origin, source=None, notes=""):
    profile = json.loads(archive.read("bin/version.json"))
    minecraft = profile["inheritsFrom"]
    fabric = next(entry for entry in profile["libraries"] if entry["name"].startswith("net.fabricmc:fabric-loader:"))
    loader_name = f"fabric-loader-{fabric['name'].split(':')[2]}-{minecraft}"
    profile["id"] = loader_name
    profile_data = json.dumps(profile).encode()
    modules = [library_module(entry, "Library") for entry in profile["libraries"] if entry != fabric]
    modules.append({
        "type": "VersionManifest",
        "id": loader_name,
        "name": loader_name,
        "artifact": artifact(profile_data, origin + "/fabric-profile.json"),
    })
    loader = library_module(fabric, "Fabric")
    loader["subModules"] = modules

    file_modules = []
    routes = {}
    names = set()
    for info in archive.infolist():
        name = info.filename
        if info.is_dir() or name == "bin/version.json":
            continue
        path = PurePosixPath(name)
        if path.is_absolute() or path.as_posix() != name or "\\" in name or ":" in name or ".." in path.parts:
            raise ValueError(f"Unsafe path in export: {name}")
        if name.casefold() in names or (info.external_attr >> 16) & 0o170000 == 0o120000:
            raise ValueError(f"Ambiguous path in export: {name}")
        names.add(name.casefold())
        route = f"/files/{len(file_modules)}"
        data = archive.read(info)
        routes[route] = info
        file_modules.append({
            "id": name,
            "name": path.name,
            "type": "File",
            "artifact": artifact(data, source(name, data, route) if source else origin + route, name),
        })

    server = {
        "id": "bigmoncraft",
        "name": "BigMonCraft",
        "description": "Além das Ruínas",
        "version": version,
        "address": "play.bigbangcraft.com.br",
        "minecraftVersion": minecraft,
        "mainServer": True,
        "autoconnect": False,
        "javaOptions": {"supported": ">=21 <22", "suggestedMajor": 21},
        "icon": origin + "/logo.png",
        "modules": [loader, *file_modules],
    }
    if notes:
        server["notes"] = notes
    if profile.get("releaseTime"):
        server["releaseTime"] = profile["releaseTime"]
    distribution = {
        "version": "1.0.0",
        "rss": "",
        "servers": [server],
    }
    return json.dumps(distribution).encode(), profile_data, routes
