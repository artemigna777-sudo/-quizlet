/**
 * Двор в центральном квартале: четыре дома, в которые можно зайти. В каждом — жилая комната с записками и
 * дальняя комната, которую город стёр. Она возвращается, когда принесёшь к её двери вещь хозяина.
 */
import * as THREE from 'three';
import type { Ballistics } from './ballistics';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Vec2 } from './config';
import { canvasTex, freezeTransforms, lambert } from './gfx';
import { rng, type Box } from './logic';
import { LOOT_NAME, lootMesh, type LootKind } from './loot';
import { loadModel, restOn, shelfSurfaces, supportAt, type Proto } from './models';
import { photoCanvas } from './photos';
import { roomFloor } from './room-light';
import { HOMES, ITEMS, type HomeId, type Room } from './story';
import type { SurfaceMaterials } from './surface-materials';
import { paintedBlocks, plankFloor } from './surfaces';

export interface Spot {
  id: string; kind: 'note' | 'item' | 'gate' | 'loot' | 'drop' | 'bed' | 'bench' | 'talk' | 'tape' | 'deck' | 'pipe' | 'season' | 'case' | 'bus-door' | 'street'; home?: HomeId; room: Room; at: Vec2;
  title: string; text: string; mesh: THREE.Object3D | null; loot?: LootKind; photo?: string; elevation?: number;
}
export interface Homes {
  spots: Spot[];
  /** Точка перед входной дверью — туда ведёт пёс. */
  door(home: HomeId): Vec2;
  peekView(home: HomeId): { from: Vec2; to: Vec2 };
  reveal(home: HomeId): void;
  hideItem(id: string): void;
  /** В каком доме стоит точка (null — на улице). */
  inside(p: Vec2): HomeId | null;
  update(t: number, camera: THREE.Vector3, view: THREE.Frustum | null, streetVisible: boolean): void;
}

const FLOOR = 0.05;
const H = 2.9;
const hhFor = (num: number) => [6, 9, 6, 12][num - 1];
const SITE: Record<HomeId, { x: number; z: number; s: 1 | -1; wall: string; tint: number; out: number }> = {
  nina: { x: 8, z: 8, s: 1, wall: '#b0a878', tint: 0x8a7f5a, out: 0xe6d28a },
  zoya: { x: -8, z: 8, s: 1, wall: '#8fae92', tint: 0x6f8a70, out: 0xa8d0a0 },
  gena: { x: -8, z: -8, s: -1, wall: '#a098b8', tint: 0x77708a, out: 0xe0a898 },
  tema: { x: 8, z: -8, s: -1, wall: '#88a4c8', tint: 0x6a85a8, out: 0x9cc0e0 },
};
const MODELS = ['Shelf_01', 'wooden_table_02', 'painted_wooden_nightstand', 'painted_wooden_shelves', 'painted_wooden_table', 'painted_wooden_bench',
  'painted_wooden_stool', 'painted_wooden_chair_01', 'painted_wooden_cabinet_02', 'dining_table', 'Television_01', 'vintage_day_bed', 'sofa_02',
  'wall_clock', 'hanging_picture_frame_01', 'standing_picture_frame_01', 'russian_food_cans_01', 'cassette_player', 'SchoolDesk_01', 'football',
  'rubber_duck_toy', 'handsaw_wood', 'cross_pein_hammer', 'barrel_03', 'old_tyre', 'trashbag', 'ceramic_vase_01', 'plastic_monobloc_chair_01',
  'standing_chalkboard_01', 'life_jacket', 'painted_wooden_cabinet', 'wooden_crate_02',
  'ArmChair_01', 'ClassicNightstand_01', 'CoffeeTable_01', 'GreenChair_01', 'Ottoman_01', 'Rockingchair_01', 'Sofa_01', 'WoodenTable_01', 'painted_wooden_chair_02', 'painted_wooden_sofa', 'side_table_01', 'small_wooden_table_01', 'steel_frame_shelves_01', 'vintage_wooden_drawer_01', 'wooden_bookshelf_worn', 'wooden_display_shelves_01', 'worn_metal_rack', 'boombox', 'electric_stove', 'vintage_electric_kettle', 'vintage_grandfather_clock_01', 'vintage_microwave', 'alarm_clock_01', 'brass_pan_01', 'brass_pot_02', 'ceramic_pot', 'jug_01', 'pot_enamel_01', 'wooden_cutting_board', 'croissant', 'long_life_food', 'hanging_industrial_lamp', 'modern_ceiling_lamp_01', 'vintage_oil_lamp', 'fancy_picture_frame_01', 'hanging_picture_frame_02', 'potted_plant_04', 'planter_box_01', 'Ukulele_01', 'throw_pillows_01', 'television_02', 'clipboard', 'stationery_supplies', 'metal_tool_chest', 'bench_vice_01', 'wooden_picnic_table', 'WetFloorSign_01', 'CashRegister_01', 'dartboard', 'lifebuoy', 'metal_jug', 'planter_pot_clay', 'ceramic_vase_03', 'standing_picture_frame_02', 'carved_wooden_plate', 'round_wooden_table_01', 'vintage_binocular', 'concrete_cat_statue'] as const;
type ModelId = (typeof MODELS)[number];
const Q = Math.PI / 2;

