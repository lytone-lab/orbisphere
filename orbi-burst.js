// orbi-burst.js - The emoji wall. The crescent Excited face swells, then the whole screen bursts into a wall of tiny faces, one for each face of the emoji keyboard Smileys section.
// The faces are drawn with the emoji font of this computer (so they look like the system emoji), into one hidden picture sheet that the tiles share. Nothing is drawn until the first play.
// Flow: the joy face goes to level 1 and swells for SWELL_MS, the tiles pop in outward from the middle (RIPPLE is the delay per world unit, POP the pop time), hold for HOLD_MS with a shimmer,
// then shrink back toward the middle in reverse and the big face goes back to Neutral. A click cancels it. Test: key L, or orbiBurst.play() / orbiBurst.cancel() from the console.
// TILE is the grid spacing in world units, FILL is the share of a cell a face fills. JITTER is the random extra delay. SHIMMER is how much the tiles breathe while held. Z is how far in front the wall sits.
import * as THREE from 'three';

const TILE = 1.0;
const FILL = 0.94;
const CELL = 96;
const COLS = 12;
const SWELL_MS = 1400;
const HOLD_MS = 4000;
const POP = 0.35;
const RIPPLE = 0.09;
const JITTER = 0.15;
const SHIMMER = 0.05;
const Z = 3;
const HALF_HEIGHT = 5;
const FONT = '"Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif';

const FACE_CODES = [
    0x1F600, 0x1F603, 0x1F604, 0x1F601, 0x1F606, 0x1F605, 0x1F923, 0x1F602, 0x1F642, 0x1F643, 0x1FAE0, 0x1F609, 0x1F60A, 0x1F607,
    0x1F970, 0x1F60D, 0x1F929, 0x1F618, 0x1F617, 0x263A, 0x1F61A, 0x1F619, 0x1F972, 0x1F60B, 0x1F61B, 0x1F61C, 0x1F92A, 0x1F61D,
    0x1F911, 0x1F917, 0x1F92D, 0x1FAE2, 0x1FAE3, 0x1F92B, 0x1F914, 0x1FAE1, 0x1F910, 0x1F928, 0x1F610, 0x1F611, 0x1F636, 0x1FAE5,
    0x1F60F, 0x1F612, 0x1F644, 0x1F62C, 0x1F925, 0x1F60C, 0x1F614, 0x1F62A, 0x1F924, 0x1F634, 0x1F637, 0x1F912, 0x1F915, 0x1F922,
    0x1F92E, 0x1F927, 0x1F975, 0x1F976, 0x1F974, 0x1F635, 0x1F92F, 0x1F920, 0x1F973, 0x1F978, 0x1F60E, 0x1F913, 0x1F9D0, 0x1F615,
    0x1FAE4, 0x1F61F, 0x1F641, 0x2639, 0x1F62E, 0x1F62F, 0x1F632, 0x1F633, 0x1F97A, 0x1F979, 0x1F626, 0x1F627, 0x1F628, 0x1F630,
    0x1F625, 0x1F622, 0x1F62D, 0x1F631, 0x1F616, 0x1F623, 0x1F61E, 0x1F613, 0x1F629, 0x1F62B, 0x1F971, 0x1F624, 0x1F621, 0x1F620,
    0x1F92C, 0x1F608, 0x1F47F, 0x1F480, 0x2620
];
const TEXT_STYLE = [0x263A, 0x2639, 0x2620];

let atlasTexture = null;
let atlasRows = 0;
let group = null;
let tiles = [];
let builtAspect = 0;
let maxDelay = 0;
let phase = 'idle';
let phaseStart = 0;
let active = false;
let token = 0;
let last = performance.now() * 0.001;
const faceGeometries = [];

function buildAtlas() {
    atlasRows = Math.ceil(FACE_CODES.length / COLS);
    const canvas = document.createElement('canvas');
    canvas.width = COLS * CELL;
    canvas.height = atlasRows * CELL;
    const ctx = canvas.getContext('2d');
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = Math.floor(CELL * 0.74) + 'px ' + FONT;
    for (let i = 0; i < FACE_CODES.length; i += 1) {
        const cp = FACE_CODES[i];
        const glyph = TEXT_STYLE.indexOf(cp) >= 0 ? String.fromCodePoint(cp, 0xFE0F) : String.fromCodePoint(cp);
        ctx.fillText(glyph, (i % COLS) * CELL + CELL / 2, Math.floor(i / COLS) * CELL + CELL / 2 + CELL * 0.04);
    }
    atlasTexture = new THREE.CanvasTexture(canvas);
    atlasTexture.colorSpace = THREE.SRGBColorSpace;
    for (let i = 0; i < FACE_CODES.length; i += 1) {
        const geometry = new THREE.PlaneGeometry(1, 1);
        const col = i % COLS;
        const row = Math.floor(i / COLS);
        const u0 = col / COLS;
        const u1 = (col + 1) / COLS;
        const v0 = 1 - (row + 1) / atlasRows;
        const v1 = 1 - row / atlasRows;
        geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([u0, v1, u1, v1, u0, v0, u1, v0]), 2));
        faceGeometries.push(geometry);
    }
}

