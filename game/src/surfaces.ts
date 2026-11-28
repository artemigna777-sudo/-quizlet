import { canvasTex } from './gfx';
import { rng } from './logic';

/** Поры и мелкие пятна запекаются в цвет карты, в том числе для экономного режима. */
export function surfaceGrain(ctx: CanvasRenderingContext2D, w: number, h: number, rgb: readonly [number, number, number], seed: number, strength = 1) {
  const random = rng(seed);
  const fields = [[4, 14], [13, 10], [41, 7]].map(([size, gain]) => ({ size, gain, data: Float32Array.from({ length: size * size }, () => random() * 2 - 1) }));
  const image = ctx.createImageData(w, h);
  const blend = (a: number, b: number, t: number) => a + (b - a) * t;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let shade = (random() * 2 - 1) * 9;
    for (const { size, gain, data } of fields) {
      const u = x * size / w, v = y * size / h, i = Math.floor(u), j = Math.floor(v);
      const p = (i + 1) % size, q = (j + 1) % size;
      shade += gain * blend(blend(data[j * size + i], data[j * size + p], u - i), blend(data[q * size + i], data[q * size + p], u - i), v - j);
    }
    const i = (y * w + x) * 4;
    image.data[i] = rgb[0] + shade * strength;
    image.data[i + 1] = rgb[1] + shade * strength;
    image.data[i + 2] = rgb[2] + shade * strength;
    image.data[i + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
}

export function concretePaving() {
  return canvasTex(192, 192, (ctx, w, h) => {
    surfaceGrain(ctx, w, h, [122, 122, 118], 614, .65);
    const random = rng(903);
    for (let y = 0; y < h; y += 64) for (let x = 0; x < w; x += 64) {
      const cast = ctx.createLinearGradient(x, y, x + 56, y + 60);
      cast.addColorStop(0, 'rgba(30,33,29,.18)');
      cast.addColorStop(.4, 'rgba(149,153,147,.06)');
      cast.addColorStop(1, 'rgba(214,207,188,.12)');
      ctx.fillStyle = cast; ctx.fillRect(x, y, 64, 64);
      ctx.fillStyle = '#454643'; ctx.fillRect(x, y, 64, 1.5); ctx.fillRect(x, y, 1.5, 64);
      ctx.fillStyle = '#94928a'; ctx.fillRect(x + 2, y + 1.5, 61, 1); ctx.fillRect(x + 1.5, y + 2, 1, 61);
      if (random() < .48) {
        ctx.strokeStyle = 'rgba(38,40,33,.35)'; ctx.lineWidth = .85;
        ctx.beginPath(); ctx.moveTo(x + 5 + random() * 20, y + 2);
        ctx.lineTo(x + 22, y + 16); ctx.lineTo(x + 20, y + 24); ctx.lineTo(x + 29, y + 36); ctx.stroke();
      }
    }
  }, [8, 8]);
}

export function paintedBlocks() {
  return canvasTex(160, 128, (ctx, w, h) => {
    surfaceGrain(ctx, w, h, [212, 208, 196], 52, .66);
    const random = rng(521);
    for (let j = 0; j < 4; j++) {
      for (let i = -1; i < 3; i++) {
        const x = i * 80 + (j % 2) * 40, y = j * 32;
        const wash = ctx.createLinearGradient(0, y, 0, y + 32);
        wash.addColorStop(0, 'rgba(82,83,73,.26)'); wash.addColorStop(.22, 'rgba(181,175,159,.04)'); wash.addColorStop(1, 'rgba(251,243,222,.18)');
        ctx.fillStyle = wash; ctx.fillRect(x, y, 80, 32);
        ctx.fillStyle = '#969386'; ctx.fillRect(x, y, 1.5, 32); ctx.fillRect(x, y, 80, 1.6);
        ctx.fillStyle = 'rgba(248,241,222,.55)'; ctx.fillRect(x + 2, y + 2, 1, 29); ctx.fillRect(x + 2, y + 1.6, 77, .8);
      }
    }
    for (let i = 0; i < 55; i++) {
      ctx.fillStyle = 'rgba(96,99,79,.135)';
      ctx.fillRect(random() * w, random() * h, 1 + random() * 1.8, 3 + random() * 9);
    }
  }, [5, 1.5]);
}

export function plankFloor() {
  return canvasTex(160, 160, (ctx, w, h) => {
    surfaceGrain(ctx, w, h, [111, 80, 52], 285, .46);
    const random = rng(875);
    for (let x = 0; x < w; x += 32) {
      ctx.fillStyle = x % 64 ? 'rgba(31,23,15,.16)' : 'rgba(184,153,108,.1)'; ctx.fillRect(x + 1, 0, 31, h);
      ctx.fillStyle = '#35281e'; ctx.fillRect(x, 0, 1, h); ctx.fillRect(x + 1, 18 + x * 1.37 % 110, 31, .9);
      for (let i = 0; i < 12; i++) {
        const u = x + 2 + random() * 28, y = random() * h, length = 12 + random() * 50;
        ctx.strokeStyle = i % 2 ? 'rgba(205,167,107,.126)' : 'rgba(45,28,16,.2)'; ctx.lineWidth = .8;
        ctx.beginPath(); ctx.moveTo(u, y); ctx.quadraticCurveTo(u + 2, y + length * .56, u - 1, y + length); ctx.stroke();
      }
    }
  }, [5, 5]);
}
