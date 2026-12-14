import React, { useEffect, useRef, useState } from 'react';
import {
  Box,
  ChevronDown,
  ChevronRight,
  FlipHorizontal,
  FlipVertical,
  Plus,
  RotateCcw,
  Shuffle,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  ImportedMeshData,
  MappingConfig,
  ParametricPreset,
  PRESET_PROFILES,
  PROCEDURAL_PATTERNS,
  ProceduralConfig,
  ProceduralPatternId,
  SavedPatternItem,
  ShapeConfig,
  UvProjection,
} from '../types';
import { ArtworkItem, BUILTIN_ARTWORKS } from '../presets/artworkGenerators';
import {
  evaluateProceduralPattern,
  normalizeImageFileToDataUrl,
} from '../engine/clientPreviewEngine';

interface Props {
  shape: ShapeConfig;
  mapping: MappingConfig;
  savedPatterns: SavedPatternItem[];
  userArtworks: ArtworkItem[];
  importedMesh: ImportedMeshData | null;
  uploadingMesh: boolean;
  isTestCubeMode: boolean;
  onChangeShape: (patch: Partial<ShapeConfig>) => void;
  onChangeMapping: (patch: Partial<MappingConfig>) => void;
  onApplySavedPatternToShape: (item: SavedPatternItem) => void;
  onOpenPatternDesigner: () => void;
  onAddUserArtwork: (item: ArtworkItem) => void;
  onRemoveUserArtwork: (id: string) => void;
  onUploadMeshFile: (file: File) => void;
  onToggleTestCube: () => void;
  onSurpriseMe: () => void;
}

const SHAPE_PRESETS: { id: ParametricPreset; label: string; code: string }[] = [
  { id: 'folk_vase', label: 'Urn Vase', code: 'S-01' },
  { id: 'cylinder', label: 'Cylinder', code: 'S-02' },
  { id: 'hourglass', label: 'Hourglass', code: 'S-03' },
  { id: 'hex_vessel', label: 'Hex Vessel', code: 'S-04' },
  { id: 'mushroom_shade', label: 'Lamp Shade', code: 'S-05' },
  { id: 'mushroom_base', label: 'Lamp Base', code: 'S-06' },
  { id: 'bowl', label: 'Open Bowl', code: 'S-07' },
  { id: 'test_cube', label: 'Test Cube', code: 'CAL-1' },
  { id: 'flat_swatch', label: 'Flat Swatch', code: 'CAL-2' },
];

const POLYGON_OPTIONS: { sides: number; label: string }[] = [
  { sides: 0, label: 'Round' },
  { sides: 4, label: '4 Sq' },
  { sides: 5, label: '5 Pent' },
  { sides: 6, label: '6 Hex' },
  { sides: 8, label: '8 Oct' },
  { sides: 12, label: '12' },
];

