"""
ChromaWeave 3D — Precision Polar-Grid Halftone, Procedural Relief & Knit+Bead Engine

Supports:
  - 9 Parametric Shapes + Test Cube / Flat Calibration Swatch + Arbitrary Imported 3D Meshes
    (with Polygon Sides 4..12, Corner Roundness, Helical Twist, Aspect Ratio, Pleats, & STL Scale/Rotate).
  - 9 Procedural Generative Relief Patterns (no image required — inspired by Kolesnikova & ColiWorks):
    knit_braid, basket_weave, herringbone, diamond_quilt, vertical_ribs, spiral_helix,
    fish_scales, fabric_mesh, hammered_grain.
  - 3 Physical Fabrication Surface Styles (1 to 4 Official Bambu Lab AMS Spools):
    1. 'layer_weave'  — Two-Track Concentric Smooth Weave (0.00 mm flush / tucked inner track).
    2. 'beaded_dots'  — Uniform Stacked Pearl Beads (M = K * 8 exact integer-locked pearl columns).
    3. 'knit_beads'   — Kolesnikova Exp. 8: Knitted Loop Relief Ground + Ridge-Locked Bead Picture
                        (beads mathematically locked to knit ridge crests, never falling in valleys;
                        works in both 1-spool monochrome sculptural PLA and 2-4 spool multi-color!).
"""

from __future__ import annotations

import base64
import io
import math
import os
from dataclasses import dataclass
from typing import Dict, List, Optional, Tuple

import numpy as np
from PIL import Image
from scipy.interpolate import PchipInterpolator
from scipy.ndimage import gaussian_filter
import trimesh
from shapely.geometry import Polygon

BACKEND_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_DIR = os.path.dirname(BACKEND_DIR)

BAYER_4X4 = (
    np.array(
        [
            [0, 8, 2, 10],
            [12, 4, 14, 6],
            [3, 11, 1, 9],
            [15, 7, 13, 5],
        ],
        dtype=np.float32,
    )
    / 16.0
    - 0.46875
)

PRESET_PROFILES: Dict[str, List[List[float]]] = {
    "folk_vase": [
        [0.54, 0.00],
        [0.64, 0.04],
        [0.86, 0.12],
        [0.92, 0.45],
        [0.88, 0.74],
        [0.56, 0.85],
        [0.54, 0.89],
        [0.74, 0.94],
        [0.74, 1.00],
    ],
    "cylinder": [[0.85, 0.00], [0.85, 0.50], [0.85, 1.00]],
    "test_cube": [[1.00, 0.00], [1.00, 0.50], [1.00, 1.00]],
    "flat_swatch": [[1.00, 0.00], [1.00, 0.50], [1.00, 1.00]],
    "hourglass": [
        [0.88, 0.00],
        [0.96, 0.18],
        [0.62, 0.50],
        [0.58, 0.62],
        [0.84, 0.86],
        [0.92, 1.00],
    ],
    "hex_vessel": [
        [0.72, 0.00],
        [0.94, 0.28],
        [0.98, 0.64],
        [0.76, 0.92],
        [0.76, 1.00],
    ],
    "mushroom_shade": [
        [1.00, 0.00],
        [1.02, 0.08],
        [0.92, 0.24],
        [0.70, 0.52],
        [0.42, 0.80],
        [0.22, 0.92],
        [0.22, 1.00],
    ],
    "mushroom_base": [
        [0.78, 0.00],
        [0.79, 0.35],
        [0.74, 0.58],
        [0.56, 0.85],
        [0.46, 1.00],
    ],
    "bowl": [
        [0.48, 0.00],
        [0.68, 0.15],
        [0.88, 0.45],
        [0.98, 0.78],
        [1.00, 1.00],
    ],
}


def hex_to_rgb01(hex_str: str) -> np.ndarray:
    h = hex_str.strip().lstrip("#")
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    if len(h) != 6:
        return np.array([0.9, 0.9, 0.9], dtype=np.float32)
    return np.array(
        [int(h[0:2], 16) / 255.0, int(h[2:4], 16) / 255.0, int(h[4:6], 16) / 255.0],
        dtype=np.float32,
    )


def evaluate_polygon_multiplier(
    theta_rad: np.ndarray,
    sides: int,
    corner_roundness: float,
) -> np.ndarray:
    """
    Returns smooth radial multiplier for a rounded regular N-gon (N=4 cube/square,
    N=6 hexagon, N=8 octagon, etc.). For sides < 3 returns 1.0 (smooth circle).
    """
    if sides < 3:
        return np.ones_like(theta_rad, dtype=np.float32)
    sector = 2.0 * np.pi / float(sides)
    # Offset by half sector so N=4 has flat faces aligned with X/Y axes!
    alpha = ((theta_rad + 0.5 * sector) % sector) - 0.5 * sector
    r_flat = np.cos(0.5 * sector) / np.maximum(np.cos(alpha), 0.25)
    # Smooth corner rounding via power-mean blend between flat polygon and circumscribed circle
    rho = float(np.clip(corner_roundness, 0.04, 1.0))
    if rho >= 0.99:
        return np.ones_like(theta_rad, dtype=np.float32)
    p = 2.0 + 18.0 * (1.0 - rho)
    # Blend flat apothem polygon with inscribed smooth corner arc
    r_corner_cap = 1.0 + (r_flat - 1.0) * (1.0 - 0.55 * rho)
    # Smoothly soften the sharp corner peak at |alpha| -> sector/2
    r_out = np.power(0.5 * (np.power(r_flat, -p) + np.power(np.maximum(1.0, r_corner_cap), -p)), -1.0 / p)
    return np.clip(r_out, 0.7, 1.45).astype(np.float32)


