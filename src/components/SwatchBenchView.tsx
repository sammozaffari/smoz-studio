import React, { useMemo, useState } from 'react';
import { Download, ExternalLink, Loader2 } from 'lucide-react';
import {
  BAMBU_PRINTER_VOLUMES,
  ExportResult,
  PRESET_PROFILES,
  StudioConfig,
} from '../types';
import { HalftoneViewport3D } from './HalftoneViewport3D';

interface Props {
  baseConfig: StudioConfig;
  exporting: 'none' | 'download' | 'open_bambu';
  lastResult: ExportResult | null;
  exportError: string | null;
  onExportCustomConfig: (cfg: StudioConfig, mode: 'download' | 'open_bambu') => void;
}

type SwatchFormId = 'test_cube_36' | 'lab_cube_50' | 'flat_tile_42' | 'swatch_44' | 'mini_cyl_36';

const SWATCH_FORMS: {
  id: SwatchFormId;
  label: string;
  dims: string;
  desc: string;
  patch: Partial<StudioConfig['shape']>;
}[] = [
  {
    id: 'test_cube_36',
    label: 'Calibration Cube',
    dims: '36 × 36 × 32 mm',
    desc: 'Fast 4-sided cube for testing corners, seam alignment & AMS flush',
    patch: {
      mode: 'parametric',
      preset: 'test_cube',
      height_mm: 32,
      max_radius_mm: 24,
      polygon_sides: 4,
      corner_roundness: 0.14,
      twist_deg: 0,
      aspect_x: 1.0,
      pleat_count: 0,
      hollow: true,
      wall_thickness_mm: 2.0,
      bottom_thickness_mm: 1.4,
      profile_points: PRESET_PROFILES.test_cube.map((p) => [...p] as [number, number]),
    },
  },
  {
    id: 'lab_cube_50',
    label: 'Lab Studio Low Cube',
    dims: '50 × 50 × 18 mm',
    desc: 'Wide low-height weave test block (~90 layers @ 0.20 mm)',
    patch: {
      mode: 'parametric',
      preset: 'test_cube',
      height_mm: 18,
      max_radius_mm: 34,
      polygon_sides: 4,
      corner_roundness: 0.08,
      twist_deg: 0,
      aspect_x: 1.0,
      pleat_count: 0,
      hollow: true,
      wall_thickness_mm: 2.0,
      bottom_thickness_mm: 1.2,
      profile_points: PRESET_PROFILES.test_cube.map((p) => [...p] as [number, number]),
    },
  },
  {
    id: 'flat_tile_42',
    label: 'Optical Swatch Tile',
    dims: '42 × 12 × 16 mm',
    desc: 'Flat wall test tile ideal for Layered Check & optical line tests',
    patch: {
      mode: 'parametric',
      preset: 'flat_swatch',
      height_mm: 16,
      max_radius_mm: 22,
      polygon_sides: 4,
      corner_roundness: 0.06,
      twist_deg: 0,
      aspect_x: 3.4,
      pleat_count: 0,
      hollow: true,
      wall_thickness_mm: 2.0,
      bottom_thickness_mm: 1.2,
      profile_points: PRESET_PROFILES.flat_swatch.map((p) => [...p] as [number, number]),
    },
  },
  {
    id: 'swatch_44',
    label: 'Kolesnikova Tall Swatch',
    dims: '44 × 14 × 44 mm',
    desc: 'Square vertical tablet for testing knit-ground + ridge-locked beads',
    patch: {
      mode: 'parametric',
      preset: 'flat_swatch',
      height_mm: 44,
      max_radius_mm: 24,
      polygon_sides: 4,
      corner_roundness: 0.14,
      twist_deg: 0,
      aspect_x: 3.0,
      pleat_count: 0,
      hollow: true,
      wall_thickness_mm: 2.0,
      bottom_thickness_mm: 1.4,
      profile_points: PRESET_PROFILES.flat_swatch.map((p) => [...p] as [number, number]),
    },
  },
  {
    id: 'mini_cyl_36',
    label: 'Mini Cylinder Test',
    dims: 'Ø36 × 32 mm',
    desc: 'Curved cylindrical wall test for checking polar bead/weave wrap',
    patch: {
      mode: 'parametric',
      preset: 'cylinder',
      height_mm: 32,
      max_radius_mm: 18,
      polygon_sides: 0,
      corner_roundness: 0.18,
      twist_deg: 0,
      aspect_x: 1.0,
      pleat_count: 0,
      hollow: true,
      wall_thickness_mm: 2.0,
      bottom_thickness_mm: 1.4,
      profile_points: PRESET_PROFILES.cylinder.map((p) => [...p] as [number, number]),
    },
  },
];

