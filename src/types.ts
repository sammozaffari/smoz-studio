export type ShapeMode = 'parametric' | 'imported';

export type ParametricPreset =
  | 'folk_vase'
  | 'cylinder'
  | 'test_cube'
  | 'flat_swatch'
  | 'hourglass'
  | 'hex_vessel'
  | 'mushroom_shade'
  | 'mushroom_base'
  | 'bowl';

export type UvProjection = 'cylindrical' | 'conical_cap' | 'planar' | 'spherical';

export type PaletteMode = 'monochrome' | 'duotone' | 'cmyw' | 'cmyk' | 'custom';

export type HalftoneStyle = 'layer_weave' | 'beaded_dots' | 'knit_beads';

export type DotAlignment = 'aligned_knit' | 'staggered_halftone';

export type ExportMode = 'bambu_3mf' | 'bambu_sliced_nozzleboss_3mf';

export type PatternSource = 'image' | 'procedural' | 'draft';

export type OpticalMode = 'grid' | 'layered_check' | 'optical_fade';

export interface RepeatDraftConfig {
  /** Human-readable pattern name */
  name: string;
  /** Number of horizontal repeat columns (A, B, C...) */
  columns: number;
  /** Number of vertical courses (1, 2, 3...) along print direction */
  courses: number;
  /** 2D matrix [courseIndex][colIndex] storing filament slot index (0..3), course 0 = bottom */
  cells: number[][];
  /** How many times the repeat draft tiles per face (or across 360 deg / 4 faces) */
  repeats_per_face: number;
  /** How many printed layers each vertical course spans */
  layers_per_course: number;
  /** 1-based starting course index */
  starting_course: number;
  /** Grid painting vs optical layer-line interleaving modes */
  optical_mode: OpticalMode;
  /** Optical Layered Check settings */
  edge_layers: number;
  crossing_lines: number;
  column_width_mm: number;
}

export type StudioNavTab =
  | 'surface_library'
  | 'pattern_designer'
  | 'image_studio'
  | 'filament_library'
  | 'swatch_bench'
  | 'print_preferences';

export interface SavedPatternItem {
  id: string;
  name: string;
  subtitle: string;
  updatedAt: number;
  config: StudioConfig;
}

export type ProceduralPatternId =
  | 'knit_braid'
  | 'basket_weave'
  | 'herringbone'
  | 'diamond_quilt'
  | 'vertical_ribs'
  | 'spiral_helix'
  | 'fish_scales'
  | 'fabric_mesh'
  | 'hammered_grain';

export type BambuFilamentSeries = 'Bambu PLA Matte' | 'Bambu PLA Basic';

export interface BambuFilamentOption {
  id: string;
  name: string;
  series: BambuFilamentSeries;
  hex: string;
}

export interface FilamentSlot {
  slot: number;
  name: string;
  series: BambuFilamentSeries;
  hex: string;
}

export interface ShapeConfig {
  mode: ShapeMode;
  preset: ParametricPreset;
  height_mm: number;
  max_radius_mm: number;
  wall_thickness_mm: number;
  bottom_thickness_mm: number;
  hollow: boolean;
  /** 0 = smooth circle, 4 = rounded square/cube, 5 = pentagon, 6 = hexagon, 8 = octagon, 12 = dodecagon */
  polygon_sides: number;
  /** 0.08 = crisp architectural corners, 1.0 = round circle */
  corner_roundness: number;
  /** Helical twist along height in degrees (-180..+180) */
  twist_deg: number;
  /** Aspect ratio X/Y (1.0 = symmetric, >1 = oval or flat calibration swatch tablet) */
  aspect_x: number;
  pleat_count: number;
  pleat_depth_mm: number;
  profile_points: [number, number][];
  /** Imported 3D mesh transforms */
  imported_mesh_id?: string | null;
  imported_filename?: string | null;
  imported_scale_xy?: number;
  imported_rotate_z?: number;
}

export interface ProceduralConfig {
  pattern_id: ProceduralPatternId;
  /** Horizontal wave/repeat count around 360 deg */
  freq_u: number;
  /** Vertical wave/repeat count along height */
  freq_v: number;
  /** Sculptural relief depth in mm (for monochrome or combined knit ground) */
  relief_mm: number;
  /** Pattern sharpness / contrast (0.2..2.5) */
  sharpness: number;
  /** Diagonal angle or twist factor */
  angle_bias: number;
}

