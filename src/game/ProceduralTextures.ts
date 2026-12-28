import * as THREE from 'three';

export type TrafficSignKind = 'pare' | 'limite40' | 'siga_esq';

export type ExternalPbrCategory =
  | 'reboco'
  | 'tijolo'
  | 'telha'
  | 'asfalto'
  | 'calcada'
  | 'grama_terra'
  | 'metal_botijao';

export interface ExternalPbrCategoryMaps {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
  aoMap?: THREE.Texture;
}

export type ExternalPbrBundle = Partial<Record<ExternalPbrCategory, ExternalPbrCategoryMaps>>;

export interface ProceduralTextureSet {
  asphaltMap: THREE.CanvasTexture;
  dirtMap: THREE.CanvasTexture;
  sidewalkMap: THREE.CanvasTexture;
  roofTileMap: THREE.CanvasTexture;
  brickMap: THREE.CanvasTexture;
  brickGraffitiMap: THREE.CanvasTexture;
  windowShutterMap: THREE.CanvasTexture;
  gateSlatsMap: THREE.CanvasTexture;
  motoDecalMap: THREE.CanvasTexture;
  tankWingDecalMap: THREE.CanvasTexture;
  licensePlateMap: THREE.CanvasTexture;
  speedBumpMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  scratchDentMapLight: THREE.CanvasTexture;
  scratchDentMapHeavy: THREE.CanvasTexture;
  headlightCrackMap: THREE.CanvasTexture;
  smogHazeMap: THREE.CanvasTexture;
  // 2. TEXTURAS PBR (Normal, Roughness & Metalness maps in linear NoColorSpace)
  asphaltNormalMap: THREE.CanvasTexture;
  asphaltRoughnessMap: THREE.CanvasTexture;
  sidewalkNormalMap: THREE.CanvasTexture;
  sidewalkRoughnessMap: THREE.CanvasTexture;
  brickNormalMap: THREE.CanvasTexture;
  brickRoughnessMap: THREE.CanvasTexture;
  concreteMap: THREE.CanvasTexture;
  concreteNormalMap: THREE.CanvasTexture;
  concreteRoughnessMap: THREE.CanvasTexture;
  glassFacadeMap: THREE.CanvasTexture;
  glassFacadeNormalMap: THREE.CanvasTexture;
  glassFacadeRoughnessMap: THREE.CanvasTexture;
  glassFacadeMetalnessMap: THREE.CanvasTexture;
  glassFacadeEmissiveMaps: THREE.CanvasTexture[];
  // 5. MATERIAL MAKER EQUIV: Roof tile, LPG cylinder brushed metal & motorcycle micro-flake paint PBR
  roofTileNormalMap: THREE.CanvasTexture;
  roofTileRoughnessMap: THREE.CanvasTexture;
  metalNormalMap: THREE.CanvasTexture;
  metalRoughnessMap: THREE.CanvasTexture;
  paintMicroFlakeNormalMap: THREE.CanvasTexture;
  // 4. LUZ EMISSIVA (4 varied residential/office window atlases + light decals)
  windowEmissiveMaps: THREE.CanvasTexture[];
  lightPoolMap: THREE.CanvasTexture;
  reflectionStreakMap: THREE.CanvasTexture;
  headlightConeMap: THREE.CanvasTexture;
  externalPbr: ExternalPbrBundle;
  loadExternalPbrTextures: (
    tier: 'low' | 'medium' | 'high',
    maxAnisotropy: number,
    onApplied?: (bundle: ExternalPbrBundle) => void,
  ) => Promise<ExternalPbrBundle>;
  setMaxAnisotropy: (aniso: number) => void;
  createSignTexture: (text: string, bgHex: string, fgHex: string) => THREE.CanvasTexture;
  getTrafficSignTexture: (kind: TrafficSignKind) => THREE.CanvasTexture;
  dispose: () => void;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  const created: THREE.CanvasTexture[] = [];

  const register = (tex: THREE.CanvasTexture, isColor = true) => {
    tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.anisotropy = maxAnisotropy;
    tex.needsUpdate = true;
    created.push(tex);
    return tex;
  };

  /**
   * Fast tileable Sobel height-to-normal generator for procedural PBR normal maps.
   * Output stays in linear NoColorSpace as required by Three.js physically-based shading.
   */
  const createNormalMapFromHeight = (
    srcCanvas: HTMLCanvasElement,
    strength = 2.0,
    wrap = true,
  ): THREE.CanvasTexture => {
    const w = srcCanvas.width;
    const h = srcCanvas.height;
    const sctx = srcCanvas.getContext('2d')!;
    const src = sctx.getImageData(0, 0, w, h).data;

    const outCanvas = document.createElement('canvas');
    outCanvas.width = w;
    outCanvas.height = h;
    const octx = outCanvas.getContext('2d')!;
    const out = octx.createImageData(w, h);
    const dst = out.data;

    const lum = (x: number, y: number): number => {
      const cx = ((x % w) + w) % w;
      const cy = ((y % h) + h) % h;
      const idx = (cy * w + cx) * 4;
      return (src[idx] * 0.299 + src[idx + 1] * 0.587 + src[idx + 2] * 0.114) / 255;
    };

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const tl = lum(x - 1, y - 1);
        const t = lum(x, y - 1);
        const tr = lum(x + 1, y - 1);
        const l = lum(x - 1, y);
        const r = lum(x + 1, y);
        const bl = lum(x - 1, y + 1);
        const b = lum(x, y + 1);
        const br = lum(x + 1, y + 1);

        const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
        const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
        const dz = 1.0;
        const invLen = 1 / Math.hypot(dx, dy, dz);

        const idx = (y * w + x) * 4;
        dst[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
        dst[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
        dst[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
        dst[idx + 3] = 255;
      }
    }
    octx.putImageData(out, 0, 0);
    const tex = register(new THREE.CanvasTexture(outCanvas), false);
    if (wrap) {
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
    }
    return tex;
  };

  // 1. Brazilian Asphalt Road Texture (aggregate grain, yellow dashed center line & white shoulders)
  const asphaltCanvas = document.createElement('canvas');
  asphaltCanvas.width = 512;
  asphaltCanvas.height = 512;
  const actx = asphaltCanvas.getContext('2d')!;
  actx.fillStyle = '#2a2e37';
  actx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 7500; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const v = 32 + Math.floor(Math.random() * 26);
    actx.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
    actx.fillRect(x, y, 2, 2);
  }
  // Subtle tire wear tracks
  actx.fillStyle = 'rgba(15, 18, 24, 0.22)';
  actx.fillRect(105, 0, 56, 512);
  actx.fillRect(350, 0, 56, 512);
  // White shoulder stripes
  actx.fillStyle = '#e2e8f0';
  actx.fillRect(18, 0, 8, 512);
  actx.fillRect(486, 0, 8, 512);
  // Dashed yellow Brazilian center line
  actx.fillStyle = '#f59e0b';
  for (let y = 16; y < 512; y += 64) {
    actx.fillRect(251, y, 10, 36);
  }
  const asphaltMap = register(new THREE.CanvasTexture(asphaltCanvas));
  asphaltMap.wrapS = THREE.RepeatWrapping;
  asphaltMap.wrapT = THREE.RepeatWrapping;

