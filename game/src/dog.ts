/**
 * Пёс-напарник: идёт рядом с игроком, а когда чует воспоминание — ведёт к нему по улицам,
 * ждёт и лает, если игрок отстал. Рядом с псом город не может стереть игрока.
 */
import * as THREE from 'three';
import { CFG, type Vec2 } from './config';
import { canvasTex, lambert } from './gfx';
import { clearWalk, resolveCircle, walkPath, type Box } from './logic';
import { surfaceGrain } from './surfaces';

export type DogState = 'follow' | 'lead' | 'wait' | 'point';

export class Dog {
  readonly mesh = new THREE.Group();
  pos: Vec2 = { x: 19.6, z: 26.5 };
  state: DogState = 'follow';
  /** Лай в этом кадре (для звука и подсказки). */
  barked = false;
  private heading = Math.PI;
  private legs: THREE.Group[] = [];
  private tail = new THREE.Group();
  private head = new THREE.Group();
  private gait = 0;
  private barkT = 2;
  private path: Vec2[] = [];
  private pathT = 0;
  private routeGoal: Vec2 | null = null;
  private stuckT = 0;
  private petT = 0;
  private flank = 1;
  floor = 0;

  get isPetting() { return this.petT > 0; }

  /** Игрок гладит Тузика: он замирает рядом и радуется. */
  pet() { this.petT = 2.4; this.path = []; this.barked = true; }

  constructor() {
    const coat = typeof document === 'undefined' ? null : canvasTex(128, 96, (c, w, h) => {
      surfaceGrain(c, w, h, [133, 88, 53], 52, .6);
      for (let i = 0; i < 325; i++) {
        const x = i * 37 % w, y = (i * 19 + (i >> 2)) % h;
        c.strokeStyle = i % 3 ? 'rgba(218,168,101,.19)' : 'rgba(45,29,19,.26)';
        c.lineWidth = .55;
        c.beginPath(); c.moveTo(x, y); c.lineTo(x + 1.7, y + 2.6 + i % 3); c.stroke();
      }
    });
    const fur = lambert({ map: coat, color: coat ? 0xffffff : 0x855835 });
    const belly = lambert({ map: coat, color: coat ? 0xffe5c9 : 0xa8845a, emissive: 0x26180c, emissiveIntensity: .6 });
    const dark = lambert({ color: 0x372720 });
    const eyes = new THREE.MeshPhongMaterial({ color: 0x1b120c, specular: 0x756253, shininess: 48 });
    const add = (to: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, rx = 0, rz = 0, sc?: [number, number, number]) => {
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(x, y, z); mesh.rotation.set(rx, 0, rz);
      if (sc) mesh.scale.set(...sc);
      mesh.castShadow = true;
      to.add(mesh);
      return mesh;
    };
    const Q = Math.PI / 2;
    // Туловище: грудь шире, круп уже, светлое брюхо.
    add(this.mesh, new THREE.CapsuleGeometry(0.19, 0.5, 5, 14), fur, 0, 0.6, 0, Q);
    add(this.mesh, new THREE.SphereGeometry(0.222, 15, 11), fur, 0, 0.623, 0.24, 0, 0, [1, 1.04, 1.29]);
    add(this.mesh, new THREE.SphereGeometry(0.19, 14, 10), fur, 0, 0.6, -0.265, 0, 0, [1, 1.06, 1.21]);
    add(this.mesh, new THREE.CapsuleGeometry(0.13, 0.45, 3, 8), belly, 0, 0.5, 0.02, Q);
    add(this.mesh, new THREE.CylinderGeometry(0.11, 0.15, 0.3, 9), fur, 0, 0.76, 0.42, 0.75);
    // Ошейник с жетоном.
    add(this.mesh, new THREE.TorusGeometry(0.125, 0.022, 6, 12), lambert({ color: 0xa8281e }), 0, 0.76, 0.43, 0.75 + Q);
    add(this.mesh, new THREE.CylinderGeometry(0.03, 0.03, 0.01, 8), new THREE.MeshBasicMaterial({ color: 0xe0c060 }), 0, 0.66, 0.53, Q);
    // Голова.
    this.head.position.set(0, 0.9, 0.55);
    add(this.head, new THREE.SphereGeometry(0.155, 16, 11), fur, 0, 0, 0, 0, 0, [1, 0.92, 1.13]);
    add(this.head, new THREE.SphereGeometry(0.096, 12, 9), belly, 0, -.047, .176, -.11, 0, [1, .72, 1.43]);
    add(this.head, new THREE.SphereGeometry(0.042, 10, 8), eyes, 0, -0.027, 0.295, 0, 0, [1.13, .79, .79]);
    add(this.head, new THREE.SphereGeometry(.068, 10, 8), dark, 0, -.099, .172, 0, 0, [1, .25, 1.31]);
    for (const s of [-1, 1]) {
      add(this.head, new THREE.ConeGeometry(0.065, 0.158, 9), dark, s * 0.097, 0.145, -0.03, -0.15, -s * 0.35, [1, 1, .66]);
      add(this.head, new THREE.SphereGeometry(.023, 9, 7), eyes, s * .079, .036, .136, 0, 0, [.87, .88, 1]);
    }
    const scar = new THREE.BufferGeometry(), vertices: number[] = [], indices: number[] = [];
    for (let i = 0; i <= 6; i++) {
      const k = i / 6, y = .117 - k * .151, mid = .033 + k * .076;
      const width = .002 + Math.sin(Math.PI * k) * .006;
      for (const x of [mid - width, mid + width]) {
        const z = Math.sqrt(.155 ** 2 - x * x - (y / .92) ** 2) * 1.13 + .002;
        vertices.push(x, y, z);
      }
      if (i) indices.push(i * 2 - 2, i * 2, i * 2 - 1, i * 2 - 1, i * 2, i * 2 + 1);
    }
    scar.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    scar.setIndex(indices);
    scar.computeVertexNormals();
    add(this.head, scar, lambert({ color: 0xcead84 }), 0, 0, 0).castShadow = false;
    this.mesh.add(this.head);
    // Лапы: бедро, голень, стопа.
    for (const [x, z] of [[-0.12, 0.3], [0.12, 0.3], [-0.12, -0.32], [0.12, -0.32]]) {
      const g = new THREE.Group();
      g.position.set(x, 0.5, z);
      add(g, new THREE.CylinderGeometry(0.06, 0.048, 0.26, 8), fur, 0, -0.12, 0);
      add(g, new THREE.CylinderGeometry(0.042, 0.036, 0.22, 8), fur, 0, -0.34, 0.01);
      add(g, new THREE.SphereGeometry(0.055, 8, 6), dark, 0, -0.455, 0.03, 0, 0, [1, 0.6, 1.3]);
      this.legs.push(g);
      this.mesh.add(g);
    }
    // Хвост из трёх звеньев.
    this.tail.position.set(0, 0.68, -0.48);
    add(this.tail, new THREE.CylinderGeometry(0.03, 0.045, 0.18, 7), fur, 0, 0.05, -0.07, -0.9);
    add(this.tail, new THREE.CylinderGeometry(0.022, 0.03, 0.16, 7), fur, 0, 0.16, -0.17, -0.6);
    add(this.tail, new THREE.CylinderGeometry(0.012, 0.022, 0.12, 7), belly, 0, 0.27, -0.22, -0.3);
    this.mesh.add(this.tail);
  }

  /**
   * @param goal ближайшее ненайденное воспоминание (или null)
   * @param scent расстояние, с которого пёс его чует
   */
  update(dt: number, t: number, player: Vec2, playerFwd: Vec2, goal: Vec2 | null, scent: number, boxes: readonly Box[]) {
    this.barked = false;
    this.petT = Math.max(0, this.petT - dt);
    const dPlayer = Math.hypot(player.x - this.pos.x, player.z - this.pos.z);
    const dGoal = goal ? Math.hypot(goal.x - this.pos.x, goal.z - this.pos.z) : Infinity;
    const smells = goal !== null && Math.hypot(goal.x - player.x, goal.z - player.z) < scent;

    let target: Vec2 | null = null;
    let speed: number = CFG.dogSpeed;
    if (this.isPetting) this.state = 'follow';
    else if (smells && goal && dPlayer < CFG.safe + 1) {
      if (dGoal < 1.6) this.state = 'point';
      else if (dPlayer > CFG.safe - 1.5) this.state = 'wait';
      else this.state = 'lead';
    } else this.state = 'follow';

    if (this.isPetting) target = null;
    else if (this.state === 'lead' && goal) target = this.route(dt, goal, boxes);
    else if (this.state === 'follow') {
      const side = { x: -playerFwd.z, z: playerFwd.x };
      const mark = (ahead: number, lateral: number) => ({ x: player.x + playerFwd.x * ahead + side.x * lateral, z: player.z + playerFwd.z * ahead + side.z * lateral });
      const candidates = [mark(2.1, this.flank * 1.2), mark(2.1, -this.flank * 1.2), mark(1.2, 0), player];
      const i = candidates.findIndex((p) => clearWalk(player, p, CFG.dogRadius + 0.04, boxes));
      if (i === 1) this.flank *= -1;
      const want = candidates[i] ?? player;
      const d = Math.hypot(want.x - this.pos.x, want.z - this.pos.z);
      if (d > 0.48) { target = this.route(dt, want, boxes); speed = Math.min(CFG.dogSpeed * (dPlayer > 4 ? 1.45 : 1.12), d * 3.2); }
    }

    let moved = 0;
    if (target) {
      const dx = target.x - this.pos.x, dz = target.z - this.pos.z;
      const d = Math.hypot(dx, dz) || 1;
      const step = Math.min(d, speed * dt);
      const next = resolveCircle({ x: this.pos.x + (dx / d) * step, z: this.pos.z + (dz / d) * step }, CFG.dogRadius, boxes);
      moved = Math.hypot(next.x - this.pos.x, next.z - this.pos.z);
      this.pos = next;
      if (moved > 0.001) this.turn(Math.atan2(dx, dz), dt);
    } else {
      // Стоит: смотрит на игрока (ждёт) или на находку.
      const look = this.state === 'point' && goal ? goal : player;
      this.turn(Math.atan2(look.x - this.pos.x, look.z - this.pos.z), dt);
    }

    // При упоре в новый коллайдер пересчитываем маршрут; после большого отрыва возвращаем пса рядом.
    this.stuckT = target && moved < Math.min(0.01, speed * dt * 0.2) ? this.stuckT + dt : 0;
    if (this.stuckT > 0.3) { this.pathT = 0; this.stuckT = 0; }
    if (this.state === 'follow' && dPlayer > 28) {
      this.place(player, boxes);
      this.stuckT = 0;
    }

    // Лай: зовёт, когда ждёт или нашёл.
    this.barkT -= dt;
    if ((this.state === 'wait' || this.state === 'point') && this.barkT <= 0) { this.barked = true; this.barkT = this.state === 'point' ? 2.2 : 2.8; }

    // Анимация.
    this.gait += moved * 9;
    const sw = moved > 0.001 ? Math.sin(this.gait) * 0.7 : 0;
    this.legs[0].rotation.x = sw; this.legs[3].rotation.x = sw;
    this.legs[1].rotation.x = -sw; this.legs[2].rotation.x = -sw;
    this.tail.rotation.y = Math.sin(t * (this.isPetting ? 24 : this.state === 'follow' ? 9 : 16)) * (this.isPetting ? 0.9 : 0.6);
    const headTarget = this.isPetting ? 0.42 : this.barked ? -0.5 : moved > 0.001 ? Math.sin(this.gait * 2) * 0.03 : 0;
    this.head.rotation.x += (headTarget - this.head.rotation.x) * Math.min(1, dt * 10);
    this.mesh.position.set(this.pos.x, this.floor + (moved > 0.001 ? Math.abs(Math.sin(this.gait)) * 0.03 : 0), this.pos.z);
    this.mesh.rotation.y = this.heading;
  }