export interface MappingConfig {
  pattern_source: PatternSource;
  procedural: ProceduralConfig;
  draft: RepeatDraftConfig;
  image_data_url: string;
  image_name: string;
  projection: UvProjection;
  tile_u: number;
  tile_v: number;
  wrap_v: boolean;
  offset_u: number;
  offset_v: number;
  rotation_deg: number;
  flip_x: boolean;
  flip_y: boolean;
  invert: boolean;
  contrast: number;
  gamma: number;
  pixelate_grid: number;
}

export interface AmsConfig {
  palette_mode: PaletteMode;
  filaments: FilamentSlot[];
}

export interface HalftoneConfig {
  style: HalftoneStyle;
  dot_pitch_mm: number;
  dot_alignment: DotAlignment;
  relief_depth_mm: number;
  /** Knit-ground amplitude when style === 'knit_beads' (Kolesnikova Exp. 8) */
  knit_amplitude_mm: number;
  contour_smoothing_mm: number;
  texture_denoise: number;
  gradient_dither: number;
  base_solid_layers: number;
  min_flow: number;
  max_flow: number;
  outer_wall_speed_mms: number;
}

export interface PrinterConfig {
  printer_model: string;
  nozzle_mm: number;
  layer_height_mm: number;
  prime_tower: boolean;
  export_mode: ExportMode;
}

export interface StudioConfig {
  job_name: string;
  shape: ShapeConfig;
  mapping: MappingConfig;
  ams: AmsConfig;
  halftone: HalftoneConfig;
  printer: PrinterConfig;
}

export interface ImportedPreviewLayer {
  z_norm: number;
  xy: [number, number][];
  normals: [number, number][];
}

export interface ImportedMeshData {
  mesh_id: string;
  filename: string;
  face_count: number;
  vertex_count: number;
  original_dims_mm: [number, number, number];
  max_r_over_height: number;
  preview_layers: ImportedPreviewLayer[];
}

export interface ExportResult {
  ok: boolean;
  error?: string;
  filename: string;
  full_path: string;
  download_url: string;
  gcode_filename?: string | null;
  gcode_download_url?: string | null;
  bambu_cli_used: boolean;
  sliced: boolean;
  nozzleboss_stats?: {
    modified_segments: number;
    subdivided_segments: number;
  } | null;
  launched_bambu_studio: boolean;
  launch_message: string;
  elapsed_sec: number;
  stats: {
    layer_count: number;
    layer_height_mm: number;
    height_mm: number;
    diameter_mm: number;
    column_count: number;
    filament_parts: number;
    estimated_ams_swaps: number;
    total_triangles: number;
  };
}

export interface PrinterBuildVolume {
  model: string;
  label: string;
  x_mm: number;
  y_mm: number;
  z_mm: number;
}

export const BAMBU_PRINTER_VOLUMES: PrinterBuildVolume[] = [
  { model: 'Bambu Lab P1S', label: 'P1S (256³)', x_mm: 256, y_mm: 256, z_mm: 256 },
  { model: 'Bambu Lab X1 Carbon', label: 'X1 Carbon (256³)', x_mm: 256, y_mm: 256, z_mm: 256 },
  { model: 'Bambu Lab A1', label: 'A1 (256³)', x_mm: 256, y_mm: 256, z_mm: 256 },
  { model: 'Bambu Lab A2L', label: 'A2L (330×320)', x_mm: 330, y_mm: 320, z_mm: 325 },
  { model: 'Bambu Lab A1 mini', label: 'A1 mini (180³)', x_mm: 180, y_mm: 180, z_mm: 180 },
  { model: 'Bambu Lab P1P', label: 'P1P (256³)', x_mm: 256, y_mm: 256, z_mm: 256 },
  { model: 'Bambu Lab X1E', label: 'X1E (256³)', x_mm: 256, y_mm: 256, z_mm: 256 },
];

