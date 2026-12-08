import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ScreenMotionController } from './orbi-screen-motion.js';
import { EyeExpressionController } from './orbi-eye-expression.js';

// Keyboard guard (Patch K1): the test keys only react to a plain key press. A press with Ctrl, Alt or Cmd held (Ctrl+C, Ctrl+S, Ctrl+0 page zoom, Ctrl+1 to 9 tab switching)
// and a key that is held down and repeating are stopped here, before any other key handler on the page sees them. The browser still does its own shortcut.
// AltGr (used to type [ and ] on some keyboards) is let through. Set KEYS_IGNORE_REPEAT to false to let a held key repeat again.
const KEYS_IGNORE_REPEAT = true;
window.addEventListener('keydown', (event) => {
    if (event.getModifierState && event.getModifierState('AltGraph')) return;
    if (event.ctrlKey || event.altKey || event.metaKey || (KEYS_IGNORE_REPEAT && event.repeat)) event.stopImmediatePropagation();
}, true);

// ==========================================
// Ã¢Å¡â„¢Ã¯Â¸Â CONFIGURATION
const SNAPPINESS = 15; 
const RETURN_SPEED = 3;

// ORBI FACE SIZE - 1.06 means 6% larger facial features. Adjust as needed.
const ORBI_FACE_SCALE = 1.2;

    
// ==========================================================
// HAPPY CHEEK TUNING
// Change these values and reload with Ctrl+F5.
//
// Position:
//   X controls how far the cover sits toward the outer eye.
//   Y controls the vertical position. More negative = lower.
//   GAP is a convenient visual reference for the brow-to-cheek
//   spacing. The actual position is controlled directly by Y.
//
// Shape:
//   WIDTH and HEIGHT create the slanting oval.
//   ANGLE is mirrored automatically for the left and right eyes.
//
// Blending:
//   COLOR should match the face skin.
//   OPACITY controls how strongly the cover masks the eye.
//   1.0 = solid cover; lower values blend with the eye underneath.
// ==========================================================
const HAPPY_CHEEK_X = 0.81;
const HAPPY_CHEEK_Y = -1.43;
const HAPPY_CHEEK_Z = 0.18;

const HAPPY_CHEEK_GAP = 2.85; // reference value for brow-to-cheek spacing

const HAPPY_CHEEK_RADIUS = 0.62;
const HAPPY_CHEEK_WIDTH = 1.81;
const HAPPY_CHEEK_HEIGHT = 1.18;
const HAPPY_CHEEK_ANGLE = 0.76;

const HAPPY_CHEEK_COLOR = 0xFFD700;
const HAPPY_CHEEK_OPACITY = 1.0;

// Smooth blink timings copied from the tested Blink Lab.
const BLINK_CLOSE_MS = 70;
const BLINK_CLOSED_HOLD_MS = 40;
const BLINK_OPEN_MS = 340;

// Independent blink motion curves. Supported: linear, smoothstep, smootherstep,
// ease-in-cubic, ease-out-cubic, ease-in-out-cubic.
const BLINK_CLOSE_EASING = 'smootherstep';
const BLINK_OPEN_EASING = 'smootherstep';
const BLINK_UPPER_FINISH_AT = 0.86;

// Eyebrow movement tuning.
const BLINK_BROW_BASE_Y = 1.25;
const BLINK_BROW_DROP_DISTANCE = 2.09;
const BLINK_BROW_FOLLOW = 1.0;
const BLINK_BROW_ROTATION_RELAX = 1.0;

// Independent left/right expression response.
const EYE_EXPRESSION_SMOOTHNESS = 10;

// Yawn / Waking up (key 0). Timed sequence: starts at the Sleepy face, ends on Neutral.
const YAWN_SETTLE_MS = 1400;
const YAWN_ARCS_MS = 500;
const YAWN_OPEN_MS = 2200;
const YAWN_CLOSE_MS = 1300;
const YAWN_PEAK_GLOW = 0.85;
const YAWN_MOUTH_SMOOTHNESS = 1.8;
const YAWN_MOUTH_LENGTH = 2.1;
const YAWN_MOUTH_TOP_HALF_WIDTH = 0.27;
const YAWN_MOUTH_BOTTOM_HALF_WIDTH = 0.4;
const YAWN_MOUTH_BEND = 0.8;
const YAWN_MOUTH_X = 0.12;
const YAWN_MOUTH_Y = -0.5;
const YAWN_PEAK_MS = 3200;
const YAWN_AWAKE_GLOW = 0.92;
const SEQUENCE_JITTER = 0.16;
let pupilScaleSpeed = 10;
const seqEye = { left: {}, right: {} };

// Numbers that describe the eye for a face. They all ease, so one face morphs into the next with no swap.
function morphFields(t) {
    const big = t.happyEyes ? 1 : 0;
    return {
        bigEye: big,
        cheek: (big && !t.noSparkles) ? 1 : 0,
        dots: (big && !t.noSparkles && !t.starSparkles) ? 1 : 0,
        stars: (big && t.starSparkles) ? 1 : 0,
        hilite: t.showHighlights ? 1 : 0,
        lowerClosure: t.lowerClosure || 0,
        upperCurve: t.upperCurve || 0,
        lowerCurve: t.lowerCurve || 0,
        bulge: t.bulge || 0,
        lens: t.lens || 0
    };
}

// Builds the eye targets for the current face, then applies the temporary overrides a sequence has set.
function composeEyeTargets() {
    const eyeStyle = currentTarget.happyEyes ? 'happy' : 'normal';
    const leftBase = { lidClosure: 0, browY: currentTarget.browY, browRotation: -currentTarget.browRot, pupilX: 0, pupilY: currentTarget.pupilY, ...morphFields(currentTarget), eyeStyle };
    const rightBase = { lidClosure: 0, browY: currentTarget.browY, browRotation: currentTarget.browRot, pupilX: 0, pupilY: currentTarget.pupilY, ...morphFields(currentTarget), eyeStyle };
    return {
        left: { ...leftBase, ...(currentTarget.left || {}), ...seqEye.left },
        right: { ...rightBase, ...(currentTarget.right || {}), ...seqEye.right }
    };
}

// Sequence helper: overrides eye values (lidClosure, pupilX, pupilY, browY, browRotation) on top of the current face.
// side is 'both', 'left' or 'right'. Changing the face clears every override.
function setSeqEyes(patch, side = 'both') {
    if (side !== 'right') Object.assign(seqEye.left, patch);
    if (side !== 'left') Object.assign(seqEye.right, patch);
    eyeExpressionController.setEyeTargets(composeEyeTargets());
}

// Sequence helper: pupil size (1 = normal, about 1.3 = wide). speed is how fast it eases, lower is slower.
function setPupilSize(scale, speed) {
    pupilScaleTarget = scale;
    pupilScaleSpeed = speed || 10;
}

// Sequence helper: one quick natural blink on any face, ignoring the no-blink rules of the auto blink.
function sequenceBlink() {
    if (blinkPhase !== 'open') return;
    blinkPhase = 'closing';
    blinkDirection = 'closing';
    blinkPhaseStartedAt = Date.now();
}
let sequenceToken = 0;
let sequenceInternal = false;
let sequenceRunning = false;
let sequenceMotionOn = false;
let headYawTarget = 0;
let headYawCurrent = 0;
let headYawBase = null;
// Every pause in every sequence is multiplied by this. 1 = original speed, 1.5 = 50 percent slower.
const SEQUENCE_SLOWDOWN = 1.5;
// true = the whole face lifts a little during yawns (uses the screen motion system only while a sequence plays).
const SEQUENCE_SCREEN_MOTION = true;
const SEQUENCE_YAWN_LIFT = 0.22;
// Face turn: at headYaw +1 the eyes shift right and the mouth shifts left; at -1 the reverse. Values are in face units.
const HEAD_YAW_EYE_SHIFT = 0;
const HEAD_YAW_MOUTH_SHIFT = 0;
const HEAD_YAW_SMOOTHNESS = 3;
const WAKE_YAWN_PEAK_MS = 3800;
// Tilt: at headYaw +1 the facial features rotate clockwise by HEAD_ROLL_MAX radians (0.17 is about 10 degrees). At -1 they tilt the other way.
const HEAD_ROLL_MAX = 0.17;
// Yawn second look: standing rounded rectangle mouth with a tongue.
const YAWN_RECT_WIDTH = 0.62;
const YAWN_RECT_HEIGHT = 1.8;
const YAWN_RECT_RADIUS = 0.29;
const YAWN_RECT_X = 0.1;
const YAWN_TONGUE_WIDTH = 0.44;
const YAWN_TONGUE_HEIGHT = 0.62;
const YAWN_TONGUE_RADIUS = 0.22;
const YAWN_TONGUE_INSET = 0.1;
const YAWN_TONGUE_BASE = new THREE.Color(0xD9A774);
// Crying tears: small drops scattered over the face that drift down and fade. Area is the half width and half height in face units.
const CRY_TEAR_COUNT = 14;
const CRY_TEAR_SIZE = 0.15;
const CRY_TEAR_COLOR = 0xA8D8FF;
const CRY_TEAR_OPACITY = 0.8;
const CRY_TEAR_FALL = 0.7;
const CRY_TEAR_LIFE_MIN = 2.4;
const CRY_TEAR_LIFE_MAX = 4.2;
const CRY_AREA_X = 5.0;
const CRY_AREA_Y = 3.4;
// Tears spread over this fraction of the visible screen, measured from the real window size.
const CRY_AREA_FILL = 0.96;
const CRY_QUIVER = 0.025;
let tearsTarget = 0;
let tearsCurrent = 0;
let yawnOpenTarget = 0;
let yawnOpenCurrent = 0;

// Runs steps one after another. Each step is an object with run and wait, where wait is the pause in ms after it runs.
// Any manual expression change cancels a running sequence.
function playSequence(steps) {
    sequenceToken += 1;
    const token = sequenceToken;
    sequenceRunning = true;
    let index = 0;
    const next = () => {
        if (token !== sequenceToken) return;
        if (index >= steps.length) {
            sequenceRunning = false;
            return;
        }
        const step = steps[index];
        index += 1;
        sequenceInternal = true;
        try {
            step.run();
        } finally {
            sequenceInternal = false;
        }
        setTimeout(next, step.wait * SEQUENCE_SLOWDOWN * (1 + (Math.random() - 0.5) * SEQUENCE_JITTER));
    };
    next();
}

// Tall rounded mouth, narrower at the top and wider at the bottom, bent along its length, with no pointed tip.
function createYawnMouthGeometry() {
    const N = 40;
    const step = YAWN_MOUTH_LENGTH / N;
    const beta = [];
    for (let i = 0; i <= N; i += 1) {
        beta.push(-Math.PI / 2 + YAWN_MOUTH_BEND * (0.5 - i / N));
    }
    const cx = [0];
    const cy = [0];
    for (let i = 0; i < N; i += 1) {
        const b = (beta[i] + beta[i + 1]) / 2;
        cx.push(cx[i] + Math.cos(b) * step);
        cy.push(cy[i] + Math.sin(b) * step);
    }
    const ox = cx[N / 2];
    const oy = cy[N / 2];
    const positions = new Float32Array((N + 1) * 2 * 3);
    for (let i = 0; i <= N; i += 1) {
        const u = i / N;
        const half = THREE.MathUtils.lerp(YAWN_MOUTH_TOP_HALF_WIDTH, YAWN_MOUTH_BOTTOM_HALF_WIDTH, u) * Math.pow(Math.max(0, Math.sin(Math.PI * u)), 0.55);
        const nx = -Math.sin(beta[i]);
        const ny = Math.cos(beta[i]);
        const px = cx[i] - ox;
        const py = cy[i] - oy;
        const o = i * 6;
        positions[o] = px + nx * half;
        positions[o + 1] = py + ny * half;
        positions[o + 2] = 0;
        positions[o + 3] = px - nx * half;
        positions[o + 4] = py - ny * half;
        positions[o + 5] = 0;
    }
    const indices = [];
    for (let i = 0; i < N; i += 1) {
        const a = i * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setIndex(indices);
    geometry.computeBoundingBox();
    return geometry;
}

// Pleading face tuning. Star positions are measured from the pupil centre.
const PLEADING_STAR_BIG_SIZE = 0.46;
const PLEADING_STAR_BIG_X = -0.34;
const PLEADING_STAR_BIG_Y = 0.28;
const PLEADING_STAR_SMALL_SIZE = 0.2;
const PLEADING_STAR_SMALL_X = 0.16;
const PLEADING_STAR_SMALL_Y = 0.66;
const PLEADING_STAR_PINCH = 0.05;
const PLEADING_MOUTH_WIDTH = 0.57;
const PLEADING_MOUTH_HEIGHT = 0.59;
const PLEADING_STAR_THIRD_SIZE = 0.17;
const PLEADING_STAR_THIRD_X = -0.02;
const PLEADING_STAR_THIRD_Y = -0.1;

// Blink rules. No blink may start for this long after any expression change, and the auto-blink timer restarts at every change.
// A face whose recipe has the noBlink flag never blinks, neither automatic nor Space.
const BLINK_LOCKOUT_AFTER_EXPRESSION_MS = 600;
let blinkLockUntil = 0;
let blinkResetPending = false;
// How long a face waits before its next blink, in ms. A recipe can set a blink delay range. Faces that do not last long may never blink.
function pickBlinkDelay() {
    const range = currentTarget.blinkDelay || [4000, 8000];
    return range[0] + Math.random() * (range[1] - range[0]);
}
// While the glasses cover the eyes (Patch G2) the face does not blink, and the brows stay up above the frame instead of dropping with the lids. The numbers come from orbi-extras.js.
function glassesCover() {
    return (window.orbiShades && window.orbiShades.cover) ? window.orbiShades.cover() : 0;
}
function glassesBrowLift() {
    return (window.orbiShades && window.orbiShades.browLift) ? window.orbiShades.browLift() : 0;
}
function blinkAllowed(now) {
    return !currentTarget.noBlink && !sequenceRunning && now >= blinkLockUntil && glassesCover() < 0.2;
}

// Brow slide: how far both brows move outward (away from each other), in face units. 0 = original spot.
// A recipe can override it with browX (both eyes) or browXLeft / browXRight (one eye).
const BROW_X_DEFAULT = 0.15;
const BROW_X_SMOOTHNESS = 8;

// Happy-style eyes (Happy, Surprised) do not blink. Set to true to bring the squash blink back.
const HAPPY_BLINK_ENABLED = false;
// Happy-style pupil size multiplier (1 = original size, 1.08 = 8% wider).
const HAPPY_PUPIL_WIDEN = 1.08;
// One eye for every face. The big pupil is this many times the normal pupil radius (0.65). The sclera grows by BIG_EYE_SCALE (1.42 / 1.3).
const BIG_PUPIL_SCALE = (0.96 * HAPPY_PUPIL_WIDEN) / 0.65;
const BIG_EYE_SCALE = 1.42 / 1.3;
// Big-eye faces (Happy, Surprised, Pleading): how far the brow lifts onto the bigger sclera, and how much it bends to follow the eye. Raise the curve for a rounder brow.
const BIG_EYE_BROW_LIFT = 0.32;
const BIG_EYE_BROW_CURVE = 1.78;
// While the Pleading sequence plays, the eyes ease at this speed instead of the normal EYE_EXPRESSION_SMOOTHNESS. Lower = slower and softer.
const PLEADING_SEQ_SMOOTHNESS = 3;
// Happy and Surprised black brow arcs. Radius 1.42 sat exactly on the eye edge. Bigger = further out and less overlap with the white. Stretch widens the arc sideways.
const HAPPY_BROW_RADIUS = 1.5;
const HAPPY_BROW_STRETCH = 1;
// The brow arc is radius SIDE_RADIUS at its ends (attached to the eye) and swells to HAPPY_BROW_RADIUS at the top. SPAN_EXTRA wraps the ends a little below the middle of the eye, in radians.
const HAPPY_BROW_SIDE_RADIUS = 1.46;
const HAPPY_BROW_SPAN_EXTRA = 0.1;
// Face-to-face transitions. A quick natural blink hides swaps the eye cannot ease, such as normal eyes to big-pupil eyes.
const TRANSITION_BLINK_ENABLED = false;
// Arrival dip: a face with arrivalDip in its recipe is reached with a fast blink while the whole face sinks this far (face units), then rises back as the eyes open slowly. Other faces never dip.
const ARRIVAL_DIP_DISTANCE = 0.4;
let arrivalDipOn = false;
// Arrival blink: how much the brows follow the closing lid while a dip face arrives. 0 = the brows stay where the last face left them, 1 = the old behaviour.
const ARRIVAL_BROW_FOLLOW = 0;
// How fast the brows switch between following the lid and staying put. Higher = quicker.
const ARRIVAL_BROW_HOLD_SPEED = 25;
let arrivalBrowHold = 0;
// Mouths change by shrinking to a dot while the next one grows from a dot. Higher speed = faster.
const MOUTH_MORPH_MIN = 0.001;
const MOUTH_GROW_SPEED = 14;
const MOUTH_SHRINK_SPEED = 22;
let pendingFace = null;
let transitionBlinkActive = false;
let pendingInternal = false;
let pendingAfter = null;
// Effects for the big-pupil faces, used by sequences: gaze, pupil swell, mouth pop and wobble, sparkle pulse.
const happyFx = { gazeTX: 0, gazeTY: 0, gazeX: 0, gazeY: 0, pupilT: 1, pupil: 1, popT: 0, pop: 0, wobT: 0, wob: 0, pulse: 0, pulsePhase: 0 };
// The Sleepy face yawns now and then on its own. The gap is random between these two times, in seconds.
const SLEEPY_YAWN_MIN_S = 25;
const SLEEPY_YAWN_MAX_S = 50;
// Surprised mouth: solid black circle (diameter in face units).
const SURPRISED_MOUTH_SIZE = 0.6;

// The subtle existing gaze-driven gradient parallax; character movement does not use this offset.
const GRADIENT_GAZE_PARALLAX_STRENGTH = 0.02;

// Screen movement is prepared but deliberately disabled until you choose to test it.
const SCREEN_MOTION_ENABLED = true;
const SCREEN_MOTION_SPEED = 2.8;
const SCREEN_MOTION_MARGIN = 0.35;
// ==========================================

// --- 1. Setup Scene & Orthographic Camera ---
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000000);

const viewSize = 10;
const aspect = window.innerWidth / window.innerHeight;
const camera = new THREE.OrthographicCamera(
    -viewSize * aspect / 2, viewSize * aspect / 2, 
    viewSize / 2, -viewSize / 2, 0.1, 100
);
camera.position.z = 10;

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(window.devicePixelRatio); 
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.NoToneMapping; 
document.body.appendChild(renderer.domElement);

// --- 2. Build the Face Rig ---
// This outer root moves the complete Orbi composition on the PC screen.
// Both the gradient plane and facial features remain descendants of this root.
const screenMotionRoot = new THREE.Group();
scene.add(screenMotionRoot);

const orbiGroup = new THREE.Group();
window.orbiScene = scene;
window.orbiGroup = orbiGroup;
screenMotionRoot.add(orbiGroup);

// --- 3. Generate the Smooth Gradient Face Texture ---
function createGlowTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 1024; 
    canvas.height = 1024;
    const ctx = canvas.getContext('2d');

    const gradient = ctx.createRadialGradient(512, 512, 50, 512, 512, 800);
    gradient.addColorStop(0, '#FFD700'); 
    gradient.addColorStop(0.4, '#FFA500'); 
    gradient.addColorStop(0.8, '#CC5500'); 
    gradient.addColorStop(1, '#331100');   

    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 1024, 1024);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
}

const faceGeometry = new THREE.PlaneGeometry(35, 35); 
const faceMaterial = new THREE.MeshBasicMaterial({ map: createGlowTexture() });
const faceBase = new THREE.Mesh(faceGeometry, faceMaterial);
faceBase.position.z = 0;
orbiGroup.add(faceBase);

// Facial features scale independently; the background plane and camera do not.
const facialFeaturesGroup = new THREE.Group();
window.orbiFacialFeaturesGroup = facialFeaturesGroup;
facialFeaturesGroup.scale.setScalar(ORBI_FACE_SCALE);
orbiGroup.add(facialFeaturesGroup);

// --- 4. Helper: Create Pill Shape & Smile ---
function createPillShape(width, height) {
    const shape = new THREE.Shape();
    const radius = height / 2; 
    const x = -width / 2;
    const y = -height / 2;
    
    shape.moveTo(x + radius, y);
    shape.lineTo(x + width - radius, y);
    shape.absarc(x + width - radius, y + radius, radius, -Math.PI / 2, Math.PI / 2, false);
    shape.lineTo(x + radius, y + height);
    shape.absarc(x + radius, y + radius, radius, Math.PI / 2, -Math.PI / 2, false);
    
    return new THREE.ShapeGeometry(shape);
}

// --- Natural eyebrow: thick in the middle, tapered rounded ends, slight upward arch ---
const BROW_LENGTH = 3.3;
const BROW_OUTER_END = 1.47; // outer tip stays fixed; changing BROW_LENGTH only moves the inner end
const BROW_MID_THICKNESS = 0.62;
const BROW_END_THICKNESS = 0.34;
const BROW_ARCH = 0.1;
const BROW_THICKNESS = 0.5; // plain rounded-rectangle brow thickness (was 0.35)

function createBrowGeometry() {
    const half = BROW_LENGTH / 2;
    const steps = 28;
    const capSteps = 12;
    const top = [];
    const bottom = [];
    for (let i = 0; i <= steps; i += 1) {
        const u = (i / steps) * 2 - 1;
        const w = 1 - u * u;
        const thickness = BROW_END_THICKNESS + (BROW_MID_THICKNESS - BROW_END_THICKNESS) * w;
        const centerY = BROW_ARCH * (w - 0.5);
        top.push(new THREE.Vector2(u * half, centerY + thickness / 2));
        bottom.push(new THREE.Vector2(u * half, centerY - thickness / 2));
    }
    const endRadius = BROW_END_THICKNESS / 2;
    const endY = BROW_ARCH * -0.5;
    const shape = new THREE.Shape();
    shape.moveTo(top[0].x, top[0].y);
    for (let i = 1; i <= steps; i += 1) shape.lineTo(top[i].x, top[i].y);
    for (let k = 1; k < capSteps; k += 1) {
        const a = Math.PI / 2 - (k / capSteps) * Math.PI;
        shape.lineTo(half + Math.cos(a) * endRadius, endY + Math.sin(a) * endRadius);
    }
    for (let i = steps; i >= 0; i -= 1) shape.lineTo(bottom[i].x, bottom[i].y);
    for (let k = 1; k < capSteps; k += 1) {
        const a = -Math.PI / 2 - (k / capSteps) * Math.PI;
        shape.lineTo(-half + Math.cos(a) * endRadius, endY + Math.sin(a) * endRadius);
    }
    return new THREE.ShapeGeometry(shape);
}
function createSmile(width, depth, thickness, material) {
    const group = new THREE.Group();
    const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(-width / 2, 0, 0),
        new THREE.Vector3(0, depth, 0),
        new THREE.Vector3(width / 2, 0, 0)
    );
    const geo = new THREE.TubeGeometry(curve, 32, thickness / 2, 8, false);
    const mesh = new THREE.Mesh(geo, material);
    mesh.renderOrder = 1;
    
    const capGeo = new THREE.SphereGeometry(thickness / 2, 16, 16);
    const cap1 = new THREE.Mesh(capGeo, material);
    cap1.position.set(-width / 2, 0, 0);
    cap1.renderOrder = 1;
    const cap2 = new THREE.Mesh(capGeo, material);
    cap2.position.set(width / 2, 0, 0);
    cap2.renderOrder = 1;
    
    group.add(mesh, cap1, cap2);
    return group;
}

// --- Upper eyelid mask: uses the original face gradient texture, not a new colour. ---
const upperLidMaterial = new THREE.MeshBasicMaterial({
    map: faceMaterial.map,
    side: THREE.DoubleSide,
    depthTest: false,
    depthWrite: false
});

function smootherstep01(value) {
    const t = THREE.MathUtils.clamp(value, 0, 1);
    return t * t * t * (t * (t * 6 - 15) + 10);
}

function applyBlinkEasing(value, curveName) {
    const t = THREE.MathUtils.clamp(value, 0, 1);
    switch (curveName) {
        case 'linear':
            return t;
        case 'smoothstep':
            return t * t * (3 - 2 * t);
        case 'smootherstep':
            return smootherstep01(t);
        case 'ease-in-cubic':
            return t * t * t;
        case 'ease-out-cubic':
            return 1 - Math.pow(1 - t, 3);
        case 'ease-in-out-cubic':
            return t < 0.5
                ? 4 * t * t * t
                : 1 - Math.pow(-2 * t + 2, 3) / 2;
        default:
            throw new Error(`Unsupported blink easing curve: ${curveName}`);
    }
}

