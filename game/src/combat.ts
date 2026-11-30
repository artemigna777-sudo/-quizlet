/**
 * Ночные враги и оружие.
 * «Эхо» — копии Стрелка, которые город лепит по ночам: слышат шаги и ищут путь вокруг препятствий.
 * «Крикун» стоит неподвижно, пока на него не посветишь, — потом бросается.
 */
import * as THREE from 'three';
import { CFG, type Vec2 } from './config';
import { FIRST_PERSON_LAYER, weaponGrips } from './hero';
import { clearWalk, resolveCircle, streetLines, walkPath, type Box } from './logic';
import { axeMesh, gunMesh } from './loot';
import type { Actor, Look } from './people';

export const WEAPON = { axeDmg: 40, axeRange: 2.4, axeCool: 0.6, gunDmg: 34, gunRange: 45, gunCool: 0.13 } as const;
type Kind = 'echo' | 'screamer';
interface Enemy {
  kind: Kind; mesh: THREE.Group; actor: Actor; pos: Vec2; hp: number; aware: boolean; dead: boolean; forced: boolean;
  scream: number; cool: number; stun: number; dying: number; dir: number; turnT: number; windup: number;
  memory: number; seenAt: Vec2; route: Vec2[]; routeT: number; moveT: number;
}
export interface Noise { at: Vec2; radius: number; muffled?: boolean }
export interface Ctx {
  player: Vec2; fwd: Vec2; running: boolean; moving: boolean; quiet: boolean; flash: boolean; night: boolean; indoors: boolean;
  elevated: boolean; dog: Vec2; boxes: readonly Box[]; nooks: readonly Vec2[]; area: Box | null; floorAt(p: Vec2): number;
  siege?: boolean; season?: boolean; noise?: Noise | null;
  concealed?: boolean; illuminated?: boolean; visibleAnimations?: boolean;
}
export interface Tick { damage: number; screamed: boolean; near: boolean; died: Vec2[] }

export class Enemies {
  readonly list: Enemy[] = [];
  private spawnT = 6;
  private nights = 0;
  private wasNight = false;
  private usedNooks = new Set<number>();
  constructor(private scene: THREE.Scene, private make: (look: Look) => Actor) {}

  private add(kind: Kind, pos: Vec2, forced = false) {
    const actor = this.make(kind === 'echo' ? 'echo' : 'clown');
    const g = actor.root;
    if (kind === 'screamer') g.scale.setScalar(1.14);
    g.position.set(pos.x, 0, pos.z);
    actor.play('idle');
    this.scene.add(g);
    const enemy: Enemy = {
      kind, mesh: g, actor, pos: { ...pos }, hp: kind === 'echo' ? 100 : forced ? 115 : 85, aware: forced, dead: false, forced,
      scream: forced ? .65 : 0, cool: .6, stun: 0, dying: 0, dir: Math.random() * 6.28, turnT: 0, windup: 0,
      memory: forced ? 4 : 0, seenAt: { ...pos }, route: [], routeT: 0, moveT: 0,
    };
    this.list.push(enemy);
    return enemy;
  }
  clear() { for (const e of this.list) this.scene.remove(e.mesh); this.list.length = 0; this.usedNooks.clear(); }
  /** Для проверок. */
  spawn(kind: Kind, pos: Vec2) { this.add(kind, pos); }
  startle(pos: Vec2) { return this.add('screamer', pos, true); }
  patrol(pos: Vec2, dir: number) {
    const enemy = this.add('echo', pos);
    enemy.dir = dir;
    enemy.turnT = 3;
  }