export const PRESET_PROFILES: Record<ParametricPreset, [number, number][]> = {
  folk_vase: [
    [0.54, 0.0],
    [0.64, 0.04],
    [0.86, 0.12],
    [0.92, 0.45],
    [0.88, 0.74],
    [0.56, 0.85],
    [0.54, 0.89],
    [0.74, 0.94],
    [0.74, 1.0],
  ],
  cylinder: [
    [0.85, 0.0],
    [0.85, 0.5],
    [0.85, 1.0],
  ],
  test_cube: [
    [1.0, 0.0],
    [1.0, 0.5],
    [1.0, 1.0],
  ],
  flat_swatch: [
    [1.0, 0.0],
    [1.0, 0.5],
    [1.0, 1.0],
  ],
  hourglass: [
    [0.88, 0.0],
    [0.96, 0.18],
    [0.62, 0.50],
    [0.58, 0.62],
    [0.84, 0.86],
    [0.92, 1.0],
  ],
  hex_vessel: [
    [0.72, 0.0],
    [0.94, 0.28],
    [0.98, 0.64],
    [0.76, 0.92],
    [0.76, 1.0],
  ],
  mushroom_shade: [
    [1.0, 0.0],
    [1.02, 0.08],
    [0.92, 0.24],
    [0.7, 0.52],
    [0.42, 0.8],
    [0.22, 0.92],
    [0.22, 1.0],
  ],
  mushroom_base: [
    [0.78, 0.0],
    [0.79, 0.35],
    [0.74, 0.58],
    [0.56, 0.85],
    [0.46, 1.0],
  ],
  bowl: [
    [0.48, 0.0],
    [0.68, 0.15],
    [0.88, 0.45],
    [0.98, 0.78],
    [1.0, 1.0],
  ],
};

export interface ProceduralPatternMeta {
  id: ProceduralPatternId;
  name: string;
  tag: string;
  defaultFreqU: number;
  defaultFreqV: number;
}

export const PROCEDURAL_PATTERNS: ProceduralPatternMeta[] = [
  { id: 'knit_braid', name: 'Knitted Loops', tag: 'Kolesnikova', defaultFreqU: 28, defaultFreqV: 18 },
  { id: 'basket_weave', name: 'Basket Weave', tag: 'Over / Under', defaultFreqU: 24, defaultFreqV: 20 },
  { id: 'herringbone', name: 'Herringbone', tag: 'Chevron', defaultFreqU: 18, defaultFreqV: 14 },
  { id: 'diamond_quilt', name: 'Diamond Quilt', tag: 'ColiWorks', defaultFreqU: 14, defaultFreqV: 10 },
  { id: 'vertical_ribs', name: 'Fluted Ribs', tag: 'Architectural', defaultFreqU: 32, defaultFreqV: 1 },
  { id: 'spiral_helix', name: 'Spiral Helix', tag: 'Barber-Pole', defaultFreqU: 20, defaultFreqV: 10 },
  { id: 'fish_scales', name: 'Scallop Scales', tag: 'Organic', defaultFreqU: 16, defaultFreqV: 12 },
  { id: 'fabric_mesh', name: 'Linen Mesh', tag: 'Fine Grid', defaultFreqU: 40, defaultFreqV: 32 },
  { id: 'hammered_grain', name: 'Hammered Grain', tag: 'Ceramic', defaultFreqU: 22, defaultFreqV: 18 },
];

export const BAMBU_PLA_MATTE_CATALOG: BambuFilamentOption[] = [
  { id: 'matte_ivory_white', name: 'Ivory White', series: 'Bambu PLA Matte', hex: '#FFFFFF' },
  { id: 'matte_bone_white', name: 'Bone White', series: 'Bambu PLA Matte', hex: '#CBC6B8' },
  { id: 'matte_desert_tan', name: 'Desert Tan', series: 'Bambu PLA Matte', hex: '#E8DBB7' },
  { id: 'matte_latte_brown', name: 'Latte Brown', series: 'Bambu PLA Matte', hex: '#D3B7A7' },
  { id: 'matte_caramel', name: 'Caramel', series: 'Bambu PLA Matte', hex: '#AE835B' },
  { id: 'matte_terracotta', name: 'Terracotta', series: 'Bambu PLA Matte', hex: '#B15533' },
  { id: 'matte_dark_brown', name: 'Dark Brown', series: 'Bambu PLA Matte', hex: '#7D6556' },
  { id: 'matte_dark_chocolate', name: 'Dark Chocolate', series: 'Bambu PLA Matte', hex: '#4D3324' },
  { id: 'matte_lemon_yellow', name: 'Lemon Yellow', series: 'Bambu PLA Matte', hex: '#F7D959' },
  { id: 'matte_mandarin_orange', name: 'Mandarin Orange', series: 'Bambu PLA Matte', hex: '#F99963' },
  { id: 'matte_scarlet_red', name: 'Scarlet Red', series: 'Bambu PLA Matte', hex: '#DE4343' },
  { id: 'matte_dark_red', name: 'Dark Red', series: 'Bambu PLA Matte', hex: '#BB3D43' },
  { id: 'matte_plum', name: 'Plum', series: 'Bambu PLA Matte', hex: '#950051' },
  { id: 'matte_sakura_pink', name: 'Sakura Pink', series: 'Bambu PLA Matte', hex: '#E8AFCF' },
  { id: 'matte_lilac_purple', name: 'Lilac Purple', series: 'Bambu PLA Matte', hex: '#AE96D4' },
  { id: 'matte_apple_green', name: 'Apple Green', series: 'Bambu PLA Matte', hex: '#C2E189' },
  { id: 'matte_grass_green', name: 'Grass Green', series: 'Bambu PLA Matte', hex: '#61C680' },
  { id: 'matte_dark_green', name: 'Dark Green', series: 'Bambu PLA Matte', hex: '#68724D' },
  { id: 'matte_ice_blue', name: 'Ice Blue', series: 'Bambu PLA Matte', hex: '#A3D8E1' },
  { id: 'matte_sky_blue', name: 'Sky Blue', series: 'Bambu PLA Matte', hex: '#56B7E6' },
  { id: 'matte_marine_blue', name: 'Marine Blue', series: 'Bambu PLA Matte', hex: '#0078BF' },
  { id: 'matte_dark_blue', name: 'Dark Blue', series: 'Bambu PLA Matte', hex: '#042F56' },
  { id: 'matte_ash_gray', name: 'Ash Gray', series: 'Bambu PLA Matte', hex: '#9B9EA0' },
  { id: 'matte_nardo_gray', name: 'Nardo Gray', series: 'Bambu PLA Matte', hex: '#757575' },
  { id: 'matte_charcoal', name: 'Charcoal', series: 'Bambu PLA Matte', hex: '#000000' },
];

