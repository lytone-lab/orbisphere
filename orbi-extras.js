// orbi-extras.js - Face extras that sit on the face. Patch E1b: blush and sweat drops now follow the emotion. More extras are added here later.
// Everything is drawn with simple shapes and a canvas gradient, and it is parented to the face, so it leans and moves with it.
// Test from the DevTools console: orbiBlush.show(4), orbiBlush.show(3, { strength: 0.5, drops: false }), orbiBlush.hide(). Key B forces it on any face.
import * as THREE from 'three';

// Blush: where the patch sits under each eye (face units, X is outward from the middle), its size, how strong it is at full strength, and its colour as red, green, blue.
const BLUSH_X = 2.75;
const BLUSH_Y = 0.05;
const BLUSH_W = 2.0;
const BLUSH_H = 1.1;
const BLUSH_OPACITY = 0.6;
const BLUSH_RGB = '255, 105, 135';
// How strong the blush is when a face brings it on by itself (1 = as strong as the forced one). The light blush of Pity, Pleading, Wink and a low Happy.
const AUTO_STRENGTH = 0.45;
// Whoops: how strong the blush is as a share of the light auto blush (above 1 = stronger).
const WHOOPS_BLUSH = 1.4;
// Happy and Joy: the blush is full at a joy level below LOW and gone above HIGH.
const JOY_BLUSH_LOW = 0.2;
const JOY_BLUSH_HIGH = 0.6;
// How fast the blush and drops fade in and out. Higher = quicker.
const FADE_SPEED = 3;
// Sweat drops: size, colour, how far they fall, how long one fall takes in seconds, the delay between the two, the side positions (X) and the start height (Y).
const DROP_SIZE = 0.3;
const DROP_COLOR = 0x7cc8ff;
const DROP_OPACITY = 0.9;
const DROP_FALL = 2.4;
const DROP_LIFE = 2.6;
const DROP_DELAY = 1.1;
const DROP_X = [3.9, -3.9, 3.2, -3.2, 4.6, -4.6];
const DROP_TOP_Y = 3.0;
const SHOW_SECONDS = 4;
// Heat (the hot face): BLUSH is the blush strength at full heat, BLUSH_GROW how much bigger the patches get, RED how far the blush turns from pink toward red (0 to 1).
// DROP_SPEED is how much faster the drops fall at full heat. DROP_AT is the heat each of the six drops starts to show at (the first two are the Pity drops).
const HEAT_BLUSH = 1;
const HEAT_BLUSH_GROW = 0.5;
const HEAT_RED = 0.35;
const HEAT_DROP_SPEED = 1.2;
const HEAT_DROP_AT = [0.05, 0.05, 0.4, 0.4, 0.7, 0.7];

// How bright the face is right now, from 0 to 1 (1 = normal), read from main.js. Without that hook it stays 1.
// The blush, the drops, the question mark and the sleep bubble multiply their colour by it, like the eyes do, so they dim with the face.
function glowLevel() {
    const g = window.orbiGlow ? window.orbiGlow.level() : 1;
    return Number.isFinite(g) ? Math.max(0, Math.min(1, g)) : 1;
}

// How hot the face is right now, from 0 to 1, read from main.js. Without that hook it stays 0.
function heatLevel() {
    const h = window.orbiHeat ? window.orbiHeat.level() : 0;
    return Number.isFinite(h) ? Math.max(0, Math.min(1, h)) : 0;
}

