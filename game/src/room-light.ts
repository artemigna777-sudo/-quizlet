import * as THREE from 'three';
import type { Box } from './logic';

/** Свет и контактные тени сохраняются в цвете вершин пола. */
export function roomFloor(
  width: number, depth: number, walls: readonly Box[],
  lights: ReadonlyArray<{ x: number; z: number; width: number; depth: number; tint: [number, number, number] }>,
) {
  const mesh = new THREE.PlaneGeometry(width, depth, Math.ceil(width * 2.7), Math.ceil(depth * 2.7));
  const positions = mesh.getAttribute('position');
  const colors = new Float32Array(positions.count * 3);
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i), z = -positions.getY(i);
    const edge = Math.min(width * .5 - Math.abs(x), depth * .5 - Math.abs(z));
    let contact = (1 - THREE.MathUtils.smoothstep(edge, .04, .85)) * .31;
    for (const wall of walls) {
      const dx = Math.max(0, wall.minX - x, x - wall.maxX);
      const dz = Math.max(0, wall.minZ - z, z - wall.maxZ);
      const shade = 1 - THREE.MathUtils.smoothstep(Math.hypot(dx, dz), .04, .62);
      contact = Math.max(contact, .42 * shade);
    }
    const base = 1 - contact;
    let red = base, green = base, blue = base;
    for (const light of lights) {
      const distance = Math.hypot((x - light.x) / light.width, (z - light.z) / light.depth);
      const strength = 1 - THREE.MathUtils.smoothstep(distance, .12, 1);
      red += light.tint[0] * strength;
      green += light.tint[1] * strength;
      blue += light.tint[2] * strength;
    }
    colors.set([red, green, blue], i * 3);
  }
  mesh.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return mesh;
}