function createUpperLidMask(eyeX, eyeY) {
    let radius = 1.3;
    const segments = 120;
    const positions = new Float32Array((segments + 1) * 2 * 3);
    const uvs = new Float32Array((segments + 1) * 2 * 2);
    const indices = [];

    for (let i = 0; i < segments; i += 1) {
        const a = i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        indices.push(a, b, c, b, d, c);
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geometry.setIndex(indices);

    const mesh = new THREE.Mesh(geometry, upperLidMaterial);
    mesh.position.z = 0.07;
    mesh.renderOrder = 3;
    mesh.frustumCulled = false;

    // Thick lid-edge line. Hidden unless an expression sets lidLine.
    const lidLineMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), navyMat);
    lidLineMesh.renderOrder = 3.5;
    lidLineMesh.frustumCulled = false;
    lidLineMesh.visible = false;
    mesh.add(lidLineMesh);
    let lidLineThickness = 0;

    function update(progress, direction = 'closing', expressionClosure = 0, tilt = 0, curve = 0, lowerProgress = 0, lowerCurve = 0, lens = 0) {
        // Match the tested upper-lid easing. At full closure the upper mask
        // covers the complete circular eye; no lower lid moves or is animated.
        const upperPhase = THREE.MathUtils.clamp(progress / BLINK_UPPER_FINISH_AT, 0, 1);
        // Closing and opening have independent curves. Defaults reproduce the current smooth motion.
        const blinkCoverage = direction === 'opening'
            ? 1 - applyBlinkEasing(1 - upperPhase, BLINK_OPEN_EASING)
            : applyBlinkEasing(upperPhase, BLINK_CLOSE_EASING);

        // Combine the shared blink with this eye's independent expression.
        // The lower eye boundary remains completely stationary.
        const upperProgress = Math.max(
            blinkCoverage,
            THREE.MathUtils.clamp(expressionClosure, 0, 1)
        );

        const seamY = THREE.MathUtils.lerp(radius + 0.09, -radius, upperProgress);
        const positionAttribute = geometry.getAttribute('position');
        const uvAttribute = geometry.getAttribute('uv');

        for (let i = 0; i <= segments; i += 1) {
            const reach = radius + LID_EDGE_OVERSHOOT;
            const x = -reach + (2 * reach * i) / segments;
            const top = Math.sqrt(Math.max(0, reach * reach - x * x));
            const bottom = -top;
            eyeApertureEdges(x, radius, upperProgress, lowerProgress, tilt, curve, lowerCurve, lens, apertureEdge);
            const boundary = apertureEdge.u;
            const offset = i * 6;

            positions[offset] = x;
            positions[offset + 1] = top;
            positions[offset + 2] = 0;
            positions[offset + 3] = x;
            positions[offset + 4] = boundary;
            positions[offset + 5] = 0;

            // The original gradient plane is 35 Ãƒâ€” 35. These UVs sample the
            // same texture coordinates after the facial-feature scale is applied.
            const u = 0.5 + (ORBI_FACE_SCALE * (eyeX + x)) / 35;
            const topV = 0.5 + (ORBI_FACE_SCALE * (eyeY + top)) / 35;
            const boundaryV = 0.5 + (ORBI_FACE_SCALE * (eyeY + boundary)) / 35;
            const uvOffset = i * 4;
            uvs[uvOffset] = u;
            uvs[uvOffset + 1] = topV;
            uvs[uvOffset + 2] = u;
            uvs[uvOffset + 3] = boundaryV;
        }

        positionAttribute.needsUpdate = true;
        uvAttribute.needsUpdate = true;
        geometry.computeBoundingSphere();

        const lineCenterY = seamY + lidLineThickness / 2;
        const lineChord = 2 * Math.sqrt(Math.max(0, radius * radius - lineCenterY * lineCenterY));
        if (lidLineThickness > 0.002 && lineChord > 0.05) {
            lidLineMesh.visible = true;
            lidLineMesh.position.set(0, lineCenterY, 0.01);
            lidLineMesh.scale.set(lineChord, lidLineThickness, 1);
        } else {
            lidLineMesh.visible = false;
        }
        return upperProgress;
    }

    update(0);
    return { mesh, update, setLineThickness: (v) => { lidLineThickness = v; }, setRadius: (v) => { radius = v; } };
}
// --- Lens eye (Patch U) ---
// The opening of the eye as one rounded convex lens. At lens 0 the lid edges are the old ones. At lens 1 both edges bow outward and the corners stay rounded.
// The open eye is exactly the circle, closing it makes a soft lens, and the lens always stays inside the circle so it never makes a new sharp corner.
// LENS_ROUND is how blunt the corners get as the eye closes, where 0 is a plain ellipse. LENS_WIDTH is how far the lens reaches toward the sides.
// LENS_LOWER_BLINK_SHARE is how much the lower lid joins a blink in lens mode.
const LENS_ROUND = 1.2;
const LENS_WIDTH = 0.95;
// Tip blend (Patch W1): while a face switches between a lens eye (every face except Unamused and the flat Curious eye) and a half-circle eye, the half-circle shape is squeezed in from the sides
// by the same share as the lens value, so both shapes always end at the same tips. Before this the half-circle kept the full width of the eye the moment the lens value left 1, which left a flat strip of opening
// and a thin white sliver at the eye tips. TIP_BLEND 1 is on, 0 gives nearly the old behaviour. The resting looks of every face are the same either way.
const LENS_TIP_BLEND = 1;
const LENS_LOWER_BLINK_SHARE = 0.05;
// Lid masks reach this far past the eye circle (face units) so no hairline of the white eye shows at the left and right tips. They use the face gradient, so the extra area is invisible.
const LID_EDGE_OVERSHOOT = 0.08;
const apertureEdge = { u: 0, l: 0 };
// Hairline guard (Patch H1): where the upper and the lower lid cover meet (the tips of the eye, a closed eye) they overlap a little instead of touching edge to edge,
// so no thin white line of the eye can show between them, and an opening thinner than about 4 pixels closes completely.
// SEAM_OVERLAP is how far each cover reaches past the meeting line (face units, 0 switches the guard off). SEAM_FADE is how wide an opening must be before the overlap is gone (bigger hides thicker slivers but also shaves the eye tips a little more).
const LID_SEAM_OVERLAP = 0.03;
const LID_SEAM_FADE = 0.14;
// Finds the upper edge (out.u) and the lower edge (out.l) of the eye opening at column x. pu and pl are how far the upper and lower lids have closed, 0 to 1.
function eyeApertureEdges(x, radius, pu, pl, tilt, cu, cl, lens, out) {
    const s = x / radius;
    const halfHeight = Math.sqrt(Math.max(0, radius * radius - x * x));
    const top = halfHeight;
    const bottom = -halfHeight;
    const k5 = THREE.MathUtils.clamp(pu * 5, 0, 1);
    let yU = THREE.MathUtils.lerp(radius + 0.09, -radius, pu) + (0.06 - cu) * s * s + tilt * k5 * x;
    let yL = THREE.MathUtils.lerp(-radius - 0.09, radius, pl) + cl * s * s;
    if (lens > 0.0001) {
        const U = THREE.MathUtils.lerp(radius, -radius, pu);
        const L = THREE.MathUtils.lerp(-radius, radius, pl);
        const b = Math.max(0, (U - L) / 2);
        const c = (U + L) / 2;
        const bn = b / radius;
        const a = Math.sqrt(Math.max(0.0001, radius * radius - c * c)) * LENS_WIDTH;
        const sa = Math.abs(x) / a;
        let g = 0;
        let bow = 0;
        if (sa < 1) {
            const p = 2 + LENS_ROUND * (1 - bn) * (1 - bn) * (1 - bn);
            g = Math.pow(1 - Math.pow(sa, p), 1 / p);
            bow = 1 - sa * sa;
        }
        const lensU = c + b * g + (cu * bow + tilt * k5 * x * g) * bn;
        const lensL = c - b * g - cl * bow * bn;
        const reachNow = THREE.MathUtils.lerp(radius, a, lens * LENS_TIP_BLEND);
        const xd = x * radius / Math.max(0.05, reachNow);
        const sd = xd / radius;
        const hd = Math.sqrt(Math.max(0, radius * radius - xd * xd));
        let dU = THREE.MathUtils.lerp(radius + 0.09, -radius, pu) + (0.06 - cu) * sd * sd + tilt * k5 * xd;
        let dL = THREE.MathUtils.lerp(-radius - 0.09, radius, pl) + cl * sd * sd;
        dU = THREE.MathUtils.clamp(dU, -hd, hd);
        dL = THREE.MathUtils.clamp(dL, -hd, hd);
        if (dU < dL) {
            const dm = (dU + dL) / 2;
            dU = dm;
            dL = dm;
        }
        yU = THREE.MathUtils.lerp(dU, lensU, lens);
        yL = THREE.MathUtils.lerp(dL, lensL, lens);
    }
    yU = THREE.MathUtils.clamp(yU, bottom, top);
    yL = THREE.MathUtils.clamp(yL, bottom, top);
    if (yU < yL) {
        const mid = (yU + yL) / 2;
        yU = mid;
        yL = mid;
    }
    const seam = LID_SEAM_OVERLAP * THREE.MathUtils.clamp(1 - (yU - yL) / LID_SEAM_FADE, 0, 1);
    out.u = yU - seam;
    out.l = yL + seam;
}


