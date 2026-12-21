import { useEffect, useRef } from 'react';
import * as THREE from 'three';

// Clean background swap behind the foreground macro guitar wipe:
// - progress < 0.5: Letov portrait (/peel/letov-aligned.webp?v=7), mapped pixel-for-pixel
//   identically to the peeled photo layer at handoff.
// - progress >= 0.5: "Сто лет одиночества" artwork (/peel/cover-final.png) in clean,
//   undistorted natural colour. The swap happens while the guitar front deck
//   occludes 100% of the viewport, eliminating any dissolve or displacement mush.
export default function MeridianTransition({ motion }: { motion: React.RefObject<{ progress: number }> }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const container = host.current!;
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ alpha: true, antialias: false }); } catch { return; }
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
    container.appendChild(renderer.domElement);

    let dirty = true;
    const markDirty = () => { dirty = true; };
    const loader = new THREE.TextureLoader();
    const a = loader.load('/peel/letov-aligned.webp?v=7', markDirty);
    const b = loader.load('/peel/cover-final.png', markDirty);

    const uniforms = {
      texture1: { value: a },
      texture2: { value: b },
      uSwap: { value: 0 },
      uAspect: { value: innerWidth / innerHeight },
    };
    const material = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`,
      fragmentShader: `precision highp float;
      uniform float uSwap;
      uniform float uAspect;
      uniform sampler2D texture1;
      uniform sampler2D texture2;
      varying vec2 vUv;

      vec2 cover(vec2 uv, float aspect) {
        vec2 scale = vec2(min(uAspect / aspect, 1.), min(aspect / uAspect, 1.));
        return (uv - .5) * scale + .5;
      }

      // Pixel-exact copy of the peeled photo layer's CSS: object-fit:cover,
      // object-position:50% 48%, transform:translateY(2vh) scale(1.17).
      vec2 portrait(vec2 uv) {
        vec2 screen = vec2(uv.x, 1. - uv.y);
        vec2 element = (screen - .5 - vec2(0., .02)) / 1.17 + .5;
        float aspect = 1920. / 1080.;
        vec2 visible = vec2(min(uAspect / aspect, 1.), min(aspect / uAspect, 1.));
        vec2 image = (1. - visible) * vec2(.5, .48) + element * visible;
        return vec2(image.x, 1. - image.y);
      }

      void main() {
        if (uSwap < 0.5) {
          gl_FragColor = texture2D(texture1, portrait(vUv));
        } else {
          vec4 t2 = texture2D(texture2, cover(vUv, 1672. / 941.));
          gl_FragColor = vec4(t2.rgb * .98, t2.a);
        }
      }`,
    });

    const geometry = new THREE.PlaneGeometry(2, 2);
    const scene = new THREE.Scene();
    scene.add(new THREE.Mesh(geometry, material));
    const camera = new THREE.Camera();

    // Measure the stage, not the window: innerWidth includes the scrollbar, the
    // peeled photo layer does not, and the difference skewed the photo sideways.
    const resize = () => {
      const width = container.clientWidth || innerWidth;
      const height = container.clientHeight || innerHeight;
      renderer.setSize(width, height);
      uniforms.uAspect.value = width / height;
      dirty = true;
    };
    resize();
    addEventListener('resize', resize);
    const observer = new ResizeObserver(resize);
    observer.observe(container);

    let lastSwap = -1;
    let frame = 0;
    const draw = () => {
      frame = requestAnimationFrame(draw);
      if (document.hidden) return;
      const swap = motion.current.progress >= 0.5 ? 1 : 0;
      if (swap !== lastSwap) {
        lastSwap = swap;
        uniforms.uSwap.value = swap;
        dirty = true;
      }
      if (!dirty) return;
      dirty = false;
      renderer.render(scene, camera);
    };
    draw();

    return () => {
      cancelAnimationFrame(frame);
      removeEventListener('resize', resize);
      observer.disconnect();
      a.dispose();
      b.dispose();
      material.dispose();
      geometry.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [motion]);

  return <div className="meridian-scene" ref={host} aria-hidden="true" />;
}
