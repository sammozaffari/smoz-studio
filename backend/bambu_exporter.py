"""
ChromaWeave 3D — Bambu Lab AMS 3MF & Nozzleboss Toolpath Exporter
Connects GeneratedHalftoneModel directly to Bambu Studio (/Applications/BambuStudio.app):
  1. Fast vectorized binary STL serialization for each AMS filament slot.
  2. Automatic resolution of official Bambu Lab machine, process, and filament JSON
     profiles (P1S, X1 Carbon, A1, A1 mini, P1P, X1E) with custom AMS hex colors.
  3. Native Bambu Studio .3MF multi-part project assembly (with pure-Python fallback).
  4. Optional Bambu CLI slicing + m_editat Nozzleboss-style `; FEATURE: Outer wall`
     subdivision, flow (`E` multiplier), and speed (`F`) post-processing with MD5 update.
  5. 1-click macOS `open -a BambuStudio` launcher.
"""

from __future__ import annotations

import hashlib
import json
import math
import os
import shutil
import struct
import subprocess
import tempfile
import uuid
import zipfile
from typing import Dict, List, Optional, Tuple

import numpy as np

from halftone_engine import GeneratedHalftoneModel

BAMBU_APP_PATH = "/Applications/BambuStudio.app"
BAMBU_BIN_PATH = "/Applications/BambuStudio.app/Contents/MacOS/BambuStudio"
BAMBU_PROFILES_DIR = "/Applications/BambuStudio.app/Contents/Resources/profiles/BBL"

PRINTER_PROFILE_MAP: Dict[str, Tuple[str, str, str]] = {
    # UI printer model -> (machine_prefix, process_suffix, filament_suffix)
    "Bambu Lab P1S": ("Bambu Lab P1S", "@BBL X1C", "@BBL X1C"),
    "Bambu Lab X1 Carbon": ("Bambu Lab X1 Carbon", "@BBL X1C", "@BBL X1C"),
    "Bambu Lab P1P": ("Bambu Lab P1P", "@BBL P1P", "@BBL X1C"),
    "Bambu Lab A1": ("Bambu Lab A1", "@BBL A1", "@BBL A1"),
    "Bambu Lab A2L": ("Bambu Lab A1", "@BBL A1", "@BBL A1"),
    "Bambu Lab A1 mini": ("Bambu Lab A1 mini", "@BBL A1M", "@BBL A1M"),
    "Bambu Lab X1E": ("Bambu Lab X1E", "@BBL X1C", "@BBL X1C"),
}


def write_binary_stl(path: str, vertices: np.ndarray, faces: np.ndarray) -> None:
    """Vectorized binary STL writer (writes 300k+ faces in <30 ms)."""
    tris = vertices[faces]  # (F, 3, 3)
    v0 = tris[:, 0, :]
    v1 = tris[:, 1, :]
    v2 = tris[:, 2, :]
    normals = np.cross(v1 - v0, v2 - v0)
    norms = np.linalg.norm(normals, axis=-1, keepdims=True)
    normals = np.where(norms > 1e-12, normals / np.maximum(norms, 1e-12), 0.0).astype(np.float32)

    n_faces = len(faces)
    dtype = np.dtype(
        [
            ("normal", "<f4", (3,)),
            ("v0", "<f4", (3,)),
            ("v1", "<f4", (3,)),
            ("v2", "<f4", (3,)),
            ("attr", "<u2"),
        ]
    )
    records = np.zeros(n_faces, dtype=dtype)
    records["normal"] = normals
    records["v0"] = v0.astype(np.float32)
    records["v1"] = v1.astype(np.float32)
    records["v2"] = v2.astype(np.float32)

    header = b"ChromaWeave 3D Halftone Studio - Bambu Lab AMS".ljust(80, b"\0")
    with open(path, "wb") as f:
        f.write(header)
        f.write(struct.pack("<I", n_faces))
        f.write(records.tobytes())