const features = window.orbiFacialFeaturesGroup;
if (!features) {
    console.warn('[Orbi] extras: the face was not found, the extras are not available.');
} else {
    function makeBlushTexture() {
        const canvas = document.createElement('canvas');
        canvas.width = 256;
        canvas.height = 256;
        const g = canvas.getContext('2d');
        const grad = g.createRadialGradient(128, 128, 8, 128, 128, 126);
        grad.addColorStop(0, 'rgba(' + BLUSH_RGB + ', 1)');
        grad.addColorStop(0.55, 'rgba(' + BLUSH_RGB + ', 0.7)');
        grad.addColorStop(1, 'rgba(' + BLUSH_RGB + ', 0)');
        g.fillStyle = grad;
        g.fillRect(0, 0, 256, 256);
        const texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        return texture;
    }

    function makeDropGeometry() {
        const s = new THREE.Shape();
        s.moveTo(0, 1);
        s.bezierCurveTo(0.15, 0.55, 0.62, 0.1, 0.62, -0.32);
        s.bezierCurveTo(0.62, -0.78, 0.3, -1, 0, -1);
        s.bezierCurveTo(-0.3, -1, -0.62, -0.78, -0.62, -0.32);
        s.bezierCurveTo(-0.62, 0.1, -0.15, 0.55, 0, 1);
        return new THREE.ShapeGeometry(s, 12);
    }

    const blushTexture = makeBlushTexture();
    const blushMaterial = new THREE.MeshBasicMaterial({ map: blushTexture, transparent: true, opacity: 0, depthTest: false, depthWrite: false });
    const blushGeometry = new THREE.PlaneGeometry(BLUSH_W, BLUSH_H);
    const blushMeshes = [-1, 1].map((side) => {
        const mesh = new THREE.Mesh(blushGeometry, blushMaterial);
        mesh.position.set(side * BLUSH_X, BLUSH_Y, 0.5);
        mesh.renderOrder = 0.5;
        mesh.frustumCulled = false;
        mesh.visible = false;
        features.add(mesh);
        return mesh;
    });

    const dropGeometry = makeDropGeometry();
    const highlightGeometry = new THREE.CircleGeometry(0.18, 20);
    const drops = DROP_X.map((x, i) => {
        const material = new THREE.MeshBasicMaterial({ color: DROP_COLOR, transparent: true, opacity: 0, depthTest: false, depthWrite: false });
        const highlightMaterial = new THREE.MeshBasicMaterial({ color: 0xdcecf8, transparent: true, opacity: 0, depthTest: false, depthWrite: false });
        const group = new THREE.Group();
        const body = new THREE.Mesh(dropGeometry, material);
        const shine = new THREE.Mesh(highlightGeometry, highlightMaterial);
        shine.position.set(-0.22, -0.3, 0.01);
        body.renderOrder = 13;
        shine.renderOrder = 14;
        body.frustumCulled = false;
        shine.frustumCulled = false;
        group.add(body, shine);
        group.position.set(x, DROP_TOP_Y, 2);
        group.visible = false;
        features.add(group);
        return { group: group, material: material, highlightMaterial: highlightMaterial, x: x, delay: i * DROP_DELAY, phase: ((-(i * DROP_DELAY) / DROP_LIFE) % 1 + 1) % 1, index: i };
    });

    // Forced blush (the embarrassed gesture, the B key, a message): strength 0 means not forced.
    let forceStrength = 0;
    let forceDrops = false;
    let blushAmount = 0;
    let dropAmount = 0;
    let offTimer = 0;
    let lastFrame = performance.now();

    function show(seconds, opts) {
        const o = opts || {};
        forceStrength = (o.strength === undefined) ? 1 : Math.max(0, Math.min(1, Number(o.strength) || 0));
        forceDrops = o.drops !== false;
        clearTimeout(offTimer);
        const s = (seconds === undefined) ? SHOW_SECONDS : Number(seconds);
        if (s > 0) offTimer = setTimeout(hide, s * 1000);
    }
    function hide() {
        forceStrength = 0;
        forceDrops = false;
        clearTimeout(offTimer);
    }

    // What the current face brings on by itself. A blush comes with shyness, embarrassment, flirting or a small happy smile, never with all-out joy, a smirk or a bored face.
    // Sweat drops only come with Pity here. The embarrassed gesture forces them with the Sad face.
    function faceWants() {
        const face = window.orbiState ? window.orbiState.face() : 'neutral';
        let blush = 0;
        let sweat = 0;
        if (face === 'pity') {
            blush = 1;
            sweat = 1;
        } else if (face === 'whoops') {
            blush = WHOOPS_BLUSH;
        } else if (face === 'pleading' || face === 'winkLeft' || face === 'winkRight') {
            blush = 1;
        } else if (face === 'happy' || face === 'joy') {
            const level = window.orbiJoy ? window.orbiJoy.level() : 0;
            const k = Math.max(0, Math.min(1, (level - JOY_BLUSH_LOW) / (JOY_BLUSH_HIGH - JOY_BLUSH_LOW)));
            blush = 1 - k * k * (3 - 2 * k);
        }
        return { blush: blush * AUTO_STRENGTH, sweat: sweat };
    }

    function tick(now) {
        requestAnimationFrame(tick);
        const dt = Math.min(0.1, (now - lastFrame) / 1000);
        lastFrame = now;
        const wants = faceWants();
        const heat = heatLevel();
        const blushGoal = Math.max(forceStrength, wants.blush, heat * HEAT_BLUSH);
        const dropGoal = Math.max(forceStrength > 0 && forceDrops ? 1 : 0, wants.sweat);
        const k = 1 - Math.exp(-dt * FADE_SPEED);
        blushAmount += (blushGoal - blushAmount) * k;
        dropAmount += (dropGoal - dropAmount) * k;
        if (blushGoal === 0 && blushAmount < 0.002) blushAmount = 0;
        if (dropGoal === 0 && dropAmount < 0.002) dropAmount = 0;
        const blushVisible = blushAmount > 0.01;
        blushMaterial.opacity = blushAmount * BLUSH_OPACITY;
        const glow = glowLevel();
        const redShare = 1 - HEAT_RED * heat;
        blushMaterial.color.setRGB(glow, glow * redShare, glow * redShare);
        const blushScale = 1 + HEAT_BLUSH_GROW * heat;
        blushMeshes.forEach((mesh) => { mesh.scale.set(blushScale, blushScale, 1); });
        blushMeshes.forEach((mesh) => { mesh.visible = blushVisible; });
        const dropSpeed = 1 + HEAT_DROP_SPEED * heat;
        drops.forEach((d) => {
            d.phase = (d.phase + dt * dropSpeed / DROP_LIFE) % 1;
            const heatShare = Math.max(0, Math.min(1, (heat - HEAT_DROP_AT[d.index]) / 0.2));
            const amount = Math.max(d.index < 2 ? dropAmount : 0, heatShare);
            if (amount < 0.01) {
                d.group.visible = false;
                return;
            }
            const t = d.phase;
            const grow = Math.min(1, t / 0.2);
            const fade = t > 0.75 ? (1 - t) / 0.25 : 1;
            const alpha = DROP_OPACITY * fade * amount;
            d.group.position.set(d.x, DROP_TOP_Y - DROP_FALL * t * t, 2);
            d.group.scale.set(DROP_SIZE * 0.8 * grow, DROP_SIZE * grow, 1);
            d.material.opacity = alpha;
            d.highlightMaterial.opacity = alpha * 0.8;
            d.material.color.setHex(DROP_COLOR).multiplyScalar(glowLevel());
            d.highlightMaterial.color.setHex(0xdcecf8).multiplyScalar(glowLevel());
            d.group.visible = alpha > 0.01;
        });
    }
    requestAnimationFrame(tick);

    window.addEventListener('keydown', (event) => {
        if (event.key !== 'b' && event.key !== 'B') return;
        if (forceStrength > 0) hide();
        else show(SHOW_SECONDS);
    });

    window.orbiBlush = Object.freeze({
        show: show,
        hide: hide,
        isOn: () => forceStrength > 0
    });
    console.log('[Orbi] extras ready. The blush follows the face. Press B to force it on any face, or try orbiBlush.show(4).');
}

// ==========================================================
// QUESTION MARK (Patch E2)
// A purple question mark that floats beside the face for a confused moment, like the sleep Z. It pops in with a small bounce, bobs and wobbles, then fades.
// Test: key / (the question mark key), or orbiQuestion.show(3, 1) from the console (side 1 = right, -1 = left).
// SIZE is its height in world units. X and Y place it (X is the distance from the middle, kept inside the screen). BOB and WOBBLE are how much it floats and tilts.
// ==========================================================
const QMARK_SIZE = 2.2;
const QMARK_X = 4.6;
const QMARK_Y = 2.6;
const QMARK_COLOR = '#5a3fd0';
const QMARK_BOB = 0.12;
const QMARK_WOBBLE = 0.12;
const QMARK_POP_SECONDS = 0.5;
const QMARK_FADE_SPEED = 5;
const QMARK_SHOW_SECONDS = 3;

