# Smoz Studio

Multi-color 3D pattern, optical layer-line, procedural relief, and photo-to-halftone studio for **Bambu Lab AMS**.

## Features

- **Surface Library**: 16 curated starter patterns (*Herringbone, Layered Check, Cross Stitch, Tulip Field, Eyelet, Tidal Ribbon, Houndstooth, Optical Fade, Greek Key, Brick Bond, Bauhaus Stripes, Knitted Loops, Diamond Quilt, Persian Rug, Nordic Squirrel, Folk Tree*) plus persistent saved patterns.
- **Interactive Pattern Designer**: Drag-to-paint `Columns × Courses` weave grid with `Cell / Row / Column / Flood fill` brushes, `Undo / Redo`, `Repeats per face`, `Layers per course`, `Height (layers or mm)`, and optical **`Layered check`** & **`Optical fade`** layer-line interleaving.
- **Photo & Shape Studio**: Map any photo onto parametric vessels (2D interactive lathe curve, polygon facets, corner roundness, helical twist, pleats) or imported 3D meshes, with **Smooth Weave**, **Uniform Beads**, and **Knit+Bead** surface finishes plus a **Top Slice CAD** cross-section inspector.
- **Official Bambu Filament Library**: Searchable catalog of all 55 official Bambu PLA Matte & PLA Basic spools.
- **Swatch Bench**: 1-click calibration cubes and test tiles (`36×36×32 mm`, `50×50×18 mm`, `42×12×16 mm`, `44×14×44 mm`) using your exact active settings.
- **Direct Bambu Studio `.3MF` Export**: Works directly in the browser on GitHub Pages (multi-color `.3MF` ZIP with per-slot AMS extruder assignments) and integrates with the local Bambu Studio CLI when run locally.

## Run Locally (Optional Local Bambu Studio CLI Integration)

```bash
npm install
npm run build
python3 backend/server.py
```

Then open `http://127.0.0.1:8765/`.