// --- Lower eyelid mask: the same face-gradient colour as the upper lid, rising from the bottom of the eye. It has its own closure and its own curve. ---
// Curve above zero bows the lid edge away from the eye centre (the lens look), below zero bows it toward the centre.
// A blink lifts the lower lid by this share of the blink, so the eye shuts a little above the old closed line.
const LOWER_LID_BLINK_SHARE = 0.15;
function createLowerLidMask(eyeX, eyeY) {
    let radius = 1.3;
    const segments = 120;
    const positions = new Float32Array((segments + 1) * 2 * 3);
    const uvs = new Float32Array((segments + 1) * 2 * 2);
    const indices = [];
    for (let i = 0; i < segments; i += 1) {
        const a = i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        indices.push(a, b, c, b, d, c);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geometry.setIndex(indices);

    const mesh = new THREE.Mesh(geometry, upperLidMaterial);
    mesh.position.z = 0.07;
    mesh.renderOrder = 3;
    mesh.frustumCulled = false;

    function update(closure, curve = 0, upperProgress = 0, tilt = 0, upperCurve = 0, lens = 0) {
        const lift = THREE.MathUtils.clamp(closure, 0, 1);
        const seamY = THREE.MathUtils.lerp(-radius - 0.09, radius, lift);
        const positionAttribute = geometry.getAttribute('position');
        const uvAttribute = geometry.getAttribute('uv');
        for (let i = 0; i <= segments; i += 1) {
            const reach = radius + LID_EDGE_OVERSHOOT;
            const x = -reach + (2 * reach * i) / segments;
            const top = Math.sqrt(Math.max(0, reach * reach - x * x));
            const bottom = -top;
            eyeApertureEdges(x, radius, upperProgress, lift, tilt, upperCurve, curve, lens, apertureEdge);
            const boundary = apertureEdge.l;
            const offset = i * 6;
            positions[offset] = x;
            positions[offset + 1] = boundary;
            positions[offset + 2] = 0;
            positions[offset + 3] = x;
            positions[offset + 4] = bottom;
            positions[offset + 5] = 0;
            const u = 0.5 + (ORBI_FACE_SCALE * (eyeX + x)) / 35;
            const boundaryV = 0.5 + (ORBI_FACE_SCALE * (eyeY + boundary)) / 35;
            const bottomV = 0.5 + (ORBI_FACE_SCALE * (eyeY + bottom)) / 35;
            const uvOffset = i * 4;
            uvs[uvOffset] = u;
            uvs[uvOffset + 1] = boundaryV;
            uvs[uvOffset + 2] = u;
            uvs[uvOffset + 3] = bottomV;
        }
        positionAttribute.needsUpdate = true;
        uvAttribute.needsUpdate = true;
        geometry.computeBoundingSphere();
    }

    update(0);
    return { mesh, update, setRadius: (v) => { radius = v; } };
}


// --- 5. The Eyes & Eyebrows ---
const eyeData = []; 

const blueMat = new THREE.MeshBasicMaterial({ color: 0xF2F2F2, depthTest: false });
const navyMat = new THREE.MeshBasicMaterial({ color: 0x000000, depthTest: false });
const whiteMat = new THREE.MeshBasicMaterial({ color: 0xE0E0E0, depthTest: false });

const happyBlackMat = new THREE.MeshBasicMaterial({
    color: 0x000000,
    depthTest: false,
    depthWrite: false
});

const happyYellowMat = new THREE.MeshBasicMaterial({
    // Reuse the exact radial-gradient texture from the face background.
    map: faceMaterial.map,
    color: 0xFFFFFF,
    transparent: true,
    opacity: HAPPY_CHEEK_OPACITY,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide
});

function createHappyUpperArc() {
    const group = new THREE.Group();

    // The centerline sits on the sclera contour.
    // Tube radius makes the brow overlap the sclera and extend slightly
    // onto the yellow face, matching the physical reference.
    const centerlineRadius = HAPPY_BROW_RADIUS;
    const browThickness = 0.30;
    const segments = 48;
    const points = [];

    for (let i = 0; i <= segments; i += 1) {
        const angle = (Math.PI + 2 * HAPPY_BROW_SPAN_EXTRA) * (1 - i / segments) - HAPPY_BROW_SPAN_EXTRA;
        const radiusHere = HAPPY_BROW_SIDE_RADIUS + (HAPPY_BROW_RADIUS - HAPPY_BROW_SIDE_RADIUS) * Math.pow(Math.max(0, Math.sin(angle)), 1.5);

        points.push(
            new THREE.Vector3(
                Math.cos(angle) * radiusHere * HAPPY_BROW_STRETCH,
                Math.sin(angle) * radiusHere,
                0
            )
        );
    }

    const curve = new THREE.CatmullRomCurve3(points);

    const browTube = new THREE.Mesh(
        new THREE.TubeGeometry(
            curve,
            segments,
            browThickness / 2,
            16,
            false
        ),
        happyBlackMat
    );

    browTube.renderOrder = 7;
    browTube.frustumCulled = false;

    // Rounded ends with a subtle bulge.
    const capGeometry = new THREE.SphereGeometry(
        browThickness / 2,
        24,
        24
    );

    const leftCap = new THREE.Mesh(capGeometry, happyBlackMat);
    const rightCap = new THREE.Mesh(capGeometry, happyBlackMat);

    leftCap.position.copy(points[0]);
    rightCap.position.copy(points[points.length - 1]);

    leftCap.scale.setScalar(1.08);
    rightCap.scale.setScalar(1.08);

    leftCap.renderOrder = 7;
    rightCap.renderOrder = 7;
    leftCap.frustumCulled = false;
    rightCap.frustumCulled = false;

    group.add(browTube, leftCap, rightCap);

    return group;
}

function createHappyCheek() {
    // A circle becomes a clean slanted oval through scale and rotation.
    // The final position and angle are applied per eye below.
    return new THREE.CircleGeometry(
        HAPPY_CHEEK_RADIUS,
        64
    );
}
// Four-point star used for the Pleading sparkles: sharp tips joined by curved, concave sides.
// pinch pulls the curved sides toward the centre (0 = thinnest arms, about 0.3 = fat diamond).
function createStarGeometry(outer, pinch) {
    const shape = new THREE.Shape();
    const control = outer * pinch;
    shape.moveTo(0, outer);
    for (let i = 0; i < 4; i += 1) {
        const tipAngle = Math.PI / 2 + ((i + 1) * Math.PI) / 2;
        const midAngle = Math.PI / 2 + (i * Math.PI) / 2 + Math.PI / 4;
        shape.quadraticCurveTo(
            Math.cos(midAngle) * control, Math.sin(midAngle) * control,
            Math.cos(tipAngle) * outer, Math.sin(tipAngle) * outer
        );
    }
    return new THREE.ShapeGeometry(shape, 12);
}

function createEye(xPos, yPos, index) {
    const eyeGroup = new THREE.Group();
    eyeGroup.position.set(xPos, yPos, 1);

    // Normal eye.
    const normalEye = new THREE.Mesh(
        new THREE.CircleGeometry(1.3, 64),
        blueMat
    );
    normalEye.renderOrder = 1;
    eyeGroup.add(normalEye);

    const pupilGroup = new THREE.Group();
    const pupil = new THREE.Mesh(
        new THREE.CircleGeometry(0.65, 64),
        navyMat
    );
    pupil.renderOrder = 2;
    pupilGroup.add(pupil);
    eyeGroup.add(pupilGroup);

    // Normal-expression highlights.
    const highlightGroup = new THREE.Group();
    const normalHighlightLarge = new THREE.Mesh(
        new THREE.CircleGeometry(0.20, 32),
        whiteMat
    );
    normalHighlightLarge.position.set(-0.20, 0.20, 0.02);
    const normalHighlightSmall = new THREE.Mesh(
        new THREE.CircleGeometry(0.10, 32),
        whiteMat
    );
    normalHighlightSmall.position.set(0.20, -0.10, 0.02);
    highlightGroup.add(normalHighlightLarge, normalHighlightSmall);
    highlightGroup.visible = false;
    pupilGroup.add(highlightGroup);

    // Standard eyebrow. It is hidden in Happy.
    const browMesh = new THREE.Mesh(
        createPillShape(BROW_LENGTH, BROW_THICKNESS),
        navyMat
    );
    const outerShift =
        (index === 0 ? -1 : 1) *
        (BROW_OUTER_END - BROW_LENGTH / 2);
    browMesh.position.set(outerShift, 1.25, 0.05);
    browMesh.renderOrder = 4;
    eyeGroup.add(browMesh);

    const upperLid = createUpperLidMask(xPos, yPos);
    eyeGroup.add(upperLid.mesh);
    const lowerLid = createLowerLidMask(xPos, yPos);
    eyeGroup.add(lowerLid.mesh);

    // Dedicated Happy group. Every feature is independently layered.
    const happyGroup = new THREE.Group();
    happyGroup.visible = false;

    const happySclera = new THREE.Mesh(
        new THREE.CircleGeometry(1.42, 64),
        blueMat
    );
    happySclera.position.z = 0.01;
    happySclera.renderOrder = 5;
    happySclera.visible = false;

    const happyPupil = new THREE.Mesh(
        new THREE.CircleGeometry(0.96 * HAPPY_PUPIL_WIDEN, 64),
        happyBlackMat
    );
    happyPupil.position.set(0, -0.08, 0.04);
    happyPupil.renderOrder = 6;
    happyPupil.visible = false;

    // Three separate white circles, all in front of the black pupil.
    const sparkleGroup = new THREE.Group();
    sparkleGroup.position.set(0, -0.08, 0.10);

    const largeSparkle = new THREE.Mesh(
        new THREE.CircleGeometry(0.23, 40),
        whiteMat
    );
    largeSparkle.position.set(-0.29, -0.16, 0);

    const upperSparkle = new THREE.Mesh(
        new THREE.CircleGeometry(0.115, 32),
        whiteMat
    );
    upperSparkle.position.set(-0.07, 0.27, 0);

    const rightSparkle = new THREE.Mesh(
        new THREE.CircleGeometry(0.09, 32),
        whiteMat
    );
    rightSparkle.position.set(0.19, 0.15, 0);

    [largeSparkle, upperSparkle, rightSparkle].forEach(mesh => {
        mesh.renderOrder = 2.5;
        mesh.frustumCulled = false;
    });
    sparkleGroup.add(largeSparkle, upperSparkle, rightSparkle);

    // Black upper eyelid arc. It replaces, rather than supplements, the brow.
    const happyUpperArc = createHappyUpperArc();
    happyUpperArc.position.z = 0.12;
    happyUpperArc.visible = false;

    // Face-yellow crescent on the outer side of each eye.
    const happyCheek = new THREE.Mesh(
        new THREE.CircleGeometry(0.60, 48),
        happyYellowMat
    );
    happyCheek.position.set(index === 0 ? -HAPPY_CHEEK_X : HAPPY_CHEEK_X, HAPPY_CHEEK_Y, HAPPY_CHEEK_Z);
    happyCheek.rotation.z = index === 0 ? HAPPY_CHEEK_ANGLE : -HAPPY_CHEEK_ANGLE;
    happyCheek.scale.set(HAPPY_CHEEK_WIDTH, HAPPY_CHEEK_HEIGHT, 1);
    happyCheek.scale.x = index === 0 ? 1 : -1;
    // Map the cheek to the same face-gradient coordinates.
    // This removes the visible flat oval color boundary.
    happyCheek.updateMatrix();

    const cheekPositions =
        happyCheek.geometry.getAttribute('position');

    const cheekUvs =
        happyCheek.geometry.getAttribute('uv');

    const cheekPoint = new THREE.Vector3();

    for (let vertex = 0; vertex < cheekPositions.count; vertex += 1) {
        cheekPoint.fromBufferAttribute(cheekPositions, vertex);
        cheekPoint.applyMatrix4(happyCheek.matrix);

        const faceX = xPos + cheekPoint.x;
        const faceY = yPos + cheekPoint.y;

        cheekUvs.setXY(
            vertex,
            0.5 + (ORBI_FACE_SCALE * faceX) / 35,
            0.5 + (ORBI_FACE_SCALE * faceY) / 35
        );
    }

    cheekUvs.needsUpdate = true;
    happyCheek.renderOrder = 9;
    happyCheek.frustumCulled = false;

    // Pleading star sparkles, hidden unless a recipe sets starSparkles.
    const starGroup = new THREE.Group();
    const bigStar = new THREE.Mesh(createStarGeometry(PLEADING_STAR_BIG_SIZE, PLEADING_STAR_PINCH), whiteMat);
    bigStar.position.set(PLEADING_STAR_BIG_X, PLEADING_STAR_BIG_Y, 0);
    const smallStar = new THREE.Mesh(createStarGeometry(PLEADING_STAR_SMALL_SIZE, PLEADING_STAR_PINCH), whiteMat);
    smallStar.position.set(PLEADING_STAR_SMALL_X, PLEADING_STAR_SMALL_Y, 0);
    const thirdStar = new THREE.Mesh(createStarGeometry(PLEADING_STAR_THIRD_SIZE, PLEADING_STAR_PINCH), whiteMat);
    thirdStar.position.set(PLEADING_STAR_THIRD_X, PLEADING_STAR_THIRD_Y, 0);
    [bigStar, smallStar, thirdStar].forEach((mesh) => {
        mesh.renderOrder = 2.5;
        mesh.frustumCulled = false;
    });
    starGroup.add(bigStar, smallStar, thirdStar);
    starGroup.visible = false;
    sparkleGroup.add(starGroup);

    const happyBall = new THREE.Group();
    happyBall.add(happySclera, happyPupil, sparkleGroup, happyUpperArc);
    happyGroup.add(happyBall, happyCheek);
    eyeGroup.add(happyGroup);

    eyeData.push({
        group: eyeGroup,
        normalEye,
        pupilGroup,
        brow: browMesh,
        highlights: highlightGroup,
        upperLid,
        lowerLid,
        happyGroup,
        happyCheek,
        happyBall,
        happyPupil,
        happySparkles: sparkleGroup,
        happyUpperArc,
        sparkleDots: [largeSparkle, upperSparkle, rightSparkle],
        sparkleStars: starGroup
    });

    return eyeGroup;
}
const leftEye = createEye(-2.1, 1.8, 0);
const rightEye = createEye(2.1, 1.8, 1);
facialFeaturesGroup.add(leftEye);
facialFeaturesGroup.add(rightEye);

// ==========================================================
// GROWTH AND DRIFT (Patch S)
// One slow growth value carries Happy, Surprised and Pleading in and out. Each part follows its own window of that value, so the sparkle dots appear first,
// turn into stars, then the eye and pupil widen while the brow lifts onto the sclera, and the cheeks come last. Going back plays the same in reverse, with no blink.
// A face can also carry a drift: the whole face slides slowly toward a stimulus and the pupils glance that way. The next face change eases it back to centre.
// ==========================================================
// Seconds a full grow takes. A recipe can set growSeconds to override it for one face.
const BIG_EYE_GROW_SECONDS = 1.6;
// Windows of the growth value (0 to 1) for each part.
const GROW_SPARK_END = 0.35;
const GROW_STAR_START = 0.3;
const GROW_STAR_END = 0.7;
const GROW_EYE_START = 0.35;
const GROW_CHEEK_START = 0.7;
// Drift: how far the face slides at full strength (face units), how fast it eases, and how far the pupils glance.
const DRIFT_DISTANCE = 0.6;
const DRIFT_SPEED = 1.6;
const DRIFT_GLANCE = 0.25;
// How round the sparkle is as a dot. The star uses PLEADING_STAR_PINCH.
const SPARK_PINCH_DOT = 1.27;
const SPARK_SIDE_SAMPLES = 10;
let growCurrent = 0;
let growBig = 0;
let growSpark = 0;
let growStar = 0;
let cheekGrown = 0;
let sparkCur = 0;
let starCur = 0;
let cheekCur = 0;
let sparkPinch = -1;
let driftTX = 0;
let driftTY = 0;
let nextDrift = null;
const driftN = { x: 0, y: 0 };
const driftState = { x: 0, y: 0 };
const driftGlance = { x: 0, y: 0 };

function growWindow(x, a, b) {
    return smootherstep01((x - a) / (b - a));
}

// A face reaches its look by growing, or by a fast blink and a dip. opts.arrive can force either one, otherwise the face recipe decides.
function wantArrivalBlink(name, opts) {
    const mode = opts && opts.arrive;
    if (mode === 'grow') return false;
    if (mode === 'blink') return true;
    return !!EXPRESSIONS[name].arrivalDip;
}

// The three sparkles are one shape each, from a round dot to a four-point star. The dot row matches the old Happy dots, the star row follows the Pleading star tuning.
const SPARK_DOTS = [
    { x: -0.29, y: -0.16, r: 0.23 },
    { x: -0.07, y: 0.27, r: 0.115 },
    { x: 0.19, y: 0.15, r: 0.09 }
];
const SPARK_STARS = [
    { x: PLEADING_STAR_BIG_X, y: PLEADING_STAR_BIG_Y, r: PLEADING_STAR_BIG_SIZE },
    { x: PLEADING_STAR_SMALL_X, y: PLEADING_STAR_SMALL_Y, r: PLEADING_STAR_SMALL_SIZE },
    { x: PLEADING_STAR_THIRD_X, y: PLEADING_STAR_THIRD_Y, r: PLEADING_STAR_THIRD_SIZE }
];

function createSparkGeometry() {
    const count = 1 + 4 * SPARK_SIDE_SAMPLES;
    const indices = [];
    for (let i = 1; i <= count - 1; i += 1) {
        const next = (i === count - 1) ? 1 : i + 1;
        indices.push(0, i, next);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    geometry.setIndex(indices);
    return geometry;
}
const sparkGeometry = createSparkGeometry();

// Same four-point star as createStarGeometry, at radius 1. A high pinch makes it a round dot, a low pinch makes sharp star arms.
function rebuildSparkGeometry(pinch) {
    const attr = sparkGeometry.getAttribute('position');
    const arr = attr.array;
    arr[0] = 0;
    arr[1] = 0;
    arr[2] = 0;
    let n = 1;
    for (let side = 0; side < 4; side += 1) {
        const a0 = Math.PI / 2 + side * Math.PI / 2;
        const a1 = a0 + Math.PI / 2;
        const am = a0 + Math.PI / 4;
        const x0 = Math.cos(a0);
        const y0 = Math.sin(a0);
        const x1 = Math.cos(a1);
        const y1 = Math.sin(a1);
        const cx = Math.cos(am) * pinch;
        const cy = Math.sin(am) * pinch;
        for (let k = 0; k < SPARK_SIDE_SAMPLES; k += 1) {
            const t = k / SPARK_SIDE_SAMPLES;
            const u = 1 - t;
            arr[n * 3] = u * u * x0 + 2 * u * t * cx + t * t * x1;
            arr[n * 3 + 1] = u * u * y0 + 2 * u * t * cy + t * t * y1;
            arr[n * 3 + 2] = 0;
            n += 1;
        }
    }
    attr.needsUpdate = true;
    sparkPinch = pinch;
}
rebuildSparkGeometry(SPARK_PINCH_DOT);

eyeData.forEach((data) => {
    data.sparkMorph = [0, 1, 2].map(() => {
        const mesh = new THREE.Mesh(sparkGeometry, whiteMat);
        mesh.renderOrder = 2.5;
        mesh.frustumCulled = false;
        mesh.scale.setScalar(0.0001);
        mesh.visible = false;
        data.happySparkles.add(mesh);
        return mesh;
    });
});

// Runs every frame: dots grow in, then turn into stars by the growth windows. Both eyes share one shape.
function updateSparkles() {
    const mix = growStar;
    const pinch = THREE.MathUtils.lerp(SPARK_PINCH_DOT, sparkPinchStarCur, mix);
    if (Math.abs(pinch - sparkPinch) > 0.002) rebuildSparkGeometry(pinch);
    for (let j = 0; j < 3; j += 1) {
        const x = THREE.MathUtils.lerp(SPARK_DOTS[j].x, SPARK_STARS[j].x, mix) * sparkSizeCur;
        const y = THREE.MathUtils.lerp(SPARK_DOTS[j].y, SPARK_STARS[j].y, mix) * sparkSizeCur;
        const r = THREE.MathUtils.lerp(SPARK_DOTS[j].r, SPARK_STARS[j].r, mix) * growSpark * sparkSizeCur;
        eyeData.forEach((data) => {
            const mesh = data.sparkMorph[j];
            mesh.position.set(x, y, 0);
            mesh.scale.setScalar(Math.max(0.0001, r));
            mesh.visible = growSpark > 0.01;
        });
    }
}

// Hooks for the AI brain. set takes x and y from -1 to 1 (x right, y up). clear returns the face to centre.
window.orbiDrift = Object.freeze({
    set: (x, y) => { driftTX = THREE.MathUtils.clamp(x, -1, 1); driftTY = THREE.MathUtils.clamp(y, -1, 1); },
    clear: () => { driftTX = 0; driftTY = 0; }
});


// ==========================================================
// SEGMENTED BROWS (Patch D)
// Each round brow is a strip of thin slices that can bend. With every value at 0 it is the same rounded pill as before.
// Recipe fields (all optional, values ease between faces):
//   browBend: { curve, inner, innerMid, mid, outerMid, outer } applies to both eyes.
//   browBendLeft / browBendRight override one eye.
//   curve bends the whole brow along a circle: positive arches up, negative bowls down. Max is BROW_BEND_MAX_CURVE (PI = semicircle).
//   inner to outer lift (+) or lower (-) that part of the brow, in face units. inner = the end near the nose.
// Only the round brow bends. Square brows (Unamused) and the black arcs (Happy, Surprised) stay rigid.
// ==========================================================
// Extra brow length (face units), set every frame by the joy level.
let browLenExtra = 0;
const BROW_BEND_SEGMENTS = 32;
const BROW_BEND_CAP_STEPS = 16;
const BROW_BEND_SMOOTHNESS = 8;
// Square brows (Patch U1): Unamused keeps the same brow as every other face and only squares off its two ends, as an eased value, so the brow shape never swaps in one frame.
// SQUARE_SMOOTHNESS is how fast the ends square off or round again (higher = quicker). LOCK_SPEED is how fast the part of the brow drop that belongs to a face own lid closure eases between faces (a blink still moves the brows at full speed).
const BROW_SQUARE_SMOOTHNESS = 8;
const BROW_LOCK_SPEED = 10;
let browSquareCur = 0;
let browSquareTarget = 0;
// The lid closure the current face asks for, with the temporary sequence overrides applied. The brow drop in the animation loop uses it.
function browTargetLid(side) {
    const own = currentTarget[side] || {};
    const seq = seqEye[side] || {};
    if (seq.lidClosure !== undefined) return Number(seq.lidClosure) || 0;
    return own.lidClosure !== undefined ? (Number(own.lidClosure) || 0) : 0;
}
const BROW_BEND_MAX_CURVE = Math.PI;
const BROW_BEND_KEYS = ['curve', 'inner', 'innerMid', 'mid', 'outerMid', 'outer', 'thick'];
// Big-eye brows (Pleading, Happy, Surprised) arch as the eye grows. This is the point of the growth (0 to 1, same scale as GROW_EYE_START) where the arch starts. The final roundness is still BIG_EYE_BROW_CURVE. Higher = the brow stays flat for longer.
const BROW_CURVE_GROW_START = 0.35;

const browBendState = [0, 1].map(() => ({
    cur: { curve: 0, inner: 0, innerMid: 0, mid: 0, outerMid: 0, outer: 0, thick: 0 },
    tgt: { curve: 0, inner: 0, innerMid: 0, mid: 0, outerMid: 0, outer: 0, thick: 0 },
    sig: ''
}));

// Smooth curve through five values spread from the left end of the brow to the right end.
function sampleBend5(u, v) {
    const t = THREE.MathUtils.clamp(u, 0, 1) * 4;
    const i = Math.min(3, Math.floor(t));
    const f = t - i;
    const p0 = v[Math.max(i - 1, 0)];
    const p1 = v[i];
    const p2 = v[i + 1];
    const p3 = v[Math.min(i + 2, 4)];
    return 0.5 * ((2 * p1) + (-p0 + p2) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f + (-p0 + 3 * p1 - 3 * p2 + p3) * f * f * f);
}

const BROW_SEG_STRIP = (BROW_BEND_SEGMENTS + 1) * 2;
const BROW_SEG_VERTS = BROW_SEG_STRIP + BROW_BEND_CAP_STEPS * 2;

function createSegBrowGeometry() {
    const N = BROW_BEND_SEGMENTS;
    const M = BROW_BEND_CAP_STEPS;
    const S0 = BROW_SEG_STRIP;
    const E0 = S0 + M;
    const indices = [];
    for (let i = 0; i < N; i += 1) {
        const a = i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        indices.push(a, b, c, b, d, c);
    }
    const capIndex = (base, topIdx, bottomIdx, k) => (k === 0 ? topIdx : (k === M ? bottomIdx : base + k));
    for (let k = 0; k < M; k += 1) {
        indices.push(S0, capIndex(S0, 0, 1, k), capIndex(S0, 0, 1, k + 1));
        indices.push(E0, capIndex(E0, 2 * N, 2 * N + 1, k + 1), capIndex(E0, 2 * N, 2 * N + 1, k));
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(BROW_SEG_VERTS * 3), 3));
    geometry.setIndex(indices);
    return geometry;
}
const segBrowGeometries = [createSegBrowGeometry(), createSegBrowGeometry()];

function rebuildSegBrow(index, extraCurve = 0) {
    const c = browBendState[index].cur;
    const geometry = segBrowGeometries[index];
    const attr = geometry.getAttribute('position');
    const arr = attr.array;
    const N = BROW_BEND_SEGMENTS;
    const M = BROW_BEND_CAP_STEPS;
    const r = Math.max(0.1, BROW_THICKNESS + c.thick) / 2;
    const Lc = BROW_LENGTH + browLenExtra - 2 * r;
    const theta = THREE.MathUtils.clamp(c.curve + extraCurve, -BROW_BEND_MAX_CURVE, BROW_BEND_MAX_CURVE);
    // Five bend values ordered from the left end of the brow to the right end.
    const five = (index === 0)
        ? [c.outer, c.outerMid, c.mid, c.innerMid, c.inner]
        : [c.inner, c.innerMid, c.mid, c.outerMid, c.outer];
    const px = new Array(N + 1);
    const py = new Array(N + 1);
    for (let i = 0; i <= N; i += 1) {
        const u = i / N;
        let x = Lc * (u - 0.5);
        let y = 0;
        if (Math.abs(theta) > 1e-4) {
            const R = Lc / theta;
            x = R * Math.sin(theta * (u - 0.5));
            y = R * (Math.cos(theta * (u - 0.5)) - 1);
        }
        px[i] = x;
        py[i] = y + sampleBend5(u, five);
    }
    const tx = new Array(N + 1);
    const ty = new Array(N + 1);
    for (let i = 0; i <= N; i += 1) {
        const dx = px[Math.min(i + 1, N)] - px[Math.max(i - 1, 0)];
        const dy = py[Math.min(i + 1, N)] - py[Math.max(i - 1, 0)];
        const len = Math.hypot(dx, dy) || 1;
        tx[i] = dx / len;
        ty[i] = dy / len;
    }
    for (let i = 0; i <= N; i += 1) {
        const nx = -ty[i];
        const ny = tx[i];
        const o = i * 6;
        arr[o] = px[i] + nx * r;
        arr[o + 1] = py[i] + ny * r;
        arr[o + 2] = 0;
        arr[o + 3] = px[i] - nx * r;
        arr[o + 4] = py[i] - ny * r;
        arr[o + 5] = 0;
    }
    const writeCap = (base, i, dir) => {
        const nx = -ty[i];
        const ny = tx[i];
        let o = base * 3;
        arr[o] = px[i];
        arr[o + 1] = py[i];
        arr[o + 2] = 0;
        for (let k = 1; k < M; k += 1) {
            const phi = Math.PI * k / M;
            const squareFix = 1 + browSquareCur * (1 / Math.max(Math.abs(Math.cos(phi)), Math.abs(Math.sin(phi))) - 1);
            const cs = Math.cos(phi) * r * squareFix;
            const sn = Math.sin(phi) * r * dir * squareFix;
            o = (base + k) * 3;
            arr[o] = px[i] + nx * cs + tx[i] * sn;
            arr[o + 1] = py[i] + ny * cs + ty[i] * sn;
            arr[o + 2] = 0;
        }
    };
    writeCap(BROW_SEG_STRIP, 0, -1);
    writeCap(BROW_SEG_STRIP + M, N, 1);
    attr.needsUpdate = true;
}

function updateSegBrow(index, delta) {
    const s = browBendState[index];
    BROW_BEND_KEYS.forEach((k) => {
        let v = THREE.MathUtils.damp(s.cur[k], s.tgt[k], BROW_BEND_SMOOTHNESS, delta);
        if (Math.abs(v - s.tgt[k]) < 0.0005) v = s.tgt[k];
        s.cur[k] = v;
    });
    const extra = BIG_EYE_BROW_CURVE * growWindow(growCurrent, BROW_CURVE_GROW_START, 1);
    const sig = BROW_BEND_KEYS.map((k) => s.cur[k]).join(',') + '|' + extra.toFixed(4) + '|' + browLenExtra.toFixed(3) + '|' + browSquareCur.toFixed(3);
    if (sig === s.sig) return;
    s.sig = sig;
    rebuildSegBrow(index, extra);
}

function setBrowBendTargets(recipe) {
    const both = recipe.browBend || {};
    [0, 1].forEach((i) => {
        const own = (i === 0 ? recipe.browBendLeft : recipe.browBendRight) || {};
        BROW_BEND_KEYS.forEach((k) => {
            browBendState[i].tgt[k] = (own[k] !== undefined) ? own[k] : ((both[k] !== undefined) ? both[k] : 0);
        });
    });
}

// Swap the segmented brows in for the old rigid pills.
[0, 1].forEach((i) => {
    rebuildSegBrow(i);
    const oldGeometry = eyeData[i].brow.geometry;
    eyeData[i].roundBrowGeometry = segBrowGeometries[i];
    eyeData[i].brow.geometry = segBrowGeometries[i];
    eyeData[i].brow.frustumCulled = false;
    oldGeometry.dispose();
});
{
    segBrowGeometries[0].computeBoundingBox();
    const bb = segBrowGeometries[0].boundingBox;
    const bw = bb.max.x - bb.min.x;
    const bh = bb.max.y - bb.min.y;
    if (Math.abs(bw - BROW_LENGTH) > 0.01 || Math.abs(bh - BROW_THICKNESS) > 0.01) {
        console.warn('[Orbi] segmented brow size differs from the old pill: ' + bw.toFixed(3) + ' x ' + bh.toFixed(3));
    } else {
        console.log('[Orbi] segmented brow OK: ' + bw.toFixed(3) + ' x ' + bh.toFixed(3) + ' (same size as the old pill)');
    }
}

// Test helper. side is 'left', 'right' or 'both'. Values not given go back to 0.
window.orbiBrowBend = Object.freeze({
    set: (side, values) => {
        [0, 1].forEach((i) => {
            if (side === 'left' && i !== 0) return;
            if (side === 'right' && i !== 1) return;
            BROW_BEND_KEYS.forEach((k) => {
                browBendState[i].tgt[k] = (values && values[k] !== undefined) ? values[k] : 0;
            });
        });
    },
    reset: () => setBrowBendTargets(currentTarget)
});


// Independent targets for the left and right eyes.
// Initial targets reproduce the current neutral appearance.
const eyeExpressionController = new EyeExpressionController(THREE, {
    smoothness: EYE_EXPRESSION_SMOOTHNESS
});

// --- 6. The Mouths ---
const mouthGroup = new THREE.Group();
mouthGroup.position.set(0, -1.2, 1); 

const neutralMesh = createSmile(1.0, -0.3, 0.15, navyMat); 
const happyMesh = createSmile(1.75, -0.38, 0.22, happyBlackMat);
const sadMesh = createSmile(2.0, 0.6, 0.25, navyMat); 
const surprisedMesh = new THREE.Mesh(new THREE.CircleGeometry(0.5, 48), happyBlackMat);
surprisedMesh.scale.set(SURPRISED_MOUTH_SIZE, SURPRISED_MOUTH_SIZE, 1);
// (Surprised mouth is a small solid black circle: see SURPRISED_MOUTH_SIZE)
const pityMesh = new THREE.Mesh(new THREE.CircleGeometry(0.25, 32), navyMat);
pityMesh.scale.set(1.2, 0.6, 1); 

const grumpyMesh = createSmile(0.85, 0.2, 0.15, navyMat);
const judgingMesh = createSmile(0.6, 0, 0.14, navyMat);
const unamusedMesh = createSmile(1.0, 0.3, 0.15, navyMat);
const sleepyMesh = new THREE.Mesh(new THREE.CircleGeometry(0.13, 32), navyMat);
// Curious mouth: a tiny round dot, kept only as a shape. SIZE is its width, X is how far it sits from the middle (positive = to the right), Y is its height.
const CURIOUS_MOUTH_SIZE = 0.55;
const CURIOUS_MOUTH_X = 0.5;
const CURIOUS_MOUTH_Y = 0;
const curiousMesh = new THREE.Group();
const pleadingMesh = new THREE.Mesh(new THREE.CircleGeometry(0.5, 48), happyBlackMat);
pleadingMesh.scale.set(PLEADING_MOUTH_WIDTH, PLEADING_MOUTH_HEIGHT, 1);
const yawnMouthMesh = new THREE.Mesh(createYawnMouthGeometry(), navyMat);
yawnMouthMesh.renderOrder = 1;
yawnMouthMesh.frustumCulled = false;
const yawnMouthBox = yawnMouthMesh.geometry.boundingBox;
const yawnDotScaleX = 0.26 / (yawnMouthBox.max.x - yawnMouthBox.min.x);
const yawnDotScaleY = 0.26 / (yawnMouthBox.max.y - yawnMouthBox.min.y);
yawnMouthMesh.scale.set(yawnDotScaleX, yawnDotScaleY, 1);
const yawnMouthGroup = new THREE.Group();
yawnMouthGroup.add(yawnMouthMesh);
function createRoundedRectGeometry(width, height, radius) {
    const shape = new THREE.Shape();
    const x = -width / 2;
    const y = -height / 2;
    shape.moveTo(x + radius, y);
    shape.lineTo(x + width - radius, y);
    shape.absarc(x + width - radius, y + radius, radius, -Math.PI / 2, 0, false);
    shape.lineTo(x + width, y + height - radius);
    shape.absarc(x + width - radius, y + height - radius, radius, 0, Math.PI / 2, false);
    shape.lineTo(x + radius, y + height);
    shape.absarc(x + radius, y + height - radius, radius, Math.PI / 2, Math.PI, false);
    shape.lineTo(x, y + radius);
    shape.absarc(x + radius, y + radius, radius, Math.PI, Math.PI * 1.5, false);
    return new THREE.ShapeGeometry(shape, 12);
}
const yawnRectMesh = new THREE.Mesh(createRoundedRectGeometry(YAWN_RECT_WIDTH, YAWN_RECT_HEIGHT, YAWN_RECT_RADIUS), navyMat);
yawnRectMesh.renderOrder = 1;
yawnRectMesh.frustumCulled = false;
const tongueMat = new THREE.MeshBasicMaterial({ color: YAWN_TONGUE_BASE.getHex(), transparent: true, opacity: 0, depthTest: false });
const yawnTongueMesh = new THREE.Mesh(createRoundedRectGeometry(YAWN_TONGUE_WIDTH, YAWN_TONGUE_HEIGHT, YAWN_TONGUE_RADIUS), tongueMat);
yawnTongueMesh.position.set(0, -YAWN_RECT_HEIGHT / 2 + YAWN_TONGUE_HEIGHT / 2 + YAWN_TONGUE_INSET, 0);
yawnTongueMesh.renderOrder = 2;
yawnTongueMesh.frustumCulled = false;
const yawnRectPivot = new THREE.Group();
yawnRectPivot.add(yawnRectMesh, yawnTongueMesh);
yawnRectPivot.scale.set(0.26 / YAWN_RECT_WIDTH, 0.26 / YAWN_RECT_HEIGHT, 1);
const yawnRectGroup = new THREE.Group();
yawnRectGroup.add(yawnRectPivot);
mouthGroup.add(neutralMesh, happyMesh, surprisedMesh, sadMesh, pityMesh, grumpyMesh, judgingMesh, unamusedMesh, sleepyMesh, pleadingMesh, yawnMouthGroup, yawnRectGroup);
// Each mouth sits in its own slot so it can shrink and grow when the face changes.
const mouthSlots = new Map();
mouthGroup.children.slice().forEach((m) => {
    const slot = new THREE.Group();
    slot.scale.setScalar(MOUTH_MORPH_MIN);
    slot.visible = false;
    slot.userData.cur = MOUTH_MORPH_MIN;
    slot.userData.target = MOUTH_MORPH_MIN;
    mouthGroup.remove(m);
    slot.add(m);
    mouthGroup.add(slot);
    m.visible = true;
    mouthSlots.set(m, slot);
});
function setMouthTarget(mouth) {
    const shape = MOUTH_SHAPES.get(mouth);
    if (shape) mouthShapeTarget = shape;
}
function updateMouthMorph(delta) {
    mouthSlots.forEach((slot) => {
        const u = slot.userData;
        const speed = (u.target > u.cur) ? MOUTH_GROW_SPEED : MOUTH_SHRINK_SPEED;
        u.cur = THREE.MathUtils.damp(u.cur, u.target, speed, delta);
        slot.scale.setScalar(u.cur);
        slot.visible = u.cur > 0.02;
    });
}
function createTearGeometry() {
    const shape = new THREE.Shape();
    shape.moveTo(0, 1);
    shape.bezierCurveTo(0.15, 0.55, 0.62, 0.1, 0.62, -0.32);
    shape.bezierCurveTo(0.62, -0.78, 0.3, -1, 0, -1);
    shape.bezierCurveTo(-0.3, -1, -0.62, -0.78, -0.62, -0.32);
    shape.bezierCurveTo(-0.62, 0.1, -0.15, 0.55, 0, 1);
    return new THREE.ShapeGeometry(shape, 12);
}
const tearGeometry = createTearGeometry();
const tearGroup = new THREE.Group();
tearGroup.position.z = 2;
facialFeaturesGroup.add(tearGroup);
const tearList = [];
for (let i = 0; i < CRY_TEAR_COUNT; i += 1) {
    const tearMaterial = new THREE.MeshBasicMaterial({ color: CRY_TEAR_COLOR, transparent: true, opacity: 0, depthTest: false, side: THREE.DoubleSide });
    const tearMesh = new THREE.Mesh(tearGeometry, tearMaterial);
    tearMesh.renderOrder = 12;
    tearMesh.frustumCulled = false;
    tearMesh.visible = false;
    tearGroup.add(tearMesh);
    tearList.push({ mesh: tearMesh, material: tearMaterial, start: -10 - Math.random() * 3, life: 1, x: 0, y: 0, size: CRY_TEAR_SIZE });
}

// Moves, fades and respawns the tears while the face asks for them, and adds the small mouth quiver.
function updateTears(time, delta) {
    tearsCurrent = THREE.MathUtils.damp(tearsCurrent, tearsTarget, 2, delta);
    for (let i = 0; i < tearList.length; i += 1) {
        const tear = tearList[i];
        const t = (time - tear.start) / tear.life;
        if (t >= 1) {
            tear.start = time + Math.random() * 0.8;
            tear.life = CRY_TEAR_LIFE_MIN + Math.random() * (CRY_TEAR_LIFE_MAX - CRY_TEAR_LIFE_MIN);
            tear.x = (Math.random() * 2 - 1) * (camera.right / ORBI_FACE_SCALE) * CRY_AREA_FILL;
            tear.y = (Math.random() * 2 - 1) * (camera.top / ORBI_FACE_SCALE) * CRY_AREA_FILL;
            tear.size = CRY_TEAR_SIZE * (0.7 + Math.random() * 0.6);
            tear.mesh.visible = false;
            continue;
        }
        if (t < 0) {
            tear.mesh.visible = false;
            continue;
        }
        const alpha = CRY_TEAR_OPACITY * Math.pow(Math.sin(Math.PI * t), 0.8) * tearsCurrent;
        tear.material.opacity = alpha;
        tear.mesh.visible = alpha > 0.01;
        tear.mesh.position.set(tear.x, tear.y - CRY_TEAR_FALL * t, 0);
        tear.mesh.scale.set(tear.size * 0.8, tear.size, 1);
    }
    if (tearsCurrent > 0.01) {
        const q = CRY_QUIVER * (0.6 * Math.sin(time * 19) + 0.4 * Math.sin(time * 7.3)) * tearsCurrent;
        mouthFx.qx = 1 + q;
        mouthFx.qy = 1 + q * 0.6;
    }
}

// --- Floating "Z" for Sleepy (kept outside the face group so screen-motion bounds ignore it) ---
const Z_COLOR = new THREE.Color(0x6A4FE0);
const Z_BASE_X = -5.2;
const Z_BASE_Y = 3.2;
const zMat = new THREE.MeshBasicMaterial({ color: Z_COLOR, transparent: true, opacity: 0, depthTest: false, side: THREE.DoubleSide });
const zShape = new THREE.Shape();
[[-0.5, 0.5], [0.5, 0.5], [0.5, 0.32], [-0.12, -0.3], [0.5, -0.3], [0.5, -0.5], [-0.5, -0.5], [-0.5, -0.32], [0.12, 0.3], [-0.5, 0.3]]
    .forEach((p, i) => { if (i === 0) zShape.moveTo(p[0], p[1]); else zShape.lineTo(p[0], p[1]); });
zShape.closePath();
const zMesh = new THREE.Mesh(new THREE.ShapeGeometry(zShape), zMat);
zMesh.renderOrder = 6;
zMesh.visible = false;
orbiGroup.add(zMesh);
let zTarget = 0;
let zCurrent = 0;
mouthGroup.children.forEach(m => { m.visible = false; });
facialFeaturesGroup.add(mouthGroup);

// ==========================================================
// ONE MOUTH FOR EVERY FACE (Patch R)
// Every mouth is the same stroke: an arc with a length, a bend, a direction and a thickness at each end. A smile, the round Surprised mouth,
// the Pity oval, the Sleepy dot and the two yawn shapes are only different numbers, so any mouth eases into any other. Faces still say mouth: neutralMesh
// and so on; that name picks a row from MOUTH_SHAPES. The old separate mouth meshes stay hidden.
// len is the length along the arc. curve is how much it bends: positive arches up like a frown, negative bows down like a smile. angle is the direction in radians.
// hwTop and hwBottom are the half thickness at the start and the end. p is 1 for round ends and 0 for pointed droplet ends. x and y are the position.
// ==========================================================
// How fast the mouth reshapes. Lower is slower. The eyes use 10, so the mouth lags a little behind them.
const MOUTH_MORPH_SPEED = 6;
const MOUTH_SEGMENTS = 48;
const MOUTH_CAP_STEPS = 16;
const MOUTH_END_PROFILE = 0.55;
const MOUTH_STRIP = (MOUTH_SEGMENTS + 1) * 2;
const MOUTH_VERTS = MOUTH_STRIP + MOUTH_CAP_STEPS * 2;
const MOUTH_KEYS = ['len', 'curve', 'angle', 'hwTop', 'hwBottom', 'p', 'x', 'y'];
const mouthFx = { sx: 1, sy: 1, qx: 1, qy: 1 };

function smileShape(width, depth, thick) {
    const curve = 4 * Math.atan(depth / width);
    const half = Math.abs(curve) / 2;
    const len = half < 0.0001 ? width : width * half / Math.sin(half);
    return { len: len, curve: curve, angle: 0, hwTop: thick / 2, hwBottom: thick / 2, p: 1, x: 0, y: depth / 2 };
}
function blobShape(len, thick) {
    return { len: len, curve: 0, angle: 0, hwTop: thick / 2, hwBottom: thick / 2, p: 1, x: 0, y: 0 };
}
// Yawn shapes open from a small dot, driven by the same yawnOpenCurrent value as before.
function makeOpenable(shape, tongue) {
    shape.openable = true;
    shape.tongue = tongue;
    shape.dot = Object.assign({}, shape, { len: 0, curve: 0, hwTop: 0.13, hwBottom: 0.13, p: 1, x: 0, y: 0 });
    return shape;
}
const MOUTH_SHAPES = new Map([
    [neutralMesh, smileShape(1.0, -0.3, 0.15)],
    [happyMesh, smileShape(1.75, -0.38, 0.22)],
    [sadMesh, smileShape(2.0, 0.6, 0.25)],
    [grumpyMesh, smileShape(0.85, 0.2, 0.15)],
    [judgingMesh, smileShape(0.6, 0, 0.14)],
    [unamusedMesh, smileShape(1.0, 0.3, 0.15)],
    [surprisedMesh, blobShape(0, SURPRISED_MOUTH_SIZE)],
    [pityMesh, blobShape(0.3, 0.3)],
    [sleepyMesh, blobShape(0, 0.26)],
    [curiousMesh, Object.assign(blobShape(0, CURIOUS_MOUTH_SIZE), { x: CURIOUS_MOUTH_X, y: CURIOUS_MOUTH_Y })],
    [pleadingMesh, blobShape(Math.max(0, PLEADING_MOUTH_WIDTH - PLEADING_MOUTH_HEIGHT), PLEADING_MOUTH_HEIGHT)],
    [yawnMouthGroup, makeOpenable({ len: YAWN_MOUTH_LENGTH, curve: YAWN_MOUTH_BEND, angle: -Math.PI / 2, hwTop: YAWN_MOUTH_TOP_HALF_WIDTH, hwBottom: YAWN_MOUTH_BOTTOM_HALF_WIDTH, p: 0, x: YAWN_MOUTH_X, y: YAWN_MOUTH_Y }, 0)],
    [yawnRectGroup, makeOpenable({ len: YAWN_RECT_HEIGHT - YAWN_RECT_WIDTH, curve: 0, angle: -Math.PI / 2, hwTop: YAWN_RECT_WIDTH / 2, hwBottom: YAWN_RECT_WIDTH / 2, p: 1, x: YAWN_RECT_X, y: YAWN_MOUTH_Y }, 1)]
]);
// Wink mouth: a thin lopsided smirk that curls up on the side of the closed eye. TILT is how much it leans, CURVE how much it bends.
const WINK_MOUTH_LEN = 1.1;
const WINK_MOUTH_CURVE = -0.9;
const WINK_MOUTH_TILT = 0.45;
const WINK_MOUTH_THICK = 0.15;
const WINK_MOUTH_X = 0.14;
const WINK_MOUTH_Y = -0.1;
const winkMouthLeft = new THREE.Group();
const winkMouthRight = new THREE.Group();
MOUTH_SHAPES.set(winkMouthLeft, { len: WINK_MOUTH_LEN, curve: WINK_MOUTH_CURVE, angle: -WINK_MOUTH_TILT, hwTop: WINK_MOUTH_THICK / 2, hwBottom: WINK_MOUTH_THICK / 2, p: 1, x: -WINK_MOUTH_X, y: WINK_MOUTH_Y });
MOUTH_SHAPES.set(winkMouthRight, { len: WINK_MOUTH_LEN, curve: WINK_MOUTH_CURVE, angle: WINK_MOUTH_TILT, hwTop: WINK_MOUTH_THICK / 2, hwBottom: WINK_MOUTH_THICK / 2, p: 1, x: WINK_MOUTH_X, y: WINK_MOUTH_Y });
// Smirk mouth: a long thin line, flat on one side and curling up on the other. TILT is how much the curled end rises, CURVE how much it bends.
const SMIRK_MOUTH_LEN = 1.5;
const SMIRK_MOUTH_CURVE = -0.6;
const SMIRK_MOUTH_TILT = 0.3;
const SMIRK_MOUTH_THICK = 0.13;
const SMIRK_MOUTH_X = 0.22;
const SMIRK_MOUTH_Y = -0.08;
const smirkMouthLeft = new THREE.Group();
const smirkMouthRight = new THREE.Group();
MOUTH_SHAPES.set(smirkMouthLeft, { len: SMIRK_MOUTH_LEN, curve: SMIRK_MOUTH_CURVE, angle: -SMIRK_MOUTH_TILT, hwTop: SMIRK_MOUTH_THICK / 2, hwBottom: SMIRK_MOUTH_THICK / 2, p: 1, x: -SMIRK_MOUTH_X, y: SMIRK_MOUTH_Y });
MOUTH_SHAPES.set(smirkMouthRight, { len: SMIRK_MOUTH_LEN, curve: SMIRK_MOUTH_CURVE, angle: SMIRK_MOUTH_TILT, hwTop: SMIRK_MOUTH_THICK / 2, hwBottom: SMIRK_MOUTH_THICK / 2, p: 1, x: SMIRK_MOUTH_X, y: SMIRK_MOUTH_Y });
// Excited mouth: a small tilted oval, fatter at one end. TILT turns it, CURVE bends it a little, HW_TOP and HW_BOTTOM set the two end widths.
const EXCITED_MOUTH_LEN = 0.3;
const EXCITED_MOUTH_CURVE = 0.35;
const EXCITED_MOUTH_TILT = 0.35;
const EXCITED_MOUTH_HW_TOP = 0.2;
const EXCITED_MOUTH_HW_BOTTOM = 0.3;
const EXCITED_MOUTH_X = 0.05;
const EXCITED_MOUTH_Y = -0.05;
const excitedMouth = new THREE.Group();
MOUTH_SHAPES.set(excitedMouth, { len: EXCITED_MOUTH_LEN, curve: EXCITED_MOUTH_CURVE, angle: EXCITED_MOUTH_TILT, hwTop: EXCITED_MOUTH_HW_TOP, hwBottom: EXCITED_MOUTH_HW_BOTTOM, p: 1, x: EXCITED_MOUTH_X, y: EXCITED_MOUTH_Y });
let mouthShapeTarget = MOUTH_SHAPES.get(neutralMesh);
const mouthCur = Object.assign({}, mouthShapeTarget);
let mouthSig = '';
let mouthTongue = 0;

function createMorphMouthGeometry() {
    const N = MOUTH_SEGMENTS;
    const M = MOUTH_CAP_STEPS;
    const S0 = MOUTH_STRIP;
    const E0 = S0 + M;
    const indices = [];
    for (let i = 0; i < N; i += 1) {
        const a = i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        indices.push(a, b, c, b, d, c);
    }
    const capIndex = (base, topIdx, bottomIdx, k) => (k === 0 ? topIdx : (k === M ? bottomIdx : base + k));
    for (let k = 0; k < M; k += 1) {
        indices.push(S0, capIndex(S0, 0, 1, k), capIndex(S0, 0, 1, k + 1));
        indices.push(E0, capIndex(E0, 2 * N, 2 * N + 1, k + 1), capIndex(E0, 2 * N, 2 * N + 1, k));
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MOUTH_VERTS * 3), 3));
    geometry.setIndex(indices);
    return geometry;
}
const mouthGeometry = createMorphMouthGeometry();
const mouthMat = new THREE.MeshBasicMaterial({ color: 0x000000, depthTest: false, side: THREE.DoubleSide });
const morphMouth = new THREE.Mesh(mouthGeometry, mouthMat);
morphMouth.renderOrder = 1;
morphMouth.frustumCulled = false;
const unifiedMouthRoot = new THREE.Group();
unifiedMouthRoot.position.copy(mouthGroup.position);
unifiedMouthRoot.add(morphMouth);
yawnTongueMesh.visible = false;
unifiedMouthRoot.add(yawnTongueMesh);
facialFeaturesGroup.add(unifiedMouthRoot);

