import { ExportResult, ImportedMeshData, StudioConfig } from '../types';
import {
  generateClientLayerParts,
  PreviewImageBuffer,
} from './clientPreviewEngine';

// Precomputed standard IEEE 802.3 CRC-32 table for ZIP archive integrity
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

async function deflateRawIfSupported(
  raw: Uint8Array
): Promise<{ data: Uint8Array; method: number }> {
  if (typeof CompressionStream === 'undefined') {
    return { data: raw, method: 0 };
  }
  try {
    const cs = new CompressionStream('deflate-raw');
    const writer = cs.writable.getWriter();
    const copy = new Uint8Array(raw.byteLength);
    copy.set(raw);
    writer.write(copy);
    writer.close();
    const chunks: Uint8Array[] = [];
    const reader = cs.readable.getReader();
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) chunks.push(value);
    }
    const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
    const out = new Uint8Array(totalLen);
    let off = 0;
    for (const c of chunks) {
      out.set(c, off);
      off += c.length;
    }
    return { data: out, method: 8 };
  } catch {
    return { data: raw, method: 0 };
  }
}

async function buildZipBlob(files: { path: string; content: string }[]): Promise<Blob> {
  const enc = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const f of files) {
    const nameBytes = enc.encode(f.path);
    const rawBytes = enc.encode(f.content);
    const crc = crc32(rawBytes);
    const { data: compBytes, method } = await deflateRawIfSupported(rawBytes);

    // Local file header (30 bytes + name)
    const lh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true); // version needed
    lv.setUint16(6, 0, true); // flags
    lv.setUint16(8, method, true);
    lv.setUint16(10, 0, true); // mod time
    lv.setUint16(12, 0, true); // mod date
    lv.setUint32(14, crc, true);
    lv.setUint32(18, compBytes.length, true);
    lv.setUint32(22, rawBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    lh.set(nameBytes, 30);

    localParts.push(lh, compBytes);

    // Central directory header (46 bytes + name)
    const ch = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(ch.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true); // version made by
    cv.setUint16(6, 20, true); // version needed
    cv.setUint16(8, 0, true);
    cv.setUint16(10, method, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, compBytes.length, true);
    cv.setUint32(24, rawBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    ch.set(nameBytes, 46);

    centralParts.push(ch);
    offset += lh.length + compBytes.length;
  }

  const centralSize = centralParts.reduce((a, b) => a + b.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const blobParts: BlobPart[] = [
    ...localParts.map((u) => {
      const ab = new ArrayBuffer(u.byteLength);
      new Uint8Array(ab).set(u);
      return ab;
    }),
    ...centralParts.map((u) => {
      const ab = new ArrayBuffer(u.byteLength);
      new Uint8Array(ab).set(u);
      return ab;
    }),
    eocd.buffer,
  ];
  return new Blob(blobParts, { type: 'application/vnd.ms-package.3dmanufacturing-3dmodel+xml' });
}

function makeUuid(seed: number): string {
  const hex = (n: number, w: number) =>
    ((Math.imul(n, 2654435761) >>> 0).toString(16).padStart(w, '0')).slice(0, w);
  return `${hex(seed + 11, 8)}-${hex(seed + 23, 4)}-4${hex(seed + 37, 3)}-a${hex(
    seed + 53,
    3
  )}-${hex(seed + 71, 8)}${hex(seed + 97, 4)}`;
}

/**
 * Pure browser multi-color Bambu Studio `.3MF` generator!
 * Used automatically when hosted statically on GitHub Pages without a local Python backend.
 */
export async function exportClientBambu3mf(
  config: StudioConfig,
  imgBuf: PreviewImageBuffer,
  importedMesh: ImportedMeshData | null
): Promise<{ blob: Blob; result: ExportResult }> {
  const t0 = performance.now();
  const model = generateClientLayerParts(config, imgBuf, importedMesh);

  const objXmlParts: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:BambuStudio="http://schemas.bambulab.com/package/2021" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06" requiredextensions="p">',
    ' <metadata name="BambuStudio:3mfVersion">1</metadata>',
    ' <resources>',
  ];
  const compXmlParts: string[] = [];
  const partSettingsXml: string[] = [];

  model.parts.forEach((part, idx0) => {
    const id = idx0 + 1;
    const vCount = part.verts.length / 3;
    const fCount = part.faces.length / 3;

    const vLines: string[] = new Array(vCount);
    for (let i = 0; i < vCount; i++) {
      const o = i * 3;
      vLines[i] = `    <vertex x="${part.verts[o].toFixed(3)}" y="${part.verts[o + 1].toFixed(
        3
      )}" z="${part.verts[o + 2].toFixed(3)}"/>`;
    }
    const tLines: string[] = new Array(fCount);
    for (let i = 0; i < fCount; i++) {
      const o = i * 3;
      tLines[i] = `    <triangle v1="${part.faces[o]}" v2="${part.faces[o + 1]}" v3="${
        part.faces[o + 2]
      }"/>`;
    }

    objXmlParts.push(`  <object id="${id}" p:UUID="${makeUuid(id * 10)}" type="model">`);
    objXmlParts.push('   <mesh>');
    objXmlParts.push('    <vertices>');
    objXmlParts.push(vLines.join('\n'));
    objXmlParts.push('    </vertices>');
    objXmlParts.push('    <triangles>');
    objXmlParts.push(tLines.join('\n'));
    objXmlParts.push('    </triangles>');
    objXmlParts.push('   </mesh>');
    objXmlParts.push('  </object>');

    compXmlParts.push(
      `    <component p:path="/3D/Objects/object_1.model" objectid="${id}" p:UUID="${makeUuid(
        id * 20
      )}" transform="1 0 0 0 1 0 0 0 1 0 0 0"/>`
    );

    partSettingsXml.push(`    <part id="${id}" subtype="normal_part">
      <metadata key="name" value="AMS_Slot_${part.slot}_${part.hex.replace('#', '')}"/>
      <metadata key="matrix" value="1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1"/>
      <metadata key="extruder" value="${part.slot}"/>
      <mesh_stat face_count="${fCount}" edges_fixed="0" degenerate_facets="0" facets_removed="0" facets_reversed="0" backwards_edges="0"/>
    </part>`);
  });

  objXmlParts.push(' </resources>', ' <build/>', '</model>');
  const asmId = model.parts.length + 1;

  const rootModelXml = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:BambuStudio="http://schemas.bambulab.com/package/2021" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06" requiredextensions="p">
 <metadata name="Application">BambuStudio-01.10.02.76</metadata>
 <metadata name="BambuStudio:3mfVersion">1</metadata>
 <metadata name="Title">Smoz Studio Multi-Color Print</metadata>
 <resources>
  <object id="${asmId}" p:UUID="${makeUuid(900)}" type="model">
   <components>
${compXmlParts.join('\n')}
   </components>
  </object>
 </resources>
 <build p:UUID="${makeUuid(910)}">
  <item objectid="${asmId}" p:UUID="${makeUuid(920)}" transform="1 0 0 0 1 0 0 0 1 128 128 0" printable="1"/>
 </build>
</model>`;

  const modelSettingsXml = `<?xml version="1.0" encoding="UTF-8"?>
<config>
  <object id="${asmId}">
    <metadata key="name" value="Smoz_Studio_Design"/>
    <metadata face_count="${model.totalTriangles}"/>
${partSettingsXml.join('\n')}
  </object>
  <plate>
    <metadata key="plater_id" value="1"/>
    <metadata key="plater_name" value="Smoz_Studio_Plate"/>
    <metadata key="locked" value="false"/>
    <model_instance>
      <metadata key="object_id" value="${asmId}"/>
      <metadata key="instance_id" value="0"/>
      <metadata key="identify_id" value="1"/>
    </model_instance>
  </plate>
</config>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
 <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
 <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
 <Default Extension="config" ContentType="text/xml"/>
 <Default Extension="json" ContentType="application/json"/>
</Types>`;

  const relsXml = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
 <Relationship Target="/3D/3dmodel.model" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>`;

  const modelRelsXml = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
 <Relationship Target="/3D/Objects/object_1.model" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>`;

  const filColors = config.ams.filaments.map((f) =>
    f.hex.startsWith('#') ? f.hex : `#${f.hex}`
  );
  const projCfg = {
    filament_colour: filColors,
    filament_type: config.ams.filaments.map(() => 'PLA'),
    layer_height: model.layerHeightMm.toFixed(2),
    initial_layer_print_height: model.layerHeightMm.toFixed(2),
    enable_prime_tower: config.printer.prime_tower ? '1' : '0',
    flush_into_infill: '1',
    wall_loops: '3',
  };

  const blob = await buildZipBlob([
    { path: '[Content_Types].xml', content: contentTypesXml },
    { path: '_rels/.rels', content: relsXml },
    { path: '3D/3dmodel.model', content: rootModelXml },
    { path: '3D/_rels/3dmodel.model.rels', content: modelRelsXml },
    { path: '3D/Objects/object_1.model', content: objXmlParts.join('\n') },
    { path: 'Metadata/model_settings.config', content: modelSettingsXml },
    { path: 'Metadata/project_settings.config', content: JSON.stringify(projCfg, null, 2) },
  ]);

  const rawName = (config.job_name || 'smoz_studio_print').replace(/[^a-zA-Z0-9_-]/g, '_');
  const filename = `${rawName}.3mf`;
  const downloadUrl = URL.createObjectURL(blob);
  const elapsedSec = Math.round(((performance.now() - t0) / 1000) * 100) / 100;

  return {
    blob,
    result: {
      ok: true,
      filename,
      full_path: filename,
      download_url: downloadUrl,
      gcode_filename: null,
      gcode_download_url: null,
      bambu_cli_used: false,
      sliced: false,
      nozzleboss_stats: null,
      launched_bambu_studio: false,
      launch_message: 'Compiled in browser — open the downloaded .3MF directly in Bambu Studio.',
      elapsed_sec: elapsedSec,
      stats: {
        layer_count: model.layerCount,
        layer_height_mm: model.layerHeightMm,
        height_mm: model.heightMm,
        diameter_mm: model.diameterMm,
        column_count: model.columnCount,
        filament_parts: model.parts.length,
        estimated_ams_swaps: model.estimatedSwaps,
        total_triangles: model.totalTriangles,
      },
    },
  };
}
