import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Box,
  Grid,
  Image as ImageIcon,
  Layers,
  Palette,
  Sliders,
} from 'lucide-react';
import {
  AMS_PALETTE_PRESETS,
  AmsConfig,
  BAMBU_PRINTER_VOLUMES,
  ExportResult,
  HalftoneConfig,
  ImportedMeshData,
  MappingConfig,
  ParametricPreset,
  PRESET_PROFILES,
  PrinterConfig,
  PROCEDURAL_PATTERNS,
  SavedPatternItem,
  ShapeConfig,
  StudioConfig,
  StudioNavTab,
} from './types';
import { ArtworkItem } from './presets/artworkGenerators';
import {
  DEFAULT_HERRINGBONE_DRAFT,
  entryToStudioConfig,
  PATTERN_COLLECTION,
  PatternCollectionEntry,
} from './presets/patternCollection';
import {
  autoMatchBambuFilamentsToImage,
  loadImageToBuffer,
  PreviewBuildStats,
  PreviewImageBuffer,
} from './engine/clientPreviewEngine';
import { exportClientBambu3mf } from './engine/client3mfExporter';
import { ProfileAndUvPanel } from './components/ProfileAndUvPanel';
import { HalftoneViewport3D } from './components/HalftoneViewport3D';
import { AmsAndBambuPanel } from './components/AmsAndBambuPanel';
import { SurfaceLibraryView } from './components/SurfaceLibraryView';
import { PatternDesignerView } from './components/PatternDesignerView';
import { FilamentLibraryView } from './components/FilamentLibraryView';
import { SwatchBenchView } from './components/SwatchBenchView';
import { PrintPreferencesView } from './components/PrintPreferencesView';

const STORAGE_CONFIG_KEY = 'smoz_studio_config_v1';
const STORAGE_ARTWORKS_KEY = 'smoz_studio_artworks_v1';
const STORAGE_SAVED_PATTERNS_KEY = 'smoz_studio_saved_patterns_v1';

function buildDefaultConfig(): StudioConfig {
  return entryToStudioConfig(PATTERN_COLLECTION[0], {
    printer_model: 'Bambu Lab P1S',
    nozzle_mm: 0.4,
    layer_height_mm: 0.2,
    prime_tower: true,
    export_mode: 'bambu_3mf',
  });
}

function hydrateConfig(rawObj: Partial<StudioConfig>): StudioConfig {
  const def = buildDefaultConfig();
  return {
    job_name: rawObj.job_name || def.job_name,
    shape: { ...def.shape, ...(rawObj.shape || {}) },
    mapping: {
      ...def.mapping,
      ...(rawObj.mapping || {}),
      procedural: {
        ...def.mapping.procedural,
        ...(rawObj.mapping?.procedural || {}),
      },
      draft: {
        ...def.mapping.draft,
        ...(rawObj.mapping?.draft || {}),
        cells:
          Array.isArray(rawObj.mapping?.draft?.cells) && rawObj.mapping!.draft!.cells.length >= 2
            ? rawObj.mapping!.draft!.cells
            : DEFAULT_HERRINGBONE_DRAFT.cells.map((r) => [...r]),
      },
    },
    ams: {
      ...def.ams,
      ...(rawObj.ams || {}),
      filaments:
        Array.isArray(rawObj.ams?.filaments) && rawObj.ams!.filaments.length >= 1
          ? rawObj.ams!.filaments
          : def.ams.filaments,
    },
    halftone: { ...def.halftone, ...(rawObj.halftone || {}) },
    printer: { ...def.printer, ...(rawObj.printer || {}) },
  };
}

const PROCEDURAL_FALLBACK_SPOOLS = [
  { name: 'Terracotta', series: 'Bambu PLA Matte' as const, hex: '#B15533' },
  { name: 'Charcoal', series: 'Bambu PLA Matte' as const, hex: '#000000' },
  { name: 'Ivory White', series: 'Bambu PLA Matte' as const, hex: '#FFFFFF' },
  { name: 'Dark Blue', series: 'Bambu PLA Matte' as const, hex: '#042F56' },
];