  update(dt: number, c: Ctx): Tick {
    const out: Tick = { damage: 0, screamed: false, near: false, died: [] };
    if (c.night && !this.wasNight) { this.nights++; this.spawnT = 8; this.usedNooks.clear(); }
    this.wasNight = c.night;
    // Новые копии появляются на улицах в стороне от игрока.
    if (c.night && !c.indoors && !c.elevated) {
      this.spawnT -= dt;
      const echoes = this.list.filter((e) => e.kind === 'echo' && !e.dying).length;
      if (this.spawnT <= 0 && echoes < (c.siege ? 5 : Math.min(6, (c.season ? 3 : 2) + this.nights))) {
        this.spawnT = c.siege ? 3 + Math.random() * 2.5 : c.season ? 4 + Math.random() * 4 : 7 + Math.random() * 6;
        const lines = streetLines();
        const a = Math.random() * 6.28, d = (c.season && !c.siege ? 19 : 27) + Math.random() * 13;
        const p = { x: c.player.x + Math.sin(a) * d, z: c.player.z + Math.cos(a) * d };
        const snap = (v: number) => lines.reduce((m, l) => (Math.abs(l - v) < Math.abs(m - v) ? l : m));
        if (Math.random() < 0.5) p.x = snap(p.x) + (Math.random() - 0.5) * 3; else p.z = snap(p.z) + (Math.random() - 0.5) * 3;
        const lim = (CFG.blocks / 2) * CFG.pitch;
        const inA = !c.area || (p.x > c.area.minX + 2 && p.x < c.area.maxX - 2 && p.z > c.area.minZ + 2 && p.z < c.area.maxZ - 2);
        if (inA && Math.abs(p.x) < lim && Math.abs(p.z) < lim && Math.hypot(p.x - c.player.x, p.z - c.player.z) > (c.season && !c.siege ? 15 : 22)) this.add('echo', resolveCircle(p, 0.4, c.boxes));
      }
      c.nooks.forEach((n, i) => {
        const d = Math.hypot(n.x - c.player.x, n.z - c.player.z);
        const ok = !c.area || (n.x > c.area.minX && n.x < c.area.maxX && n.z > c.area.minZ && n.z < c.area.maxZ);
        if (ok && !this.usedNooks.has(i) && d > 18 && d < 50 && this.list.filter((e) => e.kind === 'screamer').length < 2) { this.usedNooks.add(i); this.add('screamer', n); }
      });
    }
    let canPlan = true;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const e = this.list[i];
      const dx = c.player.x - e.pos.x, dz = c.player.z - e.pos.z;
      const d = Math.hypot(dx, dz) || .001;
      const animate = !c.visibleAnimations || e.mesh.children[0].visible;
      if (e.hp <= 0 && !e.dead) out.died.push({ ...e.pos });
      if (e.dead || e.hp <= 0 || (!c.night && !e.forced) || d > 76) {
        if (!e.dead) { e.dead = true; e.actor.play('die', { once: true, speed: 2.2 }); }
        e.dying += dt;
        if (animate) e.actor.update(dt);
        e.mesh.position.y = c.floorAt(e.pos) - Math.max(0, e.dying - 1.7) * 1.6;
        if (e.dying > 2.4) { this.scene.remove(e.mesh); this.list.splice(i, 1); }
        continue;
      }

      e.stun = Math.max(0, e.stun - dt);
      e.cool = Math.max(0, e.cool - dt);
      e.scream = Math.max(0, e.scream - dt);
      e.routeT = Math.max(0, e.routeT - dt);
      e.memory = Math.max(0, e.memory - dt);
      const proximity = c.quiet ? 2.05 : 3.65;
      const sightRange = (c.quiet ? 5.2 : 10.5) + (c.flash ? 2.4 : 0) + (c.illuminated ? 3.4 : 0);
      const facing = (Math.sin(e.dir) * dx + Math.cos(e.dir) * dz) / d;
      const sight = !c.elevated && !c.concealed && d < sightRange && clearWalk(e.pos, c.player, .03, c.boxes);
      const heardSteps = c.moving && d < (c.quiet ? 2.8 : c.running ? 23 : 7);
      const audible = c.noise ? Math.hypot(e.pos.x - c.noise.at.x, e.pos.z - c.noise.at.z) : Infinity;
      const atNoise = c.noise && audible < c.noise.radius
        && (!c.noise.muffled || audible < c.noise.radius * .48 || clearWalk(e.pos, c.noise.at, .02, c.boxes)) ? c.noise.at : null;
      const seen = sight && (d < proximity || facing > .44 || e.aware);
      const lit = sight && e.kind === 'screamer' && c.flash && (-dx * c.fwd.x - dz * c.fwd.z) / d > .74;
      const found = !c.elevated && !c.concealed && (c.siege || seen || lit || (heardSteps && (sight || c.running || d < 3.2)));
      if (found || (atNoise && !c.elevated)) {
        if (!e.aware && e.kind === 'screamer') { e.scream = .60; out.screamed = true; }
        e.seenAt = { ...(found ? c.player : atNoise!) };
        e.memory = e.forced ? 7 : 4.5;
      }
      // После потери цели проверяет последнее место, где слышал или видел игрока.
      e.aware = e.memory > 0;
      if (d < 14 && (e.aware || d < 4.5)) out.near = true;
      let speed = 0, tx = 0, tz = 0;
      if (e.aware) {
        const target = e.seenAt;
        if (clearWalk(e.pos, target, .295, c.boxes)) e.route.length = 0;
        else if (canPlan && !e.routeT && Math.hypot(target.x - e.pos.x, target.z - e.pos.z) < 35) {
          e.route = walkPath(e.pos, target, .33, c.boxes);
          e.routeT = .85;
          canPlan = false;
        }
        if (e.route.length && Math.hypot(e.pos.x - e.route[0].x, e.pos.z - e.route[0].z) < .33) e.route.shift();
        const toward = e.route[0] ?? target;
        tx = toward.x - e.pos.x;
        tz = toward.z - e.pos.z;
        const distance = Math.hypot(tx, tz);
        if (distance > .45) { tx /= distance; tz /= distance; speed = e.kind === 'echo' ? (c.season ? 4.5 : 3.85) : 5.65; }
        if (e.kind === 'echo' && e.stun <= 0 && Math.hypot(c.dog.x - e.pos.x, c.dog.z - e.pos.z) < 1.75 && Math.random() < dt * .30) e.stun = .56;
      } else if (e.kind === 'echo') {
        e.turnT -= dt;
        if (e.turnT <= 0) { e.turnT = 2.6 + Math.random() * 3.7; e.dir = Math.random() * 6.28; }
        tx = Math.sin(e.dir); tz = Math.cos(e.dir); speed = 1.12;
      } else if (e.forced && d > 13) {
        // Если игрок ушёл и затаился, крикун отстаёт. В бою он выдерживает несколько атак.
        e.hp = 0;
        e.dead = true;
        e.actor.play('die', { once: true, speed: 2.2 });
        continue;
      }
      if (e.stun > 0 || e.scream > 0) speed = 0;
      const reach = e.kind === 'echo' ? 1.37 : 1.52;
      const close = !c.elevated && !c.concealed && d < reach && e.aware && clearWalk(e.pos, c.player, 0, c.boxes);
      if (e.windup > 0) {
        const cancel = e.stun > .32;
        e.windup = cancel ? 0 : Math.max(0, e.windup - dt);
        speed = 0;
        if (!e.windup) {
          e.cool = e.kind === 'echo' ? .84 : 1.05;
          if (close && !cancel) out.damage += e.kind === 'echo' ? (c.season ? 21 : 13) : e.forced ? 36 : 33;
        }
      } else if (close && e.scream <= 0) {
        speed = 0;
        if (e.cool <= 0 && e.stun <= 0) e.windup = e.kind === 'echo' ? .37 : .49;
      }

      if (speed > 0) {
        const next = resolveCircle({ x: e.pos.x + tx * speed * dt, z: e.pos.z + tz * speed * dt }, .37, c.boxes);
        const moved = Math.hypot(next.x - e.pos.x, next.z - e.pos.z);
        if (!e.aware && moved < speed * dt * .25) e.turnT = 0;
        e.moveT = moved > .005 ? .10 : Math.max(0, e.moveT - dt);
        if (e.moveT && moved > .005) e.dir = Math.atan2(next.x - e.pos.x, next.z - e.pos.z);
        e.pos = next;
      }
      if (close || e.scream > 0 || e.windup > 0) e.dir = Math.atan2(dx, dz);
      if (e.scream > 0) e.actor.play('scream', { speed: 1.6 });
      else if (e.windup > 0) e.actor.play('attack', { speed: 1.65 });
      else if (e.stun > 0) e.actor.play('hit', { speed: 1.5 });
      else if (speed > 3 && e.moveT > 0) e.actor.play('run', { speed: e.kind === 'screamer' ? 1.22 : 1 });
      else if (speed > 0 && e.moveT > 0) e.actor.play('walk', { speed: .75 });
      else e.actor.play('idle', { speed: e.kind === 'screamer' ? .25 : 1 });
      if (animate) e.actor.update(dt);
      e.mesh.position.set(e.pos.x, c.floorAt(e.pos), e.pos.z);
      e.mesh.rotation.y = e.dir;
    }
    return out;
  }

  /** Удар или выстрел: ближайший враг в конусе перед игроком. */
  hit(player: Vec2, fwd: Vec2, range: number, cone: number, dmg: number, boxes: readonly Box[], season = false): boolean {
    let best: Enemy | null = null, bd = range;
    for (const e of this.list) {
      if (e.dead || e.hp <= 0) continue;
      const dx = e.pos.x - player.x, dz = e.pos.z - player.z;
      const d = Math.hypot(dx, dz);
      // Вблизи конус шире: в упор не промахнуться.
      const need = Math.min(cone, 1 - 0.45 / Math.max(0.5, d) ** 2 * 0.5);
      if (d < bd && (dx * fwd.x + dz * fwd.z) / (d || 1) > Math.min(cone, need) && clearWalk(player, e.pos, 0, boxes)) { bd = d; best = e; }
    }
    if (!best) return false;
    best.hp -= dmg;
    best.aware = true;
    best.seenAt = { ...player };
    best.memory = 5;
    best.stun = Math.max(best.stun, best.kind === 'screamer' ? .16 : season ? .24 : .38);
    const k = (season ? .26 : .7) / (bd || 1);
    best.pos = resolveCircle({ x: best.pos.x + (best.pos.x - player.x) * k, z: best.pos.z + (best.pos.z - player.z) * k }, 0.4, boxes);
    return true;
  }

  shoot(ray: THREE.Ray, range: number, damage: number): number | null {
    let best: Enemy | null = null, distance = range;
    const target = new THREE.Box3(), point = new THREE.Vector3();
    for (const e of this.list) {
      if (e.dead || e.dying || e.hp <= 0) continue;
      target.min.set(e.pos.x - 0.34, e.mesh.position.y + .08, e.pos.z - 0.34);
      target.max.set(e.pos.x + 0.34, e.mesh.position.y + (e.kind === 'screamer' ? 2.19 : 1.76), e.pos.z + 0.34);
      if (!ray.intersectBox(target, point)) continue;
      const d = ray.origin.distanceTo(point);
      if (d < distance) { best = e; distance = d; }
    }
    if (!best) return null;
    best.hp -= damage;
    best.aware = true;
    best.seenAt = { x: ray.origin.x, z: ray.origin.z };
    best.memory = 5;
    best.stun = Math.max(best.stun, best.kind === 'screamer' ? .14 : .24);
    return distance;
  }
}

