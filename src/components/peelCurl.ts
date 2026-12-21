import * as THREE from 'three';

// The flower sheet peeled as real paper: the lifted part rolls over a cylinder
// and lies back over the sheet, back side up. Bending keeps arc length (Codrops,
// "Real Folds, Real Fire" / paperlab: a sheet doesn't stretch, a point s past
// the start of the curl has turned through s / r), so the flowers never smear.
// Seen from straight above, every screen pixel finds which layer of paper is
// on top of it and where on the flat sheet that paper came from.

export type CurlState = {
  // 0..1 along the pull, as the DOM fallback uses it.
  shown: number;
  // Unit direction in screen pixels, pointing from the grabbed corner inward.
  direction: { x: number; y: number };
  // Only the visible sheet is drawn.
  active: boolean;
};

const vertexShader = `varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}`;
const fragmentShader = `precision highp float;
uniform sampler2D tPhoto, tFilm, tFlowers;
uniform vec2 uRes, uDir;
uniform float uCrease, uRadius;
varying vec2 vUv;
const float PI = 3.14159265;
const vec3 PAPER = vec3(.886, .876, .858);

// Same placement as the peel layers' CSS: object-fit:cover,
// object-position:50% 48%, transform:translateY(2vh) scale(1.17).
vec2 imageUv(vec2 px){
  vec2 screen = px / uRes;
  vec2 element = (screen - .5 - vec2(0., .02)) / 1.17 + .5;
  float aspect = 1920. / 1080., view = uRes.x / uRes.y;
  vec2 visible = vec2(min(view / aspect, 1.), min(aspect / view, 1.));
  vec2 image = (1. - visible) * vec2(.5, .48) + element * visible;
  return vec2(image.x, 1. - image.y);
}
float borderDist(vec2 px){
  return min(min(px.x, uRes.x - px.x), min(px.y, uRes.y - px.y));
}
float onSheet(vec2 px){ return clamp(borderDist(px) + .5, 0., 1.); }
// Paper is wherever the flower print is: the face opening is a real hole.
float paper(vec2 px){ return onSheet(px) * texture2D(tFlowers, imageUv(px)).a; }
float softPaper(vec2 px, float s){
  return smoothstep(-s, s, borderDist(px)) * texture2D(tFlowers, imageUv(px)).a;
}
// Point of the flat sheet that lies s past the crease, on the line through px.
vec2 source(vec2 px, float u, float s){ return px + (u - s) * uDir; }
float flapSample(vec2 q, float s){
  float uq = uCrease - dot(q, uDir);
  return softPaper(source(q, uq, PI * uRadius - uq), s);
}

void main(){
  vec2 px = vec2(vUv.x, 1. - vUv.y) * uRes;
  float r = uRadius, u = uCrease - dot(px, uDir);
  vec2 uv = imageUv(px);
  vec3 color = texture2D(tPhoto, uv).rgb;

  // The part still stuck down: the film's own face in the opening, flowers around.
  if (u < 0.) {
    vec4 film = texture2D(tFilm, uv), flowers = texture2D(tFlowers, uv);
    color = mix(mix(color, film.rgb, film.a), flowers.rgb, flowers.a);

    // Soft matte contact shadow directly under the folded-back flap.
    // Offset and blur radius vanish at u = 0 so no seam or diagonal line can form.
    vec2 flapOff = vec2(.25, .42) * min(-u * .35, 3. + r * .22);
    float spread = min(-u * .4, 3.5 + r * .24);
    float soft = max(.5, spread * .6);
    vec2 base = px - flapOff;
    float flapShadow = (
      .20 * flapSample(base, soft) +
      .12 * (
        flapSample(base + vec2(.43, .16) * spread, soft) +
        flapSample(base + vec2(-.16, .43) * spread, soft) +
        flapSample(base + vec2(-.43, -.16) * spread, soft) +
        flapSample(base + vec2(.16, -.43) * spread, soft)
      ) +
      .08 * (
        flapSample(base + vec2(.39, .83) * spread, soft) +
        flapSample(base + vec2(-.83, .39) * spread, soft) +
        flapSample(base + vec2(-.39, -.83) * spread, soft) +
        flapSample(base + vec2(.83, -.39) * spread, soft)
      )
    ) * smoothstep(0., 3., -u);
    color *= 1. - .23 * flapShadow;

    // The flap lying back over the sheet: matte wallpaper backing with the face cut out.
    // Matches PAPER * .98 at u -> 0- (fold = 1) so there is zero seam with the roll top at u -> 0+.
    vec2 flap = source(px, u, PI * r - u);
    float flapPaper = paper(flap);
    float fold = 1. - smoothstep(0., r * 2.0 + 14., -u);
    vec3 back = PAPER * (.94 + .04 * fold);
    color = mix(color, back, flapPaper);
  } else if (u < r) {
    float a = asin(clamp(u / r, 0., 1.));
    // Underside of the roll: the flower print with gentle matte shading.
    vec2 low = source(px, u, r * a);
    float lowPaper = paper(low);
    vec3 print = texture2D(tFlowers, imageUv(low)).rgb * (.72 + .28 * cos(a));
    color = mix(color, print, lowPaper);
    // Top of the roll: calm matte wallpaper backing, zero specular gloss.
    vec2 high = source(px, u, r * (PI - a));
    float highPaper = paper(high);
    vec3 back = PAPER * (.80 + .18 * cos(a));
    color = mix(color, back, highPaper);
  } else {
    // Gentle ambient shadow on the uncovered photograph right next to the roll.
    float rollPaper = softPaper(source(px, u, r * PI * .5), 6.);
    float rollShade = .22 * (1. - smoothstep(r, r * 1.8 + 10., u)) * rollPaper;
    color *= 1. - rollShade;
  }
  gl_FragColor = vec4(color, 1.);
}`;

