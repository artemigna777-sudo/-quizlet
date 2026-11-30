/**
 * Город 7×7 кварталов. В центре — двор (homes.ts), вокруг панельные многоэтажки, дальше хрущёвки, магазины, школа,
 * гаражи и парки, по краям — частный сектор с деревянными домами. День и ночь меняют небо, туман и свет.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { APARTMENTS } from './apartments';
import { CFG, type Vec2 } from './config';
import { FACE_GLASS, type Facade, type GlassTile } from './facade';
import { canvasTex, freezeTransforms, lambert } from './gfx';
import { groundCover } from './ground-cover';
import { CityColliders, rng, streetLines, type Box } from './logic';
import { parkedCars } from './parked-car';
import { daylight } from './survival';
import { SEASON_BLOCKS } from './season2';
import { SEASON3_BLOCKS } from './season3';
import { buildSky } from './sky';
import { streetWear, wearPatch } from './street-wear';
import type { SurfaceMaterials } from './surface-materials';
import { concretePaving, surfaceGrain } from './surfaces';

export interface Lamp { x: number; z: number; lx: number; lz: number; mode: 'on' | 'off' | 'flicker'; phase: number }
export interface World {
  scene: THREE.Scene;
  boxes: Box[];
  facades: Facade[];
  footprints: readonly Box[];
  lamps: Lamp[];
  half: number;
  /** Места для припасов и засад — у гаражей, остановок, подъездов. */
  lootSites: Vec2[];
  nooks: Vec2[];
  /** Окно ближайшего дома зажигается, когда найдено воспоминание. */
  lightWindow(at: Vec2): THREE.Mesh;
  setTime(tod: number): void;
  /** Первая глава: улицы за двором и магазином закрыты стеной помех. */
  setBounds(on: boolean): void;
  /** Тени от солнца и луны (режим «высокое качество»). */
  setShadows(on: boolean): void;
  refreshSunShadow(): void;
  setBudget(on: boolean): void;
  contactShadow(width: number, depth: number): THREE.Mesh;
  update(t: number, cam: THREE.Vector3, streetVisible: boolean, view: THREE.Frustum | null): void;
}
/** Кварталы, которые строят другие модули: двор и магазин. */
export const YARD = { x: 0, z: 0 };
export const SHOP = { x: CFG.pitch, z: 0 };
/** Где идёт первая глава: двор, магазин и улицы вокруг. */
export const AREA: Box = { minX: -23, maxX: 59, minZ: -23, maxZ: 23 };
export const inArea = (p: Vec2, pad = 0) => p.x > AREA.minX + pad && p.x < AREA.maxX - pad && p.z > AREA.minZ + pad && p.z < AREA.maxZ - pad;

const PASTEL = ['#d9c58a', '#9fc0d6', '#d8a9a0', '#a9cfae', '#cfc7b8', '#b9a9d0', '#e0b98a'];
const WOOD = ['#8a5a36', '#4f7a56', '#4a6f96', '#b89a4a', '#8a3f38', '#6a6a72'];
const CARS = [0xb8322a, 0x2a5fa8, 0xd8d2c0, 0x3a7a4a, 0xd0a020, 0x6a6e78, 0x7a3a8a];
const hex = (c: string) => new THREE.Color(c);

