import React, { useState } from 'react';
import {
  AlertTriangle,
  Box,
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  Loader2,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  AMS_PALETTE_PRESETS,
  AmsConfig,
  AmsPalettePreset,
  BAMBU_PLA_BASIC_CATALOG,
  BAMBU_PLA_MATTE_CATALOG,
  BAMBU_PRINTER_VOLUMES,
  BambuFilamentOption,
  BambuFilamentSeries,
  DotAlignment,
  ExportMode,
  ExportResult,
  FilamentSlot,
  HalftoneConfig,
  PaletteMode,
  PrinterConfig,
} from '../types';

interface Props {
  ams: AmsConfig;
  halftone: HalftoneConfig;
  printer: PrinterConfig;
  patternSource: 'image' | 'procedural';
  envelopeDimsMm: { width: number; depth: number; height: number };
  isTestCubeMode: boolean;
  bambuInstalled: boolean;
  availablePrinters: string[];
  exporting: 'none' | 'download' | 'open_bambu';
  lastResult: ExportResult | null;
  exportError: string | null;
  onChangeAms: (patch: Partial<AmsConfig>) => void;
  onChangeHalftone: (patch: Partial<HalftoneConfig>) => void;
  onChangePrinter: (patch: Partial<PrinterConfig>) => void;
  onAutoMatchBambuSpools: (slotCount: 1 | 2 | 3 | 4) => void;
  onToggleTestCube: () => void;
  onExportDownload: () => void;
  onOpenInBambuStudio: () => void;
}

const DEFAULT_BAMBU_EXTRA_SLOTS: Omit<FilamentSlot, 'slot'>[] = [
  { name: 'Desert Tan', series: 'Bambu PLA Matte', hex: '#E8DBB7' },
  { name: 'Maroon Red', series: 'Bambu PLA Basic', hex: '#9D2235' },
  { name: 'Dark Blue', series: 'Bambu PLA Matte', hex: '#042F56' },
  { name: 'Charcoal', series: 'Bambu PLA Matte', hex: '#000000' },
];