function rebuildMorphMouth(c) {
    const N = MOUTH_SEGMENTS;
    const M = MOUTH_CAP_STEPS;
    const attr = mouthGeometry.getAttribute('position');
    const arr = attr.array;
    const step = Math.max(0, c.len) / N;
    const beta = new Array(N + 1);
    const px = new Array(N + 1);
    const py = new Array(N + 1);
    const hw = new Array(N + 1);
    for (let i = 0; i <= N; i += 1) {
        beta[i] = c.angle + c.curve * (0.5 - i / N);
    }
    px[0] = 0;
    py[0] = 0;
    for (let i = 0; i < N; i += 1) {
        const b = (beta[i] + beta[i + 1]) / 2;
        px[i + 1] = px[i] + Math.cos(b) * step;
        py[i + 1] = py[i] + Math.sin(b) * step;
    }
    const ox = px[N / 2];
    const oy = py[N / 2];
    const pRound = THREE.MathUtils.clamp(c.p, 0, 1);
    for (let i = 0; i <= N; i += 1) {
        px[i] -= ox;
        py[i] -= oy;
        const u = i / N;
        const base = THREE.MathUtils.lerp(c.hwTop, c.hwBottom, u);
        const profile = pRound + (1 - pRound) * Math.pow(Math.max(0, Math.sin(Math.PI * u)), MOUTH_END_PROFILE);
        hw[i] = Math.max(0, base * profile);
    }
    for (let i = 0; i <= N; i += 1) {
        const nx = -Math.sin(beta[i]);
        const ny = Math.cos(beta[i]);
        const o = i * 6;
        arr[o] = px[i] + nx * hw[i];
        arr[o + 1] = py[i] + ny * hw[i];
        arr[o + 2] = 0;
        arr[o + 3] = px[i] - nx * hw[i];
        arr[o + 4] = py[i] - ny * hw[i];
        arr[o + 5] = 0;
    }
    const writeCap = (base, i, dir) => {
        const tx = Math.cos(beta[i]);
        const ty = Math.sin(beta[i]);
        const nx = -ty;
        const ny = tx;
        let o = base * 3;
        arr[o] = px[i];
        arr[o + 1] = py[i];
        arr[o + 2] = 0;
        for (let k = 1; k < M; k += 1) {
            const phi = Math.PI * k / M;
            const cs = Math.cos(phi) * hw[i];
            const sn = Math.sin(phi) * hw[i] * dir;
            o = (base + k) * 3;
            arr[o] = px[i] + nx * cs + tx * sn;
            arr[o + 1] = py[i] + ny * cs + ty * sn;
            arr[o + 2] = 0;
        }
    };
    writeCap(MOUTH_STRIP, 0, -1);
    writeCap(MOUTH_STRIP + M, N, 1);
    attr.needsUpdate = true;
}
rebuildMorphMouth(mouthCur);

// Runs every frame: eases the mouth numbers toward the current face, rebuilds the shape when they change, and places the tongue.
function updateMouth(delta) {
    const shape = mouthShapeTarget;
    const open = THREE.MathUtils.clamp(yawnOpenCurrent, 0, 1);
    let sig = '';
    for (let k = 0; k < MOUTH_KEYS.length; k += 1) {
        const key = MOUTH_KEYS[k];
        const goal = shape.openable ? THREE.MathUtils.lerp(shape.dot[key], shape[key], open) : shape[key];
        let v = THREE.MathUtils.damp(mouthCur[key], goal, MOUTH_MORPH_SPEED, delta);
        if (Math.abs(v - goal) < 0.0005) v = goal;
        mouthCur[key] = v;
        sig += v.toFixed(4) + ',';
    }
    if (sig !== mouthSig) {
        mouthSig = sig;
        rebuildMorphMouth(mouthCur);
    }
    morphMouth.position.set(mouthCur.x, mouthCur.y, 0);
    morphMouth.scale.set(mouthFx.sx * mouthFx.qx, mouthFx.sy * mouthFx.qy, 1);
    mouthFx.qx = 1;
    mouthFx.qy = 1;
    const tongueGoal = (shape.openable && shape.tongue) ? THREE.MathUtils.clamp((open - 0.25) / 0.4, 0, 1) : 0;
    mouthTongue = THREE.MathUtils.damp(mouthTongue, tongueGoal, 8, delta);
    const tongueScale = Math.max(0.05, THREE.MathUtils.clamp(mouthCur.len / (YAWN_RECT_HEIGHT - YAWN_RECT_WIDTH), 0, 1));
    const tongueReach = mouthCur.len / 2 + (mouthCur.hwTop + mouthCur.hwBottom) / 2 - (YAWN_TONGUE_HEIGHT / 2 + YAWN_TONGUE_INSET) * tongueScale;
    yawnTongueMesh.scale.setScalar(tongueScale);
    if (shape.tongueDown) {
        const tongueGrow = Math.max(0.05, mouthTongue);
        yawnTongueMesh.scale.set(HEAT_TONGUE_W * tongueGrow, HEAT_TONGUE_H * tongueGrow, 1);
        yawnTongueMesh.position.set(mouthCur.x, mouthCur.y - mouthCur.hwBottom * 0.25 - YAWN_TONGUE_HEIGHT * HEAT_TONGUE_H * tongueGrow / 2, 0.01);
        yawnTongueMesh.rotation.z = 0;
    } else {
        yawnTongueMesh.position.set(mouthCur.x + Math.cos(mouthCur.angle) * tongueReach, mouthCur.y + Math.sin(mouthCur.angle) * tongueReach, 0.01);
        yawnTongueMesh.rotation.z = mouthCur.angle + Math.PI / 2;
    }
    tongueMat.opacity = mouthTongue;
    yawnTongueMesh.visible = mouthTongue > 0.01;
}

// --- 7. Expression Controller ---
const EXPRESSIONS = {
    // Shared fields apply to BOTH eyes. Optional left/right objects override one eye
    // (lidClosure, browY, browRotation, pupilX, pupilY). glow: 1 = normal, above 1 = brighter, below 1 = dimmer.
    pleading: { lens: 1, happyEyes: true, pupilY: 0, browY: 0, browRot: -0.18, showHighlights: false, mouth: pleadingMesh, noSparkles: true, starSparkles: true, roundBrows: true, blinkDelay: [8000, 13000], blinkSlow: 1.35, growSeconds: 2.2 },
    yawn: { lens: 1, happyEyes: false, pupilY: 0, browY: 0, browRot: 0, showHighlights: false, mouth: yawnMouthGroup, glow: 0.55, noBlink: true, browBend: { curve: 0.9 }, left: { lidClosure: 1 }, right: { lidClosure: 1 } },
    yawnFlat: { lens: 1, happyEyes: false, pupilY: 0, browY: 0, browRot: 0, showHighlights: false, mouth: yawnRectGroup, glow: 0.55, noBlink: true, browBend: { curve: 0.9 }, left: { lidClosure: 1 }, right: { lidClosure: 1 } },
    crying: { lens: 1, happyEyes: false, pupilY: 0, browY: 0, browRot: 0, showHighlights: false, mouth: yawnRectGroup, mouthOpen: 1, tears: true, glow: 0.92, noBlink: true, browBend: { curve: 0.9 }, left: { lidClosure: 1 }, right: { lidClosure: 1 } },
    neutral:   { happyEyes: false, pupilY: 0,    browY: 0,    browRot: 0,    showHighlights: false, mouth: neutralMesh, lens: 1 },
    happy:     { lens: 1, happyEyes: true,  pupilY: 0,    browY: 0,    browRot: 0,    showHighlights: false, mouth: happyMesh, blinkDelay: [5000, 9000] },
    surprised: { lens: 1, happyEyes: true, pupilY: 0, browY: 0, browRot: 0, showHighlights: false, mouth: surprisedMesh, noSparkles: true, glow: 1.1, blinkDelay: [9000, 14000], arrivalDip: true, growSeconds: 0.6 },
    sad:       { lens: 1, noBlink: true, happyEyes: false, pupilY: -0.2, browY: 0,    browRot: -0.4,  showHighlights: false, mouth: sadMesh },
    pity:      { lens: 1, noBlink: true, happyEyes: false, pupilY: 0.3,  browY: 0.1,  browRot: -0.5,  showHighlights: true,  mouth: pityMesh },
    unamused:  { happyEyes: false, pupilY: -0.37, browY: 0, browRot: 0, showHighlights: false, mouth: unamusedMesh, squareBrows: true, browLock: 1, lidLine: 0.16, left: { lidClosure: 0.517, pupilX: 0.28 }, right: { lidClosure: 0.517, pupilX: 0.28 } },
    sleepy:    { lens: 1, happyEyes: false, pupilY: 0, browY: 0, browRot: 0, showHighlights: false, mouth: sleepyMesh, glow: 0.55, sleepZ: true, left: { lidClosure: 1 }, right: { lidClosure: 1 } },
    judging:   { lens: 1, happyEyes: false, pupilY: 0, browY: 0, browRot: 0, showHighlights: false, mouth: judgingMesh, left: { lidClosure: 0.3, browRotation: 0, pupilX: 0.3 }, right: { lidClosure: 0.3, browRotation: 0, pupilX: 0.3 } },
    grumpy:    { lens: 1, noBlink: true, happyEyes: false, pupilY: -0.12, browY: 0.1, browRot: 0.22, showHighlights: false, mouth: grumpyMesh, left: { lidClosure: 0.1, pupilX: -0.25 }, right: { lidClosure: 0.1, pupilX: -0.25 } }
};

// ==========================================================
// CURIOUS (Patch C2)
// One eye is narrowed with a flat top, a thick low brow and an inner brow end that bends up. The other eye is wide with a high arched brow.
// Both pupils are big and sit low, toward the corner of the narrowed eye. The mouth is a tiny dot toward the wide eye. It never blinks while showing, and it arrives with the fast dip blink like Surprised.
// The narrowed side can be either eye. The AI asks with orbiGo, passing side left or side right for the eye that narrows. With no side it keeps the current one, or picks at random. Every number is mirrored for the other side automatically.
// ==========================================================
// Narrowed eye. LID is how far the upper lid drops (0 to 1). LENS is 0 for the flat-topped half-oval and 1 for the rounder lens. BROW_ARC is how much the brow curves, as one smooth bowl (0 = straight). BROW_TILT tilts the brow and the lid line together so the inner end rises. LID_MATCH makes the lid edge bow like the brow so the brow rests on it with no gap (1 = fully, 0 = a straight lid).
const CURIOUS_FLAT_LID = 0.33;
const CURIOUS_FLAT_LID_MATCH = 1;
const CURIOUS_FLAT_LENS = 0;
const CURIOUS_FLAT_BROW_Y = -0.05;
const CURIOUS_FLAT_BROW_THICK = 0;
const CURIOUS_FLAT_BROW_ARC = 0.5;
const CURIOUS_FLAT_BROW_TILT = 0.2;
// Wide eye. BULGE swells the eye, BROW_Y lifts the brow, BROW_CURVE arches it (positive = up).
const CURIOUS_WIDE_BULGE = 0.1;
const CURIOUS_WIDE_BROW_Y = 0.3;
const CURIOUS_WIDE_BROW_CURVE = 1.5;
// Both eyes: pupil size (1 = normal). Where the pupils look comes from the stimulus, see the look code below.
const CURIOUS_PUPIL_SCALE = 1.1;
const CURIOUS_LOOK_X = 0.38;
const CURIOUS_LOOK_Y = 0.3;
const CURIOUS_LOOK_DEFAULT_X = 0.8;
const CURIOUS_LOOK_DEFAULT_Y = -0.35;
const CURIOUS_SCAN = 0.05;

function makeCuriousRecipe(flatSide) {
    const flatLeft = flatSide === 'left';
    const gaze = 0;
    const tilt = (flatLeft ? 1 : -1) * CURIOUS_FLAT_BROW_TILT;
    // The lid edge bows by the same amount as the brow at the eye tips, so the brow rests on the lid along its whole length.
    const browRadius = (BROW_LENGTH - BROW_THICKNESS) / Math.max(0.05, CURIOUS_FLAT_BROW_ARC);
    const lidCurve = 0.06 - CURIOUS_FLAT_LID_MATCH * 1.69 / (2 * browRadius);
    const flat = { lidClosure: CURIOUS_FLAT_LID, upperCurve: lidCurve, lens: CURIOUS_FLAT_LENS, browY: CURIOUS_FLAT_BROW_Y, browRotation: tilt, pupilX: gaze };
    const wide = { bulge: CURIOUS_WIDE_BULGE, browY: CURIOUS_WIDE_BROW_Y, pupilX: gaze };
    const flatBend = { curve: -CURIOUS_FLAT_BROW_ARC, thick: CURIOUS_FLAT_BROW_THICK };
    const wideBend = { curve: CURIOUS_WIDE_BROW_CURVE };
    return {
        happyEyes: false, pupilY: 0, browY: 0, browRot: 0, showHighlights: false, mouth: curiousMesh, lens: 1,
        noBlink: true, arrivalDip: true, pupilScale: CURIOUS_PUPIL_SCALE, curiousFlat: flatSide,
        left: flatLeft ? flat : wide,
        right: flatLeft ? wide : flat,
        browBendLeft: flatLeft ? flatBend : wideBend,
        browBendRight: flatLeft ? wideBend : flatBend
    };
}
EXPRESSIONS.curiousLeft = makeCuriousRecipe('left');
EXPRESSIONS.curiousRight = makeCuriousRecipe('right');