export async function buildHomes(scene: THREE.Scene, boxes: Box[], ballistics: Ballistics, surfaces: SurfaceMaterials, progress: (k: number) => void = () => {}): Promise<Homes> {
  const protos = new Map<ModelId, Proto>();
  let done = 0;
  await Promise.all(MODELS.map(async (id) => { protos.set(id, await loadModel(id)); progress(++done / MODELS.length); }));

  // ───────── Материалы ─────────
  const noise = (g: CanvasRenderingContext2D, w: number, h: number, n: number, a: number) => { for (let i = 0; i < n; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * a})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); } };
  const paperMat = (base: string, pattern: number) => {
    const map = canvasTex(128, 256, (g, w, h) => {
      const age = g.createLinearGradient(0, 0, 0, h);
      age.addColorStop(0, '#27252134');
      age.addColorStop(.22, '#f2e7bd18');
      age.addColorStop(.64, '#83735100');
      age.addColorStop(1, '#363f3180');
      g.fillStyle = base; g.fillRect(0, 0, w, h);
      g.fillStyle = age; g.fillRect(0, 0, w, h);
      const ink = rng(114 + pattern);
      for (let x = 0; x < w; x += 32) {
        g.fillStyle = '#252a231a'; g.fillRect(x + 1, 0, 1.5, h);
        g.fillStyle = '#f0ead320'; g.fillRect(x + 3, 0, 1.5, h);
        for (let y = 15 + (x % 64) / 2; y < h; y += 31) {
          const r = 1.5 + pattern * .63;
          g.fillStyle = '#e3dcc849';
          g.beginPath(); g.ellipse(x + 17, y, r, 3.1, .65, 0, Math.PI * 2); g.fill();
          g.fillStyle = '#414c3e40';
          g.beginPath(); g.ellipse(x + 14, y + 4, r, 2.8, -.65, 0, Math.PI * 2); g.fill();
        }
      }
      for (let i = 0; i < 590; i++) {
        g.fillStyle = i % 3 ? '#49493420' : '#ece0bd26';
        g.fillRect(ink() * w, ink() * h, 1 + ink() * 2.2, 1 + ink() * 1.6);
      }
      g.fillStyle = '#363e32'; g.fillRect(0, h - 10, w, 10);
      g.fillStyle = '#797c61'; g.fillRect(0, h - 10, w, 2);
    }, [5, 1]);
    map.minFilter = THREE.LinearMipmapLinearFilter;
    return lambert({ map });
  };
  const outTex = paintedBlocks();
  const floorMat = surfaces.create('wood', plankFloor(), { shininess: 18, specular: 0x211915, vertexColors: true }, .035);
  const ceilMat = lambert({ color: 0x2a2a2e });
  const roofMat = lambert({ color: 0x6a3a30 });
  const plinthMat = lambert({ color: 0x77736c }), trimMat = lambert({ color: 0xece6d8 }), railMat = lambert({ color: 0x3a3e46 });
  const glassMat = new THREE.MeshPhongMaterial({ color: 0x42535f, specular: 0x7d8b91, shininess: 30, map: canvasTex(64, 96, (g, w, h) => {
    const tint = g.createLinearGradient(0, 0, w * .4, h);
    tint.addColorStop(0, '#becfd1'); tint.addColorStop(.48, '#87999a'); tint.addColorStop(.52, '#576b70'); tint.addColorStop(1, '#394950');
    g.fillStyle = tint; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(231,233,213,.27)'; g.fillRect(w * .13, 0, w * .042, h);
    g.fillStyle = 'rgba(33,42,45,.46)'; g.fillRect(w * .49, 0, w * .026, h);
  }) });
  const frameGeo = new THREE.BoxGeometry(1.5, 1.7, 0.1), glassGeo = new THREE.BoxGeometry(1.26, 1.46, 0.08), sillGeo = new THREE.BoxGeometry(1.7, 0.08, 0.22);
  const woodMat = lambert({ map: canvasTex(32, 32, (g, w, h) => {
    g.fillStyle = '#7a5a36'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#4a3520';
    for (let y = 0; y < h; y += 6) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    noise(g, w, h, 60, 0.2);
  }, [4, 2]), side: THREE.DoubleSide });
  const ghostMat = new THREE.MeshBasicMaterial({ color: 0x3c3f4a });
  const staticTex = canvasTex(32, 64, (g, w, h) => {
    for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) { const v = 40 + Math.floor(Math.random() * 150); g.fillStyle = `rgb(${v},${v},${v + 12})`; g.fillRect(x, y, 2, 2); }
  });
  const staticMat = new THREE.MeshBasicMaterial({ map: staticTex, transparent: true, opacity: 0.82, side: THREE.DoubleSide });
  const noteTex = canvasTex(16, 22, (g, w, h) => {
    g.fillStyle = '#e9dfc4'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#4a4f7a';
    for (let y = 3; y < h - 2; y += 3) g.fillRect(2, y, 6 + ((y * 7) % 7), 1);
  });
  const noteMat = new THREE.MeshBasicMaterial({ map: noteTex, side: THREE.DoubleSide, color: 0xc8c0aa });
  const windowMat = new THREE.MeshBasicMaterial({ map: canvasTex(16, 20, (g, w, h) => {
    g.fillStyle = '#d8d2c4'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#141a2c'; g.fillRect(2, 2, 5, 16); g.fillRect(9, 2, 5, 16);
    g.fillStyle = '#2a3350'; g.fillRect(2, 2, 5, 5); g.fillRect(9, 2, 5, 5);
  }), color: 0x9a9a9a });
  const brokenMat = new THREE.MeshBasicMaterial({ map: canvasTex(32, 40, (g, w, h) => {
    g.fillStyle = '#d8d2c4'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#141a2c'; g.fillRect(3, 3, 11, 34); g.fillRect(18, 3, 11, 34);
    g.fillStyle = '#05060a'; g.beginPath(); g.moveTo(5, 30); g.lineTo(8, 12); g.lineTo(12, 20); g.lineTo(13, 8); g.lineTo(14, 36); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(19, 6); g.lineTo(27, 10); g.lineTo(22, 18); g.lineTo(28, 26); g.lineTo(19, 24); g.closePath(); g.fill();
    g.strokeStyle = '#9fb4c8'; g.beginPath(); g.moveTo(8, 12); g.lineTo(4, 5); g.moveTo(12, 20); g.lineTo(6, 34); g.moveTo(22, 18); g.lineTo(28, 36); g.moveTo(27, 10); g.lineTo(29, 4); g.stroke();
  }), color: 0x9a9a9a });
  const boardedMat = new THREE.MeshBasicMaterial({ map: canvasTex(32, 40, (g, w, h) => {
    g.fillStyle = '#d8d2c4'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#0a0c12'; g.fillRect(3, 3, 26, 34);
    g.fillStyle = '#7a5a36'; g.save(); g.translate(16, 20); for (const [a, y] of [[0.12, -12], [-0.08, -2], [0.2, 9]]) { g.save(); g.rotate(a); g.fillRect(-17, y, 34, 6); g.restore(); } g.restore();
    g.fillStyle = '#2a2a2e'; for (const [x, y] of [[4, 9], [27, 10], [4, 19], [27, 18], [5, 31], [26, 28]]) g.fillRect(x, y, 1, 1);
  }), color: 0x9a9a9a });
  const shardMat = new THREE.MeshBasicMaterial({ color: 0xbfd6e4, transparent: true, opacity: 0.75, side: THREE.DoubleSide });
  const holeMat = lambert({ color: 0x07080c });
  const basic = (color: number) => new THREE.MeshBasicMaterial({ color });
  let seed = 77;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const bookCols = [0x8a3a30, 0x2f5a7a, 0x4a6a3a, 0xb89a4a, 0x5a3a6a, 0xc8c0a8, 0x3a3a44].map((c) => new THREE.Color(c));
  const booksMat = lambert({ vertexColors: true });
  const bookMats = [0x8a3a30, 0x2f5a7a, 0x4a6a3a, 0xb89a4a, 0x5a3a6a, 0xc8c0a8, 0x3a3a44].map((c) => lambert({ color: c }));
  const cupMats = [0xe8e4d8, 0x7aa0c0, 0xc86a4a].map((c) => lambert({ color: c }));

  const spots: Spot[] = [];
  const doors = new Map<HomeId, Vec2>();
  const gates = new Map<HomeId, { mesh: THREE.Mesh; box: Box; B: THREE.Group; lamp: THREE.PointLight; saved: Map<THREE.Mesh, THREE.Material | THREE.Material[]> }>();
  const itemMeshes = new Map<string, THREE.Object3D>();
  const interiors: { site: typeof SITE[HomeId]; root: THREE.Group; front: THREE.Box3; passage: THREE.Box3; first: THREE.Group; second: THREE.Group; windows: THREE.Group[] }[] = [];

  for (const def of HOMES) {
    const site = SITE[def.id];
    const s = site.s;
    const g = new THREE.Group();
    g.name = `Дом ${def.num}`;
    g.position.set(site.x, 0, site.z);
    g.rotation.y = s > 0 ? 0 : Math.PI;
    scene.add(g);
    const A = new THREE.Group(), B = new THREE.Group();
    A.name = 'Передняя комната'; B.name = 'Дальняя комната';
    const windows = Array.from({ length: 4 }, () => new THREE.Group());
    g.add(A, B, ...windows);
    const W = (x: number, z: number): Vec2 => ({ x: site.x + s * x, z: site.z + s * z });
    const opening = (x0: number, z0: number, x1: number, z1: number) => {
      const a = W(x0, z0), b = W(x1, z1);
      return new THREE.Box3(
        new THREE.Vector3(Math.min(a.x, b.x), -.06, Math.min(a.z, b.z)),
        new THREE.Vector3(Math.max(a.x, b.x), 2.27, Math.max(a.z, b.z)),
      );
    };
    interiors.push({ site, root: g, first: A, second: B, windows, front: opening(-.77, 4.57, .77, 5.15), passage: opening(1.33, -.76, 2.87, -.23) });
    const solid = (x0: number, z0: number, x1: number, z1: number): Box => {
      const a = W(x0, z0), b = W(x1, z1);
      const box = { minX: Math.min(a.x, b.x), maxX: Math.max(a.x, b.x), minZ: Math.min(a.z, b.z), maxZ: Math.max(a.z, b.z) };
      boxes.push(box);
      return box;
    };
    const inMat = paperMat(site.wall, def.num);
    const outMat = surfaces.create('plaster', outTex, { color: site.out, specular: 0x111616, shininess: 8 }, .037);
    const hh = hhFor(def.num);
    const wallParts = new Map<THREE.Material, THREE.BufferGeometry[]>([[outMat, []], [inMat, []]]);
    /** Стена: inside — номер грани коробки, которая смотрит в комнату (0 +x, 1 −x, 4 +z, 5 −z), −1 — перегородка. */
    const wall = (x0: number, z0: number, x1: number, z1: number, inside: number, y0 = 0, y1 = H, collide = true) => {
      const geo = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
      geo.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
      const faces = Array.from(geo.index!.array);
      if (inside < 0) wallParts.get(inMat)!.push(geo.toNonIndexed());
      else for (const [mat, index] of [
        [inMat, faces.slice(inside * 6, inside * 6 + 6)],
        [outMat, faces.filter((_, i) => Math.floor(i / 6) !== inside)],
      ] as const) {
        geo.setIndex(index);
        geo.clearGroups();
        wallParts.get(mat)!.push(geo.toNonIndexed());
      }
      geo.dispose();
      const b = collide ? solid(x0, z0, x1, z1) : null;
      if (b) b.maxY = inside < 0 ? y1 : hh;
    };
    wall(-5, -5, 5, -4.75, 4);
    wall(-5, -4.75, -4.75, 4.75, 0);
    wall(4.75, -4.75, 5, 4.75, 1);
    wall(-5, 4.75, -0.6, 5, 5);
    wall(0.6, 4.75, 5, 5, 5);
    wall(-0.6, 4.75, 0.6, 5, 5, 2.1, H, false);
    wall(-4.75, -0.6, 1.5, -0.4, -1);
    wall(2.7, -0.6, 4.75, -0.4, -1);
    wall(1.5, -0.6, 2.7, -0.4, -1, 2.1, H, false);
    for (const [mat, parts] of wallParts) {
      g.add(new THREE.Mesh(mergeGeometries(parts), mat));
      parts.forEach((part) => part.dispose());
    }
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(9.5, 9.5), ceilMat);
    ceil.rotation.x = Q; ceil.position.y = H;
    const upper = new THREE.Mesh(new THREE.BoxGeometry(10, hh - H, 10), outMat);
    upper.position.y = (hh + H) / 2 + 0.01;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(7.2, def.num % 2 ? 2.6 : 1.4, 4), roofMat);
    roof.position.y = hh + 0.9; roof.rotation.y = Math.PI / 4;
    g.add(ceil, upper, roof);
    // Ковры и лампы под потолком.
    const rugMat = lambert({ map: canvasTex(192, 128, (c, w, h) => {
      c.fillStyle = '#' + site.tint.toString(16).padStart(6, '0'); c.fillRect(0, 0, w, h);
      c.strokeStyle = '#24231fd9'; c.lineWidth = 5; c.strokeRect(9, 7, w - 18, h - 14);
      c.strokeStyle = '#e0d3ae86'; c.lineWidth = 1.5; c.strokeRect(15, 13, w - 30, h - 26);
      c.strokeStyle = '#25251e9e'; c.strokeRect(28, 24, w - 56, h - 48);
      c.fillStyle = '#ddd1b079';
      for (let x = 22; x < w - 13; x += 12) for (const y of [19, h - 19]) {
        c.beginPath(); c.moveTo(x, y - 4); c.lineTo(x + 5, y); c.lineTo(x, y + 4); c.lineTo(x - 5, y); c.fill();
      }
      c.strokeStyle = '#22291e9e'; c.lineWidth = 3;
      for (const x of [w * .3, w * .5, w * .7]) {
        c.beginPath(); c.moveTo(x, 38); c.lineTo(x + 18, h / 2); c.lineTo(x, h - 38); c.lineTo(x - 18, h / 2); c.closePath(); c.stroke();
      }
      c.fillStyle = '#eee2be24';
      for (let y = 0; y < h; y += 2) c.fillRect(0, y, w, 1);
    }) });
    const shadeMat = lambert({ color: 0x8a6a4a, side: THREE.DoubleSide });
    for (const [x, z, w, d] of [[0.3, 2.3, 3.2, 2.1], [-0.6, -1.5, 2.4, 1.4]]) {
      const rug = new THREE.Mesh(new THREE.PlaneGeometry(w, d), rugMat);
      rug.rotation.x = -Q; rug.position.set(x, FLOOR + 0.035, z);
      const cord = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.45, 0.02), ceilMat);
      cord.position.set(x, H - 0.22, z);
      const shade = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.24, 6, 1, true), shadeMat);
      shade.position.set(x, H - 0.5, z);
      g.add(rug, cord, shade);
    }
    // Снаружи: цоколь, карнизы, объёмные окна с подоконниками, балконы, крыльцо с козырьком, водосток, труба.
    // Всё это склеивается в несколько сеток на дом — иначе телефону пришлось бы рисовать сотни мелких деталей по отдельности.
    const bag = new Map<THREE.Material, THREE.BufferGeometry[]>();
    const M4 = new THREE.Matrix4(), E = new THREE.Euler(), P = new THREE.Vector3(), S1 = new THREE.Vector3(1, 1, 1), QT = new THREE.Quaternion();
    const piece = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, parent?: THREE.Matrix4, rx = 0) => {
      M4.compose(P.set(x, y, z), QT.setFromEuler(E.set(rx, 0, 0)), S1);
      if (parent) M4.premultiply(parent);
      const c = geo.clone().applyMatrix4(M4);
      (bag.get(m) ?? bag.set(m, []).get(m)!).push(c);
    };
    const ext = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, rx = 0) => piece(new THREE.BoxGeometry(w, h, d), m, x, y, z, undefined, rx);
    ext(10.16, 0.55, 0.1, plinthMat, 0, 0.275, -5.05); ext(0.1, 0.55, 10.16, plinthMat, -5.05, 0.275, 0); ext(0.1, 0.55, 10.16, plinthMat, 5.05, 0.275, 0);
    ext(4.3, 0.55, 0.1, plinthMat, -2.9, 0.275, 5.05); ext(4.3, 0.55, 0.1, plinthMat, 2.9, 0.275, 5.05);
    ext(10.3, 0.18, 10.3, trimMat, 0, H + 0.05, 0);
    ext(10.4, 0.22, 10.4, trimMat, 0, hh - 0.05, 0);
    const floors = Math.round((hh - H) / 3);
    const WM = new THREE.Matrix4();
    /** Окно на внешней стене: side 0 — фасад (+z), 1 — задняя, 2 — левая (−x), 3 — правая. */
    const window3 = (side: number, u: number, y: number, balcony = false) => {
      const ry = [0, Math.PI, -Q, Q][side];
      const pos = side === 0 ? [u, y, 5.06] : side === 1 ? [u, y, -5.06] : side === 2 ? [-5.06, y, u] : [5.06, y, u];
      WM.compose(new THREE.Vector3(pos[0], pos[1], pos[2]), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)), S1);
      const wm = WM.clone();
      piece(frameGeo, trimMat, 0, 0, 0, wm); piece(sillGeo, trimMat, 0, -0.82, 0.08, wm);
      const intact = rnd() >= 0.3;
      if (intact) {
        const pane = new THREE.Mesh(new THREE.PlaneGeometry(1.26, 1.46), glassMat);
        pane.position.set(0, 0, 0.09).applyMatrix4(wm); pane.rotation.y = ry;
        windows[side].add(pane); ballistics.register(pane);
      } else piece(glassGeo, holeMat, 0, 0, 0.05, wm);
      if (balcony) {
        piece(new THREE.BoxGeometry(2.2, 0.12, 1.0), plinthMat, 0, -0.95, 0.5, wm); piece(new THREE.BoxGeometry(2.2, 0.9, 0.06), railMat, 0, -0.45, 0.98, wm);
        piece(new THREE.BoxGeometry(0.06, 0.9, 1.0), railMat, -1.08, -0.45, 0.5, wm); piece(new THREE.BoxGeometry(0.06, 0.9, 1.0), railMat, 1.08, -0.45, 0.5, wm);
      }
    };
    window3(0, 3.0, 1.55); window3(0, -3.0, 1.55); window3(2, 2.4, 1.55); window3(2, -2.6, 1.55); window3(1, 2.2, 1.55); window3(1, -2.6, 1.55); window3(3, 2.4, 1.55); window3(3, -2.6, 1.55);
    for (let f = 0; f < floors; f++) for (let sd = 0; sd < 4; sd++) for (const u of [-3, 0, 3]) window3(sd, u, H + 1.6 + f * 3, sd === 0 && u === 0 && (f + def.num) % 2 === 0);
    ext(2.0, 0.16, 1.2, plinthMat, 0, 0.08, 5.6);
    ext(2.2, 0.1, 1.4, roofMat, 0, 2.45, 5.65, 0.12);
    for (const sx of [-0.95, 0.95]) ext(0.08, 2.4, 0.08, railMat, sx, 1.2, 6.2);
    ext(0.12, 2.2, 0.14, trimMat, -0.66, 1.1, 5.02); ext(0.12, 2.2, 0.14, trimMat, 0.66, 1.1, 5.02); ext(1.44, 0.12, 0.14, trimMat, 0, 2.2, 5.02);
    piece(new THREE.CylinderGeometry(0.07, 0.07, hh, 8), railMat, 4.85, hh / 2, 5.12);
    ext(0.9, 1.6, 0.9, plinthMat, -2.2, hh + 0.9, -1.5);
    bag.forEach((geos, m) => g.add(new THREE.Mesh(mergeGeometries(geos), m)));
    // Открытая дверь, номер дома, окна.
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(1.15, 2.05, 0.06), lambert({ color: site.tint }));
    leaf.position.set(-0.6 - 0.5, 1.03, 5.45); leaf.rotation.y = 0.9;
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.34), new THREE.MeshBasicMaterial({ color: 0xb8b8b8, map: canvasTex(32, 32, (c) => {
      c.fillStyle = '#1c2a4a'; c.fillRect(0, 0, 32, 32); c.fillStyle = '#fff'; c.font = '700 24px sans-serif'; c.textAlign = 'center'; c.fillText(String(def.num), 16, 25);
    }) }));
    plate.position.set(1.1, 1.9, 5.02);
    g.add(leaf, plate);
    const shards: number[] = [];
    const win = (x: number, z: number, ry: number, room: THREE.Group) => {
      const k = rnd();
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.4), k < 0.4 ? windowMat : k < 0.8 ? brokenMat : boardedMat);
      m.position.set(x, 1.55, z); m.rotation.y = ry; room.add(m);
      if (k < 0.4) ballistics.register(m);
      if (k < 0.4 || k >= 0.8) return;
      // Осколки на полу под разбитым окном.
      const nx = Math.sin(ry), nz = Math.cos(ry);
      for (let i = 0; i < 16; i++) {
        const d = 0.25 + rnd() * 1.3, side = (rnd() - 0.5) * 1.6, px = x + nx * d - nz * side, pz = z + nz * d + nx * side, a = rnd() * 6.3, sz = 0.05 + rnd() * 0.12;
        for (let v = 0; v < 3; v++) shards.push(px + Math.cos(a + v * 2.1) * sz * (v === 1 ? 1.6 : 1), FLOOR + 0.045, pz + Math.sin(a + v * 2.1) * sz);
      }
    };
    win(-4.74, 2.4, Q, A); win(3.0, 4.74, Math.PI, A); win(-2.2, -4.74, 0, B);
    if (shards.length) { const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(shards, 3)); g.add(new THREE.Mesh(sg, shardMat)); }
    doors.set(def.id, W(0, 6.4));

    // ───────── Мебель и вещи ─────────
    const shelfLevels = (id: ModelId, expected: number[]) => {
      const levels = shelfSurfaces(protos.get(id)!.root);
      return expected.map((near) => levels.reduce((best, y) => Math.abs(y - near) < Math.abs(best - near) ? y : best, levels[0] ?? 0));
    };
    /** Книги на полках, посуда на столах: мебель не стоит пустой. */
    const clutter = (obj: THREE.Object3D, id: ModelId) => {
      const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.z = rz; obj.add(m); };
      const shelf = (w: number, ys: number[]) => {
        const geos: THREE.BufferGeometry[] = [];
        for (const y of ys) {
          let x = -w / 2 + rnd() * 0.1;
          while (x < w / 2 - 0.06) {
            if (rnd() < 0.18) { x += 0.06 + rnd() * 0.12; continue; }
            const t = 0.025 + rnd() * 0.03, h = 0.17 + rnd() * 0.09;
            const geo = new THREE.BoxGeometry(t, h, 0.14);
            if (rnd() < 0.1) geo.rotateZ(0.25);
            geo.translate(x + t / 2, y + h / 2, 0);
            const c = bookCols[Math.floor(rnd() * bookCols.length)], n = geo.attributes.position.count, col = new Float32Array(n * 3);
            for (let k = 0; k < n; k++) { col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b; }
            geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
            geos.push(geo);
            x += t + 0.004;
          }
        }
        if (geos.length) obj.add(new THREE.Mesh(mergeGeometries(geos), booksMat));
      };
      if (id === 'Shelf_01') shelf(Math.min(.86, protos.get(id)!.size.x * .69), shelfLevels(id, [.07, .48, .88, 1.28, 1.68]));
      else if (id === 'painted_wooden_shelves') shelf(Math.min(.4, protos.get(id)!.size.x * .75), shelfLevels(id, [.06, .42, .78]));
      else if (id === 'wooden_table_02' || id === 'dining_table' || id === 'painted_wooden_table') {
        const p = protos.get(id)!;
        const top = p.size.y + 0.005, w = p.size.x * 0.4, d = p.size.z * 0.3;
        for (let i = 0; i < 3; i++) {
          const x = (rnd() - 0.5) * 2 * w, z = (rnd() - 0.5) * 2 * d;
          if (rnd() < 0.5) add(new THREE.CylinderGeometry(0.035, 0.03, 0.08, 7), cupMats[Math.floor(rnd() * cupMats.length)], x, top + 0.04, z);
          else if (rnd() < 0.6) add(new THREE.CylinderGeometry(0.1, 0.07, 0.015, 9), cupMats[0], x, top + 0.008, z);
          else add(new THREE.BoxGeometry(0.16, 0.03, 0.22), bookMats[Math.floor(rnd() * bookMats.length)], x, top + 0.015, z);
        }
      } else if (id === 'painted_wooden_nightstand' || id === 'SchoolDesk_01') add(new THREE.CylinderGeometry(0.035, 0.03, 0.08, 7), cupMats[1], 0.1, protos.get(id)!.size.y * (id === 'SchoolDesk_01' ? 0.86 : 1) + 0.04, 0.05);
    };
    const loot = (kind: LootKind, name: string, room: Room, x: number, z: number, y: number) => {
      const m = lootMesh(kind);
      const group = room === 'A' ? A : B;
      const p = W(x, z);
      m.position.set(x, FLOOR, z);
      restOn(m, y > 0 ? supportAt(group, p.x, p.z, FLOOR + y, FLOOR + .02) : FLOOR + .02);
      group.add(m);
      spots.push({ id: `loot:${def.id}:${spots.length}`, kind: 'loot', home: def.id, room, at: W(x, z), title: name, text: '', mesh: m, loot: kind });
    };
    const put = (room: THREE.Group, id: ModelId, x: number, z: number, rot = 0, o: { y?: number; s?: number; solid?: boolean; rx?: number; rz?: number } = {}) => {
      const p = protos.get(id)!;
      const k = o.s ?? 1;
      const obj = p.root.clone();
      obj.scale.setScalar(k);
      obj.position.set(x, FLOOR + (o.y ?? 0), z);
      obj.rotation.set(o.rx ?? 0, rot, o.rz ?? 0);
      const mounted = /^(?:wall_clock|hanging_|hanging_picture|fancy_picture|dartboard|lifebuoy|life_jacket|brass_pan)/.test(id);
      if (!mounted) {
        const p = W(x, z);
        restOn(obj, o.y ? supportAt(room, p.x, p.z, FLOOR + o.y, FLOOR + .02) : FLOOR + .02);
      } else if (id === 'hanging_industrial_lamp') {
        const top = new THREE.Box3().setFromObject(obj).max.y;
        if (top < H) {
          const wire = new THREE.Mesh(new THREE.BoxGeometry(.027, H - top, .027), lambert({ color: 0x38352d }));
          wire.position.set(x, (H + top) / 2, z);
          room.add(wire);
        }
      }
      room.add(obj);
      clutter(obj, id);
      if (o.solid ?? (!o.y && p.size.y * k > 0.45)) {
        const turned = Math.abs(Math.sin(rot)) > 0.7;
        const w = (turned ? p.size.z : p.size.x) * k / 2 - 0.04, d = (turned ? p.size.x : p.size.z) * k / 2 - 0.04;
        solid(x - w, z - d, x + w, z + d);
      }
      return obj;
    };
    /** Поставить вещь на мебель: высота — по модели-опоре. */
    const on = (room: THREE.Group, base: ModelId, id: ModelId, x: number, z: number, rot = 0, k = 1, baseK = 1) => put(room, id, x, z, rot, { y: protos.get(base)!.size.y * baseK + 0.005, s: k, solid: false });
    const prim = (room: THREE.Group, geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, FLOOR + y, z); room.add(m); return m; };
    const note = (id: string, x: number, z: number, y: number, wallRot?: number) => {
      const n = def.notes.find((v) => v.id === id)!;
      const photoTex = n.photo ? new THREE.CanvasTexture(photoCanvas(n.photo)) : null;
      if (photoTex) photoTex.colorSpace = THREE.SRGBColorSpace;
      const m = photoTex ? new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.32), new THREE.MeshBasicMaterial({ map: photoTex, side: THREE.DoubleSide, color: 0xb8b0a0 })) : new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.32), noteMat);
      m.position.set(x, FLOOR + y, z);
      if (wallRot === undefined) m.rotation.set(-Q, 0, 0.3); else m.rotation.y = wallRot;
      (n.room === 'A' ? A : B).add(m);
      spots.push({ id, kind: 'note', home: def.id, room: n.room, at: W(x, z), title: n.title, text: n.text, mesh: m, photo: n.photo });
    };
    const item = (id: string, mesh: THREE.Object3D, x: number, z: number) => {
      const it = ITEMS.find((v) => v.id === id)!;
      itemMeshes.set(id, mesh);
      spots.push({ id, kind: 'item', home: def.id, room: it.room, at: W(x, z), title: it.name, text: it.text, mesh });
    };
    const bowl = (room: THREE.Group, x: number, z: number, y = 0.02, color = 0x9aa3ad) => prim(room, new THREE.CylinderGeometry(0.13, 0.09, 0.07, 8), basic(color), x, y + 0.035, z);

    if (def.id === 'nina') {
      put(A, 'sofa_02', -4.2, 1.2, Q);
      put(A, 'wooden_table_02', 4.2, 2.6, -Q);
      put(A, 'painted_wooden_chair_01', 3.4, 2.6, Q);
      put(A, 'ceramic_vase_01', 4.3, 3.0, 0, { y: 0.8 });
      put(A, 'Shelf_01', -2.6, -0.2, 0);
      put(A, 'wall_clock', 0, -0.37, 0, { y: 1.9 });
      put(A, 'standing_chalkboard_01', -3.5, 3.7, 2.4);
      put(A, 'hanging_picture_frame_01', 4.72, 0.6, -Q, { y: 1.3 });
      put(A, 'ArmChair_01', 2.1, 3.9, Math.PI);
      put(A, 'CoffeeTable_01', -2.9, 1.2, Q);
      on(A, 'CoffeeTable_01', 'jug_01', -2.9, 0.9, 1);
      on(A, 'CoffeeTable_01', 'carved_wooden_plate', -2.9, 1.5);
      put(A, 'vintage_grandfather_clock_01', -1.2, -0.02, 0);
      put(A, 'wooden_bookshelf_worn', 3.9, -0.08, 0);
      put(A, 'throw_pillows_01', -4.2, 1.2, Q, { y: 0.42, s: 0.8, solid: false });
      put(A, 'Ukulele_01', 4.55, 4.3, 0.4, { rx: -0.25, solid: false });
      put(A, 'side_table_01', -4.35, 3.0, Q);
      on(A, 'side_table_01', 'vintage_oil_lamp', -4.35, 3.0, 0, 0.6);
      on(A, 'wooden_table_02', 'pot_enamel_01', 4.2, 2.2, 2);
      on(A, 'wooden_table_02', 'potted_plant_04', 4.4, 3.2, 0, 1.4);
      put(A, 'fancy_picture_frame_01', -4.72, 0.6, Q, { y: 1.5 });
      put(A, 'hanging_picture_frame_02', 1.9, 4.72, Math.PI, { y: 1.6 });
      put(A, 'Ottoman_01', 1.0, 2.6, 0.3);
      note('p-nina', -2.0, 4.72, 1.5, Math.PI);
      note('n-diary', -3.1, -2.15, 0.78);
      note('n-sept', -3.25, 3.42, 1.05, 2.4 - Math.PI);
      note('n-nov', 4.15, 2.3, 0.82);
      note('n-zoya', 1.2, 4.72, 1.4, Math.PI);
      item('bowl', bowl(A, -2.6, 2.2), -2.6, 2.2);
      loot('food', 'печенье «Юбилейное»', 'A', 4.0, 2.9, 0.82);
      loot('water', 'графин с водой', 'B', -3.2, -2.5, 0.78);
      // Музыкальная комната.
      const piano = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.15, 0.55), lambert({ color: 0x1c1410 }));
      body.position.y = 0.575;
      const keys = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.06, 0.24), lambert({ map: canvasTex(32, 4, (c) => { c.fillStyle = '#e8e2d0'; c.fillRect(0, 0, 32, 4); c.fillStyle = '#111'; for (let x = 1; x < 32; x += 2) if (x % 14 !== 5 && x % 14 !== 13) c.fillRect(x, 0, 1, 2); }) }));
      keys.position.set(0, 0.72, 0.38);
      piano.add(body, keys);
      piano.position.set(0, FLOOR, -4.4);
      B.add(piano);
      solid(-0.75, -4.7, 0.75, -3.9);
      put(B, 'painted_wooden_stool', 0, -3.5);
      put(B, 'SchoolDesk_01', -3.2, -2.6, Q);
      put(B, 'vintage_day_bed', 4.25, -2.7, -Q);
      put(B, 'hanging_picture_frame_01', 2.4, -4.72, 0, { y: 1.3 });
      put(B, 'painted_wooden_shelves', -4.5, -4.3, Q);
      put(B, 'wooden_display_shelves_01', -2.3, -4.5, 0);
      put(B, 'Rockingchair_01', 2.4, -1.7, -0.7);
      put(B, 'ClassicNightstand_01', 4.4, -4.3, -Q);
      on(B, 'ClassicNightstand_01', 'alarm_clock_01', 4.4, -4.3, -Q);
      put(B, 'hanging_picture_frame_02', -4.72, -2.4, Q, { y: 1.6 });
      put(B, 'ceramic_vase_03', 0.55, -4.5, 0, { y: 1.15, solid: false });
      put(B, 'stationery_supplies', -3.2, -2.4, 1, { y: 0.76, solid: false });
      put(B, 'clipboard', -3.25, -2.9, 0.4, { y: 0.76, rx: -Q, solid: false });
      put(B, 'throw_pillows_01', 4.25, -2.7, -Q, { y: 0.5, s: 0.8, solid: false });
      put(B, 'planter_pot_clay', -4.4, -1.0);
      note('n-last', -0.45, -4.4, 1.17);
    } else if (def.id === 'zoya') {
      put(A, 'dining_table', -3.6, 2.0, Q);
      put(A, 'plastic_monobloc_chair_01', -2.4, 2.0, -Q);
      put(A, 'painted_wooden_stool', -3.6, 0.1);
      put(A, 'painted_wooden_cabinet', 4.35, 1.8, -Q);
      put(A, 'painted_wooden_nightstand', 4.35, 3.6, -Q);
      put(A, 'Television_01', 4.3, 3.6, -Q, { y: 0.66 });
      put(A, 'trashbag', 3.9, -0.1 + 0.2);
      for (let i = 0; i < 5; i++) put(A, 'russian_food_cans_01', -3.9 + (i % 3) * 0.16, 2.6 + Math.floor(i / 3) * 0.16, i, { y: 0.88, s: 2.2 });
      // Четыре миски у порога — по числу кошек; своей нет только у Мурки.
      [0x7a8a6a, 0x8a6a5a, 0x6a7a8a].forEach((c, i) => bowl(A, -1.6 - i * 0.45, 4.3, 0.02, c));
      put(A, 'wall_clock', -1.5, -0.37, 0, { y: 1.9 });
      put(A, 'electric_stove', -0.3, -0.08, 0);
      on(A, 'electric_stove', 'pot_enamel_01', -0.3, -0.1, 0.5);
      put(A, 'wooden_display_shelves_01', 0.8, -0.2, 0);
      on(A, 'dining_table', 'vintage_electric_kettle', -3.8, 1.4, 1);
      on(A, 'dining_table', 'wooden_cutting_board', -3.5, 2.3, 0.3);
      on(A, 'dining_table', 'croissant', -3.5, 2.3, 1);
      on(A, 'dining_table', 'jug_01', -3.9, 2.1, 2);
      put(A, 'brass_pan_01', -2.2, -0.36, 0, { y: 1.5, solid: false });
      put(A, 'ceramic_pot', -4.3, 4.2, 0);
      put(A, 'concrete_cat_statue', -0.9, 4.35, 2.6, { solid: false });
      put(A, 'GreenChair_01', 2.4, 3.6, -2.2);
      put(A, 'small_wooden_table_01', 2.9, 4.3, 0);
      on(A, 'small_wooden_table_01', 'potted_plant_04', 2.9, 4.3, 0, 1.4);
      put(A, 'long_life_food', 0.8, -0.2, 0, { y: 0.8, s: 0.7, solid: false });
      put(A, 'fancy_picture_frame_01', -4.72, 3.9, Q, { y: 1.55 });
      note('p-zoya', -4.72, 0.9, 1.5, Q);
      note('z-cal', -3.3, -0.37, 1.5, 0);
      note('z-book', -3.5, 1.6, 0.9);
      loot('food', 'килька в томате', 'A', -3.3, 2.9, 0.9);
      loot('water', 'бидон с водой', 'A', 3.6, 0.6, 0);
      loot('food', 'банка варенья', 'B', -1.4, -4.25, 0.5);
      note('z-list', 3.98, 1.5, 1.25, -Q);
      note('z-gena', 3.98, 2.1, 0.95, -Q);
      put(B, 'vintage_day_bed', -4.25, -2.6, Q);
      put(B, 'painted_wooden_nightstand', -4.35, -1.2, Q);
      put(B, 'standing_picture_frame_01', -4.35, -1.1, Q, { y: 0.66 });
      put(B, 'painted_wooden_cabinet_02', 3.6, -4.35, 0, { s: 0.9 });
      put(B, 'painted_wooden_shelves', 0, -4.5, 0);
      put(B, 'painted_wooden_chair_01', -1.4, -4.3, 0);
      put(B, 'Ottoman_01', -2.7, -2.6, 0);
      put(B, 'ClassicNightstand_01', -4.4, -4.1, Q);
      on(B, 'ClassicNightstand_01', 'vintage_oil_lamp', -4.4, -4.1, 0, 0.6);
      put(B, 'ArmChair_01', 2.0, -1.5, -2.4);
      put(B, 'fancy_picture_frame_01', 1.6, -4.72, 0, { y: 1.6 });
      put(B, 'throw_pillows_01', -4.25, -2.6, Q, { y: 0.5, s: 0.8, solid: false });
      put(B, 'metal_jug', 4.4, -1.0);
      put(B, 'standing_picture_frame_02', 0.15, -4.5, 0, { y: 0.78, solid: false });
      put(B, 'side_table_01', 4.3, -2.4, -Q);
      on(B, 'side_table_01', 'alarm_clock_01', 4.3, -2.4, -Q);
      note('z-last', -4.3, -1.4, 0.68);
      const tin = prim(B, new THREE.CylinderGeometry(0.09, 0.09, 0.16, 8), basic(0xb04a3a), 0, 1.13 + 0.08, -4.5);
      item('key', tin, 0, -4.2);
    } else if (def.id === 'gena') {
      put(A, 'sofa_02', -4.2, 2.0, Q);
      put(A, 'painted_wooden_table', 3.2, 3.4, 0);
      put(A, 'painted_wooden_chair_01', 2.4, 2.5, Math.PI);
      put(A, 'painted_wooden_chair_01', 3.8, 2.5, Math.PI);
      put(A, 'wooden_table_02', 4.3, 0.5, -Q);
      put(A, 'Television_01', 4.3, 0.5, -Q, { y: 0.8 });
      put(A, 'Shelf_01', -2.4, -0.2, 0);
      put(A, 'wooden_crate_02', -4.2, 4.1, Q, { s: 0.7 });
      put(A, 'hanging_picture_frame_01', -4.72, 2.0, Q, { y: 1.5 });
      put(A, 'CoffeeTable_01', -2.9, 2.0, Q);
      on(A, 'CoffeeTable_01', 'boombox', -2.9, 2.0, Q);
      put(A, 'worn_metal_rack', 0.3, -0.08, 0);
      put(A, 'lifebuoy', -4.7, 3.7, Q, { y: 1.3 });
      put(A, 'dartboard', -1.0, -0.37, 0, { y: 1.6 });
      on(A, 'painted_wooden_table', 'brass_pot_02', 3.4, 3.2);
      on(A, 'painted_wooden_table', 'long_life_food', 2.6, 3.6, 0.4, 0.7);
      put(A, 'Rockingchair_01', 0.8, 2.4, 2.2);
      put(A, 'planter_pot_clay', 4.4, 4.4);
      put(A, 'throw_pillows_01', -4.2, 2.0, Q, { y: 0.42, s: 0.8, solid: false });
      put(A, 'hanging_picture_frame_02', 3.2, 4.72, Math.PI, { y: 1.7 });
      note('p-gena', -2.4, 4.72, 1.5, Math.PI);
      note('g-river', 4.2, -1.15, 0.82);
      note('g-bills', -4.2, 4.1, 0.36);
      loot('food', 'тушёнка', 'A', 3.9, 3.6, 0.98);
      loot('water', 'канистра воды', 'B', -4.3, -2.2, 0);
      note('g-luda', 2.9, 3.3, 0.98);
      note('g-song', -4.1, 1.6, 0.5);
      // Мастерская: лодка занимает почти всю комнату.
      const boat = new THREE.Group();
      const plank = (w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, ry = 0) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), woodMat); m.position.set(x, y, z); m.rotation.set(rx, ry, 0); boat.add(m); };
      plank(4.2, 0.08, 1.05, 0, 0, 0);
      for (const k of [-1, 1]) {
        plank(4.2, 0.6, 0.06, 0, 0.27, k * 0.72, k * 0.45);
        plank(1.35, 0.6, 0.06, 2.62, 0.27, k * 0.42, k * 0.45, -k * 0.62);
      }
      plank(0.06, 0.55, 1.6, -2.1, 0.27, 0);
      for (const x of [-1.4, -0.4, 0.6, 1.6]) plank(0.07, 0.07, 1.75, x, 0.5, 0);
      boat.position.set(-1.2, FLOOR + 0.44, -3.0);
      B.add(boat);
      put(B, 'wooden_crate_02', -2.6, -3.0, 0, { s: 0.8, solid: false });
      put(B, 'wooden_crate_02', 0.4, -3.0, 0, { s: 0.8, solid: false });
      solid(-3.5, -3.95, 1.5, -2.05);
      put(B, 'barrel_03', -4.3, -1.2);
      put(B, 'old_tyre', -4.5, -4.2, 0.4, { y: 0, rx: 0, solid: false });
      put(B, 'wooden_table_02', 4.3, -1.6, -Q);
      put(B, 'handsaw_wood', 4.3, -1.3, 0.5, { y: 0.84, rz: Q });
      put(B, 'cross_pein_hammer', 4.2, -1.9, 1, { y: 0.82, rx: Q });
      put(B, 'life_jacket', 3.0, -4.66, 0, { y: 0.9 });
      put(B, 'life_jacket', 3.9, -4.66, 0, { y: 0.9 });
      put(B, 'painted_wooden_stool', 2.6, -3.4);
      put(B, 'metal_tool_chest', 3.5, -3.7, 0.2);
      loot('parts', 'детали из ящика с инструментами', 'B', 3.5, -3.7, 0.44);
      loot('parts', 'латунные шурупы', 'B', -4.45, -3.2, 0.95);
      spots.push({ id: 'bench:gena', kind: 'bench', home: 'gena', room: 'B', at: W(3.75, -2.2), title: 'Верстак', text: '', mesh: null });
      on(B, 'wooden_table_02', 'bench_vice_01', 4.35, -2.0, -Q);
      put(B, 'steel_frame_shelves_01', -4.45, -3.2, Q);
      put(B, 'hanging_industrial_lamp', -1.0, -3.0, 0, { y: 1.5, solid: false });
      put(B, 'metal_jug', 2.2, -4.4);
      put(B, 'WetFloorSign_01', 1.9, -1.2, 0.5, { solid: false });
      note('g-reply', 0.2, -2.12, 0.8, 0);
      note('g-vests', 3.45, -4.7, 1.2, 0);
      const bino = new THREE.Group();
      for (const dx of [-0.045, 0.045]) { const t = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.16, 8), basic(0x2a2c30)); t.rotation.x = Q; t.position.x = dx; bino.add(t); }
      bino.position.set(4.25, FLOOR + 0.86, -1.6);
      B.add(bino);
      item('bino', bino, 4.0, -1.6);
    } else {
      put(A, 'SchoolDesk_01', -4.2, 3.4, Q);
      put(A, 'cassette_player', -4.3, 3.5, 0.4, { y: 0.78, s: 1.6 });
      put(A, 'painted_wooden_shelves', -4.5, 1.2, Q);
      put(A, 'rubber_duck_toy', -4.5, 1.2, Q, { y: 1.13, s: 0.6 });
      put(A, 'football', -1.6, 3.9, 1);
      put(A, 'vintage_day_bed', 4.25, 1.8, -Q);
      put(A, 'painted_wooden_bench', -2.4, -0.1, 0);
      put(A, 'hanging_picture_frame_01', -0.4, -0.38, 0, { y: 1.4 });
      put(A, 'small_wooden_table_01', 0.3, -0.1, 0);
      loot('parts', 'детали от конструктора', 'A', 1.6, 2.8, 0.63);
      on(A, 'small_wooden_table_01', 'television_02', 0.3, -0.1, 0);
      put(A, 'painted_wooden_chair_02', -3.4, 3.4, -Q);
      put(A, 'side_table_01', 4.35, 3.5, -Q);
      on(A, 'side_table_01', 'alarm_clock_01', 4.35, 3.5, -Q);
      put(A, 'Ottoman_01', 1.6, 2.8, 0.5);
      put(A, 'throw_pillows_01', 4.25, 1.8, -Q, { y: 0.5, s: 0.8, solid: false });
      put(A, 'stationery_supplies', -4.3, 3.0, 0.6, { y: 0.76, solid: false });
      put(A, 'dartboard', 4.72, 0.2, -Q, { y: 1.6 });
      put(A, 'boombox', -4.5, 1.2, Q, { y: 0.78, s: 0.6, solid: false });
      put(A, 'wooden_display_shelves_01', -4.55, -0.1 + 0.6, Q);
      note('p-tema', 4.72, 2.6, 1.6, -Q);
      note('t-lost', -4.2, 3.78, 0.8);
      note('t-spy', -4.15, 3.1, 0.8);
      loot('food', 'сухарики', 'A', 3.3, 1.2, 0.02);
      loot('water', 'банка компота', 'B', -4.0, -4.3, 1.2);
      note('t-mom', -2.4, 0.0, 0.5);
      note('t-marks', 1.42, -0.37, 1.3, 0);
      const cuts = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.9), new THREE.MeshBasicMaterial({ map: canvasTex(4, 36, (c) => { c.clearRect(0, 0, 4, 36); c.fillStyle = '#d8d0b8'; for (const y of [0, 22, 27, 32]) c.fillRect(0, y, 4, 1); }), transparent: true, alphaTest: 0.5 }));
      cuts.position.set(1.42, FLOOR + 1.36, -0.385);
      A.add(cuts);
      // Кухня с тремя тарелками.
      put(B, 'dining_table', 0, -3.0, 0);
      put(B, 'painted_wooden_chair_01', -0.6, -1.95, Math.PI);
      put(B, 'painted_wooden_chair_01', 0.6, -1.95, Math.PI);
      put(B, 'plastic_monobloc_chair_01', 0, -4.1, 0);
      for (const [x, z] of [[-0.6, -2.65], [0.6, -2.65], [0, -3.4]]) prim(B, new THREE.CylinderGeometry(0.13, 0.09, 0.02, 10), basic(0xd8d4c8), x, 0.89, z);
      put(B, 'painted_wooden_cabinet', -4.0, -4.35, 0);
      put(B, 'wall_clock', 2.4, -4.72, 0, { y: 1.9 });
      put(B, 'Shelf_01', 4.6, -2.6, -Q);
      put(B, 'electric_stove', -2.7, -4.42, 0);
      on(B, 'electric_stove', 'brass_pot_02', -2.7, -4.45);
      put(B, 'ClassicNightstand_01', -1.9, -4.5, 0);
      on(B, 'ClassicNightstand_01', 'vintage_microwave', -1.9, -4.5, 0, 0.5);
      on(B, 'dining_table', 'jug_01', 0.2, -3.0);
      on(B, 'dining_table', 'wooden_cutting_board', -0.75, -3.25, 0.4);
      on(B, 'dining_table', 'croissant', -0.75, -3.25, 1);
      put(B, 'ceramic_pot', 4.3, -4.3);
      put(B, 'long_life_food', 4.55, -2.6, -Q, { y: 0.9, s: 0.7, solid: false });
      put(B, 'fancy_picture_frame_01', -4.72, -2.4, Q, { y: 1.6 });
      put(B, 'potted_plant_04', -4.0, -4.3, 0, { y: 1.57, s: 1.4, solid: false });
      note('t-essay', -0.1, -2.85, 0.9);
      note('t-x', -4.0, -3.95, 1.58 - 0.38);
      const metro = prim(B, new THREE.ConeGeometry(0.1, 0.26, 4), basic(0x8a5a2a), 0.75, 0.88 + 0.13, -3.2);
      item('metro', metro, 0.75, -3.2);
    }

    put(g, 'planter_pot_clay', 1.5, 5.45, def.num, { solid: false });
    put(g, 'planter_box_01', 3.0, 5.35, 0, { solid: false });
    if (def.num % 2) put(g, 'planter_box_01', -3.2, 5.35, 0, { solid: false });
    const contact: Box[] = [{ minX: -4.75, maxX: 1.5, minZ: -.6, maxZ: -.4 }, { minX: 2.7, maxX: 4.75, minZ: -.6, maxZ: -.4 }];
    const bounds = new THREE.Box3();
    for (const prop of [...A.children, ...B.children]) {
      if (!prop.userData.propSize || prop.position.y > .16) continue;
      bounds.setFromObject(prop);
      const x0 = (bounds.min.x - site.x) * s, x1 = (bounds.max.x - site.x) * s;
      const z0 = (bounds.min.z - site.z) * s, z1 = (bounds.max.z - site.z) * s;
      contact.push({ minX: Math.min(x0, x1), maxX: Math.max(x0, x1), minZ: Math.min(z0, z1), maxZ: Math.max(z0, z1) });
    }
    const floor = new THREE.Mesh(roomFloor(9.5, 9.5, contact, [
      { x: .45, z: 3.37, width: 1.4, depth: 1.7, tint: [.10, .15, .22] },
      { x: -.6, z: -2.65, width: 2.6, depth: 1.9, tint: [.16, .09, .034] },
    ]), floorMat);
    floor.rotation.x = -Q; floor.position.y = FLOOR + .02;
    A.add(floor);
    const BED: Record<HomeId, [number, number]> = { nina: [3.4, -2.7], zoya: [-3.4, -2.6], gena: [-3.4, 2.0], tema: [3.4, 1.8] };
    spots.push({ id: `bed:${def.id}`, kind: 'bed', home: def.id, room: 'A', at: W(...BED[def.id]), title: 'Переждать ночь', text: '', mesh: null });
    // Стёртая комната: серые силуэты и помехи в дверном проёме.
    const saved = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
    B.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { saved.set(m, m.material); m.material = ghostMat; } });
    spots.filter((v) => v.home === def.id && v.room === 'B' && v.mesh).forEach((v) => { v.mesh!.visible = false; });
    const gate = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 2.1), staticMat);
    gate.position.set(2.1, 1.05, -0.5);
    g.add(gate);
    const lamp = new THREE.PointLight(0xffb060, 0, 10, 1.2);
    lamp.position.set(0, 2.3, -2.7);
    lamp.visible = false;
    g.add(lamp);
    gates.set(def.id, { mesh: gate, box: solid(1.5, -0.6, 2.7, -0.4), B, lamp, saved });
    spots.push({ id: `gate:${def.id}`, kind: 'gate', home: def.id, room: 'A', at: W(2.1, -0.2), title: 'Стёртая комната', text: '', mesh: null });
    freezeTransforms(g);
  }

  // Двор между домами.
  const yard = (id: ModelId, x: number, z: number, rot = 0, isSolid = true) => {
    const p = protos.get(id)!;
    const o = p.root.clone();
    o.position.set(x, FLOOR, z); o.rotation.y = rot;
    scene.add(o);
    if (isSolid) { const t = Math.abs(Math.sin(rot)) > 0.7; const w = (t ? p.size.z : p.size.x) / 2, d = (t ? p.size.x : p.size.z) / 2; boxes.push({ minX: x - w, maxX: x + w, minZ: z - d, maxZ: z + d }); }
  };
  yard('painted_wooden_bench', 0, -2.3, 0);
  yard('painted_wooden_bench', -2.3, 0.4, Q);
  yard('barrel_03', 2.3, 2.3);
  yard('trashbag', 2.2, -2.2, 1, false);
  yard('trashbag', 1.6, -2.5, 2, false);
  yard('old_tyre', -2.2, 2.4, 0.3, false);
  yard('plastic_monobloc_chair_01', 1.2, 1.0, 2.2);
  yard('wooden_crate_02', -1.9, -2.4, 0.2, false);
  yard('planter_box_01', 2.5, -0.4, Q, false);
  const yp = lootMesh('parts'); yp.position.set(-1.9, FLOOR, -2.4);
  restOn(yp, FLOOR + protos.get('wooden_crate_02')!.size.y);
  scene.add(yp);
  spots.push({ id: 'loot:yard-parts', kind: 'loot', room: 'A', at: { x: -1.9, z: -2.4 }, title: 'гайки и болты', text: '', mesh: yp, loot: 'parts' });
  yard('WetFloorSign_01', -0.6, -0.9, 0.7, false);
  yard('metal_jug', -2.4, -1.4, 0, false);
  const stump = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 0.5, 8), lambert({ color: 0x6a4a30 }));
  stump.position.set(0.4, FLOOR + 0.25, 2.7);
  scene.add(stump);
  boxes.push({ minX: 0.1, maxX: 0.7, minZ: 2.4, maxZ: 3.0 });
  const axe = lootMesh('axe');
  axe.position.set(0.4, FLOOR + 0.42, 2.7);
  scene.add(axe);
  spots.push({ id: 'loot:axe', kind: 'loot', room: 'A', at: { x: 0.4, z: 2.7 }, title: LOOT_NAME.axe, text: '', mesh: axe, loot: 'axe' });

  return {
    spots,
    door: (home) => doors.get(home)!,
    peekView(home) {
      const { x, z, s } = SITE[home];
      return { from: { x: x + s * 2.1, z: z + s * .14 }, to: { x: x + s * 1.51, z: z - s * 3.26 } };
    },
    reveal(home) {
      const gt = gates.get(home)!;
      if (!gt.mesh.parent) return;
      gt.mesh.parent.remove(gt.mesh);
      const i = boxes.indexOf(gt.box);
      if (i >= 0) boxes.splice(i, 1);
      gt.saved.forEach((mat, mesh) => { mesh.material = mat; });
      gt.lamp.intensity = 9;
      spots.filter((v) => v.home === home && v.room === 'B' && v.mesh).forEach((v) => { v.mesh!.visible = true; });
    },
    hideItem(id) { const m = itemMeshes.get(id); if (m) m.visible = false; },
    inside(p) { for (const h of HOMES) { const c = SITE[h.id]; if (Math.abs(p.x - c.x) < 5 && Math.abs(p.z - c.z) < 5) return h.id; } return null; },
    update(t, camera, view, streetVisible) {
      staticTex.offset.set(Math.floor(t * 14) * 0.17, Math.floor(t * 14) * 0.29);
      for (const { site, root, front, passage, first, second, windows } of interiors) {
        root.visible = streetVisible;
        if (!streetVisible) continue;
        const x = (camera.x - site.x) * site.s, z = (camera.z - site.z) * site.s;
        const reach = (view ? 28 : 46) + (first.visible ? 3 : 0);
        const inside = camera.y < H + .12 && Math.abs(x) < 5.06 && Math.abs(z) < 5.06;
        // В окнах этих домов за стеклом глухая стена. С улицы мебель видна только через дверь.
        first.visible = x * x + z * z < reach * reach && (!view || inside || (z > 4.75 && view.intersectsBox(front)));
        second.visible = first.visible && (!view || (inside && z < -.23) || view.intersectsBox(passage));
        windows[0].visible = !view || z > 4.96;
        windows[1].visible = !view || z < -4.96;
        windows[2].visible = !view || x < -4.96;
        windows[3].visible = !view || x > 4.96;
      }
      for (const { lamp } of gates.values()) {
        const origin = lamp.parent!.position, reach = lamp.visible ? 18 : 15;
        lamp.visible = lamp.intensity > 0 && (origin.x - camera.x) ** 2 + (origin.z - camera.z) ** 2 < reach * reach;
      }
    },
  };
}