def evaluate_procedural_pattern(
    u: np.ndarray,
    v: np.ndarray,
    proc_cfg: dict,
) -> np.ndarray:
    """
    Evaluates one of 9 procedural architectural/textile patterns at (u, v) in [0, 1].
    Returns scalar intensity field in [0, 1].
    """
    pid = proc_cfg.get("pattern_id", "knit_braid")
    fu = max(1.0, float(proc_cfg.get("freq_u", 24.0)))
    fv = max(1.0, float(proc_cfg.get("freq_v", 16.0)))
    sharp = float(proc_cfg.get("sharpness", 1.1))
    bias = float(proc_cfg.get("angle_bias", 0.0))

    uu = (u + bias * v) % 1.0
    vv = v

    if pid == "knit_braid":
        # Kolesnikova knitted V-stitch loop relief: interlocking left/right diagonal loop ribs
        col = (uu * fu) % 1.0
        row = (vv * fv) % 1.0
        v_shift = np.abs(col - 0.5) * 1.4
        loop = 0.5 + 0.5 * np.cos(2.0 * np.pi * (row + v_shift))
        rib = 0.5 + 0.5 * np.cos(2.0 * np.pi * col)
        val = 0.62 * loop * (0.45 + 0.55 * rib) + 0.38 * rib
    elif pid == "basket_weave":
        # Crisp over/under woven basket strands (Kolesnikova braid / Atelier Form Followed)
        cu = uu * fu
        cv = vv * fv
        cell_parity = (np.floor(cu).astype(np.int32) + np.floor(cv).astype(np.int32)) % 2
        warp = 0.5 + 0.5 * np.cos(2.0 * np.pi * cu)
        weft = 0.5 + 0.5 * np.cos(2.0 * np.pi * cv)
        val = np.where(cell_parity == 0, warp, weft)
    elif pid == "herringbone":
        # ColiWorks wavy chevron / herringbone rib pattern
        tri = 2.0 * np.abs(((uu * fu) % 1.0) - 0.5)
        val = 0.5 + 0.5 * np.cos(2.0 * np.pi * (vv * fv + 0.65 * tri))
    elif pid == "diamond_quilt":
        # ColiWorks raised 3D quilted diamond pillows
        du = np.abs(((uu * fu) % 1.0) - 0.5) * 2.0
        dv = np.abs(((vv * fv) % 1.0) - 0.5) * 2.0
        d_man = np.abs(du + dv - 1.0)
        val = np.clip(1.0 - np.minimum(du + dv, 2.0 - (du + dv)) * 0.95, 0.0, 1.0)
        val = 0.5 * val + 0.5 * (0.5 + 0.5 * np.cos(np.pi * d_man))
    elif pid == "vertical_ribs":
        # Architectural vertical flutes (Kolesnikova ribs / Memza Karim Khan Citadel)
        val = 0.5 + 0.5 * np.cos(2.0 * np.pi * uu * fu)
    elif pid == "spiral_helix":
        # Diagonal barber-pole helical ribs
        val = 0.5 + 0.5 * np.cos(2.0 * np.pi * (uu * fu + vv * fv))
    elif pid == "fish_scales":
        # Overlapping staggered scallop tiles
        row_idx = np.floor(vv * fv)
        u_shift = ((uu * fu + 0.5 * (row_idx % 2)) % 1.0) - 0.5
        v_loc = (vv * fv) % 1.0
        rad = np.sqrt((u_shift * 2.0) ** 2 + (v_loc * 1.15) ** 2)
        val = np.clip(1.0 - np.abs(rad - 0.85) * 1.6, 0.0, 1.0)
    elif pid == "fabric_mesh":
        # Fine woven linen cross-grid
        wu = 0.5 + 0.5 * np.cos(2.0 * np.pi * uu * fu)
        wv = 0.5 + 0.5 * np.cos(2.0 * np.pi * vv * fv)
        val = np.maximum(wu, wv) * 0.7 + (wu * wv) * 0.3
    else:
        # hammered_grain: organic multi-frequency ceramic hammered dimples
        g1 = np.sin(2.0 * np.pi * (uu * fu + 0.37 * np.sin(2.0 * np.pi * vv * fv * 0.5)))
        g2 = np.cos(2.0 * np.pi * (vv * fv + 0.41 * np.cos(2.0 * np.pi * uu * fu * 0.5)))
        g3 = np.sin(2.0 * np.pi * (uu * fu * 1.5 - vv * fv * 1.5))
        val = 0.5 + 0.24 * g1 + 0.20 * g2 + 0.12 * g3

    val = np.clip((val - 0.5) * sharp + 0.5, 0.0, 1.0)
    return val.astype(np.float32)


def decode_image_rgba(data_url_or_bytes: Optional[str], denoise_sigma: float = 0.6) -> np.ndarray:
    if not data_url_or_bytes:
        y, x = np.mgrid[0:256, 0:512].astype(np.float32)
        u = x / 512.0
        v = y / 256.0
        img = np.stack([u, 0.5 + 0.5 * np.sin(2 * np.pi * u * 4), 1.0 - v], axis=-1)
        return np.clip(img, 0.0, 1.0).astype(np.float32)

    raw = data_url_or_bytes.strip()
    pil_img: Optional[Image.Image] = None
    if (raw.startswith("/") or raw.startswith("./")) and not raw.startswith("//"):
        rel = raw.lstrip("./")
        for base_dir in (os.path.join(PROJECT_DIR, "public"), os.path.join(PROJECT_DIR, "dist")):
            cand = os.path.join(base_dir, rel)
            if os.path.isfile(cand):
                pil_img = Image.open(cand).convert("RGBA")
                break

    if pil_img is None:
        if "," in raw and raw.startswith("data:"):
            raw = raw.split(",", 1)[1]
        img_bytes = base64.b64decode(raw)
        pil_img = Image.open(io.BytesIO(img_bytes)).convert("RGBA")

    bg = Image.new("RGBA", pil_img.size, (255, 255, 255, 255))
    comp = Image.alpha_composite(bg, pil_img).convert("RGB")
    max_dim = 1024
    if max(comp.size) > max_dim:
        scale = max_dim / float(max(comp.size))
        new_size = (max(1, int(comp.size[0] * scale)), max(1, int(comp.size[1] * scale)))
        comp = comp.resize(new_size, Image.Resampling.LANCZOS)
    arr = np.asarray(comp, dtype=np.float32) / 255.0
    if denoise_sigma > 0.05:
        arr = gaussian_filter(arr, sigma=(denoise_sigma, denoise_sigma, 0.0))
    return np.clip(arr, 0.0, 1.0).astype(np.float32)


def sample_image_bilinear(
    img: np.ndarray,
    u: np.ndarray,
    v: np.ndarray,
    mapping: dict,
) -> np.ndarray:
    tile_u = float(mapping.get("tile_u", 1.0))
    tile_v = float(mapping.get("tile_v", 1.0))
    offset_u = float(mapping.get("offset_u", 0.0))
    offset_v = float(mapping.get("offset_v", 0.0))
    rot_deg = float(mapping.get("rotation_deg", 0.0))
    flip_x = bool(mapping.get("flip_x", False))
    flip_y = bool(mapping.get("flip_y", False))
    invert = bool(mapping.get("invert", False))
    contrast = float(mapping.get("contrast", 1.0))
    gamma = float(mapping.get("gamma", 1.0))
    pixel_grid = int(mapping.get("pixelate_grid", 0))

    uu = u.astype(np.float32).copy()
    vv = v.astype(np.float32).copy()

    if abs(rot_deg) > 1e-4:
        rad = math.radians(rot_deg)
        ca, sa = math.cos(rad), math.sin(rad)
        uc, vc = uu - 0.5, vv - 0.5
        uu = uc * ca - vc * sa + 0.5
        vv = uc * sa + vc * ca + 0.5

    if flip_x:
        uu = 1.0 - uu
    if flip_y:
        vv = 1.0 - vv

    uu = (uu * tile_u + offset_u) % 1.0
    if bool(mapping.get("wrap_v", False)):
        vv = (vv * tile_v + offset_v) % 1.0
    else:
        vv = np.clip(vv * tile_v + offset_v, 0.0, 1.0)

    if pixel_grid > 4:
        aspect = img.shape[0] / max(1.0, float(img.shape[1]))
        grid_v = max(4, int(round(pixel_grid * aspect)))
        uu = (np.floor(uu * pixel_grid) + 0.5) / float(pixel_grid)
        vv = (np.floor(vv * grid_v) + 0.5) / float(grid_v)

    H, W, _ = img.shape
    px = uu * (W - 1)
    py = (1.0 - vv) * (H - 1)

    x0 = np.floor(px).astype(np.int32)
    y0 = np.floor(py).astype(np.int32)
    x1 = np.clip(x0 + 1, 0, W - 1)
    y1 = np.clip(y0 + 1, 0, H - 1)
    x0 = np.clip(x0, 0, W - 1)
    y0 = np.clip(y0, 0, H - 1)

    fx = (px - x0)[..., None]
    fy = (py - y0)[..., None]

    rgb = (
        img[y0, x0] * (1.0 - fx) * (1.0 - fy)
        + img[y0, x1] * fx * (1.0 - fy)
        + img[y1, x0] * (1.0 - fx) * fy
        + img[y1, x1] * fx * fy
    )

    if invert:
        rgb = 1.0 - rgb
    if abs(gamma - 1.0) > 1e-3:
        rgb = np.power(np.clip(rgb, 1e-5, 1.0), gamma)
    if abs(contrast - 1.0) > 1e-3:
        rgb = np.clip((rgb - 0.5) * contrast + 0.5, 0.0, 1.0)

    return np.clip(rgb, 0.0, 1.0).astype(np.float32)


