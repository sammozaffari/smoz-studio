import React, { useMemo, useState } from 'react';
import { Check, Plus, Search } from 'lucide-react';
import {
  ALL_BAMBU_FILAMENTS,
  AMS_PALETTE_PRESETS,
  AmsConfig,
  AmsPalettePreset,
  BAMBU_PLA_BASIC_CATALOG,
  BAMBU_PLA_MATTE_CATALOG,
  BambuFilamentOption,
  BambuFilamentSeries,
} from '../types';

interface Props {
  ams: AmsConfig;
  onChangeAms: (patch: Partial<AmsConfig>) => void;
}

export const FilamentLibraryView: React.FC<Props> = ({ ams, onChangeAms }) => {
  const [targetSlotIdx, setTargetSlotIdx] = useState<number>(0);
  const [seriesFilter, setSeriesFilter] = useState<'all' | BambuFilamentSeries>('all');
  const [search, setSearch] = useState<string>('');

  const safeSlotIdx = Math.min(targetSlotIdx, Math.max(0, ams.filaments.length - 1));

  const catalog = useMemo(() => {
    const base =
      seriesFilter === 'Bambu PLA Matte'
        ? BAMBU_PLA_MATTE_CATALOG
        : seriesFilter === 'Bambu PLA Basic'
        ? BAMBU_PLA_BASIC_CATALOG
        : ALL_BAMBU_FILAMENTS;
    const q = search.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (f) =>
        f.name.toLowerCase().includes(q) ||
        f.series.toLowerCase().includes(q) ||
        f.hex.toLowerCase().includes(q)
    );
  }, [seriesFilter, search]);

  const assignToActiveSlot = (opt: BambuFilamentOption) => {
    const next = ams.filaments.map((f, i) =>
      i === safeSlotIdx ? { ...f, name: opt.name, series: opt.series, hex: opt.hex } : f
    );
    onChangeAms({ filaments: next });
  };

  const addSlotWithFilament = (opt: BambuFilamentOption) => {
    if (ams.filaments.length >= 4) {
      assignToActiveSlot(opt);
      return;
    }
    const next = [
      ...ams.filaments,
      { slot: ams.filaments.length + 1, name: opt.name, series: opt.series, hex: opt.hex },
    ];
    onChangeAms({
      filaments: next,
      palette_mode: next.length === 2 ? 'duotone' : 'custom',
    });
    setTargetSlotIdx(next.length - 1);
  };

  const applyPreset = (p: AmsPalettePreset) => {
    onChangeAms({
      palette_mode: p.palette_mode,
      filaments: p.filaments.map((f) => ({ ...f })),
    });
    setTargetSlotIdx(0);
  };

  return (
    <div className="smoz-page">
      <div className="smoz-page-head">
        <div>
          <div className="smoz-breadcrumb">Official Bambu Lab Catalog</div>
          <h1 className="smoz-h1">Filament library</h1>
        </div>
        <div className="smoz-head-actions">
          <div className="smoz-search-input">
            <Search size={13} />
            <input
              type="text"
              placeholder="Search 55 official Bambu filaments..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="smoz-filter-bar">
            {(
              [
                ['all', 'All (55)'],
                ['Bambu PLA Matte', 'PLA Matte (25)'],
                ['Bambu PLA Basic', 'PLA Basic (30)'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                className={seriesFilter === id ? 'active' : ''}
                onClick={() => setSeriesFilter(id)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Active AMS Bay Selector */}
      <section className="smoz-section">
        <div className="smoz-section-head">
          <h2 className="smoz-h2">Active AMS rack (click a slot to load filament)</h2>
        </div>
        <div className="smoz-ams-strip">
          {ams.filaments.map((fil, idx) => (
            <button
              key={idx}
              className={`smoz-ams-slot-card ${idx === safeSlotIdx ? 'active' : ''}`}
              onClick={() => setTargetSlotIdx(idx)}
            >
              <span className="smoz-ams-slot-color" style={{ backgroundColor: fil.hex }} />
              <div className="smoz-ams-slot-meta">
                <strong>
                  Slot A{fil.slot} · {fil.name}
                </strong>
                <span>
                  {fil.series} · {fil.hex}
                </span>
              </div>
            </button>
          ))}
          {ams.filaments.length < 4 && (
            <button
              className="smoz-ams-slot-card empty"
              onClick={() => addSlotWithFilament(BAMBU_PLA_MATTE_CATALOG[0])}
            >
              <Plus size={16} />
              <span>Add Slot A{ams.filaments.length + 1}</span>
            </button>
          )}
        </div>
      </section>

      {/* Curated Bambu Palettes */}
      <section className="smoz-section">
        <h2 className="smoz-h2">Curated AMS palettes</h2>
        <div className="smoz-palettes-row">
          {AMS_PALETTE_PRESETS.map((p) => (
            <button
              key={p.id}
              className="smoz-palette-card"
              onClick={() => applyPreset(p)}
            >
              <div className="smoz-palette-bars">
                {p.filaments.map((f) => (
                  <span key={f.slot} style={{ backgroundColor: f.hex }} />
                ))}
              </div>
              <strong>{p.label}</strong>
              <span>{p.subtitle}</span>
            </button>
          ))}
        </div>
      </section>

      {/* Full 55-Color Official Bambu Grid */}
      <section className="smoz-section">
        <h2 className="smoz-h2">
          Bambu spools <sup>{catalog.length}</sup>
        </h2>
        <div className="smoz-library-grid">
          {catalog.map((opt) => {
            const assignedIdx = ams.filaments.findIndex(
              (f) => f.name === opt.name && f.series === opt.series
            );
            const isLight = ['#FFFFFF', '#F7E6DE', '#F4EE2A', '#F7D959', '#E8DBB7'].includes(
              opt.hex
            );
            return (
              <button
                key={opt.id}
                className={`smoz-spool-tile ${assignedIdx >= 0 ? 'loaded' : ''}`}
                onClick={() => assignToActiveSlot(opt)}
              >
                <div className="smoz-spool-swatch" style={{ backgroundColor: opt.hex }}>
                  {assignedIdx >= 0 && (
                    <span
                      className="smoz-spool-badge"
                      style={{
                        color: isLight ? '#111' : '#fff',
                        borderColor: isLight ? 'rgba(0,0,0,0.25)' : 'rgba(255,255,255,0.45)',
                      }}
                    >
                      <Check size={10} /> A{assignedIdx + 1}
                    </span>
                  )}
                </div>
                <div className="smoz-spool-info">
                  <strong>{opt.name}</strong>
                  <span>{opt.series.replace('Bambu ', '')}</span>
                  <code>{opt.hex}</code>
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
};