const qParent = window.orbiGroup;
if (!qParent) {
    console.warn('[Orbi] extras: the question mark needs the face group, it is not available.');
} else {
    const qCanvas = document.createElement('canvas');
    qCanvas.width = 256;
    qCanvas.height = 256;
    const qg = qCanvas.getContext('2d');
    qg.textAlign = 'center';
    qg.textBaseline = 'middle';
    qg.font = '800 220px "Segoe UI", Arial, sans-serif';
    qg.fillStyle = QMARK_COLOR;
    qg.fillText('?', 128, 138);
    const qTexture = new THREE.CanvasTexture(qCanvas);
    qTexture.colorSpace = THREE.SRGBColorSpace;
    const qMaterial = new THREE.MeshBasicMaterial({ map: qTexture, transparent: true, opacity: 0, depthTest: false, depthWrite: false });
    const qMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), qMaterial);
    qMesh.renderOrder = 12;
    qMesh.frustumCulled = false;
    qMesh.visible = false;
    qParent.add(qMesh);

    let qTarget = 0;
    let qAmount = 0;
    let qAge = 0;
    let qSide = 1;
    let qTimer = 0;
    let qLast = performance.now();

    function qEaseOutBack(t) {
        const c1 = 1.70158;
        const c3 = c1 + 1;
        return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
    }

    function qShow(seconds, side) {
        if (side === undefined) qSide = Math.random() > 0.5 ? 1 : -1;
        else qSide = Number(side) < 0 ? -1 : 1;
        if (qAmount < 0.05) qAge = 0;
        qTarget = 1;
        clearTimeout(qTimer);
        const s = (seconds === undefined) ? QMARK_SHOW_SECONDS : Number(seconds);
        if (s > 0) qTimer = setTimeout(qHide, s * 1000);
    }
    function qHide() {
        qTarget = 0;
        clearTimeout(qTimer);
    }

    function qTick(now) {
        requestAnimationFrame(qTick);
        const dt = Math.min(0.1, (now - qLast) / 1000);
        qLast = now;
        qAmount += (qTarget - qAmount) * (1 - Math.exp(-dt * QMARK_FADE_SPEED));
        if (qTarget === 0 && qAmount < 0.002) qAmount = 0;
        qMesh.visible = qAmount > 0.01;
        if (!qMesh.visible) return;
        if (qTarget === 1) qAge += dt;
        const pop = Math.min(1, qAge / QMARK_POP_SECONDS);
        const seconds = now / 1000;
        const halfW = 5 * (window.innerWidth / window.innerHeight);
        const x = qSide * Math.min(QMARK_X, halfW - 1.2);
        qMesh.position.set(x, QMARK_Y + Math.sin(seconds * 2.4) * QMARK_BOB, 1.5);
        qMesh.rotation.z = Math.sin(seconds * 1.9) * QMARK_WOBBLE - qSide * 0.15;
        qMesh.scale.setScalar(Math.max(0.01, QMARK_SIZE * qEaseOutBack(pop)));
        qMaterial.opacity = qAmount;
        qMaterial.color.setScalar(glowLevel());
    }
    requestAnimationFrame(qTick);

    window.addEventListener('keydown', (event) => {
        if (event.key !== '/' && event.key !== '?') return;
        if (qTarget === 1) qHide();
        else qShow(QMARK_SHOW_SECONDS);
    });

    window.orbiQuestion = Object.freeze({
        show: qShow,
        hide: qHide,
        isOn: () => qTarget === 1
    });
    console.log('[Orbi] question mark ready. Press / to show it, or try orbiQuestion.show(3, 1).');
}

// ==========================================================
// SURPRISE MARKS (Patch E3)
// Two bursts of short strokes above the outer corners of the eyes, like the manga burst. They pop out with a bounce, tremble, then fade.
// They appear by themselves when the face becomes Surprised (SMARK_AUTO). Test: key V, or orbiSurprise.show(2) from the console.
// X and Y place each burst (X is the distance from the middle, kept inside the screen). ANGLE is the direction the burst points, in radians from sideways (0.75 is up and out).
// COUNT-style knobs: SPREAD is the angle between strokes, INNER is the gap from the burst centre, LEN and WIDTH are the stroke size. TREMBLE is how much it shakes.
// ==========================================================
const SMARK_COLOR = 0x000000;
const SMARK_X = 4.9;
const SMARK_Y = 3.7;
const SMARK_ANGLE = 0.75;
const SMARK_SPREAD = 0.55;
const SMARK_INNER = 0.35;
const SMARK_LEN = 0.75;
const SMARK_WIDTH = 0.13;
const SMARK_TREMBLE = 0.05;
const SMARK_POP_SECONDS = 0.3;
const SMARK_FADE_SPEED = 8;
const SMARK_SHOW_SECONDS = 1.8;
const SMARK_AUTO = true;

const sParent = window.orbiGroup;
if (!sParent) {
    console.warn('[Orbi] extras: the surprise marks need the face group, they are not available.');
} else {
    const sMaterial = new THREE.MeshBasicMaterial({ color: SMARK_COLOR, transparent: true, opacity: 0, depthTest: false, depthWrite: false });
    const sGeometry = new THREE.PlaneGeometry(SMARK_LEN, SMARK_WIDTH);
    const sBursts = [-1, 1].map((side) => {
        const group = new THREE.Group();
        for (let i = 0; i < 3; i += 1) {
            const offset = (i - 1) * SMARK_SPREAD;
            const angle = side > 0 ? SMARK_ANGLE + offset : Math.PI - SMARK_ANGLE - offset;
            const reach = SMARK_INNER + SMARK_LEN / 2;
            const stroke = new THREE.Mesh(sGeometry, sMaterial);
            stroke.position.set(Math.cos(angle) * reach, Math.sin(angle) * reach, 0);
            stroke.rotation.z = angle;
            stroke.renderOrder = 12;
            stroke.frustumCulled = false;
            group.add(stroke);
        }
        group.visible = false;
        sParent.add(group);
        return { group: group, side: side };
    });

    let sTarget = 0;
    let sAmount = 0;
    let sAge = 0;
    let sTimer = 0;
    let sLast = performance.now();
    let sLastFace = '';

    function sEaseOutBack(t) {
        const c1 = 1.70158;
        const c3 = c1 + 1;
        return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
    }

    function sShow(seconds) {
        if (sAmount < 0.05) sAge = 0;
        sTarget = 1;
        clearTimeout(sTimer);
        const s = (seconds === undefined) ? SMARK_SHOW_SECONDS : Number(seconds);
        if (s > 0) sTimer = setTimeout(sHide, s * 1000);
    }
    function sHide() {
        sTarget = 0;
        clearTimeout(sTimer);
    }

    function sTick(now) {
        requestAnimationFrame(sTick);
        const dt = Math.min(0.1, (now - sLast) / 1000);
        sLast = now;
        const face = window.orbiState ? window.orbiState.face() : '';
        if (SMARK_AUTO && face === 'surprised' && sLastFace !== 'surprised') sShow(SMARK_SHOW_SECONDS);
        sLastFace = face;
        sAmount += (sTarget - sAmount) * (1 - Math.exp(-dt * SMARK_FADE_SPEED));
        if (sTarget === 0 && sAmount < 0.002) sAmount = 0;
        const visible = sAmount > 0.01;
        sBursts.forEach((b) => { b.group.visible = visible; });
        if (!visible) return;
        if (sTarget === 1) sAge += dt;
        const pop = Math.min(1, sAge / SMARK_POP_SECONDS);
        const seconds = now / 1000;
        const halfW = 5 * (window.innerWidth / window.innerHeight);
        const x = Math.min(SMARK_X, halfW - 1.1);
        sBursts.forEach((b) => {
            b.group.position.set(b.side * x, SMARK_Y, 1.5);
            b.group.scale.setScalar(Math.max(0.01, sEaseOutBack(pop)));
            b.group.rotation.z = Math.sin(seconds * 38 + b.side) * SMARK_TREMBLE * pop;
        });
        sMaterial.opacity = sAmount;
    }
    requestAnimationFrame(sTick);

    window.addEventListener('keydown', (event) => {
        if (event.key !== 'v' && event.key !== 'V') return;
        if (sTarget === 1) sHide();
        else sShow(SMARK_SHOW_SECONDS);
    });

    window.orbiSurprise = Object.freeze({
        show: sShow,
        hide: sHide,
        isOn: () => sTarget === 1
    });
    console.log('[Orbi] surprise marks ready. They appear with the Surprised face. Press V to test, or try orbiSurprise.show(2).');
}

