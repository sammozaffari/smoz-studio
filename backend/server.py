#!/usr/bin/env python3
"""
ChromaWeave 3D — Local Fabrication API Server (Port 8765)
Provides:
  - GET  /api/health
  - POST /api/upload-mesh      (parses STL/OBJ/GLB/PLY via trimesh & extracts 2D slice contours for 60fps WebGL halftone preview)
  - POST /api/export           (builds watertight multi-filament Bambu .3MF or pre-sliced Nozzleboss .gcode.3mf)
  - POST /api/open-in-bambu    (builds & opens plate directly in /Applications/BambuStudio.app)
  - GET  /api/download/<file>  (downloads generated .3mf / .gcode.3mf / .gcode)
"""

from __future__ import annotations

import base64
import json
import mimetypes
import os
import sys
import time
import traceback
import urllib.parse
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import numpy as np
import trimesh

BACKEND_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_DIR = os.path.dirname(BACKEND_DIR)
UPLOADS_DIR = os.path.join(BACKEND_DIR, "uploads")
EXPORTS_DIR = os.path.join(PROJECT_DIR, "exports")
DIST_DIR = os.path.join(PROJECT_DIR, "dist")

os.makedirs(UPLOADS_DIR, exist_ok=True)
os.makedirs(EXPORTS_DIR, exist_ok=True)

if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from halftone_engine import _resample_closed_ring, generate_halftone_3d_model
from bambu_exporter import (
    BAMBU_APP_PATH,
    BAMBU_BIN_PATH,
    PRINTER_PROFILE_MAP,
    export_bambu_package,
    launch_in_bambu_studio,
)

# Registry of uploaded custom 3D meshes: mesh_id -> filepath
UPLOADED_MESHES: dict[str, str] = {}


def extract_preview_contours(mesh_path: str, n_preview_layers: int = 110, n_ring_pts: int = 160) -> dict:
    """
    Slices an uploaded STL/OBJ/GLB into normalized horizontal contours so the
    browser Three.js viewport can preview real-time halftone & layer-weave ribs
    on arbitrary 3D shapes at 60 FPS.
    """
    loaded = trimesh.load(mesh_path, force="mesh")
    if isinstance(loaded, trimesh.Scene):
        loaded = loaded.dump(concatenate=True)
    mesh: trimesh.Trimesh = loaded.copy()

    bounds = mesh.bounds
    dims = (bounds[1] - bounds[0]).tolist()
    src_h = max(1e-4, float(dims[2]))
    # Normalize height to 1.0 for preview contour extraction
    mesh.apply_scale(1.0 / src_h)
    nb = mesh.bounds
    cx = 0.5 * (nb[0, 0] + nb[1, 0])
    cy = 0.5 * (nb[0, 1] + nb[1, 1])
    mesh.apply_translation([-cx, -cy, -nb[0, 2]])

    max_r_norm = float(np.max(np.linalg.norm(mesh.vertices[:, :2], axis=-1)))
    z_samples = np.linspace(0.008, 0.992, n_preview_layers)
    slices = mesh.section_multiplane(
        plane_origin=[0.0, 0.0, 0.0],
        plane_normal=[0.0, 0.0, 1.0],
        heights=z_samples,
    )

    layers_data = []
    for z_val, sl in zip(z_samples, slices):
        if sl is None or len(sl.polygons_full) == 0:
            continue
        # Pick largest exterior polygon per layer for fast live preview
        largest_poly = max(sl.polygons_full, key=lambda p: p.area)
        if largest_poly.area < 1e-5:
            continue
        xy, normals = _resample_closed_ring(np.asarray(largest_poly.exterior.coords), n_ring_pts)
        # Re-order ring starting near angle -pi so angular indexing is consistent across layers
        angles = np.arctan2(xy[:, 1], xy[:, 0])
        start_idx = int(np.argmin(angles))
        xy = np.roll(xy, -start_idx, axis=0)
        normals = np.roll(normals, -start_idx, axis=0)
        layers_data.append(
            {
                "z_norm": round(float(z_val), 4),
                "xy": np.round(xy, 4).tolist(),
                "normals": np.round(normals, 4).tolist(),
            }
        )

    return {
        "face_count": int(len(mesh.faces)),
        "vertex_count": int(len(mesh.vertices)),
        "original_dims_mm": [round(float(d), 2) for d in dims],
        "max_r_over_height": round(max_r_norm, 4),
        "preview_layers": layers_data,
    }


