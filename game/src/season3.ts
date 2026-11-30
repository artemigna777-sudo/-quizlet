import { CFG, type Vec2 } from './config';

export const POST_OFFICE = { x: 0, z: CFG.pitch };
export const WATERWORKS = { x: CFG.pitch, z: CFG.pitch };
export const POST_ENTRY = { x: -3.7, z: 42.95 };
export const WATER_ENTRY = { x: 35.3, z: 45.65 };
export const SEASON3_BLOCKS = [POST_OFFICE, WATERWORKS];

export type CaseClue = 'receipt' | 'bag-tag' | 'timecard';
export type Season3Step = 'letter' | 'counter' | 'clues' | 'sort' | 'approach' | 'pressure' | 'archive' | 'reply' | 'complete';
export interface Season3Progress {
  step: Season3Step;
  clues: CaseClue[];
  route: 'front' | 'drain' | null;
  record: 'keep' | 'copy' | null;
}
export type Season3Point = 'letter' | 'counter' | CaseClue | 'sort' | 'front' | 'drain' | 'pressure' | 'archive' | 'reply';
export type Season3Event = Season3Point | 'keep' | 'copy';
export const CASE_CLUES: readonly CaseClue[] = ['receipt', 'bag-tag', 'timecard'];
export const CASE_POSITIONS: Record<Season3Point, Vec2> = {
  letter: { x: -10.12, z: 16.26 },
  counter: { x: -4.25, z: 37.18 },
  receipt: { x: -6.98, z: 36.2 },
  'bag-tag': { x: 5.8, z: 38.1 },
  timecard: { x: 4.46, z: 31.02 },
  sort: { x: -.52, z: 34.4 },
  front: { x: 33.07, z: 43.4 },
  drain: { x: 40.85, z: 43.4 },
  pressure: { x: 32.05, z: 36.18 },
  archive: { x: 40.38, z: 30.47 },
  reply: { x: 38.27, z: 33.45 },
};
export const CASE_LABELS: Record<Season3Point, [action: string, button: string]> = {
  letter: ['вынуть письмо из почтового ящика', 'ПИСЬМО'],
  counter: ['открыть журнал выдачи', 'ЖУРНАЛ'],
  receipt: ['прочитать квитанцию', 'УЛИКА'],
  'bag-tag': ['снять бирку с мешка', 'УЛИКА'],
  timecard: ['осмотреть табель дежурного', 'УЛИКА'],
  sort: ['сверить содержимое мешков', 'СВЕРИТЬ'],
  front: ['поднять главную решётку', 'РЕШЁТКА'],
  drain: ['открыть люк ливнёвки', 'ЛЮК'],
  pressure: ['подать давление на привод', 'НАСОС'],
  archive: ['снять копию с журнала', 'ОСМОТРЕТЬ'],
  reply: ['поднять записку из приёмного лотка', 'ОТВЕТ'],
};
const STEPS: readonly Season3Step[] = ['letter', 'counter', 'clues', 'sort', 'approach', 'pressure', 'archive', 'reply', 'complete'];

export function readSeason3(raw: unknown): Season3Progress {
  const value = (raw && typeof raw === 'object' ? raw : {}) as Partial<Season3Progress>;
  const clues = CASE_CLUES.filter(clue => Array.isArray(value.clues) && value.clues.includes(clue));
  const route = value.route === 'front' || value.route === 'drain' ? value.route : null;
  const record = value.record === 'keep' || value.record === 'copy' ? value.record : null;
  let rank = STEPS.indexOf(value.step ?? 'letter');
  if (rank >= STEPS.indexOf('sort') && clues.length < CASE_CLUES.length) rank = STEPS.indexOf('clues');
  if (rank >= STEPS.indexOf('pressure') && !route) rank = STEPS.indexOf('approach');
  if (rank >= STEPS.indexOf('reply') && !record) rank = STEPS.indexOf('archive');
  if (rank === STEPS.indexOf('clues') && clues.length === CASE_CLUES.length) rank++;
  return {
    step: STEPS[Math.max(0, rank)], clues: rank >= 2 ? clues : [],
    route: rank >= 5 ? route : null, record: rank >= 7 ? record : null,
  };
}

