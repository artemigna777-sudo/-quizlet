import * as THREE from 'three';
import { canvasTex } from './gfx';
import { rng } from './logic';

/** Один проход по небу. У горизонта цвет совпадает с туманом, поэтому кварталы мягко теряются вдали. */
export function buildSky(scene: THREE.Scene) {
  const random = rng(59);
  const clouds = canvasTex(128, 128, (ctx, w, h) => {
    for (let i = 0; i < 155; i++) {
      const x = random() * w, y = random() * h, size = 4 + random() * 25;
      for (const dx of [-w, 0, w]) for (const dy of [-h, 0, h]) {
        const cloud = ctx.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, size);
        cloud.addColorStop(0, 'rgba(255,255,255,.15)');
        cloud.addColorStop(.53, 'rgba(255,255,255,.11)');
        cloud.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.save();
        ctx.translate(x + dx, y + dy); ctx.scale(1, .55); ctx.translate(-x - dx, -y - dy);
        ctx.fillStyle = cloud; ctx.fillRect(x + dx - size, y + dy - size, size * 2, size * 2);
        ctx.restore();
      }
    }
  });
  clouds.magFilter = THREE.LinearFilter;
  clouds.minFilter = THREE.LinearMipmapLinearFilter;
  const horizon = new THREE.Color(), zenith = new THREE.Color(), sun = new THREE.Vector3();
  const material = new THREE.ShaderMaterial({
    depthWrite: false,
    side: THREE.BackSide,
    uniforms: {
      horizon: { value: horizon }, zenith: { value: zenith }, sun: { value: sun },
      layers: { value: clouds }, day: { value: 0 }, twilight: { value: 0 },
    },
    vertexShader: /* glsl */`
      varying vec3 ray;
      void main() {
        ray = position;
        vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
        gl_Position = clip.xyww;
      }`,
    fragmentShader: /* glsl */`
      varying vec3 ray;
      uniform vec3 horizon, zenith, sun;
      uniform sampler2D layers;
      uniform float day, twilight;
      void main() {
        vec3 direction = normalize(ray);
        float lift = max(direction.y, 0.0);
        vec3 sky = mix(horizon, zenith, smoothstep(0.0, .75, lift));
        vec2 cloudUv = direction.xz * (.36 / (.26 + lift));
        float cloud = smoothstep(.35, .79, texture2D(layers, cloudUv).a);
        float towardSun = dot(sun, direction);
        float haze = pow(max(0.0, towardSun), 10.0);
        sky += vec3(.39, .15, .048) * twilight * haze * smoothstep(0.0, .14, lift);
        vec3 cloudColor = mix(zenith * .60, mix(vec3(.52,.61,.67), vec3(.58,.34,.23), twilight * .7), day * .62 + twilight * .35);
        sky = mix(sky, cloudColor, cloud * smoothstep(.025, .24, lift) * .67);
        float solarDisc = smoothstep(.9994,.99975,towardSun) * smoothstep(-.048,.014,sun.y);
        float lunarDisc = smoothstep(.99933,.9997,-towardSun) * smoothstep(.15,.65,1.0-day);
        sky += solarDisc * vec3(.96,.69,.37) + lunarDisc * vec3(.58,.66,.77);
        gl_FragColor = vec4(sky, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(10, 20, 10), material);
  dome.name = 'Небо';
  dome.frustumCulled = false;
  dome.renderOrder = 1000;
  scene.add(dome);
  const nightTop = new THREE.Color(0x0d1425), dayTop = new THREE.Color(0x7396ba), duskTop = new THREE.Color(0x575f82);
  return (fog: THREE.Color, day: number, twilight: number, angle: number) => {
    horizon.copy(fog);
    zenith.copy(nightTop).lerp(dayTop, day).lerp(duskTop, twilight * .64);
    sun.set(Math.cos(angle), Math.sin(angle), -.44).normalize();
    material.uniforms.day.value = day;
    material.uniforms.twilight.value = twilight;
  };
}