export const SwatchBenchView: React.FC<Props> = ({
  baseConfig,
  exporting,
  lastResult,
  exportError,
  onExportCustomConfig,
}) => {
  const [selectedForm, setSelectedForm] = useState<SwatchFormId>('test_cube_36');

  const formSpec = SWATCH_FORMS.find((f) => f.id === selectedForm) || SWATCH_FORMS[0];

  const swatchConfig: StudioConfig = useMemo(() => {
    return {
      ...baseConfig,
      job_name: `${baseConfig.job_name}_${selectedForm}`,
      shape: {
        ...baseConfig.shape,
        ...formSpec.patch,
      },
    };
  }, [baseConfig, formSpec, selectedForm]);

  const layerCount = Math.max(
    8,
    Math.round(swatchConfig.shape.height_mm / swatchConfig.printer.layer_height_mm)
  );
  const estSwaps =
    swatchConfig.ams.filaments.length > 1
      ? Math.max(0, layerCount - swatchConfig.halftone.base_solid_layers - 1)
      : 0;
  const volSpec =
    BAMBU_PRINTER_VOLUMES.find((v) => v.model === swatchConfig.printer.printer_model) ||
    BAMBU_PRINTER_VOLUMES[0];

  return (
    <div className="smoz-page">
      <div className="smoz-page-head">
        <div>
          <div className="smoz-breadcrumb">Calibration & Test Plate</div>
          <h1 className="smoz-h1">Swatch bench</h1>
        </div>
        <div className="smoz-head-actions">
          <button
            className="smoz-btn"
            disabled={exporting !== 'none'}
            onClick={() => onExportCustomConfig(swatchConfig, 'download')}
          >
            {exporting === 'download' ? (
              <Loader2 size={13} className="te-spin" />
            ) : (
              <Download size={13} />
            )}
            <span>Export swatch .3MF</span>
          </button>
          <button
            className="smoz-btn smoz-btn-black"
            disabled={exporting !== 'none'}
            onClick={() => onExportCustomConfig(swatchConfig, 'open_bambu')}
          >
            {exporting === 'open_bambu' ? (
              <Loader2 size={13} className="te-spin" />
            ) : (
              <ExternalLink size={13} />
            )}
            <span>Send swatch to Bambu Studio</span>
          </button>
        </div>
      </div>

      {exportError && <div className="te-alert-error smoz-banner">{exportError}</div>}
      {lastResult && (
        <div className="smoz-result-banner">
          <span>
            <strong>
              {lastResult.launched_bambu_studio ? 'Swatch Opened in Bambu Studio' : 'Swatch 3MF Ready'}
            </strong>{' '}
            · {lastResult.filename} ({lastResult.stats.layer_count} layers · {lastResult.elapsed_sec}s)
          </span>
          <a href={lastResult.download_url} download={lastResult.filename}>
            Download .3MF
          </a>
        </div>
      )}

      <div className="smoz-swatch-layout">
        {/* Left: Live 3D Calibration Preview */}
        <div className="smoz-col-left">
          <div className="smoz-viewport-box smoz-viewport-tall">
            <HalftoneViewport3D config={swatchConfig} importedMesh={null} compact={true} />
          </div>
        </div>

        {/* Right: Calibration Geometry Selector + Print Recipe */}
        <div className="smoz-col-right">
          <h2 className="smoz-h2">Select calibration form</h2>
          <p className="smoz-body-note">
            Inherits your exact active pattern, surface finish, relief depth, layer height, and
            Bambu AMS spools without altering your main full-size vessel.
          </p>

          <div className="smoz-swatch-cards">
            {SWATCH_FORMS.map((f) => (
              <button
                key={f.id}
                className={`smoz-swatch-choice ${selectedForm === f.id ? 'active' : ''}`}
                onClick={() => setSelectedForm(f.id)}
              >
                <div className="smoz-swatch-choice-top">
                  <strong>{f.label}</strong>
                  <code>{f.dims}</code>
                </div>
                <span>{f.desc}</span>
              </button>
            ))}
          </div>

          <div className="smoz-recipe-card">
            <div className="smoz-recipe-head">Test plate print recipe</div>
            <div className="smoz-recipe-grid">
              <span>Active pattern</span>
              <strong>
                {swatchConfig.mapping.pattern_source === 'draft'
                  ? swatchConfig.mapping.draft.name
                  : swatchConfig.mapping.pattern_source === 'procedural'
                  ? swatchConfig.mapping.procedural.pattern_id.replace('_', ' ')
                  : swatchConfig.mapping.image_name}
              </strong>
              <span>Calibration shape</span>
              <strong>
                {formSpec.label} ({formSpec.dims})
              </strong>
              <span>Surface finish</span>
              <strong>{swatchConfig.halftone.style.replace('_', ' ')}</strong>
              <span>Target printer</span>
              <strong>{volSpec.label}</strong>
              <span>Layer height</span>
              <strong>
                {swatchConfig.printer.layer_height_mm.toFixed(2)} mm · {layerCount} layers
              </strong>
              <span>AMS swaps</span>
              <strong>{estSwaps === 0 ? '0 (1-spool monochrome)' : `${estSwaps} swaps`}</strong>
              <span>Loaded spools</span>
              <strong>{swatchConfig.ams.filaments.map((f) => f.name).join(' · ')}</strong>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