def unmix_filament_weights(
    rgb: np.ndarray,
    filament_rgbs: List[np.ndarray],
    palette_mode: str,
) -> np.ndarray:
    n_fil = len(filament_rgbs)
    orig_shape = rgb.shape[:-1]
    flat_rgb = rgb.reshape(-1, 3)

    if n_fil == 1 or palette_mode == "monochrome":
        # Return brightness/motif intensity in [0, 1] for 1-spool sculptural relief & beads!
        lum = 0.299 * flat_rgb[:, 0] + 0.587 * flat_rgb[:, 1] + 0.114 * flat_rgb[:, 2]
        return lum.reshape(*orig_shape, 1).astype(np.float32)

    if n_fil == 2 or palette_mode == "duotone":
        c0 = filament_rgbs[0]
        c1 = filament_rgbs[1]
        diff = c1 - c0
        denom = float(np.dot(diff, diff))
        if denom > 0.02:
            t = np.sum((flat_rgb - c0[None, :]) * diff[None, :], axis=-1) / denom
        else:
            lum = 0.299 * flat_rgb[:, 0] + 0.587 * flat_rgb[:, 1] + 0.114 * flat_rgb[:, 2]
            t = 1.0 - lum
        t = np.clip(t, 0.0, 1.0)
        weights = [1.0 - t, t]
        for _ in range(2, n_fil):
            weights.append(np.zeros_like(t))
        return np.stack(weights, axis=-1).reshape(*orig_shape, n_fil)

    if palette_mode == "cmyw" and n_fil >= 4:
        r, g, b = flat_rgb[:, 0], flat_rgb[:, 1], flat_rgb[:, 2]
        c = 1.0 - r
        m = 1.0 - g
        y = 1.0 - b
        w = np.clip(0.299 * r + 0.587 * g + 0.114 * b, 0.0, 1.0)
        raw = np.stack([c, m, y, w], axis=-1)
        tot = np.maximum(np.sum(raw, axis=-1, keepdims=True), 1e-4)
        norm = raw / tot
        if n_fil > 4:
            norm = np.concatenate([norm, np.zeros((norm.shape[0], n_fil - 4), dtype=np.float32)], axis=-1)
        return norm.reshape(*orig_shape, n_fil)

    if palette_mode == "cmyk" and n_fil >= 4:
        r, g, b = flat_rgb[:, 0], flat_rgb[:, 1], flat_rgb[:, 2]
        k = np.minimum(np.minimum(1.0 - r, 1.0 - g), 1.0 - b)
        inv_k = np.maximum(1.0 - k, 1e-4)
        c = np.clip((1.0 - r - k * 0.75) / inv_k, 0.0, 1.0)
        m = np.clip((1.0 - g - k * 0.75) / inv_k, 0.0, 1.0)
        y = np.clip((1.0 - b - k * 0.75) / inv_k, 0.0, 1.0)
        raw = np.stack([c, m, y, k], axis=-1)
        tot = np.maximum(np.sum(raw, axis=-1, keepdims=True), 1e-4)
        return (raw / tot).reshape(*orig_shape, n_fil)

    pal = np.stack(filament_rgbs, axis=0)
    diff_sq = (flat_rgb[:, None, :] - pal[None, :, :]) ** 2
    dists_sq = diff_sq[:, :, 0] * 1.1 + diff_sq[:, :, 1] * 1.25 + diff_sq[:, :, 2] * 1.0
    affinity = np.exp(-dists_sq * 18.0)
    tot = np.maximum(np.sum(affinity, axis=-1, keepdims=True), 1e-6)
    return (affinity / tot).astype(np.float32).reshape(*orig_shape, n_fil)


def build_grid_locked_layer_displacement(
    cell_weights: np.ndarray,
    active_fil_idx: int,
    cycle_row_idx: int,
    z_norm_layer: float,
    n_filaments: int,
    sub_per_col: int,
    halftone_cfg: dict,
    is_monochrome: bool = False,
    slope_mag: float = 0.0,
    cell_arc_width_mm: float = 2.0,
) -> Tuple[np.ndarray, np.ndarray]:
    """
    Constructs exact M = K * sub_per_col radial displacements for:
      - 'layer_weave': Two-Track Concentric Smooth Weave (or 1-spool continuous sculptural relief)
      - 'beaded_dots': Uniform Stacked Pearl Beads (M = K * 8)
      - 'knit_beads':  Kolesnikova Exp. 8 — Knitted Relief Ground + Ridge-Locked Bead Picture
                       (beads strictly locked to knit ridge crests s=S/2, never valleys!)
    """
    K = cell_weights.shape[0]
    S = sub_per_col
    style = halftone_cfg.get("style", "layer_weave")
    depth = float(halftone_cfg.get("relief_depth_mm", 0.42))
    knit_amp = float(halftone_cfg.get("knit_amplitude_mm", 0.55))
    dither_amt = float(halftone_cfg.get("gradient_dither", 0.0))
    min_flow = float(halftone_cfg.get("min_flow", 0.50))
    max_flow = float(halftone_cfg.get("max_flow", 1.40))
    alignment = halftone_cfg.get("dot_alignment", "aligned_knit")

    s_idx = np.arange(S, dtype=np.float32)
    phi = (s_idx / float(S)) - 0.5  # [-0.5 .. +0.5)
    lobe_unit = np.power(np.maximum(0.0, np.cos(np.pi * phi)), 1.35)  # 0 at valley s=0, 1 at crest s=S/2

    # --- SPECIAL MODE 3: KOLESNIKOVA KNIT-GROUND + RIDGE-LOCKED BEADS ---
    if style == "knit_beads":
        # Knit loop ground wave is PHASE-LOCKED to the exact K polar columns:
        #   - Every column crest sits at s = S/2 (lobe_unit = 1.0)
        #   - Vertical knitted V-stitch loop modulation oscillates cleanly along Z
        v_loop = 0.55 + 0.45 * math.cos(2.0 * math.pi * (cycle_row_idx * 0.35))
        knit_ground_col = knit_amp * (0.35 + 0.65 * lobe_unit * v_loop)  # (S,)

        if is_monochrome or n_filaments == 1:
            # 1-Spool Kolesnikova Sculptural Sleeve (0 AMS swaps!):
            # Entire surface has knitted loop relief; where picture > 0.5, a plump bead sits ON THE CREST!
            pic_on = cell_weights[:, 0] >= 0.52
            bead_add = np.where(pic_on[:, None], depth * 1.45 * lobe_unit[None, :], 0.0)
            delta_flat = (knit_ground_col[None, :] + bead_add).reshape(-1)
            flow_flat = np.where(pic_on[:, None], max_flow, 1.0).reshape(-1)
            return delta_flat.astype(np.float32), flow_flat.astype(np.float32)

        # Multi-Spool Knit + Ridge-Locked Beads:
        # Filament 0 forms the continuous knitted loop ground; Filament 1+ places ridge-locked beads
        # right on the knit crests wherever the picture activates them!
        winners = np.argmax(cell_weights, axis=-1)
        cell_is_on = winners == active_fil_idx
        if active_fil_idx == 0:
            # Knitted ground filament sits at knit_ground everywhere it's ON, tucks behind where bead is ON
            on_prof = knit_ground_col[None, :]
            off_prof = np.full((1, S), -depth * 0.65, dtype=np.float32)
            grid_delta = np.where(cell_is_on[:, None], on_prof, off_prof)
        else:
            # Bead picture filament pops OUT right on the knitted ridge crest (knit_amp + bead_protrude)!
            bead_crest_prof = knit_amp * 0.45 + (knit_amp * 0.55 + depth * 1.35) * lobe_unit[None, :]
            off_prof = np.full((1, S), -depth * 0.75, dtype=np.float32)
            grid_delta = np.where(cell_is_on[:, None], bead_crest_prof, off_prof)
            prev_on = np.roll(cell_is_on, 1)
            grid_delta[(~cell_is_on) & prev_on, 0] = knit_amp * 0.25

        delta_flat = grid_delta.reshape(-1)
        flow_flat = np.where(
            cell_is_on[:, None],
            min_flow + (max_flow - min_flow) * (0.4 + 0.6 * lobe_unit[None, :]),
            min_flow,
        ).reshape(-1)
        return delta_flat.astype(np.float32), flow_flat.astype(np.float32)

    # --- 1-SPOOL MONOCHROME SCULPTURAL RELIEF (for Procedural Textures / ColiWorks / Kolesnikova Series 01!) ---
    if is_monochrome or n_filaments == 1:
        w_mono = cell_weights[:, 0]  # (K,) in [0, 1]
        if style == "beaded_dots":
            # Discrete sculptural pearls where w_mono >= 0.5
            is_on = w_mono >= 0.5
            grid_delta = np.where(is_on[:, None], depth * 1.45 * lobe_unit[None, :], 0.0)
            delta_flat = grid_delta.reshape(-1)
        else:
            # Smooth continuous 1-spool sculptural relief (0..+depth*1.8 mm)
            delta_cols = w_mono * (depth * 1.8)
            delta_flat = np.repeat(delta_cols[:, None], S, axis=1).reshape(-1)
        flow_flat = np.full_like(delta_flat, 1.0, dtype=np.float32)
        return delta_flat.astype(np.float32), flow_flat

    # --- MULTI-SPOOL WINNER SELECTION (2–4 AMS Spools) ---
    bayer_row = BAYER_4X4[cycle_row_idx % 4]
    bayer_vec = bayer_row[np.arange(K) % 4]

    if dither_amt > 1e-3:
        probs = cell_weights / np.maximum(np.sum(cell_weights, axis=-1, keepdims=True), 1e-6)
        thresh = 0.5 + bayer_vec * dither_amt
        if n_filaments == 2:
            w1 = probs[:, 1]
            sharp = 1.0 / max(0.05, dither_amt)
            w1_adj = np.clip(0.5 + (w1 - 0.5) * min(6.0, sharp), 0.0, 1.0)
            winners = np.where(w1_adj >= thresh, 1, 0)
        else:
            cum = np.cumsum(probs, axis=-1)
            t_clamped = np.clip(thresh, 0.02, 0.98)[:, None]
            winners = np.argmax(cum >= t_clamped, axis=-1)
    else:
        winners = np.argmax(cell_weights, axis=-1)

    cell_is_on = winners == active_fil_idx

    if style == "beaded_dots":
        bead_protrude = depth * 1.25
        tuck_depth = depth * 0.85
        on_profile = bead_protrude * lobe_unit[None, :]
        off_profile = np.full((1, S), -tuck_depth, dtype=np.float32)
        grid_delta = np.where(cell_is_on[:, None], on_profile, off_profile)
        prev_on_bead = np.roll(cell_is_on, 1)
        grid_delta[(~cell_is_on) & prev_on_bead, 0] = 0.0

        grid_flow = np.where(
            cell_is_on[:, None],
            min_flow + (max_flow - min_flow) * (0.35 + 0.65 * lobe_unit[None, :]),
            min_flow,
        )
        delta_flat = grid_delta.reshape(-1)
        flow_flat = grid_flow.reshape(-1)
        if alignment == "staggered_halftone" and (cycle_row_idx % 2 == 1):
            shift = S // 2
            delta_flat = np.roll(delta_flat, shift)
            flow_flat = np.roll(flow_flat, shift)
        return delta_flat.astype(np.float32), flow_flat.astype(np.float32)

    # TYPE 1: TWO-TRACK CONCENTRIC SMOOTH WEAVE
    if cell_arc_width_mm < 1.35 and K >= 16:
        prev_c = np.roll(cell_is_on, 1)
        next_c = np.roll(cell_is_on, -1)
        iso_on = cell_is_on & (~prev_c) & (~next_c)
        iso_off = (~cell_is_on) & prev_c & next_c
        cell_is_on = np.where(iso_on, False, np.where(iso_off, True, cell_is_on))

    slope_scale = 1.0 / math.sqrt(1.0 + slope_mag * slope_mag * 0.65)
    tuck_span = depth * 1.15 * slope_scale
    grid_delta = np.repeat(
        np.where(cell_is_on, 0.0, -tuck_span)[:, None], S, axis=1
    ).astype(np.float32)
    prev_on = np.roll(cell_is_on, 1)
    next_on = np.roll(cell_is_on, -1)
    grid_delta[cell_is_on & (~prev_on), 0] = -0.50 * tuck_span
    grid_delta[cell_is_on & (~next_on), S - 1] = -0.50 * tuck_span

    delta_flat = grid_delta.reshape(-1)
    norm_on = (delta_flat + tuck_span) / max(1e-4, tuck_span)
    flow_flat = min_flow + norm_on * (max_flow - min_flow)
    return delta_flat.astype(np.float32), flow_flat.astype(np.float32)


