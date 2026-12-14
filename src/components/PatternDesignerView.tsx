import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Box,
  Check,
  Download,
  ExternalLink,
  Loader2,
  Plus,
  Redo2,
  Save,
  Search,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import {
  ALL_BAMBU_FILAMENTS,
  BAMBU_PLA_BASIC_CATALOG,
  BAMBU_PLA_MATTE_CATALOG,
  BambuFilamentOption,
  BambuFilamentSeries,
  ExportResult,
  FilamentSlot,
  HalftoneStyle,
  ImportedMeshData,
  OpticalMode,
  ParametricPreset,
  PRESET_PROFILES,
  RepeatDraftConfig,
  StudioConfig,
} from '../types';
import { HalftoneViewport3D } from './HalftoneViewport3D';
import { PreviewBuildStats, PreviewImageBuffer } from '../engine/clientPreviewEngine';

interface Props {
  config: StudioConfig;
  importedMesh: ImportedMeshData | null;
  exporting: 'none' | 'download' | 'open_bambu';
  lastResult: ExportResult | null;
  exportError: string | null;
  onBackToLibrary: () => void;
  onApplyToShapeStudio: () => void;
  onOpenSwatchBench: () => void;
  onUpdateConfig: (updater: (prev: StudioConfig) => StudioConfig) => void;
  onSavePattern: (asCopy?: boolean) => void;
  onExportDownload: () => void;
  onOpenInBambuStudio: () => void;
  onImageBufferReady: (buf: PreviewImageBuffer) => void;
  onStatsUpdate: (stats: PreviewBuildStats) => void;
}

const FORM_OPTIONS: {
  id: ParametricPreset;
  label: string;
  polygon_sides: number;
  corner_roundness: number;
  aspect_x: number;
  defaultH: number;
  defaultR: number;
}[] = [
  { id: 'test_cube', label: 'Cube', polygon_sides: 4, corner_roundness: 0.08, aspect_x: 1.0, defaultH: 18, defaultR: 34 },
  { id: 'flat_swatch', label: 'Tile', polygon_sides: 4, corner_roundness: 0.06, aspect_x: 3.4, defaultH: 16, defaultR: 24 },
  { id: 'cylinder', label: 'Cylinder', polygon_sides: 0, corner_roundness: 0.18, aspect_x: 1.0, defaultH: 96, defaultR: 34 },
  { id: 'hourglass', label: 'Waisted drum', polygon_sides: 0, corner_roundness: 0.18, aspect_x: 1.0, defaultH: 92, defaultR: 36 },
  { id: 'folk_vase', label: 'Urn vase', polygon_sides: 0, corner_roundness: 0.18, aspect_x: 1.0, defaultH: 128, defaultR: 40 },
  { id: 'hex_vessel', label: 'Hex vessel', polygon_sides: 6, corner_roundness: 0.22, aspect_x: 1.0, defaultH: 112, defaultR: 42 },
  { id: 'bowl', label: 'Open bowl', polygon_sides: 0, corner_roundness: 0.18, aspect_x: 1.0, defaultH: 64, defaultR: 54 },
  { id: 'mushroom_shade', label: 'Lamp shade', polygon_sides: 0, corner_roundness: 0.18, aspect_x: 1.0, defaultH: 64, defaultR: 68 },
];

type BrushMode = 'cell' | 'row' | 'col' | 'fill';

const DEFAULT_EXTRA_BAMBU: Omit<FilamentSlot, 'slot'>[] = [
  { name: 'Sakura Pink', series: 'Bambu PLA Matte', hex: '#E8AFCF' },
  { name: 'Purple', series: 'Bambu PLA Basic', hex: '#5E43B7' },
  { name: 'Ivory White', series: 'Bambu PLA Matte', hex: '#FFFFFF' },
  { name: 'Charcoal', series: 'Bambu PLA Matte', hex: '#000000' },
];

