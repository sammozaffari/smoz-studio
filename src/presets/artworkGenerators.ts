/**
 * Built-in high-resolution procedural artwork & folk/knit pattern generators
 * inspired by the 4 uploaded reference prints and m_editat's full-color halftone video.
 */

export interface ArtworkPreset {
  id: string;
  name: string;
  tag: string;
  generateDataUrl: () => string;
}

function createCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

/**
 * 1. Folk Tree, Birds & Stags Tapestry (matches Reference Photos 2 & 3!)
 * Drawn on a crisp pixel-stitch grid with a shaded neck gradient band so both solid
 * silhouettes AND ribbed halftone neck gradients appear just like the reference vases.
 */
export function generateFolkTapestryDataUrl(): string {
  const GW = 96;
  const GH = 128;
  const scale = 8;
  const [c, ctx] = createCanvas(GW * scale, GH * scale);

  const bg = '#F7E6DE'; // Bambu PLA Basic Beige
  const fg = '#BB3D43'; // Bambu PLA Matte Dark Red
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, c.width, c.height);

  const setPx = (gx: number, gy: number, color = fg) => {
    const wx = ((gx % GW) + GW) % GW;
    if (gy < 0 || gy >= GH) return;
    ctx.fillStyle = color;
    ctx.fillRect(wx * scale, gy * scale, scale, scale);
  };

  // Top rim fretwork band (rows 3..13)
  for (let x = 0; x < GW; x++) {
    setPx(x, 2);
    setPx(x, 3);
    setPx(x, 13);
    setPx(x, 14);
  }
  for (let rep = 0; rep < 6; rep++) {
    const bx = rep * 16;
    const motif = [
      [2, 5], [3, 5], [5, 5], [6, 5], [9, 5], [10, 5],
      [1, 6], [4, 6], [7, 6], [8, 6], [11, 6],
      [2, 7], [3, 7], [4, 7], [5, 7], [10, 7], [11, 7], [12, 7],
      [3, 8], [4, 8], [6, 8], [9, 8], [11, 8], [12, 8],
      [2, 9], [3, 9], [4, 9], [5, 9], [10, 9], [11, 9], [12, 9],
      [1, 10], [4, 10], [7, 10], [8, 10], [11, 10],
      [2, 11], [3, 11], [5, 11], [6, 11], [9, 11], [10, 11],
    ];
    for (const [dx, dy] of motif) setPx(bx + dx, dy);
  }

  // Smooth neck gradient zone (rows 15..28) to showcase horizontal rib halftone dithering!
  for (let y = 15; y <= 28; y++) {
    const t = Math.sin(((y - 15) / 13) * Math.PI);
    const r = Math.round(247 + (187 - 247) * t * 0.82);
    const g = Math.round(230 + (61 - 230) * t * 0.82);
    const b = Math.round(222 + (67 - 222) * t * 0.82);
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fillRect(0, y * scale, c.width, scale);
  }

  // Two symmetrical folk panels around the circumference (each 48 cols wide)
  for (let panel = 0; panel < 2; panel++) {
    const cx = panel * 48 + 24;
    const mirrorPx = (dx: number, gy: number) => {
      setPx(cx + dx, gy);
      setPx(cx - dx, gy);
    };

    // Sun / Rosette crest + flanking birds (rows 31..43)
    for (let r = -4; r <= 4; r++) {
      for (let k = -4; k <= 4; k++) {
        const d = Math.abs(r) + Math.abs(k);
        if (d === 4 || d === 5 || d === 1) setPx(cx + k, 37 + r);
      }
    }
    for (let ray = -6; ray <= 6; ray += 3) {
      mirrorPx(Math.abs(ray), 31);
      mirrorPx(Math.abs(ray), 43);
    }

    // Flanking folk birds facing center
    const bird = [
      [11, 34], [12, 34],
      [10, 35], [11, 35], [12, 35], [15, 35], [16, 35], [17, 35],
      [11, 36], [12, 36], [13, 36], [14, 36],
      [11, 37], [12, 37], [13, 37], [15, 37], [16, 37], [17, 37],
      [11, 38], [12, 38], [13, 38],
      [11, 39], [12, 39], [15, 39], [16, 39],
      [12, 40],
    ];
    for (const [dx, gy] of bird) mirrorPx(dx, gy);

    // Horizontal divider stitch line (row 46)
    for (let dx = 4; dx <= 21; dx++) {
      if (dx % 2 === 0) mirrorPx(dx, 46);
      if (dx % 4 === 0) {
        mirrorPx(dx, 45);
        mirrorPx(dx, 47);
      }
    }

    // Central Tree of Life trunk (rows 48..112)
    for (let y = 48; y <= 112; y++) {
      setPx(cx, y);
      if (y % 3 !== 0) mirrorPx(1, y);
    }

    // Diagonal branches with blossom crosses
    const branchStarts = [56, 68, 80, 92];
    branchStarts.forEach((by, bIdx) => {
      const len = 14 - bIdx;
      for (let s = 2; s <= len; s++) {
        mirrorPx(s, by + Math.floor(s * 0.7));
        mirrorPx(s, by + Math.floor(s * 0.7) - 1);
      }
      // Folk blossom cross at tip and mid-branch
      for (const tipS of [Math.floor(len * 0.55), len + 1]) {
        const tx = tipS;
        const ty = by + Math.floor(tipS * 0.7) - 3;
        mirrorPx(tx, ty);
        mirrorPx(tx - 1, ty - 1);
        mirrorPx(tx + 1, ty - 1);
        mirrorPx(tx - 1, ty + 1);
        mirrorPx(tx + 1, ty + 1);
      }
    });

    // Flanking Folk Stags / Deer at base of tree (rows 96..113)
    const stag = [
      // Antlers
      [9, 95], [11, 95], [8, 96], [9, 96], [11, 96], [10, 97], [9, 98],
      // Head & neck
      [8, 99], [9, 99], [10, 99], [9, 100], [10, 100], [10, 101], [10, 102], [11, 103],
      // Spotted body
      [10, 104], [11, 104], [12, 104], [13, 104], [14, 104], [15, 104], [16, 104], [17, 104],
      [10, 105], [12, 105], [14, 105], [16, 105], [17, 105],
      [10, 106], [11, 106], [13, 106], [15, 106], [17, 106],
      [10, 107], [11, 107], [12, 107], [13, 107], [14, 107], [15, 107], [16, 107], [17, 107],
      // Tail
      [18, 103], [18, 104],
      // Four legs
      [10, 108], [12, 108], [15, 108], [17, 108],
      [10, 109], [12, 109], [15, 109], [17, 109],
      [10, 110], [12, 110], [15, 110], [17, 110],
      [10, 111], [12, 111], [15, 111], [17, 111],
      [9, 112], [10, 112], [15, 112], [17, 112],
    ];
    for (const [dx, gy] of stag) mirrorPx(dx, gy);
  }

  // Bottom striped foot border (rows 116..126)
  for (let x = 0; x < GW; x++) {
    setPx(x, 116);
    setPx(x, 117);
    if (x % 2 === 0) {
      for (let y = 119; y <= 124; y++) setPx(x, y);
    }
    setPx(x, 125);
    setPx(x, 126);
  }

  return c.toDataURL('image/png');
}