export function buildWorld(surfaces: SurfaceMaterials): World {
  const r = rng(20261112);
  const pick = <T,>(a: readonly T[]) => a[Math.floor(r() * a.length)];
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(CFG.fog);
  const fog = (scene.fog = new THREE.Fog(CFG.fog, 3, 38));
  const updateSky = buildSky(scene);
  const hemi = new THREE.HemisphereLight(0x5a6488, 0x141218, 0.6);
  const sun = new THREE.DirectionalLight(0x8090c0, 0.4);
  scene.add(hemi, sun, sun.target);
  sun.shadow.autoUpdate = false;
  sun.shadow.mapSize.set(1024, 1024);
  const sc = sun.shadow.camera;
  sc.left = -34; sc.right = 34; sc.top = 34; sc.bottom = -34; sc.near = 1; sc.far = 140;
  sun.shadow.bias = -0.0012;
  sun.shadow.normalBias = .034;
  sun.shadow.radius = 2.7;
  const sunDir = new THREE.Vector3(-6, 12, 4).normalize();

  const half = (CFG.blocks / 2) * CFG.pitch;
  const span = half * 2 + 40;
  const boxes = new CityColliders();
  const facades: Facade[] = [];
  const storyBlocks = [...SEASON_BLOCKS, ...SEASON3_BLOCKS];
  const blocks: {
    x: number; z: number; group: THREE.Group; cover: THREE.Mesh; bounds: THREE.Box3;
    crowns: [THREE.Mesh | null, THREE.Mesh | null]; shells: THREE.Mesh<THREE.BoxGeometry>[];
  }[] = [];
  const lootSites: Vec2[] = [];
  const nooks: Vec2[] = [];
  const houses: Array<{ box: Box; h: number }> = [];
  const grain = (g: CanvasRenderingContext2D, w: number, h: number, n: number, a: number) => { for (let i = 0; i < n; i++) { g.fillStyle = `rgba(0,0,0,${r() * a})`; g.fillRect(Math.floor(r() * w), Math.floor(r() * h), 2, 2); } };
  const solid = (x: number, z: number, w: number, d: number, maxY?: number, minY?: number) => { const b = { minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, maxY, minY }; boxes.push(b); return b; };

  // ───────── Земля и разметка ─────────
  const asphalt = canvasTex(256, 256, (g, w, h) => {
    surfaceGrain(g, w, h, [76, 80, 80], 735, .8);
    grain(g, w, h, 500, .22);
    g.strokeStyle = 'rgba(43,45,44,.36)'; g.lineWidth = 1.15;
    for (const [x, y, d] of [[91, 14, 1], [22, 182, -1], [175, 98, 1]]) {
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + d * 18, y + 8); g.lineTo(x + d * 24, y + 23);
      g.lineTo(x + d * 39, y + 35); g.lineTo(x + d * 44, y + 54); g.stroke();
    }
  }, [span / 7, span / 7]);
  asphalt.repeat.setScalar(span / 5.4);
  const road = surfaces.create('asphalt', asphalt, { shininess: 19, specular: 0x25292a }, .048);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(span, span), road);
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);
  const dashV: number[] = [];
  const quad = (x0: number, z0: number, x1: number, z1: number) => dashV.push(x0, 0, z0, x0, 0, z1, x1, 0, z1, x0, 0, z0, x1, 0, z1, x1, 0, z0);
  const firstC = -((CFG.blocks - 1) / 2) * CFG.pitch;
  for (const v of streetLines()) for (let b = 0; b < CFG.blocks; b++) for (let k = -2; k <= 2; k++) {
    const c = firstC + b * CFG.pitch + k * 5.2;
    quad(v - 0.16, c - 1.3, v + 0.16, c + 1.3);
    quad(c - 1.3, v - 0.16, c + 1.3, v + 0.16);
  }
  const inner0 = streetLines().slice(1, -1);
  for (const lx of inner0) for (const lz of inner0) for (const s of [-1, 1]) for (let k = -3; k <= 3; k++) {
    quad(lx + k * 1.15 - 0.3, lz + s * 6.4 - 1.1, lx + k * 1.15 + 0.3, lz + s * 6.4 + 1.1);
    quad(lx + s * 6.4 - 1.1, lz + k * 1.15 - 0.3, lx + s * 6.4 + 1.1, lz + k * 1.15 + 0.3);
  }
  const dashGeo = new THREE.BufferGeometry();
  dashGeo.setAttribute('position', new THREE.Float32BufferAttribute(dashV, 3));
  dashGeo.computeVertexNormals();
  const dashes = new THREE.Mesh(dashGeo, new THREE.MeshLambertMaterial({ color: 0xd8d8c8, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
  dashes.position.y = 0.045;
  scene.add(dashes);

  // ───────── Текстуры домов ─────────
  const glazing = (g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, tint = '#527188') => {
    g.fillStyle = 'rgba(12,15,19,.24)'; g.fillRect(x - 2, y + h, w + 4, 3);
    g.fillStyle = '#dddace'; g.fillRect(x - 1, y - 1, w + 2, h + 2);
    const glass = g.createLinearGradient(x, y, x, y + h);
    glass.addColorStop(0, tint); glass.addColorStop(.45, '#354959'); glass.addColorStop(1, '#233039');
    g.fillStyle = glass; g.fillRect(x, y, w, h);
    g.fillStyle = 'rgba(207,220,219,.23)'; g.fillRect(x + 1, y + 1, w - 2, .5); g.fillRect(x + 1, y + 2, .75, h - 3);
    g.fillStyle = '#a9a699'; g.fillRect(x - 1.6, y + h + .2, w + 3.2, .7);
  };
  /** Панель: два пролёта, окно и балкон. */
  const panelTex = (base: string, rx: number, ry: number) => canvasTex(128, 64, (g) => {
    g.scale(2, 2);
    g.fillStyle = base; g.fillRect(0, 0, 64, 32);
    grain(g, 64, 32, 90, 0.1);
    g.strokeStyle = 'rgba(0,0,0,.35)'; g.strokeRect(0.5, 0.5, 31, 31); g.strokeRect(32.5, 0.5, 31, 31);
    // Сохраняем последовательность генератора, чтобы не сдвинуть старые находки и дворы.
    const dusty = r() < 0.45, warm = r() < 0.25;
    glazing(g, 9, 8, 14, 13, dusty ? '#537080' : '#5a788a');
    glazing(g, 39, 6, 18, 12);
    if (warm) { g.fillStyle = 'rgba(179,143,104,.65)'; g.fillRect(17, 9, 5, 10); }
    g.fillStyle = '#b7b4a9'; g.fillRect(15.5, 8, 1, 13); g.fillRect(47.5, 6, 1, 12);
    for (const x of [8, 12.5, 22.5, 40, 56]) {
      const damp = g.createLinearGradient(0, 22, 0, 31);
      damp.addColorStop(0, 'rgba(52,55,45,.19)'); damp.addColorStop(1, 'rgba(52,55,45,0)');
      g.fillStyle = damp; g.fillRect(x, 22, 1, 9);
    }
    g.fillStyle = pick(['#7a8a96', '#a05a4a', '#5a7a6a', '#8a8068']); g.fillRect(36, 19, 24, 9);
    g.strokeStyle = 'rgba(0,0,0,.3)'; for (let x = 38; x < 60; x += 4) { g.beginPath(); g.moveTo(x, 19); g.lineTo(x, 28); g.stroke(); }
  }, [rx, ry]);
  const brickTex = (rx: number, ry: number) => canvasTex(64, 64, (g) => {
    const w = 32, h = 32; g.scale(2, 2);
    g.fillStyle = pick(['#a0563e', '#b06a48', '#8f5a4a']); g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(0,0,0,.25)';
    for (let y = 0; y < h; y += 4) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); for (let x = (y / 4) % 2 ? 0 : 4; x < w; x += 8) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 4); g.stroke(); } }
    glazing(g, 9, 8, 14, 14);
    g.fillStyle = '#beb4a4'; g.fillRect(15.2, 8, 1.6, 14);
  }, [rx, ry]);
  const woodTex = (base: string) => canvasTex(64, 32, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(0,0,0,.3)'; for (let y = 0; y < h; y += 4) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    grain(g, w, h, 80, 0.15);
    for (const x of [10, 40]) { g.fillStyle = '#f0ece0'; g.fillRect(x - 2, 6, 18, 17); g.fillStyle = '#2c3f5c'; g.fillRect(x, 9, 6, 12); g.fillRect(x + 8, 9, 6, 12); g.fillStyle = '#f0ece0'; g.fillRect(x - 3, 4, 20, 2); }
  });
  const plasterTex = (base: string, rx: number, ry: number) => canvasTex(32, 32, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    grain(g, w, h, 60, 0.12);
    g.fillStyle = '#f0ece0'; g.fillRect(5, 6, 22, 19);
    g.fillStyle = '#34496a'; g.fillRect(7, 8, 8, 15); g.fillRect(17, 8, 8, 15);
  }, [rx, ry]);
  const roofFlat = lambert({ color: 0x3a3a40 });
  const roofCol = [0x7a3a30, 0x4a5560, 0x5a6a4a, 0x6a4a3a].map((c) => lambert({ color: c }));
  const grassMat = new THREE.MeshLambertMaterial({ map: canvasTex(32, 32, (g, w, h) => { g.fillStyle = '#56733f'; g.fillRect(0, 0, w, h); for (let i = 0; i < 160; i++) { g.fillStyle = r() < 0.5 ? '#48652f' : '#6a8a4a'; g.fillRect(Math.floor(r() * w), Math.floor(r() * h), 1, 2); } }, [10, 10]) });
  const slabMat = surfaces.create('paving', concretePaving(), { shininess: 12, specular: 0x151616 }, .054);
  const weeds = lambert({ vertexColors: true, side: THREE.DoubleSide });
  const windClock = { value: 0 };
  weeds.onBeforeCompile = (shader) => {
    shader.uniforms.windClock = windClock;
    shader.vertexShader = 'uniform float windClock; attribute float bladeFlex;\n' + shader.vertexShader.replace('#include <begin_vertex>', /* glsl */`
      #include <begin_vertex>
      float gust = sin(position.x * .38 + position.z * .24 + windClock * 2.1);
      transformed.x += bladeFlex * gust * .27;
      transformed.z += bladeFlex * gust * .16;
    `);
  };
  const dark = lambert({ color: 0x1c1c20 });
  const metal = lambert({ color: 0x5a5e66 });

  const detail: THREE.BufferGeometry[] = [], rails: THREE.BufferGeometry[] = [], curbs: THREE.BufferGeometry[] = [];
  const concrete = lambert({ color: 0x8a8a8e }), railing = lambert({ color: 0x4a5560 }), curb = lambert({ color: 0xa8a8a4 });
  const wet = streetWear(), wear = wet.material, patches: THREE.BufferGeometry[] = [];
  const contactShadow = (width: number, depth: number) => {
    const mesh = new THREE.Mesh(wearPatch('shadow', 0, 0, 0, width, depth), wear);
    mesh.visible = false;
    scene.add(mesh);
    return mesh;
  };
  const consolidate = (group: THREE.Group, material: THREE.Material, pieces: THREE.BufferGeometry[]) => {
    if (!pieces.length) return null;
    const mesh = new THREE.Mesh(mergeGeometries(pieces), material);
    group.add(mesh);
    pieces.forEach((piece) => piece.dispose());
    pieces.length = 0;
    return mesh;
  };
  let replaceBlock = false;
  const bit = (to: THREE.BufferGeometry[], w: number, h: number, d: number, x: number, y: number, z: number) => { if (replaceBlock) return; const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); to.push(g); };
  /** Цоколь, парапет на крыше, балконы по длинным сторонам, будки и антенны. */
  const dress = (x: number, z: number, w: number, d: number, h: number, floorH: number, balconies: boolean) => {
    bit(detail, w + 0.16, 0.5, d + 0.16, x, 0.25, z);
    for (const s of [-1, 1]) { bit(detail, w + 0.3, 0.45, 0.25, x, h + 0.2, z + s * (d / 2)); bit(detail, 0.25, 0.45, d + 0.3, x + s * (w / 2), h + 0.2, z); }
    bit(detail, 2.2, 1.5, 2.2, x + (r() - 0.5) * (w - 4), h + 0.75, z + (r() - 0.5) * (d - 4));
    if (r() < 0.6) bit(rails, 0.06, 3.2, 0.06, x + (r() - 0.5) * (w - 2), h + 1.6, z + (r() - 0.5) * (d - 2));
    if (!balconies) return;
    const floors = Math.round(h / floorH), alongX = w >= d, len = alongX ? w : d, n = Math.floor(len / 6);
    for (let f = 1; f < floors; f++) for (let k = 0; k < n; k++) for (const s of [-1, 1]) {
      if (r() < 0.25) continue;
      const u = -len / 2 + 3 + k * 6 + (f % 2 ? 0 : 1.5), y = f * floorH + 0.1, off = (alongX ? d : w) / 2 + 0.55;
      if (Math.abs(u) > len / 2 - 1.5) continue;
      if (alongX) { bit(detail, 2.6, 0.14, 1.1, x + u, y, z + s * off); bit(rails, 2.6, 1.0, 0.07, x + u, y + 0.55, z + s * (off + 0.52)); bit(rails, 0.07, 1.0, 1.1, x + u - 1.28, y + 0.55, z + s * off); bit(rails, 0.07, 1.0, 1.1, x + u + 1.28, y + 0.55, z + s * off); }
      else { bit(detail, 1.1, 0.14, 2.6, x + s * off, y, z + u); bit(rails, 0.07, 1.0, 2.6, x + s * (off + 0.52), y + 0.55, z + u); bit(rails, 1.1, 1.0, 0.07, x + s * off, y + 0.55, z + u - 1.28); bit(rails, 1.1, 1.0, 0.07, x + s * off, y + 0.55, z + u + 1.28); }
    }
  };
  /** Коробка дома с разными текстурами на длинных и коротких стенах. */
  const building = (x: number, z: number, w: number, d: number, h: number, tex: (rx: number, ry: number) => THREE.Texture, bay: number, floorH: number, tile: GlassTile) => {
    const fl = Math.round(h / floorH);
    const mx = lambert({ map: tex(Math.max(1, Math.round(d / bay)), fl) }), mz = lambert({ map: tex(Math.max(1, Math.round(w / bay)), fl) });
    const m = facadeShell(w, h, d, [mx, roofFlat, mz]);
    m.position.set(x, h / 2, z);
    scene.add(m);
    const wall = solid(x, z, w, d, h);
    houses.push({ box: wall, h });
    if (!replaceBlock) patches.push(wearPatch('building', x + .4, .055, z + .44, w + 3, d + 3));
    if (!replaceBlock) facades.push({ box: wall, height: h, tilesX: mz.map!.repeat.x, tilesZ: mx.map!.repeat.x, rows: fl, tile });
    dress(x, z, w, d, h, floorH, floorH === 3 && h > 8);
    return m;
  };
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, mat: THREE.Material, collide = false) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    scene.add(m);
    if (collide) solid(x, z, w, d, y + h / 2, y - h / 2);
    return m;
  };
  /** Двускатная крыша: конёк вдоль X. */
  const gable = (w: number, d: number, rh: number) => {
    const a = w / 2, b = d / 2;
    const v = [
      -a, 0, b, a, 0, b, a, rh, 0, -a, 0, b, a, rh, 0, -a, rh, 0,
      a, 0, -b, -a, 0, -b, -a, rh, 0, a, 0, -b, -a, rh, 0, a, rh, 0,
      -a, 0, -b, -a, 0, b, -a, rh, 0, a, 0, b, a, 0, -b, a, rh, 0,
    ];
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    geo.computeVertexNormals();
    return geo;
  };
  const crownColors = ['#617a48', '#777d43', '#a18748', '#925d3b', '#526b43'].map(hex);
  const leafMap = canvasTex(64, 48, (g, w, h) => {
    const random = rng(340);
    g.fillStyle = '#afb198'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 220; i++) {
      const x = random() * 64, y = random() * 48, length = 2 + random() * 7;
      g.fillStyle = '#535b4c';
      g.fillRect(x, y + 1, length, 2);
      g.fillStyle = ['#cdd0b4', '#eee4bb', '#878f77', '#bdbb96', '#e0dbbd'][i % 5];
      g.fillRect(x + 1, y, length * .72, 2);
    }
  }, [2, 1]);
  leafMap.minFilter = THREE.LinearMipmapLinearFilter;
  const foliageMat = lambert({ map: leafMap, vertexColors: true });
  const barkTex = canvasTex(24, 32, (c, w, h) => {
    c.fillStyle = '#655545'; c.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 3) { c.fillStyle = x % 2 ? '#8b7a65' : '#433b35'; c.fillRect(x, x % 5, 1, h); c.fillRect(x + 1, 20 - x % 9, 1, 9); }
  }, [2, 2]);
  const trunkMat = lambert({ map: barkTex });
  const trunkGeo = new THREE.CylinderGeometry(0.58, 1, 1, 7);
  const crownGeometry = (detail: number) => {
    const geo = new THREE.IcosahedronGeometry(1, detail), positions = geo.getAttribute('position');
    for (let i = 0; i < positions.count; i++) {
      const x = positions.getX(i), y = positions.getY(i), z = positions.getZ(i);
      const shape = .98 + .13 * Math.sin(x * 6 + y * 7) * Math.cos(z * 6 - x * 4);
      positions.setXYZ(i, x * shape, y * shape, z * shape);
    }
    // Сохраняем радиальные нормали, чтобы свет по кроне растекался плавно.
    return geo;
  };
  const foliageGeo = crownGeometry(2), foliageFar = crownGeometry(1);
  const bark: THREE.BufferGeometry[] = [], leaves: THREE.BufferGeometry[] = [], distantLeaves: THREE.BufferGeometry[] = [];
  const treeMatrix = new THREE.Matrix4(), treeQ = new THREE.Quaternion(), treeScale = new THREE.Vector3(), treePos = new THREE.Vector3();
  const branchDir = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const treePiece = (geo: THREE.BufferGeometry, pieces: THREE.BufferGeometry[], tint?: THREE.Color) => {
    treeMatrix.compose(treePos, treeQ, treeScale);
    const piece = geo.clone().applyMatrix4(treeMatrix);
    if (tint) {
      const points = geo.getAttribute('position'), colors = new Float32Array(points.count * 3);
      for (let i = 0; i < points.count; i++) {
        const shade = .67 + (points.getY(i) * .5 + .5) * .45;
        colors.set([tint.r * shade, tint.g * shade, tint.b * shade], i * 3);
      }
      piece.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    }
    pieces.push(piece);
  };
  const tree = (x: number, z: number) => {
    const h = 2.2 + r() * 1.6;
    const crown = 1.3 + r() * 0.9, color = pick(crownColors), angle = r() * 3;
    plantTree(x, z, h, crown, color, angle);
  };
  const plantTree = (x: number, z: number, h: number, crown: number, color: THREE.Color, angle: number) => {
    solid(x, z, 0.3, 0.3, h);
    if (replaceBlock) return;
    patches.push(wearPatch('shadow', x + .42, .057, z + .48, crown * 3.2, crown * 2.35, angle));
    patches.push(wearPatch('leaves', x + .18, .061, z + .24, crown * 2.9, crown * 2.6, angle));
    treeQ.identity(); treePos.set(x, h * 0.58, z); treeScale.set(0.19, h * 1.16, 0.19);
    treePiece(trunkGeo, bark);
    for (let i = 0; i < 5; i++) {
      const a = angle + i * 2.39996, reach = crown * (0.38 + (i % 3) * 0.17);
      const bx = Math.cos(a) * reach, bz = Math.sin(a) * reach, baseY = h * (0.48 + i * 0.09), by = h * 0.42;
      branchDir.set(bx, by, bz);
      treeScale.set(0.105 - i * 0.008, branchDir.length(), 0.105 - i * 0.008);
      treeQ.setFromUnitVectors(up, branchDir.normalize()); treePos.set(x + bx * 0.5, baseY + by * 0.5, z + bz * 0.5);
      treePiece(trunkGeo, bark);
      const size = crown * (0.53 + (i % 3) * 0.12);
      treeQ.setFromAxisAngle(up, a); treePos.set(x + bx, baseY + by + size * 0.47, z + bz);
      treeScale.set(size, size * (0.78 + (i % 3) * 0.13), size * 0.88);
      treePiece(foliageGeo, leaves, color);
      treePiece(foliageFar, distantLeaves, color);
      treePos.set(x + bx * 1.38, baseY + by * .82 + size * .23, z + bz * 1.38);
      treeScale.set(size * .57, size * .49, size * .62);
      treePiece(foliageGeo, leaves, color);
    }
    treeQ.setFromAxisAngle(up, angle); treePos.set(x, h * 1.4 + crown * 0.32, z); treeScale.set(crown * 0.73, crown * 0.72, crown * 0.69);
    treePiece(foliageGeo, leaves, color);
    treePiece(foliageFar, distantLeaves, color);
  };
  const wheelGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.22, 8);
  const parkedCar = parkedCars();
  const car = (x: number, z: number, alongX: boolean) => {
    const g = parkedCar(pick(CARS));
    g.position.set(x, 0, z);
    if (!alongX) g.rotation.y = Math.PI / 2;
    if (r() < 0.5) g.rotation.y += Math.PI;
    scene.add(g);
    if (alongX) solid(x, z, 4.2, 1.75, 1.05); else solid(x, z, 1.75, 4.2, 1.05);
    if (!replaceBlock) {
      const center = g.localToWorld(new THREE.Vector3(-0.2, 1.33, 0));
      const cabBox = solid(center.x, center.z, alongX ? 2.2 : 1.6, alongX ? 1.6 : 2.2, 1.66, 1.0);
      facades.push({ box: cabBox, height: 0.66, tilesX: 1, tilesZ: 1, rows: 1, tile: FACE_GLASS.car });
    }
  };
  const benchMat = lambert({ color: 0x8a6a3a });
  const bench = (x: number, z: number, alongX: boolean) => {
    box(x, 0.5, z, alongX ? 1.6 : 0.45, 0.08, alongX ? 0.45 : 1.6, benchMat, true);
    box(x, 0.3, z, alongX ? 1.4 : 0.1, 0.4, alongX ? 0.1 : 1.4, dark);
  };
  const sign = (text: string, x: number, y: number, z: number, ry: number, w: number, bg: string) => {
    const tex = canvasTex(128, 24, (g) => { g.fillStyle = bg; g.fillRect(0, 0, 128, 24); g.fillStyle = '#fff'; g.font = '700 17px sans-serif'; g.textAlign = 'center'; g.fillText(text, 64, 18); });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.19), lambert({ map: tex }));
    m.position.set(x, y, z);
    m.rotation.y = ry;
    scene.add(m);
  };
  const fenceMat = lambert({ color: 0x7a6a52 });

  // ───────── Кварталы ─────────
  const inner = CFG.pitch - CFG.street;
  const mid = (CFG.blocks - 1) / 2;
  const first = -mid * CFG.pitch;
  for (let bx = 0; bx < CFG.blocks; bx++) for (let bz = 0; bz < CFG.blocks; bz++) {
    const firstObject = scene.children.length;
    const cx = first + bx * CFG.pitch, cz = first + bz * CFG.pitch;
    const ring = Math.max(Math.abs(bx - mid), Math.abs(bz - mid));
    const green = ring === 3;
    const kind = cx === YARD.x && cz === YARD.z ? 'yard' : cx === SHOP.x && cz === SHOP.z ? 'shop'
      : ring === 1 ? 'panel' : ring === 3 ? 'village' : pick(['five', 'five', 'shops', 'garages', 'park', 'school', 'panel'] as const);
    const slab = new THREE.Mesh(new THREE.BoxGeometry(inner, 0.05, inner), green || kind === 'park' ? grassMat : slabMat);
    slab.position.set(cx, 0.025, cz);
    for (const s of [-1, 1]) { bit(curbs, inner + 0.3, 0.16, 0.3, cx, 0.08, cz + s * (inner / 2)); bit(curbs, 0.3, 0.16, inner + 0.3, cx + s * (inner / 2), 0.08, cz); }
    scene.add(slab);
    // Прокручиваем старый генератор для этого участка, чтобы сохранить расположение и ID припасов в остальных кварталах.
    replaceBlock = (cx === APARTMENTS.x && cz === APARTMENTS.z) || storyBlocks.some((site) => cx === site.x && cz === site.z);
    const previous = [scene.children.length, boxes.length, houses.length, lootSites.length, nooks.length];
    const flip = r() < 0.5;
    const P = (lx: number, lz: number): [number, number] => (flip ? [cx + lz, cz + lx] : [cx + lx, cz + lz]);
    const S = (w: number, d: number): [number, number] => (flip ? [d, w] : [w, d]);
    if (kind === 'panel') {
      for (const s of [-1, 1]) {
        const [x, z] = P(0, s * 7.6), [w, d] = S(24, 8.6);
        const floors = r() < 0.45 ? 9 : 5;
        const base = pick(PASTEL);
        building(x, z, w, d, floors * 3, (rx, ry) => panelTex(base, rx / 2, ry), 3, 3, FACE_GLASS.panel);
        for (const e of [-7, 7]) { const [ex, ez] = P(e, s * 2.9); box(ex, 1.3, ez, flip ? 0.9 : 2, 2.6, flip ? 2 : 0.9, dark); box(ex, 2.7, ez, flip ? 1.6 : 2.6, 0.12, flip ? 2.6 : 1.6, metal); }
      }
      const [tx, tz] = P(-10, 0); tree(tx, tz);
      const [ux, uz] = P(10, 0.5); tree(ux, uz);
      const [bx2, bz2] = P(0, 0); bench(bx2, bz2, !flip);
      lootSites.push({ x: P(3, 0)[0], z: P(3, 0)[1] });
      nooks.push({ x: P(-5, 0)[0], z: P(-5, 0)[1] });
    } else if (kind === 'five') {
      const [x, z] = P(0, -8), [w, d] = S(24, 8);
      building(x, z, w, d, 15, brickTex, 3, 3, FACE_GLASS.brick);
      const [x2, z2] = P(-8.5, 4.5), [w2, d2] = S(8, 14);
      building(x2, z2, w2, d2, 15, brickTex, 3, 3, FACE_GLASS.brick);
      for (const [lx, lz] of [[3, 2], [9, 8], [2, 10]]) { const [tx, tz] = P(lx, lz); tree(tx, tz); }
      const [qx, qz] = P(6, 5); bench(qx, qz, flip);
      // Качели.
      const [sx, sz] = P(7, 9.5);
      box(sx, 1.9, sz, 2.2, 0.1, 0.1, metal); box(sx - 1.1, 0.95, sz, 0.1, 1.9, 0.1, metal, true); box(sx + 1.1, 0.95, sz, 0.1, 1.9, 0.1, metal, true);
      box(sx, 0.55, sz, 0.5, 0.06, 0.25, lambert({ color: 0xb8322a }));
      lootSites.push({ x: P(4, 4)[0], z: P(4, 4)[1] });
      nooks.push({ x: P(-1, 3)[0], z: P(-1, 3)[1] });
    } else if (kind === 'shops') {
      const [x, z] = P(0, -6.5), [w, d] = S(22, 9);
      const base = pick(['#c9c2b0', '#b8c4c8', '#d0b8a0']);
      building(x, z, w, d, 4.2, (rx, ry) => plasterTex(base, rx, ry), 4, 4.2, FACE_GLASS.plaster);
      const names: Array<[string, string]> = [['АПТЕКА', '#2f8a4a'], ['ХОЗТОВАРЫ', '#8a5a2a'], ['ПОЧТА', '#2a4f9a'], ['ХЛЕБ', '#b8862a'], ['ОДЕЖДА', '#8a2a5a']];
      for (const e of [-7, 0, 7]) { const [n, bg] = pick(names); const [sx, sz] = P(e, -1.95); sign(n, sx, 3.5, sz, flip ? Math.PI / 2 : 0, 5, bg); }
      for (const e of [-8, -3, 4]) if (r() < 0.75) { const [px, pz] = P(e, 7); car(px, pz, flip); }
      lootSites.push({ x: P(-7, -1.2)[0], z: P(-7, -1.2)[1] }, { x: P(7, -1.2)[0], z: P(7, -1.2)[1] });
    } else if (kind === 'school') {
      const [x, z] = P(0, -4), [w, d] = S(22, 12);
      building(x, z, w, d, 10.5, (rx, ry) => plasterTex('#d8c070', rx, ry), 3.5, 3.5, FACE_GLASS.plaster);
      const [sx, sz] = P(0, 2.05); sign('ШКОЛА № 3', sx, 3.6, sz, flip ? Math.PI / 2 : 0, 5, '#7a2a2a');
      const [fx, fz] = P(8, 6); box(fx, 3, fz, 0.08, 6, 0.08, metal, true);
      for (const [lx, lz] of [[-10, 8], [-4, 10], [10, 10]]) { const [tx, tz] = P(lx, lz); tree(tx, tz); }
      const [qx, qz] = P(2, 9); bench(qx, qz, !flip);
      lootSites.push({ x: P(-3, 3)[0], z: P(-3, 3)[1] });
      nooks.push({ x: P(5, 4)[0], z: P(5, 4)[1] });
    } else if (kind === 'garages') {
      for (const s of [-1, 1]) {
        const doorTex = canvasTex(32, 16, (g) => { g.fillStyle = '#7a7a78'; g.fillRect(0, 0, 32, 16); g.fillStyle = pick(['#3a6a8a', '#8a3a2a', '#4a7a4a', '#8a7a3a', '#5a5a62']); g.fillRect(3, 2, 26, 14); g.strokeStyle = 'rgba(0,0,0,.4)'; g.beginPath(); g.moveTo(16, 2); g.lineTo(16, 16); g.stroke(); grain(g, 32, 16, 30, 0.2); }, [6, 1]);
        const wallM = lambert({ color: 0x7a7a78 }), doorM = lambert({ map: doorTex });
        const [x, z] = P(0, s * 9), [w, d] = S(22, 6);
        const m = facadeShell(w, 2.7, d, flip ? [doorM, roofFlat, wallM] : [wallM, roofFlat, doorM]);
        m.position.set(x, 1.35, z);
        scene.add(m);
        houses.push({ box: solid(x, z, w, d), h: 2.7 });
      }
      if (r() < 0.7) { const [px, pz] = P(-4, 0.5); car(px, pz, !flip); }
      lootSites.push({ x: P(6, 0)[0], z: P(6, 0)[1] }, { x: P(-9, 2)[0], z: P(-9, 2)[1] });
      nooks.push({ x: P(10, -1)[0], z: P(10, -1)[1] });
    } else if (kind === 'park') {
      for (let i = 0; i < 9; i++) tree(cx + (r() - 0.5) * 22, cz + (r() - 0.5) * 22);
      bench(cx - 3, cz, false); bench(cx + 3, cz, false);
      box(cx, 0.25, cz + 6, 3, 0.3, 3, lambert({ color: 0xc8b070 }));
      lootSites.push({ x: cx, z: cz - 5 });
      nooks.push({ x: cx + 6, z: cz + 6 });
    } else if (kind === 'village') {
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const w = 6.4 + r() * 1.4, d = 5.4 + r() * 1.2, h = 3 + r() * 0.5;
        const x = cx + sx * (6.6 + r()), z = cz + sz * (6.6 + r());
        const mat = lambert({ map: woodTex(pick(WOOD)) });
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
        m.position.set(x, h / 2, z);
        const roof = new THREE.Mesh(gable(w + 0.8, d + 0.8, 1.9), pick(roofCol));
        roof.position.set(x, h, z);
        scene.add(m, roof);
        const wall = solid(x, z, w, d, h);
        houses.push({ box: wall, h });
        facades.push({ box: wall, height: h, tilesX: 1, tilesZ: 1, rows: 1, tile: FACE_GLASS.wood });
        box(x + sx * 0.5, 0.2, z - sz * (d / 2 + 0.4), 1.4, 0.3, 0.8, benchMat); // крыльцо
        if (r() < 0.6) box(x - sx * (w / 2 + 0.9), 0.5, z, 1.2, 1, 2.2, lambert({ color: 0x6a5a48 }), true); // поленница
      }
      for (let i = 0; i < 3; i++) tree(cx + (r() - 0.5) * 6, cz + (r() - 0.5) * 22);
      // Забор по краю с проходами посередине сторон.
      for (const s of [-1, 1]) for (const e of [-1, 1]) {
        box(cx + e * 8, 0.6, cz + s * 12.7, 9.6, 1.1, 0.1, fenceMat, true);
        box(cx + s * 12.7, 0.6, cz + e * 8, 0.1, 1.1, 9.6, fenceMat, true);
      }
      lootSites.push({ x: cx + 1.5, z: cz + (r() < 0.5 ? -3 : 3) });
      if (r() < 0.5) nooks.push({ x: cx - 1, z: cz });
    } else if (kind === 'shop') {
      nooks.push({ x: cx - 8, z: cz - 9.5 });
      for (const lz of [-9, -5.5, 6, 9.5]) if (r() < 0.8) car(cx + 7 + r() * 2, cz + lz, true);
      tree(cx - 10, cz - 10); tree(cx - 10, cz + 10);
    }
    if (replaceBlock) {
      scene.remove(...scene.children.slice(previous[0]));
      boxes.length = previous[1]; houses.length = previous[2];
      for (let i = previous[3]; i < lootSites.length; i++) lootSites[i] = { x: cx + 10.5, z: cz + 7 };
      for (let i = previous[4]; i < nooks.length; i++) nooks[i] = { x: cx - 10.7, z: cz + 7 };
      replaceBlock = false;
    }
    if (kind === 'yard') {
      plantTree(-10.8, 1.38, 3.18, 1.66, crownColors[1], .63);
      plantTree(10.7, -1.64, 3.1, 1.54, crownColors[4], 1.4);
      patches.push(wearPatch('water', 2.9, .059, 3.6, 3.6, 2.7, .2));
      patches.push(wearPatch('water', 5.8, .060, 5.72, 2.54, 1.28, -.38));
      for (const x of [-8, 8]) for (const z of [-8, 8]) patches.push(wearPatch('building', x + .22, .056, z + .24, 12.8, 12.8));
    }
    if (cx === SEASON_BLOCKS[1].x && cz === SEASON_BLOCKS[1].z) {
      patches.push(wearPatch('shadow', cx - 4, .06, -3.89, 4.45, 12.7));
      patches.push(wearPatch('water', cx + .16, .061, -6.09, 3.8, 3.5, .28));
      patches.push(wearPatch('water', cx - 2.7, .061, 3.25, 5.4, 2.7, 1.05));
      patches.push(wearPatch('water', cx - 5.18, .061, 9.02, 3.2, 1.75, .52));
    }
    patches.push(wearPatch('water', cx + (bx % 3 - 1) * 7, .038, cz + 14.9, 4.1, 1.75, .09));
    if ((bx + bz) % 2 === 0) patches.push(wearPatch('water', cx - 14.71, .037, cz + (bz % 3 - 1) * 8, 4.8, 1.55, Math.PI / 2));
    const group = new THREE.Group();
    group.add(...scene.children.slice(firstObject));
    batchOpaque(group, group.children);
    consolidate(group, trunkMat, bark);
    const near = consolidate(group, foliageMat, leaves), far = consolidate(group, foliageMat, distantLeaves);
    if (far) far.visible = false;
    consolidate(group, concrete, detail);
    consolidate(group, railing, rails);
    consolidate(group, curb, curbs);
    consolidate(group, wear, patches);
    scene.add(group);
    const cover = new THREE.Mesh(groundCover(cx, cz, inner, kind === 'yard', storyBlocks.some((b) => b.x === cx && b.z === cz)), weeds);
    cover.userData.castShadow = false;
    group.add(cover);
    const shells = group.children.filter((o): o is THREE.Mesh<THREE.BoxGeometry> => o.userData.facadeMask === -1);
    blocks.push({ x: cx, z: cz, group, cover, crowns: [near, far], shells, bounds: new THREE.Box3() });
  }

  // Брошенные автобусы.
  const busTex = canvasTex(64, 16, (g) => { g.fillStyle = '#d8c84a'; g.fillRect(0, 0, 64, 16); g.fillStyle = '#e8e4d8'; g.fillRect(0, 9, 64, 3); g.fillStyle = '#2a3a50'; for (let x = 3; x < 60; x += 10) g.fillRect(x, 2, 8, 6); g.fillStyle = '#8a3a2a'; g.fillRect(0, 13, 64, 3); });
  const busMat = lambert({ map: busTex });
  const bus = (x: number, z: number, alongX: boolean) => {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(9.5, 2.5, 2.4), busMat);
    body.position.y = 1.65;
    g.add(body);
    for (const wx of [-3.2, 3.2]) for (const wz of [-1.15, 1.15]) { const wh = new THREE.Mesh(wheelGeo, dark); wh.scale.setScalar(1.5); wh.rotation.x = Math.PI / 2; wh.position.set(wx, 0.48, wz); g.add(wh); }
    g.position.set(x, 0, z);
    const reversed = r() > 0.5;
    g.rotation.y = (alongX ? 0 : Math.PI / 2) + (reversed ? Math.PI : 0);
    scene.add(g);
    const bodyBox = solid(x, z, alongX ? 9.5 : 2.4, alongX ? 2.4 : 9.5, 2.9, 0.4);
    facades.push({ box: bodyBox, height: 2.5, tilesX: 1, tilesZ: 1, rows: 1, tile: FACE_GLASS.bus });
  };
  const sl = streetLines();
  for (let n = 0; n < 5; n++) { const i = 1 + Math.floor(r() * (sl.length - 2)), c = first + Math.floor(r() * CFG.blocks) * CFG.pitch + (r() - 0.5) * 8; if (Math.abs(sl[i]) === 18 && Math.abs(c) < 30) continue; if (r() < 0.5) bus(c, sl[i] + 1.5, true); else bus(sl[i] - 1.5, c, false); }

  // ───────── Улицы: машины, остановки, урны ─────────
  const lines = streetLines();
  const firstFurniture = scene.children.length;
  const stop = lambert({ color: 0x3a6a9a });
  for (let i = 0; i < lines.length; i++) for (let b = 0; b < CFG.blocks; b++) {
    const c = first + b * CFG.pitch;
    for (const alongX of [false, true]) {
      if (r() < 0.45) { const off = (r() < 0.5 ? -1 : 1) * 3.7, pos = c + (r() - 0.5) * 14; if (alongX) car(pos, lines[i] + off, true); else car(lines[i] + off, pos, false); }
      if (r() < 0.16 && i > 0 && i < lines.length - 1) {
        // Остановка.
        const pos = c + 8, side = r() < 0.5 ? -1 : 1, a = lines[i] + side * 4.55;
        if (alongX) { box(pos, 1.25, a, 3, 2.5, 0.1, stop, true); box(pos, 2.55, a - side * 0.6, 3.2, 0.1, 1.4, metal); bench(pos, a - side * 0.5, true); lootSites.push({ x: pos + 2.2, z: a - side * 0.6 }); }
        else { box(a, 1.25, pos, 0.1, 2.5, 3, stop, true); box(a - side * 0.6, 2.55, pos, 1.4, 0.1, 3.2, metal); bench(a - side * 0.5, pos, false); lootSites.push({ x: a - side * 0.6, z: pos + 2.2 }); }
      }
    }
  }
  const streetSections = new Map<string, THREE.Object3D[]>();
  for (const object of scene.children.slice(firstFurniture)) {
    const { x, z } = object.position;
    const key = `${Math.floor(x / 22)},${Math.floor(z / 22)}`;
    const list = streetSections.get(key) ?? [];
    list.push(object);
    streetSections.set(key, list);
  }
  for (const list of streetSections.values()) batchOpaque(scene, list);

  // ───────── Фонари ─────────
  type LampHead = Lamp & { angle: number; lit: boolean; slot: number; batch?: THREE.InstancedMesh };
  const lamps: LampHead[] = [];
  const poleMat = lambert({ color: 0x2a2a30 });
  const poleGeo = new THREE.CylinderGeometry(0.06, 0.08, 4.6, 6);
  const armGeo = new THREE.BoxGeometry(1.1, 0.08, 0.08);
  const headGeo = new THREE.BoxGeometry(0.35, 0.12, 0.25);
  const poles = new Map<THREE.Group, THREE.BufferGeometry[]>();
  const fixtures = new Map<THREE.Group, LampHead[]>();
  const addLamp = (x: number, z: number, dx: number, dz: number) => {
    if (Math.abs(z) < 3 && x > 20 && x < 25) return; // не загораживать вход в магазин
    const ix = THREE.MathUtils.clamp(Math.round((x - first) / CFG.pitch), 0, CFG.blocks - 1);
    const iz = THREE.MathUtils.clamp(Math.round((z - first) / CFG.pitch), 0, CFG.blocks - 1);
    const group = blocks[ix * CFG.blocks + iz].group;
    const pieces = poles.get(group) ?? [];
    pieces.push(poleGeo.clone().translate(x, 2.3, z), armGeo.clone().rotateY(dz ? Math.PI / 2 : 0).translate(x + dx * .5, 4.55, z + dz * .5));
    poles.set(group, pieces);
    const k = r();
    const heads = fixtures.get(group) ?? [];
    const lamp: LampHead = { x, z, lx: x + dx, lz: z + dz, angle: dz ? Math.PI / 2 : 0, lit: false, slot: heads.length,
      mode: k < 0.3 ? 'off' : k < 0.55 ? 'flicker' : 'on', phase: r() * 10 };
    lamps.push(lamp);
    heads.push(lamp);
    fixtures.set(group, heads);
    solid(x, z, 0.24, 0.24);
  };
  for (let i = 0; i < lines.length; i++) for (let b = 0; b < CFG.blocks; b++) {
    const c = first + b * CFG.pitch;
    const side = (i + b) % 2 ? 1 : -1;
    if ((i > 0 && i < lines.length - 1) || side === (i === 0 ? 1 : -1)) {
      addLamp(lines[i] + side * 4.5, c, -side, 0);
      addLamp(c, lines[i] + side * 4.5, 0, -side);
    }
  }
  poles.forEach((pieces, group) => consolidate(group, poleMat, pieces));
  poleGeo.dispose(); armGeo.dispose();
  const darkHead = hex('#3a3c42'), brightHead = hex('#ffdbab').multiplyScalar(2.35);
  const headMat = new THREE.MeshBasicMaterial();
  fixtures.forEach((members, group) => {
    const heads = new THREE.InstancedMesh(headGeo, headMat, members.length);
    const matrix = new THREE.Matrix4();
    for (const lamp of members) {
      lamp.batch = heads;
      heads.setMatrixAt(lamp.slot, matrix.makeRotationY(lamp.angle).setPosition(lamp.lx, 4.45, lamp.lz));
      heads.setColorAt(lamp.slot, darkHead);
    }
    heads.instanceMatrix.needsUpdate = true;
    heads.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    heads.computeBoundingBox();
    group.add(heads);
  });
  const wire: number[] = [];
  const span2 = (a: Lamp, b: Lamp) => { for (let k = 0; k < 6; k++) { const t0 = k / 6, t1 = (k + 1) / 6, sag = (t: number) => 4.6 - Math.sin(t * Math.PI) * 0.9; wire.push(a.x + (b.x - a.x) * t0, sag(t0), a.z + (b.z - a.z) * t0, a.x + (b.x - a.x) * t1, sag(t1), a.z + (b.z - a.z) * t1); } };
  for (let k = 0; k + 2 < lamps.length; k++) { const a = lamps[k], b = lamps[k + 2]; if (Math.hypot(a.x - b.x, a.z - b.z) < 40) span2(a, b); }
  const wireGeo = new THREE.BufferGeometry();
  wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(wire, 3));
  scene.add(new THREE.LineSegments(wireGeo, new THREE.LineBasicMaterial({ color: 0x14141a })));
  const pool = [0, 1, 2].map(() => { const l = new THREE.PointLight(0xffe1b0, 0, 15, 1.4); scene.add(l); return l; });
  const glowMap = canvasTex(64, 64, (ctx) => {
    const halo = ctx.createRadialGradient(32, 32, 0, 32, 32, 31);
    halo.addColorStop(0, 'rgba(255,229,183,.72)');
    halo.addColorStop(.18, 'rgba(242,176,105,.31)');
    halo.addColorStop(.62, 'rgba(203,127,66,.065)');
    halo.addColorStop(1, 'rgba(157,94,52,0)');
    ctx.fillStyle = halo; ctx.fillRect(0, 0, 64, 64);
  });
  const halos = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({
    map: glowMap, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }), 6);
  halos.count = 0;
  halos.frustumCulled = false;
  scene.add(halos);
  const haloPose = new THREE.Object3D();
  const haloDirection = new THREE.Vector3();
  for (const { group, bounds } of blocks) {
    freezeTransforms(group);
    bounds.setFromObject(group).expandByScalar(.26);
  }

  // ───────── Небо ─────────
  const N = 320;
  const base = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) { base[i * 3] = (r() - 0.5) * 24; base[i * 3 + 1] = r() * 9; base[i * 3 + 2] = (r() - 0.5) * 24; }
  const ashGeo = new THREE.BufferGeometry();
  ashGeo.setAttribute('position', new THREE.BufferAttribute(base.slice(), 3));
  const ashMat = new THREE.PointsMaterial({ color: 0xb8b8c4, size: 0.05, transparent: true });
  const ash = new THREE.Points(ashGeo, ashMat);
  ash.frustumCulled = false;
  scene.add(ash);

  // Граница города: стена помех — дальше всё стёрто.
  const wallTex = canvasTex(64, 64, (g, w, h) => {
    for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) { const v = Math.floor(r() * 90); g.fillStyle = `rgb(${v},${v},${v + 10})`; g.fillRect(x, y, 2, 2); }
  }, [40, 6]);
  const wallMat = new THREE.MeshBasicMaterial({ map: wallTex, transparent: true, opacity: 0.85, fog: false, side: THREE.DoubleSide });
  const edge = half + 6;
  for (const [x, z, ry] of [[0, -edge, 0], [0, edge, 0], [-edge, 0, Math.PI / 2], [edge, 0, Math.PI / 2]] as const) {
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(edge * 2, 34), wallMat);
    wall.position.set(x, 17, z);
    wall.rotation.y = ry;
    scene.add(wall);
  }

  // Стена помех вокруг первой главы.
  const fenceTex = wallTex.clone();
  fenceTex.repeat.set(14, 2.4);
  const curtainMat = new THREE.MeshBasicMaterial({ map: fenceTex, transparent: true, opacity: 0.78, side: THREE.DoubleSide, depthWrite: false });
  const fence = new THREE.Group();
  const fenceBoxes: Box[] = [];
  const A = AREA, fw = A.maxX - A.minX, fd = A.maxZ - A.minZ, fcx = (A.minX + A.maxX) / 2, fcz = (A.minZ + A.maxZ) / 2;
  for (const [x, z, len, ry] of [[fcx, A.minZ, fw, 0], [fcx, A.maxZ, fw, 0], [A.minX, fcz, fd, Math.PI / 2], [A.maxX, fcz, fd, Math.PI / 2]] as const) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(len, 9), curtainMat);
    m.position.set(x, 4.5, z); m.rotation.y = ry;
    fence.add(m);
    fenceBoxes.push(ry ? { minX: x - 0.3, maxX: x + 0.3, minZ: z - len / 2, maxZ: z + len / 2 } : { minX: x - len / 2, maxX: x + len / 2, minZ: z - 0.3, maxZ: z + 0.3 });
  }
  const setBounds = (on: boolean) => {
    if (on && !fence.parent) { scene.add(fence); boxes.push(...fenceBoxes); }
    if (!on && fence.parent) { scene.remove(fence); for (const b of fenceBoxes) { const i = boxes.indexOf(b); if (i >= 0) boxes.splice(i, 1); } }
  };

  const windowMat = new THREE.MeshBasicMaterial({ color: 0xffc86a });
  const lightWindow = (at: Vec2) => {
    let best = houses[0], bd = Infinity;
    for (const hs of houses) {
      const cx = Math.max(hs.box.minX, Math.min(hs.box.maxX, at.x)), cz = Math.max(hs.box.minZ, Math.min(hs.box.maxZ, at.z));
      const d = (cx - at.x) ** 2 + (cz - at.z) ** 2;
      if (d < bd) { bd = d; best = hs; }
    }
    const b = best.box;
    const cx = Math.max(b.minX + 1.5, Math.min(b.maxX - 1.5, at.x)), cz = Math.max(b.minZ + 1.5, Math.min(b.maxZ - 1.5, at.z));
    const win = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 1.6), windowMat);
    const y = Math.min(best.h - 1.2, 3.2);
    if (at.x < b.minX) { win.position.set(b.minX - 0.03, y, cz); win.rotation.y = -Math.PI / 2; }
    else if (at.x > b.maxX) { win.position.set(b.maxX + 0.03, y, cz); win.rotation.y = Math.PI / 2; }
    else if (at.z < b.minZ) { win.position.set(cx, y, b.minZ - 0.03); win.rotation.y = Math.PI; }
    else win.position.set(cx, y, b.maxZ + 0.03);
    scene.add(win);
    return win;
  };

  // ───────── День и ночь ─────────
  const skyN = hex('#121c2b'), skyD = hex('#b0c3cc'), skyDusk = hex('#c78563');
  const hemiN = hex('#6f83a1'), hemiD = hex('#e4eef4'), gndN = hex('#1b1721'), gndD = hex('#817775');
  const sunN = hex('#7890bd'), sunD = hex('#fff0d6'), sunDusk = hex('#edaf7e');
  let day = 0;
  let economy = false;
  const setBudget = (on: boolean) => {
    economy = on;
    ashGeo.setDrawRange(0, on ? 70 : N);
  };
  const sky = new THREE.Color();
  const setTime = (tod: number) => {
    day = daylight(tod);
    const a = (tod - 0.25) * Math.PI * 2;
    const dusk = Math.max(0, 1 - Math.abs(Math.sin(a) - .07) / .34);
    sky.copy(skyN).lerp(skyD, day).lerp(skyDusk, dusk * .46);
    (scene.background as THREE.Color).copy(sky);
    fog.color.copy(sky);
    fog.near = 3 + day * 12;
    fog.far = economy ? 35 + day * 34 : 45 + day * 57;
    hemi.color.copy(hemiN).lerp(hemiD, day);
    hemi.groundColor.copy(gndN).lerp(gndD, day);
    hemi.intensity = .63 + day * 1.1;
    sun.color.copy(sunN).lerp(sunD, day).lerp(sunDusk, dusk * .64);
    sun.intensity = .42 + day * 1.46 + dusk * .46;
    if (day > 0.2 || dusk > .4) sunDir.set(Math.cos(a) * 10, Math.max(2.1, Math.sin(a) * 12), -4.4).normalize(); else sunDir.set(-6, 12, 4).normalize();
    updateSky(sky, day, dusk, a);
    wet.horizon.value.copy(sky);
    wear.color.copy(skyN).lerp(hemiD, .49 + day * .51);
    ashMat.opacity = .70 - day * .55;
  };
  setTime(0);

  const lit: Array<{ l: Lamp; d: number }> = [];
  const update = (t: number, cam: THREE.Vector3, streetVisible: boolean, view: THREE.Frustum | null) => {
    windClock.value = t;
    wet.elapsed.value = t;
    const drawDistance = fog.far + 26;
    for (const b of blocks) {
      const distance = (b.x - cam.x) ** 2 + (b.z - cam.z) ** 2;
      b.group.visible = streetVisible && distance < drawDistance ** 2 && (!view || view.intersectsBox(b.bounds));
      if (!b.group.visible) continue;
      for (const shell of b.shells) updateFacade(shell, view ? cam : null);
      b.cover.visible = distance < (economy ? 34 : 55) ** 2;
      const [near, far] = b.crowns;
      if (near && far) {
        const reach = (economy ? 31 : 52) + (near.visible ? 4 : 0);
        near.visible = distance <= reach * reach;
        far.visible = !near.visible;
      }
    }
    sun.target.position.set(Math.round(cam.x), 0, Math.round(cam.z));
    sun.position.copy(sun.target.position).addScaledVector(sunDir, 70);
    const night = day < 0.3;
    lit.length = 0;
    for (const l of lamps) {
      const on = night && (l.mode === 'on' || (l.mode === 'flicker' && Math.sin(t * 7 + l.phase) + Math.sin(t * 23 + l.phase * 3) > -0.6));
      if (l.lit !== on && l.batch) {
        l.lit = on;
        l.batch.setColorAt(l.slot, on ? brightHead : darkHead);
        l.batch.instanceColor!.needsUpdate = true;
      }
      if (on) {
        const d = (l.lx - cam.x) ** 2 + (l.lz - cam.z) ** 2;
        if (d < 44 ** 2) lit.push({ l, d });
      }
    }
    lit.sort((a, b) => a.d - b.d);
    const reflection = lit[0];
    wet.lamp.value.set(reflection?.l.lx ?? 0, 4.45, reflection?.l.lz ?? 0,
      reflection ? 1 - THREE.MathUtils.smoothstep(reflection.d, 25 ** 2, 38 ** 2) : 0);
    pool.forEach((p, i) => {
      const it = lit[i];
      p.visible = !!it && it.d < 36 * 36 && (!economy || i === 0);
      if (p.visible && it) { p.position.set(it.l.lx, 4.2, it.l.lz); p.intensity = 22; }
    });
    halos.count = 0;
    for (let i = 0; i < Math.min(lit.length, 6); i++) {
      const { l, d } = lit[i];
      if (d > 44 * 44) break;
      haloPose.position.set(l.lx, 4.44, l.lz);
      haloDirection.subVectors(haloPose.position, cam).normalize();
      haloPose.position.addScaledVector(haloDirection, -.19);
      haloPose.lookAt(cam);
      haloPose.scale.setScalar(1.6 + Math.min(1.6, Math.sqrt(d) * .032));
      haloPose.updateMatrix();
      halos.setMatrixAt(halos.count++, haloPose.matrix);
    }
    halos.visible = halos.count > 0;
    if (halos.visible) halos.instanceMatrix.needsUpdate = true;
    const p = ashGeo.attributes.position.array as Float32Array;
    for (let i = 0; i < (economy ? Math.min(80, N) : N); i++) {
      p[i * 3] = cam.x + ((((base[i * 3] + Math.sin(t * 0.8 + i) * 0.3 - cam.x) % 24) + 36) % 24) - 12;
      p[i * 3 + 1] = (((base[i * 3 + 1] - t * 0.5) % 9) + 9) % 9;
      p[i * 3 + 2] = cam.z + ((((base[i * 3 + 2] - cam.z) % 24) + 36) % 24) - 12;
    }
    ashGeo.attributes.position.needsUpdate = true;
    wallTex.offset.set(Math.floor(t * 12) * 0.13, Math.floor(t * 12) * 0.31);
    fenceTex.offset.set(Math.floor(t * 12) * 0.21, Math.floor(t * 12) * 0.17);
  };

  return {
    scene, boxes, facades, footprints: houses.map(({ box }) => box), lamps, half, lootSites, nooks,
    lightWindow, setTime, setBounds, setBudget, contactShadow, update,
    setShadows: (on) => { sun.castShadow = on; },
    refreshSunShadow: () => { sun.shadow.needsUpdate = true; },
  };
}

