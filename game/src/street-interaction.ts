import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Ballistics } from './ballistics';
import type { Vec2 } from './config';
import { canvasTex, freezeTransforms } from './gfx';
import type { Spot } from './homes';
import { rng, type Box } from './logic';
import { CIRCUITS, DISTRICTS, FIXTURES, GLASS, type Reward, type StreetKind } from './street-sites';

export const BOTTLE_LIMIT = 3;
export interface StreetState { bottles: number; searched: string[]; powered: string[]; moved: string[]; serviceOpen: boolean }
interface Fixture {
  id: string; kind: StreetKind; title: string; at: Vec2; position: Vec2; district: number;
  reward?: Reward; note?: string; yaw?: number;
}
interface Doorway { at: Vec2; box: Box; setOpen(open: boolean): void }

export function readStreetState(raw: unknown): StreetState {
  const data = (raw && typeof raw === 'object' ? raw : {}) as Partial<StreetState>;
  const keys = (values: unknown) => Array.isArray(values) ? [...new Set(values.filter((value): value is string => typeof value === 'string'))].slice(0, 112) : [];
  const bottles = Number.isFinite(data.bottles) ? THREE.MathUtils.clamp(Math.trunc(data.bottles!), 0, BOTTLE_LIMIT) : 0;
  return { bottles, searched: keys(data.searched), powered: keys(data.powered), moved: keys(data.moved), serviceOpen: data.serviceOpen === true };
}

const directions = (point: Vec2, yaw: number, length: number): Vec2 => ({ x: point.x + Math.sin(yaw) * length, z: point.z + Math.cos(yaw) * length });
const CART_MOVE = 1.57;

