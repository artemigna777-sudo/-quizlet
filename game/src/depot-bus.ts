import * as THREE from 'three';
import { canvasTex, lambert } from './gfx';
import { surfaceGrain } from './surfaces';
import type { Vec2 } from './config';
import type { Box } from './logic';
import { DEPOT } from './season2';

export const ROUTE_BUS = {
  x: DEPOT.x - 4, front: -8.55, rear: .76, half: 1.45, floor: .34,
  sideDoorZ: -.38, sideDoorWidth: 1.46,
} as const;
export const BUS_DOOR = { x: ROUTE_BUS.x + 1.00, z: ROUTE_BUS.sideDoorZ };

export function busContains(p: Vec2) {
  return Math.abs(p.x - ROUTE_BUS.x) < ROUTE_BUS.half && p.z > ROUTE_BUS.front && p.z < ROUTE_BUS.rear;
}

export function busHeight(p: Vec2): number {
  const b = ROUTE_BUS;
  if (busContains(p)) return b.floor;
  const x = p.x - b.x;
  if (Math.abs(x) < .82 && p.z >= b.rear && p.z < b.rear + .69) return b.floor * (1 - (p.z - b.rear) / .69);
  if (x >= b.half && x < b.half + .61 && Math.abs(p.z - b.sideDoorZ) < b.sideDoorWidth / 2) return b.floor * (1 - (x - b.half) / .61);
  return 0;
}

interface YardKit {
  root: THREE.Group;
  box(x: number, y: number, z: number, w: number, h: number, d: number, mat: THREE.Material, solid?: boolean, layer?: THREE.Group): void;
  hit(x: number, z: number, w: number, d: number, y: number, h: number): Box;
  batch(geometry: THREE.BufferGeometry, material: THREE.Material): void;
  pane(x: number, y: number, z: number, w: number, h: number, yaw?: number, layer?: THREE.Group): THREE.Mesh;
  sign(message: string, x: number, y: number, z: number, width: number, color?: string, angle?: number): void;
}