function buildWall() {
    const scene = window.orbiScene;
    if (!scene) return false;
    if (!atlasTexture) buildAtlas();
    if (group) {
        scene.remove(group);
        tiles.forEach((t) => { t.material.dispose(); });
    }
    group = new THREE.Group();
    group.position.z = Z;
    group.visible = false;
    scene.add(group);
    tiles = [];
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    builtAspect = aspect;
    const halfWidth = HALF_HEIGHT * aspect;
    const cols = Math.ceil((2 * halfWidth) / TILE) + 2;
    const rows = Math.ceil((2 * HALF_HEIGHT) / TILE) + 2;
    maxDelay = 0;
    for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < cols; c += 1) {
            const x = (c - (cols - 1) / 2) * TILE;
            const y = (r - (rows - 1) / 2) * TILE;
            const material = new THREE.MeshBasicMaterial({ map: atlasTexture, transparent: true, depthTest: false, depthWrite: false });
            const mesh = new THREE.Mesh(faceGeometries[Math.floor(Math.random() * faceGeometries.length)], material);
            mesh.renderOrder = 15;
            mesh.frustumCulled = false;
            mesh.visible = false;
            mesh.position.set(x, y, 0);
            group.add(mesh);
            const delay = Math.hypot(x, y) * RIPPLE + Math.random() * JITTER;
            if (delay > maxDelay) maxDelay = delay;
            tiles.push({ mesh: mesh, material: material, delay: delay, phase: Math.random() * 6.28 });
        }
    }
    return true;
}

function easeOutBack(t) {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

function startPhase(name) {
    phase = name;
    phaseStart = performance.now() * 0.001;
}

function sleep(ms) {
    return new Promise((resolve) => { setTimeout(resolve, ms); });
}

function phaseMs() {
    return (maxDelay + POP) * 1000 + 100;
}

function finish() {
    phase = 'idle';
    active = false;
    if (group) group.visible = false;
    if (window.orbiState && window.orbiState.face() === 'joy' && window.orbiExpressions) window.orbiExpressions.set('neutral');
}

function play() {
    if (active) return false;
    active = true;
    token += 1;
    const mine = token;
    if (window.orbiJoy) window.orbiJoy.set(1);
    sleep(SWELL_MS).then(() => {
        if (mine !== token) return null;
        if (!group || Math.abs(builtAspect - window.innerWidth / Math.max(1, window.innerHeight)) > 0.01) {
            if (!buildWall()) {
                console.warn('[Orbi] burst: scene not found');
                finish();
                return null;
            }
        }
        startPhase('in');
        return sleep(phaseMs() + HOLD_MS);
    }).then(() => {
        if (mine !== token || phase !== 'in') return null;
        startPhase('out');
        return sleep(phaseMs());
    }).then(() => {
        if (mine !== token || phase !== 'out') return;
        finish();
    });
    return true;
}

function cancel() {
    if (!active) return;
    token += 1;
    if (phase === 'in') {
        startPhase('out');
        setTimeout(finish, phaseMs());
    } else if (phase === 'idle') {
        finish();
    }
}

function frame() {
    requestAnimationFrame(frame);
    const now = performance.now() * 0.001;
    last = now;
    if (phase === 'idle' || !group) return;
    const t = now - phaseStart;
    const glow = window.orbiGlow ? window.orbiGlow.level() : 1;
    group.visible = true;
    for (let i = 0; i < tiles.length; i += 1) {
        const tile = tiles[i];
        let s;
        if (phase === 'in') {
            s = Math.max(0, Math.min(1, (t - tile.delay) / POP));
            s = easeOutBack(s);
        } else {
            const out = Math.max(0, Math.min(1, (t - (maxDelay - tile.delay)) / POP));
            s = 1 - out * out;
        }
        let size = TILE * FILL * Math.max(0, s);
        if (s >= 0.999) size *= 1 + SHIMMER * Math.sin(now * 2.2 + tile.phase);
        tile.mesh.scale.set(size, size, 1);
        tile.mesh.rotation.z = Math.sin(now * 1.3 + tile.phase) * 0.06 * Math.min(1, Math.max(0, s));
        tile.material.color.setScalar(glow);
        tile.mesh.visible = size > 0.01;
    }
}
requestAnimationFrame(frame);

window.addEventListener('mousedown', () => { cancel(); });
window.addEventListener('keydown', (event) => {
    if (event.key !== 'l' && event.key !== 'L') return;
    if (active) cancel();
    else play();
});

window.orbiBurst = Object.freeze({
    play: play,
    cancel: cancel,
    isOn: () => active
});
console.log('[Orbi] emoji burst ready. Press L, or try orbiBurst.play().');