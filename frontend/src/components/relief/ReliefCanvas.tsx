import { useEffect, useRef } from 'react';
import {
  AmbientLight, DirectionalLight, Group, Mesh, MeshStandardMaterial, OrthographicCamera,
  Scene, WebGLRenderer, BoxGeometry, CylinderGeometry, SphereGeometry, ConeGeometry, MathUtils,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { ReliefStage } from './ReliefVisual';

const ink = '#263832';
const amber = '#e3a338';
const coral = '#d96146';
const green = '#33806e';
const cream = '#ffe7af';

function buildJourney() {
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
  const blankets = [green, amber, coral, '#f5dca0'].map((color, index) => {
    const fold = new Group();
    model.add(fold);
    const width = 1.71 - index * 0.06;
    const band = index === 3 ? '#b96242' : cream;
    box(width, 0.17, 0.99, color, 0, 0, 0, fold);
    box(width * 0.15, 0.18, 1, band, -width * 0.23, 0, 0, fold);
    for (let i = 0; i < 6; i++) {
      box(0.065, 0.024, 0.022, band, width * (i - 2.5) / 10, 0.015, 0.495, fold);
    }
    return fold;
  });

  const parcel = new Group();
  model.add(parcel);
  box(1.94, 0.08, 1.36, amber, 0, 0.04, 0, parcel);
  const sideFlaps: Group[] = [];
  const endFlaps: Group[] = [];
  const rimY = 0.81;
  const flapThickness = 0.045;
  for (const side of [-1, 1]) {
    const sideX = side * 0.93;
    const endZ = side * 0.64;
    box(0.085, 0.78, 1.36, '#d69747', sideX, 0.42, 0, parcel);
    box(1.94, 0.78, 0.085, '#e7ab5e', 0, 0.42, endZ, parcel);

    const sideFlap = new Group();
    sideFlap.position.set(sideX, rimY, 0);
    parcel.add(sideFlap);
    box(0.53, flapThickness, 1.33, '#edba74', -side * 0.25, 0, 0, sideFlap);
    sideFlaps.push(sideFlap);

    const endFlap = new Group();
    endFlap.position.set(0, rimY, endZ);
    parcel.add(endFlap);
    // The fold bridges the rim and the upper layer of flaps when the box closes.
    box(1.91, 0.075, 0.065, '#d69747', 0, 0.02, 0, endFlap);
    box(1.91, flapThickness, 0.64, '#e5a856', 0, flapThickness, -side * 0.31, endFlap);
    endFlaps.push(endFlap);
  }
  box(0.47, 0.25, 0.025, '#fff0cf', 0, 0.48, 0.685, parcel);
  for (const y of [0.45, 0.52]) box(0.24, 0.018, 0.029, '#b47a49', 0, y, 0.688, parcel);

  const truck = new Group();
  model.add(truck);
  box(3.48, 0.28, 1.62, coral, 0, 0.47, 0, truck);
  box(1.03, 1.08, 1.52, coral, 1.24, 0.93, 0, truck);
  box(0.6, 0.39, 1.54, '#a7d3d6', 1.31, 1.19, 0, truck);
  box(0.06, 0.16, 1.12, cream, 1.75, 0.55, 0, truck);
  box(2.28, 0.12, 1.55, '#ebba72', -0.59, 0.59, 0, truck);
  box(0.11, 1.33, 1.5, '#d1954c', 0.5, 1.32, 0, truck);
  box(2.37, 0.13, 1.63, '#f3c985', -0.59, 2.03, 0, truck);
  const doors: Group[] = [];
  const rearX = -1.74;
  const cargoSide = 0.75;
  for (const side of [-1, 1]) {
    box(2.28, 1.33, 0.1, side < 0 ? '#e7ad58' : '#f4bc6a', -0.59, 1.32, side * cargoSide, truck);
    const door = new Group();
    door.position.set(rearX, 0.65, side * cargoSide);
    truck.add(door);
    box(0.09, 1.33, 0.735, '#dba057', 0, 0.665, -side * 0.36, door);
    box(0.05, 0.095, 0.12, cream, -0.056, 0.6, -side * 0.57, door);
    for (const height of [0.22, 1.11]) {
      mesh(new CylinderGeometry(0.047, 0.047, 0.14, 12), '#a26c40', 0, height, 0, door);
    }
    doors.push(door);
    for (const x of [-1.02, 1.05]) {
      mesh(new CylinderGeometry(0.31, 0.31, 0.18, 24), ink, x, 0.30, side * 0.79, truck).rotation.x = Math.PI / 2;
      mesh(new CylinderGeometry(0.14, 0.14, 0.19, 20), '#e8c68b', x, 0.30, side * 0.81, truck).rotation.x = Math.PI / 2;
    }
  }
  const base = box(6.15, 0.18, 3.15, '#e8c38a', 0, -0.10, 0);
  base.castShadow = false;
  const baseColor = (base.material as MeshStandardMaterial).color;
  const packedColor = baseColor.clone().set('#b4c9a4');
  const deliveredColor = baseColor.clone().set('#abccd8');
  const givingColor = baseColor.clone();

  function pose(progress: number) {
    const packing = Math.min(progress, 1);
    const loading = MathUtils.clamp(progress - 1, 0, 1);
    const reset = Math.max(0, progress - 2);
    const packMovement = ease(packing, 0.72, 1);
    const loadMovement = ease(loading, 0.27, 0.76);
    const truckArrival = ease(loading, 0, 0.32);
    const truckDeparture = ease(reset, 0, 0.74);
    const nextStack = ease(reset, 0.60, 1);
    const boxArrival = ease(packing, 0, 0.25);
    const boxScale = MathUtils.lerp(1, 0.56, ease(loading, 0.08, 0.40));
    const sideOpenAngle = 2.05 * (1 - ease(packing, 0.76, 0.93));
    const endOpenAngle = 2.05 * (1 - ease(packing, 0.84, 1));

    parcel.position.set(
      MathUtils.lerp(3.3, 0.9, boxArrival) - 1.95 * packMovement + 1.80 * loadMovement + 6.8 * truckDeparture,
      0.65 * ease(loading, 0.12, 0.31) + 0.20 * Math.sin(Math.PI * loadMovement),
      0,
    );
    parcel.visible = progress > 0.005 && reset < 0.72;
    parcel.scale.setScalar(boxScale);
    sideFlaps.forEach((flap, index) => { flap.rotation.z = (index ? -1 : 1) * sideOpenAngle; });
    endFlaps.forEach((flap, index) => { flap.rotation.x = (index ? 1 : -1) * endOpenAngle; });

    truck.position.x = 1.35 + 5.6 * (1 - truckArrival) + 6.8 * truckDeparture;
    truck.visible = loading > 0 && reset < 0.78;
    const doorsOpen = ease(loading, 0.06, 0.30) * (1 - ease(loading, 0.79, 1));
    doors.forEach((door, index) => { door.rotation.y = (index ? 1 : -1) * doorsOpen * 2.3; });

    blankets.forEach((fold, index) => {
      // Pick up the upper layers first and lay them into the parcel from bottom to top.
      const order = blankets.length - 1 - index;
      const movement = ease(packing, 0.21 + order * 0.072, 0.48 + order * 0.072);
      const height = (0.18 + order * 0.17) * boxScale;
      const initialX = -0.45 - 5.1 * (1 - nextStack) * Number(reset > 0);
      const stackY = 0.13 + index * 0.18;
      if (reset > 0.58) {
        fold.visible = nextStack > 0;
        fold.position.set(initialX, stackY, 0.02);
        fold.scale.setScalar(1);
        fold.rotation.y = index % 2 ? 0.06 : -0.04;
      } else {
        fold.visible = reset < 0.55 && (loading < 0.94 || progress < 2);
        fold.position.set(
          MathUtils.lerp(-0.45, parcel.position.x, movement),
          MathUtils.lerp(stackY, parcel.position.y + height, movement) + 0.98 * Math.sin(Math.PI * movement),
          0.02,
        );
        fold.scale.setScalar(MathUtils.lerp(1, boxScale, movement));
        fold.rotation.y = (index % 2 ? 0.06 : -0.04) * (1 - movement);
      }
    });

    if (progress <= 1) baseColor.copy(givingColor).lerp(packedColor, packing);
    else if (progress <= 2) baseColor.copy(packedColor).lerp(deliveredColor, loading);
    else baseColor.copy(deliveredColor).lerp(givingColor, nextStack);
  }

  return { model, pose };
}

function ease(value: number, start: number, end: number) {
  const t = MathUtils.clamp((value - start) / (end - start), 0, 1);
  return t * t * (3 - 2 * t);
}

const stagePose: Record<ReliefStage, number> = { give: 0, pack: 1, deliver: 2 };

function disposeModel(model: Group) {
  const materials = new Set<MeshStandardMaterial>();
  model.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    object.geometry.dispose();
    materials.add(object.material as MeshStandardMaterial);
  });
  materials.forEach((material) => material.dispose());
}