  // 2. Red-Ochre Dirt Road (Estrada de Terra)
  const dirtCanvas = document.createElement('canvas');
  dirtCanvas.width = 256;
  dirtCanvas.height = 256;
  const dctx = dirtCanvas.getContext('2d')!;
  dctx.fillStyle = '#8d5332';
  dctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 3600; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    dctx.fillStyle = Math.random() > 0.5 ? '#754124' : '#a6653e';
    dctx.fillRect(x, y, 3, 3);
  }
  dctx.fillStyle = 'rgba(70, 35, 18, 0.34)';
  dctx.fillRect(58, 0, 28, 256);
  dctx.fillRect(170, 0, 28, 256);
  const dirtMap = register(new THREE.CanvasTexture(dirtCanvas));
  dirtMap.wrapS = THREE.RepeatWrapping;
  dirtMap.wrapT = THREE.RepeatWrapping;

  // 3. Brazilian Concrete Sidewalk Pavers (Calçada Paulista / Ladrilho Hidráulico com Rejunte)
  const swCanvas = document.createElement('canvas');
  swCanvas.width = 256;
  swCanvas.height = 256;
  const sctx = swCanvas.getContext('2d')!;
  sctx.fillStyle = '#b0b7c3';
  sctx.fillRect(0, 0, 256, 256);

  // Individual modular concrete paver slabs (32x32 grid) with realistic tonal variation
  const tileSize = 32;
  for (let ty = 0; ty < 256; ty += tileSize) {
    for (let tx = 0; tx < 256; tx += tileSize) {
      // Subtle shade difference per slab
      const shade = 175 + Math.floor(Math.sin(tx * 12.3 + ty * 31.7) * 14);
      sctx.fillStyle = `rgb(${shade}, ${shade + 2}, ${shade + 5})`;
      sctx.fillRect(tx + 1, ty + 1, tileSize - 2, tileSize - 2);

      // Top/Left highlight bevel
      sctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
      sctx.fillRect(tx + 1, ty + 1, tileSize - 2, 2);
      sctx.fillRect(tx + 1, ty + 1, 2, tileSize - 2);

      // Bottom/Right shadow bevel
      sctx.fillStyle = 'rgba(40, 45, 55, 0.28)';
      sctx.fillRect(tx + 1, ty + tileSize - 3, tileSize - 2, 2);
      sctx.fillRect(tx + tileSize - 3, ty + 1, 2, tileSize - 2);
    }
  }

  // Stone aggregate grain / speckling
  for (let i = 0; i < 2200; i++) {
    const v = 130 + Math.floor(Math.random() * 90);
    sctx.fillStyle = `rgba(${v}, ${v + 4}, ${v + 8}, 0.6)`;
    sctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }

  // Dark cement joints (rejunte escuro)
  sctx.strokeStyle = '#6b7280';
  sctx.lineWidth = 2;
  for (let i = 0; i <= 256; i += tileSize) {
    sctx.beginPath();
    sctx.moveTo(i, 0);
    sctx.lineTo(i, 256);
    sctx.stroke();
    sctx.beginPath();
    sctx.moveTo(0, i);
    sctx.lineTo(256, i);
    sctx.stroke();
  }
  const sidewalkMap = register(new THREE.CanvasTexture(swCanvas));
  sidewalkMap.wrapS = THREE.RepeatWrapping;
  sidewalkMap.wrapT = THREE.RepeatWrapping;

  // 4. Terracotta Colonial Roof Tiles (Telha Colonial)
  const roofCanvas = document.createElement('canvas');
  roofCanvas.width = 256;
  roofCanvas.height = 256;
  const rctx = roofCanvas.getContext('2d')!;
  rctx.fillStyle = '#a84724';
  rctx.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 16) {
    rctx.fillStyle = '#7c2d12';
    rctx.fillRect(x, 0, 4, 256);
    rctx.fillStyle = '#c85d34';
    rctx.fillRect(x + 5, 0, 7, 256);
  }
  for (let y = 0; y < 256; y += 32) {
    rctx.fillStyle = 'rgba(35,10,3,0.32)';
    rctx.fillRect(0, y, 256, 4);
  }
  const roofTileMap = register(new THREE.CanvasTexture(roofCanvas));
  roofTileMap.wrapS = THREE.RepeatWrapping;
  roofTileMap.wrapT = THREE.RepeatWrapping;

  // 5. Exposed Brazilian Ceramic Brick (Tijolo Baiano)
  const brickCanvas = document.createElement('canvas');
  brickCanvas.width = 256;
  brickCanvas.height = 256;
  const bctx = brickCanvas.getContext('2d')!;
  bctx.fillStyle = '#9e5338';
  bctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1400; i++) {
    bctx.fillStyle = Math.random() > 0.5 ? '#87432b' : '#b26143';
    bctx.fillRect(Math.random() * 256, Math.random() * 256, 4, 3);
  }
  bctx.fillStyle = '#78716c';
  for (let y = 0; y < 256; y += 24) {
    bctx.fillRect(0, y, 256, 3);
    const offset = (y / 24) % 2 === 0 ? 0 : 24;
    for (let x = offset; x < 256; x += 48) {
      bctx.fillRect(x, y, 3, 24);
    }
  }
  const brickMap = register(new THREE.CanvasTexture(brickCanvas));
  brickMap.wrapS = THREE.RepeatWrapping;
  brickMap.wrapT = THREE.RepeatWrapping;

  // 6. Brazilian Street-Art Mural Wall (Muro Grafite)
  const grafCanvas = document.createElement('canvas');
  grafCanvas.width = 512;
  grafCanvas.height = 256;
  const gctx = grafCanvas.getContext('2d')!;
  gctx.fillStyle = '#cbd5e1';
  gctx.fillRect(0, 0, 512, 256);
  // Colorful street mural geometric waves & spray accents
  const muralColors = ['#0284c7', '#f59e0b', '#10b981', '#e11d48', '#38bdf8'];
  muralColors.forEach((col, idx) => {
    gctx.fillStyle = col;
    gctx.beginPath();
    gctx.arc(70 + idx * 95, 130 + (idx % 2 === 0 ? -25 : 25), 76, 0, Math.PI * 2);
    gctx.fill();
  });
  gctx.strokeStyle = '#0f172a';
  gctx.lineWidth = 8;
  gctx.strokeRect(6, 6, 500, 244);
  gctx.fillStyle = '#fef08a';
  gctx.strokeStyle = '#0f172a';
  gctx.lineWidth = 10;
  gctx.font = '800 54px "Barlow Condensed", sans-serif';
  gctx.textAlign = 'center';
  gctx.textBaseline = 'middle';
  gctx.strokeText('VILA NOVA · BRASIL', 256, 132);
  gctx.fillText('VILA NOVA · BRASIL', 256, 132);
  const brickGraffitiMap = register(new THREE.CanvasTexture(grafCanvas));

  // 7. Brazilian Residential Louvered Window (Janela Veneziana com Vidro)
  const winCanvas = document.createElement('canvas');
  winCanvas.width = 256;
  winCanvas.height = 256;
  const wctx = winCanvas.getContext('2d')!;
  // Outer aluminum/wood frame
  wctx.fillStyle = '#e2e8f0';
  wctx.fillRect(0, 0, 256, 256);
  // Dark glass interior with sky reflection gradient
  const winGrad = wctx.createLinearGradient(0, 0, 256, 256);
  winGrad.addColorStop(0, '#1e3a5f');
  winGrad.addColorStop(0.5, '#0f172a');
  winGrad.addColorStop(1, '#1e293b');
  wctx.fillStyle = winGrad;
  wctx.fillRect(16, 16, 224, 224);
  // Diagonal glass reflection
  wctx.fillStyle = 'rgba(186, 230, 253, 0.22)';
  wctx.beginPath();
  wctx.moveTo(24, 24);
  wctx.lineTo(110, 24);
  wctx.lineTo(42, 232);
  wctx.lineTo(24, 232);
  wctx.closePath();
  wctx.fill();
  // Window mullions & horizontal veneziana slats
  wctx.fillStyle = '#cbd5e1';
  wctx.fillRect(123, 12, 10, 232);
  wctx.fillRect(12, 123, 232, 10);
  wctx.fillStyle = 'rgba(148, 163, 184, 0.35)';
  for (let y = 26; y < 230; y += 14) {
    wctx.fillRect(18, y, 102, 3);
  }
  const windowShutterMap = register(new THREE.CanvasTexture(winCanvas));

  // 8. Galvanized Steel Gate Texture (Portão de Grade Brasileiro)
  const gateCanvas = document.createElement('canvas');
  gateCanvas.width = 256;
  gateCanvas.height = 256;
  const gtctx = gateCanvas.getContext('2d')!;
  gtctx.fillStyle = '#1e293b';
  gtctx.fillRect(0, 0, 256, 256);
  // Vertical iron bars
  gtctx.fillStyle = '#64748b';
  for (let x = 8; x < 256; x += 20) {
    gtctx.fillRect(x, 8, 7, 240);
  }
  // Horizontal & diagonal steel crossbars
  gtctx.fillStyle = '#475569';
  gtctx.fillRect(0, 0, 256, 14);
  gtctx.fillRect(0, 122, 256, 12);
  gtctx.fillRect(0, 242, 256, 14);
  gtctx.strokeStyle = '#94a3b8';
  gtctx.lineWidth = 8;
  gtctx.beginPath();
  gtctx.moveTo(8, 244);
  gtctx.lineTo(248, 12);
  gtctx.stroke();
  const gateSlatsMap = register(new THREE.CanvasTexture(gateCanvas));

  // 9a. Motorcycle Side-Cover Badge ("CG 125 FAN")
  const motoCanvas = document.createElement('canvas');
  motoCanvas.width = 256;
  motoCanvas.height = 128;
  const mctx = motoCanvas.getContext('2d')!;
  mctx.fillStyle = '#111315';
  mctx.fillRect(0, 0, 256, 128);

  // Red & Silver dynamic speed slash
  mctx.fillStyle = '#e2e8f0';
  mctx.beginPath();
  mctx.moveTo(18, 54);
  mctx.lineTo(238, 28);
  mctx.lineTo(220, 48);
  mctx.lineTo(32, 68);
  mctx.closePath();
  mctx.fill();

  mctx.fillStyle = '#dc2626';
  mctx.beginPath();
  mctx.moveTo(32, 70);
  mctx.lineTo(218, 50);
  mctx.lineTo(204, 64);
  mctx.lineTo(44, 82);
  mctx.closePath();
  mctx.fill();

  mctx.fillStyle = '#ffffff';
  mctx.font = '900 32px "Barlow Condensed", sans-serif';
  mctx.fillText('CG 125', 28, 114);
  mctx.fillStyle = '#ef4444';
  mctx.font = '800 22px "Barlow Condensed", sans-serif';
  mctx.fillText('FAN', 142, 114);
  const motoDecalMap = register(new THREE.CanvasTexture(motoCanvas));

  // 9b. Iconic White Honda Wing Tank Decal with "HONDA" Typography (Matches reference photo!)
  const wingCanvas = document.createElement('canvas');
  wingCanvas.width = 256;
  wingCanvas.height = 128;
  const wingCtx = wingCanvas.getContext('2d')!;
  wingCtx.fillStyle = '#111315';
  wingCtx.fillRect(0, 0, 256, 128);

  // Top Red Accent Arc
  wingCtx.fillStyle = '#dc2626';
  wingCtx.beginPath();
  wingCtx.moveTo(34, 46);
  wingCtx.quadraticCurveTo(110, 10, 220, 24);
  wingCtx.lineTo(214, 30);
  wingCtx.quadraticCurveTo(115, 18, 38, 52);
  wingCtx.closePath();
  wingCtx.fill();

  // Primary White Swept Wing Feathers
  wingCtx.fillStyle = '#ffffff';
  // Feather 1 (upper long feather)
  wingCtx.beginPath();
  wingCtx.moveTo(42, 54);
  wingCtx.quadraticCurveTo(120, 24, 226, 36);
  wingCtx.lineTo(210, 46);
  wingCtx.quadraticCurveTo(118, 38, 48, 62);
  wingCtx.closePath();
  wingCtx.fill();

  // Feather 2 (middle feather)
  wingCtx.beginPath();
  wingCtx.moveTo(52, 64);
  wingCtx.quadraticCurveTo(122, 44, 204, 54);
  wingCtx.lineTo(190, 62);
  wingCtx.quadraticCurveTo(120, 56, 58, 72);
  wingCtx.closePath();
  wingCtx.fill();

  // Feather 3 (lower feather)
  wingCtx.beginPath();
  wingCtx.moveTo(62, 74);
  wingCtx.quadraticCurveTo(124, 62, 182, 70);
  wingCtx.lineTo(170, 78);
  wingCtx.quadraticCurveTo(122, 72, 68, 82);
  wingCtx.closePath();
  wingCtx.fill();

  // Bold "HONDA" Lettering
  wingCtx.fillStyle = '#ffffff';
  wingCtx.font = '900 24px "Barlow Condensed", sans-serif';
  wingCtx.textAlign = 'center';
  wingCtx.letterSpacing = '3px';
  wingCtx.fillText('HONDA', 128, 112);
  const tankWingDecalMap = register(new THREE.CanvasTexture(wingCanvas));

  // 10. Brazilian Mercosul License Plate ("BRASIL · GAS 0130")
  const plateCanvas = document.createElement('canvas');
  plateCanvas.width = 256;
  plateCanvas.height = 128;
  const pctx = plateCanvas.getContext('2d')!;
  pctx.fillStyle = '#f8fafc';
  pctx.fillRect(0, 0, 256, 128);
  pctx.fillStyle = '#1d4ed8';
  pctx.fillRect(0, 0, 256, 32);
  pctx.strokeStyle = '#0f172a';
  pctx.lineWidth = 6;
  pctx.strokeRect(3, 3, 250, 122);
  pctx.fillStyle = '#ffffff';
  pctx.font = '700 18px "Plus Jakarta Sans", sans-serif';
  pctx.textAlign = 'center';
  pctx.fillText('BRASIL', 128, 22);
  pctx.fillStyle = '#0f172a';
  pctx.font = '800 50px "JetBrains Mono", monospace';
  pctx.fillText('GAS0E13', 128, 92, 232);
  const licensePlateMap = register(new THREE.CanvasTexture(plateCanvas));

  // 11. Yellow/Black Speed Bump Stripes (Lombada)
  const sbCanvas = document.createElement('canvas');
  sbCanvas.width = 256;
  sbCanvas.height = 64;
  const sbctx = sbCanvas.getContext('2d')!;
  sbctx.fillStyle = '#eab308';
  sbctx.fillRect(0, 0, 256, 64);
  sbctx.fillStyle = '#18181b';
  for (let x = -32; x < 288; x += 48) {
    sbctx.beginPath();
    sbctx.moveTo(x, 0);
    sbctx.lineTo(x + 24, 0);
    sbctx.lineTo(x + 42, 64);
    sbctx.lineTo(x + 18, 64);
    sbctx.closePath();
    sbctx.fill();
  }
  const speedBumpMap = register(new THREE.CanvasTexture(sbCanvas));
  speedBumpMap.wrapS = THREE.RepeatWrapping;
  speedBumpMap.wrapT = THREE.ClampToEdgeWrapping;

  // 12. Radial Soft Contact Shadow Texture
  const csCanvas = document.createElement('canvas');
  csCanvas.width = 128;
  csCanvas.height = 128;
  const csctx = csCanvas.getContext('2d')!;
  const grad = csctx.createRadialGradient(64, 64, 8, 64, 64, 60);
  grad.addColorStop(0, 'rgba(0,0,0,0.68)');
  grad.addColorStop(0.65, 'rgba(0,0,0,0.28)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  csctx.fillStyle = grad;
  csctx.fillRect(0, 0, 128, 128);
  const contactShadowMap = register(new THREE.CanvasTexture(csCanvas));

  // 13. Light Damage Scuff & Scratch Texture (Health 50..84%)
  const lightDmgCanvas = document.createElement('canvas');
  lightDmgCanvas.width = 256;
  lightDmgCanvas.height = 256;
  const lctx = lightDmgCanvas.getContext('2d')!;
  // Transparent base with directional scuffs & road abrasions
  lctx.clearRect(0, 0, 256, 256);
  // Subtle white clearcoat scuff lines
  lctx.lineWidth = 1.2;
  for (let i = 0; i < 48; i++) {
    const y = Math.random() * 256;
    const x = Math.random() * 180;
    const len = 20 + Math.random() * 65;
    const slope = (Math.random() - 0.5) * 14;
    lctx.strokeStyle = Math.random() > 0.4 ? 'rgba(255,255,255,0.48)' : 'rgba(30,41,59,0.45)';
    lctx.beginPath();
    lctx.moveTo(x, y);
    lctx.lineTo(x + len, y + slope);
    lctx.stroke();
  }
  // Shallow paint dent shading (shadow + highlight crescent)
  [
    { cx: 70, cy: 90, r: 24 },
    { cx: 180, cy: 170, r: 32 },
  ].forEach(({ cx, cy, r }) => {
    const dentGrad = lctx.createRadialGradient(cx, cy, r * 0.2, cx, cy, r);
    dentGrad.addColorStop(0, 'rgba(15,23,42,0.38)');
    dentGrad.addColorStop(0.7, 'rgba(30,41,59,0.18)');
    dentGrad.addColorStop(1, 'rgba(255,255,255,0.22)');
    lctx.fillStyle = dentGrad;
    lctx.beginPath();
    lctx.arc(cx, cy, r, 0, Math.PI * 2);
    lctx.fill();
  });
  const scratchDentMapLight = register(new THREE.CanvasTexture(lightDmgCanvas));
  scratchDentMapLight.wrapS = THREE.RepeatWrapping;
  scratchDentMapLight.wrapT = THREE.RepeatWrapping;

  // 14. Heavy Damage Deep Gouges, Exposed Primer & Crumple (Health < 50%)
  const heavyDmgCanvas = document.createElement('canvas');
  heavyDmgCanvas.width = 256;
  heavyDmgCanvas.height = 256;
  const hctx = heavyDmgCanvas.getContext('2d')!;
  hctx.clearRect(0, 0, 256, 256);

  // Deep gouges with bare metallic steel highlights & dark primer base
  for (let i = 0; i < 24; i++) {
    const sx = Math.random() * 200;
    const sy = Math.random() * 256;
    const len = 35 + Math.random() * 95;
    const dy = (Math.random() - 0.4) * 22;

    // Dark gouge center
    hctx.strokeStyle = 'rgba(15,23,42,0.85)';
    hctx.lineWidth = 3.5;
    hctx.beginPath();
    hctx.moveTo(sx, sy);
    hctx.lineTo(sx + len, sy + dy);
    hctx.stroke();

    // Bare steel scratched edge
    hctx.strokeStyle = 'rgba(226,232,240,0.75)';
    hctx.lineWidth = 1.4;
    hctx.beginPath();
    hctx.moveTo(sx + 1, sy + 1.5);
    hctx.lineTo(sx + len + 1, sy + dy + 1.5);
    hctx.stroke();
  }

  // Crushed / chipped paint clusters
  [
    { x: 45, y: 130, w: 54, h: 42 },
    { x: 155, y: 65, w: 68, h: 50 },
    { x: 120, y: 200, w: 60, h: 36 },
  ].forEach(({ x, y, w, h }) => {
    hctx.fillStyle = 'rgba(30,41,59,0.75)';
    hctx.beginPath();
    hctx.ellipse(x, y, w * 0.5, h * 0.5, 0.2, 0, Math.PI * 2);
    hctx.fill();

    // Jagged metal specks inside chipped pocket
    hctx.fillStyle = 'rgba(203,213,225,0.88)';
    for (let k = 0; k < 12; k++) {
      hctx.fillRect(
        x - w * 0.4 + Math.random() * w * 0.8,
        y - h * 0.4 + Math.random() * h * 0.8,
        2.5,
        2.5,
      );
    }
  });
  const scratchDentMapHeavy = register(new THREE.CanvasTexture(heavyDmgCanvas));
  scratchDentMapHeavy.wrapS = THREE.RepeatWrapping;
  scratchDentMapHeavy.wrapT = THREE.RepeatWrapping;

  // 15. Spiderweb Cracked Headlight Lens Texture
  const crackCanvas = document.createElement('canvas');
  crackCanvas.width = 128;
  crackCanvas.height = 128;
  const crctx = crackCanvas.getContext('2d')!;
  crctx.fillStyle = 'rgba(248,250,252,0.22)';
  crctx.fillRect(0, 0, 128, 128);

  const cx = 58;
  const cy = 68;
  crctx.strokeStyle = 'rgba(15,23,42,0.85)';
  crctx.lineWidth = 2.0;

  // Concentric jagged shatter rings
  [14, 28, 44, 58].forEach((r) => {
    crctx.beginPath();
    for (let a = 0; a < Math.PI * 2; a += 0.42) {
      const wobble = (Math.random() - 0.5) * 5;
      const px = cx + Math.cos(a) * (r + wobble);
      const py = cy + Math.sin(a) * (r + wobble);
      if (a === 0) crctx.moveTo(px, py);
      else crctx.lineTo(px, py);
    }
    crctx.closePath();
    crctx.stroke();
  });

  // Radial crack rays
  for (let a = 0; a < Math.PI * 2; a += 0.52) {
    crctx.beginPath();
    crctx.moveTo(cx, cy);
    let rx = cx;
    let ry = cy;
    for (let s = 1; s <= 4; s++) {
      rx += Math.cos(a) * 16 + (Math.random() - 0.5) * 8;
      ry += Math.sin(a) * 16 + (Math.random() - 0.5) * 8;
      crctx.lineTo(rx, ry);
    }
    crctx.stroke();
  }
  // Punctured impact core
  crctx.fillStyle = 'rgba(15,23,42,0.92)';
  crctx.beginPath();
  crctx.arc(cx, cy, 7, 0, Math.PI * 2);
  crctx.fill();
  const headlightCrackMap = register(new THREE.CanvasTexture(crackCanvas));

  // 16. Industrial Smog / Vapor Haze Texture
  const smogCanvas = document.createElement('canvas');
  smogCanvas.width = 256;
  smogCanvas.height = 256;
  const smogCtx = smogCanvas.getContext('2d')!;
  const smogGrad = smogCtx.createRadialGradient(128, 128, 0, 128, 128, 128);
  smogGrad.addColorStop(0, 'rgba(235, 225, 210, 0.45)');
  smogGrad.addColorStop(0.35, 'rgba(220, 210, 195, 0.28)');
  smogGrad.addColorStop(0.7, 'rgba(195, 185, 170, 0.10)');
  smogGrad.addColorStop(1, 'rgba(180, 170, 160, 0.0)');
  smogCtx.fillStyle = smogGrad;
  smogCtx.fillRect(0, 0, 256, 256);
  // Add subtle wispy micro-clouds
  for (let i = 0; i < 40; i++) {
    const rx = 40 + Math.random() * 176;
    const ry = 40 + Math.random() * 176;
    const rad = 25 + Math.random() * 45;
    const g = smogCtx.createRadialGradient(rx, ry, 0, rx, ry, rad);
    g.addColorStop(0, 'rgba(245, 240, 230, 0.15)');
    g.addColorStop(1, 'rgba(220, 210, 195, 0)');
    smogCtx.fillStyle = g;
    smogCtx.beginPath();
    smogCtx.arc(rx, ry, rad, 0, Math.PI * 2);
    smogCtx.fill();
  }
  const smogHazeMap = register(new THREE.CanvasTexture(smogCanvas), false);
  smogHazeMap.wrapS = THREE.ClampToEdgeWrapping;
  smogHazeMap.wrapT = THREE.ClampToEdgeWrapping;

  // 13. Shop & Depot Signboard Generator
  const createSignTexture = (text: string, bgHex: string, fgHex: string) => {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = bgHex;
    ctx.fillRect(0, 0, 512, 128);
    ctx.strokeStyle = fgHex;
    ctx.lineWidth = 6;
    ctx.strokeRect(8, 8, 496, 112);
    ctx.fillStyle = fgHex;
    ctx.font = '800 38px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 256, 66, 468);
    return register(new THREE.CanvasTexture(c));
  };

  // 14. Brazilian Regulatory Traffic Signs (PARE, 40 km/h, Siga em Frente/Esquerda)
  const trafficSignCache: Partial<Record<TrafficSignKind, THREE.CanvasTexture>> = {};
  const getTrafficSignTexture = (kind: TrafficSignKind) => {
    if (trafficSignCache[kind]) return trafficSignCache[kind]!;
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, 256, 256);

    if (kind === 'pare') {
      // Red octagon with white border & "PARE"
      ctx.fillStyle = '#dc2626';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 10;
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4 + Math.PI / 8;
        const px = 128 + Math.cos(a) * 114;
        const py = 128 + Math.sin(a) * 114;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.font = '800 68px "Barlow Condensed", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('PARE', 128, 132);
    } else {
      // White circle with bold red regulatory ring
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(128, 128, 116, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#dc2626';
      ctx.lineWidth = 22;
      ctx.beginPath();
      ctx.arc(128, 128, 102, 0, Math.PI * 2);
      ctx.stroke();

      if (kind === 'limite40') {
        ctx.fillStyle = '#0f172a';
        ctx.font = '800 84px "Barlow Condensed", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('40', 128, 114);
        ctx.font = '700 28px "Plus Jakarta Sans", sans-serif';
        ctx.fillText('km/h', 128, 174);
      } else {
        // Directional arrow sign (like Image 2)
        ctx.strokeStyle = '#0f172a';
        ctx.fillStyle = '#0f172a';
        ctx.lineWidth = 14;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(136, 186);
        ctx.lineTo(136, 74);
        ctx.stroke();
        // Top arrowhead
        ctx.beginPath();
        ctx.moveTo(136, 56);
        ctx.lineTo(112, 90);
        ctx.lineTo(160, 90);
        ctx.closePath();
        ctx.fill();
        // Left branch curve
        ctx.beginPath();
        ctx.moveTo(136, 148);
        ctx.quadraticCurveTo(132, 118, 92, 118);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(74, 118);
        ctx.lineTo(104, 98);
        ctx.lineTo(104, 138);
        ctx.closePath();
        ctx.fill();
      }
    }

    const tex = register(new THREE.CanvasTexture(c));
    trafficSignCache[kind] = tex;
    return tex;
  };

  // =========================================================================
  // 2. TEXTURAS PBR: Normal, Roughness & Metalness Maps (Linear NoColorSpace)
  // =========================================================================

  // 2A. Asphalt PBR (stone relief normal + tire track & organic rain puddle roughness map)
  const asphaltNormalMap = createNormalMapFromHeight(asphaltCanvas, 2.2, true);
  const asphaltRoughCanvas = document.createElement('canvas');
  asphaltRoughCanvas.width = 512;
  asphaltRoughCanvas.height = 512;
  const arCtx = asphaltRoughCanvas.getContext('2d')!;
  arCtx.fillStyle = '#cfcfcf'; // rough dry stone aggregate (~0.81)
  arCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 6500; i++) {
    const g = 180 + Math.floor(Math.random() * 60);
    arCtx.fillStyle = `rgb(${g},${g},${g})`;
    arCtx.fillRect(Math.random() * 512, Math.random() * 512, 3, 3);
  }
  // Slightly smoother compacted tire wear tracks
  arCtx.fillStyle = '#a0a0a0';
  arCtx.fillRect(102, 0, 62, 512);
  arCtx.fillRect(348, 0, 62, 512);
  // Organic glossy rain puddles (low roughness dark blobs for mirror reflections when wet)
  const puddleCenters: [number, number, number, number][] = [
    [140, 110, 64, 92],
    [360, 260, 72, 110],
    [220, 410, 88, 60],
    [95, 360, 48, 66],
    [410, 90, 55, 72],
  ];
  puddleCenters.forEach(([px, py, rx, ry]) => {
    const pg = arCtx.createRadialGradient(px, py, rx * 0.15, px, py, Math.max(rx, ry));
    pg.addColorStop(0, 'rgba(18,18,18,0.92)');
    pg.addColorStop(0.65, 'rgba(42,42,42,0.72)');
    pg.addColorStop(1, 'rgba(205,205,205,0)');
    arCtx.fillStyle = pg;
    arCtx.beginPath();
    arCtx.ellipse(px, py, rx, ry, 0.25, 0, Math.PI * 2);
    arCtx.fill();
  });
  const asphaltRoughnessMap = register(new THREE.CanvasTexture(asphaltRoughCanvas), false);
  asphaltRoughnessMap.wrapS = THREE.RepeatWrapping;
  asphaltRoughnessMap.wrapT = THREE.RepeatWrapping;

  // 2B. Sidewalk PBR (Calçada Paulista bevel normal + joint roughness)
  const sidewalkNormalMap = createNormalMapFromHeight(swCanvas, 2.4, true);
  const swRoughCanvas = document.createElement('canvas');
  swRoughCanvas.width = 256;
  swRoughCanvas.height = 256;
  const swrCtx = swRoughCanvas.getContext('2d')!;
  swrCtx.fillStyle = '#c8c8c8';
  swrCtx.fillRect(0, 0, 256, 256);
  swrCtx.strokeStyle = '#f2f2f2';
  swrCtx.lineWidth = 3;
  for (let i = 0; i <= 256; i += 32) {
    swrCtx.beginPath();
    swrCtx.moveTo(i, 0);
    swrCtx.lineTo(i, 256);
    swrCtx.stroke();
    swrCtx.beginPath();
    swrCtx.moveTo(0, i);
    swrCtx.lineTo(256, i);
    swrCtx.stroke();
  }
  const sidewalkRoughnessMap = register(new THREE.CanvasTexture(swRoughCanvas), false);
  sidewalkRoughnessMap.wrapS = THREE.RepeatWrapping;
  sidewalkRoughnessMap.wrapT = THREE.RepeatWrapping;

  // 2C. Brick PBR (Tijolo com rejunte em relevo)
  const brickHeightCanvas = document.createElement('canvas');
  brickHeightCanvas.width = 256;
  brickHeightCanvas.height = 256;
  const bhCtx = brickHeightCanvas.getContext('2d')!;
  bhCtx.fillStyle = '#dadada';
  bhCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1200; i++) {
    const v = 185 + Math.floor(Math.random() * 55);
    bhCtx.fillStyle = `rgb(${v},${v},${v})`;
    bhCtx.fillRect(Math.random() * 256, Math.random() * 256, 4, 3);
  }
  // Recessed dark mortar joints
  bhCtx.fillStyle = '#383838';
  for (let y = 0; y < 256; y += 24) {
    bhCtx.fillRect(0, y, 256, 3);
    const offset = (y / 24) % 2 === 0 ? 0 : 24;
    for (let x = offset; x < 256; x += 48) {
      bhCtx.fillRect(x, y, 3, 24);
    }
  }
  const brickNormalMap = createNormalMapFromHeight(brickHeightCanvas, 3.0, true);
  const brickRoughCanvas = document.createElement('canvas');
  brickRoughCanvas.width = 256;
  brickRoughCanvas.height = 256;
  const brCtx = brickRoughCanvas.getContext('2d')!;
  brCtx.fillStyle = '#d4d4d4';
  brCtx.fillRect(0, 0, 256, 256);
  brCtx.fillStyle = '#f2f2f2';
  for (let y = 0; y < 256; y += 24) {
    brCtx.fillRect(0, y, 256, 3);
  }
  const brickRoughnessMap = register(new THREE.CanvasTexture(brickRoughCanvas), false);
  brickRoughnessMap.wrapS = THREE.RepeatWrapping;
  brickRoughnessMap.wrapT = THREE.RepeatWrapping;

  // 2D. Architectural Concrete PBR (Concreto aparente com juntas e furos de fôrma)
  const concCanvas = document.createElement('canvas');
  concCanvas.width = 256;
  concCanvas.height = 256;
  const cCtx = concCanvas.getContext('2d')!;
  cCtx.fillStyle = '#c4c7cc';
  cCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2800; i++) {
    const v = 165 + Math.floor(Math.random() * 52);
    cCtx.fillStyle = `rgba(${v},${v + 1},${v + 3},0.35)`;
    cCtx.fillRect(Math.random() * 256, Math.random() * 256, 3, 3);
  }
  // Subtle panel seams & weathering streaks
  for (let y = 0; y < 256; y += 64) {
    cCtx.fillStyle = 'rgba(70,76,86,0.32)';
    cCtx.fillRect(0, y, 256, 2);
  }
  for (let x = 0; x < 256; x += 64) {
    cCtx.fillStyle = 'rgba(70,76,86,0.28)';
    cCtx.fillRect(x, 0, 2, 256);
    for (let y = 0; y < 256; y += 64) {
      // Tie-rod dimples
      cCtx.fillStyle = 'rgba(50,55,62,0.5)';
      cCtx.fillRect(x + 12, y + 14, 3, 3);
      cCtx.fillRect(x + 50, y + 14, 3, 3);
      cCtx.fillRect(x + 12, y + 48, 3, 3);
      cCtx.fillRect(x + 50, y + 48, 3, 3);
    }
  }
  const concreteMap = register(new THREE.CanvasTexture(concCanvas), true);
  concreteMap.wrapS = THREE.RepeatWrapping;
  concreteMap.wrapT = THREE.RepeatWrapping;
  const concreteNormalMap = createNormalMapFromHeight(concCanvas, 1.65, true);
  const concreteRoughCanvas = document.createElement('canvas');
  concreteRoughCanvas.width = 256;
  concreteRoughCanvas.height = 256;
  const crCtx = concreteRoughCanvas.getContext('2d')!;
  crCtx.fillStyle = '#cfcfcf';
  crCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1200; i++) {
    const v = 180 + Math.floor(Math.random() * 55);
    crCtx.fillStyle = `rgb(${v},${v},${v})`;
    crCtx.fillRect(Math.random() * 256, Math.random() * 256, 6, 4);
  }
  const concreteRoughnessMap = register(new THREE.CanvasTexture(concreteRoughCanvas), false);
  concreteRoughnessMap.wrapS = THREE.RepeatWrapping;
  concreteRoughnessMap.wrapT = THREE.RepeatWrapping;

  // 2E. Reflective Curtain-Wall Glass PBR (Vidro de arranha-céu com mullions metálicos)
  const glassCanvas = document.createElement('canvas');
  glassCanvas.width = 512;
  glassCanvas.height = 512;
  const glCtx = glassCanvas.getContext('2d')!;
  const glassHeightCanvas = document.createElement('canvas');
  glassHeightCanvas.width = 512;
  glassHeightCanvas.height = 512;
  const glhCtx = glassHeightCanvas.getContext('2d')!;
  const glassRoughCanvas = document.createElement('canvas');
  glassRoughCanvas.width = 512;
  glassRoughCanvas.height = 512;
  const glrCtx = glassRoughCanvas.getContext('2d')!;
  const glassMetalCanvas = document.createElement('canvas');
  glassMetalCanvas.width = 512;
  glassMetalCanvas.height = 512;
  const glmCtx = glassMetalCanvas.getContext('2d')!;

  glCtx.fillStyle = '#1e293b';
  glCtx.fillRect(0, 0, 512, 512);
  glhCtx.fillStyle = '#f0f0f0'; // mullions raised
  glhCtx.fillRect(0, 0, 512, 512);
  glrCtx.fillStyle = '#999999'; // brushed aluminum mullions
  glrCtx.fillRect(0, 0, 512, 512);
  glmCtx.fillStyle = '#b0b0b0';
  glmCtx.fillRect(0, 0, 512, 512);

  const cols = 8;
  const rows = 8;
  const cw = 512 / cols;
  const rh = 512 / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const px = c * cw + 4;
      const py = r * rh + 6;
      const pw = cw - 8;
      const ph = rh - 12;

      // Subtle sky-blue / teal reflective glass pane variation
      const tint = Math.sin(r * 7.1 + c * 13.7) * 0.5 + 0.5;
      const gGrad = glCtx.createLinearGradient(px, py, px + pw, py + ph);
      if (tint > 0.55) {
        gGrad.addColorStop(0, '#335c81');
        gGrad.addColorStop(0.5, '#1b3650');
        gGrad.addColorStop(1, '#264c6b');
      } else {
        gGrad.addColorStop(0, '#2a4a63');
        gGrad.addColorStop(0.5, '#122638');
        gGrad.addColorStop(1, '#1d394f');
      }
      glCtx.fillStyle = gGrad;
      glCtx.fillRect(px, py, pw, ph);

      // Slight recessed pane depth for normal map
      glhCtx.fillStyle = '#555555';
      glhCtx.fillRect(px, py, pw, ph);
      // Mirror-smooth glass roughness (~0.06)
      glrCtx.fillStyle = '#121212';
      glrCtx.fillRect(px, py, pw, ph);
      // High reflective dielectric-mirror response
      glmCtx.fillStyle = '#ededed';
      glmCtx.fillRect(px, py, pw, ph);
    }
    // Darker spandrel slab band separating floors
    glCtx.fillStyle = 'rgba(12,18,28,0.88)';
    glCtx.fillRect(0, r * rh, 512, 8);
    glrCtx.fillStyle = '#b8b8b8';
    glrCtx.fillRect(0, r * rh, 512, 8);
  }
  const glassFacadeMap = register(new THREE.CanvasTexture(glassCanvas), true);
  glassFacadeMap.wrapS = THREE.RepeatWrapping;
  glassFacadeMap.wrapT = THREE.RepeatWrapping;
  const glassFacadeNormalMap = createNormalMapFromHeight(glassHeightCanvas, 2.2, true);
  const glassFacadeRoughnessMap = register(new THREE.CanvasTexture(glassRoughCanvas), false);
  glassFacadeRoughnessMap.wrapS = THREE.RepeatWrapping;
  glassFacadeRoughnessMap.wrapT = THREE.RepeatWrapping;
  const glassFacadeMetalnessMap = register(new THREE.CanvasTexture(glassMetalCanvas), false);
  glassFacadeMetalnessMap.wrapS = THREE.RepeatWrapping;
  glassFacadeMetalnessMap.wrapT = THREE.RepeatWrapping;

  // 4 Varied Emissive Skyscraper Facade Maps (for Technique 4: LUZ EMISSIVA)
  const glassFacadeEmissiveMaps: THREE.CanvasTexture[] = [];
  for (let variant = 0; variant < 4; variant++) {
    const ec = document.createElement('canvas');
    ec.width = 512;
    ec.height = 512;
    const ectx = ec.getContext('2d')!;
    ectx.fillStyle = '#000000';
    ectx.fillRect(0, 0, 512, 512);
    for (let r = 0; r < rows; r++) {
      // Whole floor sometimes glows like late-night office
      const officeRow = ((r + variant * 3) % 5) === 0;
      for (let c = 0; c < cols; c++) {
        const hash = Math.abs(Math.sin((r + 1) * 19.31 + (c + 1) * 47.73 + variant * 101.3));
        const isLit = officeRow ? hash > 0.28 : hash > 0.56;
        if (!isLit) continue;
        const px = c * cw + 5;
        const py = r * rh + 7;
        const pw = cw - 10;
        const ph = rh - 14;
        const intensity = 0.42 + (hash * 1.9) % 0.58;
        const colorRoll = Math.abs(Math.sin(r * 31.1 + c * 17.7 + variant * 13));
        let col: string;
        if (colorRoll < 0.52) {
          // Warm tungsten / golden apartment light
          col = `rgba(255, ${Math.round(188 + 38 * intensity)}, ${Math.round(98 + 40 * intensity)}, ${intensity.toFixed(2)})`;
        } else if (colorRoll < 0.8) {
          // Warm-neutral office fluorescent
          col = `rgba(255, 232, 185, ${intensity.toFixed(2)})`;
        } else {
          // Cool TV / monitor blue glow
          col = `rgba(145, 210, 255, ${(intensity * 0.9).toFixed(2)})`;
        }
        ectx.fillStyle = col;
        ectx.fillRect(px, py, pw, ph);
      }
    }
    const etex = register(new THREE.CanvasTexture(ec), true);
    etex.wrapS = THREE.RepeatWrapping;
    etex.wrapT = THREE.RepeatWrapping;
    glassFacadeEmissiveMaps.push(etex);
  }

  // 4 Varied Residential / Commercial Window Emissive Maps (eliminates uniform glow!)
  const windowEmissiveMaps: THREE.CanvasTexture[] = [];
  const winGlowPalettes = [
    ['#ffcf75', '#ffb347', '#000000', '#ffe4a8'],
    ['#ffe0a0', '#000000', '#ffc46b', '#a8d8ff'],
    ['#ffd27a', '#9fd3ff', '#000000', '#ffaa44'],
    ['#000000', '#ffd98c', '#ffe8bd', '#ffc055'],
  ];
  for (let v = 0; v < 4; v++) {
    const wc = document.createElement('canvas');
    wc.width = 256;
    wc.height = 256;
    const wectx = wc.getContext('2d')!;
    wectx.fillStyle = '#000000';
    wectx.fillRect(0, 0, 256, 256);

    const pal = winGlowPalettes[v];
    // 4 sub-panes with independent lighting & warmth
    const panes: [number, number, number, number][] = [
      [18, 18, 102, 102],
      [136, 18, 102, 102],
      [18, 136, 102, 102],
      [136, 136, 102, 102],
    ];
    panes.forEach(([px, py, pw, ph], idx) => {
      const col = pal[(idx + v) % pal.length];
      if (col === '#000000') return;
      const wg = wectx.createRadialGradient(
        px + pw * 0.5,
        py + ph * 0.55,
        8,
        px + pw * 0.5,
        py + ph * 0.5,
        pw * 0.72,
      );
      wg.addColorStop(0, col);
      wg.addColorStop(1, 'rgba(20,12,4,0.08)');
      wectx.fillStyle = wg;
      wectx.fillRect(px, py, pw, ph);
    });
    windowEmissiveMaps.push(register(new THREE.CanvasTexture(wc), true));
  }

  // Additive Streetlamp Radial Asphalt Light Pool (fake lighting at 60 FPS on Android)
  const lpCanvas = document.createElement('canvas');
  lpCanvas.width = 128;
  lpCanvas.height = 128;
  const lpCtx = lpCanvas.getContext('2d')!;
  const lpGrad = lpCtx.createRadialGradient(64, 64, 2, 64, 64, 62);
  lpGrad.addColorStop(0, 'rgba(255, 224, 150, 0.92)');
  lpGrad.addColorStop(0.28, 'rgba(255, 198, 105, 0.48)');
  lpGrad.addColorStop(0.62, 'rgba(255, 165, 70, 0.14)');
  lpGrad.addColorStop(1, 'rgba(255, 140, 40, 0)');
  lpCtx.fillStyle = lpGrad;
  lpCtx.fillRect(0, 0, 128, 128);
  const lightPoolMap = register(new THREE.CanvasTexture(lpCanvas), true);

  // Elongated Wet-Asphalt Specular Reflection Streak (for Technique 5: REFLEXOS)
  const rsCanvas = document.createElement('canvas');
  rsCanvas.width = 64;
  rsCanvas.height = 256;
  const rsCtx = rsCanvas.getContext('2d')!;
  const rsGrad = rsCtx.createRadialGradient(32, 128, 3, 32, 128, 124);
  rsGrad.addColorStop(0, 'rgba(255, 232, 175, 0.85)');
  rsGrad.addColorStop(0.35, 'rgba(255, 198, 102, 0.35)');
  rsGrad.addColorStop(1, 'rgba(255, 165, 70, 0)');
  rsCtx.save();
  rsCtx.scale(0.55, 1.0);
  rsCtx.fillStyle = rsGrad;
  rsCtx.fillRect(0, 0, 116, 256);
  rsCtx.restore();
  const reflectionStreakMap = register(new THREE.CanvasTexture(rsCanvas), true);

  // Dual-beam Traffic Headlight Cone Ground Decal (no expensive SpotLights per car!)
  const hcCanvas = document.createElement('canvas');
  hcCanvas.width = 128;
  hcCanvas.height = 256;
  const hcCtx = hcCanvas.getContext('2d')!;
  const drawBeam = (bx: number) => {
    const bg = hcCtx.createLinearGradient(bx, 0, bx, 240);
    bg.addColorStop(0, 'rgba(255, 248, 210, 0.88)');
    bg.addColorStop(0.38, 'rgba(255, 232, 165, 0.35)');
    bg.addColorStop(1, 'rgba(255, 220, 140, 0)');
    hcCtx.fillStyle = bg;
    hcCtx.beginPath();
    hcCtx.moveTo(bx - 10, 0);
    hcCtx.lineTo(bx + 10, 0);
    hcCtx.lineTo(bx + 42, 245);
    hcCtx.lineTo(bx - 42, 245);
    hcCtx.closePath();
    hcCtx.fill();
  };
  drawBeam(42);
  drawBeam(86);
  const headlightConeMap = register(new THREE.CanvasTexture(hcCanvas), true);

  // 5. MATERIAL MAKER EQUIV: Roof tile, LPG metal & metallic micro-flake paint PBR
  const roofTileNormalMap = createNormalMapFromHeight(roofCanvas, 2.8, true);
  const roofRoughCanvas = document.createElement('canvas');
  roofRoughCanvas.width = 256;
  roofRoughCanvas.height = 256;
  const rrcCtx = roofRoughCanvas.getContext('2d')!;
  rrcCtx.fillStyle = '#c8c8c8';
  rrcCtx.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 16) {
    rrcCtx.fillStyle = '#e8e8e8'; // dusty tile valley
    rrcCtx.fillRect(x, 0, 4, 256);
    rrcCtx.fillStyle = '#b4b4b4'; // slightly smoother ridge
    rrcCtx.fillRect(x + 5, 0, 7, 256);
  }
  const roofTileRoughnessMap = register(new THREE.CanvasTexture(roofRoughCanvas), false);
  roofTileRoughnessMap.wrapS = THREE.RepeatWrapping;
  roofTileRoughnessMap.wrapT = THREE.RepeatWrapping;

  // Brushed Steel / LPG Cylinder Metal PBR
  const metalHeightCanvas = document.createElement('canvas');
  metalHeightCanvas.width = 256;
  metalHeightCanvas.height = 256;
  const mhCtx = metalHeightCanvas.getContext('2d')!;
  mhCtx.fillStyle = '#808080';
  mhCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y++) {
    const shade = 110 + Math.floor(Math.sin(y * 1.9 + Math.random() * 0.4) * 20);
    mhCtx.fillStyle = `rgb(${shade},${shade},${shade})`;
    mhCtx.fillRect(0, y, 256, 1);
  }
  // Subtle weld seam band
  mhCtx.fillStyle = '#d4d4d4';
  mhCtx.fillRect(0, 125, 256, 6);
  const metalNormalMap = createNormalMapFromHeight(metalHeightCanvas, 1.35, true);

  const metalRoughCanvas = document.createElement('canvas');
  metalRoughCanvas.width = 256;
  metalRoughCanvas.height = 256;
  const mrCtx = metalRoughCanvas.getContext('2d')!;
  mrCtx.fillStyle = '#4f4f4f';
  mrCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 650; i++) {
    const v = 55 + Math.floor(Math.random() * 90);
    mrCtx.fillStyle = `rgb(${v},${v},${v})`;
    mrCtx.fillRect(Math.random() * 256, Math.random() * 256, 12 + Math.random() * 24, 1);
  }
  mrCtx.fillStyle = '#a8a8a8';
  mrCtx.fillRect(0, 125, 256, 6);
  const metalRoughnessMap = register(new THREE.CanvasTexture(metalRoughCanvas), false);
  metalRoughnessMap.wrapS = THREE.RepeatWrapping;
  metalRoughnessMap.wrapT = THREE.RepeatWrapping;

  // Automotive metallic micro-flake normal map (motorcycle tank & fenders)
  const flakeCanvas = document.createElement('canvas');
  flakeCanvas.width = 128;
  flakeCanvas.height = 128;
  const flCtx = flakeCanvas.getContext('2d')!;
  flCtx.fillStyle = '#808080';
  flCtx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 1800; i++) {
    const v = 100 + Math.floor(Math.random() * 60);
    flCtx.fillStyle = `rgb(${v},${v},${v})`;
    flCtx.fillRect(Math.random() * 128, Math.random() * 128, 1, 1);
  }
  const paintMicroFlakeNormalMap = createNormalMapFromHeight(flakeCanvas, 0.55, true);

  // CC0 1K PBR Texture Sets (Poly Haven, loaded asynchronously with 512px mobile downscale option)
  const externalPbr: ExternalPbrBundle = {};
  const externalTextures: THREE.Texture[] = [];
  let externalLoadPromise: Promise<ExternalPbrBundle> | null = null;
  let currentTargetAniso = Math.max(1, maxAnisotropy);

  const loadSingleImage = (url: string): Promise<HTMLImageElement | null> =>
    new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = url;
    });

  const buildTextureFromImage = (
    img: HTMLImageElement,
    isColor: boolean,
    targetSize: number,
    repeatX = 1,
    repeatY = 1,
    compositeRoadMarkings = false,
  ): THREE.Texture => {
    let tex: THREE.Texture;
    if (compositeRoadMarkings || img.width > targetSize || img.height > targetSize) {
      const size = Math.min(targetSize, Math.max(256, img.width));
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0, size, size);

      if (compositeRoadMarkings) {
        // Keep unmistakable Brazilian road shoulders + yellow dashed centerline cleanly over 1K PBR asphalt grain
        const s = size / 512;
        ctx.fillStyle = 'rgba(15, 18, 24, 0.20)';
        ctx.fillRect(105 * s, 0, 56 * s, size);
        ctx.fillRect(350 * s, 0, 56 * s, size);
        ctx.fillStyle = 'rgba(226, 232, 240, 0.92)';
        ctx.fillRect(18 * s, 0, 8 * s, size);
        ctx.fillRect(486 * s, 0, 8 * s, size);
        ctx.fillStyle = 'rgba(245, 158, 11, 0.95)';
        for (let y = 16 * s; y < size; y += 64 * s) {
          ctx.fillRect(251 * s, y, 10 * s, 36 * s);
        }
      }

      tex = new THREE.CanvasTexture(canvas);
    } else {
      tex = new THREE.Texture(img);
    }

    tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.anisotropy = currentTargetAniso;
    tex.needsUpdate = true;
    externalTextures.push(tex);
    return tex;
  };

  const setMaxAnisotropy = (aniso: number) => {
    currentTargetAniso = Math.max(1, aniso);
    created.forEach((t) => {
      t.anisotropy = currentTargetAniso;
      t.needsUpdate = true;
    });
    externalTextures.forEach((t) => {
      t.anisotropy = currentTargetAniso;
      t.needsUpdate = true;
    });
  };

  const loadExternalPbrTextures = (
    tier: 'low' | 'medium' | 'high',
    requestedAniso: number,
    onApplied?: (bundle: ExternalPbrBundle) => void,
  ): Promise<ExternalPbrBundle> => {
    currentTargetAniso = Math.max(1, requestedAniso);
    if (externalLoadPromise) {
      return externalLoadPromise.then((b) => {
        onApplied?.(b);
        return b;
      });
    }

    const targetSize = tier === 'low' ? 512 : 1024;
    const specs: {
      category: ExternalPbrCategory;
      repeatX: number;
      repeatY: number;
      compositeRoad?: boolean;
    }[] = [
      { category: 'asfalto', repeatX: 1, repeatY: 1, compositeRoad: true },
      { category: 'calcada', repeatX: 2, repeatY: 2 },
      { category: 'reboco', repeatX: 2, repeatY: 1.5 },
      { category: 'tijolo', repeatX: 2.2, repeatY: 1.6 },
      { category: 'telha', repeatX: 2.4, repeatY: 2.4 },
      { category: 'grama_terra', repeatX: 90, repeatY: 90 },
      { category: 'metal_botijao', repeatX: 2, repeatY: 2 },
    ];

    externalLoadPromise = (async () => {
      // Load sequentially per material (concurrency = 1 category / 4 maps) so mobile bandwidth & decoding stay stutter-free
      for (const spec of specs) {
        const base = `/assets/textures/${spec.category}`;
        const [diffImg, normImg, roughImg, aoImg] = await Promise.all([
          loadSingleImage(`${base}/diff.jpg`),
          loadSingleImage(`${base}/nor_gl.jpg`),
          loadSingleImage(`${base}/rough.jpg`),
          loadSingleImage(`${base}/ao.jpg`),
        ]);
        if (!diffImg || !normImg || !roughImg) continue;

        const map = buildTextureFromImage(
          diffImg,
          true,
          targetSize,
          spec.repeatX,
          spec.repeatY,
          Boolean(spec.compositeRoad),
        );
        const normalMap = buildTextureFromImage(
          normImg,
          false,
          targetSize,
          spec.repeatX,
          spec.repeatY,
        );
        const roughnessMap = buildTextureFromImage(
          roughImg,
          false,
          targetSize,
          spec.repeatX,
          spec.repeatY,
        );
        const aoMap = aoImg
          ? buildTextureFromImage(aoImg, false, targetSize, spec.repeatX, spec.repeatY)
          : undefined;

        externalPbr[spec.category] = { map, normalMap, roughnessMap, aoMap };
      }

      onApplied?.(externalPbr);
      return externalPbr;
    })();

    return externalLoadPromise;
  };

  return {
    asphaltMap,
    dirtMap,
    sidewalkMap,
    roofTileMap,
    brickMap,
    brickGraffitiMap,
    windowShutterMap,
    gateSlatsMap,
    motoDecalMap,
    tankWingDecalMap,
    licensePlateMap,
    speedBumpMap,
    contactShadowMap,
    scratchDentMapLight,
    scratchDentMapHeavy,
    headlightCrackMap,
    smogHazeMap,
    asphaltNormalMap,
    asphaltRoughnessMap,
    sidewalkNormalMap,
    sidewalkRoughnessMap,
    brickNormalMap,
    brickRoughnessMap,
    concreteMap,
    concreteNormalMap,
    concreteRoughnessMap,
    glassFacadeMap,
    glassFacadeNormalMap,
    glassFacadeRoughnessMap,
    glassFacadeMetalnessMap,
    glassFacadeEmissiveMaps,
    roofTileNormalMap,
    roofTileRoughnessMap,
    metalNormalMap,
    metalRoughnessMap,
    paintMicroFlakeNormalMap,
    windowEmissiveMaps,
    lightPoolMap,
    reflectionStreakMap,
    headlightConeMap,
    externalPbr,
    loadExternalPbrTextures,
    setMaxAnisotropy,
    createSignTexture,
    getTrafficSignTexture,
    dispose: () => {
      created.forEach((t) => t.dispose());
      externalTextures.forEach((t) => t.dispose());
    },
  };
}