def build_parametric_interpolator(shape_cfg: dict) -> PchipInterpolator:
    preset = shape_cfg.get("preset", "folk_vase")
    pts = shape_cfg.get("profile_points")
    if not pts or len(pts) < 2:
        pts = PRESET_PROFILES.get(preset, PRESET_PROFILES["folk_vase"])

    sorted_pts = sorted(pts, key=lambda p: float(p[1]))
    zs = [float(sorted_pts[0][1])]
    rs = [max(0.08, float(sorted_pts[0][0]))]
    for r_val, z_val in sorted_pts[1:]:
        zf = float(z_val)
        rf = max(0.08, float(r_val))
        if zf <= zs[-1] + 1e-4:
            zf = zs[-1] + 1e-4
        zs.append(zf)
        rs.append(rf)

    z_arr = np.array(zs, dtype=np.float64)
    z_arr = (z_arr - z_arr[0]) / max(1e-6, z_arr[-1] - z_arr[0])
    r_arr = np.array(rs, dtype=np.float64)
    return PchipInterpolator(z_arr, r_arr)


def compute_uv_for_xyz(
    x: np.ndarray,
    y: np.ndarray,
    z_norm: float | np.ndarray,
    projection: str,
    max_radius: float,
) -> Tuple[np.ndarray, np.ndarray]:
    if projection == "conical_cap":
        theta = (np.arctan2(y, x) / (2.0 * np.pi)) % 1.0
        r_radial = np.sqrt(x * x + y * y) / max(1.0, max_radius)
        v = np.clip(1.0 - 0.65 * r_radial + 0.35 * np.asarray(z_norm), 0.0, 1.0)
        return theta, v
    if projection == "planar":
        u = np.clip(0.5 + x / (2.0 * max(1.0, max_radius)), 0.0, 1.0)
        v = np.clip(np.asarray(z_norm), 0.0, 1.0)
        return u, v
    if projection == "spherical":
        theta = (np.arctan2(y, x) / (2.0 * np.pi)) % 1.0
        zc = (np.asarray(z_norm) - 0.5) * 2.0 * max_radius
        r3 = np.maximum(np.sqrt(x * x + y * y + zc * zc), 1e-4)
        phi = np.arcsin(np.clip(zc / r3, -1.0, 1.0))
        v = (phi / np.pi) + 0.5
        return theta, v
    u = (np.arctan2(y, x) / (2.0 * np.pi)) % 1.0
    v = np.clip(np.asarray(z_norm), 0.0, 1.0)
    return u, v


