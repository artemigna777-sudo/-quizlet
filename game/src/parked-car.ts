import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { lambert } from './gfx';

/** Общие кузова для стоящих машин, один материал и один вызов отрисовки на машину. */
export function parkedCars() {
  const material = lambert({ vertexColors: true });
  const templates = new Map<number, THREE.BufferGeometry>();
  const rim = 0x85817a, rubber = 0x242629, bumper = 0x505456, glass = 0x3e565e;
  const tint = new THREE.Color();
  return (paint: number) => {
    let template = templates.get(paint);
    if (template) return new THREE.Mesh(template, material);
    const geometry: THREE.BufferGeometry[] = [];
    const part = (shape: THREE.BufferGeometry, colour: number, x: number, y: number, z: number) => {
      tint.setHex(colour);
      const count = shape.getAttribute('position').count, values = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) { values[i * 3] = tint.r; values[i * 3 + 1] = tint.g; values[i * 3 + 2] = tint.b; }
      shape.setAttribute('color', new THREE.BufferAttribute(values, 3));
      geometry.push(shape.translate(x, y, z));
    };
    const box = (colour: number, x: number, y: number, z: number, w: number, h: number, d: number) => part(new THREE.BoxGeometry(w, h, d), colour, x, y, z);
    const wheel = (colour: number, x: number, y: number, z: number, radius: number, width: number) => part(new THREE.CylinderGeometry(radius, radius, width, 8).rotateX(Math.PI / 2), colour, x, y, z);
    box(rubber, 0, .33, 0, 3.72, .15, 1.45);
    box(paint, 0, .66, 0, 4.14, .52, 1.74);
    box(paint, .19, .952, 0, 3.77, .092, 1.67);
    box(paint, -.20, 1.011, 0, 2.22, .057, 1.62);
    const cab = new THREE.BoxGeometry(2.21, .59, 1.57);
    const points = cab.getAttribute('position');
    for (let i = 0; i < points.count; i++) if (points.getY(i) > 0) points.setXYZ(i, points.getX(i) * .75 - .07, points.getY(i), points.getZ(i) * .88);
    cab.computeVertexNormals();
    part(cab, glass, -.20, 1.316, 0);
    box(paint, -.27, 1.626, 0, 1.72, .078, 1.42);
    for (const side of [-1, 1]) {
      box(bumper, 0, .624, side * .876, 3.93, .063, .02);
      box(paint, -.285, 1.339, side * .752, .088, .58, .055);
      box(bumper, .19, .876, side * .882, .23, .025, .035);
      box(bumper, -.66, .876, side * .883, .23, .025, .035);
      box(0xd6d0a9, 2.073, .79, side * .634, .036, .142, .33);
      box(0x933f34, -2.079, .77, side * .62, .033, .128, .32);
      for (const x of [-1.31, 1.31]) {
        wheel(rubber, x, .326, side * .811, .326, .225);
        wheel(rim, x, .326, side * .937, .161, .042);
      }
    }
    box(bumper, 2.076, .48, 0, .152, .12, 1.75);
    box(bumper, -2.076, .48, 0, .152, .12, 1.75);
    box(rubber, 2.085, .778, 0, .046, .153, .86);
    box(0xb5ad94, -2.101, .658, 0, .034, .104, .356);
    template = mergeGeometries(geometry)!;
    geometry.forEach((part) => part.dispose());
    templates.set(paint, template);
    return new THREE.Mesh(template, material);
  };
}