export const ProfileAndUvPanel: React.FC<Props> = ({
  shape,
  mapping,
  savedPatterns,
  userArtworks,
  importedMesh,
  uploadingMesh,
  isTestCubeMode,
  onChangeShape,
  onChangeMapping,
  onApplySavedPatternToShape,
  onOpenPatternDesigner,
  onAddUserArtwork,
  onRemoveUserArtwork,
  onUploadMeshFile,
  onToggleTestCube,
  onSurpriseMe,
}) => {
  // Default to 01 Shape so shape building & structural modification are front-and-center
  const [activeTab, setActiveTab] = useState<'shape' | 'pattern'>('shape');
  const [showAdvShape, setShowAdvShape] = useState<boolean>(false);
  const [showAdvTone, setShowAdvTone] = useState<boolean>(false);
  const [draggingIdx, setDraggingIdx] = useState<number | null>(null);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const uvCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const procCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const CX = 120;
  const R_SCALE = 88;
  const Y_BOT = 182;
  const Y_TOP = 18;
  const H_PX = Y_BOT - Y_TOP;

  const rToXRight = (r: number) => CX + r * R_SCALE;
  const rToXLeft = (r: number) => CX - r * R_SCALE;
  const zToY = (z: number) => Y_BOT - z * H_PX;

  const pointerToRZ = (clientX: number, clientY: number): [number, number] => {
    const svg = svgRef.current;
    if (!svg) return [0.7, 0.5];
    const rect = svg.getBoundingClientRect();
    const sx = ((clientX - rect.left) / rect.width) * 240;
    const sy = ((clientY - rect.top) / rect.height) * 200;
    const r = Math.max(0.12, Math.min(1.15, Math.abs(sx - CX) / R_SCALE));
    const z = Math.max(0.0, Math.min(1.0, (Y_BOT - sy) / H_PX));
    return [Number(r.toFixed(3)), Number(z.toFixed(3))];
  };

  useEffect(() => {
    if (draggingIdx === null) return;
    const onMove = (e: PointerEvent) => {
      const [nr, nz] = pointerToRZ(e.clientX, e.clientY);
      const pts = shape.profile_points.map((p) => [...p] as [number, number]);
      if (draggingIdx === 0) {
        pts[0] = [nr, 0.0];
      } else if (draggingIdx === pts.length - 1) {
        pts[pts.length - 1] = [nr, 1.0];
      } else {
        const minZ = pts[draggingIdx - 1][1] + 0.02;
        const maxZ = pts[draggingIdx + 1][1] - 0.02;
        pts[draggingIdx] = [nr, Math.max(minZ, Math.min(maxZ, nz))];
      }
      onChangeShape({ profile_points: pts });
    };
    const onUp = () => setDraggingIdx(null);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [draggingIdx, shape.profile_points, onChangeShape]);

  // Live 360° Image UV Map Preview
  useEffect(() => {
    if (activeTab !== 'pattern' || mapping.pattern_source !== 'image') return;
    const canvas = uvCanvasRef.current;
    if (!canvas || !mapping.image_data_url) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const W = canvas.width;
      const H = canvas.height;
      ctx.clearRect(0, 0, W, H);

      const srcC = document.createElement('canvas');
      srcC.width = 256;
      srcC.height = 256;
      const sctx = srcC.getContext('2d')!;
      sctx.fillStyle = '#FFFFFF';
      sctx.fillRect(0, 0, 256, 256);
      sctx.drawImage(img, 0, 0, 256, 256);
      const srcData = sctx.getImageData(0, 0, 256, 256).data;

      const outImg = ctx.createImageData(W, H);
      const dst = outImg.data;
      const rad = (mapping.rotation_deg * Math.PI) / 180;
      const ca = Math.cos(rad);
      const sa = Math.sin(rad);

      for (let py = 0; py < H; py++) {
        for (let px = 0; px < W; px++) {
          let u = px / (W - 1);
          let v = 1.0 - py / (H - 1);

          if (Math.abs(mapping.rotation_deg) > 0.01) {
            const uc = u - 0.5;
            const vc = v - 0.5;
            u = uc * ca - vc * sa + 0.5;
            v = uc * sa + vc * ca + 0.5;
          }
          if (mapping.flip_x) u = 1.0 - u;
          if (mapping.flip_y) v = 1.0 - v;

          u = (((u * mapping.tile_u + mapping.offset_u) % 1.0) + 1.0) % 1.0;
          if (mapping.wrap_v) {
            v = (((v * mapping.tile_v + mapping.offset_v) % 1.0) + 1.0) % 1.0;
          } else {
            v = Math.max(0.0, Math.min(1.0, v * mapping.tile_v + mapping.offset_v));
          }

          if (mapping.pixelate_grid > 4) {
            const gU = mapping.pixelate_grid;
            const gV = Math.max(4, Math.round(gU * (img.height / Math.max(1, img.width))));
            u = (Math.floor(u * gU) + 0.5) / gU;
            v = (Math.floor(v * gV) + 0.5) / gV;
          }

          const sx = Math.min(255, Math.max(0, Math.floor(u * 255)));
          const sy = Math.min(255, Math.max(0, Math.floor((1.0 - v) * 255)));
          const si = (sy * 256 + sx) * 4;

          let r = srcData[si] / 255;
          let g = srcData[si + 1] / 255;
          let b = srcData[si + 2] / 255;

          if (mapping.invert) {
            r = 1 - r;
            g = 1 - g;
            b = 1 - b;
          }
          if (Math.abs(mapping.gamma - 1) > 0.01) {
            r = Math.pow(Math.max(1e-4, r), mapping.gamma);
            g = Math.pow(Math.max(1e-4, g), mapping.gamma);
            b = Math.pow(Math.max(1e-4, b), mapping.gamma);
          }
          if (Math.abs(mapping.contrast - 1) > 0.01) {
            r = Math.max(0, Math.min(1, (r - 0.5) * mapping.contrast + 0.5));
            g = Math.max(0, Math.min(1, (g - 0.5) * mapping.contrast + 0.5));
            b = Math.max(0, Math.min(1, (b - 0.5) * mapping.contrast + 0.5));
          }

          const di = (py * W + px) * 4;
          dst[di] = Math.round(r * 255);
          dst[di + 1] = Math.round(g * 255);
          dst[di + 2] = Math.round(b * 255);
          dst[di + 3] = 255;
        }
      }
      ctx.putImageData(outImg, 0, 0);
    };
    img.src = mapping.image_data_url;
  }, [mapping, activeTab]);

  // Live 360° Procedural Heightmap Preview
  useEffect(() => {
    if (activeTab !== 'pattern' || mapping.pattern_source !== 'procedural') return;
    const canvas = procCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = canvas.width;
    const H = canvas.height;
    const outImg = ctx.createImageData(W, H);
    const dst = outImg.data;
    const proc = mapping.procedural;

    for (let py = 0; py < H; py++) {
      const v = 1.0 - py / (H - 1);
      for (let px = 0; px < W; px++) {
        const u = px / (W - 1);
        let h = evaluateProceduralPattern(u, v, proc);
        if (mapping.invert) h = 1.0 - h;
        // Tactile warm-graphite heightmap ramp
        const lum = Math.round(28 + h * 212);
        const di = (py * W + px) * 4;
        dst[di] = lum;
        dst[di + 1] = Math.max(0, lum - 2);
        dst[di + 2] = Math.max(0, lum - 6);
        dst[di + 3] = 255;
      }
    }
    ctx.putImageData(outImg, 0, 0);
  }, [mapping.pattern_source, mapping.procedural, mapping.invert, activeTab]);

  /**
   * NON-DESTRUCTIVE SHAPE SWITCHING:
   * Changing the 3D silhouette ONLY updates vessel geometry — your uploaded artwork,
   * procedural relief, and Bambu AMS filament spools remain 100% untouched.
   */
  const handleSelectShapePreset = (preset: ParametricPreset) => {
    const patch: Partial<ShapeConfig> = {
      mode: 'parametric',
      preset,
      profile_points: PRESET_PROFILES[preset].map((p) => [...p] as [number, number]),
      polygon_sides: 0,
      corner_roundness: 0.16,
      twist_deg: 0,
      aspect_x: 1.0,
      pleat_count: 0,
      hollow: true,
      bottom_thickness_mm: 1.6,
    };

    if (preset === 'folk_vase') {
      patch.height_mm = 135;
      patch.max_radius_mm = 40;
    } else if (preset === 'cylinder') {
      patch.height_mm = 110;
      patch.max_radius_mm = 38;
    } else if (preset === 'hourglass') {
      patch.height_mm = 130;
      patch.max_radius_mm = 42;
      patch.twist_deg = 24;
    } else if (preset === 'hex_vessel') {
      patch.height_mm = 124;
      patch.max_radius_mm = 44;
      patch.polygon_sides = 6;
      patch.corner_roundness = 0.22;
      patch.twist_deg = 36;
    } else if (preset === 'mushroom_shade') {
      patch.bottom_thickness_mm = 0;
      patch.height_mm = 64;
      patch.max_radius_mm = 68;
      patch.pleat_count = 6;
    } else if (preset === 'mushroom_base') {
      patch.height_mm = 84;
      patch.max_radius_mm = 34;
      patch.pleat_count = 6;
    } else if (preset === 'bowl') {
      patch.bottom_thickness_mm = 1.8;
      patch.height_mm = 68;
      patch.max_radius_mm = 56;
    } else if (preset === 'test_cube') {
      patch.height_mm = 32;
      patch.max_radius_mm = 24;
      patch.polygon_sides = 4;
      patch.corner_roundness = 0.16;
      patch.bottom_thickness_mm = 1.4;
      patch.wall_thickness_mm = 2.0;
    } else if (preset === 'flat_swatch') {
      patch.height_mm = 44;
      patch.max_radius_mm = 22;
      patch.polygon_sides = 4;
      patch.corner_roundness = 0.18;
      patch.aspect_x = 3.2;
      patch.bottom_thickness_mm = 1.2;
      patch.wall_thickness_mm = 2.0;
    }
    onChangeShape(patch);
  };

  const updateProcedural = (patch: Partial<ProceduralConfig>) => {
    onChangeMapping({
      pattern_source: 'procedural',
      procedural: { ...mapping.procedural, ...patch },
    });
  };

  const selectProceduralPattern = (pid: ProceduralPatternId) => {
    const meta = PROCEDURAL_PATTERNS.find((p) => p.id === pid);
    updateProcedural({
      pattern_id: pid,
      freq_u: meta?.defaultFreqU ?? mapping.procedural.freq_u,
      freq_v: meta?.defaultFreqV ?? mapping.procedural.freq_v,
    });
  };

  const handleSvgDoubleClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const [nr, nz] = pointerToRZ(e.clientX, e.clientY);
    if (nz <= 0.02 || nz >= 0.98) return;
    const pts = [...shape.profile_points, [nr, nz] as [number, number]].sort(
      (a, b) => a[1] - b[1]
    );
    onChangeShape({ profile_points: pts });
  };

  const handleRemovePoint = (idx: number, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (idx <= 0 || idx >= shape.profile_points.length - 1) return;
    if (shape.profile_points.length <= 3) return;
    const pts = shape.profile_points.filter((_, i) => i !== idx);
    onChangeShape({ profile_points: pts });
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const normalizedUrl = await normalizeImageFileToDataUrl(file, 1024);
      const cleanName = file.name.replace(/\.[^.]+$/, '').slice(0, 28) || 'Uploaded Image';
      const newItem: ArtworkItem = {
        id: `user_${Date.now()}`,
        name: cleanName,
        tag: 'Saved Upload',
        isUserUpload: true,
        dataUrl: normalizedUrl,
      };
      onAddUserArtwork(newItem);
      onChangeMapping({
        pattern_source: 'image',
        image_data_url: normalizedUrl,
        image_name: cleanName,
      });
    } catch {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          const cleanName = file.name.replace(/\.[^.]+$/, '').slice(0, 28);
          onAddUserArtwork({
            id: `user_${Date.now()}`,
            name: cleanName,
            tag: 'Saved Upload',
            isUserUpload: true,
            dataUrl: reader.result,
          });
          onChangeMapping({
            pattern_source: 'image',
            image_data_url: reader.result,
            image_name: cleanName,
          });
        }
      };
      reader.readAsDataURL(file);
    }
    e.target.value = '';
  };

  const selectArtworkItem = (item: ArtworkItem) => {
    const url = item.dataUrl || (item.generateDataUrl ? item.generateDataUrl() : '');
    if (!url) return;
    onChangeMapping({
      pattern_source: 'image',
      image_data_url: url,
      image_name: item.name,
    });
  };

  const handleMeshInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) onUploadMeshFile(file);
  };

  const pts = shape.profile_points;
  const rightPoly = pts.map(([r, z]) => `${rToXRight(r).toFixed(1)},${zToY(z).toFixed(1)}`);
  const leftPoly = [...pts]
    .reverse()
    .map(([r, z]) => `${rToXLeft(r).toFixed(1)},${zToY(z).toFixed(1)}`);
  const vesselPolygon = [...rightPoly, ...leftPoly].join(' ');
  const rightStroke = pts
    .map(([r, z], i) => `${i === 0 ? 'M' : 'L'} ${rToXRight(r).toFixed(1)} ${zToY(z).toFixed(1)}`)
    .join(' ');

  const allArtworks = [...userArtworks, ...BUILTIN_ARTWORKS];

  return (
    <aside className="te-rail te-rail-left">
      {/* Hardware 2-way selector: 01 Shape vs 02 Pattern */}
      <div className="te-rail-tabs">
        <button
          className={`te-rail-tab ${activeTab === 'shape' ? 'active' : ''}`}
          onClick={() => setActiveTab('shape')}
        >
          <span className="te-idx">01</span>
          <span>Shape</span>
        </button>
        <button
          className={`te-rail-tab ${activeTab === 'pattern' ? 'active' : ''}`}
          onClick={() => setActiveTab('pattern')}
        >
          <span className="te-idx">02</span>
          <span>Pattern</span>
          <span className="te-tab-pill">
            {mapping.pattern_source === 'draft'
              ? 'WEAVE'
              : mapping.pattern_source === 'procedural'
              ? 'GEN'
              : 'IMG'}
          </span>
        </button>
      </div>

      {activeTab === 'shape' ? (
        <div className="te-rail-scroll">
          {/* Active Surface Banner so user always knows what pattern is wrapped on the 3D shape */}
          <div className="te-active-surface-pill">
            <div>
              <span className="te-mono-xs">active surface</span>
              <strong>
                {mapping.pattern_source === 'draft'
                  ? `${mapping.draft.name} (Weave)`
                  : mapping.pattern_source === 'procedural'
                  ? `${mapping.procedural.pattern_id.replace('_', ' ')} (Relief)`
                  : mapping.image_name || 'Photo'}
              </strong>
            </div>
            <button className="te-text-btn" onClick={() => setActiveTab('pattern')}>
              change →
            </button>
          </div>

          {/* Calibration Test Cube Quick-Switch Banner */}
          <button
            className={`te-testcube-bar ${isTestCubeMode ? 'active' : ''}`}
            onClick={onToggleTestCube}
            title="Test your exact AMS spools, pattern, and bead/weave settings on a fast 36×36×32 mm calibration cube before printing full-size"
          >
            <Box size={14} />
            <div className="te-testcube-copy">
              <strong>
                {isTestCubeMode ? 'Calibration Cube Active (36×36×32 mm)' : 'Build Test Cube (36 mm)'}
              </strong>
              <span>
                {isTestCubeMode
                  ? 'Click to restore full-size vessel · settings preserved'
                  : 'Test current settings fast before big print'}
              </span>
            </div>
            <span className="te-testcube-pill">{isTestCubeMode ? 'RESTORE' : 'TEST'}</span>
          </button>

          {/* Geometry Source & 9 Parametric Shapes */}
          <div className="te-module">
            <div className="te-module-head">
              <span>Geometry Builder</span>
              <span className="te-mono-note">keeps pattern & spools</span>
            </div>
            <div className="te-seg">
              <button
                className={shape.mode === 'parametric' ? 'active' : ''}
                onClick={() => onChangeShape({ mode: 'parametric' })}
              >
                Parametric Builder
              </button>
              <button
                className={shape.mode === 'imported' ? 'active' : ''}
                onClick={() => onChangeShape({ mode: 'imported' })}
              >
                Import 3D Mesh
              </button>
            </div>

            {shape.mode === 'parametric' ? (
              <>
                <div className="te-shape-grid">
                  {SHAPE_PRESETS.map((p) => (
                    <button
                      key={p.id}
                      className={`te-key ${shape.preset === p.id ? 'selected' : ''}`}
                      onClick={() => handleSelectShapePreset(p.id)}
                    >
                      <span className="te-key-code">{p.code}</span>
                      <span className="te-key-label">{p.label}</span>
                    </button>
                  ))}
                </div>

                {/* Interactive 2D Profile Lathe Curve */}
                <div className="te-profile-box">
                  <div className="te-profile-bar">
                    <span className="te-mono-xs">profile silhouette (r, z)</span>
                    <button
                      className="te-text-btn"
                      onClick={() => handleSelectShapePreset(shape.preset)}
                      title="Reset profile curve"
                    >
                      <RotateCcw size={11} /> reset
                    </button>
                  </div>
                  <svg
                    ref={svgRef}
                    viewBox="0 0 240 200"
                    className="te-profile-svg"
                    onDoubleClick={handleSvgDoubleClick}
                  >
                    {[0.25, 0.5, 0.75].map((zf) => (
                      <line
                        key={zf}
                        x1={16}
                        x2={224}
                        y1={zToY(zf)}
                        y2={zToY(zf)}
                        stroke="rgba(20,20,19,0.08)"
                        strokeDasharray="2 2"
                      />
                    ))}
                    <line
                      x1={CX}
                      x2={CX}
                      y1={10}
                      y2={190}
                      stroke="rgba(20,20,19,0.22)"
                      strokeDasharray="2 3"
                    />
                    <line
                      x1={16}
                      x2={224}
                      y1={Y_BOT}
                      y2={Y_BOT}
                      stroke="rgba(20,20,19,0.35)"
                      strokeWidth={1}
                    />
                    <polygon
                      points={vesselPolygon}
                      fill="rgba(20, 20, 19, 0.06)"
                      stroke="rgba(20, 20, 19, 0.25)"
                      strokeWidth={1}
                    />
                    <path d={rightStroke} fill="none" stroke="#141413" strokeWidth={2} />
                    {pts.map(([r, z], idx) => (
                      <g
                        key={idx}
                        transform={`translate(${rToXRight(r)}, ${zToY(z)})`}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          setDraggingIdx(idx);
                        }}
                        onContextMenu={(e) => handleRemovePoint(idx, e)}
                        style={{ cursor: 'grab' }}
                      >
                        <circle
                          r={5.5}
                          fill={draggingIdx === idx ? '#FF4F00' : '#F7F6F2'}
                          stroke="#141413"
                          strokeWidth={1.8}
                        />
                      </g>
                    ))}
                  </svg>
                  <div className="te-caption">
                    drag nodes · double-click to insert · right-click to delete
                  </div>
                </div>
              </>
            ) : (
              <div className="te-import-block">
                <label className="te-upload-slot">
                  <Upload size={16} />
                  <span className="te-upload-title">
                    {uploadingMesh
                      ? 'Slicing 3D contours...'
                      : importedMesh
                      ? importedMesh.filename
                      : 'Upload STL, OBJ, GLB, or 3MF'}
                  </span>
                  <span className="te-mono-xs">
                    auto-normalizes & wraps pattern around shell
                  </span>
                  <input
                    type="file"
                    accept=".stl,.obj,.glb,.gltf,.ply,.3mf"
                    onChange={handleMeshInputChange}
                    hidden
                  />
                </label>
                {importedMesh && (
                  <div className="te-readout-box">
                    <span>{importedMesh.face_count.toLocaleString()} tris</span>
                    <span>{importedMesh.original_dims_mm.join('×')} mm</span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Structural Modifiers (ColiWorks polygon/twist + Resize/Rotate) */}
          <div className="te-module">
            <div className="te-module-head">
              <span>Structure & Dimensions</span>
              <span className="te-mono-note">live mm</span>
            </div>

            {shape.mode === 'parametric' && (
              <>
                <div className="te-field">
                  <span className="te-field-label">Cross-Section Polygon</span>
                  <div className="te-poly-row">
                    {POLYGON_OPTIONS.map((opt) => (
                      <button
                        key={opt.sides}
                        className={shape.polygon_sides === opt.sides ? 'active' : ''}
                        onClick={() => onChangeShape({ polygon_sides: opt.sides })}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {shape.polygon_sides >= 3 && (
                  <div className="te-slider-row">
                    <div className="te-slider-top">
                      <span>Corner Roundness</span>
                      <span className="te-val">{Math.round(shape.corner_roundness * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0.06}
                      max={0.95}
                      step={0.02}
                      value={shape.corner_roundness}
                      onChange={(e) =>
                        onChangeShape({ corner_roundness: Number(e.target.value) })
                      }
                    />
                  </div>
                )}

                <div className="te-slider-row">
                  <div className="te-slider-top">
                    <span>Helical Twist</span>
                    <span className="te-val">{shape.twist_deg}°</span>
                  </div>
                  <input
                    type="range"
                    min={-180}
                    max={180}
                    step={4}
                    value={shape.twist_deg}
                    onChange={(e) => onChangeShape({ twist_deg: Number(e.target.value) })}
                  />
                </div>
              </>
            )}

            <div className="te-slider-row">
              <div className="te-slider-top">
                <span>Height</span>
                <span className="te-val">{shape.height_mm} mm</span>
              </div>
              <input
                type="range"
                min={20}
                max={300}
                step={2}
                value={shape.height_mm}
                onChange={(e) => onChangeShape({ height_mm: Number(e.target.value) })}
              />
            </div>

            {shape.mode === 'parametric' ? (
              <div className="te-slider-row">
                <div className="te-slider-top">
                  <span>Outer Width / Diameter</span>
                  <span className="te-val">{Math.round(shape.max_radius_mm * 2)} mm</span>
                </div>
                <input
                  type="range"
                  min={24}
                  max={280}
                  step={2}
                  value={shape.max_radius_mm * 2}
                  onChange={(e) =>
                    onChangeShape({ max_radius_mm: Number(e.target.value) / 2 })
                  }
                />
              </div>
            ) : (
              <div className="te-grid-2">
                <div className="te-slider-row">
                  <div className="te-slider-top">
                    <span>XY Stretch</span>
                    <span className="te-val">
                      {(shape.imported_scale_xy ?? 1.0).toFixed(2)}×
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={2.0}
                    step={0.05}
                    value={shape.imported_scale_xy ?? 1.0}
                    onChange={(e) =>
                      onChangeShape({ imported_scale_xy: Number(e.target.value) })
                    }
                  />
                </div>

                <div className="te-slider-row">
                  <div className="te-slider-top">
                    <span>Rotate Z</span>
                    <span className="te-val">{shape.imported_rotate_z ?? 0}°</span>
                  </div>
                  <input
                    type="range"
                    min={-180}
                    max={180}
                    step={5}
                    value={shape.imported_rotate_z ?? 0}
                    onChange={(e) =>
                      onChangeShape({ imported_rotate_z: Number(e.target.value) })
                    }
                  />
                </div>
              </div>
            )}

            <div className="te-slider-row">
              <div className="te-slider-top">
                <span>Wall Thickness</span>
                <span className="te-val">{shape.wall_thickness_mm.toFixed(1)} mm</span>
              </div>
              <input
                type="range"
                min={1.4}
                max={4.0}
                step={0.2}
                value={shape.wall_thickness_mm}
                onChange={(e) =>
                  onChangeShape({ wall_thickness_mm: Number(e.target.value) })
                }
              />
            </div>

            <button
              className="te-disclosure"
              onClick={() => setShowAdvShape(!showAdvShape)}
            >
              {showAdvShape ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              <span>Oval Aspect, Floor, Hollow & Pleat Channels</span>
            </button>

            {showAdvShape && (
              <div className="te-drawer-body">
                {shape.mode === 'parametric' && (
                  <div className="te-slider-row">
                    <div className="te-slider-top">
                      <span>Oval / Swatch Aspect (X/Y)</span>
                      <span className="te-val">{shape.aspect_x.toFixed(2)}×</span>
                    </div>
                    <input
                      type="range"
                      min={1.0}
                      max={3.6}
                      step={0.1}
                      value={shape.aspect_x}
                      onChange={(e) =>
                        onChangeShape({ aspect_x: Number(e.target.value) })
                      }
                    />
                  </div>
                )}

                <label className="te-check-row">
                  <span>Hollow Interior</span>
                  <input
                    type="checkbox"
                    checked={shape.hollow}
                    onChange={(e) => onChangeShape({ hollow: e.target.checked })}
                  />
                </label>

                {shape.hollow && (
                  <div className="te-slider-row">
                    <div className="te-slider-top">
                      <span>Floor (0 = Open Shade)</span>
                      <span className="te-val">{shape.bottom_thickness_mm.toFixed(1)} mm</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={3.2}
                      step={0.2}
                      value={shape.bottom_thickness_mm}
                      onChange={(e) =>
                        onChangeShape({ bottom_thickness_mm: Number(e.target.value) })
                      }
                    />
                  </div>
                )}

                {shape.mode === 'parametric' && (
                  <>
                    <div className="te-slider-row">
                      <div className="te-slider-top">
                        <span>Pleat Seams</span>
                        <span className="te-val">
                          {shape.pleat_count === 0 ? 'None' : `${shape.pleat_count}`}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={16}
                        step={1}
                        value={shape.pleat_count}
                        onChange={(e) =>
                          onChangeShape({ pleat_count: Number(e.target.value) })
                        }
                      />
                    </div>
                    {shape.pleat_count > 0 && (
                      <div className="te-slider-row">
                        <div className="te-slider-top">
                          <span>Pleat Depth</span>
                          <span className="te-val">{shape.pleat_depth_mm.toFixed(1)} mm</span>
                        </div>
                        <input
                          type="range"
                          min={0.4}
                          max={3.0}
                          step={0.1}
                          value={shape.pleat_depth_mm}
                          onChange={(e) =>
                            onChangeShape({ pleat_depth_mm: Number(e.target.value) })
                          }
                        />
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="te-rail-scroll">
          {/* Pattern Source Switch: Image / Photo vs Procedural Relief */}
          <div className="te-module">
            <div className="te-module-head">
              <span>Pattern Source</span>
              <button
                className="te-text-btn"
                onClick={onSurpriseMe}
                title="Generate a fresh procedural shape + relief + Bambu filament combo"
              >
                <Shuffle size={11} /> surprise me
              </button>
            </div>
            <div className="te-seg te-seg-3">
              <button
                className={mapping.pattern_source === 'draft' ? 'active' : ''}
                onClick={() => onChangeMapping({ pattern_source: 'draft' })}
              >
                My Patterns
              </button>
              <button
                className={mapping.pattern_source === 'image' ? 'active' : ''}
                onClick={() => onChangeMapping({ pattern_source: 'image' })}
              >
                Photo
              </button>
              <button
                className={mapping.pattern_source === 'procedural' ? 'active' : ''}
                onClick={() => onChangeMapping({ pattern_source: 'procedural' })}
              >
                Relief
              </button>
            </div>
          </div>

          {mapping.pattern_source === 'draft' ? (
            <>
              <div className="te-module">
                <div className="te-module-head">
                  <span>Saved &amp; Weave Patterns</span>
                  <button className="te-text-btn" onClick={onOpenPatternDesigner}>
                    edit in designer →
                  </button>
                </div>
                <div className="te-artwork-list">
                  {savedPatterns.map((sp) => {
                    const isActive =
                      mapping.pattern_source === 'draft' &&
                      mapping.draft.name === sp.name;
                    return (
                      <div
                        key={sp.id}
                        className={`te-artwork-row ${isActive ? 'selected' : ''}`}
                        onClick={() => onApplySavedPatternToShape(sp)}
                      >
                        <div className="te-art-dot" />
                        <div className="te-art-text">
                          <span className="te-art-name">{sp.name}</span>
                          <span className="te-art-tag">{sp.subtitle}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="te-slider-row">
                  <div className="te-slider-top">
                    <span>Repeats Around Shape</span>
                    <span className="te-val">{mapping.draft.repeats_per_face}×</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={12}
                    step={1}
                    value={mapping.draft.repeats_per_face}
                    onChange={(e) =>
                      onChangeMapping({
                        pattern_source: 'draft',
                        draft: {
                          ...mapping.draft,
                          repeats_per_face: Number(e.target.value),
                        },
                      })
                    }
                  />
                </div>

                <div className="te-slider-row">
                  <div className="te-slider-top">
                    <span>Layers per Course</span>
                    <span className="te-val">{mapping.draft.layers_per_course}×</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={12}
                    step={1}
                    value={mapping.draft.layers_per_course}
                    onChange={(e) =>
                      onChangeMapping({
                        pattern_source: 'draft',
                        draft: {
                          ...mapping.draft,
                          layers_per_course: Number(e.target.value),
                        },
                      })
                    }
                  />
                </div>
              </div>
            </>
          ) : mapping.pattern_source === 'procedural' ? (
            <>
              {/* 9 Procedural Knit / Weave / Architectural Patterns */}
              <div className="te-module">
                <div className="te-module-head">
                  <span>Procedural Generator</span>
                  <span className="te-mono-note">no image needed</span>
                </div>

                <div className="te-proc-grid">
                  {PROCEDURAL_PATTERNS.map((pat) => {
                    const isSel = mapping.procedural.pattern_id === pat.id;
                    return (
                      <button
                        key={pat.id}
                        className={`te-key ${isSel ? 'selected' : ''}`}
                        onClick={() => selectProceduralPattern(pat.id)}
                      >
                        <span className="te-key-code">{pat.tag}</span>
                        <span className="te-key-label">{pat.name}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="te-uv-frame">
                  <canvas
                    ref={procCanvasRef}
                    width={248}
                    height={120}
                    className="te-uv-canvas"
                  />
                  <div className="te-uv-scale">
                    <span>0°</span>
                    <span>360° procedural heightmap</span>
                    <span>360°</span>
                  </div>
                </div>
              </div>

              <div className="te-module">
                <div className="te-module-head">
                  <span>Pattern Parameters</span>
                </div>

                <div className="te-slider-row">
                  <div className="te-slider-top">
                    <span>Horizontal Repeats</span>
                    <span className="te-val">{mapping.procedural.freq_u}×</span>
                  </div>
                  <input
                    type="range"
                    min={4}
                    max={64}
                    step={2}
                    value={mapping.procedural.freq_u}
                    onChange={(e) => updateProcedural({ freq_u: Number(e.target.value) })}
                  />
                </div>

                <div className="te-slider-row">
                  <div className="te-slider-top">
                    <span>Vertical Repeats</span>
                    <span className="te-val">{mapping.procedural.freq_v}×</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={48}
                    step={1}
                    value={mapping.procedural.freq_v}
                    onChange={(e) => updateProcedural({ freq_v: Number(e.target.value) })}
                  />
                </div>

                <div className="te-slider-row">
                  <div className="te-slider-top">
                    <span>Pattern Sharpness</span>
                    <span className="te-val">{mapping.procedural.sharpness.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min={0.4}
                    max={2.4}
                    step={0.05}
                    value={mapping.procedural.sharpness}
                    onChange={(e) =>
                      updateProcedural({ sharpness: Number(e.target.value) })
                    }
                  />
                </div>

                <div className="te-slider-row">
                  <div className="te-slider-top">
                    <span>Diagonal Shear / Helix</span>
                    <span className="te-val">{mapping.procedural.angle_bias.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min={-1.0}
                    max={1.0}
                    step={0.05}
                    value={mapping.procedural.angle_bias}
                    onChange={(e) =>
                      updateProcedural({ angle_bias: Number(e.target.value) })
                    }
                  />
                </div>

                <label className="te-check-row">
                  <span>Invert Ridges & Valleys</span>
                  <input
                    type="checkbox"
                    checked={mapping.invert}
                    onChange={(e) => onChangeMapping({ invert: e.target.checked })}
                  />
                </label>
              </div>
            </>
          ) : (
            <>
              {/* Persistent Artwork Library */}
              <div className="te-module">
                <div className="te-module-head">
                  <span>Artwork Library</span>
                  <label className="te-inline-upload-btn">
                    <Plus size={12} /> Upload Image
                    <input type="file" accept="image/*" onChange={handleImageUpload} hidden />
                  </label>
                </div>

                <div className="te-artwork-list">
                  {allArtworks.map((art) => {
                    const isSelected = mapping.image_name === art.name;
                    return (
                      <div
                        key={art.id}
                        className={`te-artwork-row ${isSelected ? 'selected' : ''}`}
                        onClick={() => selectArtworkItem(art)}
                      >
                        <div className="te-art-dot" />
                        <div className="te-art-text">
                          <span className="te-art-name">{art.name}</span>
                          <span className="te-art-tag">{art.tag}</span>
                        </div>
                        {art.isUserUpload && (
                          <button
                            className="te-icon-del"
                            title="Remove from saved library"
                            onClick={(e) => {
                              e.stopPropagation();
                              onRemoveUserArtwork(art.id);
                            }}
                          >
                            <Trash2 size={11} />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Unwrapped 360° Preview */}
              <div className="te-module">
                <div className="te-module-head">
                  <span>360° Surface Unwrap</span>
                  <span className="te-mono-note">{mapping.tile_u}× wrap</span>
                </div>
                <div className="te-uv-frame">
                  <canvas ref={uvCanvasRef} width={248} height={148} className="te-uv-canvas" />
                  <div className="te-uv-scale">
                    <span>0°</span>
                    <span>180°</span>
                    <span>360°</span>
                  </div>
                </div>

                <div className="te-field">
                  <span className="te-field-label">Mapping Projection</span>
                  <select
                    className="te-select"
                    value={mapping.projection}
                    onChange={(e) =>
                      onChangeMapping({ projection: e.target.value as UvProjection })
                    }
                  >
                    <option value="cylindrical">Cylindrical 360° Wrap</option>
                    <option value="conical_cap">Conical / Radial Shade</option>
                    <option value="spherical">Spherical Equirectangular</option>
                    <option value="planar">Planar Front / Back</option>
                  </select>
                </div>

                <div className="te-slider-row">
                  <div className="te-slider-top">
                    <span>Repeats Around (360°)</span>
                    <span className="te-val">{mapping.tile_u}×</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={8}
                    step={1}
                    value={mapping.tile_u}
                    onChange={(e) => onChangeMapping({ tile_u: Number(e.target.value) })}
                  />
                </div>

                <div className="te-slider-row">
                  <div className="te-slider-top">
                    <span>Vertical Scale</span>
                    <span className="te-val">{mapping.tile_v.toFixed(2)}×</span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={4.0}
                    step={0.05}
                    value={mapping.tile_v}
                    onChange={(e) => onChangeMapping({ tile_v: Number(e.target.value) })}
                  />
                </div>

                <div className="te-grid-2">
                  <div className="te-slider-row">
                    <div className="te-slider-top">
                      <span>Spin</span>
                      <span className="te-val">{Math.round(mapping.offset_u * 360)}°</span>
                    </div>
                    <input
                      type="range"
                      min={-0.5}
                      max={0.5}
                      step={0.01}
                      value={mapping.offset_u}
                      onChange={(e) => onChangeMapping({ offset_u: Number(e.target.value) })}
                    />
                  </div>

                  <div className="te-slider-row">
                    <div className="te-slider-top">
                      <span>Vertical Shift</span>
                      <span className="te-val">{mapping.offset_v.toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={-0.5}
                      max={0.5}
                      step={0.01}
                      value={mapping.offset_v}
                      onChange={(e) => onChangeMapping({ offset_v: Number(e.target.value) })}
                    />
                  </div>
                </div>

                <div className="te-mini-switches">
                  <button
                    className={mapping.flip_x ? 'active' : ''}
                    onClick={() => onChangeMapping({ flip_x: !mapping.flip_x })}
                  >
                    <FlipHorizontal size={12} /> Flip H
                  </button>
                  <button
                    className={mapping.flip_y ? 'active' : ''}
                    onClick={() => onChangeMapping({ flip_y: !mapping.flip_y })}
                  >
                    <FlipVertical size={12} /> Flip V
                  </button>
                  <button
                    className={mapping.wrap_v ? 'active' : ''}
                    onClick={() => onChangeMapping({ wrap_v: !mapping.wrap_v })}
                  >
                    Repeat V
                  </button>
                  <button
                    className={mapping.invert ? 'active' : ''}
                    onClick={() => onChangeMapping({ invert: !mapping.invert })}
                  >
                    Invert
                  </button>
                </div>

                <button
                  className="te-disclosure"
                  onClick={() => setShowAdvTone(!showAdvTone)}
                >
                  {showAdvTone ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                  <span>Tone, Rotation & Pixel Stitch Grid</span>
                </button>

                {showAdvTone && (
                  <div className="te-drawer-body">
                    <div className="te-slider-row">
                      <div className="te-slider-top">
                        <span>Rotation</span>
                        <span className="te-val">{mapping.rotation_deg}°</span>
                      </div>
                      <input
                        type="range"
                        min={-180}
                        max={180}
                        step={5}
                        value={mapping.rotation_deg}
                        onChange={(e) =>
                          onChangeMapping({ rotation_deg: Number(e.target.value) })
                        }
                      />
                    </div>

                    <div className="te-slider-row">
                      <div className="te-slider-top">
                        <span>Stitch Pixel Grid</span>
                        <span className="te-val">
                          {mapping.pixelate_grid === 0
                            ? 'Smooth'
                            : `${mapping.pixelate_grid} cols`}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={144}
                        step={8}
                        value={mapping.pixelate_grid}
                        onChange={(e) =>
                          onChangeMapping({ pixelate_grid: Number(e.target.value) })
                        }
                      />
                    </div>

                    <div className="te-grid-2">
                      <div className="te-slider-row">
                        <div className="te-slider-top">
                          <span>Contrast</span>
                          <span className="te-val">{mapping.contrast.toFixed(2)}</span>
                        </div>
                        <input
                          type="range"
                          min={0.5}
                          max={2.2}
                          step={0.05}
                          value={mapping.contrast}
                          onChange={(e) =>
                            onChangeMapping({ contrast: Number(e.target.value) })
                          }
                        />
                      </div>
                      <div className="te-slider-row">
                        <div className="te-slider-top">
                          <span>Gamma</span>
                          <span className="te-val">{mapping.gamma.toFixed(2)}</span>
                        </div>
                        <input
                          type="range"
                          min={0.5}
                          max={2.0}
                          step={0.05}
                          value={mapping.gamma}
                          onChange={(e) => onChangeMapping({ gamma: Number(e.target.value) })}
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </aside>
  );
};