// ==========================================================
// SLEEP BUBBLE (Patch E4)
// A soft bubble that hangs at the mouth while Sleepy. It swells slowly, shrinks a little faster, and every few breaths it swells bigger and pops, then starts again.
// It appears by itself when the face becomes Sleepy (BBL_AUTO). Test: key U forces it on any face, or orbiBubble.show() from the console.
// X and Y are where it hangs, from the middle of the face (face units). SIZE is its full width. BREATH_SECONDS is one swell and shrink. POP_EVERY is how many breaths before a pop.
// SWELL_SHARE is the part of a breath spent swelling (the rest is shrinking). OPACITY is how see-through it is. RGB is the colour.
// ==========================================================
const BBL_X = 0.25;
const BBL_Y = -1.15;
const BBL_SIZE = 1.5;
const BBL_BREATH_SECONDS = 4;
const BBL_SWELL_SHARE = 0.72;
const BBL_POP_EVERY = 3;
const BBL_MIN = 0.08;
const BBL_OPACITY = 0.85;
const BBL_RGB = '150, 205, 255';
const BBL_FADE_SPEED = 4;
const BBL_AUTO = true;

const bParent = window.orbiFacialFeaturesGroup;
if (!bParent) {
    console.warn('[Orbi] extras: the sleep bubble needs the face, it is not available.');
} else {
    const bCanvas = document.createElement('canvas');
    bCanvas.width = 256;
    bCanvas.height = 256;
    const bg = bCanvas.getContext('2d');
    const fill = bg.createRadialGradient(110, 100, 10, 128, 128, 120);
    fill.addColorStop(0, 'rgba(' + BBL_RGB + ', 0.35)');
    fill.addColorStop(0.8, 'rgba(' + BBL_RGB + ', 0.55)');
    fill.addColorStop(1, 'rgba(' + BBL_RGB + ', 0.9)');
    bg.beginPath();
    bg.arc(128, 128, 118, 0, Math.PI * 2);
    bg.fillStyle = fill;
    bg.fill();
    bg.lineWidth = 7;
    bg.strokeStyle = 'rgba(230, 244, 255, 0.9)';
    bg.stroke();
    bg.beginPath();
    bg.ellipse(88, 84, 26, 16, -0.7, 0, Math.PI * 2);
    bg.fillStyle = 'rgba(245, 250, 255, 0.85)';
    bg.fill();
    const bTexture = new THREE.CanvasTexture(bCanvas);
    bTexture.colorSpace = THREE.SRGBColorSpace;
    const bMaterial = new THREE.MeshBasicMaterial({ map: bTexture, transparent: true, opacity: 0, depthTest: false, depthWrite: false });
    const bMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), bMaterial);
    bMesh.renderOrder = 12;
    bMesh.frustumCulled = false;
    bMesh.visible = false;
    bParent.add(bMesh);

    let bForce = false;
    let bAmount = 0;
    let bTime = 0;
    let bLast = performance.now();

    function bShow() { bForce = true; }
    function bHide() { bForce = false; }

    function bTick(now) {
        requestAnimationFrame(bTick);
        const dt = Math.min(0.1, (now - bLast) / 1000);
        bLast = now;
        const face = window.orbiState ? window.orbiState.face() : '';
        const wanted = bForce || (BBL_AUTO && face === 'sleepy');
        bAmount += ((wanted ? 1 : 0) - bAmount) * (1 - Math.exp(-dt * BBL_FADE_SPEED));
        if (!wanted && bAmount < 0.002) {
            bAmount = 0;
            bTime = 0;
        }
        bMesh.visible = bAmount > 0.01;
        if (!bMesh.visible) return;
        bTime += dt;
        const breath = Math.floor(bTime / BBL_BREATH_SECONDS);
        const t = (bTime % BBL_BREATH_SECONDS) / BBL_BREATH_SECONDS;
        const pops = (breath % BBL_POP_EVERY) === (BBL_POP_EVERY - 1);
        let size;
        let alpha = 1;
        if (t < BBL_SWELL_SHARE) {
            const k = t / BBL_SWELL_SHARE;
            const eased = k * k * (3 - 2 * k);
            size = BBL_MIN + (pops ? 1.25 : 1) * eased * (1 - BBL_MIN);
        } else {
            const k = (t - BBL_SWELL_SHARE) / (1 - BBL_SWELL_SHARE);
            if (pops) {
                size = 1.25 + k * 0.25;
                alpha = Math.max(0, 1 - k * 2.5);
            } else {
                size = BBL_MIN + (1 - k) * (1 - BBL_MIN);
            }
        }
        const width = BBL_SIZE * size;
        bMesh.scale.set(width, width, 1);
        bMesh.position.set(BBL_X + width * 0.5, BBL_Y + width * 0.35, 1.5);
        bMaterial.opacity = BBL_OPACITY * alpha * bAmount;
        bMaterial.color.setScalar(glowLevel());
    }
    requestAnimationFrame(bTick);

    window.addEventListener('keydown', (event) => {
        if (event.key !== 'u' && event.key !== 'U') return;
        if (bForce) bHide();
        else bShow();
    });

    window.orbiBubble = Object.freeze({
        show: bShow,
        hide: bHide,
        isOn: () => bForce
    });
    console.log('[Orbi] sleep bubble ready. It appears with the Sleepy face. Press U to test, or try orbiBubble.show().');
}