// Curious looks at the stimulus, as if asking what is that. look is x and y from -1 to 1 (x right, y up), the same scale as drift. Pass it like orbiGo(curious, {side, look: [x, y]}).
// With no look it glances toward the wide eye and a little down. LOOK_X and LOOK_Y are how far the pupils move at full strength. LOOK_DEFAULT is that default glance. SCAN adds tiny quick glances around the stimulus while Curious shows, as if working out what it is (0 = still).
const curiousLook = { x: 0, y: 0 };
function applyCuriousLook(jx, jy) {
    const px = THREE.MathUtils.clamp(curiousLook.x, -1, 1) * CURIOUS_LOOK_X + jx;
    const py = THREE.MathUtils.clamp(curiousLook.y, -1, 1) * CURIOUS_LOOK_Y + jy;
    ['curiousLeft', 'curiousRight'].forEach((n) => {
        const r = EXPRESSIONS[n];
        r.pupilY = py;
        r.left.pupilX = px;
        r.right.pupilX = px;
    });
    if (currentExpressionName === 'curiousLeft' || currentExpressionName === 'curiousRight') {
        eyeExpressionController.setEyeTargets(composeEyeTargets());
    }
}
function prepareCuriousLook(name, opts) {
    if (opts && Array.isArray(opts.look)) {
        curiousLook.x = Number(opts.look[0]) || 0;
        curiousLook.y = Number(opts.look[1]) || 0;
    } else if (name !== currentExpressionName) {
        curiousLook.x = (name === 'curiousLeft' ? 1 : -1) * CURIOUS_LOOK_DEFAULT_X;
        curiousLook.y = CURIOUS_LOOK_DEFAULT_Y;
    }
    applyCuriousLook(0, 0);
}
window.orbiCuriousLook = Object.freeze({
    set: (x, y) => { curiousLook.x = x; curiousLook.y = y; applyCuriousLook(0, 0); }
});
function scheduleCuriousScan() {
    setTimeout(() => {
        if (CURIOUS_SCAN > 0 && (currentExpressionName === 'curiousLeft' || currentExpressionName === 'curiousRight') && !pendingFace) {
            applyCuriousLook((Math.random() * 2 - 1) * CURIOUS_SCAN, (Math.random() * 2 - 1) * CURIOUS_SCAN * 0.6);
        }
        scheduleCuriousScan();
    }, 900 + Math.random() * 1700);
}
scheduleCuriousScan();

// ==========================================================
// WINK
// One eye closes, the other stays open and a little brighter, the mouth turns into a lopsided smirk. Neither eye blinks while it shows.
// Call it with the name wink and options: side is the eye that closes (left or right on screen), look is where the pupils aim as x and y from -1 to 1 (x right, y up),
// drift leans the whole face toward the stimulus. With no side it picks the side the look points to. The brain winks at the mouse or a random spot.
// OPEN_BROW_Y lifts the open brow. LOOK_X and LOOK_Y are how far the pupils move at full strength. LOOK_DEFAULT_X is the default glance toward the winking side. HOLD_MS is how long the key test holds it.
// ==========================================================
const WINK_OPEN_BROW_Y = 0.12;
const WINK_OPEN_BULGE = 0.04;
const WINK_LOOK_X = 0.38;
const WINK_LOOK_Y = 0.3;
const WINK_LOOK_DEFAULT_X = 0.6;
const WINK_HOLD_MS = 1500;

function makeWinkRecipe(closedSide) {
    const closedLeft = closedSide === 'left';
    const shut = { lidClosure: 1 };
    const open = { browY: WINK_OPEN_BROW_Y, bulge: WINK_OPEN_BULGE, pupilX: 0 };
    return {
        happyEyes: false, pupilY: 0, browY: 0, browRot: 0, showHighlights: false, lens: 1,
        mouth: closedLeft ? winkMouthLeft : winkMouthRight,
        noBlink: true, winkSide: closedSide,
        left: closedLeft ? shut : open,
        right: closedLeft ? open : shut
    };
}
EXPRESSIONS.winkLeft = makeWinkRecipe('left');
EXPRESSIONS.winkRight = makeWinkRecipe('right');

const winkLook = { x: 0, y: 0 };
function applyWinkLook() {
    const px = THREE.MathUtils.clamp(winkLook.x, -1, 1) * WINK_LOOK_X;
    const py = THREE.MathUtils.clamp(winkLook.y, -1, 1) * WINK_LOOK_Y;
    ['winkLeft', 'winkRight'].forEach((n) => {
        const r = EXPRESSIONS[n];
        r.pupilY = py;
        r.left.pupilX = px;
        r.right.pupilX = px;
    });
    if (currentExpressionName === 'winkLeft' || currentExpressionName === 'winkRight') {
        eyeExpressionController.setEyeTargets(composeEyeTargets());
    }
}
function prepareWinkLook(name, opts) {
    if (opts && Array.isArray(opts.look)) {
        winkLook.x = Number(opts.look[0]) || 0;
        winkLook.y = Number(opts.look[1]) || 0;
    } else if (name !== currentExpressionName) {
        winkLook.x = (name === 'winkLeft' ? -1 : 1) * WINK_LOOK_DEFAULT_X;
        winkLook.y = 0;
    }
    applyWinkLook();
}
// Wink is the name used by the keys and the brain. It turns into the left or right version here.
function resolveWink(name, opts) {
    if (name !== 'wink') return name;
    if (opts && opts.side === 'left') return 'winkLeft';
    if (opts && opts.side === 'right') return 'winkRight';
    if (opts && Array.isArray(opts.look)) return (Number(opts.look[0]) || 0) < 0 ? 'winkLeft' : 'winkRight';
    if (currentExpressionName === 'winkLeft' || currentExpressionName === 'winkRight') return currentExpressionName;
    return Math.random() < 0.5 ? 'winkLeft' : 'winkRight';
}

// Test helper: winks, holds, then goes back to Neutral by itself (unless another face was chosen meanwhile).
let winkToken = 0;
function playWink(opts) {
    winkToken += 1;
    const mine = winkToken;
    setExpression('wink', opts);
    setTimeout(() => {
        if (mine === winkToken && (currentExpressionName === 'winkLeft' || currentExpressionName === 'winkRight')) setExpression('neutral');
    }, WINK_HOLD_MS);
}
window.orbiWink = Object.freeze({
    play: (opts) => playWink(opts)
});

// ==========================================================
// SMIRK
// The "you saw what I did there" look. Half-lidded eyes, low flat brows, the brow on the smirking side tilted up at its outer end, a long thin mouth that curls up on that side.
// It never blinks. It is a reaction: the brain uses it after Orbi does something or reads a message.
// Call it with the name smirk and options: side is the side the smirk leans to (left or right on screen), look is where the pupils aim as x and y from -1 to 1 (x right, y up),
// drift leans the whole face toward the stimulus. With no side it follows the look direction.
// LID is how far the upper lids drop. BROW_Y_LOW and BROW_Y_UP are the brow heights. BROW_TILT tilts the smirking brow. PUPIL_LIFT raises the pupils a little.
// LOOK_X and LOOK_Y are how far the pupils move at full strength. LOOK_DEFAULT is the glance when no look is given. HOLD_MS is how long the key test holds it.
// ==========================================================
const SMIRK_LID = 0.28;
const SMIRK_BROW_Y_LOW = -0.08;
const SMIRK_BROW_Y_UP = 0.02;
const SMIRK_BROW_TILT = 0.22;
const SMIRK_PUPIL_LIFT = 0;
const SMIRK_LOOK_X = 0.38;
const SMIRK_LOOK_Y = 0.3;
const SMIRK_LOOK_DEFAULT_X = 0.75;
const SMIRK_LOOK_DEFAULT_Y = 0.25;
const SMIRK_HOLD_MS = 3000;

function makeSmirkRecipe(smirkSide) {
    const toRight = smirkSide === 'right';
    const raised = { lidClosure: SMIRK_LID, browY: SMIRK_BROW_Y_UP, browRotation: (toRight ? 1 : -1) * SMIRK_BROW_TILT, pupilX: 0 };
    const low = { lidClosure: SMIRK_LID, browY: SMIRK_BROW_Y_LOW, browRotation: 0, pupilX: 0 };
    return {
        happyEyes: false, pupilY: SMIRK_PUPIL_LIFT, browY: 0, browRot: 0, showHighlights: false, lens: 1,
        mouth: toRight ? smirkMouthRight : smirkMouthLeft,
        noBlink: true, noMouseTrack: true, glanceScale: 0, smirkSide: smirkSide,
        left: toRight ? low : raised,
        right: toRight ? raised : low
    };
}
EXPRESSIONS.smirkLeft = makeSmirkRecipe('left');
EXPRESSIONS.smirkRight = makeSmirkRecipe('right');

const smirkLook = { x: 0, y: 0 };
function applySmirkLook() {
    const px = -THREE.MathUtils.clamp(smirkLook.x, -1, 1) * SMIRK_LOOK_X;
    const py = SMIRK_PUPIL_LIFT;
    ['smirkLeft', 'smirkRight'].forEach((n) => {
        const r = EXPRESSIONS[n];
        r.pupilY = py;
        r.left.pupilX = px;
        r.right.pupilX = px;
    });
    if (currentExpressionName === 'smirkLeft' || currentExpressionName === 'smirkRight') {
        eyeExpressionController.setEyeTargets(composeEyeTargets());
    }
}
function prepareSmirkLook(name, opts) {
    if (opts && Array.isArray(opts.look)) {
        smirkLook.x = Number(opts.look[0]) || 0;
        smirkLook.y = Number(opts.look[1]) || 0;
    } else if (name !== currentExpressionName) {
        smirkLook.x = (name === 'smirkLeft' ? -1 : 1) * SMIRK_LOOK_DEFAULT_X;
        smirkLook.y = SMIRK_LOOK_DEFAULT_Y;
    }
    applySmirkLook();
}
// Smirk is the name used by the keys and the brain. It turns into the left or right version here.
function resolveSmirk(name, opts) {
    if (name !== 'smirk') return name;
    if (opts && opts.side === 'left') return 'smirkLeft';
    if (opts && opts.side === 'right') return 'smirkRight';
    if (opts && Array.isArray(opts.look)) return (Number(opts.look[0]) || 0) < 0 ? 'smirkLeft' : 'smirkRight';
    if (currentExpressionName === 'smirkLeft' || currentExpressionName === 'smirkRight') return currentExpressionName;
    return Math.random() < 0.5 ? 'smirkLeft' : 'smirkRight';
}

// Test helper: smirks, holds, then goes back to Neutral by itself (unless another face was chosen meanwhile).
let smirkToken = 0;
function playSmirk(opts) {
    smirkToken += 1;
    const mine = smirkToken;
    setExpression('smirk', opts);
    setTimeout(() => {
        if (mine === smirkToken && (currentExpressionName === 'smirkLeft' || currentExpressionName === 'smirkRight')) setExpression('neutral');
    }, SMIRK_HOLD_MS);
}
window.orbiSmirk = Object.freeze({
    play: (opts) => playSmirk(opts)
});
// Key J: smirk. Pressing it again flips the side.
window.addEventListener('keydown', (event) => {
    if (event.key !== 'j' && event.key !== 'J') return;
    if (currentExpressionName === 'smirkLeft') playSmirk({ side: 'right' });
    else if (currentExpressionName === 'smirkRight') playSmirk({ side: 'left' });
    else playSmirk();
});

// While Smirk or Excited shows, the real mouse position stops moving the pupils, so they aim only at the stimulus. 1 = the mouse moves them, 0 = it does not.
let mouseTrackCurrent = 1;

// ==========================================================
// EXCITED
// Both eyes grow very wide, the pupils swell and hold sparkles, the cheeks rise over the lower outer sides of the eyes and leave crescents. The mouth is a small tilted oval.
// It arrives by growing like Happy and blinks rarely. The pupils follow a stimulus: call it with the name excited and options look (x and y from -1 to 1, x right, y up) and drift.
// BULGE widens the eyes on top of the normal big-eye growth. PUPIL swells the pupils. BROW_Y lifts the brows. GLOW brightens the face. GROW_SECONDS is how long it takes to grow.
// LOOK_X and LOOK_Y are how far the pupils move at full strength. LOOK_DEFAULT is the glance when no look is given. HOLD_MS is how long the key test holds it.
// ==========================================================
const EXCITED_BULGE = 0.35;
const EXCITED_PUPIL = 1.35;
const EXCITED_BROW_Y = 0.5;
const EXCITED_GLOW = 1.12;
const EXCITED_GROW_SECONDS = 1.2;
const EXCITED_LOOK_X = 0.38;
const EXCITED_LOOK_Y = 0.3;
const EXCITED_LOOK_DEFAULT_X = 0;
const EXCITED_LOOK_DEFAULT_Y = 0.25;
const EXCITED_HOLD_MS = 3500;

// Excited, second round. SPREAD pushes the eyes apart so the wide eyes do not touch. SPARK_SIZE makes the sparkles bigger and SPARK_PINCH makes them fatter (0.05 = thin star, about 0.7 = straight diamond).
// The round cheek is a circle as big as the eye (CHEEK_SIZE is a share of the eye radius). CHEEK_X and CHEEK_Y place its centre from the eye centre, in eye radii, outward and down.
const EXCITED_EYE_SPREAD = 0.25;
const EXCITED_SPARK_SIZE = 1.7;
const EXCITED_SPARK_PINCH = 0.45;
const EXCITED_CHEEK_X = 0.5;
const EXCITED_CHEEK_Y = -0.78;
const EXCITED_CHEEK_SIZE = 1.0;

// Smoothed values the animation loop eases toward the current face: how much the face lean moves the pupils, the cheek shape (0 = Happy slanted oval, 1 = big round), the eye spread, the sparkle size and fatness.
let glanceScaleCurrent = 1;
let cheekShapeCur = 0;
let eyeSpreadCur = 0;
let sparkSizeCur = 1;
let sparkPinchStarCur = PLEADING_STAR_PINCH;

// Colours the cheek from the face gradient at the cheek real place every frame, so it blends with the face wherever the face leans.
function updateCheekUvs(data) {
    const cheek = data.happyCheek;
    if (!data.cheekBase) data.cheekBase = new Float32Array(cheek.geometry.getAttribute('position').array);
    const base = data.cheekBase;
    const uv = cheek.geometry.getAttribute('uv');
    const c = Math.cos(cheek.rotation.z);
    const s = Math.sin(cheek.rotation.z);
    const sx = cheek.scale.x;
    const sy = cheek.scale.y;
    const ex = data.group.position.x + cheek.position.x;
    const ey = data.group.position.y + cheek.position.y;
    const fx = facialFeaturesGroup.position.x;
    const fy = facialFeaturesGroup.position.y;
    for (let v = 0; v < uv.count; v += 1) {
        const lx = base[v * 3] * sx;
        const ly = base[v * 3 + 1] * sy;
        const x = ex + c * lx - s * ly;
        const y = ey + s * lx + c * ly;
        uv.setXY(v, 0.5 + (ORBI_FACE_SCALE * x + fx) / 35, 0.5 + (ORBI_FACE_SCALE * y + fy) / 35);
    }
    uv.needsUpdate = true;
}

// Places and sizes the cheek, blending from the Happy slanted oval to the Excited big round one, then refreshes its colour mapping.
function placeCheek(data, index, amt, scleraScale) {
    const cheek = data.happyCheek;
    const k = cheekShapeCur;
    const sign = index === 0 ? -1 : 1;
    const eyeR = 1.3 * scleraScale;
    const roundScale = eyeR * EXCITED_CHEEK_SIZE / 0.6;
    const grown = Math.max(0.0001, amt);
    cheek.position.x = THREE.MathUtils.lerp(sign * HAPPY_CHEEK_X, sign * EXCITED_CHEEK_X * eyeR, k);
    cheek.position.y = THREE.MathUtils.lerp(HAPPY_CHEEK_Y, EXCITED_CHEEK_Y * eyeR, k);
    cheek.rotation.z = THREE.MathUtils.lerp(index === 0 ? HAPPY_CHEEK_ANGLE : -HAPPY_CHEEK_ANGLE, 0, k);
    cheek.scale.set((index === 0 ? 1 : -1) * THREE.MathUtils.lerp(1, roundScale, k) * grown, THREE.MathUtils.lerp(HAPPY_CHEEK_HEIGHT, roundScale, k) * grown, 1);
    updateCheekUvs(data);
}
EXPRESSIONS.excited = {
    lens: 1, happyEyes: true, starSparkles: true, pupilY: 0, browY: EXCITED_BROW_Y, browRot: 0, showHighlights: false,
    mouth: excitedMouth, bulge: EXCITED_BULGE, bigPupil: EXCITED_PUPIL, glow: EXCITED_GLOW, growSeconds: EXCITED_GROW_SECONDS,
    noMouseTrack: true, roundCheeks: true, eyeSpread: EXCITED_EYE_SPREAD, sparkSize: EXCITED_SPARK_SIZE, starPinch: EXCITED_SPARK_PINCH, blinkDelay: [8000, 13000],
    left: { pupilX: 0 }, right: { pupilX: 0 }
};

const excitedLook = { x: 0, y: 0 };
function applyExcitedLook() {
    const px = THREE.MathUtils.clamp(excitedLook.x, -1, 1) * EXCITED_LOOK_X;
    const py = THREE.MathUtils.clamp(excitedLook.y, -1, 1) * EXCITED_LOOK_Y;
    const r = EXPRESSIONS.excited;
    r.pupilY = py;
    r.left.pupilX = px;
    r.right.pupilX = px;
    if (currentExpressionName === 'excited') eyeExpressionController.setEyeTargets(composeEyeTargets());
}
function prepareExcitedLook(name, opts) {
    if (opts && Array.isArray(opts.look)) {
        excitedLook.x = Number(opts.look[0]) || 0;
        excitedLook.y = Number(opts.look[1]) || 0;
    } else if (name !== currentExpressionName) {
        excitedLook.x = EXCITED_LOOK_DEFAULT_X;
        excitedLook.y = EXCITED_LOOK_DEFAULT_Y;
    }
    applyExcitedLook();
}

// Test helper: gets excited, holds, then goes back to Neutral by itself (unless another face was chosen meanwhile).
let excitedToken = 0;
function playExcited(opts) {
    excitedToken += 1;
    const mine = excitedToken;
    setExpression('excited', opts);
    setTimeout(() => {
        if (mine === excitedToken && currentExpressionName === 'excited') setExpression('neutral');
    }, EXCITED_HOLD_MS);
}
window.orbiExcited = Object.freeze({
    play: (opts) => playExcited(opts)
});
// Key E: Excited.
window.addEventListener('keydown', (event) => {
    if (event.key !== 'e' && event.key !== 'E') return;
    playExcited();
});

// ==========================================================
// JOY: HAPPY AND EXCITED ARE ONE FACE
// A single level from 0 to 1 says how far the joy goes. Level 0 is Happy and level 1 is Excited, the full crescent eyes. Any level in between is a joy face of its own.
// Everything that changes with the level (eye width, pupils, sparkles, cheeks, brow lift and length, eye spread) follows one eased value, so going up grows the face and going down plays it in reverse.
// Call it with the name joy and options level, look (x and y from -1 to 1, x right, y up) and drift. The names happy and excited still work and are level 0 and level 1.
// CHEEK_X_LOW and CHEEK_Y_LOW are where the round cheek sits at level 0, in eye radii from the eye centre (outward and down). It slides to the Excited place as the level rises. Lower Y = covers less.
// BROW_LONG is how much longer the brows get at level 1. EASE_SPEED is how fast the face follows a change of level (lower = slower).
// ==========================================================
const JOY_CHEEK_X_LOW = 0.85;
const JOY_CHEEK_Y_LOW = -1.45;
const EXCITED_BROW_LONG = 0.6;
const JOY_EASE_SPEED = 2.2;

let joyCur = 0;
let joyLevelSet = 0.5;

// The joy mouth is a blend of the Happy smile and the Excited oval. Happy and Excited each have a fixed one, the joy face has one that follows the level.
const joyShapeLow = MOUTH_SHAPES.get(happyMesh);
const joyShapeHigh = MOUTH_SHAPES.get(excitedMouth);
function joyShapeAt(level) {
    const out = {};
    MOUTH_KEYS.forEach((k) => { out[k] = THREE.MathUtils.lerp(joyShapeLow[k], joyShapeHigh[k], level); });
    return out;
}
const joyMouthHappy = new THREE.Group();
const joyMouthExcited = new THREE.Group();
const joyMouthDyn = new THREE.Group();
const joyDynShape = joyShapeAt(0.5);
MOUTH_SHAPES.set(joyMouthHappy, joyShapeAt(0));
MOUTH_SHAPES.set(joyMouthExcited, joyShapeAt(1));
MOUTH_SHAPES.set(joyMouthDyn, joyDynShape);

function makeJoyRecipe(level, mouthGroup) {
    const L = THREE.MathUtils.clamp(level, 0, 1);
    return {
        lens: 1, happyEyes: true, pupilY: 0, browY: 0, browRot: 0, showHighlights: false,
        mouth: mouthGroup, glow: THREE.MathUtils.lerp(1, EXCITED_GLOW, L),
        growSeconds: THREE.MathUtils.lerp(BIG_EYE_GROW_SECONDS, EXCITED_GROW_SECONDS, L),
        joyLevel: L, starPinch: EXCITED_SPARK_PINCH, noMouseTrack: L >= 0.5,
        blinkDelay: [THREE.MathUtils.lerp(5000, 8000, L), THREE.MathUtils.lerp(9000, 13000, L)],
        left: { pupilX: 0 }, right: { pupilX: 0 }
    };
}
EXPRESSIONS.happy = makeJoyRecipe(0, joyMouthHappy);
EXPRESSIONS.excited = makeJoyRecipe(1, joyMouthExcited);
EXPRESSIONS.joy = makeJoyRecipe(0.5, joyMouthDyn);

// Sets the level of the joy face (when options carry one) and rebuilds its numbers and mouth.
function applyJoyLevel(opts) {
    if (opts && opts.level !== undefined) joyLevelSet = THREE.MathUtils.clamp(Number(opts.level) || 0, 0, 1);
    const r = makeJoyRecipe(joyLevelSet, joyMouthDyn);
    Object.keys(r).forEach((k) => {
        if (k !== 'left' && k !== 'right') EXPRESSIONS.joy[k] = r[k];
    });
    const s = joyShapeAt(joyLevelSet);
    MOUTH_KEYS.forEach((k) => { joyDynShape[k] = s[k]; });
}

// Where the pupils look, shared by Happy, Excited and the joy face.
const joyLook = { x: 0, y: 0 };
function applyJoyLook() {
    const px = THREE.MathUtils.clamp(joyLook.x, -1, 1) * EXCITED_LOOK_X;
    const py = THREE.MathUtils.clamp(joyLook.y, -1, 1) * EXCITED_LOOK_Y;
    ['happy', 'excited', 'joy'].forEach((n) => {
        const r = EXPRESSIONS[n];
        r.pupilY = py;
        r.left.pupilX = px;
        r.right.pupilX = px;
    });
    if (currentExpressionName === 'happy' || currentExpressionName === 'excited' || currentExpressionName === 'joy') {
        eyeExpressionController.setEyeTargets(composeEyeTargets());
    }
}
function prepareJoyLook(name, opts) {
    if (opts && Array.isArray(opts.look)) {
        joyLook.x = Number(opts.look[0]) || 0;
        joyLook.y = Number(opts.look[1]) || 0;
    } else if (name !== currentExpressionName) {
        joyLook.x = 0;
        joyLook.y = (name === 'excited') ? EXCITED_LOOK_DEFAULT_Y : ((name === 'joy') ? EXCITED_LOOK_DEFAULT_Y * joyLevelSet : 0);
    }
    applyJoyLook();
}

// The round cheek, the same for every level. It slides from a small bite at the lower outer corner of the eye (level 0) to the crescent position (level 1).
function placeJoyCheek(data, index, amt, scleraScale) {
    const cheek = data.happyCheek;
    const sign = index === 0 ? -1 : 1;
    const eyeR = 1.3 * scleraScale;
    const roundScale = eyeR * EXCITED_CHEEK_SIZE / 0.6;
    const grown = Math.max(0.0001, amt);
    cheek.position.x = sign * THREE.MathUtils.lerp(JOY_CHEEK_X_LOW, EXCITED_CHEEK_X, joyCur) * eyeR;
    cheek.position.y = THREE.MathUtils.lerp(JOY_CHEEK_Y_LOW, EXCITED_CHEEK_Y, joyCur) * eyeR;
    cheek.rotation.z = 0;
    cheek.scale.set((index === 0 ? 1 : -1) * roundScale * grown, roundScale * grown, 1);
    updateCheekUvs(data);
}

// Console and key tests. Key G steps through the levels 0, 0.25, 0.5, 0.75, 1 and then Neutral.
window.orbiJoy = Object.freeze({
    set: (level, opts) => setExpression('joy', Object.assign({}, opts || {}, { level: level })),
    level: () => joyCur
});
let joyKeyStep = -1;
window.addEventListener('keydown', (event) => {
    if (event.key !== 'g' && event.key !== 'G') return;
    joyKeyStep = (joyKeyStep + 1) % 6;
    if (joyKeyStep === 5) setExpression('neutral');
    else setExpression('joy', { level: joyKeyStep * 0.25 });
});// Key K: wink. Pressing it again flips the eye that closes.
window.addEventListener('keydown', (event) => {
    if (event.key !== 'k' && event.key !== 'K') return;
    if (currentExpressionName === 'winkLeft') playWink({ side: 'right' });
    else if (currentExpressionName === 'winkRight') playWink({ side: 'left' });
    else playWink();
});