export function buildStreetInteractions(scene: THREE.Scene, boxes: Box[], doorway: Doorway, ballistics: Ballistics) {
  const districts = DISTRICTS.map(({ name }) => {
    const root = new THREE.Group();
    root.name = `Взаимодействия · ${name}`;
    scene.add(root);
    return root;
  });
  const metal = new THREE.MeshLambertMaterial({ vertexColors: true });
  const scraps = new THREE.MeshPhongMaterial({ color: 0x99b9b5, emissive: 0x111c20, shininess: 64, specular: 0xabc7cc, side: THREE.DoubleSide });
  const geometry = (color: number, x: number, y: number, z: number, w: number, h: number, d: number) => {
    const g = new THREE.BoxGeometry(w, h, d).translate(x, y, z);
    const tint = new THREE.Color(color), c = new Float32Array(g.attributes.position.count * 3);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const shade = p.getY(i) > y ? 1 : .71;
      c.set([tint.r * shade, tint.g * shade, tint.b * shade], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    return g;
  };
  const joined = (...parts: THREE.BufferGeometry[]) => {
    const mesh = new THREE.Mesh(mergeGeometries(parts)!, metal);
    parts.forEach(part => part.dispose());
    return mesh;
  };
  const bottle = new THREE.LatheGeometry([
    new THREE.Vector2(0, 0), new THREE.Vector2(.05, 0), new THREE.Vector2(.056, .015), new THREE.Vector2(.055, .155),
    new THREE.Vector2(.023, .193), new THREE.Vector2(.021, .255), new THREE.Vector2(.026, .259), new THREE.Vector2(.026, .27),
    new THREE.Vector2(.017, .27), new THREE.Vector2(.017, .258),
  ], 9);
  const glass = new THREE.MeshPhongMaterial({ color: 0x456c46, shininess: 73, specular: 0xb4c9ad });
  const random = rng(66027);
  const fixtures = new Map<string, Fixture>();
  const models = new Map<string, { root: THREE.Group; moving?: THREE.Object3D }>();
  const bodies: THREE.BufferGeometry[][] = DISTRICTS.map(() => []);
  const carts = new Map<string, { initial: Box; shifted: Box; current: Box }>();
  const alarms = new Map<string, number>();
  const recharging = new Map<string, number>();
  const spots: Spot[] = [];
  for (const [id, kind, title, district, x, z, yaw = 0, reward, note] of FIXTURES) {
    const position = { x, z };
    const reach = kind === 'cover' ? .72 : kind === 'stash' ? .36 : kind === 'cart' ? CART_MOVE / 2 : .19;
    let at = directions(position, yaw, reach);
    if (kind === 'cart') at = directions(at, yaw - Math.PI / 2, .99);
    const fixture: Fixture = { id, kind, title, at, position, district, yaw, reward, note };
    fixtures.set(id, fixture);
    const root = new THREE.Group();
    root.name = id;
    root.position.set(x, .073, z);
    root.rotation.y = yaw;
    districts[district].add(root);
    let moving: THREE.Object3D | undefined;
    if (kind === 'stash') {
      root.add(joined(
        geometry(0x373c34, 0, .081, 0, .84, .085, .46),
        geometry(0x58605a, -.386, .29, 0, .069, .389, .46),
        geometry(0x58605a, .386, .29, 0, .069, .389, .46),
        geometry(0x515950, 0, .29, .204, .724, .39, .052),
        geometry(0x515950, 0, .29, -.204, .724, .39, .052),
        geometry(0x333832, 0, .158, -.017, .713, .02, .335),
        geometry(0x704d3b, -.32, .031, 0, .11, .062, .44),
        geometry(0x704d3b, .32, .031, 0, .11, .062, .44),
      ));
      const lid = new THREE.Group();
      lid.position.set(0, .52, -.23);
      lid.add(joined(geometry(0x68756a, 0, 0, .23, .89, .07, .49), geometry(0xc8ab71, 0, -.023, .476, .17, .08, .056)));
      root.add(lid);
      moving = lid;
    } else if (kind === 'bottles') {
      const rack = joined(
        geometry(0x5c4231, 0, .05, 0, .63, .09, .37),
        geometry(0x766045, 0, .11, -.176, .63, .12, .036),
        geometry(0x766045, 0, .11, .176, .63, .12, .036),
        geometry(0x68523a, -.30, .116, 0, .035, .13, .37),
        geometry(0x68523a, .30, .116, 0, .035, .13, .37),
      );
      const pack = new THREE.InstancedMesh(bottle, glass, 4);
      for (let j = 0; j < 4; j++) pack.setMatrixAt(j, new THREE.Matrix4().makeTranslation(-.21 + j * .14, .10, (j % 2) * .14 - .07));
      pack.instanceMatrix.needsUpdate = true;
      root.add(rack, pack);
      moving = pack;
    } else if (kind === 'switch') {
      root.add(joined(
        geometry(0x35403c, 0, .68, -.10, .09, 1.44, .08),
        geometry(0x585651, 0, 1.23, 0, .43, .49, .16),
        geometry(0x302e29, 0, 1.22, .083, .37, .42, .023),
        geometry(0xc5aa54, -.104, 1.296, .104, .036, .185, .012),
        geometry(0xc5aa54, .104, 1.296, .104, .036, .185, .012),
      ));
      moving = joined(geometry(0xa7a096, 0, 0, .083, .081, .06, .156));
      moving.position.set(0, 1.19, .098);
      root.add(moving);
    } else if (kind === 'cover') {
      const width = .87, depth = .73, h = 1.98;
      root.add(joined(
        geometry(0x535e56, -.42, h / 2, 0, .09, h, depth),
        geometry(0x49574e, .42, h / 2, 0, .09, h, depth),
        geometry(0x404d43, 0, h / 2, -.356, width, h, .057),
        geometry(0x667466, 0, h, 0, width, .065, depth),
        geometry(0x526253, 0, .577, .351, width, 1.15, .047),
        geometry(0x586a5b, 0, 1.705, .351, width, .551, .047),
        geometry(0x394542, -.30, 1.285, .351, .23, .26, .04),
        geometry(0x394542, .30, 1.285, .351, .23, .26, .04),
        geometry(0xb6a083, .19, 1.064, .385, .035, .12, .033),
      ));
    } else if (kind === 'aid') {
      root.add(joined(
        geometry(0x57655a, 0, .25, -.045, .12, .48, .11),
        geometry(0xd6d1bb, 0, .52, 0, .52, .33, .25),
        geometry(0x69675b, 0, .65, .04, .19, .041, .25),
      ));
      const lid = new THREE.Group();
      lid.position.set(0, .52, .128);
      lid.add(joined(
        geometry(0xe8dfcc, 0, 0, .019, .51, .315, .045),
        geometry(0xa74539, 0, 0, .047, .162, .051, .013),
        geometry(0xa74539, 0, 0, .048, .051, .161, .015),
      ));
      root.add(lid);
      moving = lid;
    } else if (kind === 'tap') {
      root.add(joined(
        geometry(0x3a4e48, 0, .34, -.05, .42, .64, .24),
        geometry(0x7c9282, 0, .72, -.02, .42, .12, .31),
        geometry(0x9b9b80, 0, .66, .184, .091, .082, .23),
        geometry(0x929476, 0, .599, .27, .091, .139, .078),
        geometry(0x3d573e, 0, .26, .166, .28, .055, .30),
      ));
      moving = joined(geometry(0xa85543, 0, .817, .16, .247, .034, .065));
      root.add(moving);
    } else if (kind === 'bell') {
      root.add(joined(
        geometry(0x3d4743, 0, .59, -.05, .13, 1.12, .12),
        geometry(0x49574c, 0, 1.13, .05, .36, .36, .22),
        geometry(0xb59959, 0, 1.18, .166, .266, .16, .035),
        geometry(0x29342e, 0, .96, .156, .293, .15, .064),
      ));
      moving = joined(geometry(0xb2573c, 0, 0, .029, .085, .23, .063));
      moving.position.set(0, 1.03, .196);
      root.add(moving);
    } else if (kind === 'listen') {
      const edges = [-.24, -.12, 0, .12, .24].map(offset => geometry(0x343c36, offset, .58, .113, .058, .45, .055));
      root.add(joined(
        geometry(0x666a5d, 0, .575, 0, .71, .58, .217),
        geometry(0x252f28, 0, .58, .102, .57, .455, .024),
        geometry(0x4a554a, 0, .235, -.014, .64, .16, .24),
        ...edges,
      ));
    } else if (kind === 'cart') {
      root.add(joined(
        geometry(0x757264, -.37, .04, CART_MOVE / 2, .085, .043, CART_MOVE + .67),
        geometry(0x757264, .37, .04, CART_MOVE / 2, .085, .043, CART_MOVE + .67),
        geometry(0x535d51, -.88, .41, CART_MOVE / 2, .08, .79, .12),
        geometry(0xa27f51, -.88, .82, CART_MOVE / 2, .23, .057, .15),
      ));
      moving = joined(
        geometry(0x587267, 0, .23, 0, 1.09, .16, .77),
        geometry(0x948f72, 0, .319, -.014, 1.05, .032, .7),
        geometry(0x576b61, -.5, .64, -.335, .058, .70, .086),
        geometry(0x576b61, .5, .64, -.335, .058, .70, .086),
        geometry(0x798579, 0, 1.015, -.335, 1.08, .089, .086),
        geometry(0x2b342d, -.4, .12, -.261, .141, .20, .13),
        geometry(0x2b342d, .4, .12, -.261, .141, .20, .13),
        geometry(0x2b342d, -.4, .12, .252, .141, .20, .13),
        geometry(0x2b342d, .4, .12, .252, .141, .20, .13),
      );
      root.add(moving);
      const turn = Math.abs(Math.sin(yaw)) > .7;
      const w = turn ? .39 : .55, d = turn ? .55 : .39;
      const makeBox = (p: Vec2): Box => ({ minX: p.x - w, maxX: p.x + w, minZ: p.z - d, maxZ: p.z + d, maxY: 1.10 });
      const initial = makeBox(position), shifted = makeBox(directions(position, yaw, CART_MOVE));
      carts.set(id, { initial, shifted, current: initial });
      boxes.push(initial);
    }
    if (kind === 'cover' || kind === 'stash') {
      const sideways = Math.abs(Math.sin(yaw)) > .7;
      const w = sideways ? (kind === 'cover' ? .36 : .25) : .44;
      const d = sideways ? .44 : (kind === 'cover' ? .36 : .25);
      boxes.push({ minX:x-w, maxX:x+w, minZ:z-d, maxZ:z+d, maxY: kind === 'cover' ? 2.04 : .58 });
    }
    root.updateMatrix();
    const body = root.children[0] as THREE.Mesh<THREE.BufferGeometry>;
    bodies[district].push(body.geometry.applyMatrix4(root.matrix));
    body.removeFromParent();
    root.userData.kind = kind;
    models.set(id, { root, moving });
    spots.push({ id, kind: 'street', room: 'A', at, title, text: note ?? '', mesh: root });
  }

  const service: Fixture = { id: 'shop-service', kind: 'door', title: 'Служебная дверь', at: doorway.at, position: doorway.at, district: 1 };
  fixtures.set(service.id, service);
  const gate = new THREE.Group();
  gate.name = service.id;
  gate.position.set(doorway.at.x, .07, doorway.box.maxZ - .018);
  gate.add(joined(
    geometry(0x425450, .62, 1.017, 0, 1.217, 2.034, .092),
    geometry(0x6d7164, .62, 1.03, 0, 1.17, .071, .109),
    geometry(0x6d7164, .13, 1, 0, .062, 1.93, .109),
    geometry(0x6d7164, 1.1, 1, 0, .062, 1.93, .109),
    geometry(0xc2a276, 1.01, .99, 0, .103, .051, .19),
    geometry(0xd8ba80, .62, 1.6, -.051, .33, .17, .016),
  ));
  districts[1].add(gate);
  spots.push({ id: service.id, kind: 'street', room: 'A', at: service.at, title: service.title, text: '', mesh: gate });

  for (const [i, patch] of GLASS.entries()) {
    const positions: number[] = [];
    for (let j = 0; j < 42; j++) {
      const x = patch.x + (random() - .5) * patch.w * .88, z = patch.z + (random() - .5) * patch.d * .91;
      const angle = random() * Math.PI * 2, size = .018 + random() * .084;
      const y = .078 + random() * .021;
      for (let corner = 0; corner < 3; corner++) {
        const a = angle + corner * 2.094;
        positions.push(x + Math.cos(a) * size * (corner === 0 ? 1.5 : 1), y + corner * .003, z + Math.sin(a) * size);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, scraps);
    mesh.name = `Стекло · ${i + 1}`;
    mesh.userData.castShadow = false;
    districts[patch.district].add(mesh);
    freezeTransforms(mesh);
  }

  const glowMap = canvasTex(64, 64, (g) => {
    const glow = g.createRadialGradient(32, 32, .5, 32, 32, 31);
    glow.addColorStop(0, '#fffbe69d'); glow.addColorStop(.37, '#ffedba6b');
    glow.addColorStop(1, '#ffecc100');
    g.fillStyle = glow; g.fillRect(0, 0, 64, 64);
  });
  const practicals = CIRCUITS.map(circuit => {
    const spill = new THREE.Mesh(new THREE.PlaneGeometry(circuit.width, circuit.width * .83).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: glowMap, color: circuit.color, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: .44 }));
    spill.position.set(circuit.x, circuit.floor, circuit.z);
    spill.visible = false;
    spill.name = `Свет · ${circuit.id}`;
    scene.add(spill);
    freezeTransforms(spill);
    const { district } = circuit;
    const mounted = district === 1;
    const support = circuit.y - circuit.floor;
    const stand = joined(
      geometry(0x323c36, 0, mounted ? .21 : -support / 2, -.139, .059, mounted ? .49 : support, .063),
      geometry(0x4c5550, 0, .056, 0, .5, .12, .32),
      geometry(0x343b36, 0, -.025, 0, .57, .083, .38),
    );
    stand.position.set(circuit.x, circuit.y, circuit.z);
    districts[district].add(stand);
    stand.updateMatrix();
    bodies[district].push(stand.geometry.applyMatrix4(stand.matrix));
    stand.removeFromParent();
    const emitter = new THREE.Mesh(new THREE.PlaneGeometry(.44, .245).rotateX(Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x373a32 }));
    emitter.position.set(circuit.x, circuit.y - .068, circuit.z);
    districts[district].add(emitter);
    freezeTransforms(emitter);
    return { ...circuit, spill, emitter };
  });
  bodies.forEach((parts, district) => {
    const batch = joined(...parts);
    districts[district].add(batch);
    freezeTransforms(batch);
  });
  const lamp = new THREE.PointLight(0xffb76c, 0, 9, 1.41);
  lamp.name = 'Свет от щитков';
  lamp.visible = false;
  scene.add(lamp);

  const tossed = new THREE.Mesh(bottle, glass);
  tossed.name = 'Брошенная бутылка';
  tossed.visible = false;
  tossed.userData.castShadow = false;
  scene.add(tossed);
  const velocity = new THREE.Vector3(), next = new THREE.Vector3(), delta = new THREE.Vector3();
  const ray = new THREE.Ray(), hit = new THREE.Vector3();
  let flight = 0, age = 0, gateAngle = 0;
  let state = readStreetState(null);

  const sync = (value: StreetState, instant = false) => {
    state = value;
    doorway.setOpen(value.serviceOpen);
    if (instant) gate.rotation.y = gateAngle = value.serviceOpen ? .03 : Math.PI / 2;
    for (const [id, { moving }] of models) {
      if (!moving) continue;
      const kind = fixtures.get(id)!.kind;
      if (kind === 'bottles') (moving as THREE.InstancedMesh).count = state.searched.includes(id) ? 3 : 4;
      else if (kind === 'cart') {
        const cart = carts.get(id)!;
        const shifted = state.moved.includes(id);
        const bounds = shifted ? cart.shifted : cart.initial;
        if (bounds !== cart.current) {
          const index = boxes.indexOf(cart.current);
          if (index >= 0) boxes.splice(index, 1, bounds);
          cart.current = bounds;
        }
        if (instant) moving.position.z = shifted ? CART_MOVE : 0;
      }
      else if (instant) moving.rotation.x = targetAngle(id, kind);
    }
  };
  const targetAngle = (id: string, kind: StreetKind) => {
    if (kind === 'stash') return state.searched.includes(id) ? -1.2 : 0;
    if (kind === 'aid') return state.searched.includes(id) ? -1.17 : 0;
    if (kind === 'tap') return state.searched.includes(id) ? -.52 : .05;
    if (kind === 'bell') return alarms.has(id) ? -.69 : .08;
    return state.powered.includes(id) ? -.63 : .59;
  };
  return {
    spots, sync, fixture: (id: string) => fixtures.get(id),
    armed: (id: string) => alarms.has(id),
    setAlarm(id: string) {
      if (alarms.has(id)) { alarms.delete(id); return 'cancelled'; }
      if (recharging.has(id)) return 'waiting';
      alarms.set(id, 3.5);
      return 'armed';
    },
    checkCart(id: string, actors: readonly Vec2[]) {
      const cart = carts.get(id);
      if (!cart) return false;
      const a = cart.initial, b = cart.shifted;
      const l = Math.min(a.minX, b.minX), r = Math.max(a.maxX, b.maxX);
      const n = Math.min(a.minZ, b.minZ), f = Math.max(a.maxZ, b.maxZ);
      return !actors.some(p => p.x > l - .32 && p.x < r + .32 && p.z > n - .32 && p.z < f + .32);
    },
    takeRinging(dt: number): Vec2 | null {
      for (const [id, rest] of recharging) {
        if (rest > dt) recharging.set(id, rest - dt); else recharging.delete(id);
      }
      for (const [id, rest] of alarms) {
        if (rest > dt) { alarms.set(id, rest - dt); continue; }
        alarms.delete(id);
        recharging.set(id, 10);
        return fixtures.get(id)!.position;
      }
      return null;
    },
    onGlass(p: Vec2, floor: number) {
      return floor < .18 && GLASS.some(g => Math.abs(p.x - g.x) < g.w * .5 && Math.abs(p.z - g.z) < g.d * .5);
    },
    lit(p: Vec2, floor: number) {
      return floor < .38 && practicals.some(c => state.powered.includes(c.id) && Math.hypot(p.x - c.x, p.z - c.z) < c.width * .47);
    },
    throw(from: THREE.Vector3, direction: THREE.Vector3) {
      if (flight > 0) return false;
      tossed.position.copy(from).addScaledVector(direction, .15);
      tossed.rotation.set(.25, 0, 0);
      velocity.copy(direction).multiplyScalar(12.6);
      velocity.y = Math.max(-2, Math.min(5.5, velocity.y + 2.25));
      tossed.visible = true;
      flight = 1.35;
      return true;
    },
    projectile(dt: number, floorAt: (p: Vec2, old: number) => number): Vec2 | null {
      if (flight <= 0) return null;
      flight -= dt;
      velocity.y -= 14 * dt;
      next.copy(tossed.position).addScaledVector(velocity, dt);
      delta.subVectors(next, tossed.position);
      const length = delta.length();
      ray.set(tossed.position, delta.divideScalar(length || 1));
      const trace = ballistics.trace(ray, length, boxes);
      const blocked = trace.pane || trace.distance < length;
      if (blocked || next.y < floorAt(next, 0) + .065 || flight <= 0) {
        if (blocked) ray.at(trace.distance, hit);
        else hit.copy(next);
        if (trace.pane) ballistics.damage(trace.pane, hit, ray.direction);
        tossed.visible = false;
        flight = 0;
        return { x: hit.x, z: hit.z };
      }
      tossed.position.copy(next);
      tossed.rotation.x += dt * 8;
      tossed.rotation.z += dt * 4;
      return null;
    },
    reset() { flight = 0; tossed.visible = false; alarms.clear(); recharging.clear(); },
    update(dt: number, camera: THREE.Vector3, streetVisible: boolean) {
      age += dt;
      for (const [i,district] of DISTRICTS.entries()) {
        const at = districts[i];
        at.visible = (streetVisible || i === 1) && (camera.x - district.x) ** 2 + (camera.z - district.z) ** 2 < 47 ** 2;
      }
      const rate = Math.min(1, dt * 12);
      gateAngle = THREE.MathUtils.lerp(gateAngle, state.serviceOpen ? .03 : Math.PI / 2, rate);
      gate.rotation.y = gateAngle;
      for (const [id, { root, moving }] of models) {
        if (!moving || root.userData.kind === 'bottles') continue;
        const k = root.parent?.visible ? rate : 1;
        if (root.userData.kind === 'cart') {
          const target = state.moved.includes(id) ? CART_MOVE : 0;
          moving.position.z = THREE.MathUtils.lerp(moving.position.z, target, k);
        } else {
          moving.rotation.x = THREE.MathUtils.lerp(moving.rotation.x, targetAngle(id, fixtures.get(id)!.kind), k);
        }
      }
      let closest: typeof practicals[number] | undefined;
      let best = 10.5 ** 2;
      for (const c of practicals) {
        const d = (camera.x - c.x) ** 2 + (camera.z - c.z) ** 2;
        const active = state.powered.includes(c.id) && (streetVisible || c.district === 1);
        c.spill.visible = active && d < 18 ** 2;
        c.emitter.material.color.setHex(active ? c.color : 0x373a32).multiplyScalar(active ? 2.3 : 1);
        if (active && d < best) { closest = c; best = d; }
      }
      lamp.visible = closest !== undefined;
      if (closest) {
        lamp.position.set(closest.x, closest.y, closest.z);
        lamp.color.setHex(closest.color);
        lamp.intensity = 14 * (1 - THREE.MathUtils.smoothstep(best, 6.7 ** 2, 10.5 ** 2));
        lamp.intensity *= .95 + Math.sin(age * 4.8) * .05;
      }
    },
    crossing(p: Vec2) {
      return p.x > doorway.box.minX - .49 && p.x < doorway.box.maxX + .49
        && p.z > doorway.box.minZ - .25 && p.z < doorway.box.maxZ + .25;
    },
  };
}
