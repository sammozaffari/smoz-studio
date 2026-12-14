import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Moon, RotateCw, Sun } from 'lucide-react';
import { BAMBU_PRINTER_VOLUMES, ImportedMeshData, StudioConfig } from '../types';
import {
  buildPhysicalHalftonePreviewGeometry,
  computeTopDownLayerSlice,
  loadImageToBuffer,
  PreviewBuildStats,
  PreviewImageBuffer,
} from '../engine/clientPreviewEngine';

interface Props {
  config: StudioConfig;
  importedMesh: ImportedMeshData | null;
  compact?: boolean;
  onImageBufferReady?: (buf: PreviewImageBuffer) => void;
  onStatsUpdate?: (stats: PreviewBuildStats) => void;
}

export const HalftoneViewport3D: React.FC<Props> = ({
  config,
  importedMesh,
  compact = false,
  onImageBufferReady,
  onStatsUpdate,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const cadCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const scrubTrackRef = useRef<HTMLDivElement | null>(null);
  const draggingScrubRef = useRef<boolean>(false);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const plateMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const plateGroupRef = useRef<THREE.Group | null>(null);
  const meshRef = useRef<THREE.Mesh | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);

  const [viewMode, setViewMode] = useState<'halftone' | 'top_cad' | 'uv_source'>('halftone');
  const [cadZoom, setCadZoom] = useState<'macro' | 'full'>('macro');
  const [stageTheme, setStageTheme] = useState<'light' | 'dark'>('light');
  const [autoSpin, setAutoSpin] = useState<boolean>(false);
  const [cutaway, setCutaway] = useState<number>(1.0);
  const [imgBuf, setImgBuf] = useState<PreviewImageBuffer | null>(null);
  const [stats, setStats] = useState<PreviewBuildStats>({
    trueLayerCount: 844,
    previewLayerCount: 340,
    columnCount: 120,
    estimatedSwaps: 839,
    maxWidthMm: 80,
    maxDepthMm: 80,
  });

  const volumeSpec =
    BAMBU_PRINTER_VOLUMES.find((v) => v.model === config.printer.printer_model) ||
    BAMBU_PRINTER_VOLUMES[0];

  useEffect(() => {
    let active = true;
    loadImageToBuffer(
      config.mapping.image_data_url,
      config.halftone.texture_denoise ?? 0.55
    ).then((buf) => {
      if (active) {
        setImgBuf(buf);
        onImageBufferReady?.(buf);
      }
    });
    return () => {
      active = false;
    };
  }, [config.mapping.image_data_url, config.halftone.texture_denoise, onImageBufferReady]);

  // Initialize Three.js Studio Cyclorama Stage
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#F5F5F1');
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(
      35,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.5,
      2400
    );
    const initH = config.shape.height_mm;
    const initR = config.shape.max_radius_mm;
    const initDist = Math.max(78, Math.max(initH * 1.85, initR * 3.1));
    camera.position.set(
      initR * 0.58,
      Math.max(24, initH * 0.55 + initDist * 0.28),
      initDist
    );
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.04;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.target.set(0, Math.max(6, initH * 0.48), 0);
    controls.minDistance = 18;
    controls.maxDistance = 800;
    controls.update();
    controlsRef.current = controls;

    const hemi = new THREE.HemisphereLight(0xffffff, 0xc8c3b8, 0.96);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfffcf6, 1.28);
    keyLight.position.set(165, 280, 195);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 20;
    keyLight.shadow.camera.far = 780;
    const d = 190;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0004;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xf3f5fa, 0.52);
    fillLight.position.set(-165, 140, 130);
    scene.add(fillLight);

    const backRim = new THREE.DirectionalLight(0xffffff, 0.44);
    backRim.position.set(-100, 200, -185);
    scene.add(backRim);

    const plateMat = new THREE.MeshStandardMaterial({
      color: 0xd6d3ca,
      roughness: 0.86,
      metalness: 0.08,
    });
    plateMatRef.current = plateMat;

    const plateGroup = new THREE.Group();
    plateGroupRef.current = plateGroup;
    scene.add(plateGroup);

    const printMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.62,
      metalness: 0.03,
      side: THREE.DoubleSide,
    });
    const printMesh = new THREE.Mesh(new THREE.BufferGeometry(), printMat);
    printMesh.castShadow = true;
    printMesh.receiveShadow = true;
    scene.add(printMesh);
    meshRef.current = printMesh;

    let animId = 0;
    const animate = () => {
      animId = requestAnimationFrame(animate);
      controlsRef.current?.update();
      renderer.render(scene, camera);
    };
    animate();

    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth;
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const ro = new ResizeObserver(handleResize);
    ro.observe(container);

    return () => {
      cancelAnimationFrame(animId);
      ro.disconnect();
      controls.dispose();
      renderer.dispose();
    };
  }, []);

  // Dynamically resize Three.js Bambu build plate to match active printer (P1S/A2L/A1 mini)
  useEffect(() => {
    const group = plateGroupRef.current;
    const mat = plateMatRef.current;
    if (!group || !mat) return;

    while (group.children.length > 0) {
      const child = group.children[0];
      group.remove(child);
      if ((child as THREE.Mesh).geometry) {
        (child as THREE.Mesh).geometry.dispose();
      }
    }

    const px = volumeSpec.x_mm;
    const py = volumeSpec.y_mm;

    const plateMesh = new THREE.Mesh(new THREE.BoxGeometry(px, 2.0, py), mat);
    plateMesh.position.y = -1.05;
    plateMesh.receiveShadow = true;
    group.add(plateMesh);

    const tabMesh = new THREE.Mesh(new THREE.BoxGeometry(Math.min(72, px * 0.25), 2.0, 9), mat);
    tabMesh.position.set(0, -1.05, py * 0.5 + 4.5);
    group.add(tabMesh);

    const gridSize = Math.max(px, py);
    const grid = new THREE.GridHelper(
      gridSize,
      Math.round(gridSize / 16),
      0x9e9b93,
      0xc4c0b7
    );
    grid.scale.set(px / gridSize, 1, py / gridSize);
    grid.position.y = 0.02;
    (grid.material as THREE.Material).transparent = true;
    (grid.material as THREE.Material).opacity = 0.55;
    group.add(grid);
  }, [volumeSpec.x_mm, volumeSpec.y_mm]);

  useEffect(() => {
    if (!sceneRef.current || !plateMatRef.current) return;
    if (stageTheme === 'light') {
      sceneRef.current.background = new THREE.Color('#F5F5F1');
      plateMatRef.current.color.set('#E6E5DF');
    } else {
      sceneRef.current.background = new THREE.Color('#141413');
      plateMatRef.current.color.set('#20201E');
    }
  }, [stageTheme]);

  useEffect(() => {
    if (controlsRef.current) {
      controlsRef.current.autoRotate = autoSpin;
      controlsRef.current.autoRotateSpeed = 1.6;
    }
  }, [autoSpin]);

  // Update 3D WebGL geometry
  useEffect(() => {
    if (!imgBuf || !meshRef.current || viewMode === 'top_cad') return;
    const { geometry, stats: nextStats } = buildPhysicalHalftonePreviewGeometry(
      config,
      imgBuf,
      importedMesh,
      viewMode === 'uv_source' ? 'uv_source' : 'halftone',
      cutaway
    );
    const oldGeo = meshRef.current.geometry;
    meshRef.current.geometry = geometry;
    oldGeo.dispose();
    setStats(nextStats);
    onStatsUpdate?.(nextStats);
  }, [config, imgBuf, importedMesh, viewMode, cutaway, onStatsUpdate]);

  // Auto-reframe smoothly whenever shape preset or dimensions change meaningfully
  const prevShapeSigRef = useRef<string>(
    `${config.shape.preset}_${Math.round(config.shape.height_mm / 10)}_${Math.round(config.shape.max_radius_mm / 8)}`
  );
  useEffect(() => {
    const sig = `${config.shape.preset}_${Math.round(config.shape.height_mm / 10)}_${Math.round(config.shape.max_radius_mm / 8)}`;
    if (sig === prevShapeSigRef.current) return;
    prevShapeSigRef.current = sig;
    if (cameraRef.current && controlsRef.current) {
      const h = config.shape.height_mm;
      const r = config.shape.max_radius_mm;
      const dist = Math.max(78, Math.max(h * 1.85, r * 3.1));
      controlsRef.current.target.set(0, Math.max(6, h * 0.48), 0);
      cameraRef.current.position.set(
        r * 0.58,
        Math.max(24, h * 0.55 + dist * 0.28),
        dist
      );
      controlsRef.current.update();
    }
  }, [config.shape.preset, config.shape.height_mm, config.shape.max_radius_mm]);

  // Render Precision Top-Down Slice CAD Cross-Section Canvas when in `top_cad` mode
  useEffect(() => {
    if (viewMode !== 'top_cad' || !imgBuf || !cadCanvasRef.current) return;
    const canvas = cadCanvasRef.current;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const W = Math.max(300, Math.floor(rect.width * dpr));
    const H = Math.max(300, Math.floor(rect.height * dpr));
    canvas.width = W;
    canvas.height = H;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const slice = computeTopDownLayerSlice(config, imgBuf, cutaway);
    const isDark = stageTheme === 'dark';

    ctx.fillStyle = isDark ? '#141413' : '#EFEDE7';
    ctx.fillRect(0, 0, W, H);

    // Subtle technical millimeter grid
    ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.05)' : 'rgba(20,20,19,0.05)';
    ctx.lineWidth = 1;
    const gridPx = 32 * dpr;
    for (let gx = 0; gx < W; gx += gridPx) {
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, H);
      ctx.stroke();
    }
    for (let gy = 0; gy < H; gy += gridPx) {
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(W, gy);
      ctx.stroke();
    }

    const rBase = Math.max(8, slice.baseRadiusMm);
    const aspectX = Math.max(1.0, config.shape.aspect_x || 1.0);
    const rTop = rBase / aspectX;
    let scale = 1;
    let cx = W * 0.5;
    let cy = H * 0.5;

    if (cadZoom === 'macro') {
      scale = Math.min(W, H) * 0.028 * (36 / Math.max(14, rBase));
      cx = W * 0.5;
      cy = H * 0.24 + rTop * scale;
    } else {
      scale = (Math.min(W, H) * 0.36) / rBase;
    }

    // Concentric reference tracks when circular (polygon_sides < 3)
    if ((config.shape.polygon_sides || 0) < 3 && aspectX < 1.05) {
      const refOffsets =
        config.halftone.style === 'beaded_dots' || config.halftone.style === 'knit_beads'
          ? [config.halftone.relief_depth_mm * 1.25, 0, -config.halftone.relief_depth_mm * 0.85]
          : [0, -config.halftone.relief_depth_mm * 1.15];

      ctx.save();
      ctx.setLineDash([4 * dpr, 4 * dpr]);
      ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.16)' : 'rgba(20,20,19,0.16)';
      ctx.lineWidth = 1 * dpr;
      for (const off of refOffsets) {
        const rr = Math.max(1, (rBase + off) * scale);
        ctx.beginPath();
        ctx.arc(cx, cy, rr, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    const strokeRing = (xy: Float32Array, color: string, widthPx: number, alpha = 1) => {
      const M = xy.length / 2;
      if (M < 3) return;
      const isWhite = color.toUpperCase() === '#FFFFFF' || color.toUpperCase() === '#F7E6DE';
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.lineJoin = 'round';
      if (isWhite && !isDark) {
        ctx.strokeStyle = '#141413';
        ctx.lineWidth = (widthPx + 1.8) * dpr;
        ctx.beginPath();
        for (let j = 0; j < M; j++) {
          const px = cx + xy[j * 2] * scale;
          const py = cy - xy[j * 2 + 1] * scale;
          if (j === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.stroke();
      }
      ctx.strokeStyle = color;
      ctx.lineWidth = widthPx * dpr;
      ctx.beginPath();
      for (let j = 0; j < M; j++) {
        const px = cx + xy[j * 2] * scale;
        const py = cy - xy[j * 2 + 1] * scale;
        if (j === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
    };

    if (config.shape.hollow) {
      strokeRing(slice.innerXY, isDark ? '#686660' : '#96938A', 1.6, 0.9);
    }
    strokeRing(slice.prevOuterXY, slice.prevHex, 2.4, 0.58);
    strokeRing(slice.activeOuterXY, slice.activeHex, 3.2, 1.0);

    if (cadZoom === 'macro') {
      const M = slice.activeOuterXY.length / 2;
      ctx.fillStyle = isDark ? '#F7F6F2' : '#141413';
      for (let j = 0; j < M; j++) {
        const px = cx + slice.activeOuterXY[j * 2] * scale;
        const py = cy - slice.activeOuterXY[j * 2 + 1] * scale;
        if (px >= -10 && px <= W + 10 && py >= -10 && py <= H + 10) {
          const isColBoundary = j % slice.subPerCol === 0;
          const rDot = (isColBoundary ? 2.4 : 1.5) * dpr;
          ctx.beginPath();
          ctx.arc(px, py, rDot, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    ctx.font = `${11 * dpr}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.fillStyle = isDark ? '#E5E2DA' : '#141413';
    const modeLabel =
      config.halftone.style === 'knit_beads'
        ? `KNIT + RIDGE-LOCKED BEADS · ${slice.columnCount} COLS × ${slice.subPerCol} VERTS/COL`
        : config.halftone.style === 'beaded_dots'
        ? `UNIFORM STACKED BEADS · ${slice.columnCount} COLS × ${slice.subPerCol} VERTS/BEAD`
        : `TWO-TRACK CONCENTRIC WEAVE · ${slice.columnCount} CELLS × ${slice.subPerCol} VERTS/CELL`;
    ctx.fillText(modeLabel, 16 * dpr, 74 * dpr);
    ctx.fillStyle = isDark ? '#9E9B93' : '#6E6B64';
    ctx.fillText(
      `Active L${slice.layerNumber} (${slice.activeName}) over L${Math.max(1, slice.layerNumber - 1)} (${slice.prevName}) @ Z=${slice.zMm.toFixed(2)} mm`,
      16 * dpr,
      92 * dpr
    );
  }, [viewMode, cadZoom, config, imgBuf, cutaway, stageTheme]);

  const setCameraPreset = (preset: 'front' | 'macro' | 'top') => {
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    if (!cam || !ctrl) return;
    const h = config.shape.height_mm;
    const r = config.shape.max_radius_mm;
    const dist = Math.max(78, Math.max(h * 1.85, r * 3.1));
    if (preset === 'front') {
      ctrl.target.set(0, Math.max(6, h * 0.48), 0);
      cam.position.set(r * 0.58, Math.max(24, h * 0.55 + dist * 0.28), dist);
    } else if (preset === 'macro') {
      ctrl.target.set(0, Math.max(6, h * 0.52), 0);
      cam.position.set(r * 0.35, Math.max(18, h * 0.58), r + Math.max(26, r * 0.9));
    } else if (preset === 'top') {
      ctrl.target.set(0, h * 0.5, 0);
      cam.position.set(0, h + Math.max(70, r * 2.3), r * 0.85);
    }
    ctrl.update();
  };

  const currentLayerNum = Math.max(1, Math.round(stats.trueLayerCount * cutaway));
  const currentZMm = (currentLayerNum * config.printer.layer_height_mm).toFixed(1);

  const updateCutawayFromClientY = (clientY: number) => {
    const track = scrubTrackRef.current;
    if (!track) return;
    const rect = track.getBoundingClientRect();
    const ratio = (rect.bottom - clientY) / Math.max(1, rect.height);
    const clamped = Math.max(0.02, Math.min(1.0, ratio));
    setCutaway(clamped);
  };

  const stepLayerBy = (deltaLayers: number) => {
    const nextLayer = Math.max(
      1,
      Math.min(stats.trueLayerCount, currentLayerNum + deltaLayers)
    );
    setCutaway(Math.max(0.02, Math.min(1.0, nextLayer / Math.max(1, stats.trueLayerCount))));
  };

  const scrubPct = Math.max(0, Math.min(100, ((cutaway - 0.02) / 0.98) * 100));

  const isMono =
    config.ams.filaments.length <= 1 || config.ams.palette_mode === 'monochrome';

  const gridStyleLabel = isMono
    ? '1-spool sculptural'
    : config.halftone.style === 'knit_beads'
    ? 'knit + ridge beads'
    : config.halftone.style === 'beaded_dots'
    ? 'uniform pearls'
    : '2-track concentric';

  return (
    <section className={`te-stage ${stageTheme === 'dark' ? 'is-dark' : ''}`}>
      <div className="te-stage-hud-top">
        <div className="te-hud-bar">
          <button
            className={viewMode === 'halftone' ? 'active' : ''}
            onClick={() => setViewMode('halftone')}
          >
            3D Print
          </button>
          <button
            className={viewMode === 'top_cad' ? 'active' : ''}
            onClick={() => setViewMode('top_cad')}
            title="Inspect exact top-down millimeter STL cross-section of Layer L"
          >
            Top Slice CAD
          </button>
          <button
            className={viewMode === 'uv_source' ? 'active' : ''}
            onClick={() => setViewMode('uv_source')}
          >
            2D Texture
          </button>
        </div>

        {viewMode === 'top_cad' ? (
          <div className="te-hud-bar">
            <button
              className={cadZoom === 'macro' ? 'active' : ''}
              onClick={() => setCadZoom('macro')}
            >
              Wall Macro (18×)
            </button>
            <button
              className={cadZoom === 'full' ? 'active' : ''}
              onClick={() => setCadZoom('full')}
            >
              Full 360° Ring
            </button>
            <button
              onClick={() => setStageTheme(stageTheme === 'light' ? 'dark' : 'light')}
              title="Toggle CAD backdrop"
            >
              {stageTheme === 'light' ? <Moon size={12} /> : <Sun size={12} />}
            </button>
          </div>
        ) : (
          <div className="te-hud-bar">
            <button onClick={() => setCameraPreset('front')}>Full</button>
            <button onClick={() => setCameraPreset('macro')}>Detail</button>
            <button onClick={() => setCameraPreset('top')}>Rim</button>
            <button
              className={autoSpin ? 'active' : ''}
              onClick={() => setAutoSpin(!autoSpin)}
              title="Turntable rotation"
            >
              <RotateCw size={12} />
            </button>
            <button
              onClick={() => setStageTheme(stageTheme === 'light' ? 'dark' : 'light')}
              title="Toggle studio backdrop"
            >
              {stageTheme === 'light' ? <Moon size={12} /> : <Sun size={12} />}
            </button>
          </div>
        )}
      </div>

      <div
        ref={mountRef}
        className="te-webgl-mount"
        style={{ display: viewMode === 'top_cad' ? 'none' : 'block' }}
      />

      {viewMode === 'top_cad' && <canvas ref={cadCanvasRef} className="te-cad-canvas" />}

      {/* Custom Pointer-Driven Vertical Layer Scrubber (works reliably on all browsers) */}
      <div className="te-scrubber" title="Drag or step layer-by-layer (controls 3D cutaway & Top Slice CAD)">
        <span className="te-scrub-top">L{currentLayerNum}</span>
        <span className="te-scrub-sub">{currentZMm}</span>
        <button
          className="te-scrub-step"
          onClick={() => stepLayerBy(1)}
          title="Next layer (+1)"
          aria-label="Next layer"
        >
          ▲
        </button>
        <div
          ref={scrubTrackRef}
          className="te-scrub-track"
          onPointerDown={(e) => {
            e.preventDefault();
            e.currentTarget.setPointerCapture(e.pointerId);
            draggingScrubRef.current = true;
            updateCutawayFromClientY(e.clientY);
          }}
          onPointerMove={(e) => {
            if (!draggingScrubRef.current) return;
            updateCutawayFromClientY(e.clientY);
          }}
          onPointerUp={(e) => {
            draggingScrubRef.current = false;
            try {
              e.currentTarget.releasePointerCapture(e.pointerId);
            } catch {
              // ignore
            }
          }}
          onPointerCancel={() => {
            draggingScrubRef.current = false;
          }}
          onWheel={(e) => {
            e.preventDefault();
            stepLayerBy(e.deltaY < 0 ? 5 : -5);
          }}
        >
          <div className="te-scrub-rail" />
          <div className="te-scrub-fill" style={{ height: `${scrubPct}%` }} />
          <div className="te-scrub-thumb" style={{ bottom: `${scrubPct}%` }} />
        </div>
        <button
          className="te-scrub-step"
          onClick={() => stepLayerBy(-1)}
          title="Previous layer (-1)"
          aria-label="Previous layer"
        >
          ▼
        </button>
        <span className="te-scrub-sub">/{stats.trueLayerCount}</span>
      </div>

      {!compact && (
        <div className="te-stage-telemetry">
          <div className="te-tel-cell">
            <span className="te-tel-k">build plate</span>
            <span className="te-tel-v">
              {volumeSpec.x_mm} × {volumeSpec.y_mm} mm
            </span>
          </div>
          <div className="te-tel-cell">
            <span className="te-tel-k">envelope (w×d×h)</span>
            <span className="te-tel-v">
              {Math.round(stats.maxWidthMm)} × {Math.round(stats.maxDepthMm)} ×{' '}
              {config.shape.height_mm} mm
            </span>
          </div>
          <div className="te-tel-cell">
            <span className="te-tel-k">layers</span>
            <span className="te-tel-v">
              {stats.trueLayerCount} × {config.printer.layer_height_mm.toFixed(2)} mm
            </span>
          </div>
          <div className="te-tel-cell">
            <span className="te-tel-k">polar grid</span>
            <span className="te-tel-v">
              {stats.columnCount} cols · {gridStyleLabel}
            </span>
          </div>
          <div className="te-tel-cell">
            <span className="te-tel-k">ams swaps</span>
            <span className="te-tel-v te-accent-mono">
              {stats.estimatedSwaps === 0 ? '0 (1 spool)' : `${stats.estimatedSwaps} (1/layer)`}
            </span>
          </div>
        </div>
      )}
    </section>
  );
};