// ==========================================================
// HOT FACE
// One heat level from 0 to 1 (eased, like the joy level) drives everything. Level 0 is just warm: tired half-lidded eyes, sagging brows, low pupils, a flat wobbly mouth.
// The middle levels have heavier lids and the face sinks lower. Level 1 is melting: the mouth opens into the flat panting mouth with the tongue, it pulses, and the face sways slowly.
// It never blinks, and neither the mouse nor the face lean moves the pupils. Call it with the name hot and the option level. Console: orbiHeat.set(0.8). Key T steps through the levels and then Neutral.
// EASE_SPEED is how fast the face follows a change of level (lower = slower). SAG is how far the whole face sinks at level 1 (face units). SWAY and SWAY_SPEED are the slow side to side sway while melting.
// LID_LOW and LID_HIGH are the lid closure at level 0 and at level 1. PUPIL_LOW and PUPIL_HIGH are how low the pupils sit (negative = down).
// MOUTH_OPEN_FROM and MOUTH_OPEN_TO are the levels between which the mouth goes from the flat line to the open panting mouth. MOUTH_FLAT_* shape the flat mouth.
// WOBBLE is how much the flat mouth shivers. PANT is how much the open mouth pulses and PANT_SPEED how fast.
// ==========================================================
const HEAT_EASE_SPEED = 2.2;
const HEAT_SAG = 0.25;
const HEAT_SWAY = 0.15;
const HEAT_SWAY_SPEED = 0.9;
const HEAT_LID_LOW = 0.25;
const HEAT_LID_HIGH = 0.55;
const HEAT_PUPIL_LOW = -0.15;
const HEAT_PUPIL_HIGH = -0.3;
const HEAT_MOUTH_OPEN_FROM = 0.6;
const HEAT_MOUTH_OPEN_TO = 0.85;
const HEAT_MOUTH_FLAT_LEN = 0.9;
const HEAT_MOUTH_FLAT_CURVE = 0.1;
const HEAT_MOUTH_FLAT_THICK = 0.15;
// Open panting mouth: an ellipse. It is a circle of half height OPEN_HALF, stretched sideways by STRETCH (1 = a circle, 1.6 = wider than tall).
const HEAT_MOUTH_STRETCH = 1;
const HEAT_MOUTH_OPEN_HALF = 0.5;
// Panting tongue: TONGUE_W and TONGUE_H stretch it (1 = the crying tongue size). TONGUE_COLOR is the pink it fades to as the heat rises.
const HEAT_TONGUE_W = 2;
const HEAT_TONGUE_H = 1.4;
const HEAT_TONGUE_COLOR = new THREE.Color(0xE57A8A);
const HEAT_WOBBLE = 0.2;
const HEAT_PANT = 0.3;
const HEAT_PANT_SPEED = 2.2;

let heatCur = 0;
let heatLevelSet = 0.5;
let heatSagY = 0;
let heatSwayX = 0;

// The hot mouth is the flat panting mouth (with the tongue) that opens out of a flat line. yawnOpenTarget carries the opening, like it does for crying.
const hotMouth = new THREE.Group();
const hotOpenShape = { len: 0, curve: 0, angle: 0, hwTop: HEAT_MOUTH_OPEN_HALF, hwBottom: HEAT_MOUTH_OPEN_HALF, p: 1, x: 0, y: -0.1 };
const hotFlatShape = { len: HEAT_MOUTH_FLAT_LEN, curve: HEAT_MOUTH_FLAT_CURVE, angle: 0, hwTop: HEAT_MOUTH_FLAT_THICK / 2, hwBottom: HEAT_MOUTH_FLAT_THICK / 2, p: 1, x: 0, y: -0.05 };
MOUTH_SHAPES.set(hotMouth, Object.assign({}, hotOpenShape, { openable: true, tongue: 0, tongueDown: true, dot: hotFlatShape }));

function makeHeatRecipe(level) {
    const L = THREE.MathUtils.clamp(level, 0, 1);
    const lid = THREE.MathUtils.lerp(HEAT_LID_LOW, HEAT_LID_HIGH, L);
    const pupil = THREE.MathUtils.lerp(HEAT_PUPIL_LOW, HEAT_PUPIL_HIGH, L);
    const open = THREE.MathUtils.clamp((L - HEAT_MOUTH_OPEN_FROM) / (HEAT_MOUTH_OPEN_TO - HEAT_MOUTH_OPEN_FROM), 0, 1);
    return {
        lens: 1, happyEyes: false, pupilY: pupil, browY: 0, browRot: 0, showHighlights: false,
        mouth: hotMouth, mouthOpen: open, noBlink: true, noMouseTrack: true, glanceScale: 0, heatLevel: 0.1 + 0.9 * L,
        browBend: { curve: -(0.1 + 0.3 * L), outer: -(0.05 + 0.15 * L) },
        left: { lidClosure: lid, pupilX: 0 },
        right: { lidClosure: lid, pupilX: 0 }
    };
}
EXPRESSIONS.hot = makeHeatRecipe(0.5);

// Sets the level of the hot face (when options carry one) and rebuilds its numbers.
function applyHeatLevel(opts) {
    if (opts && opts.level !== undefined) heatLevelSet = THREE.MathUtils.clamp(Number(opts.level) || 0, 0, 1);
    const r = makeHeatRecipe(heatLevelSet);
    Object.keys(r).forEach((k) => { EXPRESSIONS.hot[k] = r[k]; });
}

// Runs every frame: eases the heat level, works out the sag and the sway of the face, and shivers or pulses the mouth.
function updateHeat(time, delta) {
    const goal = currentTarget.heatLevel || 0;
    heatCur = THREE.MathUtils.damp(heatCur, goal, HEAT_EASE_SPEED, delta);
    if (Math.abs(heatCur - goal) < 0.0005) heatCur = goal;
    const melt = THREE.MathUtils.clamp((heatCur - 0.5) / 0.5, 0, 1);
    heatSagY = heatCur * HEAT_SAG;
    heatSwayX = Math.sin(time * HEAT_SWAY_SPEED) * HEAT_SWAY * melt;
    if (heatCur < 0.01) return;
    const open = THREE.MathUtils.clamp(yawnOpenCurrent, 0, 1);
    const flat = (1 - open) * heatCur;
    const pant = open * heatCur;
    mouthFx.qx *= 1 + (HEAT_MOUTH_STRETCH - 1) * open;
    mouthFx.qx *= 1 + HEAT_WOBBLE * 0.4 * flat * Math.sin(time * 5.3);
    const heatZoom = 1 + HEAT_PANT * pant * Math.sin(time * HEAT_PANT_SPEED);
    mouthFx.qx *= heatZoom;
    mouthFx.qy *= (1 + HEAT_WOBBLE * flat * Math.sin(time * 8.1)) * heatZoom;
}

window.orbiHeat = Object.freeze({
    set: (level, opts) => setExpression('hot', Object.assign({}, opts || {}, { level: level })),
    level: () => heatCur,
    isOn: () => currentExpressionName === 'hot'
});
// Key T steps through the levels 0, 0.25, 0.5, 0.75, 1 and then Neutral.
let heatKeyStep = -1;
window.addEventListener('keydown', (event) => {
    if (event.key !== 't' && event.key !== 'T') return;
    heatKeyStep = (heatKeyStep + 1) % 6;
    if (heatKeyStep === 5) setExpression('neutral');
    else setExpression('hot', { level: heatKeyStep * 0.25 });
});

// ==========================================================
// FACE TINT AND COLD FACE
// The face gradient is redrawn as a smooth blend toward red while the heat level is up, and toward blue while the cold level is up. The face, the lid masks and the cheeks share the one texture, so they all follow.
// COLD FACE: one cold level from 0 to 1 (eased) drives it. Narrow tense eyes, small pupils, worried brows, a small tight mouth that chatters, and the whole face shivers in short bursts. It never blinks.
// Call it with the name cold and the option level. Console: orbiCold.set(0.8). Key R steps through the levels and then Neutral.
// HEAT_TINT and COLD_TINT are how far the colour goes at full level (1 = all the way). COLD_EASE_SPEED is how fast the face follows a change of level.
// COLD_LID_LOW and COLD_LID_HIGH are the lid closure at level 0 and at level 1. COLD_PUPIL is the pupil size. COLD_MOUTH_* shape the mouth (positive curve = a frown).
// COLD_SHAKE is how far the face trembles, COLD_SHAKE_SPEED how fast, COLD_BURST_SPEED how often the shivers come in bursts. COLD_CHATTER is how much the mouth chatters and COLD_CHATTER_SPEED how fast.
// ==========================================================
const HEAT_TINT = 0.8;
const COLD_TINT = 0.85;
const COLD_EASE_SPEED = 2.2;
const COLD_LID_LOW = 0.2;
const COLD_LID_HIGH = 0.4;
const COLD_PUPIL = 0.9;
const COLD_MOUTH_LEN = 0.8;
const COLD_MOUTH_CURVE = 0.25;
const COLD_MOUTH_THICK = 0.16;
const COLD_SHAKE = 0.06;
const COLD_SHAKE_SPEED = 45;
const COLD_BURST_SPEED = 1.7;
const COLD_CHATTER = 0.4;
const COLD_CHATTER_SPEED = 30;
const FACE_BASE_STOPS = [[255, 215, 0], [255, 165, 0], [204, 85, 0], [51, 17, 0]];
const HEAT_TINT_STOPS = [[255, 60, 40], [230, 45, 20], [170, 25, 8], [60, 8, 4]];
const COLD_TINT_STOPS = [[175, 225, 255], [95, 165, 235], [40, 95, 185], [8, 22, 50]];
const FACE_STOP_AT = [0, 0.4, 0.8, 1];

let coldCur = 0;
let coldLevelSet = 0.5;
let coldShakeX = 0;
let coldShakeY = 0;
const faceGlowCanvas = faceMaterial.map.image;
let faceTintSig = '';

// Redraws the shared face gradient when the red or blue share changes. Runs every frame but only paints while the tint is moving.
function updateFaceTint() {
    const h = THREE.MathUtils.clamp(heatCur, 0, 1) * HEAT_TINT;
    const c = THREE.MathUtils.clamp(coldCur, 0, 1) * COLD_TINT;
    const sig = Math.round(h * 300) + ',' + Math.round(c * 300);
    if (sig === faceTintSig) return;
    faceTintSig = sig;
    const ctx = faceGlowCanvas.getContext('2d');
    const g = ctx.createRadialGradient(512, 512, 50, 512, 512, 800);
    for (let i = 0; i < 4; i += 1) {
        const col = [0, 1, 2].map((k) => {
            let v = FACE_BASE_STOPS[i][k];
            v = v + (HEAT_TINT_STOPS[i][k] - v) * h;
            v = v + (COLD_TINT_STOPS[i][k] - v) * c;
            return Math.round(v);
        });
        g.addColorStop(FACE_STOP_AT[i], 'rgb(' + col.join(',') + ')');
    }
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 1024, 1024);
    faceMaterial.map.needsUpdate = true;
}

const coldMouth = new THREE.Group();
MOUTH_SHAPES.set(coldMouth, { len: COLD_MOUTH_LEN, curve: COLD_MOUTH_CURVE, angle: 0, hwTop: COLD_MOUTH_THICK / 2, hwBottom: COLD_MOUTH_THICK / 2, p: 1, x: 0, y: -0.05 });

function makeColdRecipe(level) {
    const L = THREE.MathUtils.clamp(level, 0, 1);
    const lid = THREE.MathUtils.lerp(COLD_LID_LOW, COLD_LID_HIGH, L);
    return {
        lens: 1, happyEyes: false, pupilY: 0, browY: 0.05, browRot: -(0.15 + 0.2 * L), showHighlights: false,
        mouth: coldMouth, noBlink: true, noMouseTrack: true, glanceScale: 0, pupilScale: COLD_PUPIL, coldLevel: 0.1 + 0.9 * L,
        left: { lidClosure: lid, pupilX: 0 },
        right: { lidClosure: lid, pupilX: 0 }
    };
}
EXPRESSIONS.cold = makeColdRecipe(0.5);

// Sets the level of the cold face (when options carry one) and rebuilds its numbers.
function applyColdLevel(opts) {
    if (opts && opts.level !== undefined) coldLevelSet = THREE.MathUtils.clamp(Number(opts.level) || 0, 0, 1);
    const r = makeColdRecipe(coldLevelSet);
    Object.keys(r).forEach((k) => { EXPRESSIONS.cold[k] = r[k]; });
}

// Runs every frame: eases the cold level, shivers the whole face in bursts, and chatters the mouth.
function updateCold(time, delta) {
    const goal = currentTarget.coldLevel || 0;
    coldCur = THREE.MathUtils.damp(coldCur, goal, COLD_EASE_SPEED, delta);
    if (Math.abs(coldCur - goal) < 0.0005) coldCur = goal;
    coldShakeX = 0;
    coldShakeY = 0;
    if (coldCur < 0.01) return;
    const burst = 0.65 + 0.35 * Math.sin(time * COLD_BURST_SPEED);
    const amp = COLD_SHAKE * coldCur * burst;
    coldShakeX = amp * (Math.sin(time * COLD_SHAKE_SPEED) + 0.5 * Math.sin(time * COLD_SHAKE_SPEED * 1.7 + 1.3));
    coldShakeY = amp * 0.35 * Math.sin(time * COLD_SHAKE_SPEED * 1.3 + 0.6);
    mouthFx.qx *= 1 + COLD_CHATTER * 0.5 * coldCur * Math.sin(time * COLD_CHATTER_SPEED);
    mouthFx.qy *= 1 + COLD_CHATTER * coldCur * Math.sin(time * COLD_CHATTER_SPEED * 1.1);
}

window.orbiCold = Object.freeze({
    set: (level, opts) => setExpression('cold', Object.assign({}, opts || {}, { level: level })),
    level: () => coldCur,
    isOn: () => currentExpressionName === 'cold'
});
// Key R steps through the levels 0, 0.25, 0.5, 0.75, 1 and then Neutral.
let coldKeyStep = -1;
window.addEventListener('keydown', (event) => {
    if (event.key !== 'r' && event.key !== 'R') return;
    coldKeyStep = (coldKeyStep + 1) % 6;
    if (coldKeyStep === 5) setExpression('neutral');
    else setExpression('cold', { level: coldKeyStep * 0.25 });
});

// ==========================================================
// WHOOPS
// The "oops, I did that" look. Half-lidded eyes that glance away and a little down, worried brows with the inner ends up, and a short lopsided smirk that wobbles like an embarrassed grin.
// The blush comes from orbi-extras.js. It never blinks, and the mouse does not move the pupils. Call it with the name whoops and the option side (left or right, the side the glance and the smirk lean to; none keeps the current one or picks at random).
// Key O plays it and pressing O again flips the side. Console: orbiWhoops.play({ side: 'left' }).
// LID is how far the upper lids drop. PUPIL_DOWN is how low the pupils sit (negative = down). LOOK_X is how far they glance sideways. BROW_TILT is how much the inner brow ends rise.
// MOUTH_* shape the smirk (negative curve = a smile, TILT turns it, X moves it sideways). WOBBLE is how much the mouth shivers and WOBBLE_SPEED how fast. HOLD_MS is how long the key test holds it.
// ==========================================================
const WHOOPS_LID = 0.28;
const WHOOPS_PUPIL_DOWN = -0.2;
const WHOOPS_LOOK_X = 0.3;
const WHOOPS_BROW_TILT = 0.25;
const WHOOPS_MOUTH_LEN = 0.9;
const WHOOPS_MOUTH_CURVE = -0.5;
const WHOOPS_MOUTH_TILT = 0.2;
const WHOOPS_MOUTH_THICK = 0.14;
const WHOOPS_MOUTH_X = 0.1;
const WHOOPS_WOBBLE = 0.12;
const WHOOPS_WOBBLE_SPEED = 9;
const WHOOPS_HOLD_MS = 3000;

let whoopsSide = 1;
const whoopsMouth = new THREE.Group();
MOUTH_SHAPES.set(whoopsMouth, { len: WHOOPS_MOUTH_LEN, curve: WHOOPS_MOUTH_CURVE, angle: WHOOPS_MOUTH_TILT, hwTop: WHOOPS_MOUTH_THICK / 2, hwBottom: WHOOPS_MOUTH_THICK / 2, p: 1, x: WHOOPS_MOUTH_X, y: -0.05 });
EXPRESSIONS.whoops = {
    lens: 1, happyEyes: false, pupilY: WHOOPS_PUPIL_DOWN, browY: 0, browRot: -WHOOPS_BROW_TILT, showHighlights: false,
    mouth: whoopsMouth, noBlink: true, noMouseTrack: true, glanceScale: 0,
    left: { lidClosure: WHOOPS_LID, pupilX: WHOOPS_LOOK_X },
    right: { lidClosure: WHOOPS_LID, pupilX: WHOOPS_LOOK_X }
};

// Picks the side (from the options, else keeps the current one while Whoops shows, else random) and turns the glance and the smirk that way.
function applyWhoops(opts) {
    if (opts && opts.side === 'left') whoopsSide = -1;
    else if (opts && opts.side === 'right') whoopsSide = 1;
    else if (currentExpressionName !== 'whoops') whoopsSide = Math.random() < 0.5 ? -1 : 1;
    const r = EXPRESSIONS.whoops;
    r.left.pupilX = whoopsSide * WHOOPS_LOOK_X;
    r.right.pupilX = whoopsSide * WHOOPS_LOOK_X;
    const shape = MOUTH_SHAPES.get(whoopsMouth);
    shape.angle = whoopsSide * WHOOPS_MOUTH_TILT;
    shape.x = whoopsSide * WHOOPS_MOUTH_X;
    if (currentExpressionName === 'whoops') eyeExpressionController.setEyeTargets(composeEyeTargets());
}

// Runs every frame: shivers the mouth a little while Whoops shows.
function updateWhoops(time) {
    if (currentExpressionName !== 'whoops') return;
    mouthFx.qy *= 1 + WHOOPS_WOBBLE * Math.sin(time * WHOOPS_WOBBLE_SPEED);
    mouthFx.qx *= 1 + WHOOPS_WOBBLE * 0.5 * Math.sin(time * WHOOPS_WOBBLE_SPEED * 0.8 + 1);
}

let whoopsToken = 0;
function playWhoops(opts) {
    whoopsToken += 1;
    const mine = whoopsToken;
    setExpression('whoops', opts);
    setTimeout(() => {
        if (mine === whoopsToken && currentExpressionName === 'whoops') setExpression('neutral');
    }, WHOOPS_HOLD_MS);
}
window.orbiWhoops = Object.freeze({
    play: (opts) => playWhoops(opts)
});
window.addEventListener('keydown', (event) => {
    if (event.key !== 'o' && event.key !== 'O') return;
    if (currentExpressionName === 'whoops') playWhoops({ side: whoopsSide > 0 ? 'left' : 'right' });
    else playWhoops();
});

// Curious is the name used by the keys and the AI. It turns into the left or right version here, where the side is the eye that narrows.
function resolveCurious(name, opts) {
    if (name !== 'curious') return name;
    if (opts && opts.side === 'left') return 'curiousLeft';
    if (opts && opts.side === 'right') return 'curiousRight';
    if (currentExpressionName === 'curiousLeft' || currentExpressionName === 'curiousRight') return currentExpressionName;
    return Math.random() < 0.5 ? 'curiousLeft' : 'curiousRight';
}

// Sphere-style brightness channel. Eases slowly so waking and sleeping feel gradual.
const GLOW_SMOOTHNESS = 2.5;
const BLOOM_BASE_STRENGTH = 0.5;
const BLOOM_GLOW_BOOST = 0;
const SCLERA_BASE_COLOR = new THREE.Color(0xF2F2F2);
const HIGHLIGHT_BASE_COLOR = new THREE.Color(0xE0E0E0);
let glowTarget = 1;
let glowCurrent = 1;
// --- Arched eyebrow (Surprised): a thick arc concentric with the eye, with round ends ---
const ARCH_BROW_RADIUS = 1.62;     // centreline radius around the eye centre
const ARCH_BROW_SPAN = 0.96;       // half-angle in radians (about 55 degrees)
const ARCH_BROW_THICKNESS = 0.5;
const ARCH_BROW_OUTWARD = 0.1;     // shifts the arc slightly toward the outer side of the face

function createArchBrowGeometry(index) {
    const steps = 40;
    const capSteps = 14;
    const R = ARCH_BROW_RADIUS;
    const r = ARCH_BROW_THICKNESS / 2;
    const cy = -BLINK_BROW_BASE_Y; // arc centre = eye centre (the brow mesh sits BLINK_BROW_BASE_Y above it)
    const a0 = Math.PI / 2 + ARCH_BROW_SPAN; // left end
    const a1 = Math.PI / 2 - ARCH_BROW_SPAN; // right end
    const angleAt = (i) => a0 + (a1 - a0) * (i / steps);

    const shape = new THREE.Shape();
    shape.moveTo((R + r) * Math.cos(a0), cy + (R + r) * Math.sin(a0));
    for (let i = 1; i <= steps; i += 1) {
        const a = angleAt(i);
        shape.lineTo((R + r) * Math.cos(a), cy + (R + r) * Math.sin(a));
    }
    const e1x = R * Math.cos(a1);
    const e1y = cy + R * Math.sin(a1);
    for (let k = 1; k < capSteps; k += 1) {
        const phi = a1 - (k / capSteps) * Math.PI;
        shape.lineTo(e1x + r * Math.cos(phi), e1y + r * Math.sin(phi));
    }
    for (let i = steps; i >= 0; i -= 1) {
        const a = angleAt(i);
        shape.lineTo((R - r) * Math.cos(a), cy + (R - r) * Math.sin(a));
    }
    const e0x = R * Math.cos(a0);
    const e0y = cy + R * Math.sin(a0);
    for (let k = 1; k < capSteps; k += 1) {
        const phi = a0 + Math.PI - (k / capSteps) * Math.PI;
        shape.lineTo(e0x + r * Math.cos(phi), e0y + r * Math.sin(phi));
    }

    const geometry = new THREE.ShapeGeometry(shape);
    // Place the arc over its own eye: the brow mesh already sits at the standard brow offset.
    const side = index === 0 ? -1 : 1;
    const meshShift = side * (BROW_OUTER_END - BROW_LENGTH / 2);
    geometry.translate(side * ARCH_BROW_OUTWARD - meshShift, 0, 0);
    return geometry;
}
const archBrowGeometries = [createArchBrowGeometry(0), createArchBrowGeometry(1)];
const squareBrowGeometry = new THREE.PlaneGeometry(BROW_LENGTH, BROW_THICKNESS);
let browLockTarget = 0;
let browLockCurrent = 0;
let browXTargetL = BROW_X_DEFAULT;
let browXTargetR = BROW_X_DEFAULT;
let browXCurrentL = BROW_X_DEFAULT;
let browXCurrentR = BROW_X_DEFAULT;
let lidLineTarget = 0;
let lidLineCurrent = 0;
let pupilScaleTarget = 1;
let pupilScaleCurrent = 1;

let currentTarget = EXPRESSIONS.neutral;
let currentExpressionName = 'neutral';

function syncEyeStyle(side) {
    const index = side === 'left' ? 0 : 1;
    const data = eyeData[index];
    const isHappy =
        eyeExpressionController.getTarget(side).eyeStyle === 'happy';

    data.normalEye.visible = true;
    data.pupilGroup.visible = true;
    data.brow.visible = true;
    data.upperLid.mesh.visible = true;
    data.happyGroup.visible = true;
    data.happyUpperArc.visible = false;
}
function setExpressionNow(name) {
    if (!EXPRESSIONS[name]) return;
    if (!sequenceInternal) {
        sequenceToken += 1;
        sequenceRunning = false;
        endSequenceEffects();
    }
    seqEye.left = {};
    seqEye.right = {};
    pupilScaleSpeed = 10;

    // Drift: a face change can carry a direction; any other face change eases the face back to centre.
    if (nextDrift) {
        driftTX = THREE.MathUtils.clamp(nextDrift[0], -1, 1);
        driftTY = THREE.MathUtils.clamp(nextDrift[1], -1, 1);
    } else if (name !== currentExpressionName) {
        driftTX = 0;
        driftTY = 0;
    }
    nextDrift = null;
    currentTarget = EXPRESSIONS[name];
    currentExpressionName = name;
    blinkLockUntil = Date.now() + BLINK_LOCKOUT_AFTER_EXPRESSION_MS;
    blinkResetPending = true;

    mouthGroup.children.forEach(m => m.visible = false);
    currentTarget.mouth.visible = true;
    setMouthTarget(currentTarget.mouth);
    if (currentTarget.mouth === curiousMesh) MOUTH_SHAPES.get(curiousMesh).x = (currentTarget.curiousFlat === 'left' ? 1 : -1) * CURIOUS_MOUTH_X;

    const eyeStyle = currentTarget.happyEyes ? 'happy' : 'normal';

    // Shared values first; optional per-eye overrides (left / right) win.
    const leftBase = {
        lidClosure: 0,
        browY: currentTarget.browY,
        browRotation: -currentTarget.browRot,
        pupilX: 0,
        pupilY: currentTarget.pupilY,
        ...morphFields(currentTarget), eyeStyle
    };
    const rightBase = {
        lidClosure: 0,
        browY: currentTarget.browY,
        browRotation: currentTarget.browRot,
        pupilX: 0,
        pupilY: currentTarget.pupilY,
        ...morphFields(currentTarget), eyeStyle
    };

    eyeExpressionController.setEyeTargets({
        left:  { ...leftBase,  ...(currentTarget.left  || {}) },
        right: { ...rightBase, ...(currentTarget.right || {}) }
    });

    syncEyeStyle('left');
    syncEyeStyle('right');

    eyeData.forEach(data => {
        data.highlights.visible = true;
        data.happyCheek.visible = true;
        data.happySparkles.visible = true;
        data.sparkleDots.forEach((dot) => { dot.visible = true; });
        data.sparkleStars.visible = true;
        data.brow.renderOrder = 4;
    });

    glowTarget = (currentTarget.glow !== undefined) ? currentTarget.glow : 1;

    const browXBoth = (currentTarget.browX !== undefined) ? currentTarget.browX : BROW_X_DEFAULT;
    browXTargetL = (currentTarget.browXLeft !== undefined) ? currentTarget.browXLeft : browXBoth;
    browXTargetR = (currentTarget.browXRight !== undefined) ? currentTarget.browXRight : browXBoth;
    browLockTarget = currentTarget.browLock || 0;
    setBrowBendTargets(currentTarget);
    lidLineTarget = currentTarget.lidLine || 0;
    pupilScaleTarget = currentTarget.pupilScale || 1;
    happyFx.pupilT = currentTarget.bigPupil || 1;
    yawnOpenTarget = currentTarget.mouthOpen || 0;
    tearsTarget = currentTarget.tears ? 1 : 0;
    zTarget = currentTarget.sleepZ ? 1 : 0;
    browSquareTarget = currentTarget.squareBrows ? 1 : 0;
    eyeData.forEach(data => {
        if (!data.roundBrowGeometry) data.roundBrowGeometry = data.brow.geometry;
        data.brow.geometry = currentTarget.archBrows ? archBrowGeometries[eyeData.indexOf(data)] : data.roundBrowGeometry;
    });
}

