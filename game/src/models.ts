/** Готовые модели (Poly Haven, CC0 — см. CREDITS.md): загрузка, кэш и материалы «под PS1». */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { ps1 } from './gfx';

export interface Proto { root: THREE.Group; size: THREE.Vector3 }
const cache = new Map<string, Promise<Proto>>();
const loader = new GLTFLoader();

/** Ставит модель на опору после поворота или масштабирования. */
export function restOn(object: THREE.Object3D, y: number) {
  object.position.y += y - new THREE.Box3().setFromObject(object).min.y;
}

/** Верхние грани полок в точке модели. Вызывать при расстановке, а не в игровом цикле. */
export function shelfSurfaces(object: THREE.Object3D, x = 0, z = 0): number[] {
  object.updateWorldMatrix(true, true);
  const top = new THREE.Box3().setFromObject(object).max.y;
  const hits = new THREE.Raycaster(new THREE.Vector3(x, top + 1, z), new THREE.Vector3(0, -1, 0)).intersectObject(object);
  const levels: number[] = [];
  const up = new THREE.Vector3(), normalMatrix = new THREE.Matrix3();
  for (const hit of hits) {
    if (!hit.face) continue;
    up.copy(hit.face.normal).applyNormalMatrix(normalMatrix.getNormalMatrix(hit.object.matrixWorld));
    if (up.y < .7 || levels.some((y) => Math.abs(y - hit.point.y) < .025)) continue;
    levels.push(hit.point.y);
  }
  return levels;
}

export function supportAt(object: THREE.Object3D, x: number, z: number, near: number, fallback: number): number {
  const levels = shelfSurfaces(object, x, z).filter((y) => Math.abs(y - near) <= .44);
  return levels.reduce((best, y) => Math.abs(y - near) < Math.abs(best - near) ? y : best, levels[0] ?? fallback);
}

export function loadModel(id: string): Promise<Proto> {
  let p = cache.get(id);
  if (!p) {
    p = loader.loadAsync(new URL(`models/${id}/model.gltf`, document.baseURI).href).then((gltf) => {
      gltf.scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const src = mesh.material as THREE.MeshStandardMaterial;
        const map = src.map ?? null;
        if (map) { map.magFilter = THREE.NearestFilter; map.minFilter = THREE.NearestFilter; map.generateMipmaps = false; }
        mesh.material = ps1(new THREE.MeshLambertMaterial({ map, color: map ? 0xffffff : src.color, side: src.side, transparent: src.transparent, alphaTest: src.transparent ? 0.5 : 0 }));
      });
      // Ставим на пол и центрируем: модель стоит в (0, 0, 0) своей группы.
      let box = new THREE.Box3().setFromObject(gltf.scene);
      // Некоторые модели сохранены в сантиметрах — приводим к метрам.
      if (Math.max(...box.getSize(new THREE.Vector3()).toArray()) > 6) { gltf.scene.scale.setScalar(0.1); box = new THREE.Box3().setFromObject(gltf.scene); }
      const c = box.getCenter(new THREE.Vector3());
      gltf.scene.position.set(-c.x, -box.min.y, -c.z);
      const root = new THREE.Group();
      root.add(gltf.scene);
      return { root, size: box.getSize(new THREE.Vector3()) };
    });
    cache.set(id, p);
  }
  return p;
}
