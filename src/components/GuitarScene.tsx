import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { createGuitar } from '@/lib/guitarModel';

/**
 * Normalized 0..1 progress midpoint where the guitar's lower-bout front deck
 * covers 100% of the viewport corner-to-corner across every aspect ratio
 * (full-screen occlusion holds throughout [0.68, 0.76], centered at 0.72).
 * Flip MeridianTransition's background swap here.
 */
export const GUITAR_WIPE_PROGRESS = 0.72;

/**
 * Guitar wipe motion contract:
 * - `progress`: normalized `0..1` travel across the transition
 *   (`<= 0` = guitar completely below bottom edge,
 *    `GUITAR_WIPE_PROGRESS` (`0.72`) = 100% full-screen front-deck occlusion,
 *    `>= 1` = guitar completely cleared above top edge).
 * - `reduced`: skips 3D flight when `prefers-reduced-motion` is active.
 * - `pulse`: uniform scale multiplier (defaults to `1`).
 */
export interface GuitarMotion { progress: number; reduced: boolean; pulse: number }

const FOV_DEG = 34;
const TAN_HALF_FOV = Math.tan(THREE.MathUtils.degToRad(FOV_DEG * 0.5));
const DECK_Z = 0.227;

const smoothstep = (e0: number, e1: number, x: number) => {
  const t = THREE.MathUtils.clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

// C1 cubic Hermite segment on [p0, p1] with endpoint values (y0, y1) and dp-derivatives (m0, m1).
const hermite = (p: number, p0: number, p1: number, y0: number, y1: number, m0: number, m1: number) => {
  const dp = p1 - p0;
  const t = THREE.MathUtils.clamp((p - p0) / dp, 0, 1);
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    (2 * t3 - 3 * t2 + 1) * y0 +
    (t3 - 2 * t2 + t) * dp * m0 +
    (-2 * t3 + 3 * t2) * y1 +
    (t3 - t2) * dp * m1
  );
};