def _triangulate_annular_slab_batch(
    outer_xy: np.ndarray,
    inner_xy: Optional[np.ndarray],
    z0: np.ndarray,
    z1: np.ndarray,
) -> Tuple[np.ndarray, np.ndarray]:
    K_slabs, M, _ = outer_xy.shape
    if K_slabs == 0:
        return np.zeros((0, 3), dtype=np.float32), np.zeros((0, 3), dtype=np.int32)

    j = np.arange(M, dtype=np.int32)
    jn = (j + 1) % M

    if inner_xy is not None:
        z0_col = np.broadcast_to(z0[:, None, None], (K_slabs, M, 1))
        z1_col = np.broadcast_to(z1[:, None, None], (K_slabs, M, 1))
        r0 = np.concatenate([outer_xy, z0_col], axis=-1)
        r1 = np.concatenate([outer_xy, z1_col], axis=-1)
        r2 = np.concatenate([inner_xy, z1_col], axis=-1)
        r3 = np.concatenate([inner_xy, z0_col], axis=-1)
        verts = np.concatenate([r0, r1, r2, r3], axis=1).reshape(-1, 3).astype(np.float32)

        base = (np.arange(K_slabs, dtype=np.int32) * (4 * M))[:, None]
        o_b = base + j[None, :]
        o_bn = base + jn[None, :]
        o_t = base + M + j[None, :]
        o_tn = base + M + jn[None, :]
        i_t = base + 2 * M + j[None, :]
        i_tn = base + 2 * M + jn[None, :]
        i_b = base + 3 * M + j[None, :]
        i_bn = base + 3 * M + jn[None, :]

        faces = np.concatenate(
            [
                np.stack([o_b, o_bn, o_tn], axis=-1),
                np.stack([o_b, o_tn, o_t], axis=-1),
                np.stack([o_t, o_tn, i_tn], axis=-1),
                np.stack([o_t, i_tn, i_t], axis=-1),
                np.stack([i_t, i_tn, i_bn], axis=-1),
                np.stack([i_t, i_bn, i_b], axis=-1),
                np.stack([i_b, i_bn, o_bn], axis=-1),
                np.stack([i_b, o_bn, o_b], axis=-1),
            ],
            axis=1,
        ).reshape(-1, 3).astype(np.int32)
        return verts, faces

    stride = 2 * M + 2
    z0_col = np.broadcast_to(z0[:, None, None], (K_slabs, M, 1))
    z1_col = np.broadcast_to(z1[:, None, None], (K_slabs, M, 1))
    r0 = np.concatenate([outer_xy, z0_col], axis=-1)
    r1 = np.concatenate([outer_xy, z1_col], axis=-1)
    cx = np.mean(outer_xy[:, :, 0], axis=1, keepdims=True)
    cy = np.mean(outer_xy[:, :, 1], axis=1, keepdims=True)
    c_bot = np.stack([cx, cy, z0[:, None]], axis=-1)
    c_top = np.stack([cx, cy, z1[:, None]], axis=-1)
    verts = np.concatenate([r0, r1, c_bot, c_top], axis=1).reshape(-1, 3).astype(np.float32)

    base = (np.arange(K_slabs, dtype=np.int32) * stride)[:, None]
    o_b = base + j[None, :]
    o_bn = base + jn[None, :]
    o_t = base + M + j[None, :]
    o_tn = base + M + jn[None, :]
    cb = np.broadcast_to(base + 2 * M, (K_slabs, M))
    ct = np.broadcast_to(base + 2 * M + 1, (K_slabs, M))

    faces = np.concatenate(
        [
            np.stack([o_b, o_bn, o_tn], axis=-1),
            np.stack([o_b, o_tn, o_t], axis=-1),
            np.stack([ct, o_t, o_tn], axis=-1),
            np.stack([cb, o_bn, o_b], axis=-1),
        ],
        axis=1,
    ).reshape(-1, 3).astype(np.int32)
    return verts, faces


@dataclass
class GeneratedHalftoneModel:
    parts: List[Tuple[int, str, np.ndarray, np.ndarray]]
    layer_count: int
    layer_height_mm: float
    height_mm: float
    max_radius_mm: float
    column_count: int
    estimated_swaps: int
    layer_outer_xy: Optional[np.ndarray] = None
    layer_inner_xy: Optional[np.ndarray] = None
    layer_flow_mult: Optional[np.ndarray] = None
    layer_filaments: Optional[np.ndarray] = None


