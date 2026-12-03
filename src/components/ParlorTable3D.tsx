import React, {useEffect, useRef} from 'react';
import * as THREE from 'three';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {
  ChitsTournamentGameState,
  ROLE_INFO,
  RoleId,
} from '../chitsEngine';
import {THEME} from '../constants';

export type CameraPreset = 'angled' | 'overview' | 'closeup';

export interface LocalSecretReveal {
  roundId: string;
  chitIndex: number;
  role: RoleId;
}

export interface ParlorTable3DProps {
  gameState: ChitsTournamentGameState;
  myPlayerId: string | null;
  isMyTurn: boolean;
  localSecret: LocalSecretReveal | null;
  isLocallyFolded: boolean;
  selectedSuspectIndex: number | null;
  hoveredChitIndex: number | null;
  cameraPreset: CameraPreset;
  loadedImages: Record<string, HTMLImageElement>;
  resolvePlayerName: (id: string | null | undefined) => string;
  onHoverChit: (index: number | null) => void;
  onSelectChit: (index: number) => void;
  onToggleLocalFold: () => void;
}

interface Chit3DCoords {
  x: number;
  z: number;
  rotY: number;
}

const CHIT_3D_SLOTS_WIDE: Chit3DCoords[] = [
  {x: -2.0, z: -0.92, rotY: 0.14},
  {x: 0.0, z: -1.22, rotY: -0.02},
  {x: 2.0, z: -0.92, rotY: -0.14},
  {x: -1.15, z: 1.02, rotY: 0.08},
  {x: 1.15, z: 1.02, rotY: -0.08},
];

// Portrait-first 2-1-2 formation so all 5 chits are large, unclipped, and easy to tap on 360px-412px phones
const CHIT_3D_SLOTS_PORTRAIT: Chit3DCoords[] = [
  {x: -1.08, z: -1.32, rotY: 0.09},
  {x: 1.08, z: -1.32, rotY: -0.09},
  {x: 0.0, z: -0.04, rotY: 0.0},
  {x: -1.08, z: 1.24, rotY: 0.07},
  {x: 1.08, z: 1.24, rotY: -0.07},
];

function getResponsiveChitSlot(index: number, aspect: number): Chit3DCoords {
  const wide = CHIT_3D_SLOTS_WIDE[index] || CHIT_3D_SLOTS_WIDE[0];
  const portrait = CHIT_3D_SLOTS_PORTRAIT[index] || CHIT_3D_SLOTS_PORTRAIT[0];
  // Blend smoothly between portrait (< 0.82) and wide (>= 1.15)
  const t = Math.max(0, Math.min(1, (aspect - 0.82) / 0.33));
  return {
    x: THREE.MathUtils.lerp(portrait.x, wide.x, t),
    z: THREE.MathUtils.lerp(portrait.z, wide.z, t),
    rotY: THREE.MathUtils.lerp(portrait.rotY, wide.rotY, t),
  };
}

const SEAT_3D_POSITIONS: Array<{x: number; z: number; angle: number}> = [
  {x: 0, z: 3.7, angle: 0},
  {x: -3.5, z: 1.1, angle: Math.PI * 0.4},
  {x: -2.2, z: -3.0, angle: Math.PI * 0.8},
  {x: 2.2, z: -3.0, angle: -Math.PI * 0.8},
  {x: 3.5, z: 1.1, angle: -Math.PI * 0.4},
];

// Pre-allocated module-scope scratch objects (zero GC in render loop)
const _raycaster = new THREE.Raycaster();
const _pointerNdc = new THREE.Vector2();
const _targetCamPos = new THREE.Vector3();
const _targetLookAt = new THREE.Vector3();
const _currentLookAt = new THREE.Vector3(0, 0.2, 0);