def _resolve_bambu_json(subdir: str, name: str) -> dict:
    path = os.path.join(BAMBU_PROFILES_DIR, subdir, f"{name}.json")
    if not os.path.exists(path):
        # Fallback to base profile if exact nozzle variant is absent
        candidates = sorted(os.listdir(os.path.join(BAMBU_PROFILES_DIR, subdir)))
        prefix = name.split("@")[0].strip()
        matches = [c for c in candidates if c.startswith(prefix) and c.endswith(".json")]
        if not matches:
            matches = [c for c in candidates if c.endswith(".json")]
        path = os.path.join(BAMBU_PROFILES_DIR, subdir, matches[0])

    with open(path, "r", encoding="utf-8") as f:
        data = json.load(f)
    parent = data.get("inherits")
    if parent:
        base = _resolve_bambu_json(subdir, parent)
        base.update(data)
        return base
    return data


def _find_best_process_profile(layer_h: float, nozzle_mm: float, proc_suffix: str) -> str:
    proc_dir = os.path.join(BAMBU_PROFILES_DIR, "process")
    target_prefix = f"{layer_h:.2f}mm Standard"
    exact = f"{target_prefix} {proc_suffix}"
    if os.path.exists(os.path.join(proc_dir, f"{exact}.json")):
        return exact
    # Fallback to 0.20mm Standard for that machine
    fallback = f"0.20mm Standard {proc_suffix}"
    if os.path.exists(os.path.join(proc_dir, f"{fallback}.json")):
        return fallback
    return "0.20mm Standard @BBL X1C"


def build_pure_python_3mf(
    output_3mf_path: str,
    model: GeneratedHalftoneModel,
    config: dict,
) -> str:
    """
    Pure-Python canonical Bambu Studio .3MF generator (used as ultra-fast builder
    or fallback if BambuStudio CLI is unavailable).
    """
    ams_cfg = config.get("ams", {})
    filaments = ams_cfg.get("filaments") or []
    fil_colors = [f.get("hex", "#FFFFFF").upper() for f in filaments]
    while len(fil_colors) < max(p[0] for p in model.parts):
        fil_colors.append("#FFFFFF")

    # Build 3D/Objects/object_1.model containing each filament part mesh
    obj_xml_parts = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06">',
        " <resources>",
    ]
    comp_xml_parts = []
    part_settings_xml = []
    total_faces = 0

    for idx, (slot_num, hex_col, verts, faces) in enumerate(model.parts, start=1):
        total_faces += len(faces)
        v_lines = [f'    <vertex x="{v[0]:.4f}" y="{v[1]:.4f}" z="{v[2]:.4f}"/>' for v in verts]
        t_lines = [f'    <triangle v1="{t[0]}" v2="{t[1]}" v3="{t[2]}"/>' for t in faces]
        obj_xml_parts.append(f'  <object id="{idx}" p:UUID="{uuid.uuid4()}" type="model">')
        obj_xml_parts.append("   <mesh>")
        obj_xml_parts.append("    <vertices>")
        obj_xml_parts.extend(v_lines)
        obj_xml_parts.append("    </vertices>")
        obj_xml_parts.append("    <triangles>")
        obj_xml_parts.extend(t_lines)
        obj_xml_parts.append("    </triangles>")
        obj_xml_parts.append("   </mesh>")
        obj_xml_parts.append("  </object>")

        comp_xml_parts.append(
            f'    <component p:path="/3D/Objects/object_1.model" objectid="{idx}" p:UUID="{uuid.uuid4()}" transform="1 0 0 0 1 0 0 0 1 0 0 0"/>'
        )
        part_settings_xml.append(
            f"""    <part id="{idx}" subtype="normal_part">
      <metadata key="name" value="AMS_Slot_{slot_num}_{hex_col.lstrip('#')}"/>
      <metadata key="matrix" value="1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1"/>
      <metadata key="extruder" value="{slot_num}"/>
      <mesh_stat face_count="{len(faces)}" edges_fixed="0" degenerate_facets="0" facets_removed="0" facets_reversed="0" backwards_edges="0"/>
    </part>"""
        )

    obj_xml_parts.extend([" </resources>", " <build/>", "</model>"])
    asm_id = len(model.parts) + 1

    root_model_xml = f"""<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:BambuStudio="http://schemas.bambulab.com/package/2021" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06" requiredextensions="p">
 <metadata name="Application">BambuStudio-01.10.02.76</metadata>
 <metadata name="BambuStudio:3mfVersion">1</metadata>
 <metadata name="Title">ChromaWeave Halftone Print</metadata>
 <resources>
  <object id="{asm_id}" p:UUID="{uuid.uuid4()}" type="model">
   <components>
{chr(10).join(comp_xml_parts)}
   </components>
  </object>
 </resources>
 <build p:UUID="{uuid.uuid4()}">
  <item objectid="{asm_id}" p:UUID="{uuid.uuid4()}" transform="1 0 0 0 1 0 0 0 1 128 128 0" printable="1"/>
 </build>
</model>"""

    model_settings_xml = f"""<?xml version="1.0" encoding="UTF-8"?>
<config>
  <object id="{asm_id}">
    <metadata key="name" value="ChromaWeave_Halftone"/>
    <metadata face_count="{total_faces}"/>
{chr(10).join(part_settings_xml)}
  </object>
  <plate>
    <metadata key="plater_id" value="1"/>
    <metadata key="plater_name" value="Halftone_Plate"/>
    <metadata key="locked" value="false"/>
    <model_instance>
      <metadata key="object_id" value="{asm_id}"/>
      <metadata key="instance_id" value="0"/>
      <metadata key="identify_id" value="1"/>
    </model_instance>
  </plate>
</config>"""

    content_types_xml = """<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
 <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
 <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
 <Default Extension="config" ContentType="text/xml"/>
 <Default Extension="json" ContentType="application/json"/>
</Types>"""

    rels_xml = """<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
 <Relationship Target="/3D/3dmodel.model" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>"""

    model_rels_xml = """<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
 <Relationship Target="/3D/Objects/object_1.model" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>"""

    proj_cfg = {
        "filament_colour": [c if c.startswith("#") else f"#{c}" for c in fil_colors],
        "layer_height": f"{model.layer_height_mm:.2f}",
        "initial_layer_print_height": f"{model.layer_height_mm:.2f}",
        "enable_prime_tower": "1" if config.get("printer", {}).get("prime_tower", True) else "0",
        "flush_into_infill": "1",
    }

    with zipfile.ZipFile(output_3mf_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types_xml)
        zf.writestr("_rels/.rels", rels_xml)
        zf.writestr("3D/3dmodel.model", root_model_xml)
        zf.writestr("3D/_rels/3dmodel.model.rels", model_rels_xml)
        zf.writestr("3D/Objects/object_1.model", "\n".join(obj_xml_parts))
        zf.writestr("Metadata/model_settings.config", model_settings_xml)
        zf.writestr("Metadata/project_settings.config", json.dumps(proj_cfg, indent=2))

    return output_3mf_path