// ==========================================================
// SMART GLASSES (Patch E5b) - the thick black pair from Far From Home, with black photochromic lenses and a cold-blue display glow.
// They drop in over the eyes with a small bounce and lift away again. The lenses start lightly tinted and darken to near-black, then lighten when the glasses lift off.
// A second pose, peek, slides them down the nose so the eyes show above the lenses (the lenses go lighter there).
// Test: key X cycles off, on, peek, off. Console: orbiShades.on(seconds), orbiShades.peek(seconds), orbiShades.off(). With no number they stay SHD_SHOW_SECONDS, and 0 means until off is called.
// EYE_Y is the height of the eye line. RISE is how far above they wait when off. PEEK_DROP is how far they slide down for the peek. PEEK_TILT tilts them in the peek pose.
// STIFFNESS and DAMPING shape the drop (a lower damping gives a bigger bounce). FRAME_WIDTH is the frame thickness in picture pixels.
// DARKEN_SECONDS is how long the lenses take to go dark. CLEAR_TINT is how dark they start (0 = clear). PEEK_DARK is how dark they are in the peek pose. GLOW is the strength of the blue edge light and GLOW_RGB its colour.
// ==========================================================
const SHD_EYE_Y = 1.8;
const SHD_RISE = 4.5;
const SHD_PEEK_DROP = 1.3;
const SHD_PEEK_TILT = 0.05;
const SHD_STIFFNESS = 90;
const SHD_DAMPING = 11;
const SHD_SHOW_SECONDS = 5;
const SHD_FRAME_WIDTH = 32;
const SHD_DARKEN_SECONDS = 1.2;
const SHD_CLEAR_TINT = 0.22;
const SHD_PEEK_DARK = 0.35;
const SHD_GLOW = 0.9;
const SHD_GLOW_RGB = '110, 190, 255';

// GLASSES SIZE AND BROWS (Patch G2): SCALE makes the whole pair smaller or bigger (1 = the old size). LOWER sits them a little lower on the face (face units).
// While the glasses are on, the brows stay up above the frame and do not drop with the lids, and the face does not blink. BROW_LIFT is how far the brows are raised (face units).
// COVER_RANGE is how far from the on position (face units) the glasses still count as covering the eyes. main.js and the brain read this through orbiShades.cover().
const SHD_SCALE = 0.85;
const SHD_LOWER = 0.1;
const SHD_BROW_LIFT = 0.45;
const SHD_COVER_RANGE = 1.5;

// SMART GLASSES SHAPE (Patch E7): each lens is an inverted trapezium. The outer side is straight and vertical, the inner side (next to the nose) slants so the lens is narrower at the bottom.
// SMART_TAPER is how far the bottom of the inner side moves outward (picture pixels, 0 = vertical). SMART_TOP_ARCH and SMART_BOTTOM_ARCH bow the top and bottom edges outward (0 = flat).
// SMART_TOP_R and SMART_BOTTOM_R are the corner roundness. SMART_BRIDGE_THICK is how thick the bar between the lenses is, and SMART_BRIDGE_SAG is how far its underside droops in the middle (negative arches it up).
// BRIDGE_TOP_SHIFT moves the top of the bar against the top of the lens (negative = higher). GOO_BLUR and GOO_SHARP smooth the joins of the frame and the bridge (GOO_BLUR 0 switches the smoothing off, a bigger number gives rounder joins).
const SHD_SMART_TAPER = 55;
const SHD_SMART_TOP_ARCH = 16;
const SHD_SMART_BOTTOM_ARCH = 16;
const SHD_SMART_TOP_R = 50;
const SHD_SMART_BOTTOM_R = 70;
const SHD_SMART_BRIDGE_THICK = 54;
const SHD_SMART_BRIDGE_SAG = 10;
const SHD_BRIDGE_TOP_SHIFT = -4;
const SHD_GOO_BLUR = 9;
const SHD_GOO_SHARP = 12;

// SUNGLASSES (Patch E6): a second glasses style. Solid black lenses, thick black frame, wide lenses with small top corners and big round lower corners. No display glow.
// SUN_LENS_W and SUN_LENS_H are the lens size in picture pixels: a flat top with rounded corners, sides that curve in toward a rounded V at the bottom. SUN_TOP_R is the top corner roundness.
// SUN_SIDE_START is how far down the sides stay straight before they curve in (0 to 1 of the lens height). SUN_BOTTOM_FLAT is half the width of the rounded bottom (smaller = a sharper V).
// SUN_FRAME is the frame thickness. SUN_CENTER is the distance of each lens centre from the middle (the two rims join when the gap between lenses is smaller than the frame).
// SUN_LENS_OPACITY is how black the lenses are (1 = fully solid).
const SHD_SUN_LENS_W = 440;
const SHD_SUN_LENS_H = 350;
const SHD_SUN_TOP_R = 70;
const SHD_SUN_SIDE_START = 0.28;
const SHD_SUN_BOTTOM_FLAT = 90;
const SHD_SUN_FRAME = 44;
const SHD_SUN_CENTER = 270;
// SUN_TOP_ARCH is how far the top edge of each lens and frame bulges upward in the middle (picture pixels, 0 = flat).
// SUN_BRIDGE_THICK is how thick the bar between the lenses is. SUN_BRIDGE_SAG is how far its underside droops in the middle (picture pixels, negative arches it up).
const SHD_SUN_TOP_ARCH = 16;
const SHD_SUN_BRIDGE_THICK = 60;
const SHD_SUN_BRIDGE_SAG = 10;
const SHD_SUN_LENS_OPACITY = 1;