class FabricationRequestHandler(BaseHTTPRequestHandler):
    server_version = "ChromaWeave3D/1.0"

    def _send_json(self, status: int, payload: dict) -> None:
        raw = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()
        self.wfile.write(raw)

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def _read_json_body(self) -> dict:
        length = int(self.headers.get("Content-Length", "0"))
        body = self.rfile.read(length) if length > 0 else b"{}"
        return json.loads(body.decode("utf-8"))

    def do_GET(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        if path == "/api/health":
            self._send_json(
                200,
                {
                    "ok": True,
                    "bambu_studio_installed": os.path.exists(BAMBU_APP_PATH),
                    "bambu_cli_available": os.path.exists(BAMBU_BIN_PATH),
                    "printers": list(PRINTER_PROFILE_MAP.keys()),
                    "exports_dir": EXPORTS_DIR,
                },
            )
            return

        if path.startswith("/api/download/"):
            fname = os.path.basename(urllib.parse.unquote(path[len("/api/download/") :]))
            fpath = os.path.join(EXPORTS_DIR, fname)
            if not os.path.isfile(fpath):
                self._send_json(404, {"ok": False, "error": "Export file not found."})
                return
            size = os.path.getsize(fpath)
            self.send_response(200)
            ctype = "application/vnd.ms-package.3dmanufacturing-3dmodel+xml" if fname.endswith(".3mf") else "text/plain"
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(size))
            self.send_header("Content-Disposition", f'attachment; filename="{fname}"')
            self.send_header("Access-Control-Allow-Origin", "*")
            self.end_headers()
            with open(fpath, "rb") as f:
                while chunk := f.read(256 * 1024):
                    self.wfile.write(chunk)
            return

        # Serve static frontend from dist/ if present
        if os.path.isdir(DIST_DIR):
            rel = path.lstrip("/") or "index.html"
            candidate = os.path.join(DIST_DIR, rel)
            if not os.path.isfile(candidate):
                candidate = os.path.join(DIST_DIR, "index.html")
            if os.path.isfile(candidate):
                ctype, _ = mimetypes.guess_type(candidate)
                with open(candidate, "rb") as f:
                    data = f.read()
                self.send_response(200)
                self.send_header("Content-Type", ctype or "application/octet-stream")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
                return

        self._send_json(404, {"ok": False, "error": "Not found"})

    def do_POST(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        try:
            if path == "/api/upload-mesh":
                data = self._read_json_body()
                filename = data.get("filename", "model.stl")
                b64 = data.get("data_base64", "")
                if "," in b64 and b64.startswith("data:"):
                    b64 = b64.split(",", 1)[1]
                raw_bytes = base64.b64decode(b64)
                ext = os.path.splitext(filename)[1].lower()
                if ext not in {".stl", ".obj", ".glb", ".gltf", ".ply", ".3mf"}:
                    ext = ".stl"
                mesh_id = f"mesh_{uuid.uuid4().hex[:10]}"
                save_path = os.path.join(UPLOADS_DIR, f"{mesh_id}{ext}")
                with open(save_path, "wb") as f:
                    f.write(raw_bytes)
                UPLOADED_MESHES[mesh_id] = save_path

                preview_info = extract_preview_contours(save_path)
                self._send_json(
                    200,
                    {
                        "ok": True,
                        "mesh_id": mesh_id,
                        "filename": filename,
                        **preview_info,
                    },
                )
                return

            if path in ("/api/export", "/api/open-in-bambu"):
                t0 = time.time()
                config = self._read_json_body()
                shape_cfg = config.get("shape", {})
                mesh_id = shape_cfg.get("imported_mesh_id")
                mesh_path = UPLOADED_MESHES.get(mesh_id) if mesh_id else None
                if mesh_id and not mesh_path:
                    # Try locating on disk across restarts
                    for fn in os.listdir(UPLOADS_DIR):
                        if fn.startswith(mesh_id):
                            mesh_path = os.path.join(UPLOADS_DIR, fn)
                            UPLOADED_MESHES[mesh_id] = mesh_path
                            break

                job_title = config.get("job_name") or f"chromaweave_{shape_cfg.get('preset', 'print')}_{int(time.time()) % 10000}"
                model = generate_halftone_3d_model(config, imported_mesh_path=mesh_path)
                pkg = export_bambu_package(model, config, EXPORTS_DIR, job_name=job_title)

                three_mf_file = os.path.basename(pkg["three_mf_path"])
                gcode_file = os.path.basename(pkg["gcode_path"]) if pkg.get("gcode_path") else None
                total_tris = int(sum(len(p[3]) for p in model.parts))

                launched = False
                launch_msg = ""
                if path == "/api/open-in-bambu":
                    launched, launch_msg = launch_in_bambu_studio(pkg["three_mf_path"])

                elapsed = round(time.time() - t0, 2)
                self._send_json(
                    200,
                    {
                        "ok": True,
                        "filename": three_mf_file,
                        "full_path": pkg["three_mf_path"],
                        "download_url": f"/api/download/{urllib.parse.quote(three_mf_file)}",
                        "gcode_filename": gcode_file,
                        "gcode_download_url": f"/api/download/{urllib.parse.quote(gcode_file)}" if gcode_file else None,
                        "bambu_cli_used": pkg["bambu_cli_used"],
                        "sliced": pkg["sliced"],
                        "nozzleboss_stats": pkg["nozzleboss_stats"],
                        "launched_bambu_studio": launched,
                        "launch_message": launch_msg,
                        "elapsed_sec": elapsed,
                        "stats": {
                            "layer_count": model.layer_count,
                            "layer_height_mm": model.layer_height_mm,
                            "height_mm": round(model.height_mm, 2),
                            "diameter_mm": round(model.max_radius_mm * 2.0, 2),
                            "column_count": model.column_count,
                            "filament_parts": len(model.parts),
                            "estimated_ams_swaps": model.estimated_swaps,
                            "total_triangles": total_tris,
                        },
                    },
                )
                return

            self._send_json(404, {"ok": False, "error": f"Unknown endpoint {path}"})
        except Exception as exc:
            traceback.print_exc()
            self._send_json(500, {"ok": False, "error": str(exc)})


def main() -> None:
    port = int(os.environ.get("PORT", "8765"))
    srv = ThreadingHTTPServer(("127.0.0.1", port), FabricationRequestHandler)
    print(f"[ChromaWeave 3D] Fabrication Backend listening on http://127.0.0.1:{port}", flush=True)
    srv.serve_forever()


if __name__ == "__main__":
    main()
