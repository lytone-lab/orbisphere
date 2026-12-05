// Falling snowflakes for the cold face. They follow the cold level: a few at the lowest level, all of them at level 1, and they fall faster the colder it gets.
// SNOW_COUNT is how many flakes there can be. SNOW_SIZE is the flake size in world units. SNOW_FALL is the base fall speed and SNOW_FALL_COLD how much faster it gets at full cold.
// SNOW_SWAY is the side to side drift and SNOW_SPIN the turning speed. SNOW_OPACITY is how solid a flake is. SNOW_COLOR is the ice colour (never pure white, because of the bloom).
import * as THREE from 'three';

const SNOW_COUNT = 40;
const SNOW_SIZE = 0.5;
const SNOW_FALL = 1.1;
const SNOW_FALL_COLD = 0.9;
const SNOW_SWAY = 0.35;
const SNOW_SPIN = 0.6;
const SNOW_OPACITY = 0.9;
const SNOW_COLOR = '#DCEBFF';
const SNOW_Z = 2;
const HALF_HEIGHT = 5;

function makeFlakeTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    ctx.translate(64, 64);
    ctx.strokeStyle = SNOW_COLOR;
    ctx.lineCap = 'round';
    for (let a = 0; a < 6; a += 1) {
        ctx.save();
        ctx.rotate(a * Math.PI / 3);
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -52);
        ctx.stroke();
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(0, -28);
        ctx.lineTo(-13, -41);
        ctx.moveTo(0, -28);
        ctx.lineTo(13, -41);
        ctx.stroke();
        ctx.restore();
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
}

function startSnow() {
    const scene = window.orbiScene;
    if (!scene) {
        console.warn('[Orbi] snow: scene not found');
        return;
    }
    const texture = makeFlakeTexture();
    const geometry = new THREE.PlaneGeometry(1, 1);
    const group = new THREE.Group();
    group.position.z = SNOW_Z;
    group.visible = false;
    scene.add(group);
    const flakes = [];

    function halfWidth() {
        return HALF_HEIGHT * (window.innerWidth / Math.max(1, window.innerHeight));
    }
    function reset(f, anywhere) {
        f.x = (Math.random() * 2 - 1) * halfWidth();
        f.y = anywhere ? (Math.random() * 2 - 1) * HALF_HEIGHT : HALF_HEIGHT + f.size;
        f.speed = 0.7 + Math.random() * 0.6;
        f.swayRate = 0.6 + Math.random() * 1.2;
        f.phase = Math.random() * 6.28;
        f.spin = (Math.random() * 2 - 1) * SNOW_SPIN;
    }

    for (let i = 0; i < SNOW_COUNT; i += 1) {
        const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, opacity: 0, depthTest: false, depthWrite: false });
        const mesh = new THREE.Mesh(geometry, material);
        mesh.renderOrder = 12;
        mesh.frustumCulled = false;
        mesh.visible = false;
        const size = SNOW_SIZE * (0.55 + Math.random() * 0.9);
        mesh.scale.set(size, size, 1);
        group.add(mesh);
        const f = { mesh: mesh, material: material, size: size, rot: Math.random() * 6.28, x: 0, y: 0, speed: 1, swayRate: 1, phase: 0, spin: 0 };
        reset(f, true);
        flakes.push(f);
    }

    let last = performance.now() * 0.001;
    function frame() {
        requestAnimationFrame(frame);
        const now = performance.now() * 0.001;
        const dt = Math.min(0.1, now - last);
        last = now;
        const cold = window.orbiCold ? window.orbiCold.level() : 0;
        const glow = window.orbiGlow ? window.orbiGlow.level() : 1;
        if (cold < 0.01) {
            if (group.visible) group.visible = false;
            return;
        }
        group.visible = true;
        const fall = SNOW_FALL + SNOW_FALL_COLD * cold;
        for (let i = 0; i < flakes.length; i += 1) {
            const f = flakes[i];
            const share = Math.max(0, Math.min(1, (cold * (SNOW_COUNT + 4) - i) / 4));
            f.y -= f.speed * fall * dt;
            if (f.y < -HALF_HEIGHT - f.size) reset(f, false);
            f.rot += f.spin * dt;
            f.mesh.position.set(f.x + Math.sin(now * f.swayRate + f.phase) * SNOW_SWAY, f.y, 0);
            f.mesh.rotation.z = f.rot;
            f.material.opacity = SNOW_OPACITY * share * glow;
            f.mesh.visible = f.material.opacity > 0.01;
        }
    }
    frame();
}
startSnow();