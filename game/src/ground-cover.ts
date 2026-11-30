import * as THREE from 'three';
import { rng } from './logic';

/** Сорняки вдоль бордюров собираются в одну сетку на квартал. */
export function groundCover(cx: number, cz: number, inner: number, yard: boolean, paved: boolean) {
  const random = rng(7331 + (cx + 256) * 17 + (cz + 256) * 89);
  const positions: number[] = [], colors: number[] = [], flex: number[] = [];
  const base = new THREE.Color(0x434832), dry = new THREE.Color(0xa39c65), green = new THREE.Color(0x78874f);
  const patch = (x: number, z: number, spread: number, density: number, height: number) => {
    for (let i = 0; i < density; i++) {
      const angle = random() * Math.PI * 2, distance = Math.sqrt(random()) * spread;
      const px = x + Math.cos(angle) * distance, pz = z + Math.sin(angle) * distance;
      const facing = random() * Math.PI * 2, width = .015 + random() * .034;
      const vx = Math.cos(facing) * width, vz = Math.sin(facing) * width, length = height * (.41 + random() * .8);
      const bx = Math.cos(angle) * length * .36, bz = Math.sin(angle) * length * .36;
      const bottom = paved ? .057 : .052;
      const a = [px - vx, bottom, pz - vz], b = [px + vx, bottom, pz + vz];
      const c = [px + bx * .48 - vx * .55, bottom + length * .63, pz + bz * .48 - vz * .55];
      const d = [px + bx * .48 + vx * .55, bottom + length * .63, pz + bz * .48 + vz * .55];
      const tip = [px + bx, bottom + length, pz + bz];
      positions.push(...a, ...b, ...c, ...c, ...b, ...d, ...c, ...d, ...tip);
      flex.push(0, 0, length * .44, length * .44, 0, length * .44, length * .44, length * .44, length);
      const leaf = random() < .4 ? dry : green;
      const middle = base.clone().lerp(leaf, .61 + random() * .26);
      for (const col of [base, base, middle, middle, base, middle, middle, middle, leaf]) colors.push(col.r, col.g, col.b);
    }
  };
  for (let j = 0; j < 13; j++) {
    const side = j % 4, edge = (side < 2 ? -1 : 1) * (inner * .5 - .37 - random() * .39);
    const offset = (random() - .5) * (inner - 3);
    const x = side % 2 ? cx + edge : cx + offset;
    const z = side % 2 ? cz + offset : cz + edge;
    patch(x, z, .29 + random() * .63, 12 + Math.floor(random() * 16), .16 + random() * .3);
  }
  if (yard) for (const [x, z, spread] of [[-3.04, -1.73, .5], [3.22, -1.3, .62], [-3.02, 1.72, .52], [3.16, 1.48, .51], [-10.8, 1.38, .91], [10.7, -1.64, .8]]) {
    patch(cx + x, cz + z, spread, 23, .34);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('bladeFlex', new THREE.Float32BufferAttribute(flex, 1));
  geometry.computeVertexNormals();
  return geometry;
}
