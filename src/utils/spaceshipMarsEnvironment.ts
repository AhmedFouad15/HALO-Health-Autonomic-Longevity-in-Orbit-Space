import * as THREE from 'three';

export interface SpaceshipMarsEnvironmentHandle {
  group: THREE.Group;
  sunLight: THREE.DirectionalLight;
  cabinFillLight: THREE.PointLight;
  update: (elapsed: number, reducedMotion: boolean) => void;
  dispose: () => void;
}

export const CABIN_FLOOR_Y = 0;
export const CABIN_MAX_RADIUS = 3.25;
export const CABIN_MAX_Y = 2.92;

// Deterministic PRNG for repeatable textures and twinkling stars
function createSeededRandom(initialSeed: number): () => number {
  let seed = initialSeed;
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

function createBrushedTitaniumTexture(
  baseHex: string,
  streakAlpha = 0.14
): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  const rand = createSeededRandom(3109);
  for (let y = 0; y < size; y++) {
    const tone = Math.round(135 + rand() * 75);
    ctx.fillStyle = `rgba(${tone}, ${tone + 8}, ${tone + 18}, ${streakAlpha * (0.4 + rand() * 0.6)})`;
    ctx.fillRect(0, y, size, 1);
  }

  ctx.strokeStyle = 'rgba(20, 28, 44, 0.28)';
  ctx.lineWidth = 2;
  ctx.strokeRect(2, 2, size - 4, size - 4);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createCorridorFloorTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#5B6474';
  ctx.fillRect(0, 0, w, h);

  const rand = createSeededRandom(7321);
  for (let y = 0; y < h; y += 2) {
    const shade = Math.round(80 + rand() * 26);
    ctx.fillStyle = `rgba(${shade}, ${shade + 8}, ${shade + 16}, 0.24)`;
    ctx.fillRect(0, y, w, 1);
  }

  // Modular bolted walkway plates down center
  const plateRows = 8;
  const rowH = h / plateRows;
  for (let r = 0; r < plateRows; r++) {
    const y0 = r * rowH;
    ctx.strokeStyle = 'rgba(18, 24, 38, 0.72)';
    ctx.lineWidth = 3;
    ctx.strokeRect(86, y0 + 4, w - 172, rowH - 8);

    ctx.strokeStyle = 'rgba(226, 232, 240, 0.16)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(w / 2, y0 + 6);
    ctx.lineTo(w / 2, y0 + rowH - 6);
    ctx.stroke();

    ctx.fillStyle = '#1E293B';
    [98, w - 98].forEach((bx) => {
      ctx.fillRect(bx - 3, y0 + 12, 6, 6);
      ctx.fillRect(bx - 3, y0 + rowH - 18, 6, 6);
    });
  }

  // Diagonal yellow-and-black safety hazard borders flanking the central walkway
  const drawHazardStrip = (x: number, stripW: number) => {
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, 0, stripW, h);
    ctx.clip();
    ctx.fillStyle = '#1E293B';
    ctx.fillRect(x, 0, stripW, h);
    ctx.fillStyle = '#D97706';
    for (let y = -stripW * 2; y < h + stripW * 2; y += 34) {
      ctx.beginPath();
      ctx.moveTo(x - 4, y);
      ctx.lineTo(x + stripW + 4, y + 20);
      ctx.lineTo(x + stripW + 4, y + 36);
      ctx.lineTo(x - 4, y + 16);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  };
  drawHazardStrip(54, 24);
  drawHazardStrip(w - 78, 24);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCeilingGrilleTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#262E3D';
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = '#0D1320';
  for (let y = 12; y < size - 12; y += 16) {
    for (let x = 12; x < size - 12; x += 28) {
      ctx.fillRect(x, y, 20, 10);
    }
  }
  ctx.strokeStyle = '#5A657A';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, size - 8, size - 8);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 4);
  return tex;
}