export default function GuitarScene({ motion }: { motion: React.RefObject<GuitarMotion> }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const container = host.current!;
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); }
    catch { container.classList.add('no-webgl'); return; }
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(renderer.domElement);
    renderer.domElement.setAttribute('aria-hidden', 'true');

    const scene = new THREE.Scene();
    // near = 0.05 prevents any macro close-up clipping of bridge, knobs, or strings.
    const camera = new THREE.PerspectiveCamera(FOV_DEG, 1, 0.05, 60);
    camera.position.z = 3;

    // Subtle studio reflections so chrome pickups, frets and strings read as metal without washing out the wood deck.
    const pmrem = new THREE.PMREMGenerator(renderer);
    const environment = pmrem.fromScene(new RoomEnvironment(), .04).texture;
    scene.environment = environment; scene.environmentIntensity = .2;

    const model = createGuitar(renderer, () => container.classList.add('loaded'));
    const guitar = model.group;
    guitar.visible = false;
    scene.add(guitar);

    scene.add(new THREE.HemisphereLight(0xfff3dc, 0x29121c, 1.15));
    const key = new THREE.DirectionalLight(0xffecd2, 1.4);
    key.position.set(-4, 5, 7); scene.add(key);
    const rim = new THREE.DirectionalLight(0xffffff, 1.8);
    rim.position.set(4, 2, -5); scene.add(rim);

    let needsClearRender = true;
    // Measure the stage itself and follow every change of its size (Safari's
    // 100dvh changes without a window resize).
    const resize = () => {
      const width = container.clientWidth || innerWidth, height = container.clientHeight || innerHeight;
      camera.aspect = width / height; camera.updateProjectionMatrix();
      renderer.setSize(width, height, false);
      needsClearRender = true;
    };
    resize(); window.addEventListener('resize', resize);
    const observer = new ResizeObserver(resize); observer.observe(container);

    const target = { x: 0, y: 0 }, pointer = { x: 0, y: 0 };
    const move = (event: PointerEvent) => { target.x = event.clientX / innerWidth * 2 - 1; target.y = event.clientY / innerHeight * 2 - 1; };
    const leave = () => { target.x = 0; target.y = 0; };
    window.addEventListener('pointermove', move); document.documentElement.addEventListener('pointerleave', leave);

    let frame = 0;
    const draw = () => {
      frame = requestAnimationFrame(draw);
      if (document.hidden) return;

      const { progress: p, reduced, pulse } = motion.current;
      const visible = p > 0 && p < 1 && !reduced;
      guitar.visible = visible;

      if (!visible) {
        if (needsClearRender) {
          needsClearRender = false;
          renderer.render(scene, camera);
        }
        return;
      }
      needsClearRender = true;

      const scale = pulse > 0 ? pulse : 1;
      guitar.scale.setScalar(scale);

      const aspect = Math.max(0.25, camera.aspect || 1);
      // Lower-bout inscribed opaque deck band (y ∈ [-3.10, -2.10], x ∈ [-0.963, +1.065]):
      // dCover keeps visible deck area <= 1.80 × 0.84 with >= 6–9% solid wood/sticker margin at all 4 corners.
      const dCover = Math.min(1.36, 2.90 / aspect);
      // Neck/headstock entry distance: huge macro detail on desktop while fitting all 6 tuners on narrow mobile.
      const dNeck = aspect >= 1
        ? 2.85
        : Math.min(4.5, Math.max(2.85, 1.12 / (2 * TAN_HALF_FOV * aspect)));
      // Tailpiece/lower-bout exit distance after full-screen wipe.
      const dExit = Math.min(2.35, Math.max(dCover * 1.35, 2.1));

      let d: number;
      if (p <= 0.66) {
        d = THREE.MathUtils.lerp(dNeck, dCover, smoothstep(0.18, 0.66, p));
      } else if (p < 0.78) {
        d = dCover;
      } else {
        d = THREE.MathUtils.lerp(dCover, dExit, smoothstep(0.78, 0.96, p));
      }
      camera.position.z = (DECK_Z + d) * scale;

      // Strictly monotonic C1 cubic Hermite vertical travel:
      // 0.00 -> 0.45: headstock, tuners & 22-fret neck rise in macro close-up
      // 0.45 -> 0.72: upper bout, pickups, f-holes & sticker collage glide into 100% screen coverage
      // 0.72 -> 1.00: tailpiece, bottom stickers & curved lower rim sweep off the top edge
      const y0 = -(TAN_HALF_FOV * dNeck + 3.72) * scale;
      const y1 = 0.85 * scale;
      const y2 = 2.60 * scale;
      const y3 = (TAN_HALF_FOV * dExit + 3.72) * scale;

      const s1 = (y1 - y0) / 0.45;
      const s3 = (y3 - y2) / 0.28;
      const m0 = s1;
      const m1 = 8.5 * scale;
      const m2 = 3.25 * scale;
      const m3 = 1.15 * s3;

      if (p <= 0.45) {
        guitar.position.y = hermite(p, 0.0, 0.45, y0, y1, m0, m1);
      } else if (p <= GUITAR_WIPE_PROGRESS) {
        guitar.position.y = hermite(p, 0.45, GUITAR_WIPE_PROGRESS, y1, y2, m1, m2);
      } else {
        guitar.position.y = hermite(p, GUITAR_WIPE_PROGRESS, 1.0, y2, y3, m2, m3);
      }

      // Lock horizontal centering & zero tilt throughout [0.66, 0.78] for guaranteed 100% corner occlusion.
      const coverLock = smoothstep(0.50, 0.66, p) * (1 - smoothstep(0.78, 0.92, p));
      const edgeFade = smoothstep(0.0, 0.08, p) * (1 - smoothstep(0.92, 1.0, p));
      const free = (1 - coverLock) * edgeFade;

      guitar.position.x = THREE.MathUtils.lerp(0, -0.04 * scale, coverLock);

      pointer.x += (target.x - pointer.x) * .045;
      pointer.y += (target.y - pointer.y) * .045;
      guitar.rotation.set(
        -pointer.y * 0.08 * free,
        pointer.x * 0.12 * free,
        pointer.x * 0.015 * free,
      );

      renderer.render(scene, camera);
    };
    draw();

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', resize);
      observer.disconnect();
      window.removeEventListener('pointermove', move);
      document.documentElement.removeEventListener('pointerleave', leave);
      environment.dispose();
      pmrem.dispose();
      renderer.dispose();
      model.dispose();
      renderer.domElement.remove();
    };
  }, [motion]);

  return <div className="guitar-canvas" ref={host}><span className="guitar-fallback" aria-hidden="true" /></div>;
}