def inject_nozzleboss_outer_wall_modulation(
    gcode_text: str,
    model: GeneratedHalftoneModel,
    config: dict,
) -> Tuple[str, dict]:
    """
    m_editat / Nozzleboss post-processor specifically tailored for Bambu Lab AMS G-code:
      - Preserves 100% of Bambu calibration, bed leveling, AMS `M620` swaps, prime tower,
        inner walls, and infill.
      - Targets ONLY `; FEATURE: Outer wall` lines above `base_solid_layers`.
      - Subdivides long outer-wall segments to <= 0.45 mm steps (`subdivide_outer_only=True`).
      - Modulates relative extrusion `E` using the per-layer/angle halftone flow map
        (`min_flow`..`max_flow`) and adjusts feedrate `F` so plump beads swell cleanly.
    """
    if model.layer_flow_mult is None:
        return gcode_text, {"modified_segments": 0, "subdivided_segments": 0}

    halftone_cfg = config.get("halftone", {})
    base_solid_layers = int(halftone_cfg.get("base_solid_layers", 4))
    min_flow = float(halftone_cfg.get("min_flow", 0.45))
    max_flow = float(halftone_cfg.get("max_flow", 1.45))
    outer_speed_mms = float(halftone_cfg.get("outer_wall_speed_mms", 45.0))
    layer_h = model.layer_height_mm
    z_cutoff = base_solid_layers * layer_h + 1e-4

    lines = gcode_text.splitlines()

    # Pass 1: Detect XY center of outer-wall print paths on the Bambu build plate
    xs, ys = [], []
    in_outer = False
    for line in lines:
        if line.startswith("; FEATURE:"):
            in_outer = "Outer wall" in line
        elif in_outer and (line.startswith("G1 ") or line.startswith("G0 ")):
            if "E" in line and "X" in line and "Y" in line:
                parts = line.split(";")[0].split()
                xv = yv = None
                for p in parts[1:]:
                    if p.startswith("X"):
                        xv = float(p[1:])
                    elif p.startswith("Y"):
                        yv = float(p[1:])
                if xv is not None and yv is not None:
                    xs.append(xv)
                    ys.append(yv)

    if not xs:
        return gcode_text, {"modified_segments": 0, "subdivided_segments": 0}

    bed_cx = 0.5 * (min(xs) + max(xs))
    bed_cy = 0.5 * (min(ys) + max(ys))

    flow_grid = model.layer_flow_mult  # (L, M)
    n_layers, M = flow_grid.shape

    # Pass 2: Stream through G-code and subdivide + flow/speed-modulate outer walls
    out_lines: List[str] = []
    cur_x, cur_y, cur_z = bed_cx, bed_cy, 0.0
    cur_f = outer_speed_mms * 60.0
    relative_e = True
    in_outer = False
    mod_count = 0
    subdiv_count = 0
    subd_step = 0.45

    for line in lines:
        if line.startswith("M83"):
            relative_e = True
            out_lines.append(line)
            continue
        if line.startswith("M82"):
            relative_e = False
            out_lines.append(line)
            continue
        if line.startswith("; FEATURE:"):
            in_outer = "Outer wall" in line
            out_lines.append(line)
            continue

        if not (line.startswith("G1 ") or line.startswith("G0 ")):
            out_lines.append(line)
            continue

        cmd_part = line.split(";", 1)[0].strip()
        tokens = cmd_part.split()
        nx, ny, nz = cur_x, cur_y, cur_z
        ne: Optional[float] = None
        nf: Optional[float] = None
        has_xy = False
        other_axes = False

        for tok in tokens[1:]:
            axis = tok[0]
            try:
                val = float(tok[1:])
            except ValueError:
                other_axes = True
                continue
            if axis == "X":
                nx = val
                has_xy = True
            elif axis == "Y":
                ny = val
                has_xy = True
            elif axis == "Z":
                nz = val
            elif axis == "E":
                ne = val
            elif axis == "F":
                nf = val
                cur_f = val
            else:
                other_axes = True

        if (
            in_outer
            and relative_e
            and (not other_axes)
            and has_xy
            and ne is not None
            and ne > 0.0
            and nz > z_cutoff
        ):
            dx = nx - cur_x
            dy = ny - cur_y
            dist = math.hypot(dx, dy)
            if dist > 1e-4:
                layer_idx = int(np.clip(round((nz - 0.5 * layer_h) / layer_h), 0, n_layers - 1))
                n_sub = max(1, int(math.ceil(dist / subd_step)))
                if n_sub > 1:
                    subdiv_count += n_sub - 1
                e_base = ne / float(n_sub)
                for s_i in range(1, n_sub + 1):
                    t = s_i / float(n_sub)
                    sx = cur_x + dx * t
                    sy = cur_y + dy * t
                    mx = sx - bed_cx
                    my = sy - bed_cy
                    ang_norm = (math.atan2(my, mx) / (2.0 * math.pi)) % 1.0
                    m_idx = int(ang_norm * M) % M
                    f_mult = float(np.clip(flow_grid[layer_idx, m_idx], 0.35, 1.65))
                    e_mod = e_base * f_mult
                    # Slow down slightly on high-flow beads so molten plastic swells cleanly
                    norm_w = (f_mult - min_flow) / max(0.05, max_flow - min_flow)
                    speed_mms = max(18.0, outer_speed_mms * (1.20 - 0.40 * np.clip(norm_w, 0.0, 1.0)))
                    f_rpm = int(round(speed_mms * 60.0))
                    z_str = f" Z{nz:.3f}" if (s_i == 1 and abs(nz - cur_z) > 1e-5) else ""
                    out_lines.append(f"G1 X{sx:.3f} Y{sy:.3f}{z_str} E{e_mod:.5f} F{f_rpm}")
                    mod_count += 1
                cur_x, cur_y, cur_z = nx, ny, nz
                continue

        cur_x, cur_y, cur_z = nx, ny, nz
        out_lines.append(line)

    return "\n".join(out_lines) + "\n", {
        "modified_segments": mod_count,
        "subdivided_segments": subdiv_count,
    }