function createMilkyWayBandTexture(): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, w, h);

  const grad = ctx.createLinearGradient(0, h * 0.15, w, h * 0.85);
  grad.addColorStop(0.0, 'rgba(0, 0, 0, 0)');
  grad.addColorStop(0.3, 'rgba(138, 118, 134, 0.18)');
  grad.addColorStop(0.5, 'rgba(214, 174, 152, 0.26)');
  grad.addColorStop(0.7, 'rgba(128, 162, 212, 0.18)');
  grad.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  const rand = createSeededRandom(5591);
  for (let i = 0; i < 1600; i++) {
    const t = rand();
    const x = t * w;
    const y = h * (0.25 + t * 0.5) + (rand() - 0.5) * 145;
    const r = 0.5 + Math.pow(rand(), 2.2) * 1.6;
    const alpha = 0.15 + rand() * 0.55;
    ctx.fillStyle =
      rand() > 0.35
        ? `rgba(226, 238, 255, ${alpha})`
        : `rgba(253, 214, 178, ${alpha})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createConsoleScreenTexture(
  mode: 'telemetry' | 'airlock' | 'multi' | 'overhead'
): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#0B1221';
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = mode === 'airlock' ? '#5EEAD4' : '#38BDF8';
  ctx.lineWidth = 3;
  ctx.strokeRect(10, 10, w - 20, h - 20);

  if (mode === 'telemetry') {
    ctx.fillStyle = '#99F6E4';
    ctx.font = 'bold 20px monospace';
    ctx.fillText('HALO ORBITAL TELEMETRY // BAY 01', 26, 44);

    ctx.strokeStyle = '#5EEAD4';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let x = 26; x <= w - 26; x += 4) {
      const phase = ((x - 26) % 90) / 90;
      let y = 122;
      if (phase > 0.38 && phase < 0.44) y -= 14;
      else if (phase >= 0.44 && phase < 0.49) y -= 58;
      else if (phase >= 0.49 && phase < 0.55) y += 26;
      else if (phase >= 0.62 && phase < 0.72) y -= 16;
      else y += Math.sin(x * 0.08) * 3;
      if (x === 26) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    const bars = [
      { label: 'CABIN O2 20.9%', pct: 0.88, color: '#34D399' },
      { label: 'RAD SHIELD', pct: 0.74, color: '#A78BFA' },
      { label: 'MARS ORBIT', pct: 0.94, color: '#38BDF8' },
    ];
    bars.forEach((b, i) => {
      const bx = 26 + i * 158;
      ctx.fillStyle = '#94A3B8';
      ctx.font = 'bold 13px monospace';
      ctx.fillText(b.label, bx, 198);
      ctx.fillStyle = '#1E293B';
      ctx.fillRect(bx, 208, 138, 16);
      ctx.fillStyle = b.color;
      ctx.fillRect(bx, 208, Math.round(138 * b.pct), 16);
    });
  } else if (mode === 'multi') {
    ctx.fillStyle = '#E2E8F0';
    ctx.font = 'bold 16px monospace';
    ctx.fillText('LIFE SUPPORT MATRIX // DECK 01', 24, 36);

    const panels = [24, 184, 344];
    panels.forEach((px, idx) => {
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 2;
      ctx.strokeRect(px, 50, 144, 180);
      ctx.fillStyle = idx === 1 ? '#F59E0B' : '#38BDF8';
      ctx.font = 'bold 13px monospace';
      ctx.fillText(idx === 0 ? 'ATMOS' : idx === 1 ? 'SOLAR' : 'VITALS', px + 10, 72);

      for (let r = 0; r < 5; r++) {
        ctx.fillStyle = '#1E293B';
        ctx.fillRect(px + 10, 88 + r * 26, 124, 14);
        ctx.fillStyle = idx === 1 && r === 2 ? '#FBBF24' : '#5EEAD4';
        ctx.fillRect(px + 10, 88 + r * 26, 48 + ((idx * 29 + r * 19) % 72), 14);
      }
    });
  } else if (mode === 'overhead') {
    ctx.fillStyle = '#67E8F9';
    ctx.font = 'bold 18px monospace';
    ctx.fillText('PRESSURE: 101.3 kPa // RAD: NOMINAL', 28, 62);
    ctx.fillStyle = '#CBD5E1';
    ctx.font = '15px monospace';
    ctx.fillText('CORRIDOR 02 -> MED-BAY AIRLOCK CLEAR', 28, 108);
    ctx.fillStyle = '#38BDF8';
    ctx.fillRect(28, 142, 456, 18);
    ctx.fillStyle = '#F59E0B';
    ctx.fillRect(28, 178, 320, 18);
  } else {
    ctx.fillStyle = '#FDE68A';
    ctx.font = 'bold 22px monospace';
    ctx.fillText('MED-BAY SECTOR 04 // PRESSURIZED', 28, 52);
    ctx.fillStyle = '#5EEAD4';
    ctx.font = '16px monospace';
    ctx.fillText('CABIN O2 : 20.9% · TEMP : 21.6 C', 28, 98);
    ctx.fillText('MARS LOW ORBIT · DOCKING LOCKED', 28, 134);
    ctx.fillStyle = '#34D399';
    ctx.fillRect(28, 176, 456, 30);
    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 16px monospace';
    ctx.fillText('ALL CORRIDOR SYSTEMS GREEN', 92, 197);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createWindowArchGeometry(
  outerW: number,
  outerH: number,
  innerW: number,
  innerH: number,
  cornerRadius: number,
  depth: number,
  bevelSize = 0.045
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const hw = outerW / 2;
  const hh = outerH / 2;
  shape.moveTo(-hw, -hh);
  shape.lineTo(hw, -hh);
  shape.lineTo(hw, hh);
  shape.lineTo(-hw, hh);
  shape.closePath();

  const hole = new THREE.Path();
  const iw = innerW / 2;
  const ih = innerH / 2;
  const r = Math.min(cornerRadius, iw * 0.85, ih * 0.85);
  hole.moveTo(-iw + r, -ih);
  hole.lineTo(iw - r, -ih);
  hole.quadraticCurveTo(iw, -ih, iw, -ih + r);
  hole.lineTo(iw, ih - r);
  hole.quadraticCurveTo(iw, ih, iw - r, ih);
  hole.lineTo(-iw + r, ih);
  hole.quadraticCurveTo(-iw, ih, -iw, ih - r);
  hole.lineTo(-iw, -ih + r);
  hole.quadraticCurveTo(-iw, -ih, -iw + r, -ih);
  hole.closePath();
  shape.holes.push(hole);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevelSize > 0,
    bevelThickness: bevelSize * 1.15,
    bevelSize,
    bevelSegments: 5,
    curveSegments: 24,
  });
  geo.center();
  return geo;
}

function createOpenArchGeometry(
  outerW: number,
  outerH: number,
  innerW: number,
  innerH: number,
  topCornerRadius: number,
  depth: number,
  bevelSize = 0.03
): THREE.ExtrudeGeometry {
  const hw = outerW / 2;
  const iw = innerW / 2;
  const r = Math.min(topCornerRadius, iw * 0.9, innerH * 0.65);

  const shape = new THREE.Shape();
  shape.moveTo(-hw, 0);
  shape.lineTo(-iw, 0);
  shape.lineTo(-iw, innerH - r);
  shape.quadraticCurveTo(-iw, innerH, -iw + r, innerH);
  shape.lineTo(iw - r, innerH);
  shape.quadraticCurveTo(iw, innerH, iw, innerH - r);
  shape.lineTo(iw, 0);
  shape.lineTo(hw, 0);
  shape.lineTo(hw, outerH);
  shape.lineTo(-hw, outerH);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevelSize > 0,
    bevelThickness: bevelSize,
    bevelSize,
    bevelSegments: 3,
    curveSegments: 20,
  });
  geo.translate(0, 0, -depth / 2);
  return geo;
}

export function createSpaceshipMarsEnvironment(
  maxAnisotropy: number
): SpaceshipMarsEnvironmentHandle {
  const group = new THREE.Group();
  const textures: THREE.Texture[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  // Brushed silver-titanium / cool slate steel finishes matching both reference photos
  const deckTex = createBrushedTitaniumTexture('#6C7789', 0.12);
  deckTex.anisotropy = maxAnisotropy;
  deckTex.repeat.set(4, 4);
  textures.push(deckTex);

  const hullTex = createBrushedTitaniumTexture('#566173', 0.15);
  hullTex.anisotropy = maxAnisotropy;
  hullTex.repeat.set(3, 2);
  textures.push(hullTex);

  const corridorFloorTex = createCorridorFloorTexture();
  corridorFloorTex.anisotropy = maxAnisotropy;
  textures.push(corridorFloorTex);

  const ceilingGrilleTex = createCeilingGrilleTexture();
  ceilingGrilleTex.anisotropy = maxAnisotropy;
  textures.push(ceilingGrilleTex);

  const deckMat = new THREE.MeshStandardMaterial({
    map: deckTex,
    color: '#AAB5C5',
    roughness: 0.34,
    metalness: 0.78,
  });
  const corridorFloorMat = new THREE.MeshStandardMaterial({
    map: corridorFloorTex,
    color: '#C2CAD6',
    roughness: 0.36,
    metalness: 0.66,
  });
  const mullionMat = new THREE.MeshStandardMaterial({
    map: hullTex,
    color: '#7E8A9E',
    roughness: 0.26,
    metalness: 0.88,
  });
  const chromeTrimMat = new THREE.MeshStandardMaterial({
    color: '#DCE4F0',
    roughness: 0.14,
    metalness: 0.94,
  });
  const darkBulkheadMat = new THREE.MeshStandardMaterial({
    map: hullTex,
    color: '#485264',
    roughness: 0.46,
    metalness: 0.7,
  });
  const warmCushionMat = new THREE.MeshStandardMaterial({
    color: '#C8B49E',
    roughness: 0.8,
    metalness: 0.05,
  });
  const grilleMat = new THREE.MeshStandardMaterial({
    map: ceilingGrilleTex,
    roughness: 0.6,
    metalness: 0.58,
  });
  const glassPaneMat = new THREE.MeshPhysicalMaterial({
    color: '#E0F2FE',
    transparent: true,
    opacity: 0.05,
    roughness: 0.08,
    metalness: 0.1,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const stripLedMat = new THREE.MeshBasicMaterial({ color: '#F0F9FF' });
  const warmSconceMat = new THREE.MeshBasicMaterial({ color: '#FDBA74' });
  const cyanStripMat = new THREE.MeshBasicMaterial({ color: '#67E8F9' });

  materials.push(
    deckMat,
    corridorFloorMat,
    mullionMat,
    chromeTrimMat,
    darkBulkheadMat,
    warmCushionMat,
    grilleMat,
    glassPaneMat,
    stripLedMat,
    warmSconceMat,
    cyanStripMat
  );

  // =========================================================================
  // 1. TWINKLING DEEP-SPACE STARFIELD (Stars organically appear & disappear!)
  // =========================================================================
  const starCount = 1600;
  const starPositions = new Float32Array(starCount * 3);
  const starColors = new Float32Array(starCount * 3);
  const starPhases = new Float32Array(starCount);
  const starSpeeds = new Float32Array(starCount);
  const starSizes = new Float32Array(starCount);

  const sRand = createSeededRandom(4492);
  for (let i = 0; i < starCount; i++) {
    const u = sRand();
    const v = sRand();
    const theta = u * Math.PI * 2;
    const phi = Math.acos(2 * v - 1);
    const rad = 138;
    starPositions[i * 3] = rad * Math.sin(phi) * Math.cos(theta);
    starPositions[i * 3 + 1] = rad * Math.cos(phi);
    starPositions[i * 3 + 2] = rad * Math.sin(phi) * Math.sin(theta);

    const lum = 0.65 + Math.pow(sRand(), 1.4) * 0.35;
    starColors[i * 3] = lum;
    starColors[i * 3 + 1] = lum * (0.94 + sRand() * 0.06);
    starColors[i * 3 + 2] = Math.min(1, lum * (0.92 + sRand() * 0.12));

    starPhases[i] = sRand() * Math.PI * 2;
    starSpeeds[i] = 0.7 + sRand() * 1.9;
    starSizes[i] = 2.0 + Math.pow(sRand(), 2.2) * 4.8;
  }

  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
  starGeo.setAttribute('color', new THREE.BufferAttribute(starColors, 3));
  starGeo.setAttribute('aPhase', new THREE.BufferAttribute(starPhases, 1));
  starGeo.setAttribute('aSpeed', new THREE.BufferAttribute(starSpeeds, 1));
  starGeo.setAttribute('aSize', new THREE.BufferAttribute(starSizes, 1));
  geometries.push(starGeo);

  const starTimeUniform = { value: 0 };
  const starShaderMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: starTimeUniform,
    },
    vertexShader: `
      attribute vec3 color;
      attribute float aPhase;
      attribute float aSpeed;
      attribute float aSize;
      uniform float uTime;
      varying vec3 vColor;
      varying float vTwinkle;
      void main() {
        vColor = color;
        float wave = 0.5 + 0.5 * sin(uTime * aSpeed + aPhase);
        vTwinkle = smoothstep(0.18, 0.86, wave);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * (0.55 + 0.45 * vTwinkle);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      varying vec3 vColor;
      varying float vTwinkle;
      void main() {
        vec2 c = gl_PointCoord - vec2(0.5);
        float d = dot(c, c);
        if (d > 0.25) discard;
        float core = exp(-d * 18.0);
        float alpha = core * vTwinkle;
        gl_FragColor = vec4(vColor, alpha);
      }
    `,
  });
  materials.push(starShaderMat);
  group.add(new THREE.Points(starGeo, starShaderMat));

  // Subtle Milky Way nebula band visible outside left corridor windows (matching Concept 2)
  const milkyWayTex = createMilkyWayBandTexture();
  milkyWayTex.anisotropy = maxAnisotropy;
  textures.push(milkyWayTex);
  const milkyWayGeo = new THREE.PlaneGeometry(70, 36);
  geometries.push(milkyWayGeo);
  const milkyWayMat = new THREE.MeshBasicMaterial({
    map: milkyWayTex,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    opacity: 0.72,
  });
  materials.push(milkyWayMat);
  const milkyWayLeft = new THREE.Mesh(milkyWayGeo, milkyWayMat);
  milkyWayLeft.position.set(-48, 3.5, 6.5);
  milkyWayLeft.rotation.y = Math.PI / 2;
  group.add(milkyWayLeft);

  // =========================================================================
  // 2. SPECIFIC MARS PHOTO BACKDROP (/assets/aistudio/image_020fac09.png)
  // =========================================================================
  const fallbackTexData = new Uint8Array([0, 0, 0, 255]);
  const fallbackMarsTex = new THREE.DataTexture(fallbackTexData, 1, 1, THREE.RGBAFormat);
  fallbackMarsTex.needsUpdate = true;
  textures.push(fallbackMarsTex);

  const texLoader = new THREE.TextureLoader();
  const marsPhotoMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uMap: { value: fallbackMarsTex },
      uLoaded: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform float uLoaded;
      varying vec2 vUv;
      void main() {
        if (uLoaded < 0.5) discard;
        vec4 texel = texture2D(uMap, vUv);
        // Exact isotropic circle centered on the Mars disc in the 3840x2400 (1.6:1) photo
        vec2 p = (vUv - vec2(0.5036, 0.5083)) * vec2(1.6, 1.0);
        float r = length(p);
        // Keep the planet body (including shadowed limb) solid, fade outer corners seamlessly into twinkling stars
        float alpha = 1.0 - smoothstep(0.376, 0.418, r);
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(texel.rgb, alpha);
      }
    `,
  });
  materials.push(marsPhotoMat);

  const marsPhotoTex = texLoader.load(
    '/assets/aistudio/image_020fac09.png',
    (loaded) => {
      loaded.colorSpace = THREE.SRGBColorSpace;
      loaded.anisotropy = maxAnisotropy;
      loaded.needsUpdate = true;
      marsPhotoMat.uniforms.uMap.value = loaded;
      marsPhotoMat.uniforms.uLoaded.value = 1.0;
    },
    undefined,
    (err) => {
      console.error('Failed to load Mars backdrop texture:', err);
    }
  );
  textures.push(marsPhotoTex);

  const marsPhotoGeo = new THREE.PlaneGeometry(25.6, 16.0);
  geometries.push(marsPhotoGeo);
  const marsPhotoMesh = new THREE.Mesh(marsPhotoGeo, marsPhotoMat);
  marsPhotoMesh.position.set(0, 6.2, -36.0);
  group.add(marsPhotoMesh);

  // =========================================================================
  // 3. FRONT SPACESHIP OBSERVATION BAY (Connected 8-sided hull floorplan)
  // =========================================================================
  const hullVerts: [number, number][] = [
    [-2.2, -3.72], // V0: Front left window corner
    [2.2, -3.72],  // V1: Front right window corner
    [4.15, -1.78], // V2: Starboard forward bulkhead corner
    [4.15, 1.78],  // V3: Starboard aft bulkhead corner
    [2.2, 3.65],   // V4: Rear right corridor arch corner
    [-2.2, 3.65],  // V5: Rear left corridor arch corner
    [-4.15, 1.78], // V6: Port aft bulkhead corner
    [-4.15, -1.78], // V7: Port forward bulkhead corner
  ];

  // Main brushed metallic deck floor matched strictly to hullVerts (top flush at y = 0)
  const deckShape = new THREE.Shape();
  hullVerts.forEach(([hx, hz], idx) => {
    if (idx === 0) deckShape.moveTo(hx, hz);
    else deckShape.lineTo(hx, hz);
  });
  deckShape.closePath();

  const mainDeckGeo = new THREE.ExtrudeGeometry(deckShape, {
    depth: 0.22,
    bevelEnabled: false,
  });
  mainDeckGeo.rotateX(Math.PI / 2);
  const deckUv = mainDeckGeo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < deckUv.count; i++) {
    deckUv.setXY(i, deckUv.getX(i) * 0.14 + 0.5, deckUv.getY(i) * 0.14 + 0.5);
  }
  deckUv.needsUpdate = true;
  geometries.push(mainDeckGeo);

  const mainDeck = new THREE.Mesh(mainDeckGeo, deckMat);
  mainDeck.position.y = 0;
  mainDeck.receiveShadow = true;
  group.add(mainDeck);

  // Circular inset floor pad seam directly under the Human Atlas (matching Image 1)
  const padGrooveGeo = new THREE.RingGeometry(0.92, 0.96, 64);
  padGrooveGeo.rotateX(-Math.PI / 2);
  const outerDeckSeamGeo = new THREE.RingGeometry(2.48, 2.51, 64);
  outerDeckSeamGeo.rotateX(-Math.PI / 2);
  geometries.push(padGrooveGeo, outerDeckSeamGeo);

  const padGroove = new THREE.Mesh(padGrooveGeo, darkBulkheadMat);
  padGroove.position.y = 0.002;
  group.add(padGroove);

  const outerDeckSeam = new THREE.Mesh(outerDeckSeamGeo, darkBulkheadMat);
  outerDeckSeam.position.y = 0.002;
  group.add(outerDeckSeam);

  // Front Panoramic Observation Viewport (-Z wall, matching Image 1's rounded frame & LEDs)
  const frontBayGroup = new THREE.Group();
  group.add(frontBayGroup);

  const centerFrameGeo = createWindowArchGeometry(4.56, 3.68, 3.68, 3.24, 0.56, 0.34, 0.05);
  const centerTrimGeo = createWindowArchGeometry(3.8, 3.36, 3.64, 3.2, 0.55, 0.12, 0.03);
  const centerGlassGeo = new THREE.PlaneGeometry(3.66, 3.22);
  geometries.push(centerFrameGeo, centerTrimGeo, centerGlassGeo);

  const centerFrame = new THREE.Mesh(centerFrameGeo, mullionMat);
  centerFrame.position.set(0, 1.76, -3.72);
  frontBayGroup.add(centerFrame);

  const centerTrim = new THREE.Mesh(centerTrimGeo, chromeTrimMat);
  centerTrim.position.set(0, 1.76, -3.59);
  frontBayGroup.add(centerTrim);

  const centerGlass = new THREE.Mesh(centerGlassGeo, glassPaneMat);
  centerGlass.position.set(0, 1.76, -3.72);
  frontBayGroup.add(centerGlass);

  // Upper corner recessed cool-white LED accents inside the front & side viewports
  const ledStripGeo = new THREE.BoxGeometry(0.58, 0.034, 0.045);
  geometries.push(ledStripGeo);
  [-1, 1].forEach((side) => {
    const ledStrip = new THREE.Mesh(ledStripGeo, stripLedMat);
    ledStrip.position.set(side * 1.54, 3.34, -3.55);
    ledStrip.rotation.z = side * -0.18;
    frontBayGroup.add(ledStrip);
  });

  // Left & Right Angled Side Viewports connected edge-to-edge between V1..V2 and V7..V0
  const angledSpan = Math.hypot(4.15 - 2.2, -1.78 - -3.72);
  const angledAngle = Math.atan2(1.94, 1.95);
  const sideFrameGeo = createWindowArchGeometry(angledSpan + 0.18, 3.68, 2.04, 3.08, 0.44, 0.32, 0.045);
  const sideTrimGeo = createWindowArchGeometry(2.18, 3.2, 2.02, 3.04, 0.43, 0.1, 0.025);
  const sideGlassGeo = new THREE.PlaneGeometry(2.06, 3.06);
  geometries.push(sideFrameGeo, sideTrimGeo, sideGlassGeo);

  [-1, 1].forEach((side) => {
    const angledBay = new THREE.Group();
    angledBay.position.set(side * 3.175, 1.76, -2.75);
    angledBay.rotation.y = side * -angledAngle;
    angledBay.add(new THREE.Mesh(sideFrameGeo, mullionMat));
    const trim = new THREE.Mesh(sideTrimGeo, chromeTrimMat);
    trim.position.z = 0.11;
    angledBay.add(trim);
    angledBay.add(new THREE.Mesh(sideGlassGeo, glassPaneMat));
    frontBayGroup.add(angledBay);
  });

  // Port & Starboard Connected Bulkheads with Side Portholes + Telemetry Consoles (±X)
  const sideWallGeo = createWindowArchGeometry(3.68, 3.68, 1.65, 1.65, 0.36, 0.28, 0.04);
  const sidePortholeGlassGeo = new THREE.PlaneGeometry(1.66, 1.66);
  const consoleTex = createConsoleScreenTexture('telemetry');
  consoleTex.anisotropy = maxAnisotropy;
  textures.push(consoleTex);
  const consoleMat = new THREE.MeshStandardMaterial({
    map: consoleTex,
    emissive: new THREE.Color('#38BDF8'),
    emissiveMap: consoleTex,
    emissiveIntensity: 0.72,
    roughness: 0.25,
    metalness: 0.2,
  });
  materials.push(consoleMat);

  const consoleFrameGeo = new THREE.BoxGeometry(1.24, 0.74, 0.14);
  const consoleScreenGeo = new THREE.PlaneGeometry(1.12, 0.58);
  geometries.push(sideWallGeo, sidePortholeGlassGeo, consoleFrameGeo, consoleScreenGeo);

  [-1, 1].forEach((side) => {
    const portWall = new THREE.Group();
    portWall.position.set(side * 4.15, 1.76, 0.0);
    portWall.rotation.y = (side * -Math.PI) / 2;

    portWall.add(new THREE.Mesh(sideWallGeo, darkBulkheadMat));
    portWall.add(new THREE.Mesh(sidePortholeGlassGeo, glassPaneMat));

    const cFrame = new THREE.Mesh(consoleFrameGeo, mullionMat);
    cFrame.position.set(0, -1.24, 0.18);
    cFrame.rotation.x = -0.22;
    portWall.add(cFrame);

    const cScreen = new THREE.Mesh(consoleScreenGeo, consoleMat);
    cScreen.position.set(0, -1.23, 0.255);
    cScreen.rotation.x = -0.22;
    portWall.add(cScreen);

    group.add(portWall);
  });

  // Rear Observation-to-Corridor Framing Arch at z = +3.65 (V4..V5) & Diagonal Rear Wings
  const rearArchGeo = createWindowArchGeometry(4.56, 3.68, 3.64, 3.18, 0.55, 0.34, 0.05);
  const rearTrimGeo = createWindowArchGeometry(3.76, 3.28, 3.6, 3.14, 0.54, 0.12, 0.03);
  geometries.push(rearArchGeo, rearTrimGeo);

  const rearArch = new THREE.Mesh(rearArchGeo, mullionMat);
  rearArch.position.set(0, 1.76, 3.65);
  group.add(rearArch);

  const rearTrim = new THREE.Mesh(rearTrimGeo, chromeTrimMat);
  rearTrim.position.set(0, 1.76, 3.51);
  group.add(rearTrim);

  // Diagonal rear angled observation windows bridging V3..V4 and V5..V6 seamlessly
  const rearCornerSpan = Math.hypot(4.15 - 2.2, 3.65 - 1.78);
  const rearCornerGeo = createWindowArchGeometry(rearCornerSpan + 0.2, 3.68, 1.85, 2.85, 0.4, 0.3, 0.04);
  const rearCornerGlassGeo = new THREE.PlaneGeometry(1.88, 2.86);
  geometries.push(rearCornerGeo, rearCornerGlassGeo);

  [-1, 1].forEach((side) => {
    const cornerBay = new THREE.Group();
    cornerBay.position.set(side * 3.175, 1.76, 2.715);
    cornerBay.lookAt(0, 1.76, 0);
    cornerBay.add(new THREE.Mesh(rearCornerGeo, mullionMat));
    cornerBay.add(new THREE.Mesh(rearCornerGlassGeo, glassPaneMat));
    group.add(cornerBay);
  });

  // Observation Bay Ceiling Canopy & Skylight matched strictly to hullVerts
  const ceilingShape = new THREE.Shape();
  hullVerts.forEach(([hx, hz], idx) => {
    const sx = hx * 1.03;
    const sy = hz * 1.03;
    if (idx === 0) ceilingShape.moveTo(sx, sy);
    else ceilingShape.lineTo(sx, sy);
  });
  ceilingShape.closePath();

  const skylightHole = new THREE.Path();
  skylightHole.absarc(0, 0, 2.15, 0, Math.PI * 2, true);
  ceilingShape.holes.push(skylightHole);

  const ceilingCanopyGeo = new THREE.ExtrudeGeometry(ceilingShape, {
    depth: 0.16,
    bevelEnabled: false,
    curveSegments: 40,
  });
  ceilingCanopyGeo.rotateX(Math.PI / 2);
  geometries.push(ceilingCanopyGeo);
  const ceilingCanopy = new THREE.Mesh(ceilingCanopyGeo, darkBulkheadMat);
  ceilingCanopy.position.y = 3.72;
  group.add(ceilingCanopy);

  const beamGeo = new THREE.BoxGeometry(0.18, 0.18, 2.25);
  const skylightCollarGeo = new THREE.TorusGeometry(2.18, 0.09, 12, 48);
  skylightCollarGeo.rotateX(Math.PI / 2);
  const skylightGlassGeo = new THREE.CircleGeometry(2.15, 48);
  skylightGlassGeo.rotateX(Math.PI / 2);
  geometries.push(beamGeo, skylightCollarGeo, skylightGlassGeo);

  const skylightCollar = new THREE.Mesh(skylightCollarGeo, mullionMat);
  skylightCollar.position.y = 3.55;
  group.add(skylightCollar);

  const skylightGlass = new THREE.Mesh(skylightGlassGeo, glassPaneMat);
  skylightGlass.position.y = 3.57;
  group.add(skylightGlass);

  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const rib = new THREE.Mesh(beamGeo, mullionMat);
    const midR = 3.18;
    rib.position.set(Math.sin(angle) * midR, 3.46, Math.cos(angle) * midR);
    rib.rotation.y = angle;
    group.add(rib);
  }

  // =========================================================================
  // 4. CONNECTED REAR SPACESHIP COMMAND CORRIDOR (z = 3.65 .. 14.3, Image 2!)
  // =========================================================================
  const corridorGroup = new THREE.Group();
  group.add(corridorGroup);

  // Corridor floor deck (hazard stripes + bolted steel walkway plates)
  const cFloorGeo = new THREE.PlaneGeometry(4.45, 7.85);
  cFloorGeo.rotateX(-Math.PI / 2);
  geometries.push(cFloorGeo);
  const cFloor = new THREE.Mesh(cFloorGeo, corridorFloorMat);
  cFloor.position.set(0, 0.002, 7.55);
  cFloor.receiveShadow = true;
  corridorGroup.add(cFloor);

  const cSubFloorGeo = new THREE.BoxGeometry(4.8, 0.22, 7.85);
  geometries.push(cSubFloorGeo);
  const cSubFloor = new THREE.Mesh(cSubFloorGeo, darkBulkheadMat);
  cSubFloor.position.set(0, -0.11, 7.55);
  corridorGroup.add(cSubFloor);

  // Corridor ceiling roof & perforated dark ventilation grilles
  const cRoofGeo = new THREE.BoxGeometry(4.85, 0.22, 7.85);
  const cGrilleGeo = new THREE.PlaneGeometry(1.45, 7.2);
  cGrilleGeo.rotateX(Math.PI / 2);
  geometries.push(cRoofGeo, cGrilleGeo);

  const cRoof = new THREE.Mesh(cRoofGeo, darkBulkheadMat);
  cRoof.position.set(0, 3.52, 7.55);
  corridorGroup.add(cRoof);

  const cGrille = new THREE.Mesh(cGrilleGeo, grilleMat);
  cGrille.position.set(0, 3.38, 7.55);
  corridorGroup.add(cGrille);

  // Ribbed spacecraft fuselage arches along corridor (open floor-to-ceiling arches)
  const cRibGeo = createOpenArchGeometry(4.78, 3.56, 3.94, 3.24, 0.88, 0.24, 0.03);
  geometries.push(cRibGeo);
  [4.15, 5.55, 6.95, 8.35, 9.75, 11.15].forEach((rz) => {
    const rib = new THREE.Mesh(cRibGeo, mullionMat);
    rib.position.set(0, 0, rz);
    corridorGroup.add(rib);
  });

  // Longitudinal overhead coolant / life-support pipes along ceiling eaves
  const mainPipeGeo = new THREE.CylinderGeometry(0.055, 0.055, 7.6, 14);
  mainPipeGeo.rotateX(Math.PI / 2);
  const subPipeGeo = new THREE.CylinderGeometry(0.035, 0.035, 7.6, 12);
  subPipeGeo.rotateX(Math.PI / 2);
  geometries.push(mainPipeGeo, subPipeGeo);

  [-1, 1].forEach((side) => {
    const p1 = new THREE.Mesh(mainPipeGeo, chromeTrimMat);
    p1.position.set(side * 1.12, 3.24, 7.55);
    corridorGroup.add(p1);

    const p2 = new THREE.Mesh(subPipeGeo, mullionMat);
    p2.position.set(side * 1.36, 3.14, 7.55);
    corridorGroup.add(p2);

    const p3 = new THREE.Mesh(subPipeGeo, chromeTrimMat);
    p3.position.set(side * 1.72, 2.86, 7.55);
    corridorGroup.add(p3);
  });

  // Left Corridor Wall (-X): Crystal-clear windows looking out into starry deep space (Image 2!)
  const leftWinFrameGeo = createWindowArchGeometry(2.6, 3.6, 1.85, 1.82, 0.44, 0.24, 0.03);
  const leftWinGlassGeo = new THREE.PlaneGeometry(1.88, 1.84);
  const midWallPanelGeo = new THREE.BoxGeometry(0.24, 3.6, 2.65);
  const rightCorridorWallGeo = new THREE.BoxGeometry(0.24, 3.6, 7.85);
  geometries.push(leftWinFrameGeo, leftWinGlassGeo, midWallPanelGeo, rightCorridorWallGeo);

  [4.85, 9.95].forEach((wz) => {
    const lWin = new THREE.Mesh(leftWinFrameGeo, darkBulkheadMat);
    lWin.position.set(-2.32, 1.74, wz);
    lWin.rotation.y = Math.PI / 2;
    corridorGroup.add(lWin);

    const lGlass = new THREE.Mesh(leftWinGlassGeo, glassPaneMat);
    lGlass.position.set(-2.32, 1.82, wz);
    lGlass.rotation.y = Math.PI / 2;
    corridorGroup.add(lGlass);
  });

  const leftMidBulkhead = new THREE.Mesh(midWallPanelGeo, darkBulkheadMat);
  leftMidBulkhead.position.set(-2.32, 1.74, 7.4);
  corridorGroup.add(leftMidBulkhead);

  // Right Corridor Wall (+X) + Recessed Skylight Vent
  const rightCorridorWall = new THREE.Mesh(rightCorridorWallGeo, darkBulkheadMat);
  rightCorridorWall.position.set(2.32, 1.74, 7.55);
  corridorGroup.add(rightCorridorWall);

  const rightSkyVentGeo = new THREE.PlaneGeometry(1.2, 0.55);
  geometries.push(rightSkyVentGeo);
  const rightSkyVent = new THREE.Mesh(rightSkyVentGeo, cyanStripMat);
  rightSkyVent.position.set(2.05, 2.86, 6.2);
  rightSkyVent.rotation.y = -Math.PI / 2;
  rightSkyVent.rotation.x = 0.42;
  corridorGroup.add(rightSkyVent);

  // Left & Right Stainless Tubular Handrails along the central corridor walkway
  const railPostGeo = new THREE.CylinderGeometry(0.022, 0.026, 0.88, 10);
  const railBarGeo = new THREE.CylinderGeometry(0.022, 0.022, 6.9, 10);
  railBarGeo.rotateX(Math.PI / 2);
  const railBaseFootGeo = new THREE.CylinderGeometry(0.06, 0.075, 0.04, 12);
  geometries.push(railPostGeo, railBarGeo, railBaseFootGeo);

  [-1, 1].forEach((side) => {
    const rx = side * 1.44;
    const bar = new THREE.Mesh(railBarGeo, chromeTrimMat);
    bar.position.set(rx, 0.88, 7.45);
    corridorGroup.add(bar);

    [4.05, 5.45, 6.85, 8.25, 9.65, 10.85].forEach((pz) => {
      const post = new THREE.Mesh(railPostGeo, chromeTrimMat);
      post.position.set(rx, 0.44, pz);
      corridorGroup.add(post);

      const foot = new THREE.Mesh(railBaseFootGeo, mullionMat);
      foot.position.set(rx, 0.02, pz);
      corridorGroup.add(foot);
    });
  });

  // Forward Left Multi-Screen Command Console Station
  const multiScreenTex = createConsoleScreenTexture('multi');
  multiScreenTex.anisotropy = maxAnisotropy;
  textures.push(multiScreenTex);
  const multiScreenMat = new THREE.MeshStandardMaterial({
    map: multiScreenTex,
    emissive: new THREE.Color('#38BDF8'),
    emissiveMap: multiScreenTex,
    emissiveIntensity: 0.72,
    roughness: 0.25,
  });
  materials.push(multiScreenMat);

  const overheadTex = createConsoleScreenTexture('overhead');
  overheadTex.anisotropy = maxAnisotropy;
  textures.push(overheadTex);
  const overheadMat = new THREE.MeshStandardMaterial({
    map: overheadTex,
    emissive: new THREE.Color('#67E8F9'),
    emissiveMap: overheadTex,
    emissiveIntensity: 0.78,
    roughness: 0.24,
  });
  materials.push(overheadMat);

  const deskBaseGeo = new THREE.BoxGeometry(0.68, 0.82, 1.95);
  const deskKeyboardGeo = new THREE.BoxGeometry(0.54, 0.06, 1.85);
  const upperDisplayBoardGeo = new THREE.PlaneGeometry(1.75, 0.78);
  geometries.push(deskBaseGeo, deskKeyboardGeo, upperDisplayBoardGeo);

  const leftDesk = new THREE.Mesh(deskBaseGeo, darkBulkheadMat);
  leftDesk.position.set(-1.92, 0.41, 4.95);
  corridorGroup.add(leftDesk);

  const leftDeskTop = new THREE.Mesh(deskKeyboardGeo, mullionMat);
  leftDeskTop.position.set(-1.82, 0.85, 4.95);
  leftDeskTop.rotation.z = -0.32;
  corridorGroup.add(leftDeskTop);

  const leftWallDisplay = new THREE.Mesh(upperDisplayBoardGeo, multiScreenMat);
  leftWallDisplay.position.set(-2.15, 1.66, 7.35);
  leftWallDisplay.rotation.y = Math.PI / 2;
  corridorGroup.add(leftWallDisplay);

  // Angled overhead ceiling diagnostic monitor
  const overheadMonitorGeo = new THREE.BoxGeometry(1.28, 0.42, 0.06);
  const overheadFaceGeo = new THREE.PlaneGeometry(1.18, 0.34);
  geometries.push(overheadMonitorGeo, overheadFaceGeo);
  const ohBox = new THREE.Mesh(overheadMonitorGeo, mullionMat);
  ohBox.position.set(-1.18, 2.75, 7.35);
  ohBox.rotation.set(0.32, Math.PI / 2, 0.48);
  corridorGroup.add(ohBox);

  const ohFace = new THREE.Mesh(overheadFaceGeo, overheadMat);
  ohFace.position.set(-1.14, 2.73, 7.35);
  ohFace.rotation.set(0.32, Math.PI / 2, 0.48);
  corridorGroup.add(ohFace);

  // Crew Lounge & Workstation Chairs + Table
  const buildCrewChair = (cx: number, cz: number, yaw: number) => {
    const chair = new THREE.Group();
    chair.position.set(cx, 0, cz);
    chair.rotation.y = yaw;

    const pedGeo = new THREE.CylinderGeometry(0.16, 0.22, 0.34, 14);
    const seatGeo = new THREE.BoxGeometry(0.5, 0.14, 0.48);
    const backGeo = new THREE.BoxGeometry(0.48, 0.62, 0.14);
    const armGeo = new THREE.BoxGeometry(0.08, 0.22, 0.38);
    geometries.push(pedGeo, seatGeo, backGeo, armGeo);

    const ped = new THREE.Mesh(pedGeo, mullionMat);
    ped.position.y = 0.17;
    chair.add(ped);

    const seat = new THREE.Mesh(seatGeo, warmCushionMat);
    seat.position.y = 0.41;
    chair.add(seat);

    const back = new THREE.Mesh(backGeo, warmCushionMat);
    back.position.set(0, 0.72, -0.19);
    back.rotation.x = -0.12;
    chair.add(back);

    [-0.26, 0.26].forEach((ax) => {
      const arm = new THREE.Mesh(armGeo, mullionMat);
      arm.position.set(ax, 0.54, -0.02);
      chair.add(arm);
    });

    corridorGroup.add(chair);
  };

  buildCrewChair(-1.82, 9.15, 0.25);
  buildCrewChair(-1.82, 10.45, Math.PI - 0.25);

  const tableLegGeo = new THREE.CylinderGeometry(0.06, 0.08, 0.72, 12);
  const tableTopGeo = new THREE.BoxGeometry(0.68, 0.06, 0.85);
  const tabletGeo = new THREE.BoxGeometry(0.28, 0.22, 0.03);
  geometries.push(tableLegGeo, tableTopGeo, tabletGeo);

  const loungeLeg = new THREE.Mesh(tableLegGeo, mullionMat);
  loungeLeg.position.set(-1.86, 0.36, 9.8);
  corridorGroup.add(loungeLeg);

  const loungeTop = new THREE.Mesh(tableTopGeo, deckMat);
  loungeTop.position.set(-1.84, 0.74, 9.8);
  corridorGroup.add(loungeTop);

  const tableScreen = new THREE.Mesh(tabletGeo, consoleMat);
  tableScreen.position.set(-1.84, 0.89, 9.8);
  tableScreen.rotation.y = Math.PI / 2;
  tableScreen.rotation.x = -0.25;
  corridorGroup.add(tableScreen);

  // Right Corridor Wall Desk & Status Lights (+X)
  const rightDesk = new THREE.Mesh(deskBaseGeo, darkBulkheadMat);
  rightDesk.position.set(1.94, 0.41, 7.45);
  corridorGroup.add(rightDesk);

  const rightDisplay = new THREE.Mesh(upperDisplayBoardGeo, consoleMat);
  rightDisplay.position.set(2.15, 1.56, 7.45);
  rightDisplay.rotation.y = -Math.PI / 2;
  corridorGroup.add(rightDisplay);

  // Warm amber sconces flanking corridor bulkheads
  const sconceGeo = new THREE.BoxGeometry(0.06, 0.22, 0.14);
  geometries.push(sconceGeo);
  [-2.18, 2.18].forEach((sx) => {
    [5.85, 10.65].forEach((sz) => {
      const sconce = new THREE.Mesh(sconceGeo, warmSconceMat);
      sconce.position.set(sx, 2.08, sz);
      corridorGroup.add(sconce);
    });
  });

  // Far Corridor Rounded Bulkhead Doorway & Illuminated Secondary Airlock Vestibule
  const farDoorWallGeo = createOpenArchGeometry(4.78, 3.56, 1.98, 2.48, 0.28, 0.32, 0.03);
  geometries.push(farDoorWallGeo);
  const farDoorWall = new THREE.Mesh(farDoorWallGeo, darkBulkheadMat);
  farDoorWall.position.set(0, 0, 11.45);
  corridorGroup.add(farDoorWall);

  const sectorHeaderGeo = new THREE.BoxGeometry(0.75, 0.08, 0.06);
  geometries.push(sectorHeaderGeo);
  const sectorHeader = new THREE.Mesh(sectorHeaderGeo, warmSconceMat);
  sectorHeader.position.set(0, 3.12, 11.27);
  corridorGroup.add(sectorHeader);

  // Secondary pressurized airlock vestibule extending beyond doorway (z = 11.5 .. 14.2)
  const vestFloorGeo = new THREE.PlaneGeometry(2.8, 2.8);
  vestFloorGeo.rotateX(-Math.PI / 2);
  const vestWallGeo = new THREE.BoxGeometry(0.18, 2.8, 2.8);
  const vestCeilGeo = new THREE.BoxGeometry(2.8, 0.18, 2.8);
  const vestEndDoorGeo = new THREE.BoxGeometry(2.75, 2.8, 0.22);
  const vestHatchOutlineGeo = createWindowArchGeometry(1.75, 2.25, 1.35, 1.85, 0.24, 0.08, 0.02);
  geometries.push(vestFloorGeo, vestWallGeo, vestCeilGeo, vestEndDoorGeo, vestHatchOutlineGeo);

  const vestFloor = new THREE.Mesh(vestFloorGeo, deckMat);
  vestFloor.position.set(0, 0.002, 12.85);
  corridorGroup.add(vestFloor);

  [-1.35, 1.35].forEach((vx) => {
    const vWall = new THREE.Mesh(vestWallGeo, mullionMat);
    vWall.position.set(vx, 1.38, 12.85);
    corridorGroup.add(vWall);
  });

  const vestCeil = new THREE.Mesh(vestCeilGeo, mullionMat);
  vestCeil.position.set(0, 2.75, 12.85);
  corridorGroup.add(vestCeil);

  const vestEndDoor = new THREE.Mesh(vestEndDoorGeo, darkBulkheadMat);
  vestEndDoor.position.set(0, 1.38, 14.25);
  corridorGroup.add(vestEndDoor);

  const vestHatch = new THREE.Mesh(vestHatchOutlineGeo, chromeTrimMat);
  vestHatch.position.set(0, 1.15, 14.11);
  corridorGroup.add(vestHatch);

  const airlockTex = createConsoleScreenTexture('airlock');
  airlockTex.anisotropy = maxAnisotropy;
  textures.push(airlockTex);
  const airlockMat = new THREE.MeshStandardMaterial({
    map: airlockTex,
    emissive: new THREE.Color('#5EEAD4'),
    emissiveMap: airlockTex,
    emissiveIntensity: 0.72,
    roughness: 0.26,
  });
  materials.push(airlockMat);
  const vestSignGeo = new THREE.PlaneGeometry(0.92, 0.42);
  geometries.push(vestSignGeo);
  const vestSign = new THREE.Mesh(vestSignGeo, airlockMat);
  vestSign.position.set(0, 2.38, 14.08);
  vestSign.rotation.y = Math.PI;
  corridorGroup.add(vestSign);

  // Warm golden floor-bounce lighting in corridor contrasted with cool cyan airlock glow (Image 2!)
  const corridorWarmLight = new THREE.PointLight('#FB923C', 7.2, 12, 1.35);
  corridorWarmLight.position.set(-0.85, 1.85, 6.85);
  corridorGroup.add(corridorWarmLight);

  const airlockCoolLight = new THREE.PointLight('#67E8F9', 5.6, 10, 1.35);
  airlockCoolLight.position.set(0, 2.15, 12.55);
  corridorGroup.add(airlockCoolLight);

  // =========================================================================
  // 5. PRIMARY LIGHTING (Cool silver-titanium bay + planetary horizon bounce)
  // =========================================================================
  const sunLight = new THREE.DirectionalLight('#F1F5F9', 2.35);
  sunLight.position.set(8, 22, -18);

  const cabinFillLight = new THREE.PointLight('#E2E8F0', 3.8, 14, 1.35);
  cabinFillLight.position.set(0, 2.95, 0.55);

  const update = (elapsed: number, reducedMotion: boolean) => {
    const t = reducedMotion ? 0 : elapsed;

    // Stars appear and disappear continuously via shader twinkle phase
    starTimeUniform.value = t;

    // Gentle orbital parallax drift for Mars outside the viewport
    marsPhotoMesh.position.x = Math.sin(t * 0.04) * 0.32;
    marsPhotoMesh.position.y = 6.2 + Math.cos(t * 0.05) * 0.14;
  };

  const dispose = () => {
    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
    textures.forEach((t) => t.dispose());
  };

  return {
    group,
    sunLight,
    cabinFillLight,
    update,
    dispose,
  };
}