const shParent = window.orbiFacialFeaturesGroup;
if (!shParent) {
    console.warn('[Orbi] extras: the glasses need the face, they are not available.');
} else {
    const shW = 1080;
    const shH = 460;
    const shLensW = 460;
    const shLensH = 360;
    const shCx = shW / 2;
    const shCy = shH / 2;
    const shLensX = [shCx - 270, shCx + 270];

    // Draws a closed outline with rounded corners. pts are the corner points clockwise, radii are the corner radii, and bows say how far each edge bulges outward at its middle
    // (edge i runs from corner i to the next corner). A bow of 0 is a straight edge.
    function shRoundedOutline(g, pts, radii, bows) {
        const n = pts.length;
        const tin = [];
        const tout = [];
        const rr = [];
        for (let i = 0; i < n; i += 1) {
            const p = pts[i];
            const a = pts[(i + n - 1) % n];
            const b = pts[(i + 1) % n];
            let v1x = a[0] - p[0];
            let v1y = a[1] - p[1];
            let v2x = b[0] - p[0];
            let v2y = b[1] - p[1];
            const l1 = Math.hypot(v1x, v1y);
            const l2 = Math.hypot(v2x, v2y);
            v1x /= l1;
            v1y /= l1;
            v2x /= l2;
            v2y /= l2;
            const cosA = Math.max(-1, Math.min(1, v1x * v2x + v1y * v2y));
            const tanHalf = Math.tan(Math.acos(cosA) / 2);
            let r = Math.max(0, radii[i]);
            let d = tanHalf > 0.0001 ? r / tanHalf : 0;
            const dMax = Math.min(l1, l2) * 0.5;
            if (d > dMax) {
                d = dMax;
                r = d * tanHalf;
            }
            tin.push([p[0] + v1x * d, p[1] + v1y * d]);
            tout.push([p[0] + v2x * d, p[1] + v2y * d]);
            rr.push(r);
        }
        g.beginPath();
        g.moveTo(tout[0][0], tout[0][1]);
        for (let k = 1; k <= n; k += 1) {
            const j = k - 1;
            const i = k % n;
            const from = tout[j];
            const to = tin[i];
            const bow = bows[j] || 0;
            if (bow !== 0) {
                const ex = to[0] - from[0];
                const ey = to[1] - from[1];
                const el = Math.hypot(ex, ey) || 1;
                g.quadraticCurveTo((from[0] + to[0]) / 2 + (ey / el) * bow * 2, (from[1] + to[1]) / 2 - (ex / el) * bow * 2, to[0], to[1]);
            } else {
                g.lineTo(to[0], to[1]);
            }
            g.arcTo(pts[i][0], pts[i][1], tout[i][0], tout[i][1], rr[i]);
        }
        g.closePath();
    }
    // One smart lens outline. cx is the lens centre, grow makes it bigger (or smaller when negative) all round, radiusAdd changes the corner roundness.
    // The side of the lens facing the middle (the nose side) slants, the outer side stays vertical.
    function shSmartPath(g, cx, grow, radiusAdd) {
        const s = (cx < shCx) ? 1 : -1;
        const w = shLensW + grow;
        const h = shLensH + grow;
        const top = shCy - h / 2;
        const bottom = shCy + h / 2;
        const outerX = cx - s * w / 2;
        const innerTopX = cx + s * w / 2;
        const innerBottomX = cx + s * (w / 2 - SHD_SMART_TAPER);
        const rTop = SHD_SMART_TOP_R + radiusAdd;
        const rBottom = SHD_SMART_BOTTOM_R + radiusAdd;
        const leftTop = (s > 0) ? outerX : innerTopX;
        const rightTop = (s > 0) ? innerTopX : outerX;
        const rightBottom = (s > 0) ? innerBottomX : outerX;
        const leftBottom = (s > 0) ? outerX : innerBottomX;
        shRoundedOutline(g, [[leftTop, top], [rightTop, top], [rightBottom, bottom], [leftBottom, bottom]], [rTop, rTop, rBottom, rBottom], [SHD_SMART_TOP_ARCH, 0, SHD_SMART_BOTTOM_ARCH, 0]);
    }
    // The bridge: one bar across the top that reaches into both rims. xl and xr are the inner top edges of the two lenses. It is drawn with the rims and then smoothed (shGoo).
    function shBridge(g, xl, xr, lensTop, thick, sag) {
        const x0 = xl - 14;
        const x1 = xr + 14;
        const yT = lensTop + SHD_BRIDGE_TOP_SHIFT;
        const yB = yT + thick;
        g.beginPath();
        g.moveTo(x0, yT);
        g.lineTo(x1, yT);
        g.lineTo(x1, yB);
        g.quadraticCurveTo((x0 + x1) / 2, yB + sag * 2, x0, yB);
        g.closePath();
        g.fill();
    }
    // Smooths the frame: the drawing is blurred and then the edge is sharpened again, so the places where the bridge meets the rims fill in with soft curves.
    // If the browser cannot do it, the frame is used as drawn.
    function shGoo(source) {
        if (!(SHD_GOO_BLUR > 0)) return source;
        const out = shMakeCanvas();
        const og = out.g;
        if (!('filter' in og)) return source;
        try {
            og.filter = 'blur(' + SHD_GOO_BLUR + 'px)';
            og.drawImage(source, 0, 0);
            og.filter = 'none';
            const img = og.getImageData(0, 0, shW, shH);
            const d = img.data;
            for (let i = 0; i < d.length; i += 4) {
                const a = d[i + 3];
                d[i] = 11;
                d[i + 1] = 11;
                d[i + 2] = 14;
                d[i + 3] = Math.max(0, Math.min(255, (a - 128) * SHD_GOO_SHARP + 128));
            }
            og.putImageData(img, 0, 0);
            return out.canvas;
        } catch (e) {
            console.warn('[Orbi] glasses: the smoothing was skipped:', e);
            return source;
        }
    }
    function shMakeCanvas() {
        const c = document.createElement('canvas');
        c.width = shW;
        c.height = shH;
        const g = c.getContext('2d');
        g.lineJoin = 'round';
        g.lineCap = 'round';
        return { canvas: c, g: g };
    }
    function shMakeMaterial(canvas) {
        const t = new THREE.CanvasTexture(canvas);
        t.colorSpace = THREE.SRGBColorSpace;
        return new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: 1, depthTest: false, depthWrite: false });
    }

    // Layer 1: the black lenses with a faint glint.
    const shLensLayer = shMakeCanvas();
    shLensX.forEach((cx) => {
        const g = shLensLayer.g;
        shSmartPath(g, cx, 0, 0);
        g.fillStyle = '#05060a';
        g.fill();
        g.save();
        shSmartPath(g, cx, 0, 0);
        g.clip();
        g.fillStyle = 'rgba(235, 240, 250, 0.10)';
        g.beginPath();
        g.moveTo(cx - 170, shCy - shLensH / 2);
        g.lineTo(cx - 90, shCy - shLensH / 2);
        g.lineTo(cx - 210, shCy + shLensH / 2);
        g.lineTo(cx - 290, shCy + shLensH / 2);
        g.closePath();
        g.fill();
        g.restore();
    });

    // Layer 2: the cold-blue display light around the inside edge of each lens.
    const shGlowLayer = shMakeCanvas();
    shLensX.forEach((cx) => {
        const g = shGlowLayer.g;
        g.save();
        shSmartPath(g, cx, 0, 0);
        g.clip();
        g.shadowColor = 'rgba(' + SHD_GLOW_RGB + ', 1)';
        g.shadowBlur = 26;
        g.strokeStyle = 'rgba(' + SHD_GLOW_RGB + ', 0.85)';
        g.lineWidth = 12;
        shSmartPath(g, cx, -14, -6);
        g.stroke();
        g.restore();
    });

    // Layer 3: the thick black frame with the bridge bar (rims and bar are smoothed together), then the short arms and a faint edge light so the black frame reads against the black lenses.
    const shFrameLayer = shMakeCanvas();
    {
        const g = shFrameLayer.g;
        const body = shMakeCanvas();
        const b = body.g;
        b.fillStyle = '#0b0b0e';
        b.strokeStyle = '#0b0b0e';
        b.lineWidth = SHD_FRAME_WIDTH;
        shLensX.forEach((cx) => {
            shSmartPath(b, cx, 4, 0);
            b.stroke();
        });
        const gapLeft = shLensX[0] + shLensW / 2;
        const gapRight = shLensX[1] - shLensW / 2;
        const lensTop = shCy - shLensH / 2;
        shBridge(b, gapLeft, gapRight, lensTop, SHD_SMART_BRIDGE_THICK, SHD_SMART_BRIDGE_SAG);
        g.drawImage(shGoo(body.canvas), 0, 0);
        g.strokeStyle = '#0b0b0e';
        g.lineWidth = SHD_FRAME_WIDTH + 2;
        g.beginPath();
        g.moveTo(shLensX[0] - shLensW / 2, shCy - 110);
        g.lineTo(8, shCy - 122);
        g.moveTo(shLensX[1] + shLensW / 2, shCy - 110);
        g.lineTo(shW - 8, shCy - 122);
        g.stroke();
        // The faint edge light is left out around the bridge so there is no seam line across it.
        const bandHalf = (gapRight - gapLeft) / 2 + 30;
        g.save();
        g.beginPath();
        g.rect(0, 0, shW, shH);
        g.rect(shCx - bandHalf, 0, bandHalf * 2, lensTop + SHD_SMART_BRIDGE_THICK + 40);
        g.clip('evenodd');
        g.strokeStyle = 'rgba(255, 255, 255, 0.14)';
        g.lineWidth = 3;
        shLensX.forEach((cx) => {
            shSmartPath(g, cx, SHD_FRAME_WIDTH + 4, SHD_FRAME_WIDTH / 2);
            g.stroke();
        });
        g.restore();
    }

    const shLensMat = shMakeMaterial(shLensLayer.canvas);
    const shGlowMat = shMakeMaterial(shGlowLayer.canvas);
    const shFrameMat = shMakeMaterial(shFrameLayer.canvas);
    const shGeometry = new THREE.PlaneGeometry(shW / 120, shH / 120);
    const shGroup = new THREE.Group();
    [[shLensMat, 11], [shGlowMat, 11.1], [shFrameMat, 11.2]].forEach((pair) => {
        const mesh = new THREE.Mesh(shGeometry, pair[0]);
        mesh.renderOrder = pair[1];
        mesh.frustumCulled = false;
        shGroup.add(mesh);
    });
    shGroup.visible = false;
    shParent.add(shGroup);

    // Sunglasses (Patch E6c): arched top, rounded corners, sides tapering to a rounded V. The two rims and the bridge are one joined frame.
    const sunLensX = [shCx - SHD_SUN_CENTER, shCx + SHD_SUN_CENTER];
    const sunTop = shCy - SHD_SUN_LENS_H / 2;
    function shSunPath(g, cx, cy, w, h, rt, flat) {
        const l = cx - w / 2;
        const r = cx + w / 2;
        const t = cy - h / 2;
        const b = cy + h / 2;
        const y1 = t + h * SHD_SUN_SIDE_START;
        const y2 = y1 + (b - y1) * 0.75;
        g.beginPath();
        g.moveTo(l + rt, t);
        g.quadraticCurveTo(cx, t - SHD_SUN_TOP_ARCH * 2, r - rt, t);
        g.arcTo(r, t, r, t + rt, rt);
        g.lineTo(r, y1);
        g.bezierCurveTo(r, y2, cx + flat, b, cx, b);
        g.bezierCurveTo(cx - flat, b, l, y2, l, y1);
        g.lineTo(l, t + rt);
        g.arcTo(l, t, l + rt, t, rt);
        g.closePath();
    }
    const sunLensLayer = shMakeCanvas();
    sunLensX.forEach((cx) => {
        const g = sunLensLayer.g;
        shSunPath(g, cx, shCy, SHD_SUN_LENS_W, SHD_SUN_LENS_H, SHD_SUN_TOP_R, SHD_SUN_BOTTOM_FLAT);
        g.fillStyle = '#05060a';
        g.fill();
        g.save();
        shSunPath(g, cx, shCy, SHD_SUN_LENS_W, SHD_SUN_LENS_H, SHD_SUN_TOP_R, SHD_SUN_BOTTOM_FLAT);
        g.clip();
        g.fillStyle = 'rgba(235, 240, 250, 0.08)';
        g.beginPath();
        g.moveTo(cx - 150, sunTop);
        g.lineTo(cx - 70, sunTop);
        g.lineTo(cx - 190, sunTop + SHD_SUN_LENS_H);
        g.lineTo(cx - 270, sunTop + SHD_SUN_LENS_H);
        g.closePath();
        g.fill();
        g.restore();
    });
    const sunFrameLayer = shMakeCanvas();
    {
        const g = sunFrameLayer.g;
        const sunBody = shMakeCanvas();
        const bd = sunBody.g;
        bd.fillStyle = '#0b0b0e';
        bd.strokeStyle = '#0b0b0e';
        bd.lineWidth = SHD_SUN_FRAME;
        sunLensX.forEach((cx) => {
            shSunPath(bd, cx, shCy, SHD_SUN_LENS_W + 6, SHD_SUN_LENS_H + 6, SHD_SUN_TOP_R, SHD_SUN_BOTTOM_FLAT);
            bd.stroke();
        });
        // The bridge is one bar across the top that reaches into both rims. The drawing is smoothed so the joins become soft curves, with open space under the bar.
        const sunGapL = sunLensX[0] + SHD_SUN_LENS_W / 2;
        const sunGapR = sunLensX[1] - SHD_SUN_LENS_W / 2;
        shBridge(bd, sunGapL, sunGapR, sunTop, SHD_SUN_BRIDGE_THICK, SHD_SUN_BRIDGE_SAG);
        const wide = (sunGapR - sunGapL) / 2 + 44;
        g.drawImage(shGoo(sunBody.canvas), 0, 0);
        g.fillStyle = '#0b0b0e';
        g.strokeStyle = '#0b0b0e';
        g.lineWidth = 36;
        g.beginPath();
        g.moveTo(sunLensX[0] - SHD_SUN_LENS_W / 2, sunTop + 34);
        g.lineTo(12, sunTop + 22);
        g.moveTo(sunLensX[1] + SHD_SUN_LENS_W / 2, sunTop + 34);
        g.lineTo(shW - 12, sunTop + 22);
        g.stroke();
        // The faint edge light, skipped in the middle so there is no seam line across the bridge.
        g.save();
        g.beginPath();
        g.rect(0, 0, shCx - wide, shH);
        g.rect(shCx + wide, 0, shW, shH);
        g.clip();
        g.strokeStyle = 'rgba(255, 255, 255, 0.14)';
        g.lineWidth = 3;
        sunLensX.forEach((cx) => {
            shSunPath(g, cx, shCy, SHD_SUN_LENS_W + SHD_SUN_FRAME + 6, SHD_SUN_LENS_H + SHD_SUN_FRAME + 6, SHD_SUN_TOP_R + SHD_SUN_FRAME / 2, SHD_SUN_BOTTOM_FLAT + SHD_SUN_FRAME / 4);
            g.stroke();
        });
        g.restore();
    }
    const sunLensMat = shMakeMaterial(sunLensLayer.canvas);
    const sunFrameMat = shMakeMaterial(sunFrameLayer.canvas);
    sunLensMat.opacity = SHD_SUN_LENS_OPACITY;
    const shSunGroup = new THREE.Group();
    [[sunLensMat, 11], [sunFrameMat, 11.2]].forEach((pair) => {
        const mesh = new THREE.Mesh(shGeometry, pair[0]);
        mesh.renderOrder = pair[1];
        mesh.frustumCulled = false;
        shSunGroup.add(mesh);
    });
    shSunGroup.visible = false;
    shParent.add(shSunGroup);

    let shState = 'off';
    let shStyle = 'smart';
    let shOffset = SHD_RISE;
    let shVel = 0;
    let shRot = 0;
    let shDark = 0;
    let shTimer = 0;
    let shLast = performance.now();

    function shSet(state, seconds, style) {
        if (style === 'smart' || style === 'sun') shStyle = style;
        shState = state;
        clearTimeout(shTimer);
        if (state === 'off') return;
        const s = (seconds === undefined) ? SHD_SHOW_SECONDS : Number(seconds);
        if (s > 0) shTimer = setTimeout(shOff, s * 1000);
    }
    function shOn(seconds, style) { shSet('on', seconds, style); }
    function shPeek(seconds, style) { shSet('peek', seconds, style); }
    function shOff() { shSet('off'); }
    function shSetStyle(style) {
        if (style === 'smart' || style === 'sun') shStyle = style;
        return shStyle;
    }
    function shToggleStyle() {
        shSetStyle(shStyle === 'smart' ? 'sun' : 'smart');
        console.log('[Orbi] glasses style: ' + shStyle);
    }

    // How much the glasses cover the eyes right now, from 0 (off, or slid far down for the peek) to 1 (on the eyes). main.js uses it to keep the brows up and stop blinks, the brain uses it to pick fitting faces.
    function shCover() {
        return Math.max(0, Math.min(1, 1 - Math.abs(shOffset) / SHD_COVER_RANGE));
    }
    function shTick(now) {
        requestAnimationFrame(shTick);
        const dt = Math.min(0.05, (now - shLast) / 1000);
        shLast = now;
        const goal = shState === 'off' ? SHD_RISE : (shState === 'peek' ? -SHD_PEEK_DROP : 0);
        shVel += ((goal - shOffset) * SHD_STIFFNESS - shVel * SHD_DAMPING) * dt;
        shOffset += shVel * dt;
        const rotGoal = shState === 'peek' ? SHD_PEEK_TILT : 0;
        shRot += (rotGoal - shRot) * (1 - Math.exp(-dt * 6));
        if (shState === 'off' && shOffset > SHD_RISE - 0.05) {
            shOffset = SHD_RISE;
            shVel = 0;
            shDark = 0;
            shGroup.visible = false;
            shSunGroup.visible = false;
            return;
        }
        const darkGoal = shState === 'on' ? 1 : (shState === 'peek' ? SHD_PEEK_DARK : 0);
        if (darkGoal > shDark) shDark = Math.min(darkGoal, shDark + dt / SHD_DARKEN_SECONDS);
        else shDark = Math.max(darkGoal, shDark - dt / 0.6);
        shLensMat.opacity = SHD_CLEAR_TINT + (0.97 - SHD_CLEAR_TINT) * shDark;
        shGlowMat.opacity = SHD_GLOW * shDark;
        const shActive = (shStyle === 'sun') ? shSunGroup : shGroup;
        shGroup.visible = shActive === shGroup;
        shSunGroup.visible = shActive === shSunGroup;
        shActive.position.set(0, SHD_EYE_Y - SHD_LOWER + shOffset, 1.9);
        shActive.scale.setScalar(SHD_SCALE);
        shActive.rotation.z = shRot;
    }
    requestAnimationFrame(shTick);

    window.addEventListener('keydown', (event) => {
        if (event.key !== 'x' && event.key !== 'X') return;
        if (event.shiftKey) {
            shToggleStyle();
            return;
        }
        if (shState === 'off') shOn(0);
        else if (shState === 'on') shPeek(0);
        else shOff();
    });

    window.orbiShades = Object.freeze({
        on: shOn,
        peek: shPeek,
        off: shOff,
        state: () => shState,
        style: (name) => shSetStyle(name),
        toggleStyle: shToggleStyle,
        cover: shCover,
        browLift: () => shCover() * SHD_BROW_LIFT
    });
    console.log('[Orbi] smart glasses ready. Press X to cycle off, on, peek. Shift+X switches the style (smart or sun), or try orbiShades.on(4, "sun").');
}