export const BAMBU_PLA_BASIC_CATALOG: BambuFilamentOption[] = [
  { id: 'basic_jade_white', name: 'Jade White', series: 'Bambu PLA Basic', hex: '#FFFFFF' },
  { id: 'basic_beige', name: 'Beige', series: 'Bambu PLA Basic', hex: '#F7E6DE' },
  { id: 'basic_gold', name: 'Gold', series: 'Bambu PLA Basic', hex: '#E4BD68' },
  { id: 'basic_yellow', name: 'Yellow', series: 'Bambu PLA Basic', hex: '#F4EE2A' },
  { id: 'basic_sunflower_yellow', name: 'Sunflower Yellow', series: 'Bambu PLA Basic', hex: '#FEC600' },
  { id: 'basic_pumpkin_orange', name: 'Pumpkin Orange', series: 'Bambu PLA Basic', hex: '#FF9016' },
  { id: 'basic_orange', name: 'Orange', series: 'Bambu PLA Basic', hex: '#FF6A13' },
  { id: 'basic_red', name: 'Red', series: 'Bambu PLA Basic', hex: '#C12E1F' },
  { id: 'basic_maroon_red', name: 'Maroon Red', series: 'Bambu PLA Basic', hex: '#9D2235' },
  { id: 'basic_pink', name: 'Pink', series: 'Bambu PLA Basic', hex: '#F55A74' },
  { id: 'basic_hot_pink', name: 'Hot Pink', series: 'Bambu PLA Basic', hex: '#F5547C' },
  { id: 'basic_magenta', name: 'Magenta', series: 'Bambu PLA Basic', hex: '#EC008C' },
  { id: 'basic_purple', name: 'Purple', series: 'Bambu PLA Basic', hex: '#5E43B7' },
  { id: 'basic_indigo_purple', name: 'Indigo Purple', series: 'Bambu PLA Basic', hex: '#482960' },
  { id: 'basic_blue', name: 'Blue', series: 'Bambu PLA Basic', hex: '#0A2989' },
  { id: 'basic_cobalt_blue', name: 'Cobalt Blue', series: 'Bambu PLA Basic', hex: '#0056B8' },
  { id: 'basic_cyan', name: 'Cyan', series: 'Bambu PLA Basic', hex: '#0086D6' },
  { id: 'basic_turquoise', name: 'Turquoise', series: 'Bambu PLA Basic', hex: '#00B1B7' },
  { id: 'basic_bambu_green', name: 'Bambu Green', series: 'Bambu PLA Basic', hex: '#00AE42' },
  { id: 'basic_mistletoe_green', name: 'Mistletoe Green', series: 'Bambu PLA Basic', hex: '#3F8E43' },
  { id: 'basic_bright_green', name: 'Bright Green', series: 'Bambu PLA Basic', hex: '#BECF00' },
  { id: 'basic_bronze', name: 'Bronze', series: 'Bambu PLA Basic', hex: '#847D48' },
  { id: 'basic_brown', name: 'Brown', series: 'Bambu PLA Basic', hex: '#9D432C' },
  { id: 'basic_cocoa_brown', name: 'Cocoa Brown', series: 'Bambu PLA Basic', hex: '#6F5034' },
  { id: 'basic_light_gray', name: 'Light Gray', series: 'Bambu PLA Basic', hex: '#D1D3D5' },
  { id: 'basic_silver', name: 'Silver', series: 'Bambu PLA Basic', hex: '#A6A9AA' },
  { id: 'basic_gray', name: 'Gray', series: 'Bambu PLA Basic', hex: '#8E9089' },
  { id: 'basic_blue_grey', name: 'Blue Grey', series: 'Bambu PLA Basic', hex: '#5B6579' },
  { id: 'basic_dark_gray', name: 'Dark Gray', series: 'Bambu PLA Basic', hex: '#545454' },
  { id: 'basic_black', name: 'Black', series: 'Bambu PLA Basic', hex: '#000000' },
];

