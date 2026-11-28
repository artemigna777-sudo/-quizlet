/** Готовые модели (Poly Haven, CC0 — см. CREDITS.md): загрузка, кэш и материалы «под PS1». */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ps1 } from './gfx';

export interface Proto { root: THREE.Group; size: THREE.Vector3 }
const cache = new Map<string, Promise<Proto>>();
const loader = new GLTFLoader();

/** Мелкая обстановка исчезает за пределами читаемой дистанции. Корни моделей
 * остаются доступны для взаимодействий, а сбитые стёкла — для баллистики. */
export function propVisibility(scene: THREE.Scene) {
  const props: { detail: THREE.Object3D; at: THREE.Vector3; size: number; visible: boolean }[] = [];
  scene.updateMatrixWorld(true);
  scene.traverse((root) => {
    if (typeof root.userData.propSize !== 'number') return;
    props.push({ detail: root.children[0], at: root.getWorldPosition(new THREE.Vector3()), size: root.userData.propSize, visible: true });
  });
  const previous = new THREE.Vector3(Infinity, Infinity, Infinity);
  let lastBudget = false;
  return (camera: THREE.Vector3, economy: boolean) => {
    if (lastBudget === economy && camera.distanceToSquared(previous) < .6) return;
    previous.copy(camera);
    lastBudget = economy;
    for (const prop of props) {
      const reach = (economy ? 9 : 17) + Math.min(prop.size, 3.8) * (economy ? 7.6 : 11);
      const limit = reach + (prop.visible ? 2 : 0);
      prop.visible = prop.at.distanceToSquared(camera) < limit * limit;
      prop.detail.visible = prop.visible;
    }
  };
}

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
      const materials = new Map<THREE.Material, THREE.MeshLambertMaterial>();
      gltf.scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const src = mesh.material as THREE.MeshStandardMaterial;
        if (!materials.has(src)) {
          const map = src.map ?? null;
          if (map) { map.magFilter = THREE.NearestFilter; map.minFilter = THREE.LinearMipmapLinearFilter; map.generateMipmaps = true; }
          materials.set(src, ps1(new THREE.MeshLambertMaterial({ map, color: map ? 0xffffff : src.color, side: src.side, transparent: src.transparent, alphaTest: src.transparent ? 0.5 : src.alphaTest })));
        }
        mesh.material = materials.get(src)!;
      });
      // Ставим на пол и центрируем: модель стоит в (0, 0, 0) своей группы.
      let box = new THREE.Box3().setFromObject(gltf.scene);
      // Некоторые модели сохранены в сантиметрах — приводим к метрам.
      if (Math.max(...box.getSize(new THREE.Vector3()).toArray()) > 6) { gltf.scene.scale.setScalar(0.1); box = new THREE.Box3().setFromObject(gltf.scene); }
      const c = box.getCenter(new THREE.Vector3());
      gltf.scene.position.set(-c.x, -box.min.y, -c.z);
      const root = new THREE.Group();
      root.add(gltf.scene);
      batchParts(gltf.scene);
      const size = box.getSize(new THREE.Vector3());
      root.userData.propSize = Math.max(size.x, size.y, size.z);
      return { root, size };
    });
    cache.set(id, p);
  }
  return p;
}

/** Пропсы статичны: их непрозрачные детали с одинаковым материалом можно рисовать за один вызов. */
function batchParts(root: THREE.Object3D) {
  root.updateWorldMatrix(true, true);
  const orientation = root.matrixWorld.determinant();
  const batches = new Map<THREE.Material, Map<string, THREE.Mesh[]>>();
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material) || mesh.material.transparent || mesh.matrixWorld.determinant() * orientation <= 0) return;
    const geometry = mesh.geometry as THREE.BufferGeometry;
    if (Object.keys(geometry.morphAttributes).length) return;
    const key = JSON.stringify([!!geometry.index, Object.entries(geometry.attributes).sort().map(([name, value]) => [name, value.itemSize, value.normalized, value.array.constructor.name])]);
    const layouts = batches.get(mesh.material) ?? new Map<string, THREE.Mesh[]>();
    const peers = layouts.get(key) ?? [];
    peers.push(mesh);
    layouts.set(key, peers);
    batches.set(mesh.material, layouts);
  });
  const toLocal = root.matrixWorld.clone().invert();
  for (const [material, layouts] of batches) for (const meshes of layouts.values()) {
    if (meshes.length < 2) continue;
    const parts = meshes.map((mesh) => mesh.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(toLocal, mesh.matrixWorld)));
    const geometry = mergeGeometries(parts);
    parts.forEach((part) => part.dispose());
    if (!geometry) continue;
    // Пустые узлы сохраняют трансформации на случай, если у меша были дочерние детали.
    for (const mesh of meshes) {
      const parent = mesh.parent!;
      while (mesh.children.length) parent.attach(mesh.children[0]);
      mesh.removeFromParent();
    }
    root.add(new THREE.Mesh(geometry, material));
  }
}