export function buildRouteBus(d: YardKit, boxes: Box[], movePane: (mesh: THREE.Mesh) => void) {
  const { x, front, rear, half, floor, sideDoorZ: door, sideDoorWidth: doorWidth } = ROUTE_BUS;
  const X = x - DEPOT.x, length = rear - front, middle = (front + rear) / 2;
  const right = X + half;
  const wheelRadius = .478;
  const axles = [front + 1.74, rear - 2.74];
  const paint = (main: number, chips: string) => lambert({ map: canvasTex(160, 96, (g, w, h) => {
    surfaceGrain(g, w, h, [main >> 16, (main >> 8) & 255, main & 255], 471, .57);
    const dirt = g.createLinearGradient(0, h * .64, 0, h);
    dirt.addColorStop(0, 'rgba(43,41,36,0)'); dirt.addColorStop(1, 'rgba(41,36,33,.26)');
    g.fillStyle = dirt; g.fillRect(0, h * .64, w, h * .36);
    g.fillStyle = chips;
    for (let i = 0; i < 98; i++) g.fillRect(i * 67 % w, (i * 27 + (i >> 2)) % h, .4 + i % 4, .5 + (i % 3) * .4);
  }, [2, 1]) });
  const body = paint(0xb7a074, '#78614c8c'), ivory = paint(0xc0b496, '#9c8d748c');
  const stripe = paint(0x536958, '#3c50408c'), metal = lambert({ color: 0x505451 });
  const rubber = lambert({ color: 0x29282a }), seat = paint(0x454c46, '#5f605091');
  const floorMat = paint(0x555553, '#63615a91'), rail = lambert({ color: 0xa29982 });
  const amber = lambert({ color: 0xc17b3b }), red = lambert({ color: 0x843d34 });
  const pale = lambert({ color: 0xc5b28e });

  d.box(X, .199, middle, 2.64, .158, length - .13, rubber);
  d.box(X, floor - .037, middle, 2.90, .074, length, floorMat);
  // Ломаный профиль крыши закрывает борта и оставляет небольшой скруглённый свес.
  d.box(X, 2.53, middle, 2.94, .165, length + .12, ivory);
  d.box(X, 2.647, middle, 2.56, .114, length - .06, ivory);
  d.box(X, 2.712, middle, 1.98, .054, length - .29, ivory);
  d.box(X - .65, 2.758, -3.85, .72, .066, 1.19, metal);
  d.box(X + .19, 2.75, -1.3, .62, .054, .88, ivory);

  const frontWall = front + .035, rearWall = rear - .063;
  d.box(X, .865, frontWall, 2.90, 1.20, .16, body, true);
  d.box(X, 1.60, frontWall, 2.91, .27, .15, stripe);
  d.box(X, 2.439, frontWall, 2.93, .23, .16, ivory);
  for (const side of [-1, 1]) {
    d.box(X + side * 1.342, 1.985, frontWall, .224, .65, .17, body);
    d.box(X + side * 1.08, .83, front - .062, .36, .22, .073, pale);
    d.box(X + side * 1.215, .55, front - .075, .14, .11, .07, amber);
    d.box(X + side * 1.248, .87, rear + .05, .16, .23, .08, red);
    d.box(X + side * 1.35, .38, front + .30, .16, .14, .6, rubber);
  }
  d.box(X, 1.981, frontWall, .046, .67, .13, metal);
  for (const side of [-1, 1]) d.pane(X + side * .615, 1.991, front - .052, 1.17, .585, Math.PI);
  d.box(X, .34, front - .07, 2.94, .17, .24, metal);
  d.box(X, .186, rear + .07, 2.94, .15, .18, metal);
  d.box(X, .81, front - .066, 1.43, .25, .044, rubber);
  for (const y of [.739, .802, .865]) d.box(X, y, front - .094, 1.36, .022, .024, metal);
  d.sign('12 · ДЕПО', X, 2.39, front - .059, 1.38, '#38392d', Math.PI);

  for (const side of [-1, 1]) {
    const wallX = X + side * half;
    const ranges = side < 0 ? [[front, rear]] : [[front, door - doorWidth / 2], [door + doorWidth / 2, rear]];
    for (const [a, b] of ranges) {
      const z = (a + b) / 2, size = b - a;
      d.box(wallX, 1.196, z, .16, .436, size, body);
      let edge = a;
      for (const axle of axles) {
        const cutFrom = axle - .52, cutTo = axle + .52;
        if (cutTo <= a || cutFrom >= b) continue;
        const end = Math.max(edge, cutFrom);
        if (end > edge) d.box(wallX, .66, (edge + end) / 2, .16, .638, end - edge, body);
        edge = Math.min(b, cutTo);
      }
      if (edge < b) d.box(wallX, .66, (edge + b) / 2, .16, .638, b - edge, body);
      d.box(wallX, 1.425, z, .17, .22, size, stripe);
      d.box(wallX, 1.640, z, .154, .23, size, body);
      d.hit(wallX, z, .16, size, 1.005, 1.52);
      d.box(wallX, 2.374, z, .17, .185, size, ivory);
      const count = Math.max(1, Math.round(size / 1.38)), span = size / count;
      for (let i = 0; i < count; i++) {
        d.box(wallX, 2.016, a + i * span, .161, .605, .11, ivory);
        d.pane(wallX + side * .007, 2.02, a + (i + .5) * span, span - .115, .536, side * Math.PI / 2);
      }
      d.box(wallX, 2.014, b, .161, .61, .105, ivory);
    }
    for (const z of axles) {
      const wheelX = X + side * (half - .12);
      const rimX = wheelX + side * .151;
      const tire = new THREE.CylinderGeometry(wheelRadius, wheelRadius, .29, 16).rotateZ(Math.PI / 2).translate(wheelX, wheelRadius, z);
      d.batch(tire, rubber);
      d.batch(new THREE.CylinderGeometry(.246, .246, .048, 12).rotateZ(Math.PI / 2).translate(rimX, wheelRadius, z), metal);
      d.batch(new THREE.CylinderGeometry(.104, .104, .060, 10).rotateZ(Math.PI / 2).translate(rimX + side * .022, wheelRadius, z), rail);
      const skirtX = X + side * (half + .125);
      d.box(skirtX, .946, z, .094, .16, 1.08, stripe);
      for (const end of [-1, 1]) d.box(skirtX, .715, z + end * .497, .094, .32, .108, stripe);
      const wellX = X + side * 1.19;
      d.box(wellX, .60, z, .54, .52, 1.03, floorMat, true);
      d.box(wellX + side * .023, .915, z, .493, .122, .87, metal);
    }
    for (const z of [-6.18, -5.11, -4.04, -2.95, -.27]) {
      if (side > 0 && Math.abs(z - door) < .97) continue;
      const sx = X + side * .995;
      d.box(sx, .565, z, .73, .115, .62, seat, true);
      d.box(sx, .817, z - .271, .72, .52, .099, seat);
      d.box(sx, .82, z - .329, .70, .46, .039, metal);
      for (const leg of [-1, 1]) d.box(sx + leg * .238, .43, z + .065, .084, .18, .32, metal);
    }
    d.box(X + side * .62, 2.319, -3.7, .050, .050, 6.85, rail);
    for (const z of [-6.59, -4.67, -2.55, -.72]) {
      d.box(X + side * .62, 2.42, z, .058, .248, .051, metal);
      d.box(X + side * .62, 2.265, z + .37, .043, .15, .043, rail);
    }
    const corner = X + side * 1.152;
    d.box(corner, 1.145, rearWall, .632, 1.60, .15, body, true);
    d.box(corner, 2.088, rearWall, .64, .34, .157, ivory);
    // Две створки заднего входа сложены у стоек.
    d.box(X + side * .825, 1.272, rear + .293, .13, 1.86, .62, stripe, true);
    d.box(X + side * .825, 2.171, rear + .293, .152, .11, .642, metal);
    d.box(X + side * .70, 1.42, rear - .20, .043, 2.13, .043, rail);
  }
  d.box(X, 2.327, rearWall, 2.92, .358, .16, ivory);
  d.sign('12', X, 2.315, rear + .044, .91, '#4a5042');
  for (let i = 0; i < 3; i++) {
    const top = floor - i * .107;
    d.box(X, top * .5, rear + .125 + i * .191, 1.40, top, .253, metal);
    d.box(right + .063 + i * .167, top * .5, door, .22, top, 1.28, metal);
  }

  d.box(X, 1.147, front + .25, 2.51, .205, .59, metal, true);
  d.box(X - .79, .559, front + .768, .53, .10, .49, seat, true);
  d.box(X - .79, .85, front + .996, .49, .54, .084, seat);
  d.box(X - .79, .42, front + .768, .17, .16, .24, metal);
  d.batch(new THREE.TorusGeometry(.148, .021, 6, 12).rotateX(-.61).translate(X - .83, 1.338, front + .57), rubber);
  d.box(X - .83, 1.248, front + .54, .036, .20, .036, metal);

  d.box(right - .072, 1.36, door - doorWidth / 2, .09, 2.02, .092, rail);
  d.box(right - .072, 1.36, door + doorWidth / 2, .09, 2.02, .092, rail);
  d.box(right - .191, 1.49, door + .79, .19, .14, .18, metal);
  d.box(right - .284, 1.48, door + .79, .105, .057, .072, red);
  const doorLeaves: { leaf: THREE.Group; glass: THREE.Mesh; side: number }[] = [];
  const sideBlock = d.hit(right, door, .16, doorWidth, 1.22, 1.78);
  for (const side of [-1, 1]) {
    const leaf = new THREE.Group(), z = door + side * (doorWidth / 4 + .012);
    d.root.add(leaf);
    d.box(right, .863, z, .113, 1.036, .68, stripe, false, leaf);
    d.box(right, 1.409, z, .12, .13, .686, body, false, leaf);
    d.box(right, 2.328, z, .13, .15, .686, stripe, false, leaf);
    for (const edge of [-1, 1]) d.box(right, 1.87, z + edge * .312, .113, .86, .067, metal, false, leaf);
    const glass = d.pane(right + .004, 1.88, z, .554, .79, Math.PI / 2, leaf);
    doorLeaves.push({ leaf, glass, side });
  }
  let open = false;
  return {
    get open() { return open; },
    unlock() {
      if (open) return;
      open = true;
      const index = boxes.indexOf(sideBlock);
      if (index >= 0) boxes.splice(index, 1);
      for (const { leaf, glass, side } of doorLeaves) {
        leaf.position.set(.11, 0, side * .686);
        movePane(glass);
      }
    },
  };
}
