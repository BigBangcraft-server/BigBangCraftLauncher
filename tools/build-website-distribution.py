"""Prepare an immutable BigMonCraft launcher release for the official website."""

import argparse
import json
import re
from pathlib import Path, PurePosixPath
from urllib.parse import urlparse
from zipfile import ZipFile

from distribution_manifest import digest, prepare_distribution, read_notes, verify_export


CONTENT_ROOTS = {"mods", "resourcepacks", "datapacks", "shaderpacks"}
OVERRIDE_ROOTS = {"config", "defaultconfigs", "scripts", "fancymenu_data", "moonlight-global-datapacks", "licenses"}
WEBSITE = "https://bigbangcraft.com.br/launcher/pack"


def approved_url(url, host):
    parsed = urlparse(url)
    if parsed.scheme != "https" or parsed.netloc != host or parsed.fragment or parsed.query:
        raise ValueError(f"Origem não permitida: {url}")
    return url


def build(args):
    version = verify_export(args.export)
    if not re.fullmatch(re.escape(version) + r"-[a-f0-9]{12}", args.release):
        raise ValueError("Identificador de release não corresponde à versão")
    origin = f"{WEBSITE}/releases/{args.release}"
    with ZipFile(args.modrinth) as index_zip, ZipFile(args.curseforge) as curseforge_zip:
        index = json.loads(index_zip.read("modrinth.index.json"))
        curseforge = json.loads(curseforge_zip.read("manifest.json"))
    if index["versionId"] != version or curseforge["version"] != version:
        raise ValueError("Os três formatos precisam representar a mesma versão")
    modrinth = {entry["path"]: entry for entry in index["files"]}
    curseforge_ids = {(item["projectID"], item["fileID"]) for item in curseforge["files"]}
    instance = json.loads(args.instance.read_text())
    curseforge_by_hash = {
        checksum["value"]: addon["installedFile"]
        for addon in instance["installedAddons"]
        if addon["allowModDistribution"] is True
        and (addon["addonID"], addon["installedFile"]["id"]) in curseforge_ids
        for checksum in addon["installedFile"]["hashes"] if checksum["type"] == 1
    }
    args.output.mkdir()
    (args.output / "files").mkdir()
    stats = {"modrinth": 0, "curseforge": 0, "bigbangcraft": 0}

    def write_local(data, route):
        (args.output / route.lstrip("/")).write_bytes(data)
        stats["bigbangcraft"] += 1
        return origin + route

    def select_source(name, data, route):
        path = PurePosixPath(name)
        if name in modrinth:
            entry = modrinth.pop(name)
            if entry["fileSize"] != len(data) or entry["hashes"]["sha512"] != digest(data, "sha512"):
                raise ValueError(f"Arquivo diferente da versão no Modrinth: {name}")
            stats["modrinth"] += 1
            return approved_url(entry["downloads"][0], "cdn.modrinth.com")
        if path.parts[0] in CONTENT_ROOTS:
            download = curseforge_by_hash.get(digest(data, "sha1"))
            if download and download["fileName"] == path.name and download.get("downloadUrl"):
                stats["curseforge"] += 1
                return approved_url(download["downloadUrl"], "edge.forgecdn.net")
            if name == args.first_party:
                # Conferir a licença dentro do JAR contra a licença do projeto próprio.
                from io import BytesIO
                with ZipFile(BytesIO(data)) as mod:
                    if mod.read("LICENSE_big-minecraft-addons").strip() != args.license.read_bytes().strip():
                        raise ValueError(f"Licença do Addons não corresponde ao projeto: {name}")
                return write_local(data, route)
            raise ValueError(f"Arquivo sem origem autorizada no inventário: {name}")
        if path.parts[0] not in OVERRIDE_ROOTS and name != "servers.dat":
            raise ValueError(f"Arquivo fora dos overrides do BigMonCraft: {name}")
        return write_local(data, route)

    notes_path = args.notes if args.notes else args.export.with_name("alteracoes.md")
    notes = notes_path.read_text(encoding="utf-8").strip() if notes_path.is_file() else ""
    with ZipFile(args.export) as archive:
        distribution, fabric_profile, _ = prepare_distribution(archive, version, origin, select_source, notes=notes)
    if modrinth:
        raise ValueError("Alguns arquivos do manifesto Modrinth estão ausentes no export")
    (args.output / "distribution.json").write_bytes(distribution)
    (args.output / "fabric-profile.json").write_bytes(fabric_profile)
    (args.output / "logo.png").write_bytes(args.logo.read_bytes())
    print(json.dumps({"version": version, "release": args.release, **stats}, ensure_ascii=False))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ("export", "modrinth", "curseforge", "instance", "license", "logo", "output"):
        parser.add_argument("--" + arg, type=Path, required=True)
    parser.add_argument("--notes", type=Path)
    parser.add_argument("--first-party", required=True)
    parser.add_argument("--release", required=True)
    build(parser.parse_args())
