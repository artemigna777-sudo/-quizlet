import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Enemies, type Ctx } from '../src/combat';
import { Actor } from '../src/people';
import { readStreetState } from '../src/street-interaction';

const context: Ctx = {
  player: { x: 0, z: 0 }, fwd: { x: 0, z: 1 }, quiet: true, running: false, moving: false, flash: false,
  night: true, indoors: true, elevated: false, dog: { x: 30, z: 30 }, boxes: [], nooks: [], area: null, floorAt: () => 0,
};
const actors = () => new Enemies(new THREE.Scene(), () => new Actor(new THREE.Group(), []));

describe('взаимодействия с окружением', () => {
  it('мигрирует старые сохранения и ограничивает число бутылок', () => {
    expect(readStreetState(undefined)).toEqual({ bottles: 0, searched: [], powered: [], moved: [], serviceOpen: false });
    expect(readStreetState({
      bottles: 92.7, searched: ['yard-box', 9, 'yard-box'], powered: ['shop-power', null], serviceOpen: true,
    })).toEqual({ bottles: 3, searched: ['yard-box'], powered: ['shop-power'], moved: [], serviceOpen: true });
  });

  it('направляет эхо к удару бутылки, когда игрок вне поля зрения', () => {
    const enemies = actors();
    enemies.spawn('echo', { x: 0, z: 9 });
    const impact = { x: 2, z: 8 };
    enemies.update(.05, { ...context, noise: { at: impact, radius: 24, muffled: true } });
    const echo = enemies.list[0];
    expect(echo.aware).toBe(true);
    expect(echo.seenAt).toEqual(impact);
    expect(echo.pos.x).toBeGreaterThan(0);
  });

  it('учитывает свет щитка и закрытое укрытие при обнаружении', () => {
    const enemies = actors();
    enemies.spawn('echo', { x: 0, z: 6.9 });
    const echo = enemies.list[0];
    echo.dir = Math.PI;
    echo.turnT = 3;
    enemies.update(.01, context);
    expect(echo.aware).toBe(false);
    enemies.update(.01, { ...context, illuminated: true });
    expect(echo.aware).toBe(true);
    echo.pos = { x: 0, z: 1 };
    echo.windup = .01;
    const tick = enemies.update(.02, { ...context, concealed: true, illuminated: true });
    expect(tick.damage).toBe(0);
  });

  it('стена глушит далёкий звук осколков', () => {
    const enemies = actors();
    enemies.spawn('echo', { x: 0, z: 16 });
    enemies.update(.03, { ...context, boxes: [{ minX: -4, maxX: 4, minZ: 11, maxZ: 11.5 }],
      noise: { at: { x: 0, z: 3 }, radius: 24, muffled: true } });
    expect(enemies.list[0].aware).toBe(false);
  });
});
