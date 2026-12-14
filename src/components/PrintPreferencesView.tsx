import React from 'react';
import { Check, AlertTriangle } from 'lucide-react';
import {
  BAMBU_PRINTER_VOLUMES,
  ExportMode,
  HalftoneConfig,
  PrinterConfig,
} from '../types';

interface Props {
  printer: PrinterConfig;
  halftone: HalftoneConfig;
  bambuInstalled: boolean;
  envelopeDimsMm: { width: number; depth: number; height: number };
  onChangePrinter: (patch: Partial<PrinterConfig>) => void;
  onChangeHalftone: (patch: Partial<HalftoneConfig>) => void;
}

export const PrintPreferencesView: React.FC<Props> = ({
  printer,
  halftone,
  bambuInstalled,
  envelopeDimsMm,
  onChangePrinter,
  onChangeHalftone,
}) => {
  const vol =
    BAMBU_PRINTER_VOLUMES.find((v) => v.model === printer.printer_model) ||
    BAMBU_PRINTER_VOLUMES[0];
  const fits =
    envelopeDimsMm.width <= vol.x_mm - 2 &&
    envelopeDimsMm.depth <= vol.y_mm - 2 &&
    envelopeDimsMm.height <= vol.z_mm - 2;

  return (
    <div className="smoz-page">
      <div className="smoz-page-head">
        <div>
          <div className="smoz-breadcrumb">Machine & Fabrication Pipeline</div>
          <h1 className="smoz-h1">Print preferences</h1>
        </div>
        <span className="smoz-host-badge">
          <i className={bambuInstalled ? 'on' : ''} />
          {bambuInstalled ? 'Bambu Studio CLI Connected' : '3MF Export Only'}
        </span>
      </div>

      <div className="smoz-prefs-grid">
        <div className="smoz-pref-card">
          <h2 className="smoz-h2">Bambu Lab machine</h2>
          <label className="smoz-input-field">
            <span>Printer model & build volume</span>
            <select
              value={printer.printer_model}
              onChange={(e) => onChangePrinter({ printer_model: e.target.value })}
            >
              {BAMBU_PRINTER_VOLUMES.map((v) => (
                <option key={v.model} value={v.model}>
                  {v.model} — {v.x_mm} × {v.y_mm} × {v.z_mm} mm
                </option>
              ))}
            </select>
          </label>

          <div className="smoz-bottom-grid-2">
            <label className="smoz-input-field">
              <span>Nozzle diameter</span>
              <select
                value={printer.nozzle_mm}
                onChange={(e) => onChangePrinter({ nozzle_mm: Number(e.target.value) })}
              >
                <option value={0.2}>0.2 mm</option>
                <option value={0.4}>0.4 mm (Standard)</option>
                <option value={0.6}>0.6 mm</option>
              </select>
            </label>
            <label className="smoz-input-field">
              <span>Default layer height</span>
              <select
                value={printer.layer_height_mm}
                onChange={(e) =>
                  onChangePrinter({ layer_height_mm: Number(e.target.value) })
                }
              >
                <option value={0.12}>0.12 mm · Ultra Fine</option>
                <option value={0.16}>0.16 mm · Fine</option>
                <option value={0.2}>0.20 mm · Standard</option>
                <option value={0.24}>0.24 mm · Bold</option>
              </select>
            </label>
          </div>

          <div className={`te-envelope-bar ${fits ? 'ok' : 'warn'}`}>
            {fits ? <Check size={13} /> : <AlertTriangle size={13} />}
            <span>
              Current design ({Math.round(envelopeDimsMm.width)} ×{' '}
              {Math.round(envelopeDimsMm.depth)} × {Math.round(envelopeDimsMm.height)} mm){' '}
              {fits ? `fits inside ${vol.label}` : `exceeds ${vol.label} plate`}
            </span>
          </div>
        </div>

        <div className="smoz-pref-card">
          <h2 className="smoz-h2">Slicer & Nozzleboss flow pipeline</h2>
          <label className="smoz-input-field">
            <span>Export mode</span>
            <select
              value={printer.export_mode}
              onChange={(e) =>
                onChangePrinter({ export_mode: e.target.value as ExportMode })
              }
            >
              <option value="bambu_3mf">Bambu Multi-Color .3MF Project (Recommended)</option>
              <option value="bambu_sliced_nozzleboss_3mf">
                Pre-Sliced Nozzleboss Flow .gcode.3mf
              </option>
            </select>
          </label>

          <label className="te-check-row">
            <span>AMS Prime Tower & Flush-to-Infill</span>
            <input
              type="checkbox"
              checked={printer.prime_tower}
              onChange={(e) => onChangePrinter({ prime_tower: e.target.checked })}
            />
          </label>

          <div className="smoz-slider-line">
            <span className="smoz-slider-label">Solid base layers</span>
            <input
              type="range"
              min={1}
              max={10}
              step={1}
              value={halftone.base_solid_layers}
              onChange={(e) =>
                onChangeHalftone({ base_solid_layers: Number(e.target.value) })
              }
            />
            <span className="smoz-slider-num">{halftone.base_solid_layers}</span>
          </div>

          <div className="smoz-slider-line">
            <span className="smoz-slider-label">Nozzleboss min flow</span>
            <input
              type="range"
              min={0.35}
              max={0.95}
              step={0.05}
              value={halftone.min_flow}
              onChange={(e) => onChangeHalftone({ min_flow: Number(e.target.value) })}
            />
            <span className="smoz-slider-num">{halftone.min_flow.toFixed(2)}×</span>
          </div>

          <div className="smoz-slider-line">
            <span className="smoz-slider-label">Nozzleboss max flow</span>
            <input
              type="range"
              min={1.0}
              max={1.65}
              step={0.05}
              value={halftone.max_flow}
              onChange={(e) => onChangeHalftone({ max_flow: Number(e.target.value) })}
            />
            <span className="smoz-slider-num">{halftone.max_flow.toFixed(2)}×</span>
          </div>
        </div>
      </div>
    </div>
  );
};