export const PatternDesignerView: React.FC<Props> = ({
  config,
  importedMesh,
  exporting,
  lastResult,
  exportError,
  onBackToLibrary,
  onApplyToShapeStudio,
  onOpenSwatchBench,
  onUpdateConfig,
  onSavePattern,
  onExportDownload,
  onOpenInBambuStudio,
  onImageBufferReady,
  onStatsUpdate,
}) => {
  const [brushSlot, setBrushSlot] = useState<number>(0);
  const [brushMode, setBrushMode] = useState<BrushMode>('cell');
  const [heightUnit, setHeightUnit] = useState<'layers' | 'mm'>('layers');
  const [magnify, setMagnify] = useState<boolean>(false);
  const [isPainting, setIsPainting] = useState<boolean>(false);
  const [hoverInfo, setHoverInfo] = useState<{ course: number; col: number } | null>(null);
  const [undoStack, setUndoStack] = useState<number[][][]>([]);
  const [redoStack, setRedoStack] = useState<number[][][]>([]);
  const [editingSlotIdx, setEditingSlotIdx] = useState<number | null>(null);
  const [filamentSearch, setFilamentSearch] = useState<string>('');
  const [catalogSeries, setCatalogSeries] = useState<'all' | BambuFilamentSeries>('all');
  const [justSaved, setJustSaved] = useState<boolean>(false);

  const opticalPreviewRef = useRef<HTMLCanvasElement | null>(null);

  const draft = config.mapping.draft;
  const filaments = config.ams.filaments;
  const safeBrushSlot = Math.min(brushSlot, Math.max(0, filaments.length - 1));

  useEffect(() => {
    const up = () => setIsPainting(false);
    window.addEventListener('pointerup', up);
    return () => window.removeEventListener('pointerup', up);
  }, []);

  // Render live Optical Layered Check crossing-lines swatch preview (matching Video 4 bottom-left!)
  useEffect(() => {
    if (draft.optical_mode !== 'layered_check') return;
    const canvas = opticalPreviewRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = canvas.width;
    const H = canvas.height;
    const cGround = filaments[0]?.hex || '#A3D8E1';
    const cCol = filaments[1]?.hex || '#F7D959';
    const cBand = filaments[2]?.hex || '#FFFFFF';

    // Bottom half: Ground | Column
    ctx.fillStyle = cGround;
    ctx.fillRect(0, H * 0.5, W * 0.5, H * 0.5);
    ctx.fillStyle = cCol;
    ctx.fillRect(W * 0.5, H * 0.5, W * 0.5, H * 0.5);

    // Top half: Band on left, Band + Optical alternating Column lines on right
    ctx.fillStyle = cBand;
    ctx.fillRect(0, 0, W, H * 0.5);
    const totalBand = draft.edge_layers * 2 + draft.crossing_lines;
    const edgeFrac = draft.edge_layers / Math.max(1, totalBand);
    const yStart = H * 0.5 * edgeFrac;
    const yEnd = H * 0.5 * (1 - edgeFrac);
    const lines = Math.max(4, Math.min(28, Math.round(draft.crossing_lines / 2)));
    const step = (yEnd - yStart) / lines;
    ctx.fillStyle = cCol;
    for (let i = 0; i < lines; i++) {
      ctx.fillRect(W * 0.5, yStart + i * step, W * 0.5, Math.max(1, step * 0.48));
    }
  }, [draft.optical_mode, draft.edge_layers, draft.crossing_lines, filaments]);

  const updateDraft = (patch: Partial<RepeatDraftConfig>, pushUndo = false) => {
    if (pushUndo) {
      setUndoStack((prev) => [...prev.slice(-24), draft.cells.map((r) => [...r])]);
      setRedoStack([]);
    }
    onUpdateConfig((prev) => ({
      ...prev,
      mapping: {
        ...prev.mapping,
        pattern_source: 'draft',
        draft: { ...prev.mapping.draft, ...patch },
      },
    }));
  };

  const resizeDraftGrid = (nextCols: number, nextCourses: number) => {
    const c = Math.max(2, Math.min(20, nextCols));
    const r = Math.max(2, Math.min(20, nextCourses));
    const nextCells: number[][] = [];
    for (let ri = 0; ri < r; ri++) {
      const srcRow = draft.cells[Math.min(ri, draft.cells.length - 1)] || [0];
      const newRow: number[] = [];
      for (let ci = 0; ci < c; ci++) {
        newRow.push(srcRow[ci % srcRow.length] ?? 0);
      }
      nextCells.push(newRow);
    }
    updateDraft({ columns: c, courses: r, cells: nextCells }, true);
  };

  const paintCell = (courseIdx: number, colIdx: number, isStartOfStroke: boolean) => {
    const nextCells = draft.cells.map((r) => [...r]);
    if (!nextCells[courseIdx]) return;

    if (brushMode === 'cell') {
      if (nextCells[courseIdx][colIdx] === safeBrushSlot) return;
      nextCells[courseIdx][colIdx] = safeBrushSlot;
    } else if (brushMode === 'row') {
      for (let c = 0; c < draft.columns; c++) nextCells[courseIdx][c] = safeBrushSlot;
    } else if (brushMode === 'col') {
      for (let r = 0; r < draft.courses; r++) nextCells[r][colIdx] = safeBrushSlot;
    } else if (brushMode === 'fill') {
      const target = nextCells[courseIdx][colIdx];
      if (target === safeBrushSlot) return;
      const stack: [number, number][] = [[courseIdx, colIdx]];
      const visited = new Set<string>();
      while (stack.length > 0) {
        const [rr, cc] = stack.pop()!;
        const key = `${rr}_${cc}`;
        if (visited.has(key)) continue;
        if (rr < 0 || rr >= draft.courses || cc < 0 || cc >= draft.columns) continue;
        if (nextCells[rr][cc] !== target) continue;
        visited.add(key);
        nextCells[rr][cc] = safeBrushSlot;
        stack.push([rr + 1, cc], [rr - 1, cc], [rr, cc + 1], [rr, cc - 1]);
      }
    }
    updateDraft({ cells: nextCells }, isStartOfStroke);
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const prevCells = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((s) => [...s, draft.cells.map((r) => [...r])]);
    updateDraft(
      {
        columns: prevCells[0]?.length || draft.columns,
        courses: prevCells.length,
        cells: prevCells,
      },
      false
    );
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const nextCells = redoStack[redoStack.length - 1];
    setRedoStack((s) => s.slice(0, -1));
    setUndoStack((s) => [...s, draft.cells.map((r) => [...r])]);
    updateDraft(
      {
        columns: nextCells[0]?.length || draft.columns,
        courses: nextCells.length,
        cells: nextCells,
      },
      false
    );
  };

  const handleSelectForm = (preset: ParametricPreset) => {
    const opt = FORM_OPTIONS.find((f) => f.id === preset);
    if (!opt) return;
    onUpdateConfig((prev) => ({
      ...prev,
      shape: {
        ...prev.shape,
        mode: 'parametric',
        preset,
        polygon_sides: opt.polygon_sides,
        corner_roundness: opt.corner_roundness,
        aspect_x: opt.aspect_x,
        height_mm: opt.defaultH,
        max_radius_mm: opt.defaultR,
        bottom_thickness_mm: preset === 'mushroom_shade' ? 0 : 1.4,
        profile_points: PRESET_PROFILES[preset].map((p) => [...p] as [number, number]),
      },
    }));
  };

  const handleAddFilament = () => {
    if (filaments.length >= 4) return;
    const idx = filaments.length;
    const fb = DEFAULT_EXTRA_BAMBU[idx % DEFAULT_EXTRA_BAMBU.length];
    onUpdateConfig((prev) => ({
      ...prev,
      ams: {
        palette_mode: prev.ams.filaments.length + 1 === 2 ? 'duotone' : 'custom',
        filaments: [
          ...prev.ams.filaments,
          { slot: idx + 1, name: fb.name, series: fb.series, hex: fb.hex },
        ],
      },
    }));
    setBrushSlot(idx);
    setEditingSlotIdx(idx);
  };

  const handleRemoveFilament = (idx: number, e: React.MouseEvent) => {
    e.stopPropagation();
    if (filaments.length <= 1) return;
    onUpdateConfig((prev) => {
      const next = prev.ams.filaments
        .filter((_, i) => i !== idx)
        .map((f, i) => ({ ...f, slot: i + 1 }));
      return {
        ...prev,
        ams: {
          palette_mode:
            next.length === 1 ? 'monochrome' : next.length === 2 ? 'duotone' : 'custom',
          filaments: next,
        },
      };
    });
    setBrushSlot((p) => Math.max(0, Math.min(p, filaments.length - 2)));
    if (editingSlotIdx === idx) setEditingSlotIdx(null);
  };

  const assignFilament = (slotIdx: number, opt: BambuFilamentOption) => {
    onUpdateConfig((prev) => ({
      ...prev,
      ams: {
        ...prev.ams,
        filaments: prev.ams.filaments.map((f, i) =>
          i === slotIdx ? { ...f, name: opt.name, series: opt.series, hex: opt.hex } : f
        ),
      },
    }));
  };

  const filteredBambuCatalog = useMemo(() => {
    const base =
      catalogSeries === 'Bambu PLA Matte'
        ? BAMBU_PLA_MATTE_CATALOG
        : catalogSeries === 'Bambu PLA Basic'
        ? BAMBU_PLA_BASIC_CATALOG
        : ALL_BAMBU_FILAMENTS;
    const q = filamentSearch.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (f) =>
        f.name.toLowerCase().includes(q) ||
        f.series.toLowerCase().includes(q) ||
        f.hex.toLowerCase().includes(q)
    );
  }, [catalogSeries, filamentSearch]);

  const layerH = config.printer.layer_height_mm;
  const totalLayers = Math.max(8, Math.round(config.shape.height_mm / layerH));
  const widthMm = Math.round(
    config.shape.polygon_sides === 4
      ? config.shape.max_radius_mm * 2 * 0.74
      : config.shape.max_radius_mm * 2
  );
  const depthMm = Math.round(widthMm / Math.max(0.3, config.shape.aspect_x || 1.0));
  const repeatHeightMm = (draft.courses * draft.layers_per_course * layerH).toFixed(1);

  const handleWidthChange = (newW: number) => {
    const clamped = Math.max(16, Math.min(260, newW));
    const factor = config.shape.polygon_sides === 4 ? 0.74 : 1.0;
    onUpdateConfig((prev) => ({
      ...prev,
      shape: { ...prev.shape, max_radius_mm: Number((clamped / (2 * factor)).toFixed(1)) },
    }));
  };

  const handleDepthChange = (newD: number) => {
    const clamped = Math.max(4, Math.min(260, newD));
    const nextAspect = Math.max(0.35, Math.min(4.0, widthMm / clamped));
    onUpdateConfig((prev) => ({
      ...prev,
      shape: { ...prev.shape, aspect_x: Number(nextAspect.toFixed(2)) },
    }));
  };

  const handleHeightChange = (val: number) => {
    const nextMm =
      heightUnit === 'layers'
        ? Math.max(6, Math.min(300, Math.round(val * layerH * 10) / 10))
        : Math.max(6, Math.min(300, val));
    onUpdateConfig((prev) => ({
      ...prev,
      shape: { ...prev.shape, height_mm: nextMm },
    }));
  };

  const colLetter = (c: number) => String.fromCharCode(65 + (c % 26));

  return (
    <div className="smoz-designer-page">
      {/* Top Bar matching Lab Studio Pattern Designer */}
      <div className="smoz-designer-topbar">
        <div className="smoz-designer-title-group">
          <button className="smoz-back-link" onClick={onBackToLibrary}>
            <ArrowLeft size={13} /> Surface library
          </button>
          <input
            className="smoz-title-input"
            value={draft.name}
            onChange={(e) => updateDraft({ name: e.target.value })}
            aria-label="Pattern name"
          />
        </div>

        <div className="smoz-head-actions">
          <button
            className="smoz-btn smoz-btn-ghost"
            onClick={() => {
              onSavePattern(true);
              setJustSaved(true);
              setTimeout(() => setJustSaved(false), 1500);
            }}
          >
            Save a copy
          </button>
          <button
            className="smoz-btn"
            disabled={exporting !== 'none'}
            onClick={onExportDownload}
          >
            {exporting === 'download' ? (
              <Loader2 size={13} className="te-spin" />
            ) : (
              <Download size={13} />
            )}
            <span>Export 3MF</span>
          </button>
          <button
            className="smoz-btn"
            disabled={exporting !== 'none'}
            onClick={onOpenInBambuStudio}
          >
            {exporting === 'open_bambu' ? (
              <Loader2 size={13} className="te-spin" />
            ) : (
              <ExternalLink size={13} />
            )}
            <span>Send to Bambu</span>
          </button>
          <button
            className="smoz-btn"
            onClick={() => {
              onSavePattern(false);
              setJustSaved(true);
            }}
          >
            <Save size={13} />
            <span>{justSaved ? 'Saved' : 'Save pattern'}</span>
          </button>
          <button
            className="smoz-btn smoz-btn-black"
            onClick={() => {
              onSavePattern(false);
              onApplyToShapeStudio();
            }}
            title="Save this pattern and wrap it onto any custom vase, lamp, or imported 3D shape"
          >
            <span>Apply to 3D shape</span>
            <ArrowRight size={13} />
          </button>
        </div>
      </div>

      {justSaved && (
        <div className="smoz-saved-toast">
          <span>
            <Check size={13} /> Saved <strong>{draft.name || 'pattern'}</strong> to your library.
            What next?
          </span>
          <div className="smoz-toast-actions">
            <button className="smoz-btn smoz-btn-black smoz-btn-sm" onClick={onApplyToShapeStudio}>
              Apply to custom 3D shape <ArrowRight size={12} />
            </button>
            <button className="smoz-btn smoz-btn-sm" onClick={onOpenSwatchBench}>
              <Box size={12} /> Print test cube
            </button>
            <button className="smoz-icon-btn" onClick={() => setJustSaved(false)}>
              <X size={13} />
            </button>
          </div>
        </div>
      )}

      {exportError && <div className="te-alert-error smoz-banner">{exportError}</div>}
      {lastResult && (
        <div className="smoz-result-banner">
          <span>
            <strong>
              {lastResult.launched_bambu_studio ? 'Opened in Bambu Studio' : '3MF Compiled'}
            </strong>{' '}
            · {lastResult.filename} ({lastResult.stats.filament_parts} spools ·{' '}
            {lastResult.stats.layer_count} layers · {lastResult.elapsed_sec}s)
          </span>
          <a href={lastResult.download_url} download={lastResult.filename}>
            Download .3MF
          </a>
        </div>
      )}

      {/* Main 2-Column Split: Form Preview (Left) + Repeat Draft & Palette (Right) */}
      <div className="smoz-designer-grid">
        {/* LEFT: Form Preview + Exact Physical Controls */}
        <div className="smoz-col-left">
          <div className="smoz-panel-row">
            <h2 className="smoz-h2">Form preview</h2>
            <div className="smoz-inline-controls">
              <div className="smoz-mini-seg">
                {(
                  [
                    ['layer_weave', 'Smooth'],
                    ['beaded_dots', 'Beads'],
                    ['knit_beads', 'Knit+Bead'],
                  ] as [HalftoneStyle, string][]
                ).map(([st, lbl]) => (
                  <button
                    key={st}
                    className={config.halftone.style === st ? 'active' : ''}
                    onClick={() =>
                      onUpdateConfig((prev) => ({
                        ...prev,
                        halftone: { ...prev.halftone, style: st },
                      }))
                    }
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              <select
                className="smoz-select smoz-select-compact"
                value={config.shape.preset}
                onChange={(e) => handleSelectForm(e.target.value as ParametricPreset)}
              >
                {FORM_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="smoz-viewport-box">
            <HalftoneViewport3D
              config={config}
              importedMesh={importedMesh}
              compact={true}
              onImageBufferReady={onImageBufferReady}
              onStatsUpdate={onStatsUpdate}
            />
          </div>

          <div className="smoz-dim-readout">
            <span>Drag to orbit</span>
            <span>
              {widthMm} × {depthMm} × {config.shape.height_mm} mm
            </span>
            <span>
              {draft.optical_mode === 'layered_check'
                ? `${draft.crossing_lines} crossing lines`
                : `${repeatHeightMm} mm repeat`}
            </span>
          </div>

          {/* Width / Depth / Height (layers or mm) */}
          <div className="smoz-dim-inputs">
            <label className="smoz-input-field">
              <span>Width (mm)</span>
              <input
                type="number"
                min={16}
                max={260}
                value={widthMm}
                onChange={(e) => handleWidthChange(Number(e.target.value))}
              />
            </label>
            <label className="smoz-input-field">
              <span>Depth (mm)</span>
              <input
                type="number"
                min={4}
                max={260}
                value={depthMm}
                onChange={(e) => handleDepthChange(Number(e.target.value))}
              />
            </label>
            <div className="smoz-input-field smoz-height-combo">
              <span>Height</span>
              <div className="smoz-combo-box">
                <input
                  type="number"
                  min={heightUnit === 'layers' ? 20 : 6}
                  max={heightUnit === 'layers' ? 1800 : 300}
                  value={heightUnit === 'layers' ? totalLayers : Math.round(config.shape.height_mm)}
                  onChange={(e) => handleHeightChange(Number(e.target.value))}
                />
                <select
                  value={heightUnit}
                  onChange={(e) => setHeightUnit(e.target.value as 'layers' | 'mm')}
                >
                  <option value="layers">layers</option>
                  <option value="mm">mm</option>
                </select>
              </div>
            </div>
          </div>

          {/* Repeats per face & Layers per course */}
          <div className="smoz-sliders-block">
            <div className="smoz-slider-line">
              <span className="smoz-slider-label">Repeats per face</span>
              <input
                type="range"
                min={1}
                max={12}
                step={1}
                value={draft.repeats_per_face}
                onChange={(e) => updateDraft({ repeats_per_face: Number(e.target.value) })}
              />
              <span className="smoz-slider-num">{draft.repeats_per_face}×</span>
            </div>

            {draft.optical_mode === 'grid' && (
              <div className="smoz-slider-line">
                <span className="smoz-slider-label">Layers per course</span>
                <input
                  type="range"
                  min={1}
                  max={12}
                  step={1}
                  value={draft.layers_per_course}
                  onChange={(e) => updateDraft({ layers_per_course: Number(e.target.value) })}
                />
                <span className="smoz-slider-num">{draft.layers_per_course}×</span>
              </div>
            )}
          </div>

          {/* Auto-Generated Print Recipe Card (from Video 4) */}
          <div className="smoz-recipe-card">
            <div className="smoz-recipe-head">Print recipe</div>
            <div className="smoz-recipe-grid">
              <span>Texture</span>
              <strong>
                {draft.optical_mode === 'layered_check'
                  ? 'Layered check (optical)'
                  : draft.optical_mode === 'optical_fade'
                  ? 'Optical fade'
                  : `${draft.name} (${draft.columns}×${draft.courses})`}
              </strong>
              <span>Layer height</span>
              <strong>{layerH.toFixed(2)} mm · {totalLayers} layers</strong>
              <span>Surface relief</span>
              <strong>
                {config.halftone.style === 'layer_weave'
                  ? `${config.halftone.relief_depth_mm.toFixed(2)} mm concentric`
                  : `${config.halftone.relief_depth_mm.toFixed(2)} mm ${config.halftone.style.replace('_', ' ')}`}
              </strong>
              <span>Bambu AMS spools</span>
              <strong>{filaments.map((f) => f.name).join(' · ')}</strong>
            </div>
          </div>
        </div>

        {/* RIGHT: Interactive Repeat Draft Loom / Optical Editor + Bambu Filament Palette */}
        <div className="smoz-col-right">
          {/* Draft Mode Switch */}
          <div className="smoz-panel-row">
            <h2 className="smoz-h2">
              {draft.optical_mode === 'grid'
                ? 'Repeat draft'
                : draft.optical_mode === 'layered_check'
                ? 'Optical layered check'
                : 'Optical layer fade'}
            </h2>
            <div className="smoz-inline-controls">
              {draft.optical_mode === 'grid' && (
                <>
                  <button
                    className="smoz-text-action"
                    disabled={undoStack.length === 0}
                    onClick={handleUndo}
                  >
                    <Undo2 size={12} /> Undo
                  </button>
                  <button
                    className="smoz-text-action"
                    disabled={redoStack.length === 0}
                    onClick={handleRedo}
                  >
                    <Redo2 size={12} /> Redo
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Mode Tabs: Weave Grid | Layered Check | Optical Fade */}
          <div className="smoz-mode-tabs">
            {(
              [
                ['grid', 'Weave grid'],
                ['layered_check', 'Layered check'],
                ['optical_fade', 'Optical fade'],
              ] as [OpticalMode, string][]
            ).map(([m, label]) => (
              <button
                key={m}
                className={draft.optical_mode === m ? 'active' : ''}
                onClick={() => updateDraft({ optical_mode: m })}
              >
                {label}
              </button>
            ))}
          </div>

          {draft.optical_mode === 'grid' ? (
            <>
              {/* Columns / Courses / Brush steppers */}
              <div className="smoz-draft-controls">
                <label className="smoz-input-field">
                  <span>Columns</span>
                  <input
                    type="number"
                    min={2}
                    max={20}
                    value={draft.columns}
                    onChange={(e) => resizeDraftGrid(Number(e.target.value), draft.courses)}
                  />
                </label>
                <label className="smoz-input-field">
                  <span>Courses</span>
                  <input
                    type="number"
                    min={2}
                    max={20}
                    value={draft.courses}
                    onChange={(e) => resizeDraftGrid(draft.columns, Number(e.target.value))}
                  />
                </label>
                <label className="smoz-input-field">
                  <span>Brush</span>
                  <select
                    value={brushMode}
                    onChange={(e) => setBrushMode(e.target.value as BrushMode)}
                  >
                    <option value="cell">Cell</option>
                    <option value="row">Course row</option>
                    <option value="col">Column</option>
                    <option value="fill">Flood fill</option>
                  </select>
                </label>
              </div>

              <div className="smoz-draft-subbar">
                <span>Drag to paint</span>
                <button
                  className="smoz-underline-btn"
                  onClick={() => setMagnify(!magnify)}
                >
                  {magnify ? 'Standard view' : 'Magnify courses'}
                </button>
              </div>

              {/* Interactive Paintable Repeat Draft Grid (Course N at top -> Course 1 at bottom) */}
              <div className={`smoz-loom-wrap ${magnify ? 'magnified' : ''}`}>
                <div className="smoz-loom-body">
                  {/* Course Numbers Left Axis */}
                  <div
                    className="smoz-loom-yaxis"
                    style={{
                      gridTemplateRows: `repeat(${draft.courses}, 1fr)`,
                    }}
                  >
                    {Array.from({ length: draft.courses }, (_, i) => {
                      const courseNum = draft.courses - i;
                      return <span key={courseNum}>{courseNum}</span>;
                    })}
                  </div>

                  {/* Paintable Cell Matrix */}
                  <div
                    className="smoz-loom-grid"
                    style={{
                      gridTemplateColumns: `repeat(${draft.columns}, 1fr)`,
                      gridTemplateRows: `repeat(${draft.courses}, 1fr)`,
                    }}
                    onMouseLeave={() => setHoverInfo(null)}
                  >
                    {Array.from({ length: draft.courses }, (_, visualRow) => {
                      const courseIdx = draft.courses - 1 - visualRow;
                      const rowCells = draft.cells[courseIdx] || [];
                      return Array.from({ length: draft.columns }, (_, colIdx) => {
                        const slot = (rowCells[colIdx] ?? 0) % Math.max(1, filaments.length);
                        const hex = filaments[slot]?.hex || '#FFFFFF';
                        const isHovered =
                          hoverInfo?.course === courseIdx && hoverInfo?.col === colIdx;
                        return (
                          <div
                            key={`${courseIdx}_${colIdx}`}
                            className={`smoz-loom-cell ${isHovered ? 'hovered' : ''}`}
                            style={{ backgroundColor: hex }}
                            onPointerDown={(e) => {
                              e.preventDefault();
                              setIsPainting(true);
                              paintCell(courseIdx, colIdx, true);
                            }}
                            onPointerEnter={() => {
                              setHoverInfo({ course: courseIdx, col: colIdx });
                              if (isPainting) paintCell(courseIdx, colIdx, false);
                            }}
                          />
                        );
                      });
                    })}
                  </div>
                </div>

                {/* Column Letters Bottom Axis */}
                <div className="smoz-loom-xaxis-row">
                  <span className="smoz-loom-corner" />
                  <div
                    className="smoz-loom-xaxis"
                    style={{
                      gridTemplateColumns: `repeat(${draft.columns}, 1fr)`,
                    }}
                  >
                    {Array.from({ length: draft.columns }, (_, c) => (
                      <span key={c}>{colLetter(c)}</span>
                    ))}
                  </div>
                </div>

                <div className="smoz-loom-footer">
                  <span>
                    {hoverInfo
                      ? `Course ${hoverInfo.course + 1} · ${colLetter(hoverInfo.col)} · ${
                          filaments[
                            (draft.cells[hoverInfo.course]?.[hoverInfo.col] ?? 0) %
                              Math.max(1, filaments.length)
                          ]?.name || 'Spool'
                        }`
                      : `Course 1 · A · ${filaments[0]?.name || 'Spool 1'}`}
                  </span>
                  <span>↑ print direction</span>
                </div>
              </div>
            </>
          ) : draft.optical_mode === 'layered_check' ? (
            <div className="smoz-optical-panel">
              <div className="smoz-optical-preview-box">
                <canvas
                  ref={opticalPreviewRef}
                  width={120}
                  height={92}
                  className="smoz-optical-canvas"
                />
                <div className="smoz-optical-info">
                  <strong>Print layers</strong>
                  <span>
                    {draft.crossing_lines} crossing lines · {draft.edge_layers} layers per edge (
                    {(draft.edge_layers * layerH).toFixed(2)} mm) · {layerH.toFixed(2)} mm per line
                  </span>
                  <span className="smoz-optical-hint">
                    Slot 1 = Ground · Slot 2 = Column · Slot 3 = Band
                  </span>
                </div>
              </div>

              <div className="smoz-sliders-block">
                <div className="smoz-slider-line">
                  <span className="smoz-slider-label">Layers per edge</span>
                  <input
                    type="range"
                    min={2}
                    max={14}
                    step={1}
                    value={draft.edge_layers}
                    onChange={(e) => updateDraft({ edge_layers: Number(e.target.value) })}
                  />
                  <span className="smoz-slider-num">{draft.edge_layers} layers</span>
                </div>

                <div className="smoz-slider-line">
                  <span className="smoz-slider-label">Crossing lines</span>
                  <input
                    type="range"
                    min={8}
                    max={48}
                    step={1}
                    value={draft.crossing_lines}
                    onChange={(e) => updateDraft({ crossing_lines: Number(e.target.value) })}
                  />
                  <span className="smoz-slider-num">{draft.crossing_lines} layers</span>
                </div>
              </div>
            </div>
          ) : (
            <div className="smoz-optical-panel">
              <p className="smoz-body-note">
                <strong>Optical fade</strong> interleaves single {layerH.toFixed(2)} mm printed
                layers between Slot 1 (<strong>{filaments[0]?.name}</strong>) and Slot 2 (
                <strong>{filaments[1]?.name || 'Add 2nd spool'}</strong>) using an ordered
                dithering wave along the Z print axis. Adjust <em>Repeats per face</em> to control
                wave count.
              </p>
            </div>
          )}

          {/* Filament Palette (1–4 Official Bambu Lab AMS Spools) */}
          <div className="smoz-palette-section">
            <div className="smoz-panel-row">
              <h3 className="smoz-h3">Filament palette</h3>
              {filaments.length < 4 && (
                <button className="smoz-text-action" onClick={handleAddFilament}>
                  <Plus size={12} /> Add filament
                </button>
              )}
            </div>

            <div className="smoz-palette-chips">
              {filaments.map((fil, idx) => {
                const isBrush = idx === safeBrushSlot;
                const roleLabel =
                  draft.optical_mode === 'layered_check'
                    ? idx === 0
                      ? 'Ground'
                      : idx === 1
                      ? 'Column'
                      : idx === 2
                      ? 'Band'
                      : `A${idx + 1}`
                    : `A${fil.slot}`;
                return (
                  <div
                    key={idx}
                    className={`smoz-fil-chip ${isBrush ? 'active' : ''}`}
                    onClick={() => setBrushSlot(idx)}
                  >
                    <span
                      className="smoz-fil-swatch"
                      style={{ backgroundColor: fil.hex }}
                    />
                    <div className="smoz-fil-chip-text">
                      <strong>{fil.name}</strong>
                      <span>
                        {roleLabel} · {fil.series === 'Bambu PLA Matte' ? 'Matte' : 'Basic'}
                      </span>
                    </div>
                    <button
                      className="smoz-chip-edit"
                      title="Change Bambu filament color"
                      onClick={(e) => {
                        e.stopPropagation();
                        setBrushSlot(idx);
                        setEditingSlotIdx(editingSlotIdx === idx ? null : idx);
                      }}
                    >
                      Edit
                    </button>
                    {filaments.length > 1 && (
                      <button
                        className="smoz-chip-del"
                        title="Remove filament"
                        onClick={(e) => handleRemoveFilament(idx, e)}
                      >
                        <Trash2 size={11} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Inline Searchable Official Bambu Filament Picker (inspired by Lab Studio Edit Colors) */}
            {editingSlotIdx !== null && filaments[editingSlotIdx] && (
              <div className="smoz-filament-drawer">
                <div className="smoz-drawer-head">
                  <strong>
                    Select Bambu filament for Slot A{editingSlotIdx + 1} (
                    {filaments[editingSlotIdx].name})
                  </strong>
                  <button
                    className="smoz-icon-btn"
                    onClick={() => setEditingSlotIdx(null)}
                  >
                    <X size={14} />
                  </button>
                </div>

                <div className="smoz-search-row">
                  <div className="smoz-search-input">
                    <Search size={13} />
                    <input
                      type="text"
                      placeholder="Search official Bambu PLA filaments..."
                      value={filamentSearch}
                      onChange={(e) => setFilamentSearch(e.target.value)}
                    />
                  </div>
                  <select
                    className="smoz-select smoz-select-compact"
                    value={catalogSeries}
                    onChange={(e) =>
                      setCatalogSeries(e.target.value as 'all' | BambuFilamentSeries)
                    }
                  >
                    <option value="all">All (55)</option>
                    <option value="Bambu PLA Matte">PLA Matte (25)</option>
                    <option value="Bambu PLA Basic">PLA Basic (30)</option>
                  </select>
                </div>

                <div className="smoz-bambu-cards-grid">
                  {filteredBambuCatalog.map((opt) => {
                    const isSelected =
                      filaments[editingSlotIdx].name === opt.name &&
                      filaments[editingSlotIdx].series === opt.series;
                    return (
                      <button
                        key={opt.id}
                        className={`smoz-bambu-card ${isSelected ? 'selected' : ''}`}
                        onClick={() => assignFilament(editingSlotIdx, opt)}
                      >
                        <span
                          className="smoz-bambu-bar"
                          style={{ backgroundColor: opt.hex }}
                        >
                          {isSelected && (
                            <Check
                              size={11}
                              color={
                                ['#FFFFFF', '#F7E6DE', '#F4EE2A', '#F7D959', '#E8DBB7'].includes(
                                  opt.hex
                                )
                                  ? '#111'
                                  : '#fff'
                              }
                            />
                          )}
                        </span>
                        <span className="smoz-bambu-name">{opt.name}</span>
                        <span className="smoz-bambu-series">
                          {opt.series === 'Bambu PLA Matte' ? 'Bambu · Matte' : 'Bambu · Basic'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Print Layer & Starting Course Row */}
            <div className="smoz-bottom-grid-2">
              <label className="smoz-input-field">
                <span>Print layer</span>
                <select
                  value={config.printer.layer_height_mm}
                  onChange={(e) =>
                    onUpdateConfig((prev) => ({
                      ...prev,
                      printer: { ...prev.printer, layer_height_mm: Number(e.target.value) },
                    }))
                  }
                >
                  <option value={0.12}>0.12 mm · Ultra</option>
                  <option value={0.16}>0.16 mm · Fine</option>
                  <option value={0.2}>0.20 mm · Standard</option>
                  <option value={0.24}>0.24 mm · Bold</option>
                </select>
              </label>

              <label className="smoz-input-field">
                <span>Starting course</span>
                <input
                  type="number"
                  min={1}
                  max={Math.max(1, draft.courses)}
                  value={draft.starting_course}
                  onChange={(e) =>
                    updateDraft({ starting_course: Math.max(1, Number(e.target.value)) })
                  }
                />
              </label>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
