import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Enemies, type Ctx } from '../src/combat';
import { Actor } from '../src/people';
import { Effort, SURV, advanceClock, clockText, daylight, drink, eat, grayOf, hurt, isNight, stepVitals } from '../src/survival';

describe('выживание', () => {
  it('еда и вода убывают, вода — быстрее, бег — быстрее шага', () => {
    const a = stepVitals({ hp: 100, food: 100, water: 100 }, 60, false);
    const b = stepVitals({ hp: 100, food: 100, water: 100 }, 60, true);
    expect(a.food).toBeLessThan(100);
    expect(a.water).toBeLessThan(a.food);
    expect(b.food).toBeLessThan(a.food);
  });
  it('без еды и воды здоровье уходит, но не мгновенно; сытый — лечится', () => {
    let v = { hp: 100, food: 0, water: 0 };
    let t = 0;
    while (v.hp > 0 && t < 600) { v = stepVitals(v, 1, false); t++; }
    expect(t).toBeGreaterThan(30);
    expect(t).toBeLessThan(120);
    expect(stepVitals({ hp: 50, food: 80, water: 80 }, 10, false).hp).toBeGreaterThan(50);
    expect(stepVitals({ hp: 50, food: 20, water: 80 }, 10, false).hp).toBe(50);
  });
  it('припасы и урон не выходят за 0…100', () => {
    expect(eat({ hp: 1, food: 90, water: 0 }).food).toBe(100);
    expect(drink({ hp: 1, food: 0, water: 10 }).water).toBe(10 + SURV.drink);
    expect(hurt({ hp: 10, food: 0, water: 0 }, 50).hp).toBe(0);
  });
  it('сутки: день длиннее ночи, время идёт по кругу', () => {
    let t = 0.25, sec = 0;
    while (t >= 0.25 && t < 0.75) { t = advanceClock(t, 1); sec++; }
    expect(Math.abs(sec - SURV.dayLen)).toBeLessThan(3);
    let n = 0;
    while (!(t >= 0.25 && t < 0.75)) { t = advanceClock(t, 1); n++; }
    expect(Math.abs(n - SURV.nightLen)).toBeLessThan(3);
  });
  it('свет и часы', () => {
    expect(daylight(0.5)).toBe(1);
    expect(daylight(0)).toBe(0);
    expect(isNight(0.9)).toBe(true);
    expect(isNight(SURV.startTime)).toBe(false);
    expect(clockText(0.5)).toBe('12:00');
    expect(clockText(0)).toBe('00:00');
  });
  it('экран сереет только при малом здоровье', () => {
    expect(grayOf(100)).toBe(0);
    expect(grayOf(70)).toBe(0);
    expect(grayOf(35)).toBeGreaterThan(0.3);
    expect(grayOf(0)).toBeGreaterThan(0.9);
  });

  it('рывок и удары делят один запас сил, который возвращается после паузы', () => {
    const effort = new Effort();
    expect(effort.swing()).toBe(true);
    for (let i = 0; i < 160; i++) effort.update(.02, true, true, false);
    expect(effort.winded).toBe(true);
    expect(effort.swing()).toBe(false);
    expect(effort.update(.1, true, true, false)).toBe(false);
    for (let i = 0; i < 130; i++) effort.update(.02, false, true, true);
    expect(effort.winded).toBe(false);
    expect(effort.swing()).toBe(true);
    expect(stepVitals({ hp: 50, food: 80, water: 80 }, 3, false, false).hp).toBe(50);
  });

  const encounter = (partial: Partial<Ctx> = {}): Ctx => ({
    player: { x: 0, z: 1 }, fwd: { x: 0, z: 1 }, running: false, moving: false, quiet: false,
    flash: false, night: false, indoors: true, elevated: false, dog: { x: 20, z: 20 },
    boxes: [], nooks: [], area: null, floorAt: () => 0, season: true, ...partial,
  });
  const crowd = () => new Enemies(new THREE.Scene(), () => new Actor(new THREE.Group(), []));

  it('крикун переживает собственную атаку и может убить игрока с полным здоровьем', () => {
    const enemies = crowd();
    const clown = enemies.startle({ x: 0, z: 0 });
    let damage = 0;
    for (let i = 0; i < 110; i++) damage += enemies.update(.05, encounter()).damage;
    expect(damage).toBeGreaterThanOrEqual(100);
    expect(clown.dead).toBe(false);
    const wall = { minX: -3, maxX: 3, minZ: .45, maxZ: .55 };
    expect(enemies.update(.05, encounter({ boxes: [wall] })).damage).toBe(0);
  });

  it('тихий шаг и выключенный фонарик позволяют пройти у копии за спиной', () => {
    const enemies = crowd();
    enemies.patrol({ x: 0, z: 0 }, Math.PI);
    const ctx = encounter({ player: { x: 0, z: 6 }, night: true, moving: true, quiet: true });
    enemies.update(.05, ctx);
    expect(enemies.list[0].aware).toBe(false);
    enemies.update(.05, { ...ctx, quiet: false });
    expect(enemies.list[0].aware).toBe(true);
  });
});