/**
 * 2. Nordic Knit Squirrel & Hearts Pattern (matches Reference Photo 1!)
 */
export function generateNordicKnitDataUrl(): string {
  const GW = 72;
  const GH = 72;
  const scale = 10;
  const [c, ctx] = createCanvas(GW * scale, GH * scale);

  // Bambu PLA Matte Scarlet Red background, Ivory White knit stitches
  ctx.fillStyle = '#DE4343';
  ctx.fillRect(0, 0, c.width, c.height);

  const setStitch = (gx: number, gy: number) => {
    const wx = ((gx % GW) + GW) % GW;
    if (gy < 0 || gy >= GH) return;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(wx * scale, gy * scale, scale, scale);
  };

  // Top fair-isle geometric crown (rows 2..14)
  for (let x = 0; x < GW; x++) {
    setStitch(x, 2);
    setStitch(x, 14);
    if ((x + 1) % 6 < 3) setStitch(x, 4);
    if (x % 4 === 0 || x % 4 === 1) {
      setStitch(x, 7);
      setStitch(x, 8);
      setStitch(x, 11);
    }
    if ((x + 2) % 8 < 4) {
      setStitch(x, 9);
      setStitch(x, 10);
    }
  }

  // Repeat 2 squirrel + heart medallions around cylinder
  for (let rep = 0; rep < 2; rep++) {
    const ox = rep * 36;
    // Bushy curved squirrel tail (cols 4..12, rows 22..45)
    for (let y = 22; y <= 46; y++) {
      const t = (y - 22) / 24;
      const center = Math.round(7 - 2.5 * Math.sin(t * Math.PI));
      const halfW = Math.round(2.5 + 1.8 * Math.sin(t * Math.PI));
      for (let x = center - halfW; x <= center + halfW; x++) {
        setStitch(ox + x, y);
      }
    }
    // Squirrel body, ears, paws & acorn
    for (let y = 27; y <= 48; y++) {
      for (let x = 12; x <= 23; x++) {
        const dx = (x - 16.5) / 5.2;
        const dy = (y - 39) / 8.5;
        if (dx * dx + dy * dy <= 1.0) setStitch(ox + x, y);
      }
    }
    // Head + pointed ears
    for (let y = 24; y <= 32; y++) {
      for (let x = 16; x <= 23; x++) {
        if ((x - 19.5) ** 2 + (y - 28.5) ** 2 <= 13) setStitch(ox + x, y);
      }
    }
    setStitch(ox + 17, 22);
    setStitch(ox + 17, 23);
    setStitch(ox + 18, 23);
    setStitch(ox + 20, 22);
    setStitch(ox + 20, 23);
    // Eye cutout in Bambu PLA Matte Scarlet Red
    ctx.fillStyle = '#DE4343';
    ctx.fillRect((ox + 21) * scale, 27 * scale, scale, scale);
    // Paws
    setStitch(ox + 24, 36);
    setStitch(ox + 25, 36);
    setStitch(ox + 24, 37);

    // Floating Nordic Heart (cols 24..34, rows 19..30)
    const heart = [
      [26, 20], [27, 20], [31, 20], [32, 20],
      [25, 21], [26, 21], [27, 21], [28, 21], [30, 21], [31, 21], [32, 21], [33, 21],
      [25, 22], [26, 22], [27, 22], [28, 22], [29, 22], [30, 22], [31, 22], [32, 22], [33, 22],
      [26, 23], [27, 23], [28, 23], [29, 23], [30, 23], [31, 23], [32, 23],
      [27, 24], [28, 24], [29, 24], [30, 24], [31, 24],
      [28, 25], [29, 25], [30, 25],
      [29, 26],
    ];
    for (const [hx, hy] of heart) setStitch(ox + hx, hy);

    // Diagonal branch under squirrel (rows 46..56)
    for (let x = 2; x < 34; x++) {
      const by = 46 + Math.floor(x * 0.22);
      setStitch(ox + x, by);
      setStitch(ox + x, by + 1);
      if (x % 6 === 0) {
        setStitch(ox + x, by + 3);
        setStitch(ox + x + 1, by + 4);
      }
    }
  }

  // Bottom snowflake band
  for (let x = 0; x < GW; x++) {
    setStitch(x, 62);
    if (x % 3 === 0) setStitch(x, 65);
    if ((x + 1) % 3 === 0) setStitch(x, 66);
    setStitch(x, 69);
  }

  return c.toDataURL('image/png');
}

