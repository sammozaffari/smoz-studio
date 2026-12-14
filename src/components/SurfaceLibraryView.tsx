import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Copy, Plus, Sparkles, Trash2, Upload } from 'lucide-react';
import {
  PATTERN_COLLECTION,
  PatternCollectionEntry,
} from '../presets/patternCollection';
import { SavedPatternItem, StudioConfig } from '../types';
import { evaluateProceduralPattern } from '../engine/clientPreviewEngine';

interface Props {
  savedPatterns: SavedPatternItem[];
  onOpenCollectionEntry: (entry: PatternCollectionEntry, targetTab?: 'pattern_designer' | 'image_studio') => void;
  onOpenSavedPattern: (item: SavedPatternItem, targetTab?: 'pattern_designer' | 'image_studio') => void;
  onDuplicateSavedPattern: (item: SavedPatternItem, e: React.MouseEvent) => void;
  onDeleteSavedPattern: (id: string, e: React.MouseEvent) => void;
  onStartBlankDraft: () => void;
  onStartImageStudio: () => void;
}

/** Crisp 2D Swatch + 3D Form Silhouette Miniature rendered onto a canvas */
const PatternPreviewThumb: React.FC<{
  config?: StudioConfig;
  entry?: PatternCollectionEntry;
  showMiniForm?: boolean;
}> = ({ config, entry, showMiniForm = true }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);

    const swatchW = showMiniForm ? Math.round(W * 0.62) : W;
    const filaments = config ? config.ams.filaments : entry?.filaments || [];
    const colors = filaments.map((f) => f.hex);
    if (colors.length === 0) colors.push('#141413');

    const drawDraftTile = (
      x0: number,
      y0: number,
      tw: number,
      th: number,
      repX: number,
      repY: number
    ) => {
      const draft = config ? config.mapping.draft : entry?.draft;
      const source = config
        ? config.mapping.pattern_source
        : entry?.category === 'procedural'
        ? 'procedural'
        : entry?.category === 'photo'
        ? 'image'
        : 'draft';

      if (source === 'draft' && draft) {
        if (draft.optical_mode === 'layered_check') {
          const cGround = colors[0] || '#A3D8E1';
          const cCol = colors[1] || '#F7D959';
          const cBand = colors[2] || colors[0] || '#FFFFFF';
          ctx.fillStyle = cGround;
          ctx.fillRect(x0, y0, tw, th);
          // Columns
          const cols = 4;
          const cw = tw / cols;
          for (let c = 0; c < cols; c++) {
            if (c % 2 === 1) {
              ctx.fillStyle = cCol;
              ctx.fillRect(x0 + c * cw, y0, cw, th);
            }
          }
          // Band
          const by = y0 + th * 0.25;
          const bh = th * 0.5;
          ctx.fillStyle = cBand;
          ctx.fillRect(x0, by, tw, bh);
          // Optical crossing lines inside column overlaps
          const edgeH = bh * 0.16;
          for (let c = 0; c < cols; c++) {
            if (c % 2 === 1) {
              ctx.fillStyle = cCol;
              for (let ly = by + edgeH; ly < by + bh - edgeH; ly += 3) {
                ctx.fillRect(x0 + c * cw, ly, cw, 1.3);
              }
            }
          }
          return;
        }
        if (draft.optical_mode === 'optical_fade') {
          const c0 = colors[0] || '#5E43B7';
          const c1 = colors[1] || '#E8AFCF';
          for (let py = 0; py < th; py += 2) {
            const vn = py / Math.max(1, th);
            const p = 0.5 - 0.5 * Math.cos(2 * Math.PI * vn);
            const seq = (((py / 2) * 7) % 16) / 16;
            ctx.fillStyle = seq < p ? c1 : c0;
            ctx.fillRect(x0, y0 + py, tw, 2);
          }
          return;
        }

        const cols = Math.max(1, draft.columns);
        const courses = Math.max(1, draft.courses);
        const totalC = cols * repX;
        const totalR = courses * repY;
        const cellW = tw / totalC;
        const cellH = th / totalR;

        for (let r = 0; r < totalR; r++) {
          const courseIdx = courses - 1 - (r % courses);
          const row = draft.cells[courseIdx] || [0];
          for (let c = 0; c < totalC; c++) {
            const slot = (row[c % cols] ?? 0) % colors.length;
            ctx.fillStyle = colors[slot];
            ctx.fillRect(
              x0 + c * cellW,
              y0 + r * cellH,
              Math.ceil(cellW + 0.4),
              Math.ceil(cellH + 0.4)
            );
          }
        }
        return;
      }

      if (source === 'procedural') {
        const proc = config ? config.mapping.procedural : entry?.procedural;
        if (proc) {
          const imgD = ctx.createImageData(Math.max(1, Math.round(tw)), Math.max(1, Math.round(th)));
          const c0Hex = colors[0] || '#111111';
          const c1Hex = colors[1] || '#D4D2CA';
          const parseHex = (h: string) => [
            parseInt(h.slice(1, 3), 16) || 20,
            parseInt(h.slice(3, 5), 16) || 20,
            parseInt(h.slice(5, 7), 16) || 20,
          ];
          const [r0, g0, b0] = parseHex(c0Hex);
          const [r1, g1, b1] = colors.length >= 2 ? parseHex(c1Hex) : [Math.min(255, r0 + 135), Math.min(255, g0 + 135), Math.min(255, b0 + 135)];
          const iw = imgD.width;
          const ih = imgD.height;
          for (let py = 0; py < ih; py++) {
            const v = 1 - py / ih;
            for (let px = 0; px < iw; px++) {
              const u = px / iw;
              const val = evaluateProceduralPattern(u * 0.5, v * 0.5, proc);
              const o = (py * iw + px) * 4;
              imgD.data[o] = Math.round(r0 * (1 - val) + r1 * val);
              imgD.data[o + 1] = Math.round(g0 * (1 - val) + g1 * val);
              imgD.data[o + 2] = Math.round(b0 * (1 - val) + b1 * val);
              imgD.data[o + 3] = 255;
            }
          }
          ctx.putImageData(imgD, Math.round(x0), Math.round(y0));
          return;
        }
      }

      // Photo thumbnail fallback
      const imgUrl = config ? config.mapping.image_data_url : entry?.image_data_url;
      ctx.fillStyle = colors[0] || '#E8DBB7';
      ctx.fillRect(x0, y0, tw, th);
      if (imgUrl) {
        const im = new Image();
        im.crossOrigin = 'anonymous';
        im.onload = () => {
          ctx.save();
          ctx.beginPath();
          ctx.rect(x0, y0, tw, th);
          ctx.clip();
          ctx.drawImage(im, x0, y0, tw, th);
          ctx.restore();
        };
        im.src = imgUrl;
      } else {
        // Stylized woven motif placeholder for procedural-generated artworks
        ctx.fillStyle = colors[1] || '#DE4343';
        for (let py = 0; py < th; py += 6) {
          for (let px = 0; px < tw; px += 6) {
            if (((px / 6 + py / 6) | 0) % 2 === 0) {
              ctx.fillRect(x0 + px, y0 + py, 4, 4);
            }
          }
        }
      }
    };

    // 1. Draw main 2D repeat swatch on left
    drawDraftTile(0, 0, swatchW, H, 2, 2);

    // Subtle hairline around swatch
    ctx.strokeStyle = 'rgba(0,0,0,0.1)';
    ctx.lineWidth = 1;
    ctx.strokeRect(0.5, 0.5, swatchW - 1, H - 1);

    // 2. Draw crisp miniature 3D form preview on right (matching Lab Studio's dual-preview cards!)
    if (showMiniForm) {
      const fx = swatchW + 8;
      const fw = W - fx - 4;
      const preset = config ? config.shape.preset : entry?.preset || 'cylinder';
      const cx = fx + fw * 0.5;
      const cy = H * 0.52;

      ctx.save();
      ctx.beginPath();
      if (preset === 'test_cube') {
        const s = Math.min(fw * 0.72, H * 0.56);
        ctx.rect(cx - s * 0.5, cy - s * 0.45, s, s * 0.9);
      } else if (preset === 'flat_swatch') {
        const rw = fw * 0.86;
        const rh = H * 0.34;
        ctx.rect(cx - rw * 0.5, cy - rh * 0.5, rw, rh);
      } else if (preset === 'hourglass') {
        const rx = fw * 0.36;
        const ry = H * 0.38;
        ctx.moveTo(cx - rx, cy - ry);
        ctx.quadraticCurveTo(cx - rx * 0.42, cy, cx - rx, cy + ry);
        ctx.lineTo(cx + rx, cy + ry);
        ctx.quadraticCurveTo(cx + rx * 0.42, cy, cx + rx, cy - ry);
        ctx.closePath();
      } else if (preset === 'folk_vase' || preset === 'hex_vessel') {
        const rx = fw * 0.36;
        const ry = H * 0.4;
        ctx.moveTo(cx - rx * 0.65, cy - ry);
        ctx.quadraticCurveTo(cx - rx * 1.15, cy, cx - rx * 0.65, cy + ry);
        ctx.lineTo(cx + rx * 0.65, cy + ry);
        ctx.quadraticCurveTo(cx + rx * 1.15, cy, cx + rx * 0.65, cy - ry);
        ctx.closePath();
      } else {
        const rx = fw * 0.3;
        const ry = H * 0.41;
        ctx.roundRect(cx - rx, cy - ry, rx * 2, ry * 2, 4);
      }
      ctx.clip();
      drawDraftTile(fx, 4, fw, H - 8, 2, 2);

      // Cylindrical lighting shading overlay so miniature form reads cleanly as 3D
      const grad = ctx.createLinearGradient(fx, 0, fx + fw, 0);
      grad.addColorStop(0, 'rgba(0,0,0,0.22)');
      grad.addColorStop(0.32, 'rgba(255,255,255,0.14)');
      grad.addColorStop(0.7, 'rgba(0,0,0,0.03)');
      grad.addColorStop(1, 'rgba(0,0,0,0.26)');
      ctx.fillStyle = grad;
      ctx.fillRect(fx, 0, fw, H);
      ctx.restore();
    }
  }, [config, entry, showMiniForm]);

  return (
    <canvas
      ref={canvasRef}
      width={showMiniForm ? 260 : 200}
      height={showMiniForm ? 124 : 104}
      className="smoz-thumb-canvas"
    />
  );
};

export const SurfaceLibraryView: React.FC<Props> = ({
  savedPatterns,
  onOpenCollectionEntry,
  onOpenSavedPattern,
  onDuplicateSavedPattern,
  onDeleteSavedPattern,
  onStartBlankDraft,
  onStartImageStudio,
}) => {
  const [filter, setFilter] = useState<'all' | 'weave_draft' | 'optical' | 'procedural' | 'photo'>(
    'all'
  );

  const filtered =
    filter === 'all'
      ? PATTERN_COLLECTION
      : PATTERN_COLLECTION.filter((e) => e.category === filter);

  return (
    <div className="smoz-page">
      <div className="smoz-page-head">
        <div>
          <div className="smoz-breadcrumb">Surface library</div>
          <h1 className="smoz-h1">Pattern design</h1>
        </div>
        <div className="smoz-head-actions">
          <button className="smoz-btn" onClick={onStartImageStudio}>
            <Upload size={13} />
            <span>Photo / 3D Mesh</span>
          </button>
          <button className="smoz-btn smoz-btn-black" onClick={onStartBlankDraft}>
            <Plus size={13} />
            <span>New pattern</span>
          </button>
        </div>
      </div>

      {/* First-Time User 3-Step Workflow Guide */}
      <div className="smoz-workflow-strip">
        <div className="smoz-step-chip">
          <span className="smoz-step-num">01</span>
          <span>Pick or paint a pattern</span>
        </div>
        <ArrowRight size={13} className="smoz-step-arrow" />
        <div className="smoz-step-chip">
          <span className="smoz-step-num">02</span>
          <span>Apply to any 3D shape or STL</span>
        </div>
        <ArrowRight size={13} className="smoz-step-arrow" />
        <div className="smoz-step-chip">
          <span className="smoz-step-num">03</span>
          <span>Test on Swatch bench &amp; export .3MF for Bambu</span>
        </div>
      </div>

      {/* Start a pattern */}
      <section className="smoz-section">
        <h2 className="smoz-h2">Start a pattern</h2>
        <div className="smoz-start-row">
          <button className="smoz-start-card" onClick={onStartBlankDraft}>
            <div className="smoz-start-art smoz-art-grid" />
            <strong>Blank repeat draft</strong>
            <span>Paint Columns × Courses from scratch</span>
          </button>

          <button
            className="smoz-start-card"
            onClick={() =>
              onOpenCollectionEntry(
                PATTERN_COLLECTION.find((e) => e.id === 'layered_check_optical')!,
                'pattern_designer'
              )
            }
          >
            <div className="smoz-start-art smoz-art-optical" />
            <strong>Optical layered check</strong>
            <span>Alternating 0.20 mm crossing lines</span>
          </button>

          <button className="smoz-start-card" onClick={onStartImageStudio}>
            <div className="smoz-start-art smoz-art-photo">
              <Upload size={18} />
            </div>
            <strong>Photo to halftone</strong>
            <span>Map any image or rug onto a 3D form</span>
          </button>

          <button
            className="smoz-start-card"
            onClick={() =>
              onOpenCollectionEntry(
                PATTERN_COLLECTION.find((e) => e.id === 'knit_relief_mono')!,
                'image_studio'
              )
            }
          >
            <div className="smoz-start-art smoz-art-relief">
              <Sparkles size={18} />
            </div>
            <strong>Procedural relief</strong>
            <span>1-spool knit & sculptural textures</span>
          </button>
        </div>
      </section>

      {/* Saved patterns */}
      {savedPatterns.length > 0 && (
        <section className="smoz-section">
          <div className="smoz-section-head">
            <h2 className="smoz-h2">
              Saved patterns <sup>{savedPatterns.length}</sup>
            </h2>
          </div>
          <div className="smoz-saved-grid">
            {savedPatterns.map((item) => (
              <div
                key={item.id}
                className="smoz-saved-card"
                onClick={() => onOpenSavedPattern(item)}
              >
                <PatternPreviewThumb config={item.config} showMiniForm={false} />
                <div className="smoz-card-meta">
                  <div>
                    <div className="smoz-card-title">{item.name}</div>
                    <div className="smoz-card-sub">{item.subtitle}</div>
                  </div>
                  <div className="smoz-card-icons">
                    <button
                      title="Duplicate pattern"
                      onClick={(e) => onDuplicateSavedPattern(item, e)}
                    >
                      <Copy size={12} />
                    </button>
                    <button
                      title="Delete saved pattern"
                      onClick={(e) => onDeleteSavedPattern(item.id, e)}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
                <div className="smoz-card-quickrow">
                  <button
                    className="smoz-card-qbtn"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenSavedPattern(item, 'pattern_designer');
                    }}
                  >
                    Edit pattern
                  </button>
                  <button
                    className="smoz-card-qbtn primary"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenSavedPattern(item, 'image_studio');
                    }}
                  >
                    Apply to shape →
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Pattern collection */}
      <section className="smoz-section">
        <div className="smoz-section-head">
          <h2 className="smoz-h2">
            Pattern collection <sup>{filtered.length}</sup>
          </h2>
          <div className="smoz-filter-bar">
            {(
              [
                ['all', 'All'],
                ['weave_draft', 'Weave drafts'],
                ['optical', 'Optical lines'],
                ['procedural', 'Procedural'],
                ['photo', 'Photo halftone'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                className={filter === id ? 'active' : ''}
                onClick={() => setFilter(id)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="smoz-collection-grid">
          {filtered.map((entry) => (
            <button
              key={entry.id}
              className="smoz-collection-card"
              onClick={() =>
                onOpenCollectionEntry(
                  entry,
                  entry.category === 'weave_draft' || entry.category === 'optical'
                    ? 'pattern_designer'
                    : 'image_studio'
                )
              }
            >
              <PatternPreviewThumb entry={entry} showMiniForm={true} />
              <div className="smoz-card-footer">
                <span className="smoz-card-title">{entry.name}</span>
                <span className="smoz-card-sub">{entry.subtitle}</span>
              </div>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
};
