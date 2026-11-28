import { useEffect, useRef, useState } from "react";
import { RotateCcw } from "lucide-react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { Site } from "../../content/types";
import type { TourConfig } from "./config";
import { createHeritageScene } from "./scene";

interface HeritageSceneProps {
  site: Site;
  config: TourConfig;
  activeId: string | null;
  onHotspot: (id: string) => void;
  hidden?: boolean;
  guideFocus?: { id: string } | null;
  guideOpen?: boolean;
  onResetView?: () => void;
  hint?: string;
}

export function HeritageScene({ site, config, activeId, onHotspot, hidden = false, guideFocus, guideOpen = false, onResetView, hint = "Drag or pinch to explore · swipe left for an archive image" }: HeritageSceneProps) {
  const { camera: framing, hotspots } = config;
  const reference = site.eras.find((era) => era.id === config.referenceEra)?.image;
  const host = useRef<HTMLDivElement>(null);
  const markerRefs = useRef(new Map<string, HTMLButtonElement>());
  const focusCamera = useRef<((id: string | undefined, guideVisible: boolean) => void) | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const mount = host.current;
    if (!mount) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: "low-power" });
    } catch {
      setFailed(true);
      return;
    }
    const width = Math.max(1, mount.clientWidth);
    const height = Math.max(1, mount.clientHeight);
    const scene = createHeritageScene(site, hotspots);
    let compactView = width / height < 0.8;
    const camera = new THREE.PerspectiveCamera(compactView ? 56 : 36, width / height, 0.1, 120);
    camera.position.set(...(compactView ? framing.compact : framing.desktop));
    camera.lookAt(...framing.target);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    mount.prepend(renderer.domElement);
    renderer.domElement.setAttribute("aria-label", `Interactive 3D reconstruction of ${site.name}. Drag to rotate and use the plus and minus buttons to zoom.`);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...framing.target);
    controls.enableDamping = true;
    controls.dampingFactor = 0.075;
    controls.minDistance = compactView ? 11 : 9;
    controls.maxDistance = compactView ? 36 : 32;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.update();
    let focusedId: string | undefined;
    let focusedAnchor: THREE.Vector3 | undefined;
    const draw = () => {
      renderer.render(scene.scene, camera);
      for (const [id, point] of scene.positions) {
        const marker = markerRefs.current.get(id);
        if (!marker) continue;
        const anchor = id === focusedId && focusedAnchor ? focusedAnchor : point;
        const projected = anchor.clone().project(camera);
        const visible = projected.z > -1 && projected.z < 1 && Math.abs(projected.x) < 1.12 && Math.abs(projected.y) < 1.12;
        marker.style.display = visible ? "grid" : "none";
        if (!visible) continue;
        const left = (projected.x * 0.5 + 0.5) * 100;
        const edge = Math.ceil(marker.offsetWidth / 2) + 5;
        marker.style.left = `clamp(${edge}px, ${left}%, calc(100% - ${edge}px))`;
        marker.style.top = `${(-projected.y * 0.5 + 0.5) * 100}%`;
      }
    };
    controls.addEventListener("change", draw);
    const viewShift = new THREE.Vector2();
    let guideVisible = false;
    let moveCamera: ((now: number) => void) | null = null;
    const updateProjection = () => {
      const w = Math.max(1, mount.clientWidth);
      const h = Math.max(1, mount.clientHeight);
      camera.aspect = w / h;
      if (viewShift.lengthSq() > 0.000001) {
        camera.setViewOffset(w, h, w * viewShift.x, h * viewShift.y, w, h);
      } else camera.clearViewOffset();
    };
    const moveTo = (id: string | undefined, visible: boolean) => {
      if (!id && !focusedId) return;
      focusedId = id;
      guideVisible = visible;
      const focus = hotspots.find((point) => point.id === id)?.focus;
      focusedAnchor = focus?.anchor ? new THREE.Vector3(...focus.anchor) : undefined;
      const target = new THREE.Vector3(...(focus?.target ?? framing.target));
      const home = compactView ? framing.compact : framing.desktop;
      const offset = focus
        ? new THREE.Vector3(...focus.offset).multiplyScalar(compactView ? 1.15 : 1)
        : new THREE.Vector3(...home).sub(target);
      const fromTarget = controls.target.clone();
      const fromOrbit = new THREE.Spherical().setFromVector3(camera.position.clone().sub(fromTarget));
      const toOrbit = new THREE.Spherical().setFromVector3(offset);
      // Interpolate around the scene instead of moving in a straight line through it.
      const theta = THREE.MathUtils.euclideanModulo(toOrbit.theta - fromOrbit.theta + Math.PI, Math.PI * 2) - Math.PI;
      const fromShift = viewShift.clone();
      const toShift = new THREE.Vector2();
      if (visible && focus) {
        if (mount.clientWidth >= 1100) toShift.set(0.13, 0.02);
        else toShift.set(0, 0.225);
      }
      const orbit = new THREE.Spherical();
      const started = performance.now();
      const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      controls.minDistance = 4.5;
      moveCamera = (now) => {
        const time = reducedMotion ? 1 : THREE.MathUtils.clamp((now - started) / 1050, 0, 1);
        const eased = time * time * (3 - 2 * time);
        controls.target.lerpVectors(fromTarget, target, eased);
        orbit.set(
          THREE.MathUtils.lerp(fromOrbit.radius, toOrbit.radius, eased),
          THREE.MathUtils.lerp(fromOrbit.phi, toOrbit.phi, eased),
          fromOrbit.theta + theta * eased,
        );
        camera.position.setFromSpherical(orbit).add(controls.target);
        viewShift.lerpVectors(fromShift, toShift, eased);
        updateProjection();
        if (!controls.update()) draw();
        if (time === 1) {
          moveCamera = null;
          if (!focusedId) controls.minDistance = compactView ? 11 : 9;
        }
      };
      if (reducedMotion) moveCamera(started);
    };
    focusCamera.current = moveTo;
    const cancelMove = () => { moveCamera = null; };
    controls.addEventListener("start", cancelMove);
    const resize = new ResizeObserver(() => {
      if (!mount.clientWidth || !mount.clientHeight) return;
      const nextCompact = mount.clientWidth / mount.clientHeight < 0.8;
      camera.fov = nextCompact ? 56 : 36;
      if (nextCompact !== compactView) {
        compactView = nextCompact;
        controls.maxDistance = compactView ? 36 : 32;
        if (!focusedId && !moveCamera) {
          camera.position.set(...(compactView ? framing.compact : framing.desktop));
          controls.target.set(...framing.target);
          controls.minDistance = compactView ? 11 : 9;
          controls.update();
        }
      }
      updateProjection();
      renderer.setSize(mount.clientWidth, mount.clientHeight);
      if (focusedId) moveTo(focusedId, guideVisible);
      draw();
    });
    resize.observe(mount);
    let raf = 0;
    const tick = (now: number) => {
      if (moveCamera) moveCamera(now);
      else controls.update();
      raf = requestAnimationFrame(tick);
    };
    draw();
    raf = requestAnimationFrame(tick);
    return () => {
      focusCamera.current = null;
      cancelAnimationFrame(raf);
      resize.disconnect();
      controls.removeEventListener("change", draw);
      controls.removeEventListener("start", cancelMove);
      controls.dispose();
      const materials = new Set<THREE.Material>();
      scene.scene.traverse((node) => {
        if (node instanceof THREE.Mesh) {
          if (node instanceof THREE.InstancedMesh) node.dispose();
          node.geometry.dispose();
          for (const material of Array.isArray(node.material) ? node.material : [node.material]) materials.add(material);
        }
      });
      for (const material of materials) material.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [site, framing, hotspots]);

  useEffect(() => {
    focusCamera.current?.(guideFocus?.id, guideOpen);
  }, [guideFocus, guideOpen]);

  const zoom = (factor: number) => {
    const canvas = host.current?.querySelector("canvas");
    if (!canvas) return;
    canvas.dispatchEvent(new WheelEvent("wheel", { deltaY: factor < 1 ? -220 : 220, bubbles: true }));
  };

  return (
    <div className={`heritage-scene${hidden ? " heritage-scene--hidden" : ""}`} ref={host} aria-hidden={hidden}>
      {failed && (
        <div className="heritage-scene__fallback">
          {reference && <img src={reference.src} alt={reference.alt} />}
          <p>3D rendering is unavailable in this browser.{reference && ` Archive photograph, ${reference.dateLabel}.`}</p>
        </div>
      )}
      <div className="heritage-scene__markers" aria-label="3D tour points of interest">
        {hotspots.map((hotspot, index) => (
          <button
            key={hotspot.id}
            ref={(el) => { if (el) markerRefs.current.set(hotspot.id, el); else markerRefs.current.delete(hotspot.id); }}
            className={`heritage-scene__marker${activeId === hotspot.id ? " is-active" : ""}`}
            type="button"
            aria-label={`Explore ${hotspot.title}`}
            aria-pressed={activeId === hotspot.id}
            onClick={() => onHotspot(hotspot.id)}
          >
            <span>{index + 1}</span><b>{hotspot.label}</b>
          </button>
        ))}
      </div>
      <div className="heritage-scene__zoom" aria-label="Zoom controls">
        <button type="button" onClick={() => zoom(.8)} aria-label="Zoom in">+</button>
        <button type="button" onClick={() => zoom(1.2)} aria-label="Zoom out">−</button>
        {guideFocus && onResetView && <button type="button" onClick={onResetView} aria-label="Reset camera view" title="Reset camera view"><RotateCcw size={16} /></button>}
      </div>
      <p className="heritage-scene__hint">{hint}</p>
    </div>
  );
}