export const App: React.FC = () => {
  const [activeNav, setActiveNav] = useState<StudioNavTab>('surface_library');

  const [config, setConfig] = useState<StudioConfig>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_CONFIG_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.shape && parsed?.mapping && parsed?.ams && parsed?.halftone) {
          return hydrateConfig(parsed);
        }
      }
    } catch {
      // ignore
    }
    return buildDefaultConfig();
  });

  const [userArtworks, setUserArtworks] = useState<ArtworkItem[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_ARTWORKS_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  const [savedPatterns, setSavedPatterns] = useState<SavedPatternItem[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_SAVED_PATTERNS_KEY);
      if (raw) return JSON.parse(raw);
    } catch {
      // ignore
    }
    // Seed with 4 clean Lab-Studio-style saved patterns on first launch
    const defPrinter = {
      printer_model: 'Bambu Lab P1S',
      nozzle_mm: 0.4,
      layer_height_mm: 0.2,
      prime_tower: true,
      export_mode: 'bambu_3mf' as const,
    };
    return ['cross_stitch_draft', 'tulip_field_draft', 'herringbone_draft', 'eyelet_draft']
      .map((id) => PATTERN_COLLECTION.find((e) => e.id === id))
      .filter((e): e is PatternCollectionEntry => Boolean(e))
      .map((entry, idx) => ({
        id: `seed_${entry.id}`,
        name: entry.name,
        subtitle: entry.subtitle,
        updatedAt: Date.now() - idx * 1000,
        config: entryToStudioConfig(entry, defPrinter),
      }));
  });

  const [importedMesh, setImportedMesh] = useState<ImportedMeshData | null>(null);
  const [uploadingMesh, setUploadingMesh] = useState<boolean>(false);
  const [hostConnected, setHostConnected] = useState<boolean>(false);
  const [bambuInstalled, setBambuInstalled] = useState<boolean>(false);
  const [availablePrinters, setAvailablePrinters] = useState<string[]>([]);
  const [exporting, setExporting] = useState<'none' | 'download' | 'open_bambu'>('none');
  const [lastResult, setLastResult] = useState<ExportResult | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [isTestCubeMode, setIsTestCubeMode] = useState<boolean>(false);
  const [envelopeDimsMm, setEnvelopeDimsMm] = useState<{
    width: number;
    depth: number;
    height: number;
  }>({ width: 50, depth: 50, height: 18 });

  const latestImgBufRef = useRef<PreviewImageBuffer | null>(null);
  const savedFullShapeRef = useRef<ShapeConfig | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_CONFIG_KEY, JSON.stringify(config));
    } catch {
      // ignore quota
    }
  }, [config]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_ARTWORKS_KEY, JSON.stringify(userArtworks));
    } catch {
      // ignore quota
    }
  }, [userArtworks]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_SAVED_PATTERNS_KEY, JSON.stringify(savedPatterns));
    } catch {
      // ignore quota
    }
  }, [savedPatterns]);

  useEffect(() => {
    fetch('./api/health')
      .then((r) => {
        if (!r.ok) throw new Error('no local host');
        return r.json();
      })
      .then((data) => {
        if (data.ok) {
          setHostConnected(true);
          setBambuInstalled(Boolean(data.bambu_studio_installed));
          if (Array.isArray(data.printers)) setAvailablePrinters(data.printers);
        }
      })
      .catch(() => {
        setHostConnected(false);
        setBambuInstalled(false);
      });
  }, []);

  const updateShape = useCallback((patch: Partial<ShapeConfig>) => {
    if (patch.preset && patch.preset !== 'test_cube') setIsTestCubeMode(false);
    setConfig((prev) => ({ ...prev, shape: { ...prev.shape, ...patch } }));
  }, []);

  const updateMapping = useCallback((patch: Partial<MappingConfig>) => {
    setConfig((prev) => ({ ...prev, mapping: { ...prev.mapping, ...patch } }));
  }, []);

  const updateAms = useCallback((patch: Partial<AmsConfig>) => {
    setConfig((prev) => ({ ...prev, ams: { ...prev.ams, ...patch } }));
  }, []);

  const updateHalftone = useCallback((patch: Partial<HalftoneConfig>) => {
    setConfig((prev) => ({ ...prev, halftone: { ...prev.halftone, ...patch } }));
  }, []);

  const updatePrinter = useCallback((patch: Partial<PrinterConfig>) => {
    setConfig((prev) => ({ ...prev, printer: { ...prev.printer, ...patch } }));
  }, []);

  const handleStatsUpdate = useCallback(
    (st: PreviewBuildStats) => {
      setEnvelopeDimsMm({
        width: st.maxWidthMm,
        depth: st.maxDepthMm,
        height: config.shape.height_mm,
      });
    },
    [config.shape.height_mm]
  );

  const handleOpenCollectionEntry = useCallback(
    (
      entry: PatternCollectionEntry,
      targetTab: 'pattern_designer' | 'image_studio' = 'pattern_designer'
    ) => {
      setLastResult(null);
      setExportError(null);
      setIsTestCubeMode(false);
      setConfig((prev) => entryToStudioConfig(entry, prev.printer));
      setActiveNav(targetTab);
    },
    []
  );

  const handleOpenSavedPattern = useCallback(
    (item: SavedPatternItem, targetTab?: 'pattern_designer' | 'image_studio') => {
      setLastResult(null);
      setExportError(null);
      setIsTestCubeMode(false);
      const hydrated = hydrateConfig(JSON.parse(JSON.stringify(item.config)));
      setConfig(hydrated);
      if (targetTab) {
        setActiveNav(targetTab);
      } else {
        setActiveNav(
          hydrated.mapping.pattern_source === 'draft' ? 'pattern_designer' : 'image_studio'
        );
      }
    },
    []
  );

  /**
   * Apply a saved pattern's weave/photo/colors onto the CURRENT 3D shape
   * without resetting the user's custom vase/lamp/imported STL dimensions!
   */
  const handleApplySavedPatternToCurrentShape = useCallback((item: SavedPatternItem) => {
    const src = hydrateConfig(JSON.parse(JSON.stringify(item.config)));
    setConfig((prev) => ({
      ...prev,
      job_name: `smoz_${item.name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_${prev.shape.preset}`,
      mapping: src.mapping,
      ams: src.ams,
    }));
  }, []);

  const handleSavePattern = useCallback(
    (asCopy = false) => {
      const name =
        config.mapping.pattern_source === 'draft'
          ? config.mapping.draft.name.trim() || 'Untitled pattern'
          : config.mapping.pattern_source === 'procedural'
          ? config.mapping.procedural.pattern_id.replace('_', ' ')
          : config.mapping.image_name || 'Photo halftone';
      const subtitle =
        config.mapping.pattern_source === 'draft'
          ? `${config.shape.preset.replace('_', ' ')} · ${
              config.mapping.draft.optical_mode === 'layered_check'
                ? 'Optical lines'
                : `${config.mapping.draft.courses} courses`
            }`
          : `${config.shape.preset.replace('_', ' ')} · ${config.ams.filaments.length} spools`;

      setSavedPatterns((prev) => {
        const finalName = asCopy ? `${name} copy` : name;
        const copyCfg = JSON.parse(JSON.stringify(config));
        if (asCopy && copyCfg.mapping?.draft) {
          copyCfg.mapping.draft.name = finalName;
        }
        if (!asCopy) {
          const existingIdx = prev.findIndex((p) => p.name === finalName);
          if (existingIdx >= 0) {
            const updated = [...prev];
            updated[existingIdx] = {
              ...updated[existingIdx],
              subtitle,
              updatedAt: Date.now(),
              config: copyCfg,
            };
            return updated;
          }
        }
        return [
          {
            id: `pat_${Date.now()}`,
            name: finalName,
            subtitle,
            updatedAt: Date.now(),
            config: copyCfg,
          },
          ...prev.slice(0, 15),
        ];
      });
    },
    [config]
  );

  const handleDuplicateSavedPattern = useCallback(
    (item: SavedPatternItem, e: React.MouseEvent) => {
      e.stopPropagation();
      const copy: SavedPatternItem = {
        id: `pat_${Date.now()}`,
        name: `${item.name} copy`,
        subtitle: item.subtitle,
        updatedAt: Date.now(),
        config: JSON.parse(JSON.stringify(item.config)),
      };
      setSavedPatterns((prev) => [copy, ...prev.slice(0, 15)]);
    },
    []
  );

  const handleDeleteSavedPattern = useCallback((id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setSavedPatterns((prev) => prev.filter((p) => p.id !== id));
  }, []);

  const handleStartBlankDraft = useCallback(() => {
    setLastResult(null);
    setExportError(null);
    setConfig((prev) => ({
      ...prev,
      job_name: 'smoz_custom_pattern',
      shape: {
        ...prev.shape,
        mode: 'parametric',
        preset: 'test_cube',
        height_mm: 18,
        max_radius_mm: 34,
        polygon_sides: 4,
        corner_roundness: 0.08,
        twist_deg: 0,
        aspect_x: 1.0,
        profile_points: PRESET_PROFILES.test_cube.map((p) => [...p] as [number, number]),
      },
      mapping: {
        ...prev.mapping,
        pattern_source: 'draft',
        draft: {
          name: 'Untitled weave',
          columns: 8,
          courses: 8,
          cells: Array.from({ length: 8 }, () => Array(8).fill(0)),
          repeats_per_face: 5,
          layers_per_course: 4,
          starting_course: 1,
          optical_mode: 'grid',
          edge_layers: 5,
          crossing_lines: 25,
          column_width_mm: 6.25,
        },
      },
      ams: {
        palette_mode: 'duotone',
        filaments: [
          { slot: 1, name: 'Ivory White', series: 'Bambu PLA Matte', hex: '#FFFFFF' },
          { slot: 2, name: 'Charcoal', series: 'Bambu PLA Matte', hex: '#000000' },
        ],
      },
    }));
    setActiveNav('pattern_designer');
  }, []);

  const handleStartImageStudio = useCallback(() => {
    const rugEntry = PATTERN_COLLECTION.find((e) => e.id === 'persian_rug_photo');
    if (rugEntry && config.mapping.pattern_source === 'draft') {
      setConfig((prev) => entryToStudioConfig(rugEntry, prev.printer));
    }
    setActiveNav('image_studio');
  }, [config.mapping.pattern_source]);

  const handleToggleTestCube = useCallback(() => {
    setLastResult(null);
    setExportError(null);
    if (!isTestCubeMode) {
      savedFullShapeRef.current = JSON.parse(JSON.stringify(config.shape));
      setIsTestCubeMode(true);
      setConfig((prev) => ({
        ...prev,
        job_name: prev.job_name.endsWith('_test_cube')
          ? prev.job_name
          : `${prev.job_name}_test_cube`,
        shape: {
          ...prev.shape,
          mode: 'parametric',
          preset: 'test_cube',
          height_mm: 32,
          max_radius_mm: 24,
          wall_thickness_mm: 2.0,
          bottom_thickness_mm: 1.4,
          hollow: true,
          polygon_sides: 4,
          corner_roundness: 0.16,
          twist_deg: 0,
          aspect_x: 1.0,
          pleat_count: 0,
          profile_points: PRESET_PROFILES.test_cube.map((p) => [...p] as [number, number]),
        },
      }));
    } else {
      setIsTestCubeMode(false);
      const restored = savedFullShapeRef.current;
      if (restored) {
        setConfig((prev) => ({
          ...prev,
          job_name: prev.job_name.replace(/_test_cube$/, ''),
          shape: restored,
        }));
      }
    }
  }, [isTestCubeMode, config.shape]);

  const handleSurpriseMe = useCallback(() => {
    setIsTestCubeMode(false);
    const vesselChoices: ParametricPreset[] = [
      'folk_vase',
      'hourglass',
      'hex_vessel',
      'cylinder',
      'bowl',
    ];
    const preset = vesselChoices[Math.floor(Math.random() * vesselChoices.length)];
    const polyChoices = [0, 0, 4, 6, 8];
    const polygon_sides =
      preset === 'hex_vessel' ? 6 : polyChoices[Math.floor(Math.random() * polyChoices.length)];
    const twistChoices = [-48, -24, 0, 24, 36, 60];
    const twist_deg = twistChoices[Math.floor(Math.random() * twistChoices.length)];
    const proc = PROCEDURAL_PATTERNS[Math.floor(Math.random() * PROCEDURAL_PATTERNS.length)];
    const pal = AMS_PALETTE_PRESETS[Math.floor(Math.random() * AMS_PALETTE_PRESETS.length)];
    const styles: HalftoneConfig['style'][] = ['layer_weave', 'beaded_dots', 'knit_beads'];
    const style =
      pal.filaments.length === 1
        ? 'layer_weave'
        : styles[Math.floor(Math.random() * styles.length)];

    setConfig((prev) => ({
      ...prev,
      job_name: `smoz_${proc.id}_${preset}`,
      shape: {
        ...prev.shape,
        mode: 'parametric',
        preset,
        height_mm: preset === 'bowl' ? 72 : 124,
        max_radius_mm: preset === 'bowl' ? 54 : 42,
        wall_thickness_mm: 2.2,
        bottom_thickness_mm: 1.6,
        hollow: true,
        polygon_sides,
        corner_roundness: 0.2,
        twist_deg,
        aspect_x: 1.0,
        pleat_count: 0,
        profile_points: PRESET_PROFILES[preset].map((p) => [...p] as [number, number]),
      },
      mapping: {
        ...prev.mapping,
        pattern_source: 'procedural',
        procedural: {
          pattern_id: proc.id,
          freq_u: proc.defaultFreqU,
          freq_v: proc.defaultFreqV,
          relief_mm: 0.56,
          sharpness: 1.25,
          angle_bias: twist_deg === 0 ? 0.15 : 0.0,
        },
      },
      ams: {
        palette_mode: pal.palette_mode,
        filaments: pal.filaments.map((f) => ({ ...f })),
      },
      halftone: {
        ...prev.halftone,
        style,
        relief_depth_mm: pal.filaments.length === 1 ? 0.58 : 0.42,
      },
    }));
  }, []);

  const handleAutoMatchSpools = useCallback(
    (slotCount: 1 | 2 | 3 | 4) => {
      if (slotCount === 1) {
        setConfig((prev) => {
          const first = prev.ams.filaments[0] || {
            slot: 1,
            name: 'Charcoal',
            series: 'Bambu PLA Matte' as const,
            hex: '#000000',
          };
          return {
            ...prev,
            ams: { palette_mode: 'monochrome', filaments: [{ ...first, slot: 1 }] },
          };
        });
        return;
      }

      if (config.mapping.pattern_source !== 'image') {
        setConfig((prev) => {
          const existing = [...prev.ams.filaments];
          while (existing.length < slotCount) {
            const fb = PROCEDURAL_FALLBACK_SPOOLS[existing.length % PROCEDURAL_FALLBACK_SPOOLS.length];
            existing.push({ slot: existing.length + 1, ...fb });
          }
          const trimmed = existing.slice(0, slotCount).map((f, i) => ({ ...f, slot: i + 1 }));
          return {
            ...prev,
            ams: {
              palette_mode: slotCount === 2 ? 'duotone' : 'custom',
              filaments: trimmed,
            },
          };
        });
        return;
      }

      const buf = latestImgBufRef.current;
      if (!buf) return;
      const matched = autoMatchBambuFilamentsToImage(buf, slotCount);
      setConfig((prev) => ({
        ...prev,
        ams: {
          palette_mode: slotCount === 2 ? 'duotone' : 'custom',
          filaments: matched,
        },
      }));
    },
    [config.mapping.pattern_source]
  );

  const handleUploadMeshFile = async (file: File) => {
    setUploadingMesh(true);
    setExportError(null);
    setIsTestCubeMode(false);
    try {
      const b64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Failed to read 3D file'));
        reader.readAsDataURL(file);
      });
      const resp = await fetch('/api/upload-mesh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: file.name, data_base64: b64 }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Failed to slice uploaded 3D mesh');
      }
      setImportedMesh(data);
      updateShape({
        mode: 'imported',
        imported_mesh_id: data.mesh_id,
        imported_filename: data.filename,
        imported_scale_xy: 1.0,
        imported_rotate_z: 0,
      });
    } catch (err: unknown) {
      setExportError(err instanceof Error ? err.message : 'Mesh upload failed');
    } finally {
      setUploadingMesh(false);
    }
  };

  const runExportForConfig = async (
    targetConfig: StudioConfig,
    mode: 'download' | 'open_bambu'
  ) => {
    setExporting(mode);
    setExportError(null);
    try {
      if (hostConnected) {
        const endpoint = mode === 'open_bambu' ? './api/open-in-bambu' : './api/export';
        const resp = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(targetConfig),
        });
        const data: ExportResult = await resp.json();
        if (!resp.ok || !data.ok) {
          throw new Error(data.error || 'Export failed');
        }
        setLastResult(data);
        if (mode === 'download' && data.download_url) {
          const a = document.createElement('a');
          a.href = data.download_url;
          a.download = data.filename;
          document.body.appendChild(a);
          a.click();
          a.remove();
        }
        return;
      }

      // Pure Browser Fallback (GitHub Pages / Static Hosting): generates a real multi-color Bambu .3MF!
      const buf =
        latestImgBufRef.current ||
        (await loadImageToBuffer(
          targetConfig.mapping.image_data_url,
          targetConfig.halftone.texture_denoise ?? 0.55
        ));
      const { result } = await exportClientBambu3mf(targetConfig, buf, importedMesh);
      setLastResult(result);
      const a = document.createElement('a');
      a.href = result.download_url;
      a.download = result.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch (err: unknown) {
      setExportError(err instanceof Error ? err.message : 'Export request failed');
    } finally {
      setExporting('none');
    }
  };

  const NAV_ITEMS: {
    id: StudioNavTab;
    step: string;
    label: string;
    sub: string;
    icon: React.ReactNode;
  }[] = [
    {
      id: 'surface_library',
      step: '01',
      label: 'Surface library',
      sub: 'Pick or start pattern',
      icon: <Layers size={14} />,
    },
    {
      id: 'pattern_designer',
      step: '02',
      label: 'Pattern designer',
      sub: 'Paint weave & lines',
      icon: <Grid size={14} />,
    },
    {
      id: 'image_studio',
      step: '03',
      label: 'Shape & apply',
      sub: 'Wrap onto 3D form / STL',
      icon: <ImageIcon size={14} />,
    },
    {
      id: 'swatch_bench',
      step: '04',
      label: 'Swatch bench',
      sub: 'Fast test cube / tile',
      icon: <Box size={14} />,
    },
    {
      id: 'filament_library',
      step: '05',
      label: 'Filament library',
      sub: '55 official Bambu spools',
      icon: <Palette size={14} />,
    },
    {
      id: 'print_preferences',
      step: '06',
      label: 'Print settings',
      sub: 'Nozzle & prime tower',
      icon: <Sliders size={14} />,
    },
  ];

  const activeVolume =
    BAMBU_PRINTER_VOLUMES.find((v) => v.model === config.printer.printer_model) ||
    BAMBU_PRINTER_VOLUMES[0];
  const activeFitsPlate =
    envelopeDimsMm.width <= activeVolume.x_mm - 2 &&
    envelopeDimsMm.depth <= activeVolume.y_mm - 2 &&
    envelopeDimsMm.height <= activeVolume.z_mm - 2;

  return (
    <div className="smoz-shell">
      {/* Persistent Swiss Left Sidebar with Always-Visible Printer Selector */}
      <aside className="smoz-sidebar">
        <div
          className="smoz-brand"
          onClick={() => setActiveNav('surface_library')}
          title="Smoz Studio"
        >
          smoz studio
        </div>

        {/* Always-Visible Select Printer Module */}
        <div className="smoz-printer-card">
          <div className="smoz-printer-card-top">
            <span className="smoz-printer-label">PRINTER</span>
            <span className={`smoz-fit-pill ${activeFitsPlate ? 'ok' : 'warn'}`}>
              {activeFitsPlate ? 'FITS' : 'TOO BIG'}
            </span>
          </div>
          <select
            className="smoz-printer-select"
            value={config.printer.printer_model}
            onChange={(e) => updatePrinter({ printer_model: e.target.value })}
            aria-label="Select Bambu Lab Printer"
          >
            {BAMBU_PRINTER_VOLUMES.map((v) => (
              <option key={v.model} value={v.model}>
                {v.label}
              </option>
            ))}
          </select>
          <div className="smoz-printer-meta">
            <span>
              {config.printer.nozzle_mm}mm · {config.printer.layer_height_mm.toFixed(2)}mm
            </span>
            <div className="smoz-printer-dots" title="Active AMS spools">
              {config.ams.filaments.map((f) => (
                <i key={f.slot} style={{ backgroundColor: f.hex }} />
              ))}
            </div>
          </div>
        </div>

        <nav className="smoz-nav">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              className={`smoz-nav-item ${activeNav === item.id ? 'active' : ''}`}
              onClick={() => {
                if (item.id === 'pattern_designer' && config.mapping.pattern_source !== 'draft') {
                  updateMapping({ pattern_source: 'draft' });
                }
                // NOTE: Do NOT wipe pattern_source when entering Shape & Apply!
                // Keep painted/saved weave patterns live on the 3D shape!
                setActiveNav(item.id);
              }}
            >
              <span className="smoz-nav-step">{item.step}</span>
              <div className="smoz-nav-text">
                <strong>{item.label}</strong>
                <span>{item.sub}</span>
              </div>
            </button>
          ))}
        </nav>

        <div className="smoz-sidebar-footer">
          <div className="smoz-host-line">
            <span className="smoz-host-dot on" />
            <span>{bambuInstalled ? 'Bambu host connected' : 'Web 3MF engine ready'}</span>
          </div>
          <div className="smoz-host-sub">
            {config.printer.printer_model.replace('Bambu Lab ', '')} ·{' '}
            {config.ams.filaments.length} spool{config.ams.filaments.length === 1 ? '' : 's'}
          </div>
        </div>
      </aside>

      {/* Main Content Workspace */}
      <div className="smoz-main">
        {activeNav === 'surface_library' && (
          <SurfaceLibraryView
            savedPatterns={savedPatterns}
            onOpenCollectionEntry={handleOpenCollectionEntry}
            onOpenSavedPattern={handleOpenSavedPattern}
            onDuplicateSavedPattern={handleDuplicateSavedPattern}
            onDeleteSavedPattern={handleDeleteSavedPattern}
            onStartBlankDraft={handleStartBlankDraft}
            onStartImageStudio={handleStartImageStudio}
          />
        )}

        {activeNav === 'pattern_designer' && (
          <PatternDesignerView
            config={config}
            importedMesh={importedMesh}
            exporting={exporting}
            lastResult={lastResult}
            exportError={exportError}
            onBackToLibrary={() => setActiveNav('surface_library')}
            onApplyToShapeStudio={() => setActiveNav('image_studio')}
            onOpenSwatchBench={() => setActiveNav('swatch_bench')}
            onUpdateConfig={setConfig}
            onSavePattern={handleSavePattern}
            onExportDownload={() => runExportForConfig(config, 'download')}
            onOpenInBambuStudio={() => runExportForConfig(config, 'open_bambu')}
            onImageBufferReady={(buf) => {
              latestImgBufRef.current = buf;
            }}
            onStatsUpdate={handleStatsUpdate}
          />
        )}

        {activeNav === 'image_studio' && (
          <div className="smoz-workbench-wrap">
            <main className="te-workbench">
              <ProfileAndUvPanel
                shape={config.shape}
                mapping={config.mapping}
                savedPatterns={savedPatterns}
                userArtworks={userArtworks}
                importedMesh={importedMesh}
                uploadingMesh={uploadingMesh}
                isTestCubeMode={isTestCubeMode}
                onChangeShape={updateShape}
                onChangeMapping={updateMapping}
                onApplySavedPatternToShape={handleApplySavedPatternToCurrentShape}
                onOpenPatternDesigner={() => {
                  updateMapping({ pattern_source: 'draft' });
                  setActiveNav('pattern_designer');
                }}
                onAddUserArtwork={(item) =>
                  setUserArtworks((prev) => [item, ...prev.slice(0, 9)])
                }
                onRemoveUserArtwork={(id) =>
                  setUserArtworks((prev) => prev.filter((a) => a.id !== id))
                }
                onUploadMeshFile={handleUploadMeshFile}
                onToggleTestCube={handleToggleTestCube}
                onSurpriseMe={handleSurpriseMe}
              />

              <HalftoneViewport3D
                config={config}
                importedMesh={importedMesh}
                onImageBufferReady={(buf) => {
                  latestImgBufRef.current = buf;
                }}
                onStatsUpdate={handleStatsUpdate}
              />

              <AmsAndBambuPanel
                ams={config.ams}
                halftone={config.halftone}
                printer={config.printer}
                patternSource={
                  config.mapping.pattern_source === 'procedural' ? 'procedural' : 'image'
                }
                envelopeDimsMm={envelopeDimsMm}
                isTestCubeMode={isTestCubeMode}
                bambuInstalled={bambuInstalled}
                availablePrinters={availablePrinters}
                exporting={exporting}
                lastResult={lastResult}
                exportError={exportError}
                onChangeAms={updateAms}
                onChangeHalftone={updateHalftone}
                onChangePrinter={updatePrinter}
                onAutoMatchBambuSpools={handleAutoMatchSpools}
                onToggleTestCube={handleToggleTestCube}
                onExportDownload={() => runExportForConfig(config, 'download')}
                onOpenInBambuStudio={() => runExportForConfig(config, 'open_bambu')}
              />
            </main>
          </div>
        )}

        {activeNav === 'filament_library' && (
          <FilamentLibraryView ams={config.ams} onChangeAms={updateAms} />
        )}

        {activeNav === 'swatch_bench' && (
          <SwatchBenchView
            baseConfig={config}
            exporting={exporting}
            lastResult={lastResult}
            exportError={exportError}
            onExportCustomConfig={runExportForConfig}
          />
        )}

        {activeNav === 'print_preferences' && (
          <PrintPreferencesView
            printer={config.printer}
            halftone={config.halftone}
            bambuInstalled={bambuInstalled}
            envelopeDimsMm={envelopeDimsMm}
            onChangePrinter={updatePrinter}
            onChangeHalftone={updateHalftone}
          />
        )}
      </div>
    </div>
  );
};