export type WeaponId = 'none' | 'axe' | 'gun';
/** Оружие в руках: топор и автомат, видны перед камерой. */
export class Arms {
  hasAxe = false;
  hasGun = false;
  ammo = 0;
  cur: WeaponId = 'none';
  private view = new THREE.Group();
  private axe = axeMesh();
  private gun = gunMesh();
  private grips = weaponGrips();
  private axeGrip = new THREE.Vector3(0, -0.135, 0);
  private gunGrip = new THREE.Vector3(0, -0.105, 0.145);
  private gunSupport = new THREE.Vector3(-0.013, -0.024, -0.216);
  private nearShoulder = new THREE.Vector3(0.48, -0.51, 0.04);
  private farShoulder = new THREE.Vector3(-0.31, -0.57, -0.04);
  private flash = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.16), new THREE.MeshBasicMaterial({ color: 0xffe08a, fog: false }));
  private cool = 0;
  private anim = 0;

  constructor(camera: THREE.Camera) {
    this.axe.scale.setScalar(1.1);
    this.gun.add(this.flash);
    this.flash.position.set(0, 0.02, -0.52);
    this.view.add(this.axe, this.gun, ...this.grips.map((g) => g.root));
    this.view.traverse((o) => o.layers.set(FIRST_PERSON_LAYER));
    camera.add(this.view);
  }
  show(on: boolean) { this.view.visible = on; }
  muzzle() { return this.flash.getWorldPosition(new THREE.Vector3()); }
  give(w: 'axe' | 'gun') { if (w === 'axe') this.hasAxe = true; else this.hasGun = true; this.cur = w; }
  swap() {
    const have: WeaponId[] = [...(this.hasAxe ? ['axe' as const] : []), ...(this.hasGun ? ['gun' as const] : [])];
    if (have.length) this.cur = have[(have.indexOf(this.cur) + 1) % have.length];
  }
  /** Раз в кадр. Возвращает, что произошло: взмах, выстрел или пустой магазин. */
  update(dt: number, fire: boolean, spendSwing?: () => boolean): 'swing' | 'shot' | 'empty' | 'tired' | null {
    this.cool = Math.max(0, this.cool - dt);
    this.anim = Math.max(0, this.anim - dt);
    let ev: 'swing' | 'shot' | 'empty' | 'tired' | null = null;
    if (fire && this.cool <= 0) {
      if (this.cur === 'axe') {
        if (spendSwing && !spendSwing()) { this.cool = .5; ev = 'tired'; }
        else { this.cool = WEAPON.axeCool; this.anim = .3; ev = 'swing'; }
      }
      else if (this.cur === 'gun') {
        if (this.ammo > 0) { this.ammo--; this.cool = WEAPON.gunCool; this.anim = 0.07; ev = 'shot'; }
        else { this.cool = 0.4; ev = 'empty'; }
      }
    }
    this.axe.visible = this.cur === 'axe';
    this.gun.visible = this.cur === 'gun';
    const k = this.cur === 'axe' ? Math.sin((1 - this.anim / 0.3) * Math.PI) * (this.anim > 0 ? 1 : 0) : 0;
    this.axe.position.set(0.3 - k * 0.2, -0.28 - k * 0.1, -0.5 - k * 0.15);
    this.axe.rotation.set(0.25 - k * 1.5, 0, -0.25 + k * 0.5);
    const kick = this.cur === 'gun' && this.anim > 0 ? 1 : 0;
    this.gun.position.set(0.2, -0.2 + kick * 0.01, -0.42 + kick * 0.04);
    this.gun.rotation.set(kick * 0.05, 0.04, 0);
    this.flash.visible = kick > 0;
    this.flash.rotation.z = Math.random() * 3;
    const [right, left] = this.grips;
    right.root.visible = this.cur !== 'none';
    left.root.visible = this.cur === 'gun';
    if (this.cur === 'axe') right.follow(this.axe, this.axeGrip, this.nearShoulder);
    if (this.cur === 'gun') {
      right.follow(this.gun, this.gunGrip, this.nearShoulder);
      left.follow(this.gun, this.gunSupport, this.farShoulder);
    }
    return ev;
  }
}