/** Объединяем мелкие неподвижные детали с одним материалом внутри квартала. */
function batchOpaque(parent: THREE.Object3D, candidates: readonly THREE.Object3D[]) {
  const batches = new Map<string, THREE.Mesh<THREE.BufferGeometry, THREE.Material>[]>();
  for (const object of candidates) {
    const mesh = object as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
    if (!mesh.isMesh || mesh.children.length || Array.isArray(mesh.material) || mesh.material.transparent || !mesh.geometry.index) continue;
    const casts = mesh.position.y > .12 || parent.type !== 'Scene';
    const key = `${mesh.material.id}:${casts}:${Object.keys(mesh.geometry.attributes).sort().join(',')}`;
    const group = batches.get(key) ?? [];
    group.push(mesh);
    batches.set(key, group);
  }
  for (const group of batches.values()) {
    if (group.length < 2) continue;
    const geometries = group.map(mesh => {
      mesh.updateMatrix();
      return mesh.geometry.clone().applyMatrix4(mesh.matrix);
    });
    const merged = mergeGeometries(geometries);
    geometries.forEach(geometry => geometry.dispose());
    if (!merged) continue;
    const result = new THREE.Mesh(merged, group[0].material);
    result.castShadow = group[0].position.y > .12 || parent.type !== 'Scene';
    parent.add(result);
    parent.remove(...group);
    freezeTransforms(result);
  }
}

