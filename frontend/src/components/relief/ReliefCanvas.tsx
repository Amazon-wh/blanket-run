import { useEffect, useRef } from 'react';
import {
  AmbientLight, DirectionalLight, Group, Mesh, MeshStandardMaterial, OrthographicCamera,
  Scene, WebGLRenderer, BoxGeometry, CylinderGeometry, SphereGeometry, ConeGeometry,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { ReliefStage } from './ReliefVisual';

const ink = '#263832';
const amber = '#e3a338';
const coral = '#d96146';
const green = '#33806e';
const cream = '#ffe7af';

function buildModel(stage: ReliefStage) {
  const model = new Group();
  const materials = new Map<string, MeshStandardMaterial>();
  function mesh(geometry: BoxGeometry | SphereGeometry | CylinderGeometry | ConeGeometry, color: string, x: number, y: number, z: number, parent = model) {
    let material = materials.get(color);
    if (!material) {
      material = new MeshStandardMaterial({ color, roughness: 0.86 });
      materials.set(color, material);
    }
    const item = new Mesh(geometry, material);
    item.position.set(x, y, z);
    item.castShadow = true;
    item.receiveShadow = true;
    parent.add(item);
    return item;
  }
  function box(w: number, h: number, d: number, color: string, x: number, y: number, z: number, parent = model) {
    return mesh(new RoundedBoxGeometry(w, h, d, 3, Math.min(w, h, d, 0.24) * 0.42), color, x, y, z, parent);
  }
  function blanket(w: number, d: number, y: number, color: string, band: string, z = 0, rotation = 0) {
    const fold = new Group();
    model.add(fold);
    fold.rotation.y = rotation;
    fold.position.set(0, y, z);
    box(w, 0.32, d, color, 0, 0, 0, fold);
    box(w * 0.14, 0.33, d + 0.012, band, -w * 0.24, 0, 0, fold);
    box(w * 0.045, 0.33, d + 0.012, band, -w * 0.12, 0, 0, fold);
    for (let i = 0; i < 7; i++) {
      box(0.085, 0.025, 0.027, band, w * (i - 3) / 12, 0.047, d / 2, fold);
    }
  }

  if (stage === 'give') {
    blanket(2.7, 1.65, 0.42, green, cream, 0.04, -0.09);
    blanket(2.55, 1.59, 0.75, amber, cream, 0.02, 0.06);
    blanket(2.38, 1.48, 1.08, coral, cream, -0.05, 0.16);
    blanket(2.12, 1.37, 1.4, '#f5dca0', '#b96242', -0.15, 0.03);
  } else if (stage === 'pack') {
    box(2.3, 0.16, 1.6, amber, 0, 0.36, 0);
    for (const side of [-1, 1]) {
      box(2.3, 0.86, 0.09, '#d69747', 0, 0.84, side * 0.76);
      box(0.09, 0.86, 1.56, '#e7ab5e', side * 1.12, 0.84, 0);
      box(2.28, 0.075, 0.57, '#e5a856', 0, 1.37, side * 0.99).rotation.x = -side * 0.48;
      box(0.57, 0.075, 1.52, '#ecb673', side * 1.37, 1.38, 0).rotation.z = side * 0.48;
    }
    blanket(2.08, 1.34, 1.08, green, cream);
    blanket(1.91, 1.16, 1.39, coral, cream, -0.02, 0.07);
  } else {
    const van = new Group();
    van.position.set(-0.6, 0.24, 0.62);
    model.add(van);
    box(2.05, 0.62, 0.99, coral, 0, 0.38, 0, van);
    box(1.35, 0.69, 0.98, '#f5b658', -0.28, 0.74, 0, van);
    box(0.59, 0.5, 0.92, coral, 0.63, 0.74, 0, van);
    box(0.4, 0.28, 0.93, '#a7d3d6', 0.68, 0.81, 0, van);
    for (const x of [-0.58, 0.65]) for (const z of [-0.49, 0.49]) {
      const wheel = mesh(new CylinderGeometry(0.24, 0.24, 0.14, 24), ink, x, 0.23, z, van);
      wheel.rotation.x = Math.PI / 2;
      mesh(new CylinderGeometry(0.111, 0.111, 0.148, 20), '#e8c68b', x, 0.23, z, van).rotation.x = Math.PI / 2;
    }
    box(1.35, 1.14, 1.02, '#fff0d1', 0.77, 0.84, -0.8);
    const roof = mesh(new ConeGeometry(1.02, 0.62, 4), green, 0.77, 1.65, -0.8);
    roof.rotation.y = Math.PI / 4;
    box(0.35, 0.58, 0.035, '#ae633d', 0.77, 0.58, -0.278);
    box(0.21, 0.25, 0.038, '#78b8c2', 1.15, 0.96, -0.276);
    mesh(new ConeGeometry(0.31, 0.83, 16), '#4a8c62', -0.55, 0.77, -1.15);
  }

  const base = mesh(new CylinderGeometry(2.28, 2.39, 0.23, 64), stage === 'give' ? '#f2c769' : stage === 'pack' ? '#a8c6a2' : '#acd0dc', 0, 0.12, 0);
  base.castShadow = false;
  return model;
}

export default function ReliefCanvas({ stage, turn, onReady, onUnavailable }: {
  stage: ReliefStage;
  turn: number;
  onReady: () => void;
  onUnavailable: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const angle = useRef(turn);
  const turnFrame = useRef(0);
  const renderFrame = useRef<() => void>(() => {});

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let renderer: WebGLRenderer;
    try {
      renderer = new WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' });
    } catch {
      onUnavailable();
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    renderer.domElement.setAttribute('aria-hidden', 'true');
    renderer.domElement.style.display = 'block';
    element.appendChild(renderer.domElement);

    const scene = new Scene();
    const model = buildModel(stage);
    scene.add(model, new AmbientLight('#fff4da', 2.0));
    const key = new DirectionalLight('#fffaf0', 2.6);
    key.position.set(3, 6, 4);
    const rim = new DirectionalLight('#c6e6ff', 1.05);
    rim.position.set(-4, 3, -2);
    scene.add(key, rim);

    const camera = new OrthographicCamera(-3, 3, 3, -3, 0.1, 50);
    camera.position.set(5, 4.1, 6.6);
    camera.lookAt(0, 0.7, 0);
    let ready = false;
    const draw = () => {
      if (document.hidden || !element.clientWidth || !element.clientHeight) return;
      const width = element.clientWidth;
      const height = element.clientHeight;
      const aspect = width / height;
      const viewHeight = Math.max(4.8, 5.1 / aspect);
      camera.left = -viewHeight * aspect / 2;
      camera.right = viewHeight * aspect / 2;
      camera.top = viewHeight / 2;
      camera.bottom = -viewHeight / 2;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
      model.rotation.y = angle.current * Math.PI / 4;
      renderer.render(scene, camera);
      if (!ready) {
        ready = true;
        onReady();
      }
    };
    renderFrame.current = draw;
    function lost(event: Event) {
      event.preventDefault();
      onUnavailable();
    }
    renderer.domElement.addEventListener('webglcontextlost', lost);
    const observer = new ResizeObserver(draw);
    observer.observe(element);
    document.addEventListener('visibilitychange', draw);
    draw();
    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', draw);
      renderer.domElement.removeEventListener('webglcontextlost', lost);
      renderFrame.current = () => {};
      const disposed = new Set<MeshStandardMaterial>();
      model.traverse((object) => {
        if (!(object instanceof Mesh)) return;
        object.geometry.dispose();
        const material = object.material as MeshStandardMaterial;
        if (!disposed.has(material)) {
          material.dispose();
          disposed.add(material);
        }
      });
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    };
  }, [stage, onReady, onUnavailable]);

  useEffect(() => {
    const from = angle.current;
    if (from === turn) return;
    const started = performance.now();
    function drawTurn(now: number) {
      const progress = Math.min(1, (now - started) / 240);
      angle.current = from + (turn - from) * (1 - (1 - progress) ** 3);
      renderFrame.current();
      if (progress < 1 && !document.hidden) turnFrame.current = requestAnimationFrame(drawTurn);
      else angle.current = turn;
    }
    turnFrame.current = requestAnimationFrame(drawTurn);
    return () => cancelAnimationFrame(turnFrame.current);
  }, [turn]);

  return <div ref={host} className="absolute inset-0" />;
}