/**
 * 3. Pleated Mushroom Lamp Floral Medallion (matches Reference Photo 4!)
 */
export function generateMushroomFloralDataUrl(): string {
  const W = 768;
  const H = 512;
  const [c, ctx] = createCanvas(W, H);

  ctx.fillStyle = '#F7E6DE'; // Bambu PLA Basic Beige
  ctx.fillRect(0, 0, W, H);

  // 6 repeating rose/tulip medallions matching the 6 pleated panels of the mushroom lamp!
  const panels = 6;
  const pw = W / panels;
  ctx.fillStyle = '#DE4343'; // Bambu PLA Matte Scarlet Red
  ctx.strokeStyle = '#DE4343';

  for (let i = 0; i < panels; i++) {
    const cx = (i + 0.5) * pw;
    const cy = H * 0.46;

    // Layered stylized rose petals
    for (let ring = 3; ring >= 1; ring--) {
      const petals = ring * 2 + 3;
      const rad = ring * 13;
      for (let p = 0; p < petals; p++) {
        const ang = (p / petals) * Math.PI * 2 + ring * 0.5;
        const px = cx + Math.cos(ang) * rad * 0.85;
        const py = cy + Math.sin(ang) * rad * 0.72;
        ctx.beginPath();
        ctx.ellipse(px, py, 12, 8, ang, 0, Math.PI * 2);
        ctx.fill();
      }
      // Bambu PLA Basic Beige separation ring for crisp woodcut/folk look
      ctx.save();
      ctx.strokeStyle = '#F7E6DE';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(cx, cy, rad * 0.75, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Stem & cradling leaves below rose
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(cx, cy + 36);
    ctx.lineTo(cx, cy + 115);
    ctx.stroke();

    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(cx, cy + 92);
      ctx.quadraticCurveTo(cx + dir * 36, cy + 88, cx + dir * 42, cy + 52);
      ctx.quadraticCurveTo(cx + dir * 16, cy + 68, cx, cy + 92);
      ctx.fill();
    }
  }

  return c.toDataURL('image/png');
}

/**
 * 4. Full-Color CMYW Chromatic Botanical & Portrait Gradient Artwork (showcases 4-Slot AMS Halftoning!)
 */
export function generateFullColorChromaticDataUrl(): string {
  const W = 768;
  const H = 512;
  const [c, ctx] = createCanvas(W, H);

  // Rich warm daylight sky-to-sunset gradient over white highlights
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0.0, '#FFFFFF');
  sky.addColorStop(0.22, '#B6E6FC');
  sky.addColorStop(0.52, '#FFF3B0');
  sky.addColorStop(0.78, '#FF9E6D');
  sky.addColorStop(1.0, '#D6346C');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  // Rolling emerald & teal hills (tests Cyan + Yellow = Green optical mixing!)
  ctx.fillStyle = '#149954';
  ctx.beginPath();
  ctx.moveTo(0, H);
  for (let x = 0; x <= W; x += 8) {
    const y = H * 0.68 + Math.sin((x / W) * Math.PI * 4) * 34 + Math.cos((x / W) * Math.PI * 2) * 18;
    ctx.lineTo(x, y);
  }
  ctx.lineTo(W, H);
  ctx.closePath();
  ctx.fill();

  // Deep cobalt wave foreground (tests Cyan + Magenta = Royal Blue/Violet!)
  ctx.fillStyle = '#2541B2';
  ctx.beginPath();
  ctx.moveTo(0, H);
  for (let x = 0; x <= W; x += 8) {
    const y = H * 0.84 + Math.cos((x / W) * Math.PI * 6) * 22;
    ctx.lineTo(x, y);
  }
  ctx.lineTo(W, H);
  ctx.closePath();
  ctx.fill();

  // Radiant golden-magenta sun discs & botanical blooms around 360°
  for (let i = 0; i < 3; i++) {
    const cx = ((i + 0.5) / 3) * W;
    const cy = H * 0.36;
    const g = ctx.createRadialGradient(cx, cy, 8, cx, cy, 86);
    g.addColorStop(0.0, '#FFFFFF');
    g.addColorStop(0.28, '#FFE600');
    g.addColorStop(0.65, '#FF2E7E');
    g.addColorStop(1.0, 'rgba(255,46,126,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, 86, 0, Math.PI * 2);
    ctx.fill();

    // Crisp turquoise & crimson flower petals
    const petals = 8;
    for (let p = 0; p < petals; p++) {
      const ang = (p / petals) * Math.PI * 2;
      const px = cx + Math.cos(ang) * 48;
      const py = cy + Math.sin(ang) * 48;
      ctx.fillStyle = p % 2 === 0 ? '#00A8E8' : '#E61C5D';
      ctx.beginPath();
      ctx.ellipse(px, py, 20, 10, ang, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  return c.toDataURL('image/png');
}

export interface ArtworkItem {
  id: string;
  name: string;
  tag: string;
  isUserUpload?: boolean;
  dataUrl?: string;
  generateDataUrl?: () => string;
}

export const BUILTIN_ARTWORKS: ArtworkItem[] = [
  {
    id: 'vermeer_persian_rug',
    name: 'Vermeer Persian Rug',
    tag: 'Uploaded Rug',
    dataUrl: './presets/persian_rug.jpg',
  },
  {
    id: 'folk_tapestry',
    name: 'Folk Tree & Stags',
    tag: '2-Spool Folk',
    generateDataUrl: generateFolkTapestryDataUrl,
  },
  {
    id: 'nordic_knit',
    name: 'Squirrel Fair-Isle',
    tag: '2-Spool Knit',
    generateDataUrl: generateNordicKnitDataUrl,
  },
  {
    id: 'mushroom_floral',
    name: 'Rose Medallion',
    tag: 'Lamp Motif',
    generateDataUrl: generateMushroomFloralDataUrl,
  },
  {
    id: 'chromatic_cmyw',
    name: 'Chromatic Sun',
    tag: '4-Spool CMYK',
    generateDataUrl: generateFullColorChromaticDataUrl,
  },
];