function facadeShell(w: number, h: number, d: number, materials: THREE.Material[]) {
  const geometry = new THREE.BoxGeometry(w, h, d);
  geometry.clearGroups();
  for (let side = 0; side < 3; side++) geometry.addGroup(side * 12, 12, side);
  const mesh = new THREE.Mesh(geometry, materials);
  mesh.userData.facadeMask = -1;
  return mesh;
}

/** Непрозрачные коробки закрывают собственные задние грани. Теневая камера использует всю коробку. */
function updateFacade(mesh: THREE.Mesh<THREE.BoxGeometry>, camera: THREE.Vector3 | null) {
  const g = mesh.geometry;
  const { width, height, depth } = g.parameters;
  const { x, y, z } = mesh.position;
  let mask = -1;
  if (camera) {
    const px = camera.x - x, py = camera.y - y, pz = camera.z - z;
    mask = (px >= width / 2 - .04 ? 1 : 0) | (px <= -width / 2 + .04 ? 2 : 0)
      | (py >= height / 2 - .04 ? 4 : 0) | (py <= -height / 2 + .04 ? 8 : 0)
      | (pz >= depth / 2 - .04 ? 16 : 0) | (pz <= -depth / 2 + .04 ? 32 : 0);
  }
  if (mesh.userData.facadeMask === mask) return;
  mesh.userData.facadeMask = mask;
  g.clearGroups();
  if (mask === -1) {
    for (let side = 0; side < 3; side++) g.addGroup(side * 12, 12, side);
  } else {
    for (let side = 0; side < 6; side++) if (mask & (1 << side)) g.addGroup(side * 6, 6, side >> 1);
  }
}
