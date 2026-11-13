import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { NASA_ZONE_PROTOCOLS } from '../data/nasaProtocols';
import { AnatomicalZoneId, ZoneSeverity, ZoneStatus } from '../types/halo';
import {
  AtlasLayerMode,
  AtlasPart,
  AtlasSystemId,
  classifyPointToZoneId,
  classifyPointToZoneIndex,
  isSystemVisibleInMode,
  loadAtlasChunkBuffer,
  loadAtlasManifest,
  SYSTEM_COLORS,
  ZONE_ORDER,
} from '../utils/humanAtlasLoader';
import {
  CABIN_FLOOR_Y,
  CABIN_MAX_RADIUS,
  CABIN_MAX_Y,
  createSpaceshipMarsEnvironment,
} from '../utils/spaceshipMarsEnvironment';

interface HologramBody3DProps {
  zoneStatuses: Record<AnatomicalZoneId, ZoneStatus>;
  selectedZoneId: AnatomicalZoneId | null;
  onSelectZone: (zoneId: AnatomicalZoneId) => void;
  autoRotate?: boolean;
  resetTrigger?: number;
  controlsPlacement?: 'top-right' | 'top-center';
}

const SEVERITY_COLORS: Record<ZoneSeverity, THREE.Color> = {
  nominal: new THREE.Color('#5EEAD4'),
  caution: new THREE.Color('#FBBF24'),
  critical: new THREE.Color('#FB7185'),
};

const DEFAULT_CAMERA_POS = new THREE.Vector3(0.0, 1.1, 2.95);
const DEFAULT_CAMERA_TARGET = new THREE.Vector3(0, 0.94, 0);

const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();
const _hitLocal = new THREE.Vector3();

const LAYER_MODES: { id: AtlasLayerMode; label: string }[] = [
  { id: 'hologram', label: 'Hologram' },
  { id: 'organs', label: 'Organs' },
  { id: 'muscular', label: 'Muscular' },
];

function createSoftContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  grad.addColorStop(0, 'rgba(10, 14, 28, 0.65)');
  grad.addColorStop(0.55, 'rgba(10, 14, 28, 0.25)');
  grad.addColorStop(1, 'rgba(10, 14, 28, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createAtlasSystemMaterial(
  system: AtlasSystemId,
  zoneTex: THREE.DataTexture,
  sharedTimeUniform: { value: number }
): THREE.MeshStandardMaterial {
  const isSkin = system === 'integumentary';
  const baseColor = new THREE.Color(SYSTEM_COLORS[system]);

  const material = new THREE.MeshStandardMaterial({
    color: baseColor,
    roughness: isSkin ? 0.35 : system === 'skeletal' ? 0.56 : 0.48,
    metalness: isSkin ? 0.12 : 0.06,
    transparent: isSkin,
    opacity: isSkin ? 0.16 : 1.0,
    depthWrite: !isSkin,
    side: isSkin ? THREE.FrontSide : THREE.DoubleSide,
  });

  material.customProgramCacheKey = () => (isSkin ? 'halo-atlas-skin-v1' : 'halo-atlas-solid-v1');

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uZoneTex = { value: zoneTex };
    shader.uniforms.uTime = sharedTimeUniform;
    shader.uniforms.uIsSkin = { value: isSkin ? 1.0 : 0.0 };

    shader.vertexShader =
      `
      attribute float aZoneIndex;
      uniform sampler2D uZoneTex;
      varying vec4 vZoneMix;
      varying vec2 vZoneState;
      varying vec3 vAtlasWorldPos;
      varying float vAtlasFresnel;
      ` + shader.vertexShader;

    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `
      #include <begin_vertex>
      float zoneCoord = (aZoneIndex + 0.5) / 8.0;
      vZoneMix = texture2D(uZoneTex, vec2(zoneCoord, 0.25));
      vZoneState = texture2D(uZoneTex, vec2(zoneCoord, 0.75)).rg;
      vec3 atlasViewN = normalize(normalMatrix * normal);
      vec3 atlasViewDir = normalize(-(modelViewMatrix * vec4(transformed, 1.0)).xyz);
      vAtlasFresnel = pow(1.0 - clamp(abs(dot(atlasViewN, atlasViewDir)), 0.0, 1.0), 1.9);
      `
    );

    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      `
      #include <project_vertex>
      vAtlasWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
      `
    );

    shader.fragmentShader =
      `
      uniform float uTime;
      uniform float uIsSkin;
      varying vec4 vZoneMix;
      varying vec2 vZoneState;
      varying vec3 vAtlasWorldPos;
      varying float vAtlasFresnel;
      ` + shader.fragmentShader;

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `
      #include <color_fragment>
      float alertStrength = vZoneState.x;
      float selectStrength = vZoneState.y;
      diffuseColor.rgb = mix(diffuseColor.rgb, vZoneMix.rgb, vZoneMix.a);
      if (uIsSkin > 0.5) {
        float skinRim = vAtlasFresnel * (0.42 + 0.28 * max(alertStrength, selectStrength));
        diffuseColor.a = clamp(diffuseColor.a + skinRim + alertStrength * 0.14 + selectStrength * 0.08, 0.06, 0.88);
      }
      `
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `
      #include <emissivemap_fragment>
      float sweepY = mod(uTime * 0.42, 1.95);
      float sweepBand = exp(-pow((vAtlasWorldPos.y - sweepY) * 14.0, 2.0)) * 0.14;
      float alertPulse = 0.65 + 0.35 * sin(uTime * 3.8);
      float glowWeight = vZoneState.x * 0.62 * alertPulse + vZoneState.y * 0.34;
      float fresnelGlow = vAtlasFresnel * (0.28 * uIsSkin + 0.48 * max(vZoneState.x, vZoneState.y));
      totalEmissiveRadiance += vZoneMix.rgb * (glowWeight + fresnelGlow + sweepBand);
      `
    );
  };

  return material;
}

