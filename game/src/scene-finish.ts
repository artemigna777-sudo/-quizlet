import * as THREE from 'three';

/** На высоком качестве один проход добавляет контактное затемнение и ореолы яркого света. */
export class SceneFinish {
  private target: THREE.WebGLRenderTarget | null = null;
  private size = new THREE.Vector2(1, 1);
  private scene = new THREE.Scene();
  private camera = new THREE.Camera();
  private material = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      image: { value: null }, depth: { value: null }, pixel: { value: new THREE.Vector2(1, 1) },
      frustum: { value: new THREE.Vector2(1, 1) }, clip: { value: new THREE.Vector2(.1, 130) },
      bloom: { value: 0 },
    },
    vertexShader: /* glsl */`
      varying vec2 screen;
      void main() {
        screen = uv;
        gl_Position = vec4(position.xy, 0., 1.);
      }`,
    fragmentShader: /* glsl */`
      varying vec2 screen;
      uniform sampler2D image, depth;
      uniform vec2 pixel, frustum, clip;
      uniform float bloom;
      vec3 eye(vec2 uv, float d) {
        float z = (clip.x * clip.y) / ((clip.y - clip.x) * d - clip.y);
        return vec3((uv * 2. - 1.) * frustum * -z, z);
      }
      float contact(vec3 centre, vec3 normal, vec2 offset) {
        vec2 uv = clamp(screen + offset, pixel, 1. - pixel);
        vec3 difference = eye(uv, texture2D(depth, uv).r) - centre;
        float distanceToSample = length(difference);
        float above = dot(normal, difference) / max(.015, distanceToSample);
        return smoothstep(.09, .61, above) * (1. - smoothstep(.12, .82, distanceToSample));
      }
      vec3 glare(vec2 offset) {
        vec3 c = texture2D(image, screen + offset).rgb;
        return c * smoothstep(1.0, 2.6, max(c.r, max(c.g, c.b)));
      }
      void main() {
        vec3 colour = texture2D(image, screen).rgb;
        float d = texture2D(depth, screen).r;
        vec3 centre = eye(screen, d);
        vec3 normal = cross(dFdx(centre), dFdy(centre));
        normal /= max(.0000001, length(normal));
        if (d < .99997) {
          vec2 radius = clamp(vec2(.42) / (frustum * -centre.z), pixel * 2., pixel * 15.);
          float shade = contact(centre, normal, radius * vec2(1., .18));
          shade += contact(centre, normal, radius * vec2(-.39, .92));
          shade += contact(centre, normal, radius * vec2(-.68, -.73));
          shade += contact(centre, normal, radius * vec2(.2, -.38));
          shade += contact(centre, normal, radius * vec2(.21, .41));
          shade += contact(centre, normal, radius * vec2(-.46, -.035));
          float surface = 1. - smoothstep(22., 35., -centre.z);
          colour *= 1. - shade * .087 * surface;
        }
        if (bloom > 0.) {
          vec2 span = pixel * 4.25;
          colour += (glare(span) + glare(-span) + glare(span * vec2(-1., 1.)) + glare(span * vec2(1., -1.))) * .095;
        }
        gl_FragColor = vec4(colour, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });

  constructor(private renderer: THREE.WebGLRenderer) {
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    screen.frustumCulled = false;
    this.scene.add(screen);
  }

  resize(width: number, height: number) {
    this.size.set(width, height);
    this.material.uniforms.pixel.value.set(1 / width, 1 / height);
    this.target?.setSize(width, height);
  }

  setHigh(enabled: boolean) {
    if (!enabled && this.target) {
      this.target.dispose();
      this.target = null;
      this.material.uniforms.image.value = null;
      this.material.uniforms.depth.value = null;
    }
    if (!enabled || this.target) return;
    const hdr = this.renderer.extensions.has('EXT_color_buffer_float');
    const { x: w, y: h } = this.size;
    this.target = new THREE.WebGLRenderTarget(w, h, {
      type: hdr ? THREE.HalfFloatType : THREE.UnsignedByteType,
      depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType),
    });
    this.material.uniforms.image.value = this.target.texture;
    this.material.uniforms.depth.value = this.target.depthTexture;
    this.material.uniforms.bloom.value = hdr ? 1 : 0;
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    if (!this.target) { this.renderer.render(scene, camera); return; }
    const projection = camera.projectionMatrix.elements;
    this.material.uniforms.frustum.value.set(1 / projection[0], 1 / projection[5]);
    this.material.uniforms.clip.value.set(camera.near, camera.far);
    this.renderer.setRenderTarget(this.target);
    this.renderer.render(scene, camera);
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.scene, this.camera);
  }
}
