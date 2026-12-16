import React, { useEffect, useRef } from "react";
import * as THREE from "three";
import type { Landing3dPreset } from "@shared/types/settings";

interface Props {
  preset: Landing3dPreset;
  primaryHex: string;
  secondaryHex: string;
  reducedMotion?: boolean;
}

/**
 * Interactive lazy-loaded Three.js WebGL stage for the empty ChatLanding screen.
 * Strict GPU discipline: auto-pauses when tab is hidden or scrolled out of view,
 * and completely disposes geometries/materials/renderer on unmount (0% GPU during coding).
 */
export const ThreeLandingCanvas: React.FC<Props> = ({ preset, primaryHex, secondaryHex, reducedMotion }) => {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || preset === "off" || preset === "ascii_eye" || preset === "mentalist_ascii") return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
    } catch {
      return; // Graceful fallback when WebGL context unavailable
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.setClearColor(0x000000, 0);
    host.innerHTML = "";
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(44, 1, 0.1, 100);
    camera.position.z = 5.4;

    const primaryColor = new THREE.Color(primaryHex || "#A78BFA");
    const secondaryColor = new THREE.Color(secondaryHex || "#7BA7FF");
    const disposables: Array<{ dispose: () => void }> = [];

    const rootGroup = new THREE.Group();
    scene.add(rootGroup);

    if (preset === "astra_core") {
      // Faceted obsidian prism + luminous inner wireframe + orbiting starfield
      const icoGeo = new THREE.IcosahedronGeometry(1.42, 1);
      const icoMat = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color("#101018"),
        emissive: primaryColor.clone().multiplyScalar(0.16),
        roughness: 0.22,
        metalness: 0.82,
        flatShading: true,
        transparent: true,
        opacity: 0.92,
      });
      const core = new THREE.Mesh(icoGeo, icoMat);
      rootGroup.add(core);

      const wireGeo = new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(1.48, 1));
      const wireMat = new THREE.LineBasicMaterial({ color: primaryColor, transparent: true, opacity: 0.55 });
      const wire = new THREE.LineSegments(wireGeo, wireMat);
      rootGroup.add(wire);

      const ringGeo = new THREE.TorusGeometry(2.15, 0.012, 12, 100);
      const ringMat = new THREE.MeshBasicMaterial({ color: secondaryColor, transparent: true, opacity: 0.35 });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = Math.PI * 0.36;
      ring.rotation.y = Math.PI * 0.14;
      rootGroup.add(ring);

      const ptCount = 240;
      const positions = new Float32Array(ptCount * 3);
      for (let i = 0; i < ptCount; i++) {
        const theta = (i * 2.39996) % (Math.PI * 2);
        const phi = Math.acos(1 - (2 * (i + 0.5)) / ptCount);
        const rad = 2.05 + (i % 7) * 0.28;
        positions[i * 3] = rad * Math.sin(phi) * Math.cos(theta);
        positions[i * 3 + 1] = rad * Math.sin(phi) * Math.sin(theta);
        positions[i * 3 + 2] = rad * Math.cos(phi);
      }
      const ptGeo = new THREE.BufferGeometry();
      ptGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      const ptMat = new THREE.PointsMaterial({ color: secondaryColor, size: 0.04, transparent: true, opacity: 0.72 });
      rootGroup.add(new THREE.Points(ptGeo, ptMat));

      const keyLight = new THREE.PointLight(primaryColor, 18, 18);
      keyLight.position.set(3.5, 2.8, 4.2);
      const rimLight = new THREE.PointLight(secondaryColor, 14, 18);
      rimLight.position.set(-3.8, -2.2, 3.0);
      scene.add(keyLight, rimLight, new THREE.AmbientLight(0xffffff, 0.45));

      disposables.push(icoGeo, icoMat, wireGeo, wireMat, ringGeo, ringMat, ptGeo, ptMat);
    } else if (preset === "nebula_field") {
      // Depth-layered cosmic starfield matching the Astra Nebula slider
      const count = 420;
      const pos = new Float32Array(count * 3);
      const colors = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        const t = i / count;
        const angle = t * Math.PI * 10;
        const radius = 0.6 + t * 3.4;
        pos[i * 3] = Math.cos(angle) * radius + ((i % 5) - 2) * 0.18;
        pos[i * 3 + 1] = ((i % 17) - 8) * 0.24;
        pos[i * 3 + 2] = Math.sin(angle) * radius * 0.75;
        const c = primaryColor.clone().lerp(secondaryColor, (i % 10) / 10);
        colors[i * 3] = c.r;
        colors[i * 3 + 1] = c.g;
        colors[i * 3 + 2] = c.b;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
      const mat = new THREE.PointsMaterial({ size: 0.055, vertexColors: true, transparent: true, opacity: 0.85 });
      rootGroup.add(new THREE.Points(geo, mat));
      disposables.push(geo, mat);
    } else {
      // Kinetic architectural wireframe terrain
      const planeGeo = new THREE.PlaneGeometry(9, 6, 26, 18);
      const posAttr = planeGeo.attributes.position;
      for (let i = 0; i < posAttr.count; i++) {
        const x = posAttr.getX(i);
        const y = posAttr.getY(i);
        posAttr.setZ(i, Math.sin(x * 0.8) * Math.cos(y * 0.8) * 0.35);
      }
      const wireMat = new THREE.MeshBasicMaterial({
        color: primaryColor,
        wireframe: true,
        transparent: true,
        opacity: 0.24,
      });
      const mesh = new THREE.Mesh(planeGeo, wireMat);
      mesh.rotation.x = -Math.PI * 0.36;
      mesh.position.y = -0.5;
      rootGroup.add(mesh);
      disposables.push(planeGeo, wireMat);
    }

    const resize = () => {
      const w = Math.max(1, host.clientWidth);
      const h = Math.max(1, host.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(host);

    let targetRotX = 0;
    let targetRotY = 0;
    const onPointerMove = (e: MouseEvent) => {
      const rect = host.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
      const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
      targetRotY = nx * 0.42;
      targetRotX = ny * 0.26;
    };
    window.addEventListener("mousemove", onPointerMove, { passive: true });

    let visible = true;
    const io = new IntersectionObserver((entries) => {
      visible = entries[0]?.isIntersecting ?? true;
    });
    io.observe(host);

    let raf = 0;
    let lastTs = performance.now();
    const tick = () => {
      raf = requestAnimationFrame(tick);
      if (!visible || document.hidden) {
        lastTs = performance.now();
        return;
      }
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;
      const speed = reducedMotion ? 0.08 : 0.32;
      rootGroup.rotation.y += dt * speed;
      rootGroup.rotation.x += (targetRotX - rootGroup.rotation.x) * 0.06;
      rootGroup.rotation.z += (targetRotY * 0.3 - rootGroup.rotation.z) * 0.05;
      renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("mousemove", onPointerMove);
      ro.disconnect();
      io.disconnect();
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
      renderer.forceContextLoss();
      host.innerHTML = "";
    };
  }, [preset, primaryHex, secondaryHex, reducedMotion]);

  if (preset === "off") return null;

  return (
    <div
      ref={hostRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full overflow-hidden opacity-85"
    />
  );
};
