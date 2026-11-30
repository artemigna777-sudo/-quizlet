import { describe, expect, it } from 'vitest';
import { advanceSeason3, bagMatches, CASE_CLUES, caseTarget, canUseCasePoint, pressureStable, readSeason3, season3Checkpoint, WATER_ENTRY, type Season3Event } from '../src/season3';
import { CityColliders, clearWalk, resolveCircle, walkPath } from '../src/logic';

describe('сезон 3', () => {
  it('сохраняет свободный порядок улик и открывает сортировку после трёх находок', () => {
    let state = readSeason3(undefined);
    for (const event of ['letter', 'counter', 'timecard', 'receipt'] as const) state = advanceSeason3(state, event);
    expect(caseTarget(state)).toBe('bag-tag');
    expect(canUseCasePoint(state, 'sort')).toBe(false);
    expect(advanceSeason3(state, 'receipt')).toBe(state);
    state = advanceSeason3(state, 'bag-tag');
    expect(state.step).toBe('sort');
    expect(readSeason3(state).clues).toEqual(CASE_CLUES);
    expect((['linen', 'office', 'water'] as const).map(bagMatches)).toEqual([false, false, true]);
  });

  it.each(['front', 'drain'] as const)('проводит комплектный сейв через вход %s и сохраняет решение в архиве', route => {
    const start = readSeason3({ step: 'approach', clues: CASE_CLUES });
    const record = route === 'front' ? 'keep' : 'copy';
    const events: Season3Event[] = [route, 'pressure', record, 'reply'];
    const done = events.reduce(advanceSeason3, start);
    expect(readSeason3(done)).toEqual({ step: 'complete', clues: CASE_CLUES, route, record });
    expect(season3Checkpoint(done)).toEqual(WATER_ENTRY);
    expect(readSeason3({ ...done, route: null }).step).toBe('approach');
    expect(readSeason3({ ...done, record: null }).step).toBe('archive');
  });

  it('у пульта существует ровно одна рабочая комбинация', () => {
    const solutions = [];
    for (let feed = 0; feed <= 5; feed++) for (let drain = 0; drain <= 5; drain++) {
      if (pressureStable(feed, drain)) solutions.push([feed, drain]);
    }
    expect(solutions).toEqual([[3, 2]]);
  });
});

describe('индекс коллизий города', () => {
  it('видит сдвиг тележки без изменения длины списка и удаление затвора', () => {
    const boxes = new CityColliders();
    const door = { minX: -8.1, maxX: -.2, minZ: -.2, maxZ: .32 };
    const cart = { minX: -2, maxX: -1, minZ: 9, maxZ: 11 };
    boxes.push(door);
    const from = { x: -.1, z: -1 }, to = { x: -.1, z: 1 };
    expect(clearWalk(from, to, .22, boxes)).toBe(false);
    boxes.splice(0, 1, cart);
    expect(clearWalk(from, to, .22, boxes)).toBe(true);
    expect(resolveCircle({ x: -1.7, z: 10 }, .35, boxes)).toEqual(resolveCircle({ x: -1.7, z: 10 }, .35, [cart]));
    boxes.splice(0, 1);
    expect(resolveCircle({ x: -1.7, z: 10 }, .35, boxes)).toEqual({ x: -1.7, z: 10 });
  });

  it('оставляет обход стен с той же геометрией', () => {
    const boxes = new CityColliders();
    boxes.push({ minX: 6.7, maxX: 9.9, minZ: 7.4, maxZ: 8.6 });
    const from = { x: 7.6, z: 5.8 }, to = { x: 8.2, z: 10.2 };
    const route = walkPath(from, to, .32, boxes);
    expect(route).toEqual(walkPath(from, to, .32, [...boxes]));
    expect(route.at(-1)).toEqual(to);
  });
});