function detectSoftwareWebGL(): boolean {
  if (typeof document === 'undefined') return true;
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createProceduralNoiseBumpTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 2) {
    for (let x = 0; x < 128; x += 2) {
      const v = 110 + ((x * 37 + y * 73) % 36);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(x, y, 2, 2);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  return tex;
}

function renderRolePlaqueCanvas(
  canvas: HTMLCanvasElement,
  role: RoleId | null,
  roleImg: HTMLImageElement | undefined,
  chitNumber: number,
  ownerLabel: string,
  statusLabel: string,
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;

  // Warm antique parchment background
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#FBF3E4');
  grad.addColorStop(0.5, '#F2E2C4');
  grad.addColorStop(1, '#E2CCA2');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Ornate border
  const borderColor = role ? ROLE_INFO[role].accent : '#D9A441';
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 10, w - 20, h - 20);

  ctx.strokeStyle = '#6B4C1B';
  ctx.lineWidth = 2;
  ctx.strokeRect(20, 20, w - 40, h - 40);

  if (role) {
    const meta = ROLE_INFO[role];
    // Draw role image medallion or emblem circle
    const cx = w * 0.5;
    const cy = h * 0.39;
    const rad = 64;

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.fillStyle = meta.surface;
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = meta.accent;
    ctx.stroke();
    ctx.clip();

    if (roleImg && roleImg.complete && roleImg.naturalWidth > 0) {
      ctx.drawImage(roleImg, cx - rad, cy - rad, rad * 2, rad * 2);
    }
    ctx.restore();

    // Role Title
    ctx.fillStyle = '#23170B';
    ctx.font = '900 32px Cinzel, Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(meta.title, w * 0.5, h * 0.72);

    // Role Subtitle pill
    ctx.fillStyle = meta.surface;
    ctx.fillRect(34, h * 0.81, w - 68, 28);
    ctx.strokeStyle = meta.accent;
    ctx.lineWidth = 2;
    ctx.strokeRect(34, h * 0.81, w - 68, 28);

    ctx.fillStyle = '#F5EAD6';
    ctx.font = '700 13px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(meta.subtitle.toUpperCase(), w * 0.5, h * 0.81 + 14);
  } else {
    // Sealed secret interior
    ctx.fillStyle = '#5C4424';
    ctx.font = '900 24px Cinzel, Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`CHIT #${chitNumber}`, w * 0.5, h * 0.42);

    ctx.fillStyle = '#3B280D';
    ctx.font = '700 16px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(ownerLabel.slice(0, 16), w * 0.5, h * 0.62);

    ctx.fillStyle = '#8C6220';
    ctx.font = '800 14px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(statusLabel, w * 0.5, h * 0.78);
  }
}

