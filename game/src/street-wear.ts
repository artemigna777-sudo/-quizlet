import * as THREE from 'three';
import { canvasTex } from './gfx';
import { rng } from './logic';

/** Пятна и тени с запечённой прозрачностью, один материал на все кварталы. */
export function streetWear() {
  const map = canvasTex(256, 64, (ctx) => {
    const shadow = ctx.createRadialGradient(32, 32, 1, 32, 32, 29);
    shadow.addColorStop(0, 'rgba(18,21,19,.68)');
    shadow.addColorStop(.43, 'rgba(21,28,23,.45)');
    shadow.addColorStop(1, 'rgba(26,30,23,0)');
    ctx.fillStyle = shadow; ctx.fillRect(0, 0, 64, 64);

    const random = rng(161);
    const water = ctx.createLinearGradient(70, 14, 116, 52);
    water.addColorStop(0, 'rgba(22,37,42,.66)');
    water.addColorStop(.61, 'rgba(107,133,141,.62)');
    water.addColorStop(1, 'rgba(64,81,84,.28)');
    const outline = new Path2D();
    outline.moveTo(70, 38);
    outline.bezierCurveTo(72, 16, 84, 25, 90, 17);
    outline.bezierCurveTo(103, 9, 119, 18, 119, 27);
    outline.bezierCurveTo(132, 39, 110, 44, 106, 50);
    outline.bezierCurveTo(100, 55, 92, 45, 83, 48);
    outline.bezierCurveTo(74, 48, 73, 42, 70, 38);
    ctx.strokeStyle = 'rgba(22,25,24,.29)'; ctx.lineWidth = 4; ctx.stroke(outline);
    ctx.fillStyle = water; ctx.fill(outline);
    ctx.save(); ctx.clip(outline);
    for (let i = 0; i < 16; i++) {
      ctx.fillStyle = i % 4 ? 'rgba(165,186,190,.14)' : 'rgba(35,47,44,.18)';
      ctx.fillRect(69 + random() * 53, 22 + random() * 28, 3 + random() * 19, 1);
    }
    ctx.restore();

    for (let i = 0; i < 210; i++) {
      const angle = random() * 6.28, r = Math.sqrt(random()) * 29;
      ctx.fillStyle = ['#44413169', '#bb8b4d91', '#61523b96', '#9e734f81', '#d6ae6a78'][i % 5];
      ctx.fillRect(160 + Math.cos(angle) * r, 32 + Math.sin(angle) * r, 1 + random() * 3, 1 + random() * 2);
    }
    // Прямоугольная контактная тень под стеной. Плавные края скрывают границу карты.
    for (let i = 0; i < 11; i++) {
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(194 + i, 2 + i, 60 - i * 2, 60 - i * 2, 7);
      else ctx.rect(194 + i, 2 + i, 60 - i * 2, 60 - i * 2);
      ctx.fillStyle = 'rgba(15,19,18,.085)'; ctx.fill();
    }
  });
  map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  return new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, color: 0xffffff });
}

export function wearPatch(kind: 'shadow' | 'water' | 'leaves' | 'building', x: number, y: number, z: number, width: number, depth: number, angle = 0) {
  const page = { shadow: 0, water: 1, leaves: 2, building: 3 }[kind];
  const geometry = new THREE.PlaneGeometry(width, depth).rotateX(-Math.PI / 2).rotateY(angle).translate(x, y, z);
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setX(i, (page * 64 + .5 + uv.getX(i) * 63) / 256);
  return geometry;
}