  private turn(want: number, dt: number) {
    let d = want - this.heading;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    this.heading += d * Math.min(1, dt * 10);
  }

  /** Следующая точка пути по улицам к цели. */
  private route(dt: number, goal: Vec2, boxes: readonly Box[]): Vec2 | null {
    if (clearWalk(this.pos, goal, CFG.dogRadius + 0.04, boxes)) { this.path = []; this.routeGoal = null; return goal; }
    this.pathT -= dt;
    if (this.pathT <= 0 || !this.routeGoal || Math.hypot(goal.x - this.routeGoal.x, goal.z - this.routeGoal.z) > 2.5) {
      this.path = walkPath(this.pos, goal, CFG.dogRadius + 0.04, boxes);
      this.routeGoal = goal;
      this.pathT = 0.9;
    }
    while (this.path.length && Math.hypot(this.path[0].x - this.pos.x, this.path[0].z - this.pos.z) < 0.025) this.path.shift();
    return this.path[0] ?? null;
  }

  /** Поставить рядом с точкой (после возрождения). */
  place(p: Vec2, boxes?: readonly Box[]) {
    this.pos = boxes ? resolveCircle(p, CFG.dogRadius + 0.04, boxes) : { x: p.x + 1.2, z: p.z + 1.0 };
    this.path = []; this.routeGoal = null;
  }
}
