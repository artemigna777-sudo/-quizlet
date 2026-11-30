import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Ballistics } from './ballistics';
import type { Vec2 } from './config';
import { canvasTex, freezeTransforms, lambert } from './gfx';
import type { Spot } from './homes';
import { rng, type Box } from './logic';
import { roomFloor } from './room-light';
import { CASE_POSITIONS, POST_OFFICE, WATERWORKS, type Season3Point, type Season3Progress } from './season3';
import type { SurfaceMaterials } from './surface-materials';

const F = .072;
const TITLES: Record<Season3Point, string> = {
  letter: 'Конверт с мокрым углом', counter: 'Журнал выдачи', receipt: 'Квитанция № 61', 'bag-tag': 'Бирка с бечёвкой',
  timecard: 'Табель дежурного', sort: 'Стол сортировки', front: 'Главная решётка', drain: 'Люк ливнёвки',
  pressure: 'Насосный пульт', archive: 'Журнал водомерной', reply: 'Приёмный лоток',
};

export function buildSeason3World(scene: THREE.Scene, boxes: Box[], ballistics: Ballistics, surfaces: SurfaceMaterials) {
  const r = rng(63761);
  const paint = (base: string, scuff: string, repeat: [number, number] = [1, 1]) => canvasTex(128, 96, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    const damp = g.createLinearGradient(0, h * .52, 0, h);
    damp.addColorStop(0, '#2e362700'); damp.addColorStop(1, '#242a276d');
    g.fillStyle = damp; g.fillRect(0, h * .52, w, h);
    g.fillStyle = scuff;
    for (let i = 0; i < 320; i++) g.fillRect(r() * w, r() * h, .8 + r() * 5, .5 + r() * 2);
  }, repeat);
  const brick = surfaces.create('masonry', paint('#90725e', '#b0a78928', [3, 1]), { color: 0xcdad91, specular: 0x241e19, shininess: 10 }, .043);
  const plaster = surfaces.create('plaster', paint('#a2a499', '#454c3d25', [2, 1]), { color: 0xa7b1a4, specular: 0x151b1f, shininess: 12 }, .033);
  const ground = surfaces.create('paving', paint('#88877c', '#ccc6a12c', [5, 5]), { color: 0xb4ad97, specular: 0x262d2e, shininess: 18, vertexColors: true }, .039);
  const roof = lambert({ map: paint('#454d49', '#a68c6b51', [5, 2]) });
  const wood = lambert({ map: paint('#7d6151', '#39342b5b', [3, 1]) });
  const enamel = lambert({ map: paint('#46635a', '#d6c4a450', [2, 1]) });
  const metal = lambert({ color: 0x343d38 });
  const zinc = lambert({ color: 0x758179 });
  const brass = lambert({ color: 0xb58e58 });
  const red = lambert({ color: 0xa24639 });
  const course = lambert({ color: 0x405460 });
  const fabric = lambert({ map: paint('#62715a', '#d0b98c2f') });
  const paper = lambert({ color: 0xe8d7ab });
  const glow = new THREE.MeshBasicMaterial({ color: 0xf9ca85 });
  const glass = new THREE.MeshPhongMaterial({ color: 0x97bcc0, transparent: true, opacity: .4, side: THREE.DoubleSide, shininess: 80, depthWrite: false });
  const footprints: Box[] = [];
  const bulletBoxes: Box[] = [];
  const spotMeshes = new Map<Season3Point, THREE.Object3D>();
  const sites: { group: THREE.Group; center: Vec2; bounds: THREE.Box3 }[] = [];

  const section = (center: Vec2, name: string) => {
    const group = new THREE.Group();
    group.name = name;
    group.position.set(center.x, 0, center.z);
    scene.add(group);
    const chunks = new Map<THREE.Material, THREE.BufferGeometry[]>();
    const batch = (geo: THREE.BufferGeometry, mat: THREE.Material, owner?: THREE.Group) => {
      if (owner) { owner.add(new THREE.Mesh(geo, mat)); return; }
      const pieces = chunks.get(mat) ?? [];
      pieces.push(geo);
      chunks.set(mat, pieces);
    };
    const collider = (x: number, y: number, z: number, w: number, h: number, d: number): Box => ({
      minX: center.x + x - w / 2, maxX: center.x + x + w / 2, minZ: center.z + z - d / 2, maxZ: center.z + z + d / 2,
      minY: y - h / 2, maxY: y + h / 2,
    });
    const box = (x: number, y: number, z: number, w: number, h: number, d: number, mat: THREE.Material, hit = false, owner?: THREE.Group) => {
      batch(new THREE.BoxGeometry(w, h, d).translate(x, y, z), mat, owner);
      if (hit) boxes.push(collider(x, y, z, w, h, d));
    };
    const lintel = (x: number, z: number, w: number, h: number, bottom: number, mat: THREE.Material) => {
      box(x, bottom + h / 2, z, w, h, .23, mat);
      bulletBoxes.push(collider(x, bottom + h / 2, z, w, h, .23));
    };
    const front = (z: number, h: number, mat: THREE.Material, openings: readonly { x: number; w: number; top: number; sill?: number }[], edge: number) => {
      let x = -edge;
      for (const o of openings) {
        const a = o.x - o.w / 2, b = o.x + o.w / 2;
        box((x + a) / 2, h / 2, z, a - x, h, .24, mat, true);
        lintel(o.x, z, o.w, h - o.top, o.top, mat);
        if (o.sill) {
          box(o.x, o.sill / 2, z, o.w, o.sill, .24, mat, true);
          const paneHeight = o.top - o.sill;
          const pane = new THREE.Mesh(new THREE.PlaneGeometry(o.w - .06, paneHeight - .05), glass);
          pane.position.set(o.x, o.sill + paneHeight / 2, z);
          group.add(pane);
          ballistics.register(pane, true);
          for (const dx of [-o.w / 2, 0, o.w / 2]) box(o.x + dx, o.sill + paneHeight / 2, z + .06, .058, paneHeight, .14, zinc);
          box(o.x, o.sill, z + .12, o.w + .13, .061, .32, zinc);
        }
        x = b;
      }
      box((x + edge) / 2, h / 2, z, edge - x, h, .24, mat, true);
    };
    const shell = (w: number, depth: number, h: number, mat: THREE.Material, openings: Parameters<typeof front>[3]) => {
      const edge = w / 2, a = depth / 2;
      for (const s of [-1, 1]) box(s * edge, h / 2, 0, .24, h, depth, mat, true);
      box(0, h / 2, -a, w, h, .24, mat, true);
      box(0, h + .084, 0, w + .45, .17, depth + .5, roof);
      for (const s of [-1, 1]) box(0, h + .2, s * a, w + .46, .16, .2, zinc);
      front(a, h, mat, openings, edge);
      footprints.push({ minX: center.x - edge, maxX: center.x + edge, minZ: center.z - a, maxZ: center.z + a });
    };
    const floor = (w: number, depth: number, contact: readonly Box[], lights: Parameters<typeof roomFloor>[3]) => {
      batch(roomFloor(w, depth, contact, lights).rotateX(-Math.PI / 2).translate(0, F, 0), ground);
    };
    const sign = (title: string, x: number, y: number, z: number, width: number, color = '#30463d', yaw = 0) => {
      const map = canvasTex(288, 56, (c, w, h) => {
        c.fillStyle = color; c.fillRect(0, 0, w, h); c.strokeStyle = '#d4c5a1'; c.strokeRect(4, 4, w - 8, h - 8);
        c.font = '700 26px sans-serif'; c.fillStyle = '#ede0be'; c.textAlign = 'center';
        c.fillText(title, w / 2, 38, w - 18);
        c.fillStyle = '#322a2554';
        for (let i = 0; i < 60; i++) c.fillRect(r() * w, r() * h, 1.6, 1.4);
      });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, width * .194), new THREE.MeshBasicMaterial({ map }));
      mesh.position.set(x, y, z); mesh.rotation.y = yaw; group.add(mesh);
    };
    const desk = (x: number, z: number, w = 1.4, d = .66) => {
      box(x, .462, z, w - .15, .77, d - .14, wood, true);
      box(x, .86, z, w, .085, d, wood);
      for (const side of [-1, 1]) box(x + side * (w / 2 - .08), .1, z, .08, .16, d - .02, metal);
    };
    const paperAt = (id: Season3Point, y = .913) => {
      const p = CASE_POSITIONS[id], x = p.x - center.x, z = p.z - center.z;
      box(x, y, z, .26, .012, .32, paper);
      for (const q of [-.08, -.025, .035]) box(x + .002, y + .009, z + q, .174, .004, .011, metal);
    };
    const pipe = (x: number, y: number, z: number, length: number, angle: number, mat = enamel, radius = .12) => {
      const geometry = new THREE.CylinderGeometry(radius, radius, length, 9);
      if (angle) geometry.rotateZ(angle);
      batch(geometry.translate(x, y, z), mat);
      for (const side of [-1, 1]) {
        const collar = new THREE.CylinderGeometry(radius * 1.2, radius * 1.2, .13, 9);
        if (angle) collar.rotateZ(angle);
        batch(collar.translate(x - Math.sin(angle) * side * length * .39, y + Math.cos(angle) * side * length * .39, z), zinc);
      }
    };
    const finish = () => {
      const fixed = new THREE.Group();
      group.add(fixed);
      for (const [mat, pieces] of chunks) {
        const mesh = new THREE.Mesh(mergeGeometries(pieces)!, mat);
        if (mat === ground) mesh.userData.castShadow = false;
        fixed.add(mesh);
        pieces.forEach(geo => geo.dispose());
      }
      freezeTransforms(fixed);
      const bounds = new THREE.Box3().setFromObject(group).expandByScalar(.3);
      sites.push({ group, center, bounds });
    };
    return { group, box, pipe, front, shell, floor, sign, desk, paperAt, collider, finish };
  };

  const outside = new THREE.Group();
  outside.name = 'Почтовый ящик у дома Зои';
  const mailbox = CASE_POSITIONS.letter;
  outside.position.set(mailbox.x, 0, mailbox.z);
  scene.add(outside);
  const localBox = (mat: THREE.Material, x: number, y: number, z: number, w: number, h: number, d: number) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z); outside.add(mesh);
    return mesh;
  };
  localBox(metal, 0, .53, -.11, .08, .98, .081);
  localBox(course, 0, 1.08, 0, .47, .40, .31);
  localBox(metal, 0, 1.19, .164, .36, .037, .03);
  const letterPaper = localBox(paper, -.021, 1.17, .21, .189, .022, .151);
  letterPaper.rotation.x = -.26;
  spotMeshes.set('letter', letterPaper);
  freezeTransforms(outside);

  {
    const p = section(POST_OFFICE, 'Почтовое отделение № 04');
    p.shell(17.4, 11.4, 3.25, brick, [
      { x: -6.77, w: 1.79, top: 2.45, sill: .85 },
      { x: -3.7, w: 1.73, top: 2.31 },
      { x: .30, w: 2.33, top: 2.45, sill: .84 },
      { x: 5.73, w: 2.20, top: 2.45, sill: .84 },
    ]);
    p.floor(17.4, 11.4, [{ minX: -.6, maxX: .85, minZ: -1.94, maxZ: -1.15 }, { minX: -7.4, maxX: -5.9, minZ: .01, maxZ: .83 }], [
      { x: -3.44, z: 4.29, width: 1.32, depth: 1.65, tint: [.15, .17, .24] },
      { x: 3.2, z: 1.8, width: 3.4, depth: 2.6, tint: [.22, .14, .08] },
    ]);
    p.sign('ПОЧТА · 04', -3.6, 2.87, 5.84, 3.78, '#344b64');
    p.sign('ВЫДАЧА', -4.4, 2.22, -1.45, 1.48);
    p.sign('СОРТИРОВКА', 3.33, 2.16, -5.554, 2.28);
    p.box(-3.7, 2.65, 6.16, 2.65, .123, 1.07, roof);
    p.box(-4.24, .055, 6.06, 3.58, .10, .63, zinc);
    for (const x of [-4.7, -2.71]) p.box(x, 1.31, 6.51, .068, 2.62, .068, metal);
    p.desk(-4.15, 1.12, 1.75);
    p.paperAt('counter');
    p.desk(-6.87, .26, 1.2);
    p.paperAt('receipt');
    p.desk(5.76, 2.19, 1.39);
    p.paperAt('bag-tag');
    p.desk(4.46, -4.88, 1.35);
    p.paperAt('timecard');
    p.desk(-.53, -1.64, 2.05, .95);
    for (const [x, mat] of [[-1.02, course], [-.55, zinc], [-.08, fabric]] as const) {
      p.box(x, 1.04, -1.62, .36, .28, .59, mat);
      p.box(x + .07, 1.185, -1.54, .12, .018, .15, paper);
    }
    for (const x of [-7.6, 2.31, 6.79]) {
      p.box(x, 1.06, -4.65, 1.38, 2.03, .51, enamel, true);
      for (let j = 0; j < 4; j++) {
        const y = .29 + j * .46;
        p.box(x, y, -4.36, 1.37, .062, .12, zinc);
        for (const dx of [-.4, -.07, .37]) p.box(x + dx, y + .103, -4.48, .19, .15 + (j % 2) * .09, .3, j % 2 ? paper : wood);
      }
    }
    for (const x of [-5.7, 2.9]) {
      p.box(x, 2.89, .25, .86, .13, .25, metal);
      p.box(x, 2.807, .25, .733, .039, .181, glow);
    }
    p.finish();
  }

  const doors = new Map<'front' | 'drain' | 'archive', { box: Box; model: THREE.Group; lift: number }>();
  {
    const p = section(WATERWORKS, 'Водомерная станция');
    p.shell(18.8, 14.8, 3.58, plaster, [
      { x: -6.28, w: 1.68, top: 2.58, sill: .94 },
      { x: -2.93, w: 2.08, top: 2.53 },
      { x: .84, w: 1.73, top: 2.58, sill: .94 },
      { x: 4.85, w: 1.27, top: 1.46 },
    ]);
    p.floor(18.8, 14.8, [{ minX: -5.05, maxX: -1.87, minZ: -1.25, maxZ: .58 }, { minX: -.36, maxX: 3.32, minZ: -.20, maxZ: 1.24 }], [
      { x: -2.6, z: 5.92, width: 1.94, depth: 2.77, tint: [.20, .17, .11] },
      { x: 4.1, z: -5.25, width: 2.32, depth: 2, tint: [.11, .17, .24] },
    ]);
    p.sign('ВОДОМЕРНАЯ', -3.15, 3.10, 7.58, 3.58);
    p.sign('ЛИВНЁВКА', 4.91, 1.74, 7.57, 1.39, '#524b34');
    p.sign('АРХИВ', 4.39, 2.73, -3.16, 1.43, '#3a464c');
    p.box(-2.92, 2.79, 7.96, 3.02, .12, 1.04, roof);
    p.front(-3.33, 3.28, brick, [{ x: 4.39, w: 1.47, top: 2.18 }], 9.34);
    const shutter = (id: 'front' | 'drain' | 'archive', x: number, z: number, w: number, h: number) => {
      const model = new THREE.Group();
      model.name = `Затвор · ${id}`;
      p.group.add(model);
      if (id === 'front') {
        for (let i = 0; i < 9; i++) p.box(x - (w - .14) / 2 + i * (w - .14) / 8, h / 2, z, .052, h, .092, metal, false, model);
        for (const y of [.19, h - .17]) p.box(x, y, z, w, .088, .113, zinc, false, model);
      } else {
        p.box(x, h / 2, z, w, h, .112, id === 'drain' ? metal : enamel, false, model);
        for (const y of [.24, h - .31]) p.box(x, y, z + .068, w - .10, .063, .105, zinc, false, model);
      }
      p.box(x + w * .36, .88, z + .108, .101, .094, .197, red, false, model);
      const box = p.collider(x, h / 2, z, w, h, .17);
      boxes.push(box);
      doors.set(id, { box, model, lift: h + .13 });
      spotMeshes.set(id === 'archive' ? 'archive' : id, model);
    };
    shutter('front', -2.93, 7.4, 2.08, 2.53);
    shutter('drain', 4.85, 7.4, 1.27, 1.46);
    shutter('archive', 4.39, -3.33, 1.47, 2.18);
    p.box(4.85, .04, 7.84, 1.48, .073, .81, metal);
    p.box(-3.95, .55, .20, 1.45, .95, .76, enamel, true);
    p.box(-3.95, 1.02, .19, 1.50, .103, .79, zinc);
    for (const x of [-4.31, -3.58]) {
      p.box(x, 1.126, .16, .32, .09, .30, metal);
      p.box(x, 1.181, .16, .26, .015, .23, brass);
      p.box(x, 1.202, .205, .056, .023, .108, red);
    }
    p.pipe(1.43, 1.08, .44, 3.24, Math.PI / 2, enamel, .29);
    for (const x of [.02, 2.77]) {
      p.box(x, .45, .44, .52, .78, .67, zinc, true);
      p.pipe(x, 1.69, .44, 1.27, 0, zinc, .106);
    }
    p.pipe(0, 2.86, -2.52, 11.1, Math.PI / 2, enamel, .132);
    p.pipe(-6.3, 1.63, -2.52, 2.41, 0, enamel, .15);
    p.desk(4.37, -5.54, 1.59);
    p.paperAt('archive');
    p.desk(2.27, -2.51, 1.14);
    p.box(2.27, .934, -2.55, .31, .07, .344, metal);
    p.box(2.27, .99, -2.54, .163, .016, .238, paper);
    for (const x of [-6.65, .94, 7.23]) {
      p.box(x, 2.83, -5.73, .8, .09, .39, metal);
      p.box(x, 2.766, -5.73, .67, .042, .31, glow);
    }
    p.finish();
  }

  const lamp = new THREE.PointLight(0xdab37c, 12, 10, 1.33);
  lamp.name = 'Свет дежурного';
  lamp.visible = false;
  scene.add(lamp);
  const setOpen = (id: 'front' | 'drain' | 'archive', open: boolean) => {
    const { box, model, lift } = doors.get(id)!;
    const i = boxes.indexOf(box);
    if (open && i >= 0) boxes.splice(i, 1);
    if (!open && i < 0) boxes.push(box);
    model.position.y = open ? lift : 0;
    model.visible = !open;
  };
  const spots = (Object.keys(CASE_POSITIONS) as Season3Point[]).map<Spot>(id => ({
    id: `case:${id}`, kind: 'case', room: 'A', at: CASE_POSITIONS[id], title: TITLES[id], text: '', mesh: spotMeshes.get(id) ?? null,
  }));
  const setProgress = (progress: Season3Progress, available: boolean) => {
    letterPaper.visible = available && progress.step === 'letter';
    setOpen('front', progress.route === 'front');
    setOpen('drain', progress.route === 'drain');
    setOpen('archive', progress.step === 'archive' || progress.step === 'reply' || progress.step === 'complete');
  };
  return {
    spots, footprints, bulletBoxes, setProgress,
    inside(p: Vec2) { return footprints.some(b => p.x > b.minX && p.x < b.maxX && p.z > b.minZ && p.z < b.maxZ); },
    throughDrain(p: Vec2) {
      return !doors.get('drain')!.model.visible && Math.abs(p.x - CASE_POSITIONS.drain.x) < .63 && Math.abs(p.z - 43.4) < .53;
    },
    update(camera: THREE.Vector3, streetVisible: boolean, view: THREE.Frustum | null) {
      outside.visible = streetVisible && (camera.x - mailbox.x) ** 2 + (camera.z - mailbox.z) ** 2 < 27 ** 2;
      for (const site of sites) site.group.visible = streetVisible && (!view || view.intersectsBox(site.bounds))
        && (camera.x - site.center.x) ** 2 + (camera.z - site.center.z) ** 2 < (view ? 67 : 125) ** 2;
      const inPost = Math.abs(camera.x - POST_OFFICE.x) < 8.7 && Math.abs(camera.z - POST_OFFICE.z) < 5.7;
      const inWater = Math.abs(camera.x - WATERWORKS.x) < 9.4 && Math.abs(camera.z - WATERWORKS.z) < 7.43;
      lamp.visible = streetVisible && (inPost || inWater);
      if (inPost) { lamp.position.set(-2.3, 2.56, 36.64); lamp.color.setHex(0xe6bc80); }
      else if (inWater) { lamp.position.set(35.27, 2.58, 34.07); lamp.color.setHex(0xb9dade); }
    },
  };
}