window.addEventListener('keydown', (event) => {
    if (event.key === '1') setExpression('neutral');

if (event.key === '2') setExpression('happy');
    if (event.key === '3') setExpression('surprised');
    if (event.key === '4') setExpression('sad');
    if (event.key === '5') setExpression('pity');
    if (event.key === '6') setExpression('grumpy');
    if (event.key === '7') setExpression('judging');
    if (event.key === '8') setExpression('unamused');
    if (event.key === '9') setExpression('sleepy');
});

setExpression('neutral');

// Which look the yawn mouth uses: 'droplet', 'flat' or 'random'. The AI will later choose this itself.
let yawnLook = 'random';
function pickYawnRecipe() {
    const look = (yawnLook === 'random') ? (Math.random() < 0.5 ? 'droplet' : 'flat') : yawnLook;
    return look === 'flat' ? 'yawnFlat' : 'yawn';
}
window.orbiYawnLook = Object.freeze({
    set: (look) => { yawnLook = look; },
    get: () => yawnLook
});
// ==========================================================
// FACE TRANSITIONS (Patch N)
// Most things already ease between faces. Pieces that cannot ease, such as normal eyes to big-pupil eyes, sparkles, stars, highlights and brow shapes,
// change behind a quick natural blink instead of popping. setExpression is now this smart version. setExpressionNow is the plain instant one.
// ==========================================================
function needsMaskedSwap(a, b) {
    return !!a.happyEyes !== !!b.happyEyes
        || !!a.starSparkles !== !!b.starSparkles
        || !!a.noSparkles !== !!b.noSparkles
        || !!a.roundBrows !== !!b.roundBrows
        || !!a.squareBrows !== !!b.squareBrows
        || !!a.archBrows !== !!b.archBrows
        || !!a.showHighlights !== !!b.showHighlights;
}

function flushPendingFace() {
    if (!pendingFace) return;
    const name = pendingFace;
    const internal = pendingInternal;
    const after = pendingAfter;
    pendingFace = null;
    pendingInternal = false;
    pendingAfter = null;
    if (!internal) {
        setExpressionNow(name);
        return;
    }
    sequenceInternal = true;
    try {
        setExpressionNow(name);
        if (after) after();
    } finally {
        sequenceInternal = false;
    }
}

function startTransitionBlink() {
    transitionBlinkActive = true;
    if (blinkPhase !== 'open') return;
    blinkPhase = 'closing';
    blinkDirection = 'closing';
    blinkPhaseStartedAt = Date.now();
}

function setExpression(name, opts) {
    name = resolveCurious(name, opts);
    if (name === 'curiousLeft' || name === 'curiousRight') prepareCuriousLook(name, opts);
    name = resolveWink(name, opts);
    if (name === 'winkLeft' || name === 'winkRight') prepareWinkLook(name, opts);
    name = resolveSmirk(name, opts);
    if (name === 'smirkLeft' || name === 'smirkRight') prepareSmirkLook(name, opts);
    if (name === 'joy') applyJoyLevel(opts);
    if (name === 'happy' || name === 'excited' || name === 'joy') prepareJoyLook(name, opts);
    if (name === 'hot') applyHeatLevel(opts);
    if (name === 'cold') applyColdLevel(opts);
    if (name === 'whoops') applyWhoops(opts);
    if (!EXPRESSIONS[name]) return;
    nextDrift = (opts && opts.drift) ? opts.drift : null;
    if (sequenceInternal || name === currentExpressionName || !(wantArrivalBlink(name, opts) || (TRANSITION_BLINK_ENABLED && needsMaskedSwap(currentTarget, EXPRESSIONS[name])))) {
        pendingFace = null;
        setExpressionNow(name);
        return;
    }
    // A manual change cancels any running sequence right away.
    sequenceToken += 1;
    sequenceRunning = false;
    endSequenceEffects();
    pendingFace = name;
    pendingInternal = false;
    arrivalDipOn = wantArrivalBlink(name, opts);
    startTransitionBlink();
    setTimeout(() => { if (pendingFace === name) flushPendingFace(); }, 420);
}

// Neutral to Sleepy: a drowsy drift. The lids sag, a heavy blink, the lids close further, then the Sleepy face with its Z.
function playDrowsy() {
    playSequence([
        { wait: 700, run: () => { setSeqEyes({ lidClosure: 0.25, pupilY: -0.2 }); } },
        { wait: 500, run: () => { setSeqEyes({ lidClosure: 0.9 }); } },
        { wait: 600, run: () => { setSeqEyes({ lidClosure: 0.35, pupilY: -0.25 }); glowTarget = 0.85; } },
        { wait: 900, run: () => { setSeqEyes({ lidClosure: 0.7 }); glowTarget = 0.7; } },
        { wait: 400, run: () => { setExpression('sleepy'); } },
        { wait: 0, run: () => { endSequenceEffects(); } }
    ]);
}

// Special pairs get their own choreography. Any other pair uses the smooth morph.
const TRANSITIONS = {
    'sleepy>neutral': () => playWaking(),
    'neutral>sleepy': () => playDrowsy()
};
// One entry point for the AI: picks the best transition between the current face and the next one.
function goToFace(name, opts) {
    const choreographed = TRANSITIONS[currentExpressionName + '>' + name];
    if (choreographed) choreographed();
    else setExpression(name, opts);
}
window.orbiGo = goToFace;
// Keys for testing: N goes to Neutral and Z goes to Sleepy using the best transition.
window.addEventListener('keydown', (event) => {
    if (event.key === 'n' || event.key === 'N') goToFace('neutral');
    if (event.key === 'z' || event.key === 'Z') goToFace('sleepy');
});

// ==========================================================
// SEQUENCES FOR HAPPY, SURPRISED, PLEADING AND THE SLEEPY YAWN (Patch O)
// Keys: H = Happy, S = Surprised, P = Pleading, Y = Sleepy yawn. The AI calls them through window.orbiSequences.
// maskedFace and seqFace change the face inside a sequence. If the change would pop, a quick blink hides it, and after runs right after the new face is applied.
// ==========================================================
function maskedFace(name, after) {
    pendingFace = name;
    pendingInternal = true;
    pendingAfter = after || null;
    startTransitionBlink();
    setTimeout(() => { if (pendingFace === name) flushPendingFace(); }, 420);
}

// A face with arrivalDip is reached with a fast blink and a small dip of the whole face; the eyes then open slowly as the face rises back.
function arrivalFace(name, after) {
    arrivalDipOn = true;
    maskedFace(name, after);
}

function seqFace(name, after) {
    if (EXPRESSIONS[name].arrivalDip && name !== currentExpressionName) {
        arrivalFace(name, after);
        return;
    }
    if (TRANSITION_BLINK_ENABLED && name !== currentExpressionName && needsMaskedSwap(currentTarget, EXPRESSIONS[name])) {
        maskedFace(name, after);
    } else {
        setExpression(name);
        if (after) after();
    }
}

function happyPulse() {
    happyFx.pulse = 1;
    happyFx.pulsePhase = 0;
}

function happyGaze(x, y) {
    happyFx.gazeTX = x;
    happyFx.gazeTY = y;
}

// Tilts both brows toward the middle by value radians and sets their lift. Positive value = inner ends up.
function setBrowTilt(value, lift) {
    setSeqEyes({ browRotation: value, browY: lift }, 'left');
    setSeqEyes({ browRotation: -value, browY: lift }, 'right');
}

function clearSeqEyes() {
    seqEye.left = {};
    seqEye.right = {};
    eyeExpressionController.setEyeTargets(composeEyeTargets());
}

// Runs every frame: eases the gaze, pupil swell, mouth pop and wobble, and sparkle pulse.
function updateHappyFx(time, delta) {
    const f = happyFx;
    f.gazeX = THREE.MathUtils.damp(f.gazeX, f.gazeTX, 5, delta);
    f.gazeY = THREE.MathUtils.damp(f.gazeY, f.gazeTY, 5, delta);
    f.pupil = THREE.MathUtils.damp(f.pupil, f.pupilT, 4, delta);
    f.pop = THREE.MathUtils.damp(f.pop, f.popT, 10, delta);
    f.wob = THREE.MathUtils.damp(f.wob, f.wobT, 3, delta);
    f.pulse = THREE.MathUtils.damp(f.pulse, 0, 2.2, delta);
    f.pulsePhase += delta * 15;
    const pulseScale = 1 + 0.16 * f.pulse * Math.sin(f.pulsePhase);
    eyeData.forEach((data) => {
        data.happySparkles.scale.setScalar(pulseScale);
        data.happyPupil.scale.setScalar(f.pupil);
    });
    const w = f.wob * Math.sin(time * 21);
    mouthFx.sx = (1 + f.pop) * (1 + 0.1 * w);
    mouthFx.sy = (1 + f.pop) * (1 - 0.1 * w);
}

// Key H: Happy. Wide eyes and a glance up, a blink hides the pop into Happy, three small bounces, two sparkle pulses, a brief glow overshoot.
function playHappy() {
    playSequence([
        { wait: 480, run: () => { seqFace('neutral', () => { setPupilSize(1.22, 12); setSeqEyes({ pupilY: 0.35, browY: 0.2 }); }); } },
        { wait: 420, run: () => { seqFace('happy'); } },
        { wait: 280, run: () => { beginSequenceMotion(0, 0.3); glowTarget = 1.1; happyPulse(); } },
        { wait: 280, run: () => { beginSequenceMotion(0, -0.12); } },
        { wait: 280, run: () => { beginSequenceMotion(0, 0.2); happyPulse(); } },
        { wait: 600, run: () => { beginSequenceMotion(0, 0); glowTarget = 1; } },
        { wait: 0, run: () => { endSequenceEffects(); } }
    ]);
}

// Key S: Surprised. A freeze, then the face snaps in, the mouth pops open, a small recoil, a glow flash that settles.
function playSurprised() {
    playSequence([
        { wait: 320, run: () => { } },
        { wait: 460, run: () => { seqFace('surprised'); } },
        { wait: 420, run: () => { glowTarget = 1.28; happyFx.popT = 0.35; beginSequenceMotion(0, -0.3); } },
        { wait: 380, run: () => { happyFx.popT = 0; glowTarget = 1.1; beginSequenceMotion(0, 0); } },
        { wait: 700, run: () => { } },
        { wait: 0, run: () => { endSequenceEffects(); } }
    ]);
}

// Key P: Pleading. Shy glance down, the brows rise slowly, the pupils swell and the stars twinkle, a look up with a small tilt, the mouth wobbles.
function playPleading(side) {
    const turn = side || pickYawSide();
    eyeExpressionController.setSmoothness(PLEADING_SEQ_SMOOTHNESS);
    playSequence([
        { wait: 900, run: () => { seqFace('pleading', () => { setBrowTilt(0, -0.16); happyGaze(0, -0.22); }); } },
        { wait: 900, run: () => { setBrowTilt(0.05, -0.11); } },
        { wait: 900, run: () => { setBrowTilt(0.11, -0.06); happyFx.pupilT = 1.04; } },
        { wait: 900, run: () => { setBrowTilt(0.18, 0); happyFx.pupilT = 1.06; happyPulse(); } },
        { wait: 700, run: () => { clearSeqEyes(); happyGaze(0, 0.2); headYawTarget = turn * 0.5; happyPulse(); } },
        { wait: 800, run: () => { happyFx.wobT = 1; } },
        { wait: 900, run: () => { happyFx.wobT = 0; } },
        { wait: 600, run: () => { happyGaze(0, 0); happyFx.pupilT = 1; headYawTarget = 0; } },
        { wait: 0, run: () => { endSequenceEffects(); } }
    ]);
}

// Key Y: a yawn that starts and ends on the Sleepy face. It also plays by itself while Sleepy is showing.
function playSleepyYawn(side) {
    const turn = side || pickYawSide();
    const yawnRecipe = pickYawnRecipe();
    playSequence([
        { wait: 500, run: () => { seqFace('sleepy'); } },
        { wait: 600, run: () => { setExpression(yawnRecipe); glowTarget = 0.6; } },
        { wait: YAWN_PEAK_MS, run: () => { yawnOpenTarget = 1; headYawTarget = turn; beginSequenceMotion(0, SEQUENCE_YAWN_LIFT * 0.6); } },
        { wait: YAWN_CLOSE_MS, run: () => { yawnOpenTarget = 0; headYawTarget = 0; beginSequenceMotion(0, 0); } },
        { wait: 500, run: () => { setExpression('sleepy'); } },
        { wait: 0, run: () => { endSequenceEffects(); } }
    ]);
}

let sleepyYawnEnabled = true;
function scheduleSleepyYawn() {
    const gap = (SLEEPY_YAWN_MIN_S + Math.random() * (SLEEPY_YAWN_MAX_S - SLEEPY_YAWN_MIN_S)) * 1000;
    setTimeout(() => {
        if (sleepyYawnEnabled && currentExpressionName === 'sleepy' && !sequenceRunning && !pendingFace) playSleepyYawn();
        scheduleSleepyYawn();
    }, gap);
}
scheduleSleepyYawn();
window.orbiSleepyYawn = Object.freeze({
    set: (on) => { sleepyYawnEnabled = !!on; },
    play: (side) => playSleepyYawn(side)
});

window.addEventListener('keydown', (event) => {
    const k = event.key.toLowerCase();
    if (k === 'h') playHappy();
    if (k === 's') playSurprised();
    if (k === 'p') playPleading();
    if (k === 'y') playSleepyYawn();
});

// Key C jumps to the Crying face.
window.addEventListener('keydown', (event) => {
    if (event.key === 'c' || event.key === 'C') setExpression('crying');
});

// Key Q: Curious. The first press picks the narrowed eye at random. Pressing Q again flips it to the other eye. The AI uses orbiGo with side left or side right.
window.addEventListener('keydown', (event) => {
    if (event.key !== 'q' && event.key !== 'Q') return;
    if (currentExpressionName === 'curiousLeft') goToFace('curious', { side: 'right' });
    else if (currentExpressionName === 'curiousRight') goToFace('curious', { side: 'left' });
    else goToFace('curious');
});
// Hooks for the AI brain: set any face, or play a sequence. side is -1 or 1 for the tilt direction, or leave it out for random.
window.orbiSetExpression = (name, opts) => setExpression(name, opts);
window.orbiSequences = Object.freeze({
    yawn: (side) => playYawn(side),
    waking: (side) => playWaking(side),
    happy: () => playHappy(),
    surprised: () => playSurprised(),
    pleading: (side) => playPleading(side),
    sleepyYawn: (side) => playSleepyYawn(side)
});

// Key minus plays the awake yawn with the flat look (rounded rectangle mouth with a tongue), for testing.
window.addEventListener('keydown', (event) => {
    if (event.key !== '-') return;
    const previous = yawnLook;
    yawnLook = 'flat';
    playYawn();
    yawnLook = previous;
});

// Picks which way the face turns during a yawn. The AI will later choose this itself.
function pickYawSide() {
    return Math.random() < 0.5 ? -1 : 1;
}

function beginSequenceMotion(x, y) {
    if (!SEQUENCE_SCREEN_MOTION) return;
    if (!sequenceMotionOn) {
        sequenceMotionOn = true;
        window.orbiScreenMotion.setEnabled(true);
    }
    window.orbiScreenMotion.moveTo(x, y);
}

// Resets the face turn and the screen motion. Runs when a sequence ends or is cancelled.
function endSequenceEffects() {
    eyeExpressionController.setSmoothness(EYE_EXPRESSION_SMOOTHNESS);
    headYawTarget = 0;
    happyFx.gazeTX = 0;
    happyFx.gazeTY = 0;
    happyFx.pupilT = 1;
    happyFx.popT = 0;
    happyFx.wobT = 0;
    if (sequenceMotionOn) {
        sequenceMotionOn = false;
        window.orbiScreenMotion.setEnabled(false);
    }
}

window.orbiHeadYaw = Object.freeze({
    set: (value) => { headYawTarget = THREE.MathUtils.clamp(value, -1, 1); },
    get: () => headYawCurrent
});

// Alias: the face turn is a tilt, so the AI can also call it headRoll.
window.orbiHeadRoll = window.orbiHeadYaw;

// Key 0: Yawn. An awake, tired person. Starts from Neutral, never shows Sleepy, ends on Neutral.
// side is -1 or 1 for which way the face turns; leave it out for a random side.
function playYawn(side) {
    const turn = side || pickYawSide();
    const yawnRecipe = pickYawnRecipe();
    playSequence([
        { wait: 700, run: () => { setExpression('neutral'); setSeqEyes({ lidClosure: 0.18, pupilY: -0.22 }); } },
        { wait: 550, run: () => { setSeqEyes({ lidClosure: 1 }); } },
        { wait: 500, run: () => { setSeqEyes({ lidClosure: 0.18 }); } },
        { wait: YAWN_PEAK_MS, run: () => { setExpression(yawnRecipe); yawnOpenTarget = 1; glowTarget = YAWN_AWAKE_GLOW; headYawTarget = turn; beginSequenceMotion(0, SEQUENCE_YAWN_LIFT); } },
        { wait: YAWN_CLOSE_MS, run: () => { yawnOpenTarget = 0; headYawTarget = 0; beginSequenceMotion(0, 0); } },
        { wait: 400, run: () => { setExpression('neutral'); } },
        { wait: 700, run: () => { sequenceBlink(); } },
        { wait: 0, run: () => { endSequenceEffects(); } }
    ]);
}

// Key W: Waking up. Starts at Sleepy, stirs, opens heavy eyes with wide pupils, blinks slowly, yawns, refreshes, looks around, ends on Neutral.
function playWaking(side) {
    const turn = side || pickYawSide();
    const yawnRecipe = pickYawnRecipe();
    playSequence([
        { wait: 300, run: () => { yawnOpenTarget = 0; setExpression('sleepy'); } },
        { wait: 280, run: () => { zTarget = 0; glowTarget = 0.7; window.orbiBrowBend.set('both', { mid: 0.14, inner: 0.1 }); } },
        { wait: 350, run: () => { window.orbiBrowBend.set('both', {}); } },
        { wait: 260, run: () => { window.orbiBrowBend.set('both', { mid: 0.1 }); } },
        { wait: 600, run: () => { window.orbiBrowBend.set('both', {}); } },
        { wait: 1300, run: () => { setSeqEyes({ lidClosure: 0.62, pupilX: -0.2, pupilY: -0.1 }); setPupilSize(1.35, 4); glowTarget = 0.78; } },
        { wait: 500, run: () => { setSeqEyes({ lidClosure: 1 }); } },
        { wait: 900, run: () => { setSeqEyes({ lidClosure: 0.42, pupilX: 0.2 }); setPupilSize(1.25, 2.5); } },
        { wait: 450, run: () => { setSeqEyes({ lidClosure: 1 }); } },
        { wait: 1000, run: () => { setSeqEyes({ lidClosure: 0.2, pupilX: 0 }); setPupilSize(1.12, 2.5); } },
        { wait: WAKE_YAWN_PEAK_MS, run: () => { setExpression(yawnRecipe); yawnOpenTarget = 1; glowTarget = 0.85; headYawTarget = turn; beginSequenceMotion(0, SEQUENCE_YAWN_LIFT); } },
        { wait: YAWN_CLOSE_MS, run: () => { yawnOpenTarget = 0; headYawTarget = 0; beginSequenceMotion(0, 0); } },
        { wait: 500, run: () => { setExpression('neutral'); } },
        { wait: 450, run: () => { sequenceBlink(); } },
        { wait: 700, run: () => { sequenceBlink(); } },
        { wait: 800, run: () => { setSeqEyes({ pupilX: -0.4 }); } },
        { wait: 900, run: () => { setSeqEyes({ pupilX: 0.4 }); } },
        { wait: 600, run: () => { setSeqEyes({ pupilX: 0 }); } },
        { wait: 0, run: () => { endSequenceEffects(); } }
    ]);
}
window.addEventListener('keydown', (event) => {
    if (event.key === 'w' || event.key === 'W') playWaking();
});
window.addEventListener('keydown', (event) => {
    if (event.key === '0') playYawn();
});

// Step through every face with [ and ].
const EXPRESSION_CYCLE = ['neutral', 'happy', 'surprised', 'sad', 'pity', 'grumpy', 'judging', 'unamused', 'sleepy', 'pleading', 'crying', 'curious'];
window.addEventListener('keydown', (event) => {
    if (event.key !== '[' && event.key !== ']') return;
    let i = EXPRESSION_CYCLE.indexOf(currentExpressionName.startsWith('curious') ? 'curious' : currentExpressionName);
    if (i < 0) i = 0;
    const n = EXPRESSION_CYCLE.length;
    i = (event.key === ']') ? (i + 1) % n : (i - 1 + n) % n;
    goToFace(EXPRESSION_CYCLE[i]);
});

// Future AI behaviour API.
window.orbiEyeExpressions = Object.freeze({
    setEyeTarget: (side, target) => {
        eyeExpressionController.setEyeTarget(side, target);
        syncEyeStyle(side);
        return eyeExpressionController.getTarget(side);
    },

    setEyeTargets: (targets) => {
        eyeExpressionController.setEyeTargets(targets);
        syncEyeStyle('left');
        syncEyeStyle('right');
        return eyeExpressionController.getTargets();
    },

    reset: () => setExpression(currentExpressionName),

    getState: (side) => eyeExpressionController.getState(side)
});

// --- 8. Post-Processing ---
const renderScene = new RenderPass(scene, camera);
const bloomPass = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.5, 0.6, 0.98);
const outputPass = new OutputPass();
const smaaPass = new SMAAPass(window.innerWidth * renderer.getPixelRatio(), window.innerHeight * renderer.getPixelRatio());

const composer = new EffectComposer(renderer);
composer.addPass(renderScene);
composer.addPass(bloomPass);
composer.addPass(smaaPass); 
composer.addPass(outputPass);

// Screen movement is a parent transform of both faceBase and facialFeaturesGroup.
// This keeps the radial glow spatially attached to Orbi while it travels.
const screenMotionController = new ScreenMotionController(THREE, {
    motionRoot: screenMotionRoot,
    subject: facialFeaturesGroup,
    background: faceBase,
    camera,
    speed: SCREEN_MOTION_SPEED,
    margin: SCREEN_MOTION_MARGIN,
    enabled: SCREEN_MOTION_ENABLED
});

// A small API for future AI behaviours and controlled manual testing.
// Movement remains disabled by default; enable it explicitly when ready.
window.orbiScreenMotion = Object.freeze({
    moveTo: (normalizedX, normalizedY) => screenMotionController.moveTo(normalizedX, normalizedY),
    center: () => screenMotionController.moveTo(0, 0),
    setEnabled: (enabled) => screenMotionController.setEnabled(enabled),
    refreshBounds: () => screenMotionController.refreshBounds()
});


// --- 9. Mouse Tracking & Smooth Return ---
let desiredX = 0; 
let desiredY = 0;
let currentX = 0; 
let currentY = 0;
let lastMouseMoveTime = Date.now();

window.addEventListener('mousemove', (event) => {
    desiredX = (event.clientX / window.innerWidth) * 2 - 1;
    desiredY = -(event.clientY / window.innerHeight) * 2 + 1;
    lastMouseMoveTime = Date.now(); 
});