export function ParlorTable3D({
  gameState,
  myPlayerId,
  isMyTurn,
  localSecret,
  isLocallyFolded,
  selectedSuspectIndex,
  hoveredChitIndex,
  cameraPreset,
  loadedImages,
  resolvePlayerName,
  onHoverChit,
  onSelectChit,
  onToggleLocalFold,
}: ParlorTable3DProps) {
  const mountRef = useRef<HTMLDivElement>(null);

  // Store latest props in refs so 60fps Three.js loop never tears down or re-mounts WebGL
  const stateRef = useRef({
    gameState,
    myPlayerId,
    isMyTurn,
    localSecret,
    isLocallyFolded,
    selectedSuspectIndex,
    hoveredChitIndex,
    cameraPreset,
    loadedImages,
    resolvePlayerName,
    onHoverChit,
    onSelectChit,
    onToggleLocalFold,
  });
  stateRef.current = {
    gameState,
    myPlayerId,
    isMyTurn,
    localSecret,
    isLocallyFolded,
    selectedSuspectIndex,
    hoveredChitIndex,
    cameraPreset,
    loadedImages,
    resolvePlayerName,
    onHoverChit,
    onSelectChit,
    onToggleLocalFold,
  };

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const width = Math.max(280, container.clientWidth || window.innerWidth);
    const height = Math.max(240, container.clientHeight || window.innerHeight);
    const initialAspect = width / height;

    const scene = new THREE.Scene();
    const horizonColor = new THREE.Color(0x100e14);
    scene.background = horizonColor;
    scene.fog = new THREE.FogExp2(0x100e14, 0.032);

    const camera = new THREE.PerspectiveCamera(
      initialAspect < 0.85 ? 48 : 42,
      initialAspect,
      0.1,
      80,
    );
    camera.position.set(0, initialAspect < 0.85 ? 6.8 : 5.4, initialAspect < 0.85 ? 5.3 : 5.2);
    camera.lookAt(0, 0.15, 0);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    const maxDpr = width < 768 ? 1.5 : 2;
    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, maxDpr),
    );
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    // Studio Environment Map (RoomEnvironment + PMREMGenerator)
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTexture = pmremGenerator.fromScene(
      new RoomEnvironment(),
      0.04,
    ).texture;
    scene.environment = envTexture;
    pmremGenerator.dispose();

    const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();
    const bumpTex = createProceduralNoiseBumpTexture();

    // =========================================================
    // 1. WARM / COOL 3-POINT STUDIO LIGHTING RIG
    // =========================================================
    const hemiLight = new THREE.HemisphereLight(0x88a6d8, 0x291a12, 0.8);
    hemiLight.position.set(0, 12, 0);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xffe0a3, 2.2);
    keyLight.position.set(4.5, 8.5, 4.2);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    const d = 6.2;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 22;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x7aa2f7, 0.85);
    rimLight.position.set(-5.5, 5.0, -5.5);
    scene.add(rimLight);

    const candleLight = new THREE.PointLight(0xffb85c, 2.4, 14, 1.8);
    candleLight.position.set(0, 2.4, 0);
    scene.add(candleLight);

    // =========================================================
    // 2. COMPOSITE 9-PART ROYAL OCTAGONAL PARLOR TABLE (THREE.Group)
    // =========================================================
    const floorY = -1.6;
    const parlorFloorGeo = new THREE.CircleGeometry(18, 32);
    const parlorFloorMat = new THREE.MeshStandardMaterial({
      color: 0x131018,
      roughness: 0.92,
      metalness: 0.05,
      bumpMap: bumpTex,
      bumpScale: 0.015,
    });
    const parlorFloor = new THREE.Mesh(parlorFloorGeo, parlorFloorMat);
    parlorFloor.rotation.x = -Math.PI / 2;
    parlorFloor.position.y = floorY;
    parlorFloor.receiveShadow = true;
    scene.add(parlorFloor);

    const tableGroup = new THREE.Group();
    scene.add(tableGroup);

    // Part 1: Table Contact Shadow Disc on Parlor Floor (y = floorY + 0.015)
    const tableShadowGeo = new THREE.CircleGeometry(4.6, 32);
    const tableShadowMat = new THREE.MeshBasicMaterial({
      color: 0x050408,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });
    const tableShadow = new THREE.Mesh(tableShadowGeo, tableShadowMat);
    tableShadow.rotation.x = -Math.PI / 2;
    tableShadow.position.y = floorY + 0.015;
    tableGroup.add(tableShadow);

    // Shared materials with varied roughness/metalness (>= 0.25 difference)
    const mahoganyMat = new THREE.MeshStandardMaterial({
      color: 0x3b1e12,
      roughness: 0.45,
      metalness: 0.1,
      bumpMap: bumpTex,
      bumpScale: 0.01,
    });
    const velvetMat = new THREE.MeshStandardMaterial({
      color: 0x1a1722,
      roughness: 0.9,
      metalness: 0.02,
      bumpMap: bumpTex,
      bumpScale: 0.018,
    });
    const brushedGoldMat = new THREE.MeshStandardMaterial({
      color: 0xd9a441,
      roughness: 0.2,
      metalness: 0.92,
    });
    const darkBronzeMat = new THREE.MeshStandardMaterial({
      color: 0x5c421c,
      roughness: 0.48,
      metalness: 0.78,
    });

    // Part 2: Sculpted Pedestal Column (LatheGeometry)
    const lathePoints = [
      new THREE.Vector2(0.0, floorY),
      new THREE.Vector2(1.45, floorY),
      new THREE.Vector2(1.3, floorY + 0.2),
      new THREE.Vector2(0.68, floorY + 0.45),
      new THREE.Vector2(0.55, floorY + 0.95),
      new THREE.Vector2(0.85, floorY + 1.35),
      new THREE.Vector2(1.8, -0.15),
    ];
    const pedestalGeo = new THREE.LatheGeometry(lathePoints, 16);
    const pedestalMesh = new THREE.Mesh(pedestalGeo, mahoganyMat);
    pedestalMesh.castShadow = !isSoftwareGl;
    pedestalMesh.receiveShadow = true;
    tableGroup.add(pedestalMesh);

    // Part 3: 4 Carved Mahogany Base Legs
    const legGeo = new THREE.BoxGeometry(0.36, 0.26, 2.4);
    for (let i = 0; i < 4; i++) {
      const leg = new THREE.Mesh(legGeo, mahoganyMat);
      leg.position.y = floorY + 0.13;
      leg.rotation.y = (i * Math.PI) / 2 + Math.PI / 4;
      tableGroup.add(leg);
    }

    // Part 4: Octagonal Mahogany Table Rim
    const outerRimGeo = new THREE.CylinderGeometry(4.45, 4.6, 0.26, 8);
    const outerRimMesh = new THREE.Mesh(outerRimGeo, mahoganyMat);
    outerRimMesh.position.y = -0.13;
    outerRimMesh.rotation.y = Math.PI / 8;
    outerRimMesh.receiveShadow = true;
    outerRimMesh.castShadow = !isSoftwareGl;
    tableGroup.add(outerRimMesh);

    // Part 5: Recessed Charcoal Velvet Playing Surface (offset y = 0.02 to avoid Z-fighting)
    const velvetGeo = new THREE.CylinderGeometry(3.95, 3.95, 0.04, 8);
    const velvetMesh = new THREE.Mesh(velvetGeo, velvetMat);
    velvetMesh.position.y = 0.01;
    velvetMesh.rotation.y = Math.PI / 8;
    velvetMesh.receiveShadow = true;
    tableGroup.add(velvetMesh);

    // Part 6: Gilded Brass Octagonal Inner Frame Ring
    const brassRingGeo = new THREE.RingGeometry(3.78, 3.92, 8);
    const brassRingMesh = new THREE.Mesh(brassRingGeo, brushedGoldMat);
    brassRingMesh.rotation.x = -Math.PI / 2;
    brassRingMesh.rotation.z = Math.PI / 8;
    brassRingMesh.position.y = 0.035;
    tableGroup.add(brassRingMesh);

    // Part 7: Central Royal Medallion Inlay
    const centerInlayGeo = new THREE.RingGeometry(0.55, 0.64, 24);
    const centerInlayMesh = new THREE.Mesh(centerInlayGeo, brushedGoldMat);
    centerInlayMesh.rotation.x = -Math.PI / 2;
    centerInlayMesh.position.y = 0.036;
    tableGroup.add(centerInlayMesh);

    // Part 8: 4 Corner Brass Candleholders with Flickering Flame Meshes
    const candleFlames: THREE.Mesh[] = [];
    const holderBaseGeo = new THREE.CylinderGeometry(0.14, 0.2, 0.16, 12);
    const candleWaxGeo = new THREE.CylinderGeometry(0.07, 0.075, 0.26, 12);
    const candleWaxMat = new THREE.MeshStandardMaterial({
      color: 0xf5ead6,
      roughness: 0.65,
      metalness: 0.02,
    });
    const flameGeo = new THREE.ConeGeometry(0.055, 0.16, 10);
    const flameMat = new THREE.MeshBasicMaterial({color: 0xffcf6e});

    const candleCorners = [
      {x: -3.25, z: -2.15},
      {x: 3.25, z: -2.15},
      {x: -3.25, z: 2.15},
      {x: 3.25, z: 2.15},
    ];
    candleCorners.forEach((c) => {
      const candleUnit = new THREE.Group();
      candleUnit.position.set(c.x, 0.03, c.z);

      const base = new THREE.Mesh(holderBaseGeo, brushedGoldMat);
      base.position.y = 0.08;
      candleUnit.add(base);

      const wax = new THREE.Mesh(candleWaxGeo, candleWaxMat);
      wax.position.y = 0.28;
      candleUnit.add(wax);

      const flame = new THREE.Mesh(flameGeo, flameMat);
      flame.position.y = 0.47;
      candleUnit.add(flame);
      candleFlames.push(flame);

      tableGroup.add(candleUnit);
    });

    // Part 9: 5 Royal Seat Totems around the Octagonal Perimeter
    const seatTotems: THREE.Mesh[] = [];
    const totemBaseGeo = new THREE.CylinderGeometry(0.24, 0.28, 0.08, 16);
    const totemRingGeo = new THREE.TorusGeometry(0.26, 0.025, 8, 24);
    SEAT_3D_POSITIONS.forEach((pos) => {
      const seatGroup = new THREE.Group();
      seatGroup.position.set(pos.x, 0.035, pos.z);
      seatGroup.rotation.y = pos.angle;

      const base = new THREE.Mesh(totemBaseGeo, darkBronzeMat);
      base.position.y = 0.04;
      seatGroup.add(base);

      const ringMat = brushedGoldMat.clone();
      const ring = new THREE.Mesh(totemRingGeo, ringMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.085;
      seatGroup.add(ring);
      seatTotems.push(ring);

      tableGroup.add(seatGroup);
    });

    // =========================================================
    // 3. FIVE INTERACTIVE 6-PART 3D HINGED PAPER CHITS
    // =========================================================
    interface Chit3DInstance {
      index: number;
      root: THREE.Group;
      upperLeafPivot: THREE.Group;
      sealMesh: THREE.Mesh;
      ringHighlight: THREE.Mesh;
      plaqueCanvas: HTMLCanvasElement;
      plaqueTexture: THREE.CanvasTexture;
      hitProxy: THREE.Mesh;
      hoverLift: number;
      glideProgress: number;
      unfoldProgress: number;
      lastTextureSignature: string;
    }

    const chitInstances: Chit3DInstance[] = [];
    const hitProxies: THREE.Mesh[] = [];

    const parchmentLeafMat = new THREE.MeshStandardMaterial({
      color: 0xf3e5c8,
      roughness: 0.76,
      metalness: 0.04,
      bumpMap: bumpTex,
      bumpScale: 0.008,
    });
    const waxSealMat = new THREE.MeshStandardMaterial({
      color: 0xb82436,
      roughness: 0.36,
      metalness: 0.18,
    });

    const chitW = 1.12;
    const chitD = 1.38;
    const leafThick = 0.032;

    const lowerLeafGeo = new THREE.BoxGeometry(chitW, leafThick, chitD);
    const upperLeafGeo = new THREE.BoxGeometry(chitW, leafThick, chitD);
    // Shift upper leaf geometry forward so its back edge sits on the hinge pivot (z = 0)
    upperLeafGeo.translate(0, leafThick * 0.5, chitD * 0.5);

    const sealGeo = new THREE.CylinderGeometry(0.19, 0.21, 0.04, 20);
    const sealEmblemGeo = new THREE.CylinderGeometry(0.13, 0.13, 0.05, 12);
    const chitShadowGeo = new THREE.CircleGeometry(0.82, 24);
    const highlightRingGeo = new THREE.RingGeometry(0.76, 0.86, 24);
    const hitProxyGeo = new THREE.BoxGeometry(chitW * 1.38, 0.42, chitD * 1.38);
    const hitProxyMat = new THREE.MeshBasicMaterial({visible: false});

    for (let i = 0; i < 5; i++) {
      const slot = getResponsiveChitSlot(i, camera.aspect);
      const root = new THREE.Group();
      root.position.set(slot.x, 0.05, slot.z);
      root.rotation.y = slot.rotY;
      scene.add(root);

      // Part 1: Contact Shadow Disc
      const shadowMat = new THREE.MeshBasicMaterial({
        color: 0x050408,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
      });
      const shadowDisc = new THREE.Mesh(chitShadowGeo, shadowMat);
      shadowDisc.rotation.x = -Math.PI / 2;
      shadowDisc.position.y = -0.012;
      root.add(shadowDisc);

      // Part 2: Selection / Hover Ring Highlight
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xf3cf7a,
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const ringHighlight = new THREE.Mesh(highlightRingGeo, ringMat);
      ringHighlight.rotation.x = -Math.PI / 2;
      ringHighlight.position.y = -0.008;
      root.add(ringHighlight);

      // Part 3: Lower Parchment Base Leaf
      const lowerLeaf = new THREE.Mesh(lowerLeafGeo, parchmentLeafMat);
      lowerLeaf.castShadow = !isSoftwareGl;
      lowerLeaf.receiveShadow = true;
      root.add(lowerLeaf);

      // Part 4: Inner Role Medallion Plaque (Procedural CanvasTexture in SRGBColorSpace)
      const plaqueCanvas = document.createElement('canvas');
      plaqueCanvas.width = 256;
      plaqueCanvas.height = 320;
      renderRolePlaqueCanvas(
        plaqueCanvas,
        null,
        undefined,
        i + 1,
        `Chit #${i + 1}`,
        'SEALED',
      );
      const plaqueTexture = new THREE.CanvasTexture(plaqueCanvas);
      plaqueTexture.colorSpace = THREE.SRGBColorSpace;
      plaqueTexture.anisotropy = maxAnisotropy;

      const plaqueGeo = new THREE.PlaneGeometry(chitW * 0.9, chitD * 0.9);
      const plaqueMat = new THREE.MeshStandardMaterial({
        map: plaqueTexture,
        color: 0xffffff,
        roughness: 0.55,
        metalness: 0.08,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
      const plaqueMesh = new THREE.Mesh(plaqueGeo, plaqueMat);
      plaqueMesh.rotation.x = -Math.PI / 2;
      plaqueMesh.position.y = leafThick * 0.5 + 0.004;
      root.add(plaqueMesh);

      // Part 5: Hinged Upper Folding Parchment Leaf (pivoted at back edge z = -chitD * 0.5)
      const upperLeafPivot = new THREE.Group();
      upperLeafPivot.position.set(0, leafThick * 0.5, -chitD * 0.5);
      root.add(upperLeafPivot);

      const upperLeaf = new THREE.Mesh(upperLeafGeo, parchmentLeafMat);
      upperLeaf.castShadow = !isSoftwareGl;
      upperLeaf.receiveShadow = true;
      upperLeafPivot.add(upperLeaf);

      // Part 6: Embossed Wax Seal + Gold Crown Crest on Upper Leaf
      const sealGroup = new THREE.Group();
      sealGroup.position.set(0, leafThick + 0.02, chitD * 0.5);
      upperLeafPivot.add(sealGroup);

      const sealMesh = new THREE.Mesh(sealGeo, waxSealMat.clone());
      sealGroup.add(sealMesh);

      const sealCrest = new THREE.Mesh(sealEmblemGeo, brushedGoldMat);
      sealCrest.position.y = 0.01;
      sealGroup.add(sealCrest);

      // Raycast proxy mesh
      const hitProxy = new THREE.Mesh(hitProxyGeo, hitProxyMat);
      hitProxy.userData = {chitIndex: i};
      root.add(hitProxy);
      hitProxies.push(hitProxy);

      chitInstances.push({
        index: i,
        root,
        upperLeafPivot,
        sealMesh,
        ringHighlight,
        plaqueCanvas,
        plaqueTexture,
        hitProxy,
        hoverLift: 0,
        glideProgress: 0,
        unfoldProgress: 0,
        lastTextureSignature: '',
      });
    }

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // =========================================================
    // 4. RAYCASTING POINTER INTERACTION
    // =========================================================
    let lastHoverCheck = 0;

    const getRayHitChitIndex = (clientX: number, clientY: number): number | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      _pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      _pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      _raycaster.setFromCamera(_pointerNdc, camera);
      const hits = _raycaster.intersectObjects(hitProxies, false);
      if (hits.length > 0) {
        const idx = hits[0].object.userData?.chitIndex;
        if (typeof idx === 'number') return idx;
      }
      return null;
    };

    const handlePointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastHoverCheck < 32) return;
      lastHoverCheck = now;
      const hitIdx = getRayHitChitIndex(e.clientX, e.clientY);
      stateRef.current.onHoverChit(hitIdx);
    };

    const handlePointerDown = (e: PointerEvent) => {
      const s = stateRef.current;
      const gs = s.gameState;
      if (gs.status !== 'PLAYING' || !s.isMyTurn) return;

      const hitIdx = getRayHitChitIndex(e.clientX, e.clientY);
      if (
        gs.phase === 'CHIT_DRAW' &&
        gs.pendingChitIndex !== null &&
        hitIdx === gs.pendingChitIndex
      ) {
        s.onToggleLocalFold();
        return;
      }
      if (hitIdx !== null) {
        s.onSelectChit(hitIdx);
      }
    };

    const domElem = renderer.domElement;
    domElem.addEventListener('pointermove', handlePointerMove);
    domElem.addEventListener('pointerdown', handlePointerDown);

    const handleResize = () => {
      if (!container) return;
      const w = Math.max(280, container.clientWidth || window.innerWidth);
      const h = Math.max(240, container.clientHeight || window.innerHeight);
      const aspect = w / h;
      camera.aspect = aspect;
      camera.fov = aspect < 0.85 ? 48 : 42;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(
        isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, w < 768 ? 1.5 : 2),
      );
      renderer.setSize(w, h);
    };
    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);
    window.addEventListener('resize', handleResize);

    // =========================================================
    // 5. SOFTWARE-WEBGL GUARDED ANIMATION LOOP (`afterDraw`)
    // =========================================================
    let frameId = 0;
    let isDisposed = false;
    let lastTimeMs = performance.now();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (isDisposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function tick() {
      if (isDisposed) return;
      const nowMs = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastTimeMs) / 1000));
      lastTimeMs = nowMs;
      const elapsedSec = nowMs * 0.001;

      const s = stateRef.current;
      const gs = s.gameState;
      const aspect = camera.aspect;
      const isPortrait = aspect < 0.85;
      const portraitFactor = isPortrait
        ? Math.min(1.4, (0.85 - aspect) * 2.4)
        : 0;

      // Subtle candlelight flicker
      candleLight.intensity = 2.25 + Math.sin(elapsedSec * 7.5) * 0.18;
      candleFlames.forEach((flame, idx) => {
        const sScale = 0.92 + 0.14 * Math.sin(elapsedSec * 9 + idx * 1.7);
        flame.scale.set(1, sScale, 1);
      });

      // Responsive camera choreography with exponential damping
      if (s.cameraPreset === 'overview') {
        _targetCamPos.set(0, 7.6 + portraitFactor * 1.6, 1.3 + portraitFactor * 0.35);
        _targetLookAt.set(0, 0, isPortrait ? 0.15 : 0);
      } else if (s.cameraPreset === 'closeup') {
        _targetCamPos.set(0, 3.8 + portraitFactor * 1.2, 3.4 + portraitFactor * 0.85);
        _targetLookAt.set(0, 0.35, 0);
      } else {
        const swayX = prefersReducedMotion ? 0 : Math.sin(elapsedSec * 0.35) * 0.18;
        const swayZ = prefersReducedMotion ? 0 : Math.cos(elapsedSec * 0.25) * 0.1;
        _targetCamPos.set(
          swayX,
          5.3 + portraitFactor * 1.65,
          5.0 + portraitFactor * 0.75 + swayZ,
        );
        _targetLookAt.set(0, isPortrait ? 0.02 : 0.15, isPortrait ? 0.12 : 0);
      }

      const camDamp = prefersReducedMotion ? 18 : 5;
      camera.position.x = THREE.MathUtils.damp(
        camera.position.x,
        _targetCamPos.x,
        camDamp,
        dt,
      );
      camera.position.y = THREE.MathUtils.damp(
        camera.position.y,
        _targetCamPos.y,
        camDamp,
        dt,
      );
      camera.position.z = THREE.MathUtils.damp(
        camera.position.z,
        _targetCamPos.z,
        camDamp,
        dt,
      );
      _currentLookAt.x = THREE.MathUtils.damp(
        _currentLookAt.x,
        _targetLookAt.x,
        camDamp + 1,
        dt,
      );
      _currentLookAt.y = THREE.MathUtils.damp(
        _currentLookAt.y,
        _targetLookAt.y,
        camDamp + 1,
        dt,
      );
      _currentLookAt.z = THREE.MathUtils.damp(
        _currentLookAt.z,
        _targetLookAt.z,
        camDamp + 1,
        dt,
      );
      camera.lookAt(_currentLookAt);

      // Highlight active player's seat totem
      seatTotems.forEach((ring, idx) => {
        const mat = ring.material as THREE.MeshStandardMaterial;
        const isTurnSeat =
          gs.status === 'PLAYING' &&
          idx === gs.activePlayerIndex &&
          gs.phase !== 'RESULT';
        mat.emissive.setHex(isTurnSeat ? 0xd9a441 : 0x000000);
        mat.emissiveIntensity = isTurnSeat ? 0.65 : 0;
      });

      const isInspectingOwnChit =
        gs.status === 'PLAYING' &&
        gs.phase === 'CHIT_DRAW' &&
        gs.pendingChitIndex !== null &&
        s.isMyTurn;

      // Update each of the 5 3D Chits
      for (let i = 0; i < chitInstances.length; i++) {
        const inst = chitInstances[i];
        const chitState = gs.chits[i];
        const slot = getResponsiveChitSlot(i, aspect);

        const isCenterStageThis =
          isInspectingOwnChit && gs.pendingChitIndex === i;
        const isHoveredOrSuspect =
          s.hoveredChitIndex === i ||
          (gs.phase === 'DEDUCTION' && s.selectedSuspectIndex === i);

        inst.hoverLift = THREE.MathUtils.damp(
          inst.hoverLift,
          isHoveredOrSuspect ? 1 : 0,
          10,
          dt,
        );
        inst.glideProgress = THREE.MathUtils.damp(
          inst.glideProgress,
          isCenterStageThis ? 1 : 0,
          prefersReducedMotion ? 16 : 6.5,
          dt,
        );

        // Determine if this 3D chit should physically unfold its upper hinge leaf
        const shouldUnfold =
          (isCenterStageThis && !s.isLocallyFolded) ||
          Boolean(chitState?.revealedRole);
        inst.unfoldProgress = THREE.MathUtils.damp(
          inst.unfoldProgress,
          shouldUnfold ? 1 : 0,
          prefersReducedMotion ? 16 : 6.5,
          dt,
        );

        // Interpolate position between table slot and elevated center-stage inspection pose
        const centerStageY = isPortrait ? 2.15 : 1.78;
        const centerStageZ = isPortrait ? 1.25 : 1.52;
        const targetX = THREE.MathUtils.lerp(slot.x, 0, inst.glideProgress);
        const targetY = THREE.MathUtils.lerp(
          0.05 + inst.hoverLift * 0.14,
          centerStageY,
          inst.glideProgress,
        );
        const targetZ = THREE.MathUtils.lerp(
          slot.z,
          centerStageZ,
          inst.glideProgress,
        );

        inst.root.position.set(targetX, targetY, targetZ);
        inst.root.rotation.y = THREE.MathUtils.lerp(
          slot.rotY,
          0,
          inst.glideProgress,
        );
        inst.root.rotation.x = THREE.MathUtils.lerp(
          0,
          isPortrait ? 0.6 : 0.52,
          inst.glideProgress,
        );

        // Rotate the upper parchment leaf around its back hinge from 0 to -160 degrees
        inst.upperLeafPivot.rotation.x =
          -inst.unfoldProgress * Math.PI * 0.86;

        // Update wax seal color (Gold if confirmed, Cobalt if Police, Crimson otherwise)
        const sealMat = inst.sealMesh.material as THREE.MeshStandardMaterial;
        if (chitState?.revealedRole === 'POLICE') {
          sealMat.color.setHex(0x2d6cdf);
        } else if (chitState?.confirmed) {
          sealMat.color.setHex(0xd9a441);
        } else {
          sealMat.color.setHex(0xb82436);
        }

        // Update highlight ring color & opacity
        const ringMat = inst.ringHighlight.material as THREE.MeshBasicMaterial;
        if (gs.phase === 'DEDUCTION' && s.selectedSuspectIndex === i) {
          ringMat.color.setHex(0xe0485a);
          ringMat.opacity = 0.85;
        } else if (chitState?.revealedRole === 'POLICE') {
          ringMat.color.setHex(0x4a8fe7);
          ringMat.opacity = 0.75;
        } else if (inst.hoverLift > 0.05) {
          ringMat.color.setHex(0xf3cf7a);
          ringMat.opacity = inst.hoverLift * 0.7;
        } else {
          ringMat.opacity = 0;
        }

        // Determine visible role on inner plaque (strictly private for local picker or public revealedRole)
        const roleToDisplay: RoleId | null =
          chitState?.revealedRole ||
          (isCenterStageThis &&
          s.localSecret &&
          s.localSecret.roundId === gs.roundId &&
          s.localSecret.chitIndex === i
            ? s.localSecret.role
            : null);

        const ownerLabel = chitState?.claimedByPlayerId
          ? s.resolvePlayerName(chitState.claimedByPlayerId)
          : `Chit #${i + 1}`;
        const statusLabel = chitState?.confirmed
          ? 'CONFIRMED'
          : chitState?.claimedByPlayerId
            ? 'INSPECTING'
            : 'TAP TO PICK';
        const roleImg = roleToDisplay
          ? s.loadedImages[ROLE_INFO[roleToDisplay].assetKey]
          : undefined;
        const imgLoadedFlag = Boolean(
          roleImg && roleImg.complete && roleImg.naturalWidth > 0,
        );

        const sig = `${roleToDisplay || 'NONE'}|${ownerLabel}|${statusLabel}|${imgLoadedFlag}`;
        if (inst.lastTextureSignature !== sig) {
          inst.lastTextureSignature = sig;
          renderRolePlaqueCanvas(
            inst.plaqueCanvas,
            roleToDisplay,
            roleImg,
            i + 1,
            ownerLabel,
            statusLabel,
          );
          inst.plaqueTexture.needsUpdate = true;
        }
      }

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    tick();

    return () => {
      isDisposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      window.removeEventListener('resize', handleResize);
      domElem.removeEventListener('pointermove', handlePointerMove);
      domElem.removeEventListener('pointerdown', handlePointerDown);
      envTexture.dispose();
      bumpTex.dispose();
      renderer.dispose();
    };
  }, []);

  return (
    <div
      ref={mountRef}
      data-testid="parlor-table-3d"
      className="w-full h-full relative overflow-hidden"
    />
  );
}
