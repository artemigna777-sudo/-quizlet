/** Главный цикл: меню → игра → записка / воспоминание / стирание. Прогресс хранится на устройстве. */
import * as THREE from 'three';
import { buildApartments, APARTMENTS, ENTRANCE, TAPE_DECK, TAPE_DOOR, type ApartmentClimb } from './apartments';
import { Sound } from './audio';
import { Ballistics } from './ballistics';
import { Cine, type Shot } from './cine';
import { Arms, Enemies, WEAPON, type Noise } from './combat';
import { CFG, type Vec2 } from './config';
import { ROUTE_BUS, busContains, busHeight } from './depot-bus';
import { Dog } from './dog';
import { canvasTex } from './gfx';
import { FIRST_PERSON_LAYER, HeroBody } from './hero';
import { buildHomes, type Spot } from './homes';
import { HOUSE12, HOUSE12_ID, TAPE_LINE, house12Objective, house12SpotVisible, readHouse12Progress } from './house12';
import { Input } from './input';
import { Instruments } from './instruments';
import { clearWalk, resolveCircle, stepErasure } from './logic';
import { animateMemories, buildMemories, type Memory } from './memories';
import { propVisibility } from './models';
import { drawNotebook } from './notebook';
import { buildPlaces } from './places';
import { loadPeople, type Actor } from './people';
import { photoCanvas } from './photos';
import { Player } from './player';
import { RenderQuality } from './render-quality';
import { ScareClock } from './scare-clock';
import { SceneFinish } from './scene-finish';
import { Shooter } from './shooter';
import { BOTTLE_LIMIT, buildStreetInteractions, readStreetState, type StreetState } from './street-interaction';
import { buildSeasonWorld } from './season2-world';
import { buildSeason3World } from './season3-world';
import { advanceSeason3, canUseCasePoint, CASE_LABELS, CASE_POSITIONS, caseTarget, EVIDENCE_TEXT, POST_ENTRY, POST_OFFICE, readSeason3, season3Checkpoint, season3Objective, WATER_ENTRY, WATERWORKS, type Season3Event, type Season3Point, type Season3Progress } from './season3';
import { advanceSeason, canUseSeasonSpot, readSeasonProgress, WORKSHOP, WORKSHOP_ENTRY, DEPOT, DEPOT_ENTRY, DISPATCH, DISPATCH_ENTRY, seasonCheckpoint, seasonObjective, seasonTarget, SPOT_ACTION, SEASON_POINTS, type PowerRoute, type SeasonDecision, type SeasonEvent, type SeasonProgress, type SeasonSpot } from './season2';
import { KNOCK_PATTERN } from './signal';
import { HOMES, canReveal, canTake, homeOf, itemOf, memId, revealed, yardGoal, type YardState } from './story';
import { Effort, SURV, advanceClock, clockText, daylight, drink, eat, grayOf, hurt, isNight, stepVitals, type Vitals } from './survival';
import { SurfaceMaterials } from './surface-materials';
import { VOICE_DUR } from './voicedur';
import { AREA, buildWorld, inArea } from './world';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const changeText = (id: string, text: string) => { const node = $(id); if (node.textContent !== text) node.textContent = text; };
const setHidden = (id: string, hidden: boolean) => { const node = $(id); if (node.hasAttribute('hidden') !== hidden) node.toggleAttribute('hidden', hidden); };
const requestedReplay = new URLSearchParams(location.search).get('replay');
const replay = requestedReplay === '2' || requestedReplay === '3' ? requestedReplay : null;
const replaying = replay !== null;
const REPLAY2_KEY = `${CFG.saveKey}:season2-replay`;
const REPLAY3_KEY = `${CFG.saveKey}:season3-replay`;
const saveKey = replay === '3' ? REPLAY3_KEY : replay === '2' ? REPLAY2_KEY : CFG.saveKey;
type Mode = 'menu' | 'play' | 'card' | 'erased' | 'pause' | 'peek' | 'cine' | 'map' | 'climb' | 'instrument' | 'scare';
interface Save extends YardState { loot: string[]; food: number; water: number; ammo: number; axe: boolean; gun: boolean; vit: Vitals; tod: number; parts: number; axeLvl: number; gunLvl: number; intro: boolean; nightSeen: boolean; free: boolean; met: boolean; zstage: number; nights: number; chapter2: number; season: SeasonProgress; season3: Season3Progress; street: StreetState }
const FRESH: Save = {
  found: [], taken: [], hold: null, loot: [], food: 0, water: 0, ammo: 0, axe: false, gun: false,
  vit: { hp: 100, food: 80, water: 75 }, tod: SURV.startTime, parts: 0, axeLvl: 0, gunLvl: 0,
  intro: false, nightSeen: false, free: false, met: false, zstage: 0, nights: 0, chapter2: 0,
  season: readSeasonProgress(null), season3: readSeason3(null), street: readStreetState(null),
};

function loadSave(key = saveKey): Save {
  const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  const num = (v: unknown, d: number, max = 999) => (typeof v === 'number' && isFinite(v) ? Math.max(0, Math.min(max, v)) : d);
  try {
    const raw = localStorage.getItem(key);
    if (key === REPLAY3_KEY && raw === null) {
      const original = loadSave(CFG.saveKey);
      return {
        ...FRESH, intro: true, free: true, met: true, nightSeen: true, chapter2: HOUSE12.answered,
        found: ['home:zoya'], axe: true, food: 2, water: 2, tod: .442,
        season: { step: 'complete', power: original.season.power, decision: original.season.decision ?? 'signal' },
      };
    }
    if (key === REPLAY2_KEY && raw === null) {
      const original = loadSave(CFG.saveKey);
      if (original.free) return {
        ...original,
        chapter2: HOUSE12.entrance,
        season: readSeasonProgress(null),
        vit: { hp: Math.max(75, original.vit.hp), food: Math.max(65, original.vit.food), water: Math.max(65, original.vit.water) },
      };
    }
    const v = JSON.parse(raw ?? '{}');
    const taken = strs(v.taken).filter((id) => itemOf(id));
    return {
      found: strs(v.found), taken, hold: typeof v.hold === 'string' && taken.includes(v.hold) ? v.hold : null, loot: strs(v.loot).filter((id) => !id.startsWith('drop:')),
      food: num(v.food, 0, 99), water: num(v.water, 0, 99), ammo: num(v.ammo, 0), axe: v.axe === true, gun: v.gun === true,
      vit: { hp: Math.max(20, num(v.vit?.hp, 100, 100)), food: num(v.vit?.food, 80, 100), water: num(v.vit?.water, 75, 100) }, tod: num(v.tod, SURV.startTime, 0.9999),
      parts: num(v.parts, 0, 99), axeLvl: num(v.axeLvl, 0, 1), gunLvl: num(v.gunLvl, 0, 1), intro: v.intro === true, nightSeen: v.nightSeen === true, free: v.free === true, met: v.met === true, zstage: num(v.zstage, 0, 4), nights: num(v.nights, 0, 99), chapter2: readHouse12Progress(v.chapter2), season: readSeasonProgress(v.season),
      street: readStreetState(v.street),
      season3: readSeason3(v.season3),
    };
  } catch { return structuredClone(FRESH); }
}
function save(s: Save) { try { localStorage.setItem(saveKey, JSON.stringify(s)); } catch { /* приватный режим */ } }