// --- 10. Blink Controller ---
let blinkPhase = 'open';
let blinkProgress = 0;
let blinkDirection = 'closing';
let blinkPhaseStartedAt = 0;
let lastBlinkTime = Date.now();
let nextBlinkDelay = pickBlinkDelay();

function beginBlink(now = Date.now()) {
    if (blinkPhase !== 'open') return;
    if (!blinkAllowed(now)) return;
    blinkPhase = 'closing';
    blinkDirection = 'closing';
    blinkPhaseStartedAt = now;
}

window.addEventListener('keydown', (event) => {
    if (event.code === 'Space') beginBlink();
});

function updateBlink() {
    const now = Date.now();

    if (blinkPhase === 'open') {
        blinkProgress = 0;
        if (blinkResetPending) {
            blinkResetPending = false;
            lastBlinkTime = now;
            nextBlinkDelay = pickBlinkDelay();
        }
        if (now - lastBlinkTime > nextBlinkDelay && blinkAllowed(now)) {
            blinkPhase = 'closing';
            blinkDirection = 'closing';
            blinkPhaseStartedAt = now;
        }
    } else if (blinkPhase === 'closing') {
        const t = THREE.MathUtils.clamp((now - blinkPhaseStartedAt) / BLINK_CLOSE_MS, 0, 1);
        blinkProgress = t;
        if (t >= 1) {
            blinkPhase = 'closed-hold';
            flushPendingFace();
            blinkPhaseStartedAt = now;
            blinkProgress = 1;
        }
    } else if (blinkPhase === 'closed-hold') {
        blinkProgress = 1;
        if (now - blinkPhaseStartedAt >= BLINK_CLOSED_HOLD_MS) {
            blinkPhase = 'opening';
            blinkDirection = 'opening';
            blinkPhaseStartedAt = now;
        }
    } else if (blinkPhase === 'opening') {
        const t = THREE.MathUtils.clamp((now - blinkPhaseStartedAt) / (BLINK_OPEN_MS * (currentTarget.blinkSlow || 1)), 0, 1);
        blinkProgress = 1 - t;
        if (t >= 1) {
            blinkProgress = 0;
            blinkPhase = 'open';
            transitionBlinkActive = false;
            arrivalDipOn = false;
            lastBlinkTime = now;
            nextBlinkDelay = pickBlinkDelay();
        }
    }

    return blinkProgress;
}

// --- 11. Animation Loop ---
const clock = new THREE.Clock();

function animate() {
    requestAnimationFrame(animate);
    const delta = clock.getDelta();
    const time = Date.now() * 0.001;

    if (Date.now() - lastMouseMoveTime > 2000) {
        desiredX = 0;
        desiredY = 0;
    }

    const activeSpeed = (desiredX === 0 && desiredY === 0) ? RETURN_SPEED : SNAPPINESS;
    currentX = THREE.MathUtils.damp(currentX, desiredX, activeSpeed, delta);
    currentY = THREE.MathUtils.damp(currentY, desiredY, activeSpeed, delta);
    mouseTrackCurrent = THREE.MathUtils.damp(mouseTrackCurrent, currentTarget.noMouseTrack ? 0 : 1, 6, delta);
    glanceScaleCurrent = THREE.MathUtils.damp(glanceScaleCurrent, (currentTarget.glanceScale !== undefined) ? currentTarget.glanceScale : 1, 6, delta);
    cheekShapeCur = THREE.MathUtils.damp(cheekShapeCur, currentTarget.roundCheeks ? 1 : 0, 5, delta);
    eyeSpreadCur = THREE.MathUtils.damp(eyeSpreadCur, currentTarget.eyeSpread || 0, 5, delta);
    sparkSizeCur = THREE.MathUtils.damp(sparkSizeCur, currentTarget.sparkSize || 1, 5, delta);
    sparkPinchStarCur = THREE.MathUtils.damp(sparkPinchStarCur, (currentTarget.starPinch !== undefined) ? currentTarget.starPinch : PLEADING_STAR_PINCH, 5, delta);
    joyCur = THREE.MathUtils.damp(joyCur, currentTarget.joyLevel || 0, JOY_EASE_SPEED, delta);
    browLenExtra = joyCur * EXCITED_BROW_LONG;
    browSquareCur = THREE.MathUtils.damp(browSquareCur, browSquareTarget, BROW_SQUARE_SMOOTHNESS, delta);
    if (Math.abs(browSquareCur - browSquareTarget) < 0.002) browSquareCur = browSquareTarget;
    eyeSpreadCur = joyCur * EXCITED_EYE_SPREAD;
    sparkSizeCur = 1 + joyCur * (EXCITED_SPARK_SIZE - 1);
    updateHeat(time, delta);
    updateCold(time, delta);
    updateWhoops(time);

    // Move the complete visual composition; its gradient and face share one transform.
    screenMotionController.update(delta);

    // Growth: one slow value carries every big-eye face in and out, and each part follows its own window of it.
    {
        const growGoal = currentTarget.happyEyes ? 1 : 0;
        const growStep = delta / Math.max(0.05, currentTarget.growSeconds || BIG_EYE_GROW_SECONDS);
        growCurrent = growCurrent < growGoal ? Math.min(growGoal, growCurrent + growStep) : Math.max(growGoal, growCurrent - growStep);
        if (currentTarget.happyEyes) {
            sparkCur = THREE.MathUtils.damp(sparkCur, (currentTarget.noSparkles && !currentTarget.starSparkles) ? 0 : 1, 6, delta);
            starCur = THREE.MathUtils.damp(starCur, (currentTarget.joyLevel !== undefined) ? THREE.MathUtils.clamp((joyCur - 0.3) / 0.5, 0, 1) : (currentTarget.starSparkles ? 1 : 0), 4, delta);
            cheekCur = THREE.MathUtils.damp(cheekCur, currentTarget.noSparkles ? 0 : 1, 5, delta);
        } else if (growCurrent < 0.001) {
            sparkCur = 0;
            starCur = 0;
            cheekCur = 0;
        }
        growBig = growWindow(growCurrent, GROW_EYE_START, 1);
        growSpark = sparkCur * growWindow(growCurrent, 0, GROW_SPARK_END);
        growStar = starCur * growWindow(growCurrent, GROW_STAR_START, GROW_STAR_END);
        cheekGrown = cheekCur * growWindow(growCurrent, GROW_CHEEK_START, 1);
        updateSparkles();
        driftN.x = THREE.MathUtils.damp(driftN.x, driftTX, DRIFT_SPEED, delta);
        driftN.y = THREE.MathUtils.damp(driftN.y, driftTY, DRIFT_SPEED, delta);
        driftState.x = driftN.x * DRIFT_DISTANCE;
        driftState.y = driftN.y * DRIFT_DISTANCE;
        driftGlance.x = driftN.x * DRIFT_GLANCE;
        driftGlance.y = driftN.y * DRIFT_GLANCE;
    }

    const eyeStates = eyeExpressionController.update(delta);

    const pupilMaxMove = 0.4;
    const PUPIL_MAX_REACH = 0.62;
    const HAPPY_PUPIL_FOLLOW = 0.7;      // share of the mouse movement the Happy/Surprised pupil copies
    const HAPPY_PUPIL_MAX_REACH = Math.max(0.1, 0.36 - 0.96 * (HAPPY_PUPIL_WIDEN - 1));  // keeps the big pupil inside the eye (hard limit is 0.46)

    eyeData.forEach((data, index) => {
        const side = index === 0 ? 'left' : 'right';
        const eyeState = eyeStates[side];

        data.pupilGroup.position.x =
            (currentX * mouseTrackCurrent * pupilMaxMove) + eyeState.pupilX + driftGlance.x * glanceScaleCurrent;

        data.pupilGroup.position.y =
            (currentY * mouseTrackCurrent * pupilMaxMove) + eyeState.pupilY + driftGlance.y * glanceScaleCurrent;
        // Keep each pupil fully inside its eye (eye radius 1.3 minus pupil radius 0.65, with a small margin).
        {
            data.pupilGroup.scale.setScalar(pupilScaleCurrent);
            const bigPupil = THREE.MathUtils.clamp((pupilScaleCurrent - 1) / 0.6, 0, 1);
            const maxReach = THREE.MathUtils.lerp(PUPIL_MAX_REACH, Math.max(0, 1.26 - 0.65 * pupilScaleCurrent) * 0.45, bigPupil);
            const reach = Math.hypot(data.pupilGroup.position.x, data.pupilGroup.position.y);
            if (reach > maxReach) {
                const k = maxReach / reach;
                data.pupilGroup.position.x *= k;
                data.pupilGroup.position.y *= k;
            }
        }

        // Happy-style pupil follows the mouse too, over a smaller range because it nearly fills the eye.
        {
            let hx = data.pupilGroup.position.x * HAPPY_PUPIL_FOLLOW + happyFx.gazeX;
            let hy = data.pupilGroup.position.y * HAPPY_PUPIL_FOLLOW + happyFx.gazeY;
            const hr = Math.hypot(hx, hy);
            if (hr > HAPPY_PUPIL_MAX_REACH) {
                hx *= HAPPY_PUPIL_MAX_REACH / hr;
                hy *= HAPPY_PUPIL_MAX_REACH / hr;
            }
            // One pupil for every face: it slides between the normal and the big-eye position and size.
            const bigNow = growBig;
            const centerX = THREE.MathUtils.lerp(data.pupilGroup.position.x, hx, bigNow);
            const centerY = THREE.MathUtils.lerp(data.pupilGroup.position.y, -0.08 + hy, bigNow);
            data.pupilGroup.position.x = centerX;
            data.pupilGroup.position.y = centerY;
            data.pupilGroup.scale.setScalar(THREE.MathUtils.lerp(pupilScaleCurrent, BIG_PUPIL_SCALE * happyFx.pupil * (1 + joyCur * (EXCITED_PUPIL - 1)), bigNow));
            data.happyPupil.visible = false;
            data.happySparkles.position.x = centerX;
            data.happySparkles.position.y = centerY;
        }

        if (currentTarget.showHighlights) {
            const wobbleX = Math.sin(time * 5 + index) * 0.05;
            const wobbleY = Math.cos(time * 4 + index) * 0.05;
            const reflectX = -currentX * 0.2;
            const reflectY = -currentY * 0.2;

            data.highlights.position.x = wobbleX + reflectX;
            data.highlights.position.y = wobbleY + reflectY;
        }
    });
    const blinkProgress = updateBlink();
    arrivalBrowHold = THREE.MathUtils.damp(arrivalBrowHold, arrivalDipOn ? (1 - ARRIVAL_BROW_FOLLOW) : 0, ARRIVAL_BROW_HOLD_SPEED, delta);
    // Arrival dip: the whole face sinks as the eyes close and rises as they open. Only faces with arrivalDip use it.
    facialFeaturesGroup.position.x = driftState.x + heatSwayX + coldShakeX;
    facialFeaturesGroup.position.y = driftState.y - heatSagY + coldShakeY + (arrivalDipOn ? -ARRIVAL_DIP_DISTANCE * applyBlinkEasing(blinkProgress, 'smootherstep') : 0);

    eyeData.forEach((data, index) => {
        const side = index === 0 ? 'left' : 'right';
        const eyeState = eyeStates[side];

        // One eye for every face: sclera, sparkles, stars, cheeks and highlights each grow by their own eased amount.
        const bigAmt = growBig;
        const scleraScale = THREE.MathUtils.lerp(1, BIG_EYE_SCALE, bigAmt) * (1 + eyeState.bulge + joyCur * EXCITED_BULGE);
        data.normalEye.scale.setScalar(scleraScale);
        data.upperLid.setRadius(1.3 * scleraScale);
        const dotsAmt = THREE.MathUtils.clamp(eyeState.dots, 0, 1);
        const starsAmt = THREE.MathUtils.clamp(eyeState.stars, 0, 1);
        const cheekAmt = cheekGrown;
        const hiliteAmt = THREE.MathUtils.clamp(eyeState.hilite, 0, 1);
        data.sparkleDots.forEach((dot) => { dot.visible = false; });
        // The old separate dots and stars stay hidden: the morphing sparkles draw instead.
        data.sparkleStars.visible = false;
        placeJoyCheek(data, index, cheekAmt, scleraScale);
        data.happyCheek.visible = cheekAmt > 0.02;
        data.highlights.scale.setScalar(Math.max(0.0001, hiliteAmt));
        data.highlights.visible = hiliteAmt > 0.02;
        // The lower lid share of the blink is worked out here because the upper lid needs it to shape the lens. Lens eyes share more of the blink with the lower lid.
        const blinkPhaseNow = THREE.MathUtils.clamp(blinkProgress / BLINK_UPPER_FINISH_AT, 0, 1);
        const blinkCoverNow = blinkDirection === 'opening' ? 1 - applyBlinkEasing(1 - blinkPhaseNow, BLINK_OPEN_EASING) : applyBlinkEasing(blinkPhaseNow, BLINK_CLOSE_EASING);
        const lowerShareNow = THREE.MathUtils.lerp(LOWER_LID_BLINK_SHARE, LENS_LOWER_BLINK_SHARE, THREE.MathUtils.clamp(eyeState.lens, 0, 1));
        const lowerProgressNow = Math.min(1, eyeState.lowerClosure + blinkCoverNow * lowerShareNow);
        const lidProgress = data.upperLid.update(
            blinkProgress,
            blinkDirection,
            eyeState.lidClosure,
            Math.tan(eyeState.browRotation * (1 - eyeState.lidClosure)),
            eyeState.upperCurve,
            lowerProgressNow,
            eyeState.lowerCurve,
            eyeState.lens
        );
        data.lowerLid.setRadius(1.3 * scleraScale);
        data.lowerLid.update(lowerProgressNow, eyeState.lowerCurve, lidProgress, Math.tan(eyeState.browRotation * (1 - eyeState.lidClosure)), eyeState.upperCurve, eyeState.lens);
        const blinkInfluence = THREE.MathUtils.lerp(lidProgress, THREE.MathUtils.clamp(eyeState.lidClosure, 0, 1), arrivalBrowHold);

        // Happy-style eyes (Happy, Surprised) blink by squashing the whole eye toward its lower edge.
        const happySquash = 1;
        data.happyBall.scale.y = happySquash;
        data.happyBall.position.y = -1.42 * (1 - happySquash);

        // Each eyebrow follows its own upper eyelid.
        const lidNow = THREE.MathUtils.clamp(eyeState.lidClosure, 0, 1);
        const lockNow = THREE.MathUtils.clamp(browLockTarget, 0, 1);
        const lockBase = lockNow * lidNow;
        // The part of the drop that comes from the face own lid closure eases by itself, so a face change never makes the brows jump. The blink part is not eased, so a blink still moves the brows with the lid at full speed.
        const targetLid = THREE.MathUtils.clamp(browTargetLid(side), 0, 1);
        const baseGoal = targetLid * (1 - lockNow) / Math.max(0.0001, 1 - lockNow * targetLid);
        data.browBase = (data.browBase === undefined) ? baseGoal : THREE.MathUtils.damp(data.browBase, baseGoal, BROW_LOCK_SPEED, delta);
        const browFollowInfluence = Math.max(0, data.browBase + Math.max(0, blinkInfluence - lidNow) / Math.max(0.0001, 1 - lockBase));
        const gCover = glassesCover();
        const browDrop = browFollowInfluence * BLINK_BROW_DROP_DISTANCE * BLINK_BROW_FOLLOW * (1 - gCover);

        data.brow.position.x = (index === 0 ? -1 : 1) * (BROW_OUTER_END - BROW_LENGTH / 2 + (index === 0 ? browXCurrentL : browXCurrentR));
        updateSegBrow(index, delta);

        data.brow.position.y =
            BLINK_BROW_BASE_Y + eyeState.browY + bigAmt * BIG_EYE_BROW_LIFT + joyCur * EXCITED_BROW_Y - browDrop + glassesBrowLift();

        data.brow.rotation.z =
            eyeState.browRotation *
            (1 - blinkInfluence * BLINK_BROW_ROTATION_RELAX);
        {
            // Big-eye brows swing around the eye centre, so the arc stays on the sclera when it tilts instead of sinking into it.
            const pivotAngle = data.brow.rotation.z * bigAmt;
            const pivotCos = Math.cos(pivotAngle);
            const pivotSin = Math.sin(pivotAngle);
            const browPx = data.brow.position.x;
            const browPy = data.brow.position.y;
            data.brow.position.x = browPx * pivotCos - browPy * pivotSin;
            data.brow.position.y = browPx * pivotSin + browPy * pivotCos;
        }
    });    // Keep this subtle gaze parallax separate from character movement.
    // The face and radial gradient themselves move together via screenMotionRoot.
    const lightShift = GRADIENT_GAZE_PARALLAX_STRENGTH;
    faceMaterial.map.offset.x = -currentX * lightShift;
    faceMaterial.map.offset.y = currentY * lightShift;

    // Sphere-style brightness: brighter on big reactions, dimmer when sleepy.
    glowCurrent = THREE.MathUtils.damp(glowCurrent, glowTarget, GLOW_SMOOTHNESS, delta);
    browLockCurrent = (browLockTarget > browLockCurrent) ? browLockTarget : THREE.MathUtils.damp(browLockCurrent, browLockTarget, 10, delta);
    lidLineCurrent = THREE.MathUtils.damp(lidLineCurrent, lidLineTarget, 10, delta);
    yawnOpenCurrent = THREE.MathUtils.damp(yawnOpenCurrent, yawnOpenTarget, YAWN_MOUTH_SMOOTHNESS, delta);
    yawnMouthMesh.scale.set(THREE.MathUtils.lerp(yawnDotScaleX, 1, yawnOpenCurrent), THREE.MathUtils.lerp(yawnDotScaleY, 1, yawnOpenCurrent), 1);
    yawnMouthGroup.position.set(YAWN_MOUTH_X * yawnOpenCurrent, YAWN_MOUTH_Y * yawnOpenCurrent, 0);
    headYawCurrent = THREE.MathUtils.damp(headYawCurrent, headYawTarget, HEAD_YAW_SMOOTHNESS, delta);
    if (!headYawBase) headYawBase = { left: leftEye.position.x, right: rightEye.position.x, mouth: mouthGroup.position.x };
    leftEye.position.x = headYawBase.left - eyeSpreadCur + headYawCurrent * HEAD_YAW_EYE_SHIFT;
    rightEye.position.x = headYawBase.right + eyeSpreadCur + headYawCurrent * HEAD_YAW_EYE_SHIFT;
    mouthGroup.position.x = headYawBase.mouth - headYawCurrent * HEAD_YAW_MOUTH_SHIFT;
    unifiedMouthRoot.position.x = mouthGroup.position.x;
    facialFeaturesGroup.rotation.z = -headYawCurrent * HEAD_ROLL_MAX;
    yawnRectPivot.scale.set(THREE.MathUtils.lerp(0.26 / YAWN_RECT_WIDTH, 1, yawnOpenCurrent), THREE.MathUtils.lerp(0.26 / YAWN_RECT_HEIGHT, 1, yawnOpenCurrent), 1);
    yawnRectGroup.position.set(YAWN_RECT_X * yawnOpenCurrent, YAWN_MOUTH_Y * yawnOpenCurrent, 0);
    tongueMat.opacity = THREE.MathUtils.clamp((yawnOpenCurrent - 0.25) / 0.4, 0, 1);
    updateTears(time, delta);
    updateMouth(delta);
    updateHappyFx(time, delta);
    browXCurrentL = THREE.MathUtils.damp(browXCurrentL, browXTargetL, BROW_X_SMOOTHNESS, delta);
    browXCurrentR = THREE.MathUtils.damp(browXCurrentR, browXTargetR, BROW_X_SMOOTHNESS, delta);
    pupilScaleCurrent = THREE.MathUtils.damp(pupilScaleCurrent, pupilScaleTarget, pupilScaleSpeed, delta);
    eyeData.forEach(d => d.upperLid.setLineThickness(lidLineCurrent));

    // Floating Z: drifts up and fades, repeating while Sleepy.
    zCurrent = THREE.MathUtils.damp(zCurrent, zTarget, 3, delta);
    {
        const zPhase = (time * 0.45) % 1;
        const zScale = (0.75 + zPhase * 0.35) * 1.3;
        zMesh.position.set(Z_BASE_X + Math.sin(time * 1.3) * 0.12, Z_BASE_Y + zPhase * 0.9, 1);
        zMesh.scale.set(zScale, zScale, 1);
        zMat.opacity = zCurrent * Math.sin(zPhase * Math.PI);
        zMat.color.copy(Z_COLOR).multiplyScalar(Math.min(glowCurrent, 1));
        zMesh.visible = zMat.opacity > 0.01;
    }
    faceMaterial.color.setScalar(glowCurrent);
    updateFaceTint();
    happyYellowMat.color.copy(faceMaterial.color);
    upperLidMaterial.color.setScalar(glowCurrent);
    blueMat.color.copy(SCLERA_BASE_COLOR).multiplyScalar(Math.min(glowCurrent, 1));
    whiteMat.color.copy(HIGHLIGHT_BASE_COLOR).multiplyScalar(Math.min(glowCurrent, 1));
    tongueMat.color.copy(YAWN_TONGUE_BASE).lerp(HEAT_TONGUE_COLOR, heatCur).multiplyScalar(Math.min(glowCurrent, 1));
    bloomPass.strength = BLOOM_BASE_STRENGTH + Math.max(0, glowCurrent - 1) * BLOOM_GLOW_BOOST;

orbiGroup.scale.setScalar(1 + Math.sin(time * 2) * 0.005);

    composer.render();
}

window.addEventListener('resize', () => {
    const newAspect = window.innerWidth / window.innerHeight;
    camera.left = -viewSize * newAspect / 2;
    camera.right = viewSize * newAspect / 2;
    camera.top = viewSize / 2;
    camera.bottom = -viewSize / 2;
    camera.updateProjectionMatrix();
    screenMotionController.refreshBounds();
    renderer.setSize(window.innerWidth, window.innerHeight);
    smaaPass.setSize(window.innerWidth * renderer.getPixelRatio(), window.innerHeight * renderer.getPixelRatio());
    composer.setSize(window.innerWidth, window.innerHeight);
});

animate();













// ==========================================
// ORBI BRAIN API (Autonomously added)
// ==========================================
window.orbiExpressions = Object.freeze({
    set: (name, opts) => setExpression(name, opts),
    yawn: (side) => playYawn(side),
    yawnFlat: () => { 
        const prev = yawnLook; 
        yawnLook = 'flat'; 
        playYawn(); 
        yawnLook = prev; 
    },
    waking: (side) => playWaking(side),
    happy: () => playHappy(),
    surprised: () => playSurprised(),
    pleading: (side) => playPleading(side),
    sleepyYawn: (side) => playSleepyYawn(side),
    blink: () => beginBlink()
});
window.orbiSequences = { isRunning: () => sequenceRunning };

// Props that Orbi pulls out: the phone now, the tea cup and message bubbles later. A separate file, loaded after the scene exists.
import('./orbi-props.js').catch((e) => console.error('[Orbi] props failed to load:', e));
import('./orbi-extras.js').catch((e) => console.error('[Orbi] extras failed to load:', e));
// The temperature for the hot-day rule of the shades gesture (Open-Meteo, no key). A separate file.
import('./orbi-weather.js').catch((e) => console.error('[Orbi] weather failed to load:', e));
import('./orbi-snow.js').catch((e) => console.error('[Orbi] snow failed to load:', e));
import('./orbi-burst.js').catch((e) => console.error('[Orbi] burst failed to load:', e));

// Hooks added for the brain (Patch B1). orbiState says which face is showing and whether a sequence or a face change is under way.
// orbiGlance nudges both pupils by x and y (-1 to 1, x right, y up) on top of the face own look, and clear puts them back. Any face change also clears it.
const ORBI_GLANCE_REACH = 0.4;
// Hook for the extras (Patch G1): how bright the face is right now, from 0 to 1 (1 = normal). A face brighter than normal counts as 1, the same as for the eyes.
window.orbiGlow = Object.freeze({ level: () => Math.min(glowCurrent, 1) });
window.orbiState = Object.freeze({
    face: () => currentExpressionName,
    busy: () => sequenceRunning || !!pendingFace
});
window.orbiGlance = Object.freeze({
    set: (x, y) => {
        const gx = THREE.MathUtils.clamp(Number(x) || 0, -1, 1) * ORBI_GLANCE_REACH;
        const gy = THREE.MathUtils.clamp(Number(y) || 0, -1, 1) * ORBI_GLANCE_REACH;
        ['left', 'right'].forEach((side) => {
            const own = currentTarget[side] || {};
            const baseX = (own.pupilX !== undefined) ? own.pupilX : 0;
            const baseY = (own.pupilY !== undefined) ? own.pupilY : currentTarget.pupilY;
            setSeqEyes({ pupilX: baseX + gx, pupilY: baseY + gy }, side);
        });
    },
    clear: () => {
        delete seqEye.left.pupilX;
        delete seqEye.left.pupilY;
        delete seqEye.right.pupilX;
        delete seqEye.right.pupilY;
        eyeExpressionController.setEyeTargets(composeEyeTargets());
    }
});