export function advanceSeason3(progress: Season3Progress, event: Season3Event): Season3Progress {
  const { step } = progress;
  if (step === 'letter' && event === 'letter') return { ...progress, step: 'counter' };
  if (step === 'counter' && event === 'counter') return { ...progress, step: 'clues' };
  if (step === 'clues' && CASE_CLUES.includes(event as CaseClue) && !progress.clues.includes(event as CaseClue)) {
    const clues = [...progress.clues, event as CaseClue];
    return { ...progress, clues, step: clues.length === CASE_CLUES.length ? 'sort' : 'clues' };
  }
  if (step === 'sort' && event === 'sort') return { ...progress, step: 'approach' };
  if (step === 'approach' && (event === 'front' || event === 'drain')) return { ...progress, step: 'pressure', route: event };
  if (step === 'pressure' && event === 'pressure') return { ...progress, step: 'archive' };
  if (step === 'archive' && (event === 'keep' || event === 'copy')) return { ...progress, step: 'reply', record: event };
  if (step === 'reply' && event === 'reply') return { ...progress, step: 'complete' };
  return progress;
}

export function caseTarget(p: Season3Progress): Season3Point | null {
  if (p.step === 'clues') return CASE_CLUES.find(clue => !p.clues.includes(clue)) ?? 'sort';
  if (p.step === 'approach') return 'front';
  return p.step === 'complete' ? null : p.step;
}

export function canUseCasePoint(p: Season3Progress, id: Season3Point) {
  if (CASE_CLUES.includes(id as CaseClue)) return p.step === 'clues' || p.step === 'sort';
  if (id === 'front' || id === 'drain') return p.step === 'approach';
  return p.step === id;
}

export function season3Objective(p: Season3Progress) {
  switch (p.step) {
    case 'letter': return 'Глава 6 · Письмо на завтра · Проверь ящик у дома Зои';
    case 'counter': return 'Глава 6 · Найди журнал на почте № 04';
    case 'clues': return `Глава 6 · Собери отметки о выдаче (${p.clues.length}/3)`;
    case 'sort': return 'Глава 6 · Сверь отметки на столе сортировки';
    case 'approach': return 'Глава 7 · Три минуты тишины · Найди вход на водомерную';
    case 'pressure': return 'Глава 7 · Открой архив с насосного пульта';
    case 'archive': return 'Глава 7 · Проверь журнал в открывшемся архиве';
    case 'reply': return 'Глава 7 · Осмотри лоток, откуда донёсся звонок';
    case 'complete': return 'Дело о письме закрыто · Главы 6 и 7 пройдены';
  }
}

export function season3Checkpoint(p: Season3Progress): Vec2 {
  if (p.step === 'letter') return { x: -8.85, z: 18.52 };
  if (p.step === 'counter' || p.step === 'clues' || p.step === 'sort') return POST_ENTRY;
  return WATER_ENTRY;
}

export const SORT_BAGS = [
  { id: 'linen', name: 'Синий мешок', tare: '17 кг · 06:13', seal: 'Шпагат', contents: 'Прачечная' },
  { id: 'water', name: 'Серый мешок', tare: '11 кг · 06:13', seal: 'Свинец', contents: 'Водомерная' },
  { id: 'office', name: 'Зелёный мешок', tare: '11 кг · 06:16', seal: 'Свинец', contents: 'Домоуправление' },
] as const;
export type SortBag = (typeof SORT_BAGS)[number]['id'];
export const bagMatches = (id: SortBag) => id === 'water';

export function pressureReadings(feed: number, drain: number) {
  return { inlet: Math.max(0, 2 * feed - drain), outlet: feed + drain };
}
export function pressureStable(feed: number, drain: number) {
  const { inlet, outlet } = pressureReadings(feed, drain);
  return inlet === 4 && outlet === 5;
}

export const EVIDENCE_TEXT: Record<CaseClue, { title: string; text: string; summary: string }> = {
  receipt: {
    title: 'Квитанция № 61',
    text: '«Не стирать строку 61. Вес — 11 кг». Под копиркой видно: сначала стояло «вес получателя». Кто-то аккуратно вписал сверху «вес отправления».',
    summary: 'Вес отправления № 61 — 11 кг.',
  },
  'bag-tag': {
    title: 'Бирка с порванной бечёвкой',
    text: '«Лида, мешок со свинцовой пломбой ни при каких обстоятельствах не возвращай в прачечную. Они сегодня уже дважды приняли один и тот же мешок».',
    summary: 'Нужна свинцовая пломба.',
  },
  timecard: {
    title: 'Табель дежурного',
    text: 'Почтальон отметил уход в 06:13. На следующей строке снова его подпись, тем же карандашом. Рядом чужая пометка: «Второй вышел в 06:16. Его не считать».',
    summary: 'Нужен первый выход, в 06:13.',
  },
};