def evaluate_repeat_draft_rgb(
    u: np.ndarray,
    v: np.ndarray,
    mapping_cfg: dict,
    shape_cfg: dict,
    printer_cfg: dict,
    filament_rgbs: List[np.ndarray],
) -> np.ndarray:
    """
    Exact discrete loom/pixel Repeat Draft & Optical Layer-Line evaluator.
    Supports:
      - optical_mode == 'grid': Interactive Columns x Courses weave draft (Herringbone, Tulip, Greek Key...)
      - optical_mode == 'layered_check': Continuous band edges + alternating crossing lines optical mix
      - optical_mode == 'optical_fade': Ordered layer-line gradient blend along height
    """
    draft = mapping_cfg.get("draft") or {}
    n_fil = max(1, len(filament_rgbs))
    fil_arr = np.stack(filament_rgbs, axis=0).astype(np.float32)  # (n_fil, 3)

    cols = max(1, int(draft.get("columns", 8)))
    courses = max(1, int(draft.get("courses", 4)))
    repeats_per_face = max(1, int(draft.get("repeats_per_face", 4)))
    layers_per_course = max(1, int(draft.get("layers_per_course", 5)))
    starting_course = max(1, int(draft.get("starting_course", 1)))
    optical_mode = str(draft.get("optical_mode", "grid"))

    height_mm = float(shape_cfg.get("height_mm", 50.0))
    layer_h = max(0.08, float(printer_cfg.get("layer_height_mm", 0.20)))
    poly_sides = int(shape_cfg.get("polygon_sides", 0))
    aspect_x = float(shape_cfg.get("aspect_x", 1.0))

    if aspect_x > 2.0:
        total_rep_u = max(1, repeats_per_face * 2)
    elif poly_sides >= 3:
        total_rep_u = max(1, repeats_per_face * poly_sides)
    else:
        total_rep_u = max(1, repeats_per_face * 4)

    uu = np.mod(u.astype(np.float32), 1.0)
    vv = np.clip(v.astype(np.float32), 0.0, 0.99999)
    total_layers = max(4.0, height_mm / layer_h)
    layer_idx = np.floor(vv * total_layers).astype(np.int32)
    cycle_idx = layer_idx // max(1, n_fil)

    if optical_mode == "layered_check":
        edge_l = max(1, int(draft.get("edge_layers", 5)))
        cross_l = max(2, int(draft.get("crossing_lines", 25)))
        band_total = edge_l * 2 + cross_l
        plain_total = max(4, int(round(band_total * 0.45)))
        period = band_total + plain_total
        row_in = layer_idx % period
        col_parity = (np.floor(uu * float(total_rep_u * 2)).astype(np.int32)) % 2

        col_slot = min(1, n_fil - 1)
        band_slot = min(2, n_fil - 1)

        in_plain = row_in < plain_total
        band_row = row_in - plain_total
        in_edge = (~in_plain) & ((band_row < edge_l) | (band_row >= edge_l + cross_l))
        in_cross = (~in_plain) & (~in_edge)

        slot_idx = np.where(in_plain, np.where(col_parity == 0, 0, col_slot), band_slot)
        cross_alt = np.where((cycle_idx % 2) == 0, band_slot, col_slot)
        slot_idx = np.where(in_cross & (col_parity == 1), cross_alt, slot_idx)
        return fil_arr[np.clip(slot_idx, 0, n_fil - 1)]

    if optical_mode == "optical_fade":
        p_wave = 0.5 - 0.5 * np.cos(2.0 * np.pi * vv * max(1.0, float(repeats_per_face) * 0.5))
        dither_seq = ((cycle_idx * 7) % 16).astype(np.float32) / 16.0
        slot_idx = np.where(dither_seq < p_wave, min(1, n_fil - 1), 0)
        return fil_arr[np.clip(slot_idx, 0, n_fil - 1)]

    raw_cells = draft.get("cells") or [[0]]
    grid = np.zeros((courses, cols), dtype=np.int32)
    for r in range(min(courses, len(raw_cells))):
        row_vals = raw_cells[r]
        for c in range(min(cols, len(row_vals))):
            grid[r, c] = int(row_vals[c]) % n_fil

    course_idx = ((layer_idx // layers_per_course) + (starting_course - 1)) % courses
    col_idx = np.floor(np.mod(uu * float(total_rep_u), 1.0) * cols).astype(np.int32) % cols
    slot_idx = grid[course_idx, col_idx]
    return fil_arr[np.clip(slot_idx, 0, n_fil - 1)]


def _sample_pattern_rgb_or_procedural(
    u: np.ndarray,
    v: np.ndarray,
    img: Optional[np.ndarray],
    mapping_cfg: dict,
    filament_rgbs: List[np.ndarray],
    shape_cfg: Optional[dict] = None,
    printer_cfg: Optional[dict] = None,
) -> np.ndarray:
    """
    Unified sampler: returns RGB (..., 3) whether `pattern_source` is 'image', 'procedural', OR 'draft'!
    """
    source = mapping_cfg.get("pattern_source", "image")
    if source == "draft":
        return evaluate_repeat_draft_rgb(
            u,
            v,
            mapping_cfg,
            shape_cfg or {},
            printer_cfg or {},
            filament_rgbs,
        )
    if source == "procedural":
        proc_cfg = mapping_cfg.get("procedural") or {}
        val = evaluate_procedural_pattern(u, v, proc_cfg)  # (...,) in [0, 1]
        if bool(mapping_cfg.get("invert", False)):
            val = 1.0 - val
        if len(filament_rgbs) >= 2:
            c0 = filament_rgbs[0]
            c1 = filament_rgbs[1]
            return (c0 * (1.0 - val[..., None]) + c1 * val[..., None]).astype(np.float32)
        return np.stack([val, val, val], axis=-1).astype(np.float32)
    return sample_image_bilinear(img, u, v, mapping_cfg)


def generate_halftone_3d_model(
    config: dict,
    imported_mesh_path: Optional[str] = None,
) -> GeneratedHalftoneModel:
    shape_cfg = config.get("shape", {})
    mapping_cfg = config.get("mapping", {})
    ams_cfg = config.get("ams", {})
    halftone_cfg = config.get("halftone", {})
    printer_cfg = config.get("printer", {})

    layer_h = float(printer_cfg.get("layer_height_mm", 0.20))
    height_mm = float(shape_cfg.get("height_mm", 110.0))
    max_radius_mm = float(shape_cfg.get("max_radius_mm", 40.0))
    wall_mm = float(shape_cfg.get("wall_thickness_mm", 2.0))
    bottom_mm = float(shape_cfg.get("bottom_thickness_mm", 1.4))
    hollow = bool(shape_cfg.get("hollow", True))
    poly_sides = int(shape_cfg.get("polygon_sides", 0))
    corner_round = float(shape_cfg.get("corner_roundness", 0.16))
    twist_deg = float(shape_cfg.get("twist_deg", 0.0))
    aspect_x = max(0.3, min(4.0, float(shape_cfg.get("aspect_x", 1.0))))
    pleat_count = int(shape_cfg.get("pleat_count", 0))
    pleat_depth = float(shape_cfg.get("pleat_depth_mm", 1.1))

    filaments = ams_cfg.get("filaments") or [
        {"slot": 1, "name": "Desert Tan", "hex": "#E8DBB7"},
        {"slot": 2, "name": "Maroon Red", "hex": "#9D2235"},
    ]
    n_fil = max(1, min(4, len(filaments)))
    filaments = filaments[:n_fil]
    filament_rgbs = [hex_to_rgb01(f.get("hex", "#FFFFFF")) for f in filaments]
    palette_mode = ams_cfg.get("palette_mode", "monochrome" if n_fil == 1 else "duotone")
    is_monochrome = (n_fil == 1) or (palette_mode == "monochrome")

    pattern_source = mapping_cfg.get("pattern_source", "image")
    denoise_sigma = float(halftone_cfg.get("texture_denoise", 0.6))
    img = (
        decode_image_rgba(mapping_cfg.get("image_data_url"), denoise_sigma=denoise_sigma)
        if pattern_source == "image"
        else None
    )
    projection = mapping_cfg.get("projection", "cylindrical")

    style = halftone_cfg.get("style", "layer_weave")
    dot_pitch = max(0.9, float(halftone_cfg.get("dot_pitch_mm", 1.8)))
    base_solid_layers = max(0, int(halftone_cfg.get("base_solid_layers", 4)))
    relief_depth = float(halftone_cfg.get("relief_depth_mm", 0.40))

    if hollow:
        relief_depth = min(relief_depth, max(0.16, (wall_mm - 0.70) / 1.25))
        halftone_cfg = {**halftone_cfg, "relief_depth_mm": relief_depth}

    n_layers = max(4, int(round(height_mm / layer_h)))
    actual_height = n_layers * layer_h
    z0_all = np.arange(n_layers, dtype=np.float32) * layer_h
    z1_all = z0_all + layer_h
    z_mid_all = 0.5 * (z0_all + z1_all)
    z_norm_all = np.clip(z_mid_all / max(1e-4, actual_height), 0.0, 1.0)

    mode = shape_cfg.get("mode", "parametric")
    if mode == "imported" and imported_mesh_path:
        return _generate_from_imported_mesh(
            imported_mesh_path=imported_mesh_path,
            shape_cfg=shape_cfg,
            height_mm=actual_height,
            n_layers=n_layers,
            layer_h=layer_h,
            z0_all=z0_all,
            z1_all=z1_all,
            z_mid_all=z_mid_all,
            z_norm_all=z_norm_all,
            hollow=hollow,
            wall_mm=wall_mm,
            bottom_mm=bottom_mm,
            dot_pitch=dot_pitch,
            base_solid_layers=base_solid_layers,
            filaments=filaments,
            filament_rgbs=filament_rgbs,
            palette_mode=palette_mode,
            is_monochrome=is_monochrome,
            img=img,
            projection=projection,
            mapping_cfg=mapping_cfg,
            halftone_cfg=halftone_cfg,
        )

    # --- PARAMETRIC POLAR-GRID ENGINE (SUPPORTS POLYGONS, TEST CUBES, SWATCHES & TWIST!) ---
    interp = build_parametric_interpolator(shape_cfg)
    r_profile = np.clip(interp(z_norm_all).astype(np.float32), 0.08, 2.0) * max_radius_mm

    mean_circ = float(2.0 * math.pi * np.mean(r_profile) * (0.5 * (1.0 + 1.0 / max(1.0, aspect_x))))
    n_columns = int(np.clip(round(mean_circ / dot_pitch), 32, 220))
    if n_columns % 2 == 1:
        n_columns += 1

    sub_per_col = 8 if style in ("beaded_dots", "knit_beads") else 4
    M = n_columns * sub_per_col

    theta_norm = np.arange(M, dtype=np.float32) / float(M)
    theta_rad = theta_norm * (2.0 * np.pi)
    cos_t = np.cos(theta_rad)[None, :]
    sin_t = np.sin(theta_rad)[None, :]

    # Compute per-layer twisted angular coordinates for polygon facets & pleats!
    twist_rad_per_layer = (z_norm_all * math.radians(twist_deg))[:, None]  # (L, 1)
    theta_twisted = theta_rad[None, :] + twist_rad_per_layer  # (L, M)

    poly_mult = evaluate_polygon_multiplier(theta_twisted, poly_sides, corner_round)  # (L, M)
    r_base = r_profile[:, None] * poly_mult

    if pleat_count > 0 and abs(pleat_depth) > 1e-3:
        tn_tw = (theta_twisted / (2.0 * np.pi)) % 1.0
        pleat_phase = np.abs(((tn_tw * pleat_count + 0.5) % 1.0) - 0.5) * 2.0
        seam_notch = np.power(1.0 - pleat_phase, 4.0)
        gentle_panel_arch = 0.25 * np.sin(np.pi * pleat_phase)
        r_base = np.maximum(
            3.0,
            r_base - pleat_depth * seam_notch + (0.35 * pleat_depth) * gentle_panel_arch,
        )

    # Atomic cell sampling at K column centers per color-cycle P
    col_center_theta = (np.arange(n_columns, dtype=np.float32) + 0.5) / float(n_columns)
    n_cycles = max(1, math.ceil((n_layers - base_solid_layers) / float(n_fil)))
    cycle_z_norms = np.zeros(n_cycles, dtype=np.float32)
    cycle_radii = np.zeros(n_cycles, dtype=np.float32)
    for P in range(n_cycles):
        mid_L = min(n_layers - 1, base_solid_layers + P * n_fil + (n_fil // 2))
        cycle_z_norms[P] = z_norm_all[mid_L]
        cycle_radii[P] = r_profile[mid_L]

    if pattern_source == "draft":
        rad_s = col_center_theta * (2.0 * np.pi)
        cx_s = cycle_radii[:, None] * np.cos(rad_s)[None, :]
        cy_s = cycle_radii[:, None] * np.sin(rad_s)[None, :]
        zn_s = np.clip(cycle_z_norms[:, None], 0.0, 1.0) * np.ones((1, n_columns), dtype=np.float32)
        u_s, v_s = compute_uv_for_xyz(cx_s, cy_s, zn_s, projection, max_radius_mm)
        cell_rgb = _sample_pattern_rgb_or_procedural(
            u_s, v_s, img, mapping_cfg, filament_rgbs, shape_cfg, printer_cfg
        )
    else:
        du = 0.25 / float(n_columns)
        dv = 0.25 / float(max(1, n_cycles))
        acc_rgb = np.zeros((n_cycles, n_columns, 3), dtype=np.float32)
        for su in (-du, +du):
            for sv in (-dv, +dv):
                th_s = (col_center_theta + su) % 1.0
                rad_s = th_s * (2.0 * np.pi)
                cx_s = cycle_radii[:, None] * np.cos(rad_s)[None, :]
                cy_s = cycle_radii[:, None] * np.sin(rad_s)[None, :]
                zn_s = np.clip(cycle_z_norms[:, None] + sv, 0.0, 1.0) * np.ones((1, n_columns), dtype=np.float32)
                u_s, v_s = compute_uv_for_xyz(cx_s, cy_s, zn_s, projection, max_radius_mm)
                acc_rgb += _sample_pattern_rgb_or_procedural(
                    u_s, v_s, img, mapping_cfg, filament_rgbs, shape_cfg, printer_cfg
                )
        cell_rgb = acc_rgb * 0.25
    cell_weights_all = unmix_filament_weights(cell_rgb, filament_rgbs, palette_mode)

    layer_fil_idx = np.zeros(n_layers, dtype=np.int32)
    outer_r = r_base.copy()
    flow_grid = np.ones((n_layers, M), dtype=np.float32)

    dr_dz_all = np.abs(np.gradient(r_profile, max(1e-4, layer_h)))
    for L in range(n_layers):
        if L < base_solid_layers:
            layer_fil_idx[L] = 0
            continue
        adj_L = L - base_solid_layers
        f_idx = 0 if is_monochrome else (adj_L % n_fil)
        cycle_P = min(n_cycles - 1, adj_L // (1 if is_monochrome else n_fil))
        layer_fil_idx[L] = f_idx
        cell_arc = float(2.0 * math.pi * max(4.0, r_profile[L]) / max(1, n_columns))

        delta_n, flow_L = build_grid_locked_layer_displacement(
            cell_weights=cell_weights_all[cycle_P],
            active_fil_idx=f_idx,
            cycle_row_idx=cycle_P,
            z_norm_layer=float(z_norm_all[L]),
            n_filaments=1 if is_monochrome else n_fil,
            sub_per_col=sub_per_col,
            halftone_cfg=halftone_cfg,
            is_monochrome=is_monochrome,
            slope_mag=float(dr_dz_all[L]),
            cell_arc_width_mm=cell_arc,
        )
        outer_r[L, :] = np.maximum(2.0, r_base[L, :] + delta_n)
        flow_grid[L, :] = flow_L

    # Apply aspect_x scaling cleanly (e.g. 1.0 for vases/cubes, or 0.28 for flat calibration swatch tablet!)
    outer_xy = np.stack([outer_r * cos_t, (outer_r / aspect_x) * sin_t], axis=-1)
    inner_r = np.maximum(1.2, r_base - wall_mm)
    inner_xy_all = np.stack([inner_r * cos_t, np.maximum(0.8, (r_base / aspect_x) - wall_mm) * sin_t], axis=-1)

    is_floor = (z1_all <= bottom_mm + 1e-4) if (hollow and bottom_mm > 0.0) else np.zeros(n_layers, dtype=bool)
    if not hollow:
        is_floor[:] = True

    parts: List[Tuple[int, str, np.ndarray, np.ndarray]] = []
    for f_idx in range(1 if is_monochrome else n_fil):
        mask_f = layer_fil_idx == f_idx
        if not np.any(mask_f):
            continue
        v_chunks, f_chunks = [], []
        v_offset = 0

        solid_idx = np.where(mask_f & is_floor)[0]
        if len(solid_idx) > 0:
            vs, fs = _triangulate_annular_slab_batch(
                outer_xy[solid_idx], None, z0_all[solid_idx], z1_all[solid_idx]
            )
            v_chunks.append(vs)
            f_chunks.append(fs + v_offset)
            v_offset += len(vs)

        ring_idx = np.where(mask_f & (~is_floor))[0]
        if len(ring_idx) > 0:
            vr, fr = _triangulate_annular_slab_batch(
                outer_xy[ring_idx], inner_xy_all[ring_idx], z0_all[ring_idx], z1_all[ring_idx]
            )
            v_chunks.append(vr)
            f_chunks.append(fr + v_offset)
            v_offset += len(vr)

        if v_chunks:
            verts_cat = np.concatenate(v_chunks, axis=0)
            faces_cat = np.concatenate(f_chunks, axis=0)
            slot_num = int(filaments[f_idx].get("slot", f_idx + 1))
            hex_col = filaments[f_idx].get("hex", "#FFFFFF")
            parts.append((slot_num, hex_col, verts_cat, faces_cat))

    swaps = int(np.sum(layer_fil_idx[1:] != layer_fil_idx[:-1]))
    max_r_actual = float(np.max(np.linalg.norm(outer_xy, axis=-1)))
    return GeneratedHalftoneModel(
        parts=parts,
        layer_count=n_layers,
        layer_height_mm=layer_h,
        height_mm=actual_height,
        max_radius_mm=max_r_actual,
        column_count=n_columns,
        estimated_swaps=swaps,
        layer_outer_xy=outer_xy,
        layer_inner_xy=inner_xy_all,
        layer_flow_mult=flow_grid,
        layer_filaments=layer_fil_idx,
    )


def _resample_closed_ring(coords: np.ndarray, n_samples: int) -> Tuple[np.ndarray, np.ndarray]:
    pts = np.asarray(coords, dtype=np.float64)
    if np.linalg.norm(pts[0] - pts[-1]) > 1e-6:
        pts = np.vstack([pts, pts[0]])
    diffs = np.diff(pts, axis=0)
    seg_lens = np.linalg.norm(diffs, axis=1)
    valid = seg_lens > 1e-7
    if np.sum(valid) < 3:
        theta = np.linspace(0, 2 * np.pi, n_samples, endpoint=False)
        xy = np.stack([np.cos(theta), np.sin(theta)], axis=-1)
        return xy.astype(np.float32), xy.astype(np.float32)

    pts_clean = np.vstack([pts[:-1][valid], pts[:-1][valid][0]])
    signed_area = 0.5 * np.sum(
        pts_clean[:-1, 0] * pts_clean[1:, 1] - pts_clean[1:, 0] * pts_clean[:-1, 1]
    )
    if signed_area < 0:
        pts_clean = pts_clean[::-1]
    diffs = np.diff(pts_clean, axis=0)
    seg_lens = np.linalg.norm(diffs, axis=1)
    cum = np.concatenate([[0.0], np.cumsum(seg_lens)])
    total_len = cum[-1]

    targets = np.linspace(0.0, total_len, n_samples, endpoint=False)
    rx = np.interp(targets, cum, pts_clean[:, 0])
    ry = np.interp(targets, cum, pts_clean[:, 1])
    resampled = np.stack([rx, ry], axis=-1)

    prev_p = np.roll(resampled, 1, axis=0)
    next_p = np.roll(resampled, -1, axis=0)
    tang = next_p - prev_p
    t_norm = np.maximum(np.linalg.norm(tang, axis=-1, keepdims=True), 1e-6)
    tang = tang / t_norm
    normals = np.stack([tang[:, 1], -tang[:, 0]], axis=-1)
    return resampled.astype(np.float32), normals.astype(np.float32)


def _generate_from_imported_mesh(
    imported_mesh_path: str,
    shape_cfg: dict,
    height_mm: float,
    n_layers: int,
    layer_h: float,
    z0_all: np.ndarray,
    z1_all: np.ndarray,
    z_mid_all: np.ndarray,
    z_norm_all: np.ndarray,
    hollow: bool,
    wall_mm: float,
    bottom_mm: float,
    dot_pitch: float,
    base_solid_layers: int,
    filaments: List[dict],
    filament_rgbs: List[np.ndarray],
    palette_mode: str,
    is_monochrome: bool,
    img: Optional[np.ndarray],
    projection: str,
    mapping_cfg: dict,
    halftone_cfg: dict,
) -> GeneratedHalftoneModel:
    loaded = trimesh.load(imported_mesh_path, force="mesh")
    if isinstance(loaded, trimesh.Scene):
        loaded = loaded.dump(concatenate=True)

    mesh: trimesh.Trimesh = loaded.copy()
    bounds = mesh.bounds
    src_h = max(1e-4, float(bounds[1, 2] - bounds[0, 2]))
    mesh.apply_scale(height_mm / src_h)

    # Apply user XY aspect/stretch & Z rotation on imported 3D meshes!
    scale_xy = float(shape_cfg.get("imported_scale_xy", 1.0))
    if abs(scale_xy - 1.0) > 1e-3:
        mesh.vertices[:, 0] *= scale_xy
        mesh.vertices[:, 1] *= scale_xy
    rot_z = float(shape_cfg.get("imported_rotate_z", 0.0))
    if abs(rot_z) > 1e-3:
        rot_mat = trimesh.transformations.rotation_matrix(math.radians(rot_z), [0, 0, 1])
        mesh.apply_transform(rot_mat)

    nb = mesh.bounds
    center_xy = 0.5 * (nb[0, :2] + nb[1, :2])
    mesh.apply_translation([-center_xy[0], -center_xy[1], -nb[0, 2]])

    max_r = float(np.max(np.linalg.norm(mesh.vertices[:, :2], axis=-1)))
    slices = mesh.section_multiplane(
        plane_origin=[0.0, 0.0, 0.0],
        plane_normal=[0.0, 0.0, 1.0],
        heights=z_mid_all.astype(np.float64),
    )

    n_fil = 1 if is_monochrome else len(filaments)
    style = halftone_cfg.get("style", "layer_weave")
    sub_per_col = 8 if style in ("beaded_dots", "knit_beads") else 4
    mean_circ = 2.0 * math.pi * max(10.0, 0.75 * max_r)
    n_columns = int(np.clip(round(mean_circ / dot_pitch), 32, 200))
    if n_columns % 2 == 1:
        n_columns += 1

    part_meshes: List[List[trimesh.Trimesh]] = [[] for _ in range(n_fil)]
    layer_fil_idx = np.zeros(n_layers, dtype=np.int32)

    for L, sl in enumerate(slices):
        f_idx = 0 if (L < base_solid_layers or is_monochrome) else ((L - base_solid_layers) % n_fil)
        layer_fil_idx[L] = f_idx
        if sl is None or len(sl.polygons_full) == 0:
            continue

        z0 = float(z0_all[L])
        adj_L = max(0, L - base_solid_layers)
        cycle_P = adj_L // n_fil
        cycle_mid_L = min(n_layers - 1, base_solid_layers + cycle_P * n_fil + (n_fil // 2))
        z_norm_cycle = float(z_norm_all[cycle_mid_L])
        is_floor = (not hollow) or (float(z1_all[L]) <= bottom_mm + 1e-4)

        for poly in sl.polygons_full:
            if poly.area < 1.0:
                continue
            k_local = max(24, int(round(float(poly.exterior.length) / dot_pitch)))
            if k_local % 2 == 1:
                k_local += 1
            m_pts = k_local * sub_per_col
            ext_xy, ext_n = _resample_closed_ring(np.asarray(poly.exterior.coords), m_pts)
            angs = np.arctan2(ext_xy[:, 1], ext_xy[:, 0])
            s_zero = int(np.argmin(angs))
            ext_xy = np.roll(ext_xy, -s_zero, axis=0)
            ext_n = np.roll(ext_n, -s_zero, axis=0)

            if L >= base_solid_layers:
                center_indices = np.arange(k_local) * sub_per_col + (sub_per_col // 2)
                c_xy = ext_xy[center_indices]
                u_c, v_c = compute_uv_for_xyz(c_xy[:, 0], c_xy[:, 1], z_norm_cycle, projection, max_r)
                rgb_c = _sample_pattern_rgb_or_procedural(u_c, v_c, img, mapping_cfg, filament_rgbs)
                w_cells = unmix_filament_weights(rgb_c, filament_rgbs, palette_mode)
                delta_n, _ = build_grid_locked_layer_displacement(
                    cell_weights=w_cells,
                    active_fil_idx=f_idx,
                    cycle_row_idx=cycle_P,
                    z_norm_layer=z_norm_cycle,
                    n_filaments=n_fil,
                    sub_per_col=sub_per_col,
                    halftone_cfg=halftone_cfg,
                    is_monochrome=is_monochrome,
                )
                disp_xy = ext_xy + ext_n * delta_n[:, None]
            else:
                disp_xy = ext_xy

            holes = [np.asarray(inter.coords) for inter in poly.interiors]
            if (not is_floor) and len(holes) == 0:
                eroded = poly.buffer(-wall_mm)
                if not eroded.is_empty:
                    if eroded.geom_type == "Polygon":
                        holes.append(np.asarray(eroded.exterior.coords))
                    elif eroded.geom_type == "MultiPolygon":
                        for sub in eroded.geoms:
                            if sub.area > 0.5:
                                holes.append(np.asarray(sub.exterior.coords))

            new_poly = Polygon(disp_xy, holes=holes).buffer(0)
            if new_poly.is_empty:
                continue
            geoms = [new_poly] if new_poly.geom_type == "Polygon" else list(new_poly.geoms)
            for g in geoms:
                if g.area < 0.5:
                    continue
                slab = trimesh.creation.extrude_polygon(g, height=float(layer_h))
                slab.apply_translation([0.0, 0.0, z0])
                part_meshes[f_idx].append(slab)

    parts: List[Tuple[int, str, np.ndarray, np.ndarray]] = []
    for f_idx in range(n_fil):
        if not part_meshes[f_idx]:
            continue
        merged = trimesh.util.concatenate(part_meshes[f_idx])
        slot_num = int(filaments[f_idx].get("slot", f_idx + 1))
        hex_col = filaments[f_idx].get("hex", "#FFFFFF")
        parts.append((slot_num, hex_col, merged.vertices.astype(np.float32), merged.faces.astype(np.int32)))

    swaps = int(np.sum(layer_fil_idx[1:] != layer_fil_idx[:-1]))
    return GeneratedHalftoneModel(
        parts=parts,
        layer_count=n_layers,
        layer_height_mm=layer_h,
        height_mm=height_mm,
        max_radius_mm=max_r,
        column_count=n_columns,
        estimated_swaps=swaps,
        layer_filaments=layer_fil_idx,
    )
