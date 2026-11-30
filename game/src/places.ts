/** Места за пределами двора: магазин «Продукты», в который можно зайти, пост милиции и ящики с припасами на улицах. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Ballistics } from './ballistics';
import type { Vec2 } from './config';
import { canvasTex, freezeTransforms, lambert } from './gfx';
import type { Spot } from './homes';
import { rng, type Box } from './logic';
import { LOOT_NAME, lootMesh, type LootKind } from './loot';
import { loadModel, restOn, shelfSurfaces } from './models';
import { roomFloor } from './room-light';
import { SHOP } from './world';

export const POST: Vec2 = { x: -57.5, z: -57.5 };

export async function buildPlaces(scene: THREE.Scene, boxes: Box[], lootSites: readonly Vec2[], ballistics: Ballistics) {
  const [shelf, table, crate, barrel, cash, rack, wet] = await Promise.all(['Shelf_01', 'painted_wooden_table', 'wooden_crate_02', 'barrel_03', 'CashRegister_01', 'steel_frame_shelves_01', 'WetFloorSign_01'].map(loadModel));
  const r = rng(555);
  const spots: Spot[] = [];
  const markerGeo = new THREE.PlaneGeometry(.74, .74).rotateX(-Math.PI / 2);
  const markerMat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, map: canvasTex(48, 48, (g) => {
    const glow = g.createRadialGradient(24, 24, 0, 24, 24, 23);
    glow.addColorStop(0, 'rgba(255,218,144,.28)');
    glow.addColorStop(.55, 'rgba(255,223,157,.18)');
    glow.addColorStop(1, 'rgba(199,156,85,0)');
    g.fillStyle = glow; g.fillRect(0, 0, 48, 48);
  }) });
  const solid = (x0: number, z0: number, x1: number, z1: number) => boxes.push({ minX: Math.min(x0, x1), maxX: Math.max(x0, x1), minZ: Math.min(z0, z1), maxZ: Math.max(z0, z1) });
  const lootModel = (kind: LootKind, x: number, y: number, z: number) => {
    const m = lootMesh(kind);
    m.position.set(x, y, z);
    m.rotation.y = r() * 6;
    restOn(m, y);
    scene.add(m);
    return m;
  };
  const loot = (id: string, kind: LootKind, x: number, y: number, z: number, at: Vec2 = { x, z }, name = LOOT_NAME[kind]) => {
    const m = lootModel(kind, x, y, z);
    spots.push({ id, kind: 'loot', room: 'A', at, title: name, text: '', mesh: m, loot: kind });
  };

  // ───────── Магазин ─────────
  const X0 = SHOP.x - 11, X1 = SHOP.x + 3, Z0 = -6, Z1 = 6, H = 3.4, F = 0.05;
  const serviceAt = { x: X1 - .12, z: .87 };
  const serviceHalf = .64;
  const serviceBox = { minX: X1 - .25, maxX: X1, minZ: serviceAt.z - serviceHalf, maxZ: serviceAt.z + serviceHalf, maxY: 2.13 };
  let serviceOpen = false;
  boxes.push(serviceBox);
  const bulletBoxes: Box[] = [];
  const openings = [-3.5, 0, 3.5].map((z) => {
    const half = z === 0 ? .98 : 1.68;
    return new THREE.Box3(new THREE.Vector3(X0 - .12, -.06, z - half), new THREE.Vector3(X0 + .34, 2.31, z + half));
  });
  const serviceOpening = new THREE.Box3(
    new THREE.Vector3(X1 - .35, 0, serviceAt.z - .81),
    new THREE.Vector3(X1 + .22, 2.28, serviceAt.z + .81),
  );
  const wallMat = lambert({ map: canvasTex(96, 96, (g) => {
    g.fillStyle = '#dfd8c3'; g.fillRect(0, 0, 96, 96);
    g.fillStyle = '#719584'; g.fillRect(0, 54, 96, 42);
    g.fillStyle = '#454b3f'; g.fillRect(0, 52, 96, 2);
    const grime = g.createLinearGradient(0, 67, 0, 96);
    grime.addColorStop(0, '#19221900'); grime.addColorStop(1, '#19221961');
    g.fillStyle = grime; g.fillRect(0, 67, 96, 29);
    const grain = rng(307);
    for (let i = 0; i < 470; i++) {
      g.fillStyle = grain() > .5 ? '#34352625' : '#d9d7bb55';
      g.fillRect(grain() * 96, grain() * 96, 1 + grain() * 3, 1 + grain() * 2);
    }
  }, [6, 1]) });
  const wallParts: THREE.BufferGeometry[] = [];
  const wall = (x0: number, z0: number, x1: number, z1: number, y0 = 0, y1 = H, collide = true) => {
    wallParts.push(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0)
      .translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2));
    if (collide) boxes.push({ minX: x0, maxX: x1, minZ: z0, maxZ: z1, minY: y0, maxY: y1 });
    else bulletBoxes.push({ minX: x0, maxX: x1, minZ: z0, maxZ: z1, minY: y0, maxY: y1 });
  };
  wall(X0, Z0, X1, Z0 + 0.25); wall(X0, Z1 - 0.25, X1, Z1);
  wall(X1 - .25, Z0, X1, serviceBox.minZ);
  wall(X1 - .25, serviceBox.maxZ, X1, Z1);
  wall(X1 - .25, serviceBox.minZ, X1, serviceBox.maxZ, 2.13, H, false);
  for (const [a, b] of [[-6, -5], [-2, -0.8], [0.8, 2], [5, 6]]) wall(X0, a, X0 + 0.25, b);
  wall(X0, -0.8, X0 + 0.25, 0.8, 2.2, H, false);
  for (const z of [-3.5, 3.5]) {
    wall(X0, z - 1.5, X0 + 0.25, z + 1.5, 0, 0.8);
    wall(X0, z - 1.5, X0 + 0.25, z + 1.5, 2.2, H, false);
  }
  const shopWalls = new THREE.Mesh(mergeGeometries(wallParts), wallMat);
  shopWalls.castShadow = true;
  scene.add(shopWalls);
  freezeTransforms(shopWalls);
  wallParts.forEach((geometry) => geometry.dispose());
  const tiles = canvasTex(128, 128, (g) => {
    g.fillStyle = '#66645a'; g.fillRect(0, 0, 128, 128);
    for (let x = 0; x < 2; x++) for (let y = 0; y < 2; y++) {
      const glaze = g.createLinearGradient(x * 64, y * 64, x * 64 + 62, y * 64 + 62);
      const light = x === y;
      glaze.addColorStop(0, light ? '#bcb09a' : '#77807b');
      glaze.addColorStop(1, light ? '#9b907c' : '#626c66');
      g.fillStyle = glaze; g.fillRect(x * 64 + 1.5, y * 64 + 1.5, 61, 61);
    }
    const grain = rng(309);
    for (let i = 0; i < 630; i++) {
      g.fillStyle = grain() > .5 ? '#32302b38' : '#bcb7a92b';
      g.fillRect(grain() * 128, grain() * 128, 1 + grain() * 3, 1);
    }
  }, [10, 9]);
  const floor = new THREE.Mesh(roomFloor(X1 - X0, Z1 - Z0, [
    { minX: -5.4, maxX: -4.2, minZ: 2.2, maxZ: 4.6 },
    { minX: -1.54, maxX: 2.73, minZ: -.36, maxZ: .36 },
  ], [
    { x: -5.43, z: -3.5, width: 2.13, depth: 1.71, tint: [.08, .14, .24] },
    { x: -5.43, z: 3.5, width: 2.13, depth: 1.71, tint: [.08, .14, .24] },
  ]), lambert({ map: tiles, vertexColors: true }));
  floor.rotation.x = -Math.PI / 2; floor.position.set((X0 + X1) / 2, F + 0.02, 0);
  const ceil = new THREE.Mesh(new THREE.BoxGeometry(X1 - X0 + 0.6, 0.3, Z1 - Z0 + 0.6), lambert({ color: 0x55565c }));
  ceil.position.set((X0 + X1) / 2, H + 0.15, 0);
  const signTex = canvasTex(128, 24, (g) => { g.fillStyle = '#b8322a'; g.fillRect(0, 0, 128, 24); g.fillStyle = '#fff'; g.font = '700 18px sans-serif'; g.textAlign = 'center'; g.fillText('ПРОДУКТЫ', 64, 18); });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(6, 1.1), lambert({ map: signTex }));
  sign.position.set(X0 - 0.03, 2.85, 0); sign.rotation.y = -Math.PI / 2;
  scene.add(floor, ceil, sign);
  const winMat = new THREE.MeshBasicMaterial({ color: 0x617c92, transparent: true, opacity: 0.42, side: THREE.DoubleSide });
  for (const z of [-3.5, 3.5]) { const w = new THREE.Mesh(new THREE.PlaneGeometry(3, 1.4), winMat); w.position.set(X0 + 0.12, 1.5, z); w.rotation.y = -Math.PI / 2; scene.add(w); ballistics.register(w, true); }
  const canMats = [0xb8322a, 0xd0a020, 0x3a7a4a, 0x2a5fa8, 0xc8c0b0].map((c) => lambert({ color: c }));
  const canGeo = new THREE.CylinderGeometry(0.05, 0.05, 0.1, 6);
  const canRows = canMats.map(() => [] as THREE.Matrix4[]);
  const shelfFrame = new THREE.Matrix4();
  const surfaces = shelfSurfaces(shelf.root);
  const shelfAt = (preferred: number) => surfaces.reduce((best, y) => Math.abs(y - preferred) < Math.abs(best - preferred) ? y : best, surfaces[0] ?? 0);
  const levels = [.07, .48, .88, 1.28, 1.68].map(shelfAt);
  const canSpan = Math.min(.75, shelf.size.x * .74);
  const putShelf = (x: number, z: number, rot: number) => {
    const o = shelf.root.clone();
    o.position.set(x, F + .02, z); o.rotation.y = rot;
    shelfFrame.makeRotationY(rot).setPosition(x, F + .02, z);
    for (const y of levels) for (let i = 0; i < 7; i++) if (r() < .3) {
      const paint = Math.floor(r() * canMats.length);
      canRows[paint].push(new THREE.Matrix4().makeTranslation((i / 6 - .5) * canSpan, y + .05, 0).premultiply(shelfFrame));
    }
    scene.add(o);
    solid(x - 0.5, z - 0.16, x + 0.5, z + 0.16);
  };
  for (let i = 0; i < 5; i++) { putShelf(X0 + 3.4 + i * 2.1, Z0 + 0.42, 0); putShelf(X0 + 3.4 + i * 2.1, Z1 - 0.42, Math.PI); }
  for (let i = 0; i < 4; i++) { putShelf(X0 + 6 + i * 1.05, 0.16, 0); putShelf(X0 + 6 + i * 1.05, -0.16, Math.PI); }
  for (const [paint, matrices] of canRows.entries()) {
    if (!matrices.length) continue;
    const cans = new THREE.InstancedMesh(canGeo, canMats[paint], matrices.length);
    matrices.forEach((matrix, index) => cans.setMatrixAt(index, matrix));
    cans.instanceMatrix.needsUpdate = true;
    cans.computeBoundingSphere();
    cans.castShadow = true;
    scene.add(cans);
    freezeTransforms(cans);
  }
  const counter = table.root.clone();
  counter.position.set(X0 + 2.2, F + .02, 3.4); counter.rotation.y = Math.PI / 2;
  scene.add(counter);
  solid(X0 + 1.6, 2.2, X0 + 2.8, 4.6);
  const till = cash.root.clone();
  till.position.set(X0 + 2.2, counter.position.y + table.size.y, 3.0); till.rotation.y = Math.PI / 2;
  const sgn = wet.root.clone(); sgn.position.set(X0 + 2.6, F, -0.9); sgn.rotation.y = 0.4;
  scene.add(till, sgn);
  for (const z of [-4.2, -2.4]) { const k = rack.root.clone(); k.position.set(X1 - 0.6, F, z); k.rotation.y = -Math.PI / 2; scene.add(k); solid(X1 - 0.9, z - 0.55, X1 - 0.3, z + 0.55); }
  for (const [x, z] of [[X1 - 1.2, 2.5], [X1 - 1.4, -3.2]]) { const c = crate.root.clone(); c.position.set(x, F, z); c.rotation.y = r() * 3; scene.add(c); solid(x - 0.5, z - 0.5, x + 0.5, z + 0.5); }
  const b = barrel.root.clone(); b.position.set(X1 - 1.1, F, 4.6); scene.add(b); solid(X1 - 1.45, 4.25, X1 - 0.75, 4.95);
  const shelfY = (preferred: number) => F + .023 + shelfAt(preferred);
  ([['food', 3.4, .62, 'тушёнка'], ['food', 7.6, 1.02, 'сгущёнка'], ['water', 11.8, .62, 'минералка'], ['food', 9.7, 1.42, 'шпроты']] as const).forEach(([k, dx, y, n], i) => loot(`loot:shop:n${i}`, k, X0 + dx, shelfY(y), Z0 + .42, { x: X0 + dx, z: Z0 + 1 }, n));
  ([['water', 5.5, .62, 'лимонад «Буратино»'], ['food', 9.7, .62, 'перловка с мясом'], ['water', 11.8, 1.02, 'вода 0,5']] as const).forEach(([k, dx, y, n], i) => loot(`loot:shop:s${i}`, k, X0 + dx, shelfY(y), Z1 - .42, { x: X0 + dx, z: Z1 - 1 }, n));
  loot('loot:shop:c0', 'water', X0 + 8.1, shelfY(1.02), .16, { x: X0 + 8.1, z: .8 }, 'квас');
  loot('loot:shop:c1', 'food', X0 + 7.05, shelfY(.62), -.16, { x: X0 + 7.05, z: -.8 }, 'горошек');
  const noteMat = new THREE.MeshBasicMaterial({ color: 0xc8c0aa });
  const note = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.32), noteMat);
  note.rotation.set(-Math.PI / 2, 0, 0.3); note.position.set(X0 + 2.2, counter.position.y + table.size.y + .003, 3.8);
  scene.add(note);
  spots.push({ id: 'note:shop', kind: 'note', room: 'A', at: { x: X0 + 2.9, z: 3.8 }, title: 'Тетрадь под кассой', mesh: note,
    text: 'В долг:\nЗоя (2-й дом) — килька, 6 банок. Отдаст в пятницу.\nГена-лодочник — шурупы спрашивал. Сказала: у нас продукты.\nТёмина мама — хлеб, молоко. Записать на неё, не на мальчика.\n\nУчастковый оставил автомат у поста на углу, за гаражами, и не вернулся. Спросила, кто у нас участковый. Никто не вспомнил.' });

  // ───────── Пост милиции: здесь лежит автомат ─────────
  const post = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.8, 2.6), lambert({ map: canvasTex(32, 32, (g) => { g.fillStyle = '#d8dce4'; g.fillRect(0, 0, 32, 32); g.fillStyle = '#2a4f9a'; g.fillRect(0, 12, 32, 5); g.fillStyle = '#2c3f5c'; g.fillRect(8, 2, 16, 9); }) }));
  post.position.set(POST.x, 1.4, POST.z);
  scene.add(post);
  solid(POST.x - 1.3, POST.z - 1.3, POST.x + 1.3, POST.z + 1.3);
  const pc = crate.root.clone(); pc.scale.setScalar(0.7); pc.position.set(POST.x + 2.2, 0, POST.z + 0.2); scene.add(pc);
  loot('loot:gun', 'gun', POST.x + 2.2, crate.size.y * .7, POST.z + .2);
  loot('loot:post-ammo', 'ammo', POST.x + 2.3, 0.02, POST.z + 1.2);

  // ───────── Ящики на улицах ─────────
  lootSites.forEach((s, i) => {
    const c = crate.root.clone();
    c.scale.setScalar(0.55); c.position.set(s.x, 0.05, s.z); c.rotation.y = r() * 3;
    scene.add(c);
    const k = r();
    loot(`loot:w:${i}`, k < 0.4 ? 'food' : k < 0.74 ? 'water' : k < 0.87 ? 'ammo' : 'parts', s.x, .05 + crate.size.y * .55, s.z);
  });

  // ───────── Вещи на тротуарах: мусор, бочки, покрышки, ящики, стулья ─────────
  const junk = await Promise.all(['trashbag', 'barrel_03', 'old_tyre', 'wooden_crate_02', 'plastic_monobloc_chair_01', 'WetFloorSign_01', 'planter_box_01', 'metal_jug', 'painted_wooden_stool', 'football'].map(loadModel));
  const inside = (x: number, z: number) => boxes.some((q) => x > q.minX - 0.7 && x < q.maxX + 0.7 && z > q.minZ - 0.7 && z < q.maxZ + 0.7);
  for (let bx = -3; bx <= 3; bx++) for (let bz = -3; bz <= 3; bz++) for (let n = 0; n < 5; n++) {
    if (bx === 0 && bz === 0) continue; // во дворе всё расставлено вручную
    const cx = bx * 36, cz = bz * 36, side = Math.floor(r() * 4), u = (r() - 0.5) * 22, e = 11.6 + r() * 1.0;
    const x = cx + (side === 0 ? u : side === 1 ? u : side === 2 ? -e : e), z = cz + (side === 0 ? -e : side === 1 ? e : u);
    if (inside(x, z)) continue;
    const k = Math.floor(r() * junk.length), m = junk[k], o = m.root.clone();
    o.position.set(x, 0.05, z); o.rotation.y = r() * 6.3;
    if (k === 2 && r() < 0.5) { o.rotation.z = Math.PI / 2; restOn(o, .05); }
    scene.add(o);
    if (k === 1 || k === 3) solid(x - 0.4, z - 0.4, x + 0.4, z + 0.4);
    if (k === 0 && r() < 0.6) { const o2 = m.root.clone(); o2.position.set(x + 0.5, 0.05, z + 0.3); o2.rotation.y = r() * 6.3; o2.scale.setScalar(0.8 + r() * 0.4); scene.add(o2); }
  }

  return {
    spots, bulletBoxes,
    inside: (p: Vec2) => p.x > X0 && p.x < X1 && p.z > Z0 && p.z < Z1,
    serviceDoor: {
      at: serviceAt, box: serviceBox,
      setOpen(open: boolean) {
        if (serviceOpen === open) return;
        serviceOpen = open;
        if (open) {
          const index = boxes.indexOf(serviceBox);
          if (index >= 0) boxes.splice(index, 1);
        } else boxes.push(serviceBox);
      },
    },
    seesStreet(camera: THREE.Vector3, view: THREE.Frustum) {
      if (camera.x < X0 + .36 || camera.x > X1 - .34 || camera.z < Z0 + .34 || camera.z > Z1 - .34 || camera.y < F || camera.y > H - .12) return true;
      return (serviceOpen && view.intersectsBox(serviceOpening)) || openings.some((opening) => view.intersectsBox(opening));
    },
    drop(id: string, kind: LootKind, at: Vec2, floor = 0): Spot {
      const base = Math.max(.055, floor + .006);
      const mesh = lootModel(kind, at.x, base, at.z);
      const marker = new THREE.Mesh(markerGeo, markerMat);
      marker.position.y = base + .023 - mesh.position.y;
      mesh.add(marker);
      return { id, kind: 'drop', room: 'A', at, elevation: floor, title: LOOT_NAME[kind], text: '', mesh, loot: kind };
    },
  };
}