export const HologramBody3D: React.FC<HologramBody3DProps> = ({
  zoneStatuses,
  selectedZoneId,
  onSelectZone,
  autoRotate = false,
  resetTrigger = 0,
  controlsPlacement = 'top-right',
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const zoneStatusesRef = useRef(zoneStatuses);
  const selectedZoneRef = useRef(selectedZoneId);
  const onSelectZoneRef = useRef(onSelectZone);
  const autoRotateRef = useRef(autoRotate);

  const [layerMode, setLayerMode] = useState<AtlasLayerMode>('hologram');
  const layerModeRef = useRef<AtlasLayerMode>('hologram');
  const applyLayerVisibilityRef = useRef<((mode: AtlasLayerMode) => void) | null>(null);

  const [loadProgress, setLoadProgress] = useState<number>(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [hoveredPart, setHoveredPart] = useState<{
    name: string;
    zoneLabel: string;
  } | null>(null);

  const cameraGoalRef = useRef<{ pos: THREE.Vector3; target: THREE.Vector3; active: boolean }>({
    pos: DEFAULT_CAMERA_POS.clone(),
    target: DEFAULT_CAMERA_TARGET.clone(),
    active: false,
  });

  zoneStatusesRef.current = zoneStatuses;
  selectedZoneRef.current = selectedZoneId;
  onSelectZoneRef.current = onSelectZone;
  autoRotateRef.current = autoRotate;
  layerModeRef.current = layerMode;

  useEffect(() => {
    applyLayerVisibilityRef.current?.(layerMode);
  }, [layerMode]);

  useEffect(() => {
    if (selectedZoneId) {
      const focus = NASA_ZONE_PROTOCOLS[selectedZoneId].cameraFocus;
      cameraGoalRef.current.pos.set(...focus.position);
      cameraGoalRef.current.target.set(...focus.target);
      cameraGoalRef.current.active = true;
    }
  }, [selectedZoneId]);

  useEffect(() => {
    if (resetTrigger > 0) {
      cameraGoalRef.current.pos.copy(DEFAULT_CAMERA_POS);
      cameraGoalRef.current.target.copy(DEFAULT_CAMERA_TARGET);
      cameraGoalRef.current.active = true;
    }
  }, [resetTrigger]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const width = container.clientWidth || 800;
    const height = container.clientHeight || 600;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#040711');

    const initialAspect = width / height;
    const initialFov = initialAspect < 0.9 ? Math.min(52, 40 / Math.max(initialAspect, 0.72)) : 40;
    const camera = new THREE.PerspectiveCamera(initialFov, initialAspect, 0.05, 260);
    camera.position.copy(DEFAULT_CAMERA_POS);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    container.appendChild(renderer.domElement);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmremGenerator.dispose();

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(DEFAULT_CAMERA_TARGET);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.enablePan = false;
    controls.minDistance = 0.95;
    controls.maxDistance = 3.55;
    controls.minPolarAngle = Math.PI * 0.14;
    // Keep camera strictly above the spacecraft floor deck (never underground)
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.autoRotate = !isSoftwareGl && autoRotateRef.current;
    controls.autoRotateSpeed = 0.7;

    const handleControlStart = () => {
      cameraGoalRef.current.active = false;
    };
    controls.addEventListener('start', handleControlStart);

    // Connected 3D Spaceship Observation Bay + Rotating 3D Mars Globe & Deep Space
    const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();
    const spaceshipEnv = createSpaceshipMarsEnvironment(maxAnisotropy);
    scene.add(spaceshipEnv.group);
    scene.add(spaceshipEnv.sunLight);
    scene.add(spaceshipEnv.cabinFillLight);

    // Three-point clinical lighting balanced with cool silver-titanium bay & space horizon glow
    const hemiLight = new THREE.HemisphereLight('#E2EEFF', '#64748B', 1.05);
    scene.add(hemiLight);
    const keyLight = new THREE.DirectionalLight('#FFFBF4', 1.45);
    keyLight.position.set(2.2, 3.6, 3.0);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight('#67E8F9', 0.9);
    rimLight.position.set(-2.5, 2.2, -2.5);
    scene.add(rimLight);

    // Flush Circular Spaceship Deck Pad, contact shadow & telemetry rings (matching viewport photo)
    const pedestalGroup = new THREE.Group();
    const baseMat = new THREE.MeshStandardMaterial({
      color: '#6D788D',
      metalness: 0.78,
      roughness: 0.3,
    });
    const baseDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.84, 0.86, 0.012, 64), baseMat);
    baseDisc.position.y = -0.006;
    pedestalGroup.add(baseDisc);

    const shadowTex = createSoftContactShadowTexture();
    const contactShadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.55,
    });
    const contactShadow = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9), contactShadowMat);
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.y = 0.002;
    pedestalGroup.add(contactShadow);

    const ringMat = new THREE.MeshBasicMaterial({
      color: '#5EEAD4',
      transparent: true,
      opacity: 0.45,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const outerRing = new THREE.Mesh(new THREE.RingGeometry(0.66, 0.68, 64), ringMat);
    outerRing.rotation.x = -Math.PI / 2;
    outerRing.position.y = 0.004;
    pedestalGroup.add(outerRing);

    const innerRing = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.435, 48), ringMat);
    innerRing.rotation.x = -Math.PI / 2;
    innerRing.position.y = 0.006;
    pedestalGroup.add(innerRing);

    scene.add(pedestalGroup);

    // Sweeping diagnostic scanner ring
    const scanRingMat = new THREE.MeshBasicMaterial({
      color: '#99F6E4',
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const scanRing = new THREE.Mesh(new THREE.RingGeometry(0.56, 0.585, 64), scanRingMat);
    scanRing.rotation.x = -Math.PI / 2;
    scene.add(scanRing);

    // 8x2 RGBA DataTexture encoding live state of HALO's 7 zones
    // Row 0: RGB = zone color, A = blend mix factor
    // Row 1: R = alert level, G = selected strength
    const zoneTexData = new Uint8Array(8 * 2 * 4);
    const zoneTex = new THREE.DataTexture(
      zoneTexData,
      8,
      2,
      THREE.RGBAFormat,
      THREE.UnsignedByteType
    );
    zoneTex.minFilter = THREE.NearestFilter;
    zoneTex.magFilter = THREE.NearestFilter;
    zoneTex.needsUpdate = true;

    const smoothedColors = ZONE_ORDER.map(() => SEVERITY_COLORS.nominal.clone());
    const smoothedSelected = new Float32Array(7);
    const smoothedAlert = new Float32Array(7);
    const sharedTimeUniform = { value: 0 };

    const bodyGroup = new THREE.Group();
    scene.add(bodyGroup);

    const systemMaterials = new Map<AtlasSystemId, THREE.MeshStandardMaterial>();
    (Object.keys(SYSTEM_COLORS) as AtlasSystemId[]).forEach((sys) => {
      systemMaterials.set(sys, createAtlasSystemMaterial(sys, zoneTex, sharedTimeUniform));
    });

    const systemMeshes = new Map<AtlasSystemId, THREE.Mesh[]>();
    const allDisposablesGeometries: THREE.BufferGeometry[] = [];
    const pickers: { mesh: THREE.Mesh; box: THREE.Box3; part: AtlasPart }[] = [];

    const applyLayerVisibility = (mode: AtlasLayerMode) => {
      const skelMat = systemMaterials.get('skeletal');
      if (skelMat) {
        skelMat.transparent = mode === 'organs';
        skelMat.opacity = mode === 'organs' ? 0.28 : 1.0;
        skelMat.depthWrite = mode !== 'organs';
        skelMat.needsUpdate = true;
      }

      const skinMat = systemMaterials.get('integumentary');
      if (skinMat) {
        skinMat.opacity = mode === 'hologram' ? 0.16 : 0.08;
        skinMat.needsUpdate = true;
      }

      systemMeshes.forEach((meshes, sys) => {
        const visible = isSystemVisibleInMode(sys, mode);
        meshes.forEach((m) => {
          m.visible = visible;
        });
      });
    };
    applyLayerVisibilityRef.current = applyLayerVisibility;

    let disposed = false;

    // Load human-atlas manifest & binary chunks progressively
    (async () => {
      try {
        const manifest = await loadAtlasManifest();
        if (disposed) return;

        const partsByChunk = new Map<number, AtlasPart[]>();
        manifest.parts.forEach((p) => {
          const list = partsByChunk.get(p.chunk) ?? [];
          list.push(p);
          partsByChunk.set(p.chunk, list);
        });

        let loadedChunks = 0;
        const totalChunks = manifest.chunks.length;
        const chunkIndices = manifest.chunks.map((_, idx) => idx);
        const CONCURRENCY = 4;

        const processChunk = async (ci: number) => {
          const buffer = await loadAtlasChunkBuffer(ci, manifest.chunks[ci]);
          if (disposed) return;

          const chunkParts = partsByChunk.get(ci) ?? [];
          const groupedGeometries = new Map<AtlasSystemId, THREE.BufferGeometry[]>();

          for (const part of chunkParts) {
            const g = new THREE.BufferGeometry();
            const posArray = new Float32Array(buffer, part.positions, part.vertexCount * 3);
            const normArray = new Int16Array(buffer, part.normals, part.vertexCount * 3);
            const idxArray = new Uint32Array(buffer, part.indices, part.indexCount);

            g.setAttribute('position', new THREE.BufferAttribute(posArray, 3));
            g.setAttribute('normal', new THREE.BufferAttribute(normArray, 3, true));
            g.setIndex(new THREE.BufferAttribute(idxArray, 1));

            // Classify every vertex to one of HALO's 7 anatomical zones
            const zoneIndices = new Float32Array(part.vertexCount);
            for (let v = 0; v < part.vertexCount; v++) {
              const vx = posArray[v * 3];
              const vy = posArray[v * 3 + 1];
              const vz = posArray[v * 3 + 2];
              zoneIndices[v] = classifyPointToZoneIndex(vx, vy, vz);
            }
            g.setAttribute('aZoneIndex', new THREE.BufferAttribute(zoneIndices, 1));

            const box = new THREE.Box3(
              new THREE.Vector3(...part.bounds[0]),
              new THREE.Vector3(...part.bounds[1])
            );
            g.boundingBox = box.clone();
            g.computeBoundingSphere();

            const pickerMesh = new THREE.Mesh(g);
            pickerMesh.matrixAutoUpdate = false;
            pickerMesh.layers.set(1);
            pickers.push({ mesh: pickerMesh, box, part });
            allDisposablesGeometries.push(g);

            const sysList = groupedGeometries.get(part.system) ?? [];
            sysList.push(g);
            groupedGeometries.set(part.system, sysList);
          }

          groupedGeometries.forEach((geos, sys) => {
            const merged = mergeGeometries(geos, false);
            if (!merged) return;
            merged.computeBoundingSphere();
            allDisposablesGeometries.push(merged);

            const mat = systemMaterials.get(sys);
            if (!mat) return;
            const mesh = new THREE.Mesh(merged, mat);
            mesh.frustumCulled = false;
            mesh.visible = isSystemVisibleInMode(sys, layerModeRef.current);
            mesh.renderOrder = sys === 'integumentary' ? 5 : sys === 'skeletal' ? 2 : 1;
            bodyGroup.add(mesh);

            const list = systemMeshes.get(sys) ?? [];
            list.push(mesh);
            systemMeshes.set(sys, list);
          });

          loadedChunks++;
          if (!disposed) {
            setLoadProgress(Math.round((loadedChunks / totalChunks) * 100));
          }
        };

        // Process chunks with bounded concurrency so UI stays smooth
        let cursor = 0;
        const workers = Array.from({ length: Math.min(CONCURRENCY, chunkIndices.length) }, async () => {
          while (cursor < chunkIndices.length && !disposed) {
            const nextIdx = chunkIndices[cursor++];
            await processChunk(nextIdx);
          }
        });
        await Promise.all(workers);

        if (!disposed) {
          applyLayerVisibility(layerModeRef.current);
          if (!isSoftwareGl) {
            renderer.compile(scene, camera);
          }
        }
      } catch (err) {
        if (!disposed) {
          setLoadError(err instanceof Error ? err.message : 'Unable to load 3D human atlas.');
        }
      }
    })();

    // Raycaster & pointer interaction
    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);
    const pointer = new THREE.Vector2();
    const hitPointBox = new THREE.Vector3();
    let lastHoverCheck = 0;
    let pointerDownPos = { x: 0, y: 0 };

    const updatePointer = (clientX: number, clientY: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    };

    const pickAnatomyAtPointer = () => {
      raycaster.setFromCamera(pointer, camera);
      const mode = layerModeRef.current;

      let bestInternalDist = Infinity;
      let bestInternalHit: THREE.Intersection | null = null;
      let bestInternalPart: AtlasPart | null = null;

      let bestSkinDist = Infinity;
      let bestSkinHit: THREE.Intersection | null = null;
      let bestSkinPart: AtlasPart | null = null;

      for (let i = 0; i < pickers.length; i++) {
        const item = pickers[i];
        if (!isSystemVisibleInMode(item.part.system, mode)) continue;
        if (!raycaster.ray.intersectBox(item.box, hitPointBox)) continue;

        const hits = raycaster.intersectObject(item.mesh, false);
        if (hits.length === 0) continue;

        const h = hits[0];
        if (item.part.system === 'integumentary') {
          if (h.distance < bestSkinDist) {
            bestSkinDist = h.distance;
            bestSkinHit = h;
            bestSkinPart = item.part;
          }
        } else {
          if (h.distance < bestInternalDist) {
            bestInternalDist = h.distance;
            bestInternalHit = h;
            bestInternalPart = item.part;
          }
        }
      }

      if (bestInternalHit && bestInternalPart) {
        return { hit: bestInternalHit, part: bestInternalPart };
      }
      if (bestSkinHit && bestSkinPart) {
        return { hit: bestSkinHit, part: bestSkinPart };
      }
      return null;
    };

    const handlePointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    };

    const handlePointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastHoverCheck < 55) return;
      lastHoverCheck = now;
      if (e.buttons !== 0 || pickers.length === 0) return;

      updatePointer(e.clientX, e.clientY);
      const picked = pickAnatomyAtPointer();
      if (picked) {
        renderer.domElement.style.cursor = 'pointer';
        bodyGroup.worldToLocal(_hitLocal.copy(picked.hit.point));
        const zoneId = classifyPointToZoneId(_hitLocal.x, _hitLocal.y, _hitLocal.z);
        setHoveredPart({
          name: picked.part.name,
          zoneLabel: NASA_ZONE_PROTOCOLS[zoneId].label,
        });
      } else {
        renderer.domElement.style.cursor = 'grab';
        setHoveredPart(null);
      }
    };

    const handlePointerLeave = () => {
      setHoveredPart(null);
    };

    const handlePointerUp = (e: PointerEvent) => {
      const dx = e.clientX - pointerDownPos.x;
      const dy = e.clientY - pointerDownPos.y;
      const tapTolerance = e.pointerType === 'touch' ? 16 : 6;
      if (Math.hypot(dx, dy) > tapTolerance) return;

      updatePointer(e.clientX, e.clientY);
      const picked = pickAnatomyAtPointer();
      if (picked) {
        bodyGroup.worldToLocal(_hitLocal.copy(picked.hit.point));
        const zoneId = classifyPointToZoneId(_hitLocal.x, _hitLocal.y, _hitLocal.z);
        onSelectZoneRef.current(zoneId);
      }
    };

    renderer.domElement.addEventListener('pointerdown', handlePointerDown);
    renderer.domElement.addEventListener('pointermove', handlePointerMove);
    renderer.domElement.addEventListener('pointerleave', handlePointerLeave);
    renderer.domElement.addEventListener('pointerup', handlePointerUp);

    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w <= 0 || h <= 0) return;
      const aspect = w / h;
      camera.fov = aspect < 0.9 ? Math.min(52, 40 / Math.max(aspect, 0.72)) : 40;
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);

    let frameId = 0;
    const clock = new THREE.Clock();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext | null;
      if (!gl || typeof gl.fenceSync !== 'function' || gl.isContextLost()) {
        frameId = window.setTimeout(cb, 120);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (!sync) {
        frameId = window.setTimeout(cb, 120);
        return;
      }
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function tick() {
      if (disposed) return;
      const delta = Math.min(clock.getDelta(), 0.1);
      const elapsed = clock.getElapsedTime();

      sharedTimeUniform.value = prefersReducedMotion ? 0 : elapsed;

      const statuses = zoneStatusesRef.current;
      const activeZone = selectedZoneRef.current;

      for (let i = 0; i < ZONE_ORDER.length; i++) {
        const zId = ZONE_ORDER[i];
        const sev = statuses[zId]?.severity ?? 'nominal';
        const targetColor = SEVERITY_COLORS[sev];
        smoothedColors[i].lerp(targetColor, Math.min(1, delta * 8));

        const targetAlert = sev === 'critical' ? 1.0 : sev === 'caution' ? 0.58 : 0.0;
        const targetSelected = activeZone === zId ? 1.0 : 0.0;
        smoothedAlert[i] = THREE.MathUtils.damp(smoothedAlert[i], targetAlert, 8, delta);
        smoothedSelected[i] = THREE.MathUtils.damp(smoothedSelected[i], targetSelected, 8, delta);

        const mixStrength =
          sev === 'critical'
            ? 0.88
            : sev === 'caution'
              ? 0.82
              : smoothedSelected[i] * 0.56;

        const row0 = i * 4;
        zoneTexData[row0] = Math.round(smoothedColors[i].r * 255);
        zoneTexData[row0 + 1] = Math.round(smoothedColors[i].g * 255);
        zoneTexData[row0 + 2] = Math.round(smoothedColors[i].b * 255);
        zoneTexData[row0 + 3] = Math.round(mixStrength * 255);

        const row1 = (8 + i) * 4;
        zoneTexData[row1] = Math.round(smoothedAlert[i] * 255);
        zoneTexData[row1 + 1] = Math.round(smoothedSelected[i] * 255);
        zoneTexData[row1 + 2] = 0;
        zoneTexData[row1 + 3] = 255;
      }
      zoneTex.needsUpdate = true;

      if (!prefersReducedMotion) {
        scanRing.position.y = (elapsed * 0.42) % 1.95;
      }

      spaceshipEnv.update(elapsed, prefersReducedMotion);

      controls.autoRotate = !isSoftwareGl && !prefersReducedMotion && autoRotateRef.current;

      if (cameraGoalRef.current.active) {
        const lambda = 5.5;
        camera.position.x = THREE.MathUtils.damp(
          camera.position.x,
          cameraGoalRef.current.pos.x,
          lambda,
          delta
        );
        camera.position.y = THREE.MathUtils.damp(
          camera.position.y,
          cameraGoalRef.current.pos.y,
          lambda,
          delta
        );
        camera.position.z = THREE.MathUtils.damp(
          camera.position.z,
          cameraGoalRef.current.pos.z,
          lambda,
          delta
        );
        controls.target.x = THREE.MathUtils.damp(
          controls.target.x,
          cameraGoalRef.current.target.x,
          lambda,
          delta
        );
        controls.target.y = THREE.MathUtils.damp(
          controls.target.y,
          cameraGoalRef.current.target.y,
          lambda,
          delta
        );
        controls.target.z = THREE.MathUtils.damp(
          controls.target.z,
          cameraGoalRef.current.target.z,
          lambda,
          delta
        );

        _vec3A.copy(camera.position).sub(cameraGoalRef.current.pos);
        _vec3B.copy(controls.target).sub(cameraGoalRef.current.target);
        if (_vec3A.lengthSq() < 0.0004 && _vec3B.lengthSq() < 0.0004) {
          cameraGoalRef.current.active = false;
        }
      }

      controls.update();

      // Guarantee the camera stays inside the spacecraft bay and never drops underground
      let camClamped = false;
      const minSurfaceY = CABIN_FLOOR_Y + 0.16;
      if (camera.position.y < minSurfaceY) {
        camera.position.y = minSurfaceY;
        camClamped = true;
      } else if (camera.position.y > CABIN_MAX_Y) {
        camera.position.y = CABIN_MAX_Y;
        camClamped = true;
      }
      const horizR = Math.hypot(camera.position.x, camera.position.z);
      if (horizR > CABIN_MAX_RADIUS) {
        const s = CABIN_MAX_RADIUS / horizR;
        camera.position.x *= s;
        camera.position.z *= s;
        camClamped = true;
      }
      if (camClamped) {
        camera.lookAt(controls.target);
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
      disposed = true;
      applyLayerVisibilityRef.current = null;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', handleControlStart);
      controls.dispose();
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      renderer.domElement.removeEventListener('pointermove', handlePointerMove);
      renderer.domElement.removeEventListener('pointerleave', handlePointerLeave);
      renderer.domElement.removeEventListener('pointerup', handlePointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);

      pickers.length = 0;
      systemMeshes.clear();
      allDisposablesGeometries.forEach((g) => g.dispose());
      systemMaterials.forEach((m) => m.dispose());
      systemMaterials.clear();

      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) {
            obj.material.forEach((m) => m.dispose());
          } else {
            obj.material.dispose();
          }
        }
      });

      spaceshipEnv.dispose();
      shadowTex.dispose();
      zoneTex.dispose();
      envTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div className="w-full h-full relative">
      {/* Isolated WebGL mount container */}
      <div ref={mountRef} className="w-full h-full" />

      {/* Layer View Switcher + Attribution + Load Status */}
      <div
        className={`absolute top-2.5 sm:top-4 z-10 flex flex-col gap-1 sm:gap-1.5 pointer-events-none max-w-[calc(100%-1rem)] ${
          controlsPlacement === 'top-center'
            ? 'left-1/2 -translate-x-1/2 items-center'
            : 'right-2.5 sm:right-4 items-end'
        }`}
      >
        <div className="pointer-events-auto retro-card bg-[#FCFBFD] p-1 flex items-center gap-1 max-w-full overflow-x-auto halo-scroll">
          {LAYER_MODES.map((m) => {
            const active = layerMode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => setLayerMode(m.id)}
                className={`px-2 sm:px-2.5 py-1.5 sm:py-1 rounded text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#9AEAD4] text-[#1E2433] border border-[#1E2433]'
                    : 'text-[#475569] hover:text-[#1E2433]'
                }`}
              >
                {m.label}
              </button>
            );
          })}
        </div>

        <span className="text-[9px] sm:text-[10px] text-[#CBD5E1]/80 font-mono tracking-tight truncate max-w-full">
          Atlas: BodyParts3D (DBCLS · CC BY 4.0)
        </span>

        {loadProgress < 100 && !loadError && (
          <div className="retro-card bg-[#FCFBFD] px-2.5 py-1 flex items-center gap-2 text-[11px] font-semibold text-[#1E2433]">
            <span>Loading 3D Atlas...</span>
            <span className="font-mono tabular-nums text-[#5B4CE0]">{loadProgress}%</span>
          </div>
        )}

        {loadError && (
          <div className="retro-card bg-[#FECDD3] px-2.5 py-1 text-[11px] font-semibold text-[#1E2433]">
            {loadError}
          </div>
        )}
      </div>

      {/* Quiet Structure Hover Inspector */}
      {hoveredPart && (
        <div className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 z-10 hidden md:block">
          <div className="retro-card bg-[#FCFBFD] px-3 py-1.5 text-xs text-[#1E2433] flex items-center gap-2 whitespace-nowrap">
            <span className="font-bold">{hoveredPart.name}</span>
            <span className="text-[#94A3B8]" aria-hidden="true">
              →
            </span>
            <span className="text-[#5B4CE0] font-semibold">{hoveredPart.zoneLabel}</span>
          </div>
        </div>
      )}
    </div>
  );
};
