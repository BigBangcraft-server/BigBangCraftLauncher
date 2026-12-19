"""Serve a verified, complete Technic export to a local development launcher."""

import argparse
import shutil
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from distribution_manifest import prepare_distribution, read_notes, verify_export


def serve(path, port):
    version = verify_export(path)
    notes = read_notes(path)
    with zipfile.ZipFile(path) as archive:
        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                if self.path in static:
                    kind, data = static[self.path]
                    self.respond(kind, len(data))
                    self.wfile.write(data)
                elif self.path in routes:
                    info = routes[self.path]
                    self.respond("application/octet-stream", info.file_size)
                    with archive.open(info) as source:
                        shutil.copyfileobj(source, self.wfile)
                else:
                    self.send_error(404)

            def respond(self, content_type, size):
                self.send_response(200)
                self.send_header("Content-Type", content_type)
                self.send_header("Content-Length", str(size))
                self.send_header("Cache-Control", "no-store")
                self.end_headers()

        with ThreadingHTTPServer(("127.0.0.1", port), Handler) as server:
            origin = f"http://127.0.0.1:{server.server_port}"
            distribution, fabric_profile, routes = prepare_distribution(archive, version, origin, notes=notes)
            logo = Path(__file__).resolve().parents[1] / "app/assets/images/bigbangcraft.png"
            static = {
                "/distribution.json": ("application/json", distribution),
                "/fabric-profile.json": ("application/json", fabric_profile),
                "/logo.png": ("image/png", logo.read_bytes()),
            }
            print(f"{origin}/distribution.json — BigMonCraft {version}, {len(routes)} arquivos", flush=True)
            server.serve_forever()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("export", type=Path)
    parser.add_argument("--port", type=int, default=0)
    args = parser.parse_args()
    try:
        serve(args.export, args.port)
    except KeyboardInterrupt:
        pass