export const ALL_BAMBU_FILAMENTS: BambuFilamentOption[] = [
  ...BAMBU_PLA_MATTE_CATALOG,
  ...BAMBU_PLA_BASIC_CATALOG,
];

export interface AmsPalettePreset {
  id: string;
  label: string;
  subtitle: string;
  palette_mode: PaletteMode;
  filaments: FilamentSlot[];
}

export const AMS_PALETTE_PRESETS: AmsPalettePreset[] = [
  {
    id: 'matte_charcoal_mono',
    label: '1-Spool Charcoal Relief',
    subtitle: '0 Swaps · Kolesnikova Sculptural',
    palette_mode: 'monochrome',
    filaments: [
      { slot: 1, name: 'Charcoal', series: 'Bambu PLA Matte', hex: '#000000' },
    ],
  },
  {
    id: 'persian_duotone',
    label: 'Desert & Maroon',
    subtitle: 'Matte Desert Tan · Basic Maroon',
    palette_mode: 'duotone',
    filaments: [
      { slot: 1, name: 'Desert Tan', series: 'Bambu PLA Matte', hex: '#E8DBB7' },
      { slot: 2, name: 'Maroon Red', series: 'Bambu PLA Basic', hex: '#9D2235' },
    ],
  },
  {
    id: 'persian_rug_3spool',
    label: 'Persian Wool Trio',
    subtitle: 'Desert Tan · Maroon · Dark Blue',
    palette_mode: 'custom',
    filaments: [
      { slot: 1, name: 'Desert Tan', series: 'Bambu PLA Matte', hex: '#E8DBB7' },
      { slot: 2, name: 'Maroon Red', series: 'Bambu PLA Basic', hex: '#9D2235' },
      { slot: 3, name: 'Dark Blue', series: 'Bambu PLA Matte', hex: '#042F56' },
    ],
  },
  {
    id: 'scarlet_ivory',
    label: 'Scarlet & Ivory',
    subtitle: 'Matte Scarlet Red · Ivory White',
    palette_mode: 'duotone',
    filaments: [
      { slot: 1, name: 'Scarlet Red', series: 'Bambu PLA Matte', hex: '#DE4343' },
      { slot: 2, name: 'Ivory White', series: 'Bambu PLA Matte', hex: '#FFFFFF' },
    ],
  },
  {
    id: 'capella_terracotta',
    label: 'Terracotta & Charcoal',
    subtitle: 'Capella Vase · Matte Pair',
    palette_mode: 'duotone',
    filaments: [
      { slot: 1, name: 'Terracotta', series: 'Bambu PLA Matte', hex: '#B15533' },
      { slot: 2, name: 'Charcoal', series: 'Bambu PLA Matte', hex: '#000000' },
    ],
  },
  {
    id: 'bambu_cmyw_bundle',
    label: 'Bambu CMYK Bundle',
    subtitle: 'Cyan · Magenta · Yellow · White',
    palette_mode: 'cmyw',
    filaments: [
      { slot: 1, name: 'Cyan', series: 'Bambu PLA Basic', hex: '#0086D6' },
      { slot: 2, name: 'Magenta', series: 'Bambu PLA Basic', hex: '#EC008C' },
      { slot: 3, name: 'Yellow', series: 'Bambu PLA Basic', hex: '#F4EE2A' },
      { slot: 4, name: 'Jade White', series: 'Bambu PLA Basic', hex: '#FFFFFF' },
    ],
  },
];
