import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Ballistics } from './ballistics';
import type { Vec2 } from './config';
import { buildRouteBus, BUS_DOOR, busContains, ROUTE_BUS } from './depot-bus';
import { canvasTex, lambert } from './gfx';
import type { Spot } from './homes';
import type { Box } from './logic';
import { loadModel } from './models';
import { roomFloor } from './room-light';
import { WORKSHOP, DEPOT, DISPATCH, SEASON_POINTS, type SeasonProgress, type SeasonSpot } from './season2';
import type { SurfaceMaterials } from './surface-materials';

const TITLES: Record<SeasonSpot, string> = {
  order: 'Квитанция из мастерской', battery: 'Один аккумулятор', cabinet: 'Шкаф мастера',
  receiver: 'Приёмник', splice: 'Монтажный стол', ticket: 'Билет № 12', office: 'Контора депо',
  ledger: 'Последний рейс', relay: 'Коммутатор', mic: 'Микрофон', handoff: 'Запасной выход', delivery: 'Возвращение во двор',
};
const FLOOR = .063;

export async function buildSeasonWorld(scene: THREE.Scene, boxes: Box[], ballistics: Ballistics, surfaces: SurfaceMaterials) {
  const modelIds = ['wooden_table_02', 'wooden_bookshelf_worn', 'metal_tool_chest', 'boombox', 'painted_wooden_chair_01', 'wooden_crate_02', 'wall_clock', 'vintage_day_bed', 'stationery_supplies', 'vintage_electric_kettle', 'bench_vice_01', 'cross_pein_hammer', 'handsaw_wood', 'clipboard', 'cassette_player', 'small_wooden_table_01'] as const;
  const models = new Map(await Promise.all(modelIds.map(async (id) => [id, await loadModel(id)] as const)));
  const paint = (base: string, dark: string, tile = false) => lambert({ map: canvasTex(48, 48, (c, w, h) => {
    c.fillStyle = base; c.fillRect(0, 0, w, h);
    c.fillStyle = dark;
    for (let i = 0; i < 95; i++) c.fillRect((i * 13 + (i >> 2)) % w, (i * 17) % h, 1 + i % 3, 1);
    c.fillStyle = 'rgba(27,25,22,.26)';
    c.fillRect(0, 0, w, 2);
    if (tile) c.fillRect(0, 0, 2, h);
  }, tile ? [6, 5] : [3, 1]) });
  const brick = surfaces.create('masonry', paint('#83766a', '#6b5d54').map!, { color: 0xb3a497, specular: 0x13110e, shininess: 8 }, .048);
  const green = surfaces.create('masonry', paint('#7c8f78', '#6b7662').map!, { color: 0xa1b5a1, specular: 0x101411, shininess: 8 }, .038);
  const floor = surfaces.create('paving', paint('#6e6862', '#58524f', true).map!, { color: 0xa69888, specular: 0x181a1b, shininess: 8 }, .037);
  const workshopFloor = surfaces.create('paving', paint('#6e6862', '#58524f', true).map!, {
    color: 0xa69888, specular: 0x181a1b, shininess: 8, vertexColors: true,
  }, .037);
  const cream = paint('#b0a587', '#7b725e');
  const blue = paint('#657b85', '#485c67');
  const knit = lambert({ map: canvasTex(48, 48, (g) => {
    g.fillStyle = '#566a80'; g.fillRect(0, 0, 48, 48);
    g.fillStyle = '#687e92';
    for (let y = 0; y < 48; y += 3) for (let x = y % 2; x < 48; x += 3) g.fillRect(x, y, 1, 2);
    g.translate(48, 0); g.scale(-1, 1);
    g.fillStyle = '#d8c7ab'; g.font = 'bold 23px monospace'; g.fillText('К', 16, 33);
  }) });
  const corrugated = paint('#48524e', '#35403e');
  const yellow = paint('#bd9951', '#9b743e');
  const asphalt = surfaces.create('asphalt', paint('#555450', '#494946', true).map!, { specular: 0x25292a, shininess: 16 }, .048);
  const iron = lambert({ color: 0x3e4643 });
  const rubber = lambert({ color: 0x26262a });
  const cloth = paint('#743d36', '#552a2b');
  const glow = new THREE.MeshBasicMaterial({ color: 0xffcf79 });
  const blueGlow = new THREE.MeshBasicMaterial({ color: 0x8bded0 });
  const glass = new THREE.MeshPhongMaterial({
    color: 0x8bafb9, specular: 0xb2c5c6, shininess: 36, transparent: true, opacity: .48, side: THREE.DoubleSide,
    depthWrite: false, emissive: 0x27363c, emissiveIntensity: .5,
    map: canvasTex(64, 64, (ctx, w, h) => {
      const tint = ctx.createLinearGradient(0, 0, w * .26, h);
      tint.addColorStop(0, '#d0e0e2'); tint.addColorStop(.48, '#778f93'); tint.addColorStop(1, '#33474a');
      ctx.fillStyle = tint; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#ceccc24d'; ctx.fillRect(1.2, 2, 1.2, h - 5); ctx.fillRect(3.6, 4, 1.1, h * .23);
    }),
  });
  const groups: { centre: Vec2; root: THREE.Group }[] = [];
  const shown: Partial<Record<SeasonSpot, THREE.Object3D>> = {};
  const tops = new WeakMap<THREE.Object3D, number>();
  const workshopSpots: Spot[] = [];
  const footprints: Box[] = [];
  const gate = new THREE.Group();
  const dispatchDoor = new THREE.Group();
  const lamp = new THREE.Group();
  const bulb = new THREE.PointLight(0xffcf79, 9, 6);
  const radio = new THREE.Group();
  const lay = (centre: Vec2) => {
    const root = new THREE.Group();
    root.position.set(centre.x, 0, centre.z);
    scene.add(root);
    groups.push({ centre, root });
    const batches = new Map<THREE.Material, THREE.BufferGeometry[]>();
    const batch = (geo: THREE.BufferGeometry, mat: THREE.Material) => {
      const list = batches.get(mat) ?? [];
      list.push(geo);
      batches.set(mat, list);
    };
    const hit = (x: number, z: number, w: number, d: number, y: number, h: number): Box => {
      const b = { minX: centre.x + x - w / 2, maxX: centre.x + x + w / 2, minZ: centre.z + z - d / 2, maxZ: centre.z + z + d / 2, minY: y - h / 2, maxY: y + h / 2 };
      boxes.push(b);
      return b;
    };
    const box = (x: number, y: number, z: number, w: number, h: number, d: number, mat: THREE.Material, solid = false, layer?: THREE.Group) => {
      const geo = new THREE.BoxGeometry(w, h, d);
      geo.translate(x, y, z);
      if (layer) layer.add(new THREE.Mesh(geo, mat));
      else batch(geo, mat);
      if (solid) hit(x, z, w, d, y, h);
    };
    const sign = (message: string, x: number, y: number, z: number, width: number, colour = '#37483e', angle = 0) => {
      const texture = canvasTex(256, 48, (c) => {
        c.fillStyle = colour; c.fillRect(0, 0, 256, 48);
        c.strokeStyle = '#c7b58b'; c.strokeRect(3, 3, 250, 42);
        c.fillStyle = '#eee1b3'; c.font = 'bold 24px sans-serif'; c.textAlign = 'center';
        c.fillText(message, 128, 33, 238);
      });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, width * .1875), new THREE.MeshBasicMaterial({ map: texture }));
      mesh.position.set(x, y, z);
      mesh.rotation.y = angle;
      root.add(mesh);
    };
    const pane = (x: number, y: number, z: number, w: number, h: number, yaw = 0, layer = root) => {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), glass);
      mesh.position.set(x, y, z);
      mesh.rotation.y = yaw;
      layer.add(mesh);
      ballistics.register(mesh, true);
      return mesh;
    };
    const room = (x: number, z: number, w: number, d: number, entry: number, material: THREE.Material, h = 3.1, litFloor?: THREE.BufferGeometry) => {
      const front = z + d / 2, a = x - w / 2, b = x + w / 2, gap = 1.8;
      if (litFloor) batch(litFloor.rotateX(-Math.PI / 2).translate(x, FLOOR, z), workshopFloor);
      else box(x, .018, z, w, .09, d, floor);
      box(x, h, z, w + .65, .22, d + .65, corrugated);
      box(a, h / 2, z, .21, h, d, material, true);
      box(b, h / 2, z, .21, h, d, material, true);
      box(x, h / 2, z - d / 2, w, h, .21, material, true);
      for (const [lo, hi] of [[a, entry - gap / 2], [entry + gap / 2, b]]) {
        box((lo + hi) / 2, h / 2, front, hi - lo, h, .24, material, true);
      }
      box(entry, h - .36, front, gap, .72, .24, material);
      for (const side of [-1, 1]) box(entry + side * .91, 1.18, front + .02, .1, 2.36, .29, iron);
      footprints.push({ minX: centre.x + a, maxX: centre.x + b, minZ: centre.z + z - d / 2, maxZ: centre.z + front });
    };
    const prop = (id: typeof modelIds[number], x: number, z: number, y = FLOOR, rot = 0, scale = 1) => {
      const source = models.get(id)!;
      const object = source.root.clone();
      object.position.set(x, y, z); object.rotation.y = rot; object.scale.setScalar(scale);
      root.add(object);
      tops.set(object, y + source.size.y * scale);
      if (y < .12 && source.size.y * scale > .35) {
        const w = Math.abs(source.size.x * Math.cos(rot)) + Math.abs(source.size.z * Math.sin(rot));
        const d = Math.abs(source.size.x * Math.sin(rot)) + Math.abs(source.size.z * Math.cos(rot));
        hit(x, z, w * scale, d * scale, y + source.size.y * scale / 2, source.size.y * scale);
      }
      return object;
    };
    const spotGroup = (id: SeasonSpot) => {
      const group = new THREE.Group();
      const p = SEASON_POINTS[id];
      group.position.set(p.x - centre.x, 0, p.z - centre.z);
      root.add(group);
      shown[id] = group;
      return group;
    };
    const paper = (id: SeasonSpot, y: number, m: THREE.Material = cream, offsetZ = 0) => {
      const group = spotGroup(id);
      box(0, y + .006, offsetZ, .31, .012, .25, m, false, group);
      for (let i = 0; i < 3; i++) box(-.008, y + .014, offsetZ - .067 + i * .044, .22, .004, .012, iron, false, group);
    };
    const finish = () => {
      for (const [mat, geometries] of batches) {
        const mesh = new THREE.Mesh(mergeGeometries(geometries), mat);
        mesh.receiveShadow = true;
        root.add(mesh);
        geometries.forEach((geometry) => geometry.dispose());
      }
    };
    box(0, .034, 0, 25.8, .045, 25.8, asphalt);
    return { root, box, room, prop, sign, pane, paper, spotGroup, hit, finish, batch, top: (o: THREE.Object3D) => tops.get(o)! };
  };

  {
    const w = lay(WORKSHOP);
    w.room(0, -3.2, 15.5, 11.6, -3, brick, 3.1, roomFloor(15.5, 11.6, [
      { minX: -.09, maxX: .09, minZ: -5.56, maxZ: -.32 },
      { minX: -.09, maxX: .09, minZ: 1.34, maxZ: 5.55 },
      { minX: -6.8, maxX: -5.5, minZ: -.35, maxZ: .55 },
      { minX: 4.1, maxX: 5.38, minZ: -.43, maxZ: .25 },
    ], [
      { x: -3, z: 4.35, width: 1.56, depth: 2.5, tint: [.11, .16, .24] },
    ]));
    w.sign('РАДИОМАСТЕРСКАЯ', -3, 2.77, 2.74, 4.7);
    w.room(5.6, 7.7, 9.6, 7.2, 5.8, green);
    w.sign('ПРАЧЕЧНАЯ', 5.8, 2.77, 11.43, 3.5);
    for (let i = 0; i < 3; i++) {
      const x = 3.25 + 2.26 * i;
      w.box(x, .60, 6.7, 1.42, 1.16, 1.26, cream, true);
      w.box(x, .60, 7.337, .62, .62, .047, iron);
      w.pane(x, .60, 7.368, .51, .51);
    }
    w.box(0, 1.42, -6.15, .18, 2.84, 5.25, green, true);
    w.box(0, 1.42, .29, .18, 2.84, 4.3, green, true);
    w.sign('ПОДСОБКА', .095, 2.09, -.58, 1.40, '#37483e', Math.PI / 2);
    const counter = w.prop('wooden_table_02', -6.1, -3.1);
    w.prop('stationery_supplies', -6.39, -3.22, w.top(counter), .4, .8);
    w.paper('order', w.top(counter));
    const batteryTable = w.prop('wooden_table_02', -3.15, -6.35);
    const batteryTop = w.top(batteryTable);
    const battery = w.spotGroup('battery');
    w.box(0, batteryTop + .15, 0, .52, .30, .29, iron, false, battery);
    w.box(0, batteryTop + .324, 0, .42, .05, .21, cloth, false, battery);
    for (const x of [-.16, .16]) w.box(x, batteryTop + .371, 0, .072, .065, .08, glow, false, battery);
    const radioTable = w.prop('wooden_table_02', -4.63, -7.1);
    shown.receiver = w.prop('boombox', -4.63, -7.1, w.top(radioTable));
    w.root.add(radio, lamp);
    const radioSize = models.get('boombox')!.size;
    w.box(-4.65, w.top(radioTable) + radioSize.y * .64, -7.10 + radioSize.z * .5, .18, .028, .013, blueGlow, false, radio);
    w.prop('metal_tool_chest', -6.25, -6.35);
    w.prop('painted_wooden_chair_01', -4.65, -.9, 0, Math.PI / 2);
    w.prop('wooden_bookshelf_worn', 6.6, -6.25, 0, -Math.PI / 2);
    w.box(5.85, .892, -5.90, .58, .075, .54, cream, true);
    for (const side of [-1, 1]) w.box(5.85 + side * .21, .46, -5.90, .058, .80, .39, iron);
    w.paper('cabinet', .932);
    w.prop('vintage_day_bed', 6.8, -1.55, 0, Math.PI / 2);
    const sideTable = w.prop('wooden_table_02', 4.8, -6.03);
    w.prop('vintage_electric_kettle', 5.02, -5.94, w.top(sideTable), -.15, .74);
    const bench = w.prop('wooden_table_02', 4.75, -3.3);
    w.prop('bench_vice_01', 5.12, -3.15, w.top(bench), .2, .71);
    w.prop('cross_pein_hammer', 4.45, -3.47, w.top(bench), Math.PI / 4, .77);
    w.prop('painted_wooden_chair_01', 4.75, -4.56, 0, .3);
    const crate = w.prop('wooden_crate_02', 2.66, -6.82, FLOOR, .2);
    w.prop('wooden_crate_02', 2.67, -6.81, w.top(crate), -.12, .73);
    const recorderHeight = w.top(w.prop('small_wooden_table_01', 3.06, .65));
    shown.splice = w.prop('cassette_player', 3.06, .65, recorderHeight, Math.PI, .82);
    for (let i = 0; i < 3; i++) w.box(2.80 + .17 * i, recorderHeight + .004, .84, .15, .008, .033, yellow);
    w.box(6.32, .88, -7.58, 1.32, .075, .49, cream, true);
    for (const x of [5.77, 6.85]) w.box(x, .454, -7.58, .058, .779, .36, iron);
    const recorder = w.prop('boombox', 6.38, -7.58, .918, 0, .64);
    w.prop('clipboard', 4.63, -6.20, w.top(sideTable), .31, .86);
    w.prop('handsaw_wood', -6.42, -2.98, w.top(counter), -.63, .58);
    w.sign('РЕМОНТ · ПРИЁМКА', -5.48, 2.05, -8.92, 3.25, '#555246');
    w.sign('ПРОВЕРКА СИГНАЛА', 3.1, 2.04, -8.92, 2.95, '#434e45');
    w.box(-7.57, 1.71, -.85, .10, 1.05, 2.24, cream);
    for (let i = 0; i < 11; i++) {
      w.box(-7.51, 1.78 + (i % 3) * .145, -1.87 + .196 * i, .081, .07, .025, iron);
      if (i % 3) w.box(-7.46, 1.61 + (i % 3) * .139, -1.87 + .196 * i, .027, .325, i % 2 ? .043 : .094, i % 2 ? iron : cloth);
    }
    for (const x of [4.14, 4.32, 4.5]) {
      w.box(x, w.top(bench) + .026, -3.28, .13, .052, .21, iron);
      w.box(x, w.top(bench) + .063, -3.28, .075, .029, .10, blue);
    }
    w.box(.102, 1.47, -5.65, .047, 2.80, .043, rubber);
    w.box(.154, 1.50, -5.65, .142, .43, .31, iron);
    workshopSpots.push(
      { id: 'workshop:bench', kind: 'bench', room: 'A', at: { x: WORKSHOP.x + 4.75, z: WORKSHOP.z - 3.3 }, title: 'Верстак радиомастера', text: '', mesh: null },
      { id: 'workshop:tape', kind: 'note', room: 'A', at: { x: WORKSHOP.x + 6.38, z: WORKSHOP.z - 7.58 }, title: 'Контрольная запись', text: 'На корпусе надпись «Не перематывать». После щелчка — знакомый голос. «Диспетчерская. Назовите, пожалуйста, ваш адрес. Я уже знаю вашу улицу».\n\nДата на плёнке на день раньше приёмного талона.', mesh: recorder },
      { id: 'workshop:log', kind: 'note', room: 'A', at: { x: WORKSHOP.x + 4.63, z: WORKSHOP.z - 6.20 }, title: 'Журнал ремонта', text: 'Заказ 2619. Проверка канала 12,6. Первая запись сделана при отключённом микрофоне. Слышно, как ставят на стол чашку. Чашку мастер нашёл там только утром.', mesh: null },
    );
    w.box(3.9, 2.83, -5.6, .80, .18, .60, iron);
    w.box(3.90, 2.959, -5.60, .60, .086, .12, iron);
    w.box(3.9, 2.727, -5.6, .69, .055, .48, glow, false, lamp);
    bulb.position.set(4.9, 2.55, -5.35);
    lamp.add(bulb);
    w.finish();
  }

  let lockedGate: Box;
  let bus: ReturnType<typeof buildRouteBus>;
  {
    const d = lay(DEPOT);
    d.room(5.7, -6.5, 7.8, 6.7, 5.75, blue);
    d.sign('КОНТОРА ДЕПО', 5.75, 2.76, -3.0, 3.6);
    d.root.add(gate);
    lockedGate = d.hit(5.75, -3.12, 1.8, .18, 1.2, 2.4);
    d.box(5.75, 2.04, -3.12, 1.82, .10, .14, iron, false, gate);
    d.box(5.75, .42, -3.12, 1.82, .10, .14, iron, false, gate);
    for (let x = 4.94; x < 6.62; x += .21) d.box(x, 1.22, -3.12, .075, 2.3, .13, iron, false, gate);
    const desk = d.prop('wooden_table_02', 5.75, -6.09);
    d.paper('office', d.top(desk));
    d.prop('wooden_bookshelf_worn', 8.48, -7.7, 0, -Math.PI / 2);
    d.prop('painted_wooden_chair_01', 5.45, -7.67);
    d.prop('wall_clock', 5.75, -9.745 + models.get('wall_clock')!.size.z * .5, 1.94);
    d.prop('wooden_crate_02', .75, 4.2);
    d.prop('wooden_crate_02', 2.12, 3.95);
    d.sign('ДЕПО · МАРШРУТ 12', -4.5, 2.64, 11.1, 4.8, '#4c4b3c');
    for (const x of [-6.8, -2.2]) d.box(x, 1.18, 11.06, .15, 2.36, .16, iron, true);
    for (const [x, w] of [[-9.55, 5.35], [4.45, 12.95]]) {
      d.box(x, .76, 10.95, w, 1.45, .17, corrugated, true);
      d.box(x, 1.51, 10.95, w, .09, .19, iron);
    }
    bus = buildRouteBus(d, boxes, (mesh) => ballistics.movePane(mesh));
    d.paper('ticket', ROUTE_BUS.floor + .008);
    d.box(-3.82, ROUTE_BUS.floor + .012, -2.82, .22, .018, .11, yellow);
    d.box(-4.49, ROUTE_BUS.floor + .014, -2.81, .19, .025, .105, knit);
    d.box(-4.53, ROUTE_BUS.floor + .014, -2.75, .061, .025, .036, blue);
    d.box(-4.99, .644, -2.97, .41, .043, .24, cloth);
    d.box(-4.77, .58, -2.92, .057, .125, .09, cloth);
    d.finish();
  }

  const broadcast = new THREE.Group();
  let dispatchLock: Box;
  {
    const s = lay(DISPATCH);
    s.room(0, -2.45, 15.7, 12, 0, cream);
    s.sign('ДИСПЕТЧЕРСКАЯ', 0, 2.76, 3.69, 5.3, '#434c52');
    s.root.add(dispatchDoor);
    dispatchLock = s.hit(0, 3.55, 1.8, .21, 1.17, 2.34);
    s.box(0, 1.17, 3.55, 1.76, 2.34, .18, blue, false, dispatchDoor);
    s.box(.62, 1.02, 3.66, .20, .08, .08, iron, false, dispatchDoor);
    const ledgerTable = s.prop('wooden_table_02', -2.6, -.6);
    s.paper('ledger', s.top(ledgerTable));
    s.prop('painted_wooden_chair_01', -2.31, -2.16, 0, Math.PI);
    s.prop('wooden_bookshelf_worn', -6.75, -4.5, 0, Math.PI / 2);
    s.prop('wooden_bookshelf_worn', -6.75, -6.1, 0, Math.PI / 2);
    s.prop('metal_tool_chest', 3.65, -7.22);
    const relay = s.spotGroup('relay');
    s.box(0, 1.055, 0, 1, .49, .40, iron, false, relay);
    for (const side of [-1, 0, 1]) {
      s.box(side * .3, 1.20, .226, .085, .08, .065, side === 0 ? blueGlow : glow, false, relay);
      s.box(side * .3, 1.01, .231, .115, .071, .059, blue, false, relay);
    }
    s.box(2.90, .405, -5.85, 1.05, .81, .72, blue, true);
    const micTop = s.top(s.prop('wooden_table_02', 4.6, .30));
    const mic = s.spotGroup('mic');
    s.box(0, micTop + .03, 0, .23, .06, .20, iron, false, mic);
    s.box(0, micTop + .206, 0, .043, .31, .043, iron, false, mic);
    s.box(0, micTop + .366, -.05, .105, .105, .19, rubber, false, mic);
    s.box(0, micTop + .065, .041, .045, .030, .035, glow, false, mic);
    s.root.add(broadcast);
    s.box(-1.3, 4.84, -6.4, .14, 3.28, .14, iron);
    s.box(-1.3, 5.75, -6.4, 2.5, .09, .095, iron);
    s.box(-1.3, 6.42, -6.4, .22, .17, .23, glow, false, broadcast);
    s.sign('ЛИНИЯ РЕЙСОВ', 4.6, 1.92, -8.333, 2.4);
    s.room(7.55, 8.22, 4.6, 3.1, 7.55, green, 2.58);
    s.sign('ЗАПАСНОЙ ВЫХОД', 7.55, 2.32, 9.89, 2.4);
    s.box(7.55, .46, 7.43, 2.15, .12, .39, cream, true);
    for (const x of [6.65, 8.44]) s.box(x, .24, 7.43, .1, .4, .32, iron);
    s.box(8.64, 2.169, 6.79, .49, .05, .136, iron);
    s.box(8.64, 1.647, 6.85, .33, 1.04, .21, cloth);
    s.box(8.64, 2.28, 6.88, .52, .075, .19, glow, false, broadcast);
    s.box(7.18, .54, 7.40, .19, .025, .105, knit);
    s.box(7.16, .54, 7.34, .06, .025, .036, blue);
    s.paper('handoff', .52, cream, -.79);
    s.finish();
  }

  const spots = (Object.keys(SEASON_POINTS) as SeasonSpot[]).map<Spot>((id) => ({
    id, kind: 'season', room: 'A', at: SEASON_POINTS[id], title: TITLES[id], text: '', mesh: shown[id] ?? null,
  })).concat(workshopSpots, [{ id: 'depot:side-door', kind: 'bus-door', room: 'A', at: BUS_DOOR, title: 'Аварийный рычаг', text: '', mesh: null, elevation: ROUTE_BUS.floor }]);
  const inside = (p: Vec2) => footprints.some((b) => p.x > b.minX && p.x < b.maxX && p.z > b.minZ && p.z < b.maxZ)
    || busContains(p);
  const barrier = (model: THREE.Group, box: Box, closed: boolean) => {
    model.visible = closed;
    const index = boxes.indexOf(box);
    if (closed && index < 0) boxes.push(box);
    else if (!closed && index >= 0) boxes.splice(index, 1);
  };
  const setProgress = (step: SeasonProgress) => {
    const missingTicket = ['arrival', 'power', 'clue', 'splice', 'bus'].includes(step.step);
    barrier(gate, lockedGate, missingTicket);
    barrier(dispatchDoor, dispatchLock, missingTicket || step.step === 'office');
    broadcast.visible = step.step === 'handoff' || step.step === 'home' || step.step === 'complete';
    lamp.visible = step.power === 'lamp';
    radio.visible = step.power === 'radio';
  };
  const update = (viewer: Vec2, high: boolean, streetVisible: boolean) => {
    for (const { centre, root } of groups) root.visible = streetVisible && Math.hypot(centre.x - viewer.x, centre.z - viewer.z) < (high ? 133 : 84);
    if (lamp.visible) bulb.visible = Math.hypot(WORKSHOP.x - viewer.x, WORKSHOP.z - viewer.z) < 17;
  };
  return { spots, footprints, inside, setProgress, update, bus };
}