async function boot() {
  const [surfaces] = await Promise.all([
    SurfaceMaterials.load(),
    Promise.allSettled([document.fonts.load('700 54px Caveat'), document.fonts.load('20px Russo')]),
  ]);

  const canvas = $<HTMLCanvasElement>('view');
  const mobile = matchMedia('(pointer: coarse)').matches;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !mobile, alpha: false, powerPreference: mobile ? 'low-power' : 'high-performance' });
  renderer.setPixelRatio(1);
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  const finish = new SceneFinish(renderer);
  const world = buildWorld(surfaces);
  const player = new Player();
  const dog = new Dog();
  const shooter = new Shooter();
  const input = new Input(canvas, $('stick'));
  const sound = new Sound();
  const ballistics = new Ballistics(world.scene, world.facades);
  const arms = new Arms(player.camera);
  const cine = new Cine({ root: $('cine'), sub: $('cineSub'), title: $('cineTitle') }, (id, onEnd) => sound.say(id, onEnd));
  let enemies!: Enemies;
  let siege: { left: number } | null = null;
  world.scene.add(player.camera, dog.mesh, shooter.mesh);
  document.body.classList.toggle('touch', input.touch);
  player.camera.far = 130;
  player.camera.near = 0.1;

  const START: Vec2 = { x: 18, z: 20 };
  player.pos = { ...START };
  player.yaw = 0.35;
  dog.place({ x: START.x + 0.4, z: START.z - 2.2 });
  const noCine = (window as unknown as { __noCine?: boolean }).__noCine === true;
  let st = loadSave();
  const seasonActive = () => st.free && st.chapter2 === HOUSE12.answered;
  const caseActive = () => replay !== '2' && seasonActive() && st.season.step === 'complete';
  const spawn = caseActive() ? season3Checkpoint(st.season3) : seasonActive() ? seasonCheckpoint(st.season)
    : st.free && st.chapter2 >= HOUSE12.entrance ? ENTRANCE : START;
  if (spawn !== START) {
    player.pos = { ...spawn }; player.yaw = 0;
    dog.place({ x: spawn.x - 0.35, z: spawn.z + 0.8 }, world.boxes);
  }
  let found = [...st.found];
  const startBtn = $<HTMLButtonElement>('start');
  const [homes, makePerson] = await Promise.all([
    buildHomes(world.scene, world.boxes, ballistics, surfaces, (k) => { startBtn.textContent = `ЗАГРУЗКА ${Math.round(k * 100)}%`; }),
    loadPeople(),
  ]);
  const [apartments, seasonWorld] = await Promise.all([
    buildApartments(world.scene, world.boxes, ballistics, surfaces),
    buildSeasonWorld(world.scene, world.boxes, ballistics, surfaces),
  ]);
  const season3World = buildSeason3World(world.scene, world.boxes, ballistics, surfaces);
  season3World.setProgress(st.season3, caseActive());
  const floorHeight = (p: Vec2, last: number) => busHeight(p) || apartments.height(p, last);
  const effort = new Effort();
  apartments.setProgress(st.chapter2);
  seasonWorld.setProgress(st.season);
  const places = await buildPlaces(world.scene, world.boxes, world.lootSites, ballistics);
  const street = buildStreetInteractions(world.scene, world.boxes, places.serviceDoor, ballistics);
  street.sync(st.street, true);
  const hero = new HeroBody(makePerson('josh'));
  world.scene.add(hero.root);
  enemies = new Enemies(world.scene, makePerson);
  const shooterBody = makePerson('echo');
  shooterBody.play('stand');
  shooter.mesh.clear();
  shooter.mesh.add(shooterBody.root);
  for (const sx of [-0.035, 0.035]) { const eye = new THREE.Mesh(new THREE.SphereGeometry(0.014, 6, 5), new THREE.MeshBasicMaterial({ color: 0xff2a2a, fog: false })); eye.position.set(sx, 1.665, 0.125); shooter.mesh.add(eye); }
  // Мурка: приходит к своей миске, когда комната Зои вернулась.
  const murka = new THREE.Group();
  {
    const fur = new THREE.MeshLambertMaterial({ color: 0x8a8a92 }), dark = new THREE.MeshLambertMaterial({ color: 0x55555e });
    const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, rx = 0, sc?: [number, number, number]) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.x = rx; if (sc) o.scale.set(...sc); o.castShadow = true; murka.add(o); return o; };
    add(new THREE.CapsuleGeometry(0.075, 0.2, 3, 8), fur, 0, 0.14, 0, Math.PI / 2);
    add(new THREE.SphereGeometry(0.07, 8, 7), fur, 0, 0.2, 0.17);
    for (const s of [-1, 1]) { add(new THREE.ConeGeometry(0.025, 0.05, 4), dark, s * 0.04, 0.275, 0.16); add(new THREE.SphereGeometry(0.012, 5, 4), new THREE.MeshBasicMaterial({ color: 0xc8e060 }), s * 0.028, 0.21, 0.232); }
    for (const [x, z] of [[-0.05, 0.1], [0.05, 0.1], [-0.05, -0.1], [0.05, -0.1]]) add(new THREE.CylinderGeometry(0.018, 0.016, 0.1, 5), dark, x, 0.05, z);
    const tail = add(new THREE.CylinderGeometry(0.012, 0.02, 0.24, 5), dark, 0, 0.24, -0.2, -0.5);
    murka.userData.tail = tail;
  }
  murka.scale.setScalar(1.6);
  murka.position.set(-10.3, 0.05, 12.05);
  murka.rotation.y = -0.6;
  murka.visible = false;
  world.scene.add(murka);
  const zoya = makePerson('zoya');
  zoya.play('idle');
  world.scene.add(zoya.root);
  const dogShadow = world.contactShadow(.77, 1.32), zoyaShadow = world.contactShadow(.77, .77);
  world.boxes.push({ minX: -7.65, maxX: -7.15, minZ: 9.35, maxZ: 9.85 });
  const spots: Spot[] = [...homes.spots, ...places.spots, ...apartments.spots, ...seasonWorld.spots, ...season3World.spots, ...street.spots, { id: 'talk:zoya', kind: 'talk', room: 'A', at: { x: -7.4, z: 9.6 }, title: 'Тётя Зоя', text: '', mesh: null }];
  const spotCells = new Map<string, Spot[]>();
  const spotCell = (v: number) => Math.floor(v / 4);
  for (const item of spots) {
    for (let x = spotCell(item.at.x - 1.9); x <= spotCell(item.at.x + 1.9); x++) {
      for (let z = spotCell(item.at.z - 1.9); z <= spotCell(item.at.z + 1.9); z++) {
        const key = `${x},${z}`;
        const cell = spotCells.get(key) ?? [];
        cell.push(item);
        spotCells.set(key, cell);
      }
    }
  }
  startBtn.textContent = st.intro || st.free ? 'ПРОДОЛЖИТЬ' : 'ИГРАТЬ';
  if (replay === '3' && st.season3.step === 'letter') startBtn.textContent = 'НАЧАТЬ СЕЗОН 3';
  startBtn.disabled = false;
  HOMES.filter((h) => revealed(st, h.id)).forEach((h) => homes.reveal(h.id));
  st.taken.forEach((id) => homes.hideItem(id));
  spots.filter((s) => s.kind === 'loot' && st.loot.includes(s.id)).forEach((s) => { if (s.mesh) s.mesh.visible = false; });
  arms.hasAxe = st.axe; arms.hasGun = st.gun; arms.ammo = st.ammo;
  arms.cur = st.gun && st.ammo > 0 ? 'gun' : st.axe ? 'axe' : st.gun ? 'gun' : 'none';
  let saveT = 0;
  const commit = (next: Partial<Save>) => { st = { ...st, ...next, ammo: arms.ammo, axe: arms.hasAxe, gun: arms.hasGun }; found = [...st.found]; save(st); hud(); };
  const allMemories: Memory[] = buildMemories(world.scene, found);
  const lightMemoryWindow = (at: Vec2) => ballistics.register(world.lightWindow(at));
  allMemories.filter((m) => m.found).forEach((m) => lightMemoryWindow(m.at));
  let memories: Memory[] = [];
  /** Первая глава идёт во дворе и вокруг него; после неё город открыт весь. */
  const applyChapter = () => {
    world.setBounds(!st.free);
    memories = allMemories.filter((m) => st.free || inArea(m.at));
    allMemories.forEach((m) => { m.mesh.visible = memories.includes(m); });
  };
  applyChapter();
  let mode: Mode = 'menu';
  let pressure = 0;
  let checkpoint: Vec2 = spawn;
  let playT = 0;
  let stepAt = 0;
  let warned = false;
  let near: Memory | null = null;
  let spot: Spot | null = null;
  let climbTarget: ApartmentClimb | null = null;
  let climbing: { target: ApartmentClimb; from: Vec2; floor: number; elapsed: number } | null = null;
  let flashT = 0;
  let hitT = 0;
  let toastT = 0;
  let peek: { t: number; home: 'tema'; view: ReturnType<typeof homes.peekView> } | null = null;
  let binoOn = false;
  let nightTold = false;
  let hungerTold = 0;
  let growlT = 0;
  let loudT = 0;
  let noise: Noise | null = null;
  let wasGlass = false;
  let cover: { exit: Vec2; yaw: number; quiet: boolean; flash: boolean } | null = null;
  const makeNoise = (at: Vec2, radius: number, seconds: number) => { noise = { at: { x: at.x, z: at.z }, radius, muffled: true }; loudT = seconds; };
  const updateStreet = (value: StreetState, gained: Partial<Save> = {}) => {
    street.sync(value);
    commit({ ...gained, street: value });
  };
  const leaveCover = () => {
    if (!cover) return;
    player.pos = resolveCircle(cover.exit, CFG.radius, world.boxes);
    player.quiet = cover.quiet;
    player.flashlightOn = cover.flash;
    cover = null;
  };
  let recoveryT = 0;
  let dispatchWatch = false;
  let depotScared = false;
  let depotCue = 0;
  let fearShot: { actor: Actor; enemy?: ReturnType<Enemies['startle']>; from: Vec2; to: Vec2; time: number } | null = null;
  const scareClock = new ScareClock();
  const apparition = makePerson('clown');
  apparition.root.name = 'Уличное видение';
  apparition.root.scale.setScalar(1.14);
  apparition.root.visible = false;
  let drops = 0;
  const trophies: Spot[] = [];
  let edgeT = -99;
  let heartT = 0;
  let wasNight = false;
  let goalText = '';
  let photoSaid = false;
  let murkaSaid = false;
  let currentGoal: Vec2 | null = null;

  const QKEY = 'erased-town:quality';
  let selected: 'auto' | 'low' | 'high' = 'auto';
  try {
    const saved = localStorage.getItem(QKEY);
    if (saved === 'low' || saved === 'high') selected = saved;
  } catch { /* приватный режим */ }
  const adaptive = new RenderQuality(input.touch);
  let high = false, drawOnce = true;
  const updateProps = propVisibility(world.scene);
  const groundShade = (x: number, z: number, floor: number) => {
    if (floor > .14 || apartments.inside({ x, z })) return floor + .026;
    return homes.inside({ x, z }) === null ? .067 : .092;
  };
  world.scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const materials = Array.isArray(m.material) ? m.material : [m.material];
    if (materials.some((mat) => !mat.transparent && !(mat instanceof THREE.MeshBasicMaterial) && !(mat instanceof THREE.ShaderMaterial))) {
      m.castShadow = o.userData.castShadow !== false && (m.castShadow || o.parent !== world.scene || o.position.y > .12);
      m.receiveShadow = true;
    }
  });
  const applyQuality = () => {
    high = selected === 'high' || (selected === 'auto' && adaptive.shadows);
    renderer.shadowMap.enabled = high;
    renderer.shadowMap.needsUpdate = high;
    world.setShadows(high);
    world.setBudget(!high);
    player.setShadows(high);
    finish.setHigh(high);
    surfaces.setHigh(world.scene, high);
    $('quality').textContent = `ГРАФИКА: ${{ auto: 'АВТО', low: 'ЭКО', high: 'ВЫСОКАЯ' }[selected]}`;
    resize();
  };
  const resize = () => {
    const w = innerWidth, h = innerHeight;
    const height = selected === 'auto' ? adaptive.height : selected === 'high' ? 576 : input.touch ? 236 : CFG.pixels;
    const k = Math.max(1, Math.min(w, h) / height, Math.max(w, h) / 1440);
    const width = Math.max(1, Math.round(w / k)), heightPx = Math.max(1, Math.round(h / k));
    renderer.setSize(width, heightPx, false);
    finish.resize(width, heightPx);
    drawOnce = true;
    cine.cam.aspect = w / h;
    cine.cam.updateProjectionMatrix();
    player.camera.aspect = w / h;
    player.camera.updateProjectionMatrix();
  };
  addEventListener('resize', resize);
  applyQuality();
  $('quality').onclick = () => {
    selected = selected === 'auto' ? 'low' : selected === 'low' ? 'high' : 'auto';
    adaptive.resetWindow();
    try { localStorage.setItem(QKEY, selected); } catch { /* приватный режим */ }
    applyQuality();
  };

  const show = (id: string, on: boolean) => $(id).classList.toggle('on', on);
  const toast = (text: string, sec = 4) => { const t = $('toast'); t.textContent = text; t.style.opacity = '1'; toastT = sec; };
  const hud = () => {
    $('memN').textContent = String(found.length);
    $('memAll').textContent = String(memories.length + HOMES.length);
    const it = st.hold ? itemOf(st.hold) : null;
    const held = it?.name ?? (st.chapter2 === HOUSE12.tape ? 'Кассета' : '');
    $('hold').style.display = held ? 'block' : 'none';
    $('holdName').textContent = held;
    $('nFood').textContent = String(st.food);
    $('nWater').textContent = String(st.water);
    $('bEatN').textContent = String(st.food);
    $('bDrinkN').textContent = String(st.water);
    $('weapon').textContent = arms.cur === 'gun' ? `автомат${st.gunLvl ? '+' : ''} · ${arms.ammo}` : arms.cur === 'axe' ? `топор${st.axeLvl ? '+' : ''}` : 'без оружия';
    $('nParts').textContent = String(st.parts);
    document.body.classList.toggle('armed', arms.cur !== 'none');
    document.body.classList.toggle('two', arms.hasAxe && arms.hasGun);
    document.body.classList.toggle('bino', st.hold === 'bino');
  };
  const instruments = new Instruments(sound, () => { sound.say(null); setMode('play'); });
  const card = (title: string, text: string, kind: 'note' | 'memory', voice?: string, photo?: string) => {
    $('seasonChoices').hidden = true;
    const img = $<HTMLImageElement>('cardImg');
    img.style.display = photo ? 'block' : 'none';
    if (photo) img.src = photoCanvas(photo).toDataURL('image/jpeg', 0.85);
    if (voice) sound.say(voice);
    $('cardKind').textContent = kind === 'memory' ? 'ВОСПОМИНАНИЕ' : '';
    $('cardTitle').textContent = title;
    $('cardText').textContent = text;
    $('card').classList.toggle('hand', kind === 'note');
    setMode('card');
  };
  const setMode = (m: Mode) => {
    if (mode === 'instrument' && m !== 'instrument') instruments.close();
    mode = m;
    if (m !== 'play') binoOn = false;
    drawOnce = true;
    adaptive.resetWindow();
    document.body.classList.toggle('cine', m === 'cine');
    document.body.classList.toggle('scaring', m === 'scare');
    show('instruments', m === 'instrument');
    show('menu', m === 'menu'); show('card', m === 'card'); show('erased', m === 'erased'); show('pause', m === 'pause'); show('map', m === 'map');
    if (m === 'play') input.lock(); else if (m !== 'peek' && m !== 'cine' && m !== 'climb' && m !== 'scare') document.exitPointerLock?.();
  };
  $('help').textContent = input.touch
    ? 'Слева — идти, справа — смотреть. «Тихо» — присесть. Подбери бутылку, чтобы бросить её кнопкой «Бросить».'
    : 'WASD — идти, мышь — смотреть, Shift — бежать, C — присесть, M — блокнот, F — фонарик, Q — ладонь, E — действие, G — бросить бутылку, ЛКМ или пробел — удар, X — сменить оружие, 1 — поесть, 2 — попить, Esc — пауза.';
  const standalone = matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
  if (input.touch && !standalone && /iPhone|iPad|iPod/.test(navigator.userAgent)) $('ios').style.display = 'block';
  $('reset').style.display = replaying || found.length || st.taken.length || st.loot.length ? 'block' : 'none';
  $('replayLabel').hidden = !replaying;
  $('replayLabel').textContent = replay === '3' ? 'Сезон 3 · Отдельное сохранение' : 'Повтор сезона · Отдельное сохранение';
  $('replaySeason3').hidden = replaying;
  const showReplay = (season: '2' | '3' | null) => {
    const next = new URL(location.href);
    if (season) next.searchParams.set('replay', season); else next.searchParams.delete('replay');
    location.assign(next.href);
  };
  $('replaySeason').hidden = !replaying && !st.free;
  $('replaySeason').textContent = replaying ? 'Основное сохранение' : 'Переиграть сезон 2';
  $('replaySeason').onclick = () => showReplay(replaying ? null : '2');
  $('replaySeason3').onclick = () => showReplay('3');
  hud();

  const startGame = () => {
    sound.start();
    sound.preloadVoices(input.touch ? ['h_intro1', 'h_intro2', 'h_wall'] : Object.keys(VOICE_DUR));
    if (input.touch) { void document.documentElement.requestFullscreen?.().then(() => (screen.orientation as unknown as { lock?: (o: string) => Promise<void> }).lock?.('landscape')).catch(() => {}); }
    if (!st.intro && !st.free && !noCine) { st.intro = true; input.lock(); playIntro(); return; }
    setMode('play');
    if (playT === 0 && !caseActive()) toast(seasonActive() ? seasonObjective(st.season) : spawn === ENTRANCE ? 'Ты снова у дома 12.' : 'Ты не помнишь, кто ты.', 3.5);
  };
  $('start').onclick = startGame;
  if (replaying) $('reset').textContent = 'Начать повтор заново';
  $('reset').onclick = () => {
    if (replaying) {
      try { localStorage.removeItem(saveKey); } catch { /* приватный режим */ }
    } else save(structuredClone(FRESH));
    location.reload();
  };
  $('resume').onclick = () => setMode('play');
  $('returnMenu').onclick = () => {
    leaveCover();
    commit({});
    startBtn.textContent = 'ПРОДОЛЖИТЬ';
    $('replaySeason').hidden = !replaying && !st.free;
    setMode('menu');
  };
  $('cardOk').onclick = () => {
    sound.say(null);
    setMode('play');
    if (!st.free && found.length >= memories.length + HOMES.length) toast('Во всех окнах двора горит свет. Зоя зовёт.', 7);
  };
  $('again').onclick = () => {
    leaveCover();
    street.reset();
    player.pos = { ...checkpoint };
    player.floor = floorHeight(checkpoint, 0);
    player.quiet = false;
    dog.floor = player.floor;
    dog.place(checkpoint, world.boxes);
    pressure = 0;
    recoveryT = 0;
    effort.reset();
    loudT = depotCue = 0;
    depotScared = dispatchWatch = false;
    sound.quietRoom(false);
    enemies.clear();
    if (siege) siege.left = SIEGE;
    commit({ vit: { hp: siege ? 80 : 60, food: Math.max(st.vit.food, 35), water: Math.max(st.vit.water, 35) } });
    setMode('play');
  };
  $('bLight').onclick = () => input.press('KeyF');
  $('bQuiet').onclick = () => input.press('KeyC');
  $('bAct').onclick = () => input.press('KeyE');
  $('bThrow').onclick = () => input.press('KeyG');
  let mapDistrict = false;
  const yardHomes = HOMES.map((home) => {
    const door = homes.door(home.id);
    const z = Math.sign(door.z) * 8;
    return {
      name: `Дом ${home.num}`, door, at: { x: door.x, z },
      box: { minX: door.x - 5, maxX: door.x + 5, minZ: z - 5, maxZ: z + 5 },
    };
  });
  const mapFootprints = [...world.footprints, ...seasonWorld.footprints, ...season3World.footprints, ...yardHomes.map((h) => h.box),
    { minX: APARTMENTS.x - 9, maxX: APARTMENTS.x + 9, minZ: APARTMENTS.z - 6, maxZ: APARTMENTS.z + 6 }];
  const drawMap = () => {
    const landmarks = [...yardHomes];
    const other = st.free ? [
      { name: 'Дом 12', at: APARTMENTS, door: ENTRANCE },
      { name: 'Мастерская', at: WORKSHOP, door: WORKSHOP_ENTRY },
      { name: 'Депо', at: DEPOT, door: DEPOT_ENTRY },
      { name: 'Диспетчерская', at: DISPATCH, door: DISPATCH_ENTRY },
    ] : [];
    if (caseActive()) other.push({ name: 'Почта 04', at: POST_OFFICE, door: POST_ENTRY }, { name: 'Водомерная', at: WATERWORKS, door: WATER_ENTRY });
    if (caseActive() && st.season3.step === 'approach') other.push({ name: 'Ливнёвка', at: CASE_POSITIONS.drain, door: CASE_POSITIONS.drain });
    const casePoint = caseActive() ? caseTarget(st.season3) : null;
    const target = seasonActive() ? seasonTarget(st.season) : null;
    const goal = casePoint ? CASE_POSITIONS[casePoint] : target ? SEASON_POINTS[target] : st.free && !seasonActive()
      ? (apartments.target(st.chapter2)?.at ?? currentGoal)
      : currentGoal;
    drawNotebook($<HTMLCanvasElement>('mapCanvas'), {
      player: player.pos, forward: player.forward(), dog: dog.pos, goal, free: st.free,
      district: mapDistrict, footprints: mapFootprints, landmarks: [...landmarks, ...other],
    });
    $('mapScale').textContent = mapDistrict ? 'Приблизить' : 'Показать путь';
    $('mapGoal').textContent = caseActive() ? season3Objective(st.season3) : seasonActive() ? seasonObjective(st.season) : goalText;
  };
  const openMap = () => {
    mapDistrict = false;
    setMode('map');
    drawMap();
  };
  $('mapScale').onclick = () => { mapDistrict = !mapDistrict; drawMap(); };
  $('bMap').onclick = openMap;
  $('mapOk').onclick = () => setMode('play');
  $('bSwap').onclick = () => input.press('KeyX');
  $('bEat').onclick = () => input.press('Digit1');
  $('bDrink').onclick = () => input.press('Digit2');
  const holdBtn = (id: string, code: string) => {
    const b = $(id);
    b.addEventListener('touchstart', (e) => { e.preventDefault(); input.hold(code, true); }, { passive: false });
    b.addEventListener('touchend', () => input.hold(code, false));
    b.addEventListener('touchcancel', () => input.hold(code, false));
  };
  holdBtn('bHand', 'held:hand'); holdBtn('bFire', 'held:fire');
  $('bBino').onclick = () => { if (mode === 'play' && !cover && st.hold === 'bino') binoOn = !binoOn; };
  canvas.addEventListener('click', () => { if (mode === 'play') input.lock(); });
  document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement && mode === 'play' && !input.touch) setMode('pause'); });
  const persistOnExit = () => {
    if (mode !== 'menu') save({ ...st, ammo: arms.ammo, axe: arms.hasAxe, gun: arms.hasGun });
  };
  addEventListener('pagehide', persistOnExit);
  document.addEventListener('visibilitychange', () => {
    instruments.visibility(!document.hidden);
    if (!document.hidden) return;
    persistOnExit();
    if (mode === 'play') setMode('pause');
  });
  document.addEventListener('pointerdown', () => { if (mode !== 'menu') sound.start(); });

  // ───────── Сценки ─────────
  const run = (shots: Shot[], after: () => void) => { setMode('cine'); cine.play(shots, () => { setMode('play'); after(); }); };
  const updateHouse12 = (step: number) => {
    checkpoint = step === HOUSE12.answered ? seasonCheckpoint(st.season) : ENTRANCE;
    apartments.setProgress(step);
    commit({ chapter2: step });
  };
  const playTape = () => {
    const { x, z } = TAPE_DECK, door = TAPE_DOOR;
    run([
      { dur: 2.5, from: [x + 0.95, 7.45, z + 0.85], to: [x + 0.65, 7.12, z + 0.55], look: [x, 6.85, z], title: 'МАГНИТОФОН № 2619', text: 'На записи — три удара. За стеной кто-то повторяет первые два.', on: () => { sound.cassette(); sound.knock([0.26, 0.5, 1.18], true); sound.knock([0, 0.24], true, 1.7); } },
      { dur: 6.5, from: [x + 0.65, 7.12, z + 0.55], look: [x, 6.85, z], title: 'ГОЛОС НА КАССЕТЕ', text: TAPE_LINE, voice: 's2_tape' },
      { dur: 2.0, from: [door.x, 7.60, door.z + 2.15], to: [door.x, 7.60, door.z + 0.75], look: [door.x, 7.2, door.z - 1.4], on: () => { updateHouse12(HOUSE12.room); sound.knock([0.05], true); } },
    ], () => toast('Комната вернулась. На столике возле окна остался конверт.', 5));
  };
  const openKnocker = (title: string, hint: string, done: () => void) => {
    setMode('instrument');
    instruments.openKnock(title, hint, done);
  };
  const ZP: Vec2 = { x: -7.4, z: 9.6 }; // тётя Зоя стоит у себя на кухне
  const ZDOOR = homes.door('zoya');
  const porchBoots = new THREE.Group();
  const bootLeather = new THREE.MeshLambertMaterial({ color: 0x43392e });
  const bootSole = new THREE.MeshLambertMaterial({ color: 0x29261f });
  for (const [x, size] of [[-.66, 1], [.47, .72]]) {
    for (const side of [-1, 1]) {
      const boot = new THREE.Group();
      boot.position.set(x + side * .105 * size, .035, .46);
      boot.rotation.y = side * .12;
      boot.scale.setScalar(size);
      const sole = new THREE.Mesh(new THREE.BoxGeometry(.13, .034, .28), bootSole);
      const toe = new THREE.Mesh(new THREE.BoxGeometry(.123, .084, .26), bootLeather);
      toe.position.y = .043;
      const shaft = new THREE.Mesh(new THREE.BoxGeometry(.113, .16, .137), bootLeather);
      shaft.position.set(0, .116, -.052);
      boot.add(sole, toe, shaft);
      porchBoots.add(boot);
    }
  }
  porchBoots.position.set(ZDOOR.x, 0, ZDOOR.z);
  porchBoots.visible = seasonActive() && st.season.step === 'complete';
  world.scene.add(porchBoots);
  const addressList = new THREE.Mesh(new THREE.PlaneGeometry(.26, .36), new THREE.MeshLambertMaterial({ map: canvasTex(64, 88, (g) => {
    g.fillStyle = '#d7c399'; g.fillRect(0, 0, 64, 88);
    g.fillStyle = '#735644'; g.fillRect(24, 2, 17, 6);
    g.font = '10px monospace';
    ['12 - 6', '19 - 3', '26 - 4', '44 - 2'].forEach((n, i) => g.fillText(n, 8, 22 + 16 * i));
    g.fillStyle = '#667850'; g.fillText('✓', 47, 22); g.fillText('✓', 47, 54);
  }) }));
  // Указатель на двери появляется после развязки только при публичной передаче.
  addressList.position.set(-1.25, 1.45, -.14);
  addressList.visible = st.season.decision === 'addresses';
  porchBoots.add(addressList);
  const zoyaHome = () => { zoya.root.position.set(ZP.x, 0.05, ZP.z); zoya.root.rotation.y = 0; };
  zoyaHome();
  const playIntro = () => {
    const s = START;
    dog.place({ x: s.x - 0.4, z: s.z - 2.4 });
    const d = dog.pos;
    run([
      { dur: 5, from: [s.x, 40, s.z + 2], to: [s.x - 1, 13, s.z + 3], look: [s.x - 6, 0, s.z - 16], lookTo: [s.x - 4, 0, s.z - 9], title: 'ГЛАВА 1 · ДВОР', text: 'Город, которого нет на картах.' },
      { dur: 4, from: [s.x, 0.25, s.z], to: [s.x, 0.5, s.z - 0.1], look: [s.x - 3, 4, s.z - 12], lookTo: [d.x, 0.8, d.z], voice: 'h_intro1', text: 'Асфальт. Холодно. Я не помню, как меня зовут.' },
      { dur: 4, from: [d.x + 0.9, 0.55, d.z + 1.5], to: [d.x + 0.5, 0.7, d.z + 1.1], look: [d.x, 0.75, d.z], voice: 'h_intro2', text: 'Пёс. На ошейнике — «Тузик». Он тянет меня за рукав. Что-то идёт.', on: () => sound.bark() },
      { dur: 4, from: [s.x - 2, 1.2, s.z - 5], to: [s.x - 1, 1.5, s.z - 3], look: [s.x, 4, AREA.maxZ], voice: 'h_wall', text: 'За спиной — стена помех. Там, где она прошла, ничего не остаётся.' },
      { dur: 3.5, from: [s.x, 0.9, s.z], to: [s.x, 1.6, s.z], look: [s.x - 2, 1.0, s.z - 5], lookTo: [s.x - 4, 1.5, s.z - 8], voice: 'h_intro3', text: 'На ладони что-то написано. Моим почерком.' },
    ], () => { commit({}); toast(input.touch ? 'Зажми ✋ — посмотри на ладонь.' : 'Зажми Q — посмотри на ладонь.', 5); playT = Math.max(playT, 5); });
  };
  const playNight = () => {
    const l = world.lamps.filter((v) => v.mode === 'on' && inArea({ x: v.lx, z: v.lz }, 3)).sort((a, b) => Math.abs(Math.hypot(a.lx - player.pos.x, a.lz - player.pos.z) - 20) - Math.abs(Math.hypot(b.lx - player.pos.x, b.lz - player.pos.z) - 20))[0];
    if (!l) { commit({}); return; }
    const e = player.pos, dx = l.lx - e.x, dz = l.lz - e.z, d = Math.hypot(dx, dz) || 1, ux = dx / d, uz = dz / d;
    run([
      { dur: 3.5, from: [e.x, 1.7, e.z], to: [e.x + ux * 2, 1.9, e.z + uz * 2], look: [l.lx, 3, l.lz], voice: 'h_night1', text: 'Темнеет. Фонари зажглись сами.', on: () => { shooter.mesh.position.set(l.lx, 0, l.lz); shooter.mesh.rotation.y = Math.atan2(-ux, -uz); shooter.mesh.visible = true; } },
      { dur: 4.5, from: [l.lx - ux * 9 + uz * 2, 1.5, l.lz - uz * 9 - ux * 2], to: [l.lx - ux * 3.2 + uz, 1.6, l.lz - uz * 3.2 - ux], look: [l.lx, 1.5, l.lz], voice: 'h_night2', text: 'Под фонарём кто-то стоит. Тузик не лает. Он молчит.' },
      { dur: 3, from: [l.lx - ux * 3.2 + uz, 1.6, l.lz - uz * 3.2 - ux], look: [l.lx, 1.5, l.lz], voice: 'h_night3', text: 'Мигнуло. Никого.', on: () => { shooter.mesh.visible = false; sound.sting(); } },
    ], () => { nightTold = true; commit({}); toast('Ночь. Город лепит копии из тех, кого стёр.\nОни идут на звук шагов. В дома не заходят.\nВ доме, который вспомнили, ночь можно переждать.', 9); });
  };
  const kitchenHero = { at: { x: -8.32, z: 11.60 }, toward: ZP };
  // Общий план показывает собеседников, крупный оставляет в кадре лицо Зои.
  const zShot = (voice: string, text: string, close = false): Shot => close
    ? { dur: 3, from: [ZP.x + 0.5, 1.58, ZP.z + 1.5], to: [ZP.x + 0.35, 1.58, ZP.z + 1.25], look: [ZP.x, 1.56, ZP.z], voice, text }
    : { dur: 3, from: [ZP.x + 1.55, 1.56, ZP.z + 2.81], to: [ZP.x + 1.32, 1.55, ZP.z + 2.62], look: [ZP.x - 0.34, 0.88, ZP.z + 0.93], voice, text,
      hero: kitchenHero, on: () => { zoya.root.rotation.y = Math.atan2(kitchenHero.at.x - ZP.x, kitchenHero.at.z - ZP.z); } };
  const HINTS = [
    'Зоя: «Миска Мурки — у Нины Сергеевны, в первом доме».',
    'Зоя: «Ключ — в жестянке из-под чая, в спальне. Гена жил в третьем».',
    'Зоя: «Бинокль Тёмкин остался у Гены в мастерской. Тёмка — из четвёртого».',
    'Зоя: «Метроном у Тёмки на кухне. Верни его Нине Сергеевне».',
    'Зоя: «У четвёртого дома что-то блестит. Глянь».',
  ];
  const allFound = () => found.length >= memories.length + HOMES.length;
  const SIEGE = 150;
  const talkZoya = () => {
    const stage = HOMES.filter((h) => revealed(st, h.id)).length;
    if (!st.met) {
      run([zShot('z_meet1', '— Стой, где стоишь! …Тузик? Тузик, это ты, что ли? Живой.'), zShot('z_meet2', '— А тебя я не знаю. Ты с ним пришёл? Ну, значит, не чужой. Тузик к чужим не идёт.', true),
        zShot('z_meet3', '— Мурка без своей миски не ест. Глянь у Нины Сергеевны, в первом доме. Принесёшь — поставь у той двери. Там была комната. Я не помню, какая.')],
      () => { commit({ met: true }); toast('Тузик тянет к первому дому.', 4); });
    } else if (allFound() && !st.free) {
      if (!arms.hasAxe) { sound.say('z_noaxe'); toast('Зоя: «С пустыми руками не выстоишь. Во дворе, в пне, топор торчит».', 6); return; }
      run([zShot('z_siege1', '— Свет в окнах. Четыре окна горят. Их теперь видно с любого конца города. Они придут на свет.', true),
        { dur: 4, from: [0, 1.7, 2], to: [0, 5, 6], look: [0, 3, -6], voice: 'z_siege2', text: '— Держи двор до рассвета. Я дверь подопру. Тузик, с ним иди!', on: () => { st.tod = 0; } }],
      () => { st.nightSeen = true; nightTold = true; siege = { left: SIEGE }; checkpoint = { ...ZDOOR }; enemies.clear(); commit({}); toast('Они идут на свет. Продержись до рассвета.', 6); });
    } else if (st.zstage < stage && stage >= 1) {
      const text = ['', '— Спальня. Я же в ней спала. Как можно забыть, что у тебя есть спальня? Там, в жестянке из-под чая, ключ от Гениного гаража. Отнеси.',
        '— Гена лодку строил. Одиннадцать лет пилил, весь двор не спал. Я ругалась. А сейчас бы послушала.',
        '— Тёмка. Мальчик из четвёртого. Я ему батарейки обещала. У него мама была. И ещё кто-то. Не помню кто.',
        '— Слышишь? Метроном. Это Нина Сергеевна уроки даёт. Давала.'][stage];
      run([zShot(`z_after${stage}`, text, stage % 2 === 0)], () => commit({ zstage: stage }));
    } else toast(allFound() ? 'Зоя: «Иди. Я тут».' : HINTS[Math.min(stage, 4)], 6);
  };
  const playEnding = () => {
    zoya.root.position.set(ZDOOR.x, 0.05, ZDOOR.z - 0.2);
    dog.place({ x: ZDOOR.x + 0.2, z: ZDOOR.z + 1.0 });
    const d = dog.pos, z = ZDOOR;
    const porchHero = { at: { x: z.x - 0.77, z: z.z + 1.78 }, toward: { x: z.x, z: z.z - 0.2 }, carry: true };
    zoya.root.rotation.y = Math.atan2(porchHero.at.x - z.x, porchHero.at.z - z.z + 0.2);
    run([
      { dur: 4, from: [z.x + 2.54, 1.58, z.z + 5.5], to: [z.x + 1.86, 1.46, z.z + 4.56], look: [z.x - 0.38, 1.02, z.z + 0.62], hero: porchHero, voice: 'z_end1', text: '— Рассвело. Живые. Дай хоть посмотрю на тебя.' },
      { dur: 4, from: [z.x + 0.45, 1.6, z.z + 1.25], to: [z.x + 0.3, 1.6, z.z + 0.95], look: [z.x, 1.57, z.z - 0.2], voice: 'z_end2', text: '— Саша?.. Нет. Нет, Саши у нас не было. Или был?' },
      { dur: 3.5, from: [d.x + 1.2, 0.5, d.z + 1.2], to: [d.x + 0.8, 0.6, d.z + 0.8], look: [d.x, 0.75, d.z], voice: 'h_end', text: 'Саша. Кто такой Саша?', on: () => sound.bark() },
      { dur: 4, from: [48, 2.2, 15], to: [54, 1.7, 17], look: [AREA.maxX, 2.5, 18], text: 'Стена помех дрожит.' },
      { dur: 4.5, from: [54, 1.7, 17], to: [56.5, 1.7, 18], look: [70, 2, 18], title: 'КОНЕЦ ПЕРВОЙ ГЛАВЫ', text: 'И город отступает.', on: () => { st.free = true; applyChapter(); sound.pickup(); } },
    ], () => { zoyaHome(); player.pos = { x: ZDOOR.x, z: ZDOOR.z + 2 }; commit({ free: true }); toast('Глава 2. Тузик тянет к дому 12. Открой блокнот, чтобы свериться с картой.', 8); });
  };
  $('skip').onclick = () => cine.skip();

  const die = (title: string, text: string) => { leaveCover(); $('erasedTitle').textContent = title; $('erasedText').textContent = text; sound.erased(); setMode('erased'); };
  const pick = (m: Memory) => {
    m.found = true;
    world.scene.remove(m.mesh);
    lightMemoryWindow(m.at);
    commit({ found: [...st.found, m.id] });
    checkpoint = { ...m.at };
    sound.pickup();
    card(m.title, m.text, 'memory');
  };

  const chooseSeason = (title: string, text: string, options: readonly (readonly [label: string, event: PowerRoute | SeasonDecision, response: string])[]) => {
    card(title, text, 'memory');
    const list = $('seasonChoices');
    list.replaceChildren();
    list.hidden = false;
    for (const [label, event, response] of options) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.onclick = () => {
        if (mode !== 'card' || list.hidden) return;
        sound.click();
        if (event === 'addresses' || event === 'signal') {
          openKnocker('Микрофон', 'Линия открыта. Передай семейный ритм в эфир.', () => {
            if (changeSeason(event)) card(title, response, 'memory');
          });
        } else if (changeSeason(event)) card(title, response, 'memory');
      };
      list.append(button);
    }
  };
  function changeSeason(event: SeasonEvent) {
    const next = advanceSeason(st.season, event);
    if (next === st.season) return false;
    seasonWorld.setProgress(next);
    porchBoots.visible = next.step === 'complete';
    addressList.visible = next.decision === 'addresses';
    checkpoint = seasonCheckpoint(next);
    if (event === 'rendezvous') { st.tod = .807; st.nightSeen = true; }
    commit({ season: next });
    if (caseActive()) {
      checkpoint = season3Checkpoint(st.season3);
      season3World.setProgress(st.season3, true);
    }
    return true;
  }
  const finishSeason = () => {
    const sentAddresses = st.season.decision === 'addresses';
    const close = () => card('Сезон 2 пройден', sentAddresses
      ? 'Лида увела Костю. Зоя встречала у калитки тех, кто отозвался на адреса. Напротив двух квартир она поставила галочки. У третьей лежит ключ, завёрнутый в квитанцию из мастерской. На квитанции сегодняшнее число. Мастерскую опечатали вчера.'
      : 'Лида увела Костю. Зоя приготовила ему тапочки, а незачёркнутые адреса спрятала в кухонный ящик. Поздно вечером кто-то подошёл к калитке и повторил семейный стук. Костя из кухни спросил: «А кому ты ещё его показал?»', 'memory');
    if (st.season.step === 'complete') { close(); return; }
    changeSeason('delivery');
    st.tod = .31;
    commit({});
    const p = SEASON_POINTS.delivery;
    run([
      { dur: 3.9, from: [ZDOOR.x + 2.65, 1.62, ZDOOR.z + 5.65], to: [ZDOOR.x + 1.55, 1.6, ZDOOR.z + 4.78],
        look: [ZDOOR.x - .34, 1.20, ZDOOR.z + .8], title: 'ВО ДВОРЕ СНОВА УТРО',
        hero: { at: p, toward: ZDOOR }, text: 'На крыльце сохнут две пары ботинок. На маленьких ещё не высохла глина из депо.',
        on: () => { zoya.root.position.set(ZDOOR.x, .05, ZDOOR.z - .2); zoya.root.rotation.y = Math.atan2(p.x - ZDOOR.x, p.z - ZDOOR.z + .2); sound.knock([.35, .58, 1.26], true); } },
      { dur: 5.1, from: [ZDOOR.x + .56, 1.68, ZDOOR.z + 1.38], to: [ZDOOR.x + .32, 1.62, ZDOOR.z + 1.14],
        look: [ZDOOR.x, 1.53, ZDOOR.z - .2], voice: 'z_end1', text: 'Зоя: «Рассвело. Живые. Дай хоть посмотрю на тебя».' },
      { dur: 4.1, from: [ZDOOR.x + 1.62, 1.22, ZDOOR.z + 3.1], to: [ZDOOR.x + .94, 1.15, ZDOOR.z + 2.65],
        look: [ZDOOR.x + .35, .52, ZDOOR.z + .42],
        text: sentAddresses ? 'За калиткой скрипнула тележка. Кто-то всё-таки дошёл по названному адресу.' : 'Зоя задвинула засов и поставила чайник. Тузик ещё долго смотрел на пустую калитку.' },
    ], () => { zoyaHome(); close(); });
  };
  const useSeason = (id: SeasonSpot) => {
    const progress = st.season;
    if (!canUseSeasonSpot(progress, id)) return;
    switch (id) {
      case 'order':
        changeSeason('work-order');
        card('Квитанция из мастерской', 'Заказ № 2619. «Если вернёшься раньше меня, держись автобуса. Возьми Тузика. Дверь открывай только на наш стук. Мама». Под запиской — подпись Кости. Он всегда писал К наоборот. Здесь буква выведена правильно.', 'note');
        break;
      case 'battery':
        chooseSeason('Один аккумулятор', 'Один провод идёт к лампе над шкафом, другой — к старому приёмнику. Мастер оставил подсказки для обоих случаев.', [
          ['Подать питание на лампу', 'lamp', 'За стеной щёлкнула лампа. В подсобке теперь видно открытый шкаф.'],
          ['Включить приёмник', 'radio', 'Из динамика пошли помехи. На шкале дрогнула стрелка — этот приёмник ещё ловит эфир.'],
        ]);
        break;
      case 'cabinet':
        changeSeason('lamp-log');
        card('Разрезанная катушка', 'Мастер выписал моменты проверки: включил линию; дождался стука; получил ответ. Кто-то разрезал ленту между фрагментами и положил их в другом порядке. На обороте одной полоски — номер последнего автобуса. Катушки лежат на монтажном столе.', 'note');
        break;
      case 'receiver': {
        const listen = () => {
          changeSeason('radio-log');
          sound.cassette();
          card('Запись с приёмника', 'Лида: «Это Лида. Если ты на двенадцатой, не называй адрес. Я слышу наш стук, но никто ещё не подошёл к трубе».\n\nПрежде чем пустить запись в эфир, мастер разрезал свою контрольную ленту. Она на монтажном столе.', 'memory', 's2_web');
        };
        if (progress.step === 'clue') { setMode('instrument'); instruments.openRadio(listen); }
        else listen();
        break;
      }
      case 'splice': {
        const play = () => {
          const first = changeSeason('verify-tape');
          card('Контрольная лента', 'На дорожке «приём» — щелчок и стук. На дорожке «ответ» — голос, записанный при вынутом штекере. В конце слышно, как водитель кричит из окна: «Двенадцатый! До депо!» На коробке мастер написал: «Если ребёнок в автобусе, почему ему всё ещё звонят домой?»', 'memory');
          if (first) sound.say('s2_duplicate', undefined, .85);
        };
        if (progress.step === 'splice') { setMode('instrument'); instruments.openTape(play); }
        else play();
        break;
      }
      case 'ticket':
        if (changeSeason('ticket')) {
          sound.pickup();
          card('Билет № 12', 'Рядом с шарфом Лиды два билета. На втором корявая «К» смотрит в другую сторону. Тузик достал из-под сиденья варежку. В кабине дважды стукнули. Тузик застыл. Возле боковых дверей красный аварийный рычаг.', 'note');
        } else {
          card('Билет № 12', 'Билет на двоих проездом через дом № 12. В графе «багаж» водитель пририсовал собачью лапу.', 'note');
        }
        break;
      case 'office':
        changeSeason('dispatch-key');
        card('Путевой лист', '«Приёмная велела считать по голосам. Записал двоих. Проверил салон: один ребёнок. Попросил сказать, где мама. Мальчик показал на диспетчерскую, а в динамике ответили: “Дома”». Под листом ключ. Водитель оставил мальчику открытым запасной выход.', 'note');
        break;
      case 'ledger':
        changeSeason('ledger');
        card('Журнал рейсов', 'На линии 03 дежурный записывал адреса, на 26 передавали заявки из мастерской. Линию 12 слушали только пассажиры. Лида зачеркнула фамилии и оставила адреса: «Если нас опять перепутают, пусть каждый сам решит, куда выйти». Под страницей отпечатался номер дома, в котором мальчик больше не живёт.', 'note');
        break;
      case 'relay':
        setMode('instrument');
        instruments.openRelay((line) => {
          if (line === 12) {
            changeSeason('line-12');
            card('В трубке Лида', '«Сначала я услышала собственный голос. Он называл квартиру за квартирой. Я не успела сказать Косте, чтобы он молчал. Дай ему наш стук. Только стук».', 'memory', 's2_line');
          } else if (line === 3) {
            instruments.message('«Назовите ваш адрес. Я уже знаю вашу улицу». Этот голос уже был на контрольной ленте.');
            sound.say('s2_duplicate');
          } else {
            instruments.message('Линия мастерской. Слышно пустой динамик.');
            sound.cassette();
          }
        });
        break;
      case 'mic':
        chooseSeason('Микрофон', 'Можно дать стук только Косте. Другие пассажиры всё ещё ждут, куда им идти. Если прочитать оставленные Лидой адреса, их услышит каждый, кто сидит на линии.', [
          ['Дать стук и прочитать адреса', 'addresses', 'Мальчик ответил одним ударом. Из соседней трубки спросили: «Дом двенадцать, это мне?» Тузик рвётся к запасному выходу.'],
          ['Дать условный стук для семьи', 'signal', 'В трубке ответили знакомым ритмом. Потом стало слышно, как плачет ребёнок. Тузик тянет к запасному выходу.'],
        ]);
        break;
      case 'handoff': {
        const p = SEASON_POINTS.handoff;
        const shared = progress.decision === 'addresses';
        if (changeSeason('rendezvous')) run([
          { dur: 3.8, from: [p.x + .22, 1.48, p.z + 2.55], to: [p.x - .16, 1.40, p.z + 1.30], look: [p.x + .15, .83, p.z - .42],
            text: 'На скамейке вторая варежка. На обеих вышита та же «К» задом наперёд. За перегородкой тихо стукнули.',
            on: () => sound.knock([.40, .63, 1.27], true) },
          { dur: 5.4, from: [p.x - .09, 1.37, p.z + 1.17], to: [p.x + .21, 1.35, p.z + .95], look: [p.x - .35, .62, p.z - .58],
            text: 'Лида по рации: «Костя нашёлся. Он спрашивает, выйдет ли Тузик к нему утром. Скажи ему, что выйдет».', voice: 's2_home' },
        ], () => card('Защёлка открылась', shared ? 'Лида ждёт у дальнего двора. Двое уже пошли на названные адреса. На улице стемнело. У перекрёстка ходят копии. Зоя оставила свет на крыльце.' : 'Лида увела Костю через запасной выход. Список остался в блокноте. На улице стемнело. У перекрёстка ходят копии. В доме Зои ещё горит свет.', 'memory'));
        break;
      }
      case 'delivery':
        finishSeason();
        break;
    }
  };

  const changeCase = (event: Season3Event) => {
    const next = advanceSeason3(st.season3, event);
    if (next === st.season3) return false;
    season3World.setProgress(next, true);
    checkpoint = season3Checkpoint(next);
    commit({ season3: next });
    return true;
  };
  const useCase = (id: Season3Point) => {
    if (!caseActive() || !canUseCasePoint(st.season3, id)) return;
    switch (id) {
      case 'letter': {
        const signed = st.season.decision === 'addresses'
          ? 'На обороте перечислены два адреса из эфира. Третья строка оставлена тебе.'
          : 'Вместо подписи на обороте три круглых вмятины. Две рядом, третья отдельно.';
        changeCase(id);
        sound.knock([.23, .47, 1.14], true);
        card('Письмо на завтра', `Конверт сухой, кроме одного угла. Штемпель поставлен завтрашним утром. Внутри записка Зои: «Если почтальон принесёт второй конверт, не расписывайся за меня. На почте остался журнал».\n\n${signed}`, 'note');
        break;
      }
      case 'counter':
        changeCase(id);
        card('Журнал выдачи', 'В графе «получатель» одно и то же имя стоит напротив двух мешков. У одного есть подпись Зои, у второго — отпечаток мокрой ладони. Копирку разложили по разным столам. Сверь квитанцию, бирку и табель дежурного.', 'note');
        break;
      case 'receipt':
      case 'bag-tag':
      case 'timecard': {
        const clue = EVIDENCE_TEXT[id];
        if (changeCase(id)) sound.click();
        card(clue.title, clue.text, 'note');
        break;
      }
      case 'sort':
        setMode('instrument');
        instruments.openSorting(() => {
          if (!changeCase('sort')) return;
          card('Маршрут 61', 'На донышке мешка зашито направление до водомерной. Сквозь ткань проступает ржавая бирка: «Приём через главный двор. Во время смены можно пройти ливнёвкой». Из пустого мешка пахнет мылом, которым Зоя стирает полотенца.', 'note');
        });
        break;
      case 'front':
      case 'drain': {
        if (id === 'drain' && !player.quiet) {
          toast('Люк низкий. Присядь и потяни защёлку.', 2.3);
          return;
        }
        if (!changeCase(id)) return;
        st.tod = .807;
        st.nightSeen = true;
        commit({});
        if (id === 'front') {
          sound.thud();
          sound.knock([.18, .38], false);
          makeNoise(CASE_POSITIONS.front, 27, 1.9);
          for (const [x, z, yaw] of [[28.55, 46.8, .76], [42.6, 48.1, -.92]]) {
            enemies.patrol(resolveCircle({ x, z }, .39, world.boxes), yaw);
          }
          toast('Решётка поднялась. На скрежет отозвались со двора.', 3.1);
        } else {
          sound.mechanism(true);
          toast('Люк открыт. Пройди пригнувшись к насосному пульту.', 2.7);
        }
        break;
      }
      case 'pressure':
        setMode('instrument');
        instruments.openPump(() => {
          if (!changeCase('pressure')) return;
          sound.knock([.26, .56, 1.25], true);
          toast('Затвор архива поднялся. Из лотка щёлкнул звонок.', 3);
          setMode('play');
        });
        break;
      case 'archive': {
        card('Две отметки', 'Под нечётным номером два заявления. В первом Зоя просит оставить пустой строку о жильце. Во втором просит выдать ему ключ. Бумага и подписи одинаковые. На столе лежит чистый лист копирки.', 'note');
        const list = $('seasonChoices');
        list.hidden = false;
        list.replaceChildren();
        for (const [event, label] of [['keep', 'Забрать подлинник'], ['copy', 'Оставить подлинник и снять копию']] as const) {
          const button = document.createElement('button');
          button.type = 'button';
          button.dataset.caseChoice = event;
          button.textContent = label;
          button.onclick = () => {
            if (mode !== 'card' || !changeCase(event)) return;
            sound.click();
            sound.knock([.13, .37, 1.1], true);
            card('Щелчок за стеной', event === 'keep'
              ? 'Когда ты вынул лист, в приёмном лотке возле двери что-то тяжёлое сдвинулось. У бумаги под пальцами выступил ещё один мокрый угол.'
              : 'Копирка отпечатала обе подписи. На оригинале третья строка осталась пустой. За стеной звякнул лоток, будто туда положили ключ.', 'memory');
          };
          list.append(button);
        }
        break;
      }
      case 'reply':
        if (changeCase('reply')) {
          sound.sting();
          card('До первого звонка', 'В лотке лежит ключ и оборванный талон. Над дверью застыли часы. На талоне напечатано время на три минуты позже. Почерк Зои: «Ключ подходит. В следующий раз пусть первым войдёт Тузик». Пёс положил лапу на порог и потянул тебя назад.', 'memory');
        }
        break;
    }
  };

  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const stingerFace = new THREE.Vector3();
  const scareLight = new THREE.PointLight(0xe0c6a5, 9, 4.1);
  const beginScare = (actor: Actor, from: Vec2, to: Vec2, enemy?: ReturnType<Enemies['startle']>) => {
    const p = player.pos;
    const root = actor.root;
    if (!root.parent) world.scene.add(root);
    root.visible = true;
    root.position.set(from.x, busHeight(from), from.z);
    root.rotation.y = Math.atan2(p.x - from.x, p.z - from.z);
    actor.play('scream', { speed: 2.25, fade: 0, once: true });
    actor.update(.14);
    const face = player.forward();
    scareLight.position.set(p.x + face.x * .47, player.floor + 1.81, p.z + face.z * .47);
    world.scene.add(scareLight);
    fearShot = { actor, enemy, from, to, time: 0 };
    setMode('scare');
  };
  const approachClown = (dt: number, fwd: Vec2) => {
    if (depotScared || !seasonActive() || st.season.step !== 'office') {
      if (depotCue) { depotCue = 0; sound.quietRoom(false); }
      return false;
    }
    const p = player.pos;
    const nearTicket = busContains(p) && p.z > -6.2 && p.z < .38;
    if (player.floor > .4 || !nearTicket) {
      if (depotCue) { depotCue = 0; sound.quietRoom(false); }
      return false;
    }
    if (!depotCue) {
      sound.quietRoom(true);
      sound.knock([.28, .51], true);
    }
    depotCue += dt;
    if (depotCue < 1.48) return false;
    const front = { x: ROUTE_BUS.x, z: Math.max(-7.37, p.z - 3.3) };
    const distance = Math.hypot(p.x - front.x, p.z - front.z);
    const looking = ((front.x - p.x) * fwd.x + (front.z - p.z) * fwd.z) / Math.max(.01, distance) > .58;
    if (distance < 1.45 || !clearWalk(p, front, .12, world.boxes)) return false;
    if (!looking && depotCue < 3.8) return false;
    depotScared = true;
    depotCue = 0;
    const enemy = enemies.startle(front);
    enemy.mesh.position.y = busHeight(front);
    sound.scareImpact();
    if (!looking) { sound.quietRoom(false); return false; }
    const distanceAfter = Math.max(1.48, distance - 1.45);
    const end = { x: p.x + (front.x - p.x) * distanceAfter / distance, z: p.z + (front.z - p.z) * distanceAfter / distance };
    beginScare(enemy.actor, front, end, enemy);
    return true;
  };
  const streetScare = (fwd: Vec2) => {
    const p = player.pos;
    const from = { x: p.x + fwd.x * 3.55, z: p.z + fwd.z * 3.55 };
    if ((!st.free && !inArea(from, 1)) || !clearWalk(p, from, .29, world.boxes)) return false;
    const to = { x: p.x + fwd.x * 1.37, z: p.z + fwd.z * 1.37 };
    sound.quietRoom(true);
    sound.scareImpact();
    sound.scream(.5, .71);
    beginScare(apparition, from, to);
    return true;
  };

  const updateScare = (dt: number) => {
    if (!fearShot) return;
    const { actor, enemy, from, to } = fearShot;
    fearShot.time += dt;
    const k = Math.min(1, fearShot.time / (enemy ? .22 : .15)), drift = 1 - (1 - k) ** 3;
    const at = { x: THREE.MathUtils.lerp(from.x, to.x, drift), z: THREE.MathUtils.lerp(from.z, to.z, drift) };
    const floor = busHeight(at);
    if (enemy) enemy.pos = at;
    actor.root.position.set(at.x, floor, at.z);
    actor.update(dt);
    const head = actor.root.getObjectByName('mixamorigHead');
    if (head) head.getWorldPosition(stingerFace);
    else stingerFace.set(at.x, floor + 1.78, at.z);
    stingerFace.y += .095;
    player.camera.lookAt(stingerFace);
    if (!reduceMotion.matches) player.camera.rotateZ(Math.sin(fearShot.time * 30) * .034 * (1 - Math.min(1, fearShot.time / .52)));
    if (fearShot.time >= (enemy ? .55 : .52)) {
      scareLight.removeFromParent();
      fearShot = null;
      sound.quietRoom(false);
      if (enemy) { enemy.scream = .38; enemy.cool = .60; }
      else {
        actor.root.visible = false;
        actor.root.removeFromParent();
        player.camera.rotation.set(player.pitch, player.yaw, 0);
      }
      setMode('play');
    }
  };

  /** Что рядом и перед глазами: записка, вещь, припасы или стёртая дверь. */
  const spotNear = (): Spot | null => {
    const f = player.forward();
    const base = player.pos;
    const candidates = spotCells.get(`${spotCell(base.x)},${spotCell(base.z)}`);
    if (!candidates) return null;
    const nextSeasonSpot = seasonActive() ? seasonTarget(st.season) : null;
    const nextCaseSpot = caseActive() ? caseTarget(st.season3) : null;
    let best: Spot | null = null, bd = 1.9;
    for (const s of candidates) {
      if (Math.abs((s.elevation ?? 0) - player.floor) > 0.42) continue;
      const house12Spot = s.id.startsWith('chapter2:');
      const workshopSpot = s.id.startsWith('workshop:');
      if (house12Spot && (!st.free || !house12SpotVisible(s.id, st.chapter2))) continue;
      if (workshopSpot && !seasonActive()) continue;
      if (s.kind === 'bus-door' && (!st.free || seasonWorld.bus.open || !busContains(player.pos))) continue;
      const seasonSpot = s.kind === 'season';
      if (seasonSpot && (!seasonActive() || !canUseSeasonSpot(st.season, s.id as SeasonSpot))) continue;
      const casePoint = s.kind === 'case' ? s.id.slice(5) as Season3Point : null;
      if (casePoint && (!caseActive() || !canUseCasePoint(st.season3, casePoint))) continue;
      if (s.home && s.room === 'B' && !revealed(st, s.home)) continue;
      if (s.kind === 'item' && st.taken.includes(s.id)) continue;
      if (s.kind === 'loot' && st.loot.includes(s.id)) continue;
      if (s.kind === 'street') {
        const fixture = street.fixture(s.id)!;
        if (st.street.searched.includes(s.id) || (siege && fixture.kind === 'cover')) continue;
      }
      if (s.kind === 'gate' && revealed(st, s.home!)) continue;
      if (s.kind === 'bed' && !(revealed(st, s.home!) && isNight(st.tod) && !siege)) continue;
      const dx = s.at.x - player.pos.x, dz = s.at.z - player.pos.z;
      const d = Math.hypot(dx, dz);
      const primary = s.id === nextSeasonSpot || (casePoint !== null && casePoint === nextCaseSpot);
      if (d < (primary ? 1.9 : bd) && (d < 0.6 || (dx * f.x + dz * f.z) / d > 0.35)) {
        if (house12Spot || seasonSpot || workshopSpot || casePoint || s.kind === 'street') {
          // Стол, на котором лежит предмет, не мешает взять его. Стены и стёртая дверь перекрывают взаимодействие.
          const sight = apartments.collision(player.pos, player.floor).filter((b) => s.at.x < b.minX || s.at.x > b.maxX || s.at.z < b.minZ || s.at.z > b.maxZ);
          if (!clearWalk(player.pos, s.at, 0, sight)) continue;
        }
        // Текущая цель важнее соседней улики, которую уже прочитали.
        if (primary) return s;
        bd = d; best = s;
      }
    }
    return best;
  };
  const canPetDog = () => {
    const fwd = player.forward();
    const dx = dog.pos.x - player.pos.x, dz = dog.pos.z - player.pos.z;
    const d = Math.hypot(dx, dz);
    return Math.abs(dog.floor - player.floor) < 0.65 && d < 2.75 && (d < 0.7 || dx * fwd.x + dz * fwd.z > d * 0.45)
      && clearWalk(player.pos, dog.pos, 0, apartments.collision(player.pos, player.floor));
  };
  const VERB: Record<string, string> = { bowl: 'поставить миску у порога', key: 'открыть ключом', bino: 'посмотреть в глазок через бинокль', metro: 'завести метроном' };
  const BUTTON_VERB: Partial<Record<Spot['kind'], string>> = {
    item: 'ВЗЯТЬ', loot: 'ВЗЯТЬ', tape: 'ВЗЯТЬ', note: 'ЧИТАТЬ',
    deck: 'ПЛЁНКА', pipe: 'СТУК', season: 'ДЕЙСТВИЕ', 'bus-door': 'РЫЧАГ',
  };
  const streetLabel = (s: Spot) => {
    const fixture = street.fixture(s.id)!;
    if (fixture.kind === 'stash') return 'обыскать';
    if (fixture.kind === 'bottles') return 'взять бутылку';
    if (fixture.kind === 'cover') return 'спрятаться';
    if (fixture.kind === 'door') return st.street.serviceOpen ? 'закрыть' : 'открыть';
    if (fixture.kind === 'aid') return 'перевязаться';
    if (fixture.kind === 'tap') return 'набрать воду';
    if (fixture.kind === 'cart') return st.street.moved.includes(s.id) ? 'вернуть' : 'сдвинуть';
    if (fixture.kind === 'listen') return 'слушать';
    if (fixture.kind === 'bell') return street.armed(s.id) ? 'отменить' : 'завести звонок';
    return st.street.powered.includes(s.id) ? 'погасить свет' : 'включить свет';
  };
  const spotLabel = (s: Spot): string => {
    if (s.kind === 'case') return CASE_LABELS[s.id.slice(5) as Season3Point][0];
    if (s.kind === 'street') return `${streetLabel(s)} · ${s.title.toLowerCase()}`;
    if (s.kind === 'bus-door') return 'потянуть аварийный рычаг';
    if (s.kind === 'season') return s.id === 'delivery' && st.season.step === 'complete' ? 'прочитать запись о втором сезоне' : SPOT_ACTION[s.id as SeasonSpot];
    if (s.kind === 'note') return `${s.photo ? 'посмотреть' : 'прочитать'}: ${s.title.toLowerCase()}`;
    if (s.kind === 'tape') return 'взять кассету';
    if (s.kind === 'deck') return st.chapter2 === HOUSE12.tape ? 'вставить кассету' : 'осмотреть магнитофон';
    if (s.kind === 'pipe') return 'подойти к трубе и постучать';
    if (s.kind === 'loot' || s.kind === 'drop') return `взять: ${s.title}`;
    if (s.kind === 'bed') return 'переждать ночь';
    if (s.kind === 'talk') return 'поговорить с Зоей';
    if (s.kind === 'bench') return 'верстак: улучшить оружие';
    if (s.kind === 'item') return st.hold ? 'руки заняты' : `взять: ${s.title}`;
    return canReveal(st, s.home!) ? VERB[st.hold!] ?? 'вернуть вещь' : 'стёртая комната';
  };
  const useStreet = (s: Spot) => {
    const fixture = street.fixture(s.id)!;
    const { kind, id, reward, note } = fixture;
    const value = st.street;
    if (kind === 'stash') {
      sound.mechanism(player.quiet);
      makeNoise(s.at, player.quiet ? 2.5 : 6.5, .65);
      updateStreet({ ...value, searched: [...value.searched, id] }, reward ? { [reward]: st[reward] + 1 } : {});
      if (note) card(s.title, note + (reward === 'parts' ? '\n\nПод запиской лежали детали.' : reward === 'water' ? '\n\nВ ящике осталась чистая вода.' : '\n\nМежду накладными лежала банка консервов.'), 'note');
      else toast(reward === 'water' ? 'Взята чистая вода.' : 'Ящик обыскан.', 2.2);
    } else if (kind === 'bottles') {
      if (value.bottles >= BOTTLE_LIMIT) { toast('В карманах уже три бутылки.', 1.9); return; }
      sound.glass(.27);
      updateStreet({ ...value, bottles: value.bottles + 1, searched: [...value.searched, id] });
      toast(input.touch ? 'Бутылка в кармане. Прицелься и нажми «Бросить».' : 'Бутылка в кармане. Прицелься и нажми G.', 3.3);
    } else if (kind === 'switch') {
      const on = !value.powered.includes(id);
      sound.click();
      makeNoise(s.at, 4.5, .5);
      updateStreet({ ...value, powered: on ? [...value.powered, id] : value.powered.filter(key => key !== id) });
    } else if (kind === 'door') {
      const open = !value.serviceOpen;
      if (!open && [player.pos, dog.pos, ...enemies.list.filter(e => !e.dead).map(e => e.pos)].some(street.crossing)) {
        toast('В проёме кто-то стоит.', 1.8);
        return;
      }
      sound.mechanism(player.quiet);
      makeNoise(s.at, player.quiet ? 3 : 12, .9);
      updateStreet({ ...value, serviceOpen: open });
    } else if (kind === 'aid') {
      if (st.vit.hp >= 100) { toast('Перевязка пока не нужна.', 1.9); return; }
      sound.pickup();
      updateStreet({ ...value, searched: [...value.searched, id] }, { vit: { ...st.vit, hp: Math.min(100, st.vit.hp + 28) } });
      toast('Рана перевязана.', 2);
    } else if (kind === 'tap') {
      if (st.water >= 99) { toast('В сумке больше не поместится.', 1.9); return; }
      sound.gulp();
      makeNoise(s.at, 3.9, .7);
      updateStreet({ ...value, searched: [...value.searched, id] }, { water: Math.min(99, st.water + 2) });
      toast('Две порции чистой воды. Бак опустел.', 2.4);
    } else if (kind === 'bell') {
      const result = street.setAlarm(id);
      if (result !== 'waiting') sound.mechanism(true);
      toast(result === 'armed' ? 'Звонок сработает через несколько секунд.' : result === 'cancelled' ? 'Механизм остановлен.' : 'Звонок ещё не взведён.', 2.2);
    } else if (kind === 'cart') {
      const nearby = [player.pos, dog.pos, ...enemies.list.filter(enemy => !enemy.dead).map(enemy => enemy.pos)];
      if (!street.checkCart(id, nearby)) { toast('Освободи рельсы перед тележкой.', 2.1); return; }
      const moved = value.moved.includes(id) ? value.moved.filter(key => key !== id) : [...value.moved, id];
      updateStreet({ ...value, moved });
      sound.mechanism(player.quiet);
      makeNoise(fixture.position, player.quiet ? 4.2 : 15, 1.15);
    } else if (kind === 'listen') {
      let closest: Vec2 | null = null, distance = 21;
      for (const enemy of enemies.list) {
        const d = Math.hypot(enemy.pos.x - player.pos.x, enemy.pos.z - player.pos.z);
        if (!enemy.dead && enemy.hp > 0 && d < distance) { closest = enemy.pos; distance = d; }
      }
      if (!closest) { sound.knock([.18], true); toast('За решёткой тихо. Где-то капает вода.', 2.5); return; }
      const f = player.forward();
      const dx = (closest.x - player.pos.x) / distance, dz = (closest.z - player.pos.z) / distance;
      const ahead = dx * f.x + dz * f.z, side = dz * f.x - dx * f.z;
      const where = ahead > .72 ? 'прямо' : ahead < -.72 ? 'сзади' : side > 0 ? 'справа' : 'слева';
      sound.knock([.16, .52], true);
      toast(`Шаги ${where}. ${distance < 7 ? 'Совсем близко.' : 'В соседнем проходе.'}`, 2.8);
    } else {
      const exposed = enemies.list.some(e => !e.dead && e.aware && Math.hypot(e.pos.x - player.pos.x, e.pos.z - player.pos.z) < 3.4
        && clearWalk(e.pos, player.pos, .04, world.boxes));
      if (exposed) { toast('Поздно прятаться: тебя уже видят.', 2); return; }
      const yaw = (fixture.yaw ?? 0) + Math.PI;
      cover = { exit: { ...player.pos }, yaw, quiet: player.quiet, flash: player.flashlightOn };
      player.pos = { ...fixture.position };
      player.yaw = yaw;
      player.pitch = 0;
      player.quiet = true;
      player.flashlightOn = false;
      binoOn = false;
      sound.mechanism(true);
    }
  };
  const finishReveal = (home: Spot['home'] & string) => {
    const h = homeOf(home);
    homes.reveal(home);
    commit({ found: [...st.found, memId(home)], hold: null });
    checkpoint = { ...player.pos };
    flashT = 1;
    sound.pickup();
    card(h.memory.title, h.memory.text, 'memory', `m_${home}`);
  };
  const useSpot = (s: Spot) => {
    if (s.kind === 'case') { useCase(s.id.slice(5) as Season3Point); return; }
    if (s.kind === 'street') { useStreet(s); return; }
    if (s.kind === 'season') { useSeason(s.id as SeasonSpot); return; }
    if (s.kind === 'bus-door') {
      seasonWorld.bus.unlock();
      sound.thud();
      noise = { at: { ...player.pos }, radius: 12 };
      loudT = 1.5;
      toast('Боковые двери открылись.', 2.5);
      return;
    }
    if (s.id === 'workshop:tape') {
      sound.cassette();
      card(s.title, s.text, 'memory', 's2_duplicate');
      return;
    }
    if (s.kind === 'note') {
      sound.click();
      if (s.id === HOUSE12_ID.ledger && st.chapter2 < HOUSE12.ledger) updateHouse12(HOUSE12.ledger);
      if (s.id === HOUSE12_ID.parcel && st.chapter2 === HOUSE12.room) { updateHouse12(HOUSE12.parcel); sound.pickup(); }
      const first = !!s.photo && !photoSaid;
      if (first) photoSaid = true;
      card(s.title, s.text, 'note', first ? 'h_photo' : undefined, s.photo);
      return;
    }
    if (s.kind === 'tape') {
      updateHouse12(HOUSE12.tape);
      sound.pickup();
      toast('Кассета в пакете с номером 2619. Магнитофон остался в шестой квартире.', 5);
      return;
    }
    if (s.kind === 'deck') {
      if (st.chapter2 === HOUSE12.tape) playTape();
      else if (st.chapter2 >= HOUSE12.room) card('Вкладыш из кассеты', TAPE_LINE, 'note');
      else toast('На корпусе нацарапано «2619». Внутри пусто. Кассету оставили у кровати в третьей квартире.', 6);
      return;
    }
    if (s.kind === 'pipe') {
      if (st.chapter2 === HOUSE12.answered) {
        card('Адрес радиомастерской', 'Вход со двора, за прачечной. Костя сказал, что мастер знает, где их дверь.', 'note');
      } else {
        openKnocker('Труба отопления', 'У трубы остался рисунок из конверта. Две чёрточки рядом, третья отдельно. Костя ждёт ответа.', () => {
          sound.knock(KNOCK_PATTERN, true, .55);
          updateHouse12(HOUSE12.answered);
          card('Костя ответил', 'Из трубы: «Мама у мастера. Он знает, где наша дверь. Вход со двора, за прачечной». Тузик смотрит в окно. В стекле кто-то уже поднял руку для ответа.', 'memory');
        });
      }
      return;
    }
    if (s.kind === 'talk') { talkZoya(); return; }
    if (s.kind === 'bed') {
      // В доме, который вспомнили, ночью безопасно: можно дождаться утра.
      enemies.clear();
      st.tod = 0.27;
      st.vit = { ...st.vit, food: Math.max(0, st.vit.food - 12), water: Math.max(0, st.vit.water - 15), hp: Math.min(100, st.vit.hp + 25) };
      checkpoint = { ...player.pos };
      flashT = 1;
      commit({});
      toast('Утро. Тузик всю ночь лежал у двери.', 5);
      return;
    }
    if (s.kind === 'bench') {
      const need = arms.hasAxe && !st.axeLvl ? 3 : arms.hasGun && !st.gunLvl ? 4 : 0;
      if (!need) { toast(arms.hasAxe || arms.hasGun ? 'Здесь больше нечего улучшать.' : 'Верстак Гены. Улучшать пока нечего — нужно оружие.', 4); return; }
      if (st.parts < need) { toast(`Не хватает деталей: нужно ${need}, есть ${st.parts}. Ищи в ящиках, гаражах и мастерских.`, 5); return; }
      const axe = arms.hasAxe && !st.axeLvl;
      commit(axe ? { parts: st.parts - need, axeLvl: 1 } : { parts: st.parts - need, gunLvl: 1 });
      sound.pickup();
      toast(axe ? 'Топор заточен и насажен заново: бьёт в полтора раза сильнее.' : 'Автомат вычищен и смазан: бьёт сильнее.', 5);
      return;
    }
    if (s.kind === 'loot' || s.kind === 'drop') {
      const dropped = s.kind === 'drop';
      if (dropped) {
        const index = trophies.indexOf(s);
        if (index < 0) return;
        trophies.splice(index, 1);
        s.mesh?.removeFromParent();
      } else if (s.mesh) s.mesh.visible = false;
      const k = s.loot!;
      const loot = dropped ? st.loot : [...st.loot, s.id];
      if (k === 'food') commit({ loot, food: st.food + 1 });
      else if (k === 'water') commit({ loot, water: st.water + 1 });
      else if (k === 'ammo') { arms.ammo += 15; commit({ loot }); }
      else if (k === 'parts') commit({ loot, parts: st.parts + 1 });
      else { arms.give(k); if (k === 'gun') arms.ammo += 30; commit({ loot }); }
      sound.click();
      if (k === 'axe') sound.say('h_axe');
      toast(k === 'axe' ? `Топор. ${input.touch ? 'Кнопка ⚔' : 'Левая кнопка мыши или пробел'} — ударить.`
        : k === 'gun' ? 'Автомат и 30 патронов. Патроны береги: копий по ночам много.'
          : k === 'ammo' ? 'Патроны: +15.' : k === 'parts' ? `Детали: ${st.parts}. Пригодятся на верстаке в мастерской.` : `В сумке: ${s.title}. ${input.touch ? 'Кнопки 🥫 и 💧' : 'Клавиши 1 и 2'} — поесть и попить.`, 5);
      return;
    }
    if (s.kind === 'item') {
      const it = itemOf(s.id)!;
      if (!canTake(st, it)) { toast('В руках уже есть вещь. Сначала верни её хозяину.', 4); return; }
      homes.hideItem(s.id);
      commit({ taken: [...st.taken, s.id], hold: s.id });
      sound.click();
      sound.say(`h_${s.id}`);
      toast(`${it.text}\nТузик нюхает её и тянет к двери.${s.id === 'bino' ? `\n${input.touch ? 'Кнопка 🔭' : 'Клавиша V'} — посмотреть в бинокль.` : ''}`, 7);
      return;
    }
    if (!canReveal(st, s.home!)) {
      toast(st.hold ? 'Эта вещь не отсюда. Комната не отзывается.' : 'Комнату стёрли. Здесь не хватает вещи, которую помнил хозяин.', 5);
      return;
    }
    if (st.hold === 'bino') {
      // Сквозь помехи в бинокль видно комнату такой, какой её помнил хозяин.
      homes.reveal(s.home!);
      peek = { t: 3, home: 'tema', view: homes.peekView('tema') };
      setMode('peek');
      sound.sting();
      return;
    }
    finishReveal(s.home!);
  };

  const clock = new THREE.Clock();
  const viewCone = new THREE.Frustum(), viewMatrix = new THREE.Matrix4();
  const actorBound = new THREE.Sphere(new THREE.Vector3(), 2.5);
  const drawActor = (actor: Actor, at = actor.root.position) => {
    actorBound.center.copy(at);
    actorBound.center.y += 1.2;
    // Схема движения и коллизии живут отдельно от видимости меша.
    const visible = high || viewCone.intersectsSphere(actorBound);
    actor.root.children[0].visible = visible;
    return visible;
  };
  let t = 0;
  let nextFrameAt = 0;
  let nextSunShadowAt = 0;
  let nextFlashShadowAt = 0;
  let lastActivity = 0;
  let wasIdle = false;
  let hadFlash = false;
  let wasPortrait = false;
  const frame = (now: number) => {
    requestAnimationFrame(frame);
    if (document.hidden) { clock.getDelta(); nextFrameAt = 0; return; }
    const portrait = input.touch && innerHeight > innerWidth;
    if (portrait !== wasPortrait) {
      $('rotate').style.display = portrait ? 'flex' : 'none';
      wasPortrait = portrait;
      drawOnce = true;
    }
    if (portrait) { clock.getDelta(); nextFrameAt = 0; return; }
    if (mode === 'instrument') {
      // Экран прибора непрозрачный. Рисуем только его, чтобы не расходовать кадр на невидимый город.
      instruments.update(now);
      input.frame();
      if (input.hit('Escape')) { sound.say(null); setMode('play'); }
      clock.getDelta();
      nextFrameAt = 0;
      return;
    }
    const activeView = mode === 'play' || mode === 'cine' || mode === 'peek' || mode === 'climb' || mode === 'scare';
    if (!activeView && !drawOnce) {
      if (mode === 'map' && input.hit('KeyM')) setMode('play');
      else for (const key of ['KeyE', 'KeyF', 'KeyX', 'KeyC', 'KeyM', 'Digit1', 'Digit2', 'Space']) input.hit(key);
      clock.getDelta(); nextFrameAt = 0;
      return;
    }
    const calm = mode === 'play' && !drawOnce && !input.active && !siege && recoveryT <= 0 && !noise && !depotCue;
    if (!calm || lastActivity === 0) lastActivity = now;
    const idle = input.touch && calm && now - lastActivity > 2400;
    if (idle !== wasIdle) {
      wasIdle = idle;
      nextFrameAt = 0;
      adaptive.resetWindow();
    }
    const interval = activeView && input.touch ? 1000 / (idle ? 20 : 30) : 0;
    if (interval > 0 && now + 0.8 < nextFrameAt) return;
    nextFrameAt = interval > 0 && now - nextFrameAt < interval ? nextFrameAt + interval : now + interval;
    const raw = clock.getDelta();
    const dt = Math.min(0.05, raw);
    t += dt;
    const look = input.frame();
    const playing = mode === 'play';
    const night = isNight(st.tod);
    let zoom = false;
    if (playing) {
      playT += dt;
      if (selected === 'auto' && !idle && adaptive.sample(raw)) applyQuality();
      st.tod = advanceClock(st.tod, dt);
      // Оборона двора: ночь стоит, пока не выйдет время.
      if (siege) {
        st.tod = 0;
        siege.left -= dt;
        if (siege.left <= 0) { siege = null; enemies.clear(); st.tod = 0.27; st.vit = { ...st.vit, hp: Math.max(st.vit.hp, 60) }; playEnding(); }
      }
      if (input.hit('KeyF') && !cover) { player.flashlightOn = !player.flashlightOn; sound.click(); }
      if (input.hit('KeyC') && !cover) {
        player.quiet = !player.quiet;
        toast(player.quiet ? 'Ты присел. Шаги звучат тише.' : 'Ты выпрямился.', 2);
      }
      if (!cover && season3World.throughDrain(player.pos)) player.quiet = true;
      input.run = effort.update(dt, !cover && input.run, !cover && Math.hypot(input.moveX, input.moveZ) > .08, player.quiet);
      player.flashPower = 1 - daylight(st.tod) * 0.8;
      if (cover) {
        input.hand = false;
        const yaw = THREE.MathUtils.clamp(player.yaw - look.x * .0023, cover.yaw - .31, cover.yaw + .31);
        const pitch = THREE.MathUtils.clamp(player.pitch - look.y * .0023, -.18, .22);
        player.yaw = yaw; player.pitch = pitch;
        player.update(dt, input, { x: 0, y: 0 }, [], world.half, true);
      } else player.update(dt, input, look, apartments.collision(player.pos, player.floor), world.half, false, floorHeight);
      const fwd = player.forward();
      const inApartments = apartments.inside(player.pos);
      const indoors = inApartments || homes.inside(player.pos) !== null || places.inside(player.pos) || seasonWorld.inside(player.pos) || season3World.inside(player.pos);
      if (st.free && st.chapter2 === HOUSE12.street && Math.hypot(player.pos.x - ENTRANCE.x, player.pos.z - ENTRANCE.z) < 3.6) {
        updateHouse12(HOUSE12.entrance);
        if (!noCine) run([
          { dur: 4.2, from: [ENTRANCE.x + 1.3, 1.55, ENTRANCE.z + 4], to: [ENTRANCE.x + 0.2, 1.55, ENTRANCE.z + 1], look: [ENTRANCE.x, 1.45, ENTRANCE.z - 0.9], title: 'ГЛАВА 2. ДОМ 12', text: 'Из подъезда стучат. Тузик завилял хвостом, как будто узнал кого-то.', on: () => sound.knock([0.3, 0.54], true) },
        ], () => toast('У ящиков записка. Тузика тут уже знали.', 6));
      }

      // Голод и жажда.
      if (input.hit('Digit1')) { if (st.food > 0) { st.food--; st.vit = eat(st.vit); sound.gulp(); hud(); } else toast('Еды нет. Ищи в домах, в магазине и в ящиках на улицах.', 4); }
      if (input.hit('Digit2')) { if (st.water > 0) { st.water--; st.vit = drink(st.vit); sound.gulp(); hud(); } else toast('Воды нет. Ищи в домах, в магазине и в ящиках на улицах.', 4); }
      const low = st.vit.food <= 0 || st.vit.water <= 0 ? 2 : st.vit.food < 20 || st.vit.water < 20 ? 1 : 0;
      if (low > hungerTold) toast(low === 2 ? 'Сил больше нет: без еды и воды здоровье уходит.' : st.vit.water < 20 ? 'Хочется пить.' : 'Хочется есть.', 5);
      hungerTold = low;

      // Пёс ведёт по запаху: сначала двор (к двери нужного дома), потом находки на улицах.
      const yardHome = !st.met || (allFound() && !st.free) ? 'zoya' : yardGoal(st);
      let goal: Vec2 | null = yardHome ? homes.door(yardHome) : null;
      const nextSeasonSpot = seasonActive() ? seasonTarget(st.season) : null;
      if (caseActive()) {
        const next = caseTarget(st.season3);
        goal = next ? CASE_POSITIONS[next] : null;
        if (st.season3.step === 'counter' && !season3World.inside(player.pos)) goal = POST_ENTRY;
      } else if (seasonActive()) goal = nextSeasonSpot ? SEASON_POINTS[nextSeasonSpot] : null;
      else if (st.free) goal = inApartments ? null : ENTRANCE;
      else if (goal && homes.inside(player.pos) === yardHome) goal = null;
      else if (!yardHome) goal = memories.filter((m) => !m.found).sort((a, b) => Math.hypot(a.at.x - player.pos.x, a.at.z - player.pos.z) - Math.hypot(b.at.x - player.pos.x, b.at.z - player.pos.z))[0]?.at ?? null;
      currentGoal = goal;
      if (inApartments && !apartments.onStairs(player.pos) && Math.abs(player.floor - dog.floor) > 2) {
        dog.floor = player.floor;
        const colliders = apartments.collision(player.pos, player.floor);
        const ahead = { x: player.pos.x + fwd.x, z: player.pos.z + fwd.z };
        dog.place(clearWalk(player.pos, ahead, CFG.dogRadius, colliders) ? ahead : player.pos, colliders);
      }
      const target = st.free && inApartments ? apartments.target(st.chapter2) : undefined;
      const guideFloor = target?.elevation ?? 0;
      const localGoal = target && Math.abs(player.floor - guideFloor) < 0.2 && Math.abs(dog.floor - guideFloor) < 0.2 ? target.at : null;
      dog.update(dt, t, player.pos, fwd, inApartments ? localGoal : goal, 90, apartments.collision(dog.pos, dog.floor));
      dog.floor = floorHeight(dog.pos, dog.floor);
      if (dog.barked) sound.bark(Math.hypot(dog.pos.x - player.pos.x, dog.pos.z - player.pos.z));
      if (night && !siege) { shooter.update(dt, player.pos, fwd, world.lamps, Math.max(1, st.nights)); if (shooter.appeared) sound.sting(); } else shooter.mesh.visible = false;
      // Зоя поворачивается к тому, кто вошёл.
      const zd = Math.hypot(player.pos.x - zoya.root.position.x, player.pos.z - zoya.root.position.z);
      if (zd < 7) { const want = Math.atan2(player.pos.x - zoya.root.position.x, player.pos.z - zoya.root.position.z); let dy = want - zoya.root.rotation.y; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2; zoya.root.rotation.y += dy * Math.min(1, dt * 3); }
      const footstep = player.stride - stepAt > (input.run ? 1.1 : 0.8);
      if (footstep) { stepAt = player.stride; sound.step(player.quiet); }
      const onGlass = !cover && street.onGlass(player.pos, player.floor);
      if (onGlass && player.moving && (!wasGlass || footstep)) {
        sound.glass(player.quiet ? .25 : .78);
        makeNoise(player.pos, player.quiet ? 3.1 : input.run ? 18 : 11, .74);
      }
      wasGlass = onGlass;

      // Оружие.
      const tenseSeason = seasonActive() && (st.season.step !== 'complete' || (caseActive() && st.season3.step === 'pressure'));
      loudT = Math.max(0, loudT - dt);
      if (loudT === 0) noise = null;
      const ring = street.takeRinging(dt);
      if (ring) {
        const d = Math.hypot(ring.x - player.pos.x, ring.z - player.pos.z);
        if (d < 31) sound.alarm(1 / (1 + (d / 6) ** 1.4));
        makeNoise(ring, 25, 2.25);
      }
      if (input.hit('KeyG') && !cover && st.street.bottles > 0 && street.throw(player.camera.position, player.camera.getWorldDirection(new THREE.Vector3()))) {
        sound.swing();
        updateStreet({ ...st.street, bottles: st.street.bottles - 1 });
      }
      const impact = street.projectile(dt, floorHeight);
      if (impact) {
        sound.glass(1.15 / (1 + Math.hypot(impact.x - player.pos.x, impact.z - player.pos.z) * .071));
        makeNoise(impact, 24, 1.65);
      }
      if (input.hit('KeyX') && !cover) { arms.swap(); sound.click(); hud(); }
      const ev = arms.update(dt, !cover && input.fire, () => effort.swing());
      if (ev === 'swing' || ev === 'shot') {
        const melee = ev === 'swing';
        if (melee) sound.swing();
        else { sound.shot(); loudT = 2.2; noise = { at: { ...player.pos }, radius: 27 }; }
        const dir = player.camera.getWorldDirection(new THREE.Vector3());
        const ray = new THREE.Ray(player.camera.position, dir);
        const range = melee ? WEAPON.axeRange : WEAPON.gunRange;
        const wall = ballistics.trace(ray, range, [...world.boxes, ...places.bulletBoxes, ...apartments.bulletBoxes, ...season3World.bulletBoxes]);
        const hit = melee
          ? player.floor < .5 && enemies.hit(player.pos, fwd, wall.pane ? wall.distance : range, .5, WEAPON.axeDmg * (st.axeLvl ? 1.5 : 1), world.boxes, tenseSeason) ? 0 : null
          : enemies.shoot(ray, wall.distance, WEAPON.gunDmg * (st.gunLvl ? 1.5 : 1));
        const end = ray.at(hit ?? wall.distance, new THREE.Vector3());
        if (!melee) ballistics.fire(arms.muzzle(), end);
        if (hit !== null) sound.thud();
        else if (wall.pane) {
          ballistics.damage(wall.pane, end, dir);
          sound.glass();
          if (melee) { loudT = 1.2; noise = { at: end, radius: 12 }; }
        }
        hud();
      }
      else if (ev === 'empty') { sound.dry(); if (arms.hasAxe) { arms.cur = 'axe'; hud(); } toast('Патроны кончились.', 2.5); }
      else if (ev === 'tired') { sound.breath(); toast('Переведи дыхание, чтобы ударить топором.', 2); }

      // Ночные копии.
      if (!cover && approachClown(raw, fwd)) return;
      if (!dispatchWatch && night && tenseSeason && st.season.step === 'home' && Math.hypot(player.pos.x - DISPATCH.x, player.pos.z - DISPATCH.z) < 18) {
        dispatchWatch = true;
        enemies.patrol(resolveCircle({ x: 55.7, z: 43 }, .37, world.boxes), 1.47);
        enemies.patrol(resolveCircle({ x: 65, z: 53 }, .37, world.boxes), -1.15);
      }
      const tick = enemies.update(dt, {
        player: player.pos, fwd, running: input.run && player.moving, moving: player.moving, quiet: player.quiet,
        flash: player.flashlightOn, night, indoors, elevated: player.floor > .5, dog: dog.pos, boxes: world.boxes,
        nooks: world.nooks, area: st.free ? null : AREA, floorAt: busHeight, siege: !!siege, season: tenseSeason, noise,
        concealed: cover !== null, illuminated: street.lit(player.pos, player.floor),
        visibleAnimations: !high,
      });
      recoveryT = tick.near ? 6 : Math.max(0, recoveryT - dt);
      st.vit = stepVitals(st.vit, dt, input.run && player.moving, indoors && recoveryT === 0 && !player.moving);
      if (tick.damage) { st.vit = hurt(st.vit, tick.damage); hitT = 1; sound.pain(); }
      if (tick.screamed) sound.scream();
      if (night && !wasNight) st.nights++;
      wasNight = night;
      heartT -= dt;
      if (tick.near && heartT <= 0) { heartT = st.vit.hp < 40 ? 0.6 : 0.95; sound.heart(); }
      sound.setNight(tick.near ? 1 : night ? .45 : 0);
      growlT -= dt;
      if (tick.near && growlT <= 0) { growlT = 5; sound.growl(); }
      for (const p of tick.died) {
        sound.dissolve();
        if (Math.random() < 0.45) {
          // Иногда от копии остаётся то, что было у человека, из которого её слепили.
          const kind = arms.hasGun && Math.random() < 0.5 ? 'ammo' : Math.random() < 0.5 ? 'food' : 'water';
          const at = resolveCircle(p, .45, world.boxes);
          trophies.push(places.drop(`drop:${++drops}`, kind, at, busHeight(at)));
        }
      }
      if (night && !st.nightSeen && !cover && !noCine && !cine.active) { st.nightSeen = true; playNight(); }
      else if (night && !nightTold) { nightTold = true; toast('Ночь. Копии слышат шаги и обходят препятствия. Присядь и выключи фонарик, чтобы пройти незаметно.', 6); }
      if (!night) nightTold = false;

      // Стирание: ночью сильнее.
      const dDog = Math.hypot(dog.pos.x - player.pos.x, dog.pos.z - player.pos.z);
      pressure = stepErasure(pressure, dt * (night && dDog > CFG.safe ? 1.5 : 1), dDog);
      if (!st.free && !inArea(player.pos, 1.2) && inArea(player.pos, -1) && t - edgeT > 15) { edgeT = t; toast('Дальше стёрто. Пока двор не вспомнит своих, город не пустит.', 5); }
      if (pressure > 0.2 && !warned) { warned = true; toast('Не отходи от Тузика: город стирает тех, кого никто не помнит.', 6); }
      if (pressure >= 1) die('ТЕБЯ СТЁРЛИ', 'Рядом не было никого, кто тебя помнит. Держись ближе к Тузику.');
      else if (st.vit.hp <= 0) die('ТЕБЯ НЕ СТАЛО', tick.damage ? 'Уйди за угол и затаись, чтобы сбить преследование. Оставь немного сил на рывок.' : 'Без еды и воды долго не протянуть. Ищи припасы в домах и в магазине.');

      if (mode === 'play') {
        const closeDrop = trophies.find((drop) => Math.abs((drop.elevation ?? 0) - player.floor) < .4
          && Math.hypot(drop.at.x - player.pos.x, drop.at.z - player.pos.z) < .88
          && clearWalk(player.pos, drop.at, .02, apartments.collision(player.pos, player.floor)));
        if (closeDrop) useSpot(closeDrop);
      }
      near = player.floor > 0.5 ? null : memories.find((m) => !m.found && Math.hypot(m.at.x - player.pos.x, m.at.z - player.pos.z) < 2.2) ?? null;
      spot = spotNear();
      climbTarget = st.free ? apartments.traverse(player.pos, player.floor, fwd) : null;
      if (spot?.kind === 'season' || spot?.kind === 'case') near = null;
      else if (near) spot = null;
      if (input.hit('KeyE') && mode === 'play' && !cine.active) {
        if (cover) { leaveCover(); sound.mechanism(true); }
        else if (near) pick(near);
        else if (climbTarget) {
          climbing = { target: climbTarget, from: { ...player.pos }, floor: player.floor, elapsed: 0 };
          sound.step();
          setMode('climb');
        }
        else if (spot) useSpot(spot);
        else if (canPetDog()) dog.pet();
      }
      zoom = mode === 'play' && !cover && st.hold === 'bino' && (input.zoom || binoOn);
      scareClock.step(Math.min(raw, .14), mode === 'play' && player.moving && st.met && (st.free || st.nightSeen)
        && !siege && !indoors && player.floor < .2 && !zoom && Math.abs(player.pitch) < .42 && !tick.near
        && !near && !spot && !climbTarget && !sound.speaking && !player.readingPalm, () => streetScare(fwd));

      if (!st.free && playT > 4 && playT - dt <= 4) toast(input.touch ? 'Зажми ✋ — посмотри на ладонь.' : 'Зажми Q — посмотри на ладонь.', 4.5);
      if (!st.free && playT > 10 && playT - dt <= 10) toast('Тузик что-то чует. Иди за ним.', 5);
      saveT += dt;
      if (saveT > 5) { saveT = 0; commit({}); }
    } else {
      for (const k of ['KeyE', 'KeyF', 'KeyX', 'KeyC', 'KeyG', 'Digit1', 'Digit2']) input.hit(k);
      near = null;
      spot = null;
      climbTarget = null;
      if (mode === 'scare') updateScare(Math.min(.18, raw));
      if (mode === 'climb' && climbing) {
        const { target, from, floor } = climbing;
        climbing.elapsed += raw;
        const k = Math.min(1, climbing.elapsed / (target.kind === 'ladder' ? 1.18 : .72));
        const ease = k * k * (3 - 2 * k);
        const sideways = target.kind === 'ladder' ? Math.max(0, (k - .3) / .7) : ease;
        player.pos = { x: THREE.MathUtils.lerp(from.x, target.to.x, sideways), z: THREE.MathUtils.lerp(from.z, target.to.z, sideways) };
        player.floor = THREE.MathUtils.lerp(floor, target.floor, ease) + (target.kind === 'window' ? Math.sin(k * Math.PI) * .48 : 0);
        player.update(0, input, look, [], world.half, true);
        if (k >= 1) {
          // Тузик остаётся рядом с лестничным пролётом, пока игрок на балконе.
          if (target.floor === 0 && dog.floor > .5) {
            dog.floor = 0;
            dog.place(target.to, world.boxes);
          }
          climbing = null;
          sound.step();
          setMode('play');
        }
      }
    }
    if (input.hit('KeyM')) { if (mode === 'play') openMap(); else if (mode === 'map') setMode('play'); }
    if (input.hit('Escape') && mode === 'play') setMode('pause');
    if (mode === 'peek' && peek) {
      const { from, to } = peek.view;
      player.camera.position.set(from.x, 1.6, from.z);
      player.camera.lookAt(to.x, 1.39, to.z);
      peek.t -= Math.min(raw, .18);
      zoom = true;
      if (peek.t <= 0) { const home = peek.home; peek = null; finishReveal(home); zoom = false; }
    } else if (mode !== 'play') zoom = false;

    // Интерфейс.
    const fov = mode === 'peek' ? 38 : zoom ? 24 : 70;
    if (Math.abs(player.camera.fov - fov) > 0.1) { player.camera.fov += (fov - player.camera.fov) * Math.min(1, dt * 14); player.camera.updateProjectionMatrix(); }
    // Цель — одной строкой сверху.
    const holdIt = st.hold ? itemOf(st.hold) : null, nextHome = yardGoal(st);
    const goalNow = caseActive() ? season3Objective(st.season3) : seasonActive() ? seasonObjective(st.season) : st.free ? house12Objective(st.chapter2, apartments.inside(player.pos))
      : siege ? 'Продержись до рассвета'
        : !st.met ? 'Иди за Тузиком: во втором доме кто-то есть'
          : holdIt ? `Верни вещь хозяину: ${holdIt.name} → дом ${homeOf(holdIt.owner).num}`
            : nextHome ? `Найди вещь в доме ${homeOf(nextHome).num}`
              : allFound() ? (arms.hasAxe ? 'Поговори с Зоей' : 'Возьми топор в пне во дворе') : 'Осмотри двор: Тузик что-то чует';
    if (goalNow !== goalText) { goalText = goalNow; $('goal').textContent = goalNow; }
    setHidden('binoMask', !zoom);
    const binoButton = $('bBino');
    if (binoButton.getAttribute('aria-pressed') !== String(zoom)) binoButton.setAttribute('aria-pressed', String(zoom));
    if (zoom) player.camera.layers.disable(FIRST_PERSON_LAYER); else player.camera.layers.enable(FIRST_PERSON_LAYER);
    const nearDog = mode === 'play' && !cover && !near && !spot && !climbTarget && canPetDog();
    const hiding = !!cover && mode === 'play';
    setHidden('coverMask', !hiding);
    document.body.classList.toggle('hiding', hiding);
    setHidden('bThrow', mode !== 'play' || !!cover || st.street.bottles === 0);
    changeText('bThrowN', String(st.street.bottles));
    setHidden('bagBottle', st.street.bottles === 0);
    changeText('nBottle', String(st.street.bottles));
    const label = mode !== 'play' ? '' : cover ? 'выйти из укрытия' : near ? `взять: ${near.title.toLowerCase()}` : climbTarget?.label ?? (spot ? spotLabel(spot) : nearDog ? 'погладить Тузика' : '');
    setHidden('prompt', input.touch || !label);
    if (!input.touch) changeText('prompt', label ? `E — ${label}` : '');
    $('bAct').style.display = label && input.touch ? 'flex' : 'none';
    const spotButton = spot?.kind === 'case' ? CASE_LABELS[spot.id.slice(5) as Season3Point][1] : spot?.kind === 'street'
      ? (street.fixture(spot.id)!.kind === 'cover' ? 'В ШКАФ' : street.fixture(spot.id)!.kind === 'aid' ? 'ПЕРЕВЯЗКА' : streetLabel(spot).toUpperCase())
      : (spot && BUTTON_VERB[spot.kind]) ?? 'ДВЕРЬ';
    changeText('bAct', cover ? 'ВЫЙТИ' : climbTarget ? 'ЛЕЗТЬ' : nearDog ? 'ГЛАДИТЬ' : near ? 'ВЗЯТЬ' : spotButton);
    if (flashT > 0) flashT = Math.max(0, flashT - dt * 1.2);
    $('flash').style.opacity = String(flashT);
    if (hitT > 0) hitT = Math.max(0, hitT - dt * 2);
    $('hit').style.opacity = String(hitT * 0.8);
    const p = mode === 'erased' ? 1 : pressure;
    const gray = Math.max(p, mode === 'erased' ? 1 : grayOf(st.vit.hp));
    $('static').style.opacity = String(Math.pow(p, 1.3) * 0.9);
    const busExposure = depotCue ? 1 - .44 * Math.min(1, depotCue / .46) : mode === 'scare' ? .81 : 1;
    const filter = gray > .01 || busExposure < 1 ? `grayscale(${gray.toFixed(2)}) brightness(${((1 - gray * .25) * busExposure).toFixed(2)})` : '';
    if (canvas.style.filter !== filter) canvas.style.filter = filter;
    $('vig').style.opacity = String(0.55 + gray * 0.45);
    $('erase').style.opacity = p > 0.03 ? '1' : '0';
    $('eraseBar').style.width = `${Math.round(p * 100)}%`;
    $('barFood').style.width = `${Math.round(st.vit.food)}%`;
    $('barWater').style.width = `${Math.round(st.vit.water)}%`;
    const endurance = Math.round(effort.energy);
    $('barEffort').style.width = `${endurance}%`;
    $('effort').setAttribute('aria-valuenow', String(endurance));
    $('effort').classList.toggle('winded', effort.winded);
    $('bQuiet').setAttribute('aria-pressed', String(player.quiet));
    $('needs').classList.toggle('low', st.vit.food < 20 || st.vit.water < 20);
    changeText('clock', siege ? `☾ до рассвета ${Math.floor(Math.max(0, siege.left) / 60)}:${String(Math.floor(Math.max(0, siege.left) % 60)).padStart(2, '0')}` : `${daylight(st.tod) < 0.25 ? '☾' : '☀'} ${clockText(st.tod)}`);
    sound.setPressure(p);
    if (toastT > 0) { toastT -= dt; if (toastT <= 0) $('toast').style.opacity = '0'; }

    animateMemories(memories, t);
    world.setTime(st.tod);
    cine.update(raw);
    const camera = cine.active ? cine.cam : player.camera;
    const cameraPosition = camera.position;
    if (!high) {
      camera.updateWorldMatrix(true, false);
      viewCone.setFromProjectionMatrix(viewMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    }
    const streetVisible = high || places.seesStreet(cameraPosition, viewCone);
    world.update(t, cameraPosition, streetVisible, high ? null : viewCone);
    street.update(dt, cameraPosition, streetVisible);
    updateProps(cameraPosition, !high);
    seasonWorld.update(cameraPosition, high, streetVisible);
    season3World.update(cameraPosition, streetVisible, high ? null : viewCone);
    homes.update(t, cameraPosition, high ? null : viewCone, streetVisible);
    apartments.update(t, cameraPosition, high ? null : viewCone, streetVisible);
    ballistics.update(dt);
    murka.visible = revealed(st, 'zoya');
    if (murka.visible) {
      (murka.userData.tail as THREE.Mesh).rotation.z = Math.sin(t * 2.2) * 0.5;
      if (!murkaSaid && mode === 'play' && Math.hypot(player.pos.x - murka.position.x, player.pos.z - murka.position.z) < 3) { murkaSaid = true; sound.say('h_murka'); toast('Мурка ест из своей миски.', 4); }
    }
    hero.update(player, dt, cine.active, cine.heroMark, arms.cur);
    dogShadow.visible = dog.mesh.visible && cameraPosition.distanceToSquared(dog.mesh.position) < 28 * 28;
    dogShadow.position.set(dog.pos.x, groundShade(dog.pos.x, dog.pos.z, dog.floor), dog.pos.z);
    dogShadow.rotation.y = dog.mesh.rotation.y;
    const zp = zoya.root.position;
    zoyaShadow.visible = zoya.root.visible && cameraPosition.distanceToSquared(zp) < 22 * 22;
    zoyaShadow.position.set(zp.x, groundShade(zp.x, zp.z, zp.y), zp.z);
    arms.show(!cover && !cine.active && (mode === 'play' || mode === 'peek') && !player.readingPalm);
    const flashVisible = player.showFlash(!cine.active);
    if (drawActor(zoya)) zoya.update(dt);
    if (shooter.mesh.visible && drawActor(shooterBody, shooter.mesh.position)) shooterBody.update(dt);
    for (const enemy of enemies.list) drawActor(enemy.actor);
    if (high) {
      const refreshBoth = drawOnce || !input.touch;
      const sunDue = drawOnce || now >= nextSunShadowAt;
      const flashDue = flashVisible && (drawOnce || !hadFlash || now >= nextFlashShadowAt);
      // На телефоне разносим две карты теней по соседним кадрам.
      const sunFirst = sunDue && (!flashDue || (hadFlash && nextSunShadowAt <= nextFlashShadowAt));
      if (sunDue && (refreshBoth || sunFirst)) {
        world.refreshSunShadow();
        renderer.shadowMap.needsUpdate = true;
        nextSunShadowAt = now + (input.touch ? 100 : 64);
      }
      if (flashDue && (refreshBoth || !sunFirst)) {
        player.refreshFlashShadow();
        renderer.shadowMap.needsUpdate = true;
        nextFlashShadowAt = now + (input.touch ? (drawOnce ? 50 : 100) : 64);
      }
    }
    hadFlash = flashVisible;
    finish.render(world.scene, camera);
    drawOnce = false;
  };
  player.update(0, input, { x: 0, y: 0 }, world.boxes, world.half, true);
  arms.update(0, false);
  requestAnimationFrame(frame);

  // Для проверок и отладки.
  (window as unknown as Record<string, unknown>).__game = {
    player, hero, dog, world, shooter, homes, enemies, arms, apartments, ballistics, seasonWorld, season3World, effort, scareClock, street,
    get cover() { return cover; }, get noise() { return noise; },
    get mode() { return mode; }, get pressure() { return pressure; }, get found() { return found; },
    get st() { return st; }, get spot() { return spot; },
    setTime(v: number) { st.tod = v; }, setVit(v: Partial<Vitals>) { st.vit = { ...st.vit, ...v }; },
    start: startGame, cine, playIntro, playNight, playEnding, talkZoya, zoya,
    openMap,
    get siege() { return siege; }, setSiegeLeft(v: number) { if (siege) siege.left = v; },
    setQuality(h: boolean) { selected = h ? 'high' : 'low'; applyQuality(); },
  };
}

void boot();