export const AmsAndBambuPanel: React.FC<Props> = ({
  ams,
  halftone,
  printer,
  patternSource,
  envelopeDimsMm,
  isTestCubeMode,
  bambuInstalled,
  availablePrinters,
  exporting,
  lastResult,
  exportError,
  onChangeAms,
  onChangeHalftone,
  onChangePrinter,
  onAutoMatchBambuSpools,
  onToggleTestCube,
  onExportDownload,
  onOpenInBambuStudio,
}) => {
  const [selectedSlotIdx, setSelectedSlotIdx] = useState<number>(0);
  const [catalogSeries, setCatalogSeries] = useState<BambuFilamentSeries>('Bambu PLA Matte');
  const [showSwatchPicker, setShowSwatchPicker] = useState<boolean>(false);
  const [showPalettes, setShowPalettes] = useState<boolean>(false);
  const [showAdvPrint, setShowAdvPrint] = useState<boolean>(false);

  const activeSlotIdx = Math.min(selectedSlotIdx, Math.max(0, ams.filaments.length - 1));
  const activeSlot = ams.filaments[activeSlotIdx];

  const applyPalettePreset = (preset: AmsPalettePreset) => {
    onChangeAms({
      palette_mode: preset.palette_mode,
      filaments: preset.filaments.map((f) => ({ ...f })),
    });
    if (preset.filaments[0]) {
      setCatalogSeries(preset.filaments[0].series);
    }
    setSelectedSlotIdx(0);
  };

  const assignBambuFilamentToSlot = (idx: number, opt: BambuFilamentOption) => {
    const next = ams.filaments.map((f, i) =>
      i === idx
        ? {
            ...f,
            name: opt.name,
            series: opt.series,
            hex: opt.hex,
          }
        : f
    );
    const nextMode: PaletteMode =
      next.length === 1
        ? 'monochrome'
        : next.length === 2
        ? 'duotone'
        : ams.palette_mode === 'cmyw' || ams.palette_mode === 'cmyk'
        ? ams.palette_mode
        : 'custom';
    onChangeAms({ filaments: next, palette_mode: nextMode });
  };

  const addAmsSlot = () => {
    if (ams.filaments.length >= 4) return;
    const newIdx = ams.filaments.length;
    const fallback = DEFAULT_BAMBU_EXTRA_SLOTS[newIdx % DEFAULT_BAMBU_EXTRA_SLOTS.length];
    const next: FilamentSlot[] = [
      ...ams.filaments,
      {
        slot: newIdx + 1,
        name: fallback.name,
        series: fallback.series,
        hex: fallback.hex,
      },
    ];
    onChangeAms({
      filaments: next,
      palette_mode: next.length === 2 ? 'duotone' : 'custom',
    });
    setSelectedSlotIdx(newIdx);
    setCatalogSeries(fallback.series);
    setShowSwatchPicker(true);
  };

  const removeAmsSlot = (idx: number, e: React.MouseEvent) => {
    e.stopPropagation();
    if (ams.filaments.length <= 1) return;
    const next = ams.filaments
      .filter((_, i) => i !== idx)
      .map((f, i) => ({ ...f, slot: i + 1 }));
    onChangeAms({
      filaments: next,
      palette_mode:
        next.length === 1 ? 'monochrome' : next.length === 2 ? 'duotone' : 'custom',
    });
    setSelectedSlotIdx((prev) => Math.max(0, Math.min(prev, next.length - 1)));
  };

  const catalogList =
    catalogSeries === 'Bambu PLA Matte' ? BAMBU_PLA_MATTE_CATALOG : BAMBU_PLA_BASIC_CATALOG;

  // Build-Envelope Validation (ColiWorks §50 + Bambu A2L / A1 mini volume check)
  const volumeSpec =
    BAMBU_PRINTER_VOLUMES.find((v) => v.model === printer.printer_model) ||
    BAMBU_PRINTER_VOLUMES[0];
  const fitsX = envelopeDimsMm.width <= volumeSpec.x_mm - 2;
  const fitsY = envelopeDimsMm.depth <= volumeSpec.y_mm - 2;
  const fitsZ = envelopeDimsMm.height <= volumeSpec.z_mm - 2;
  const fitsPlate = fitsX && fitsY && fitsZ;

  // Merge backend printer list with BAMBU_PRINTER_VOLUMES so A2L is always selectable
  const printerChoices = BAMBU_PRINTER_VOLUMES.map((v) => v.model);
  for (const ap of availablePrinters) {
    if (!printerChoices.includes(ap)) printerChoices.push(ap);
  }

  return (
    <aside className="te-rail te-rail-right">
      <div className="te-rail-scroll">
        {/* 03. THREE PRECISION SURFACE FINISHES */}
        <div className="te-module">
          <div className="te-module-head">
            <span>
              <strong className="te-idx-inline">03</strong> Surface Finish
            </span>
            <span className="te-mono-note">
              {halftone.style === 'knit_beads'
                ? 'ridge-locked'
                : halftone.style === 'beaded_dots'
                ? 'uniform columns'
                : '2-track flush'}
            </span>
          </div>

          <div className="te-finish-cards-3">
            <button
              className={`te-finish-card ${halftone.style === 'layer_weave' ? 'active' : ''}`}
              onClick={() =>
                onChangeHalftone({
                  style: 'layer_weave',
                  dot_pitch_mm: 1.5,
                })
              }
            >
              <div className="te-finish-diagram smooth-diag">
                <span />
                <span />
                <span />
              </div>
              <span className="te-finish-title">Smooth</span>
              <span className="te-finish-sub">2 concentric tracks</span>
            </button>

            <button
              className={`te-finish-card ${halftone.style === 'beaded_dots' ? 'active' : ''}`}
              onClick={() =>
                onChangeHalftone({
                  style: 'beaded_dots',
                  dot_pitch_mm: 2.0,
                })
              }
            >
              <div className="te-finish-diagram bead-diag">
                <span />
                <span />
                <span />
              </div>
              <span className="te-finish-title">Beads</span>
              <span className="te-finish-sub">Stacked pearls</span>
            </button>

            <button
              className={`te-finish-card ${halftone.style === 'knit_beads' ? 'active' : ''}`}
              onClick={() =>
                onChangeHalftone({
                  style: 'knit_beads',
                  dot_pitch_mm: 2.0,
                  knit_amplitude_mm: halftone.knit_amplitude_mm || 0.24,
                })
              }
            >
              <div className="te-finish-diagram knit-diag">
                <span />
                <i />
                <span />
              </div>
              <span className="te-finish-title">Knit+Bead</span>
              <span className="te-finish-sub">Ridge-locked</span>
            </button>
          </div>

          <div className="te-slider-row">
            <div className="te-slider-top">
              <span>
                {halftone.style === 'layer_weave'
                  ? 'Stitch Cell Pitch'
                  : 'Column / Bead Pitch'}
              </span>
              <span className="te-val">{halftone.dot_pitch_mm.toFixed(1)} mm</span>
            </div>
            <input
              type="range"
              min={1.0}
              max={3.5}
              step={0.1}
              value={halftone.dot_pitch_mm}
              onChange={(e) =>
                onChangeHalftone({ dot_pitch_mm: Number(e.target.value) })
              }
            />
          </div>

          <div className="te-slider-row">
            <div className="te-slider-top">
              <span>
                {ams.filaments.length === 1
                  ? 'Sculptural Relief Depth'
                  : halftone.style === 'layer_weave'
                  ? 'Track Tuck Offset'
                  : 'Pearl Protrusion'}
              </span>
              <span className="te-val">{halftone.relief_depth_mm.toFixed(2)} mm</span>
            </div>
            <input
              type="range"
              min={0.18}
              max={0.85}
              step={0.02}
              value={halftone.relief_depth_mm}
              onChange={(e) =>
                onChangeHalftone({ relief_depth_mm: Number(e.target.value) })
              }
            />
          </div>

          {halftone.style === 'knit_beads' && (
            <div className="te-slider-row">
              <div className="te-slider-top">
                <span>Knit Ground Ridge Amp</span>
                <span className="te-val">
                  {(halftone.knit_amplitude_mm ?? 0.24).toFixed(2)} mm
                </span>
              </div>
              <input
                type="range"
                min={0.10}
                max={0.50}
                step={0.02}
                value={halftone.knit_amplitude_mm ?? 0.24}
                onChange={(e) =>
                  onChangeHalftone({ knit_amplitude_mm: Number(e.target.value) })
                }
              />
            </div>
          )}

          {ams.filaments.length > 1 && (
            <div className="te-slider-row">
              <div className="te-slider-top">
                <span>Ordered Halftone Shading (0% = Solid)</span>
                <span className="te-val">{Math.round(halftone.gradient_dither * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.0}
                max={1.0}
                step={0.05}
                value={halftone.gradient_dither}
                onChange={(e) =>
                  onChangeHalftone({ gradient_dither: Number(e.target.value) })
                }
              />
            </div>
          )}

          {(halftone.style === 'beaded_dots' || halftone.style === 'knit_beads') && (
            <div className="te-field">
              <span className="te-field-label">Column Stacking</span>
              <select
                className="te-select"
                value={halftone.dot_alignment}
                onChange={(e) =>
                  onChangeHalftone({ dot_alignment: e.target.value as DotAlignment })
                }
              >
                <option value="aligned_knit">Vertical Stacked Columns (Knit Ref)</option>
                <option value="staggered_halftone">Brick-Staggered Rows</option>
              </select>
            </div>
          )}
        </div>

        {/* 04. BAMBU LAB AMS FILAMENT SPOOLS (1 to 4 SPOOLS) */}
        <div className="te-module">
          <div className="te-module-head">
            <span>
              <strong className="te-idx-inline">04</strong> Bambu AMS Spools
            </span>
            {ams.filaments.length < 4 && (
              <button className="te-text-btn" onClick={addAmsSlot}>
                <Plus size={11} /> add spool
              </button>
            )}
          </div>

          {/* 1-Click Spool Count / Image Auto-Match */}
          <div className="te-automatch-bar">
            <span className="te-mono-xs">
              {patternSource === 'procedural' ? 'spools:' : 'match img:'}
            </span>
            <div className="te-automatch-btns">
              {([1, 2, 3, 4] as const).map((cnt) => (
                <button
                  key={cnt}
                  className={ams.filaments.length === cnt ? 'active' : ''}
                  onClick={() => onAutoMatchBambuSpools(cnt)}
                  title={
                    cnt === 1
                      ? '1-Spool Monochrome Sculptural Relief (0 AMS swaps)'
                      : `Use ${cnt} official Bambu spools`
                  }
                >
                  {cnt === 1 ? '1 mono' : `${cnt}`}
                </button>
              ))}
            </div>
          </div>

          {/* 4-Spool AMS Bay */}
          <div className="te-ams-bays">
            {[0, 1, 2, 3].map((slotIdx) => {
              const fil = ams.filaments[slotIdx];
              if (!fil) {
                return (
                  <button
                    key={slotIdx}
                    className="te-spool-bay empty"
                    onClick={addAmsSlot}
                    title="Add Bambu AMS spool"
                  >
                    <span className="te-bay-id">A{slotIdx + 1}</span>
                    <span className="te-bay-plus">+</span>
                  </button>
                );
              }
              const isSelected = showSwatchPicker && slotIdx === activeSlotIdx;
              return (
                <div
                  key={slotIdx}
                  className={`te-spool-bay ${isSelected ? 'selected' : ''}`}
                  onClick={() => {
                    if (showSwatchPicker && slotIdx === activeSlotIdx) {
                      setShowSwatchPicker(false);
                    } else {
                      setSelectedSlotIdx(slotIdx);
                      setCatalogSeries(fil.series);
                      setShowSwatchPicker(true);
                    }
                  }}
                >
                  <div className="te-bay-top">
                    <span className="te-bay-id">A{fil.slot}</span>
                    {ams.filaments.length > 1 && (
                      <button
                        className="te-bay-del"
                        onClick={(e) => removeAmsSlot(slotIdx, e)}
                        title="Remove spool"
                      >
                        <Trash2 size={10} />
                      </button>
                    )}
                  </div>
                  <span
                    className="te-spool-disc"
                    style={{ backgroundColor: fil.hex }}
                  />
                  <span className="te-bay-name">{fil.name}</span>
                  <span className="te-bay-series">
                    {fil.series === 'Bambu PLA Matte' ? 'Matte' : 'Basic'}
                  </span>
                </div>
              );
            })}
          </div>

          {/* Collapsible Official Bambu 55-Color Swatch Selector */}
          {showSwatchPicker && activeSlot && (
            <div className="te-swatch-tray">
              <div className="te-swatch-tray-top">
                <span>
                  A{activeSlot.slot} · <strong>{activeSlot.name}</strong> ({activeSlot.hex})
                </span>
                <button
                  className="te-text-btn"
                  onClick={() => setShowSwatchPicker(false)}
                >
                  done
                </button>
              </div>
              <div className="te-seg compact">
                <button
                  className={catalogSeries === 'Bambu PLA Matte' ? 'active' : ''}
                  onClick={() => setCatalogSeries('Bambu PLA Matte')}
                >
                  PLA Matte (25)
                </button>
                <button
                  className={catalogSeries === 'Bambu PLA Basic' ? 'active' : ''}
                  onClick={() => setCatalogSeries('Bambu PLA Basic')}
                >
                  PLA Basic (30)
                </button>
              </div>
              <div className="te-swatch-dots">
                {catalogList.map((opt) => {
                  const isMatch =
                    activeSlot.name === opt.name && activeSlot.series === opt.series;
                  const isLight =
                    opt.hex === '#FFFFFF' ||
                    opt.hex === '#F7E6DE' ||
                    opt.hex === '#F4EE2A' ||
                    opt.hex === '#F7D959' ||
                    opt.hex === '#E8DBB7';
                  return (
                    <button
                      key={opt.id}
                      className={`te-swatch-dot ${isMatch ? 'selected' : ''}`}
                      style={{ backgroundColor: opt.hex }}
                      title={`${opt.series} — ${opt.name} (${opt.hex})`}
                      onClick={() => assignBambuFilamentToSlot(activeSlotIdx, opt)}
                    >
                      {isMatch && (
                        <Check
                          size={11}
                          color={isLight ? '#141413' : '#ffffff'}
                          strokeWidth={3}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <button
            className="te-disclosure"
            onClick={() => setShowPalettes(!showPalettes)}
          >
            {showPalettes ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            <span>Bambu Filament Combos & Color Mixing</span>
          </button>

          {showPalettes && (
            <div className="te-drawer-body">
              <div className="te-combo-grid">
                {AMS_PALETTE_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    className="te-combo-btn"
                    onClick={() => applyPalettePreset(p)}
                  >
                    <div className="te-combo-swatches">
                      {p.filaments.map((f) => (
                        <span
                          key={f.slot}
                          style={{ backgroundColor: f.hex }}
                        />
                      ))}
                    </div>
                    <span className="te-combo-name">{p.label}</span>
                  </button>
                ))}
              </div>

              <div className="te-field">
                <span className="te-field-label">Color Unmixing Method</span>
                <select
                  className="te-select"
                  value={ams.palette_mode}
                  onChange={(e) =>
                    onChangeAms({ palette_mode: e.target.value as PaletteMode })
                  }
                >
                  <option value="monochrome">1-Spool Sculptural Relief (0 Swaps)</option>
                  <option value="duotone">2-Spool Duotone Contrast (A1–A2)</option>
                  <option value="custom">Multi-Spool Color Affinity (2–4 Spools)</option>
                  <option value="cmyw">4-Spool Bambu CMYK + Jade White</option>
                  <option value="cmyk">4-Spool Bambu CMYK + Black</option>
                </select>
              </div>
            </div>
          )}
        </div>

        {/* 05. BAMBU LAB PRINTER, ENVELOPE CHECK & DIRECT SEND */}
        <div className="te-module">
          <div className="te-module-head">
            <span>
              <strong className="te-idx-inline">05</strong> Bambu Lab Output
            </span>
            <span className="te-led-status">
              <i className={bambuInstalled ? 'on' : ''} />
              {bambuInstalled ? 'Bambu Studio Ready' : '3MF Export'}
            </span>
          </div>

          <div className="te-grid-2">
            <div className="te-field">
              <span className="te-field-label">Machine</span>
              <select
                className="te-select"
                value={printer.printer_model}
                onChange={(e) => onChangePrinter({ printer_model: e.target.value })}
              >
                {printerChoices.map((pm) => {
                  const vol = BAMBU_PRINTER_VOLUMES.find((v) => v.model === pm);
                  return (
                    <option key={pm} value={pm}>
                      {vol ? vol.label : pm.replace('Bambu Lab ', '')}
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="te-field">
              <span className="te-field-label">Resolution</span>
              <select
                className="te-select"
                value={`${printer.nozzle_mm}_${printer.layer_height_mm}`}
                onChange={(e) => {
                  const [noz, lh] = e.target.value.split('_').map(Number);
                  onChangePrinter({ nozzle_mm: noz, layer_height_mm: lh });
                }}
              >
                <option value="0.4_0.16">0.4mm · 0.16mm Fine</option>
                <option value="0.4_0.2">0.4mm · 0.20mm Std</option>
                <option value="0.4_0.12">0.4mm · 0.12mm Ultra</option>
                <option value="0.2_0.12">0.2mm · 0.12mm Micro</option>
                <option value="0.6_0.24">0.6mm · 0.24mm Bold</option>
              </select>
            </div>
          </div>

          {/* Live Build Envelope Validation Badge */}
          <div className={`te-envelope-bar ${fitsPlate ? 'ok' : 'warn'}`}>
            {fitsPlate ? <Check size={12} /> : <AlertTriangle size={12} />}
            <span>
              {fitsPlate
                ? `FITS ${volumeSpec.label} · ${Math.round(envelopeDimsMm.width)}×${Math.round(
                    envelopeDimsMm.depth
                  )}×${Math.round(envelopeDimsMm.height)} mm`
                : `EXCEEDS ${volumeSpec.x_mm}×${volumeSpec.y_mm}×${volumeSpec.z_mm} mm PLATE`}
            </span>
          </div>

          <button
            className="te-disclosure"
            onClick={() => setShowAdvPrint(!showAdvPrint)}
          >
            {showAdvPrint ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            <span>Pipeline, Prime Tower & Nozzleboss Flow</span>
          </button>

          {showAdvPrint && (
            <div className="te-drawer-body">
              <div className="te-field">
                <span className="te-field-label">Export Mode</span>
                <select
                  className="te-select"
                  value={printer.export_mode}
                  onChange={(e) =>
                    onChangePrinter({ export_mode: e.target.value as ExportMode })
                  }
                >
                  <option value="bambu_3mf">Bambu Multi-Color .3MF Project</option>
                  <option value="bambu_sliced_nozzleboss_3mf">
                    Pre-Sliced Nozzleboss Flow .gcode.3mf
                  </option>
                </select>
              </div>

              <label className="te-check-row">
                <span>AMS Prime Tower & Flush-to-Infill</span>
                <input
                  type="checkbox"
                  checked={printer.prime_tower}
                  onChange={(e) => onChangePrinter({ prime_tower: e.target.checked })}
                />
              </label>

              <div className="te-slider-row">
                <div className="te-slider-top">
                  <span>Solid Base Layers</span>
                  <span className="te-val">{halftone.base_solid_layers}</span>
                </div>
                <input
                  type="range"
                  min={2}
                  max={10}
                  step={1}
                  value={halftone.base_solid_layers}
                  onChange={(e) =>
                    onChangeHalftone({ base_solid_layers: Number(e.target.value) })
                  }
                />
              </div>

              {printer.export_mode === 'bambu_sliced_nozzleboss_3mf' && (
                <div className="te-grid-2">
                  <div className="te-slider-row">
                    <div className="te-slider-top">
                      <span>Min Flow</span>
                      <span className="te-val">{halftone.min_flow.toFixed(2)}×</span>
                    </div>
                    <input
                      type="range"
                      min={0.35}
                      max={0.95}
                      step={0.05}
                      value={halftone.min_flow}
                      onChange={(e) =>
                        onChangeHalftone({ min_flow: Number(e.target.value) })
                      }
                    />
                  </div>
                  <div className="te-slider-row">
                    <div className="te-slider-top">
                      <span>Max Flow</span>
                      <span className="te-val">{halftone.max_flow.toFixed(2)}×</span>
                    </div>
                    <input
                      type="range"
                      min={1.0}
                      max={1.65}
                      step={0.05}
                      value={halftone.max_flow}
                      onChange={(e) =>
                        onChangeHalftone({ max_flow: Number(e.target.value) })
                      }
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Hardware Action Keys */}
          <div className="te-actions">
            <button
              className="te-btn-primary"
              disabled={exporting !== 'none'}
              onClick={onOpenInBambuStudio}
            >
              <span className="te-orange-dot" />
              {exporting === 'open_bambu' ? (
                <>
                  <Loader2 size={15} className="te-spin" />
                  <span>Compiling Plate...</span>
                </>
              ) : (
                <>
                  <span>
                    {isTestCubeMode ? 'Send Test Cube to Bambu' : 'Open in Bambu Studio'}
                  </span>
                  <ExternalLink size={14} />
                </>
              )}
            </button>

            <div className="te-grid-2">
              <button
                className={`te-btn-secondary ${isTestCubeMode ? 'te-btn-active-outline' : ''}`}
                onClick={onToggleTestCube}
                title="Toggle 36×36×32 mm calibration cube using your active settings"
              >
                <Box size={13} />
                <span>{isTestCubeMode ? 'Full Shape' : 'Test Cube'}</span>
              </button>

              <button
                className="te-btn-secondary"
                disabled={exporting !== 'none'}
                onClick={onExportDownload}
              >
                {exporting === 'download' ? (
                  <>
                    <Loader2 size={13} className="te-spin" />
                    <span>Building...</span>
                  </>
                ) : (
                  <>
                    <Download size={13} />
                    <span>
                      {printer.export_mode === 'bambu_sliced_nozzleboss_3mf'
                        ? '.gcode.3mf'
                        : 'Save .3MF'}
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>

          {exportError && <div className="te-alert-error">{exportError}</div>}

          {lastResult && (
            <div className="te-result-box">
              <div className="te-result-top">
                <strong>
                  {lastResult.launched_bambu_studio ? 'Opened in Bambu Studio' : 'Plate Compiled'}
                </strong>
                <span className="te-mono-xs">{lastResult.elapsed_sec}s</span>
              </div>
              <div className="te-result-meta">
                {lastResult.stats.filament_parts} spool
                {lastResult.stats.filament_parts === 1 ? '' : 's'} · {lastResult.stats.layer_count}{' '}
                layers · {lastResult.stats.total_triangles.toLocaleString()} tris
              </div>
              <div className="te-result-links">
                <a href={lastResult.download_url} download={lastResult.filename}>
                  <Download size={11} /> {lastResult.filename}
                </a>
                {lastResult.gcode_download_url && lastResult.gcode_filename && (
                  <a href={lastResult.gcode_download_url} download={lastResult.gcode_filename}>
                    <Download size={11} /> .gcode
                  </a>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
};