export default function ReliefCanvas({ stage, request, active, instant, wrap, onReady, onUnavailable, onSettled }: {
  stage: ReliefStage;
  request: number;
  active: boolean;
  instant: boolean;
  wrap: boolean;
  onReady: () => void;
  onUnavailable: () => void;
  onSettled?: (request: number) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const initial = useRef({ stage, request });
  const update = useRef<(stage: ReliefStage, request: number, active: boolean, instant: boolean, wrap: boolean) => void>(() => {});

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
    const canvas = renderer.domElement;
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.display = 'block';
    element.appendChild(canvas);

    const scene = new Scene();
    const { model, pose } = buildJourney();
    scene.add(model, new AmbientLight('#fff4da', 2.0));
    const key = new DirectionalLight('#fffaf0', 2.6);
    key.position.set(3, 6, 4);
    const rim = new DirectionalLight('#c6e6ff', 1.05);
    rim.position.set(-4, 3, -2);
    scene.add(key, rim);

    const camera = new OrthographicCamera(-3, 3, 3, -3, 0.1, 50);
    camera.position.set(-4.7, 4.25, 8.7);
    camera.lookAt(0, 0.82, 0);

    let progress = stagePose[initial.current.stage];
    let target = progress;
    let targetStage = initial.current.stage;
    let targetRequest = initial.current.request;
    let playing = false;
    let animation: number | undefined;
    let previousTime: number | undefined;
    let lastSettled: number | undefined;
    let ready = false;
    let contextLost = false;

    function draw() {
      if (contextLost || document.hidden || !element?.clientWidth || !element.clientHeight) return;
      pose(progress);
      renderer.render(scene, camera);
      if (!ready) {
        ready = true;
        onReady();
      }
      if (progress === target && lastSettled !== targetRequest) {
        lastSettled = targetRequest;
        onSettled?.(targetRequest);
      }
    }

    function stop() {
      if (animation !== undefined) cancelAnimationFrame(animation);
      animation = undefined;
      previousTime = undefined;
    }

    function schedule() {
      if (animation === undefined && playing && !document.hidden && !contextLost && progress !== target) {
        animation = requestAnimationFrame(advance);
      }
    }

    function advance(now: number) {
      animation = undefined;
      const distance = Math.min(Math.abs(target - progress), Math.min(now - (previousTime ?? now), 50) / 1600);
      progress += Math.sign(target - progress) * distance;
      if (Math.abs(target - progress) < 0.0001) progress = target;
      if (progress === 3 && target === 3) progress = target = 0;
      previousTime = progress === target ? undefined : now;
      draw();
      schedule();
    }

    update.current = (nextStage, nextRequest, active, instantChange, wrapNext) => {
      targetRequest = nextRequest;
      const nextTarget = nextStage === 'give' && wrapNext && progress >= 2 ? 3 : stagePose[nextStage];
      if (targetStage !== nextStage || (progress !== target && target !== nextTarget)) {
        targetStage = nextStage;
        target = nextTarget;
        lastSettled = undefined;
      }
      playing = active;
      if (!active || instantChange) stop();
      if (instantChange) progress = target = stagePose[nextStage];
      draw();
      schedule();
    };

    function resize() {
      if (contextLost || !element) return;
      const { clientWidth: width, clientHeight: height } = element;
      if (!width || !height) return;
      const aspect = width / height;
      const viewHeight = Math.max(5.2, 6.9 / aspect);
      camera.left = -viewHeight * aspect / 2;
      camera.right = viewHeight * aspect / 2;
      camera.top = viewHeight / 2;
      camera.bottom = -viewHeight / 2;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
      draw();
    }

    function visibilityChanged() {
      if (document.hidden) stop();
      else {
        draw();
        schedule();
      }
    }

    function lost(event: Event) {
      event.preventDefault();
      contextLost = true;
      stop();
      onUnavailable();
    }

    canvas.addEventListener('webglcontextlost', lost);
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    document.addEventListener('visibilitychange', visibilityChanged);
    resize();

    return () => {
      stop();
      observer.disconnect();
      document.removeEventListener('visibilitychange', visibilityChanged);
      canvas.removeEventListener('webglcontextlost', lost);
      update.current = () => {};
      disposeModel(model);
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    };
  }, [onReady, onUnavailable, onSettled]);

  useEffect(() => {
    update.current(stage, request, active, instant, wrap);
  }, [stage, request, active, instant, wrap]);

  return <div ref={host} className="absolute inset-0" />;
}