export function createPeelCurl(container: HTMLElement, state: { current: CurlState }, onReady: () => void) {
  let renderer: THREE.WebGLRenderer;
  try { renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false }); } catch { return null; }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.domElement.className = 'peel-canvas';
  container.appendChild(renderer.domElement);
  const loader = new THREE.TextureLoader();
  let pending = 3;
  const loaded = (texture: THREE.Texture) => {
    // Sampled raw and written raw: the canvas shows the files' own pixels.
    texture.minFilter = THREE.LinearFilter; texture.generateMipmaps = false;
    if (--pending === 0) { dirty = true; onReady(); }
  };
  const photo = loader.load('/peel/letov-aligned.webp?v=7', loaded);
  const film = loader.load('/peel/film-face.webp?v=7', loaded);
  const flowers = loader.load('/peel/flowers-cutout.png?v=7', loaded);
  const uniforms = {
    tPhoto: { value: photo }, tFilm: { value: film }, tFlowers: { value: flowers },
    uRes: { value: new THREE.Vector2(1, 1) }, uDir: { value: new THREE.Vector2(Math.SQRT1_2, Math.SQRT1_2) },
    uCrease: { value: 0 }, uRadius: { value: 40 },
  };
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader });
  material.toneMapped = false;
  const geometry = new THREE.PlaneGeometry(2, 2), scene = new THREE.Scene(), camera = new THREE.Camera();
  scene.add(new THREE.Mesh(geometry, material));
  let width = 1, height = 1, dirty = true, last = '';
  const resize = () => {
    width = container.clientWidth || innerWidth; height = container.clientHeight || innerHeight;
    renderer.setSize(width, height, false); dirty = true;
  };
  resize();
  const observer = new ResizeObserver(resize); observer.observe(container);
  let frame = 0;
  const draw = () => {
    frame = requestAnimationFrame(draw);
    const { shown, direction, active } = state.current;
    if (pending || document.hidden || !active) { dirty = true; return; }
    // A tight, neat wallpaper curl at the corner that opens gently as the pull grows.
    const radius = Math.max(12, Math.min(width, height) * (.015 + .032 * Math.min(1, shown * 2.2)));
    const corners = [[0, 0], [width, 0], [width, height], [0, height]].map(([x, y]) => x * direction.x + y * direction.y);
    const minimum = Math.min(...corners), maximum = Math.max(...corners);
    // At 1 the crease and roll shadow have passed the far corner: no paper or shadow left.
    const crease = minimum + shown * (maximum - minimum + radius * 1.85 + 12.);
    const key = `${crease}:${direction.x}:${direction.y}:${radius}`;
    if (!dirty && key === last) return;
    dirty = false; last = key;
    uniforms.uRes.value.set(width, height);
    uniforms.uDir.value.set(direction.x, direction.y);
    uniforms.uCrease.value = crease; uniforms.uRadius.value = radius;
    renderer.render(scene, camera);
  };
  draw();
  return () => {
    cancelAnimationFrame(frame); observer.disconnect();
    photo.dispose(); film.dispose(); flowers.dispose(); material.dispose(); geometry.dispose();
    renderer.dispose(); renderer.domElement.remove();
  };
}