def export_bambu_package(
    model: GeneratedHalftoneModel,
    config: dict,
    output_dir: str,
    job_name: str = "smoz_studio_print",
) -> dict:
    """
    Exports a ready-to-print Bambu Studio .3MF (or pre-sliced Nozzleboss .gcode.3mf + .gcode).
    Returns paths and metadata summary.
    """
    os.makedirs(output_dir, exist_ok=True)
    printer_cfg = config.get("printer", {})
    ams_cfg = config.get("ams", {})
    printer_model = printer_cfg.get("printer_model", "Bambu Lab P1S")
    nozzle_mm = float(printer_cfg.get("nozzle_mm", 0.4))
    layer_h = float(printer_cfg.get("layer_height_mm", 0.20))
    prime_tower = bool(printer_cfg.get("prime_tower", True))
    export_mode = printer_cfg.get("export_mode", "bambu_3mf")

    safe_name = "".join(c if (c.isalnum() or c in "-_") else "_" for c in job_name) or "halftone_print"
    ext_suffix = ".gcode.3mf" if export_mode == "bambu_sliced_nozzleboss_3mf" else ".3mf"
    out_3mf_path = os.path.join(output_dir, f"{safe_name}{ext_suffix}")
    out_gcode_path: Optional[str] = None
    nozzleboss_stats: Optional[dict] = None

    has_bambu_cli = os.path.exists(BAMBU_BIN_PATH) and os.path.exists(BAMBU_PROFILES_DIR)

    if not has_bambu_cli:
        build_pure_python_3mf(out_3mf_path, model, config)
        return {
            "three_mf_path": out_3mf_path,
            "gcode_path": None,
            "bambu_cli_used": False,
            "sliced": False,
            "nozzleboss_stats": None,
        }

    with tempfile.TemporaryDirectory(prefix="chromaweave_bbl_") as tmpdir:
        mach_prefix, proc_suffix, fil_suffix = PRINTER_PROFILE_MAP.get(
            printer_model, PRINTER_PROFILE_MAP["Bambu Lab P1S"]
        )
        mach_name = f"{mach_prefix} {nozzle_mm:.1f} nozzle"
        proc_name = _find_best_process_profile(layer_h, nozzle_mm, proc_suffix)
        fil_base_name = f"Bambu PLA Basic {fil_suffix}"

        mach_json = _resolve_bambu_json("machine", mach_name)
        proc_json = _resolve_bambu_json("process", proc_name)
        proc_json["layer_height"] = f"{layer_h:.2f}"
        proc_json["initial_layer_print_height"] = f"{layer_h:.2f}"
        proc_json["enable_prime_tower"] = "1" if prime_tower else "0"
        proc_json["flush_into_infill"] = "1"
        proc_json["wall_loops"] = "3"

        mach_path = os.path.join(tmpdir, "machine.json")
        proc_path = os.path.join(tmpdir, "process.json")
        with open(mach_path, "w", encoding="utf-8") as f:
            json.dump(mach_json, f, indent=2)
        with open(proc_path, "w", encoding="utf-8") as f:
            json.dump(proc_json, f, indent=2)

        filaments = ams_cfg.get("filaments") or [
            {"slot": 1, "name": "Beige", "series": "Bambu PLA Basic", "hex": "#F7E6DE"},
            {"slot": 2, "name": "Dark Red", "series": "Bambu PLA Matte", "hex": "#BB3D43"},
        ]
        max_slot = max(max(p[0] for p in model.parts), len(filaments))
        fil_paths: List[str] = []
        for s_idx in range(max_slot):
            slot_series = (
                filaments[s_idx].get("series", "Bambu PLA Basic")
                if s_idx < len(filaments)
                else "Bambu PLA Basic"
            )
            series_prefix = (
                "Bambu PLA Matte" if "Matte" in slot_series else "Bambu PLA Basic"
            )
            fil_obj = _resolve_bambu_json("filament", f"{series_prefix} {fil_suffix}")
            hex_c = (
                filaments[s_idx].get("hex", "#FFFFFF")
                if s_idx < len(filaments)
                else "#FFFFFF"
            )
            if not hex_c.startswith("#"):
                hex_c = f"#{hex_c}"
            fil_obj["filament_colour"] = [hex_c.upper()]
            fil_obj["default_filament_colour"] = [hex_c.upper()]
            fp = os.path.join(tmpdir, f"filament_{s_idx + 1}.json")
            with open(fp, "w", encoding="utf-8") as f:
                json.dump(fil_obj, f, indent=2)
            fil_paths.append(fp)

        stl_paths: List[str] = []
        fil_ids: List[str] = []
        for slot_num, hex_col, verts, faces in model.parts:
            sp = os.path.join(tmpdir, f"AMS_Slot_{slot_num}.stl")
            write_binary_stl(sp, verts, faces)
            stl_paths.append(sp)
            fil_ids.append(str(slot_num))

        cmd = [
            BAMBU_BIN_PATH,
            "--assemble",
            "--ensure-on-bed",
            "--load-settings",
            f"{mach_path};{proc_path}",
            "--load-filaments",
            ";".join(fil_paths),
            "--load-filament-ids",
            ",".join(fil_ids),
        ]
        if export_mode == "bambu_sliced_nozzleboss_3mf":
            cmd.extend(["--slice", "0"])
        cmd.extend(["--export-3mf", out_3mf_path, *stl_paths])

        res = subprocess.run(cmd, capture_output=True, text=True, timeout=180)
        if res.returncode != 0 or not os.path.exists(out_3mf_path):
            # Clean fallback to pure-Python canonical .3mf builder
            build_pure_python_3mf(out_3mf_path, model, config)
            return {
                "three_mf_path": out_3mf_path,
                "gcode_path": None,
                "bambu_cli_used": False,
                "sliced": False,
                "nozzleboss_stats": None,
            }

        sliced_ok = False
        if export_mode == "bambu_sliced_nozzleboss_3mf":
            # Post-process Metadata/plate_1.gcode inside the .gcode.3mf with Nozzleboss flow/speed modulation
            tmp_repack = os.path.join(tmpdir, "repacked.gcode.3mf")
            raw_gcode: Optional[str] = None
            with zipfile.ZipFile(out_3mf_path, "r") as zin:
                if "Metadata/plate_1.gcode" in zin.namelist():
                    raw_gcode = zin.read("Metadata/plate_1.gcode").decode("utf-8", errors="replace")

            if raw_gcode:
                sliced_ok = True
                mod_gcode, nozzleboss_stats = inject_nozzleboss_outer_wall_modulation(
                    raw_gcode, model, config
                )
                mod_bytes = mod_gcode.encode("utf-8")
                new_md5 = hashlib.md5(mod_bytes).hexdigest().encode("ascii")

                with zipfile.ZipFile(out_3mf_path, "r") as zin, zipfile.ZipFile(
                    tmp_repack, "w", compression=zipfile.ZIP_DEFLATED
                ) as zout:
                    for item in zin.infolist():
                        if item.filename == "Metadata/plate_1.gcode":
                            zout.writestr(item, mod_bytes)
                        elif item.filename == "Metadata/plate_1.gcode.md5":
                            zout.writestr(item, new_md5)
                        else:
                            zout.writestr(item, zin.read(item.filename))
                shutil.move(tmp_repack, out_3mf_path)

                out_gcode_path = os.path.join(output_dir, f"{safe_name}_nozzleboss.gcode")
                with open(out_gcode_path, "w", encoding="utf-8") as gf:
                    gf.write(mod_gcode)

        return {
            "three_mf_path": out_3mf_path,
            "gcode_path": out_gcode_path,
            "bambu_cli_used": True,
            "sliced": sliced_ok,
            "nozzleboss_stats": nozzleboss_stats,
        }


def launch_in_bambu_studio(file_path: str) -> Tuple[bool, str]:
    """Opens the generated .3mf / .gcode.3mf directly in Bambu Studio on macOS."""
    if not os.path.exists(file_path):
        return False, f"File not found: {file_path}"
    if os.path.exists(BAMBU_APP_PATH):
        res = subprocess.run(["open", "-a", BAMBU_APP_PATH, file_path], capture_output=True, text=True)
        if res.returncode == 0:
            return True, "Opened ready plate in Bambu Studio."
        return False, res.stderr.strip() or "Failed to launch Bambu Studio."
    res = subprocess.run(["open", file_path], capture_output=True, text=True)
    return (res.returncode == 0), (res.stderr.strip() if res.returncode != 0 else "Opened file.")
