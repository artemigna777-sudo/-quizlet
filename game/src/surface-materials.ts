import * as THREE from 'three';
import { filterSurface } from './gfx';

const tiles = ['asphalt', 'masonry', 'paving', 'wood', 'plaster'] as const;
type Tile = typeof tiles[number];

/** Цветные карты общие для профилей. Рельеф подключается к освещению на высоком. */
export class SurfaceMaterials {
  private readonly profiles = new Map<THREE.Material, { base: THREE.Material; detailed: THREE.Material }>();
  private high = false;

  private constructor(private images: ReadonlyMap<Tile, THREE.Texture>) {}

  static async load() {
    const loader = new THREE.TextureLoader();
    const images = new Map<Tile, THREE.Texture>();
    await Promise.all(tiles.map(async (tile) => {
      try {
        const texture = await loader.loadAsync(new URL(`surfaces/${tile}.webp`, document.baseURI).href);
        images.set(tile, texture);
      } catch { /* У построек есть процедурные карты на случай сбоя сети. */ }
    }));
    return new SurfaceMaterials(images);
  }

  create(tile: Tile, fallback: THREE.Texture, parameters: THREE.MeshPhongMaterialParameters, bumpScale: number) {
    const image = this.images.get(tile);
    const { color = 0xffffff, vertexColors = false } = parameters;
    if (!image) return new THREE.MeshLambertMaterial({ map: fallback, color, vertexColors });
    const map = filterSurface(image.clone());
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.repeat.copy(fallback.repeat);
    if (tile === 'plaster') {
      map.minFilter = THREE.LinearMipmapLinearFilter;
      map.anisotropy = 2;
    }
    map.colorSpace = THREE.SRGBColorSpace;
    map.needsUpdate = true;
    const relief = map.clone();
    relief.colorSpace = THREE.NoColorSpace;
    relief.needsUpdate = true;
    const base = new THREE.MeshLambertMaterial({ map, color, vertexColors });
    const detailed = new THREE.MeshPhongMaterial({ ...parameters, map, bumpMap: relief, bumpScale });
    const profile = { base, detailed };
    this.profiles.set(base, profile);
    this.profiles.set(detailed, profile);
    return base;
  }

  setHigh(scene: THREE.Scene, high: boolean) {
    if (this.high === high) return;
    this.high = high;
    const materialFor = (material: THREE.Material) => {
      const profile = this.profiles.get(material);
      return profile ? high ? profile.detailed : profile.base : material;
    };
    scene.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(materialFor) : materialFor(mesh.material);
    });
  }
}
