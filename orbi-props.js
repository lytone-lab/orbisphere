// orbi-props.js - Props that Orbi pulls out (P2: the phone, seen from the back)
// Everything is drawn on canvases and laid over the scene. Test from the DevTools console: orbiProps.phone(), orbiProps.phoneCount(5), orbiProps.phoneHide().
import * as THREE from 'three';

// Where the phone is held, in world units (the face is about 8 wide), its size, and how it leans (radians, negative turns the top to the right).
const PHONE_X = 1.4;
const PHONE_Y = -2.2;
const PHONE_SCALE = 1;
const PHONE_TILT = -0.12;
// Movement borrowed from the tea cup: it rises from below with a small overshoot, sways gently while held, then drops away. Start Y is the height it comes from.
const PHONE_START_Y = -8;
const PHONE_IN_SECONDS = 0.8;
const PHONE_OUT_SECONDS = 0.5;
const PHONE_SWAY = 0.04;
// Colour of the back: purple, green, black or white.
const PHONE_COLOR = 'purple';

// Message bubbles (P3). They pop out of the phone's top corner, stack upward and fade. DX and DY set where the stack starts from the corner, gap is the space between bubbles, max is how many show at once, life is how many seconds each stays.
const BUBBLE_DX = 0.35;
const BUBBLE_DY = 0.2;
const BUBBLE_GAP = 0.12;
const BUBBLE_MAX = 4;
const BUBBLE_LIFE = 4.5;
const BUBBLE_POP_SECONDS = 0.45;
// The message sequence: seconds of quiet after the last message before the phone goes away, the message count at which Orbi reacts with Surprised, and the volume of the pop sound (0 = silent).
const QUIET_SECONDS = 4.5;
const REACT_AT_COUNT = 4;
const POP_VOLUME = 0.08;
// Chance that Orbi smirks as the phone leaves after he has read messages (0 = never, 1 = always).
const SMIRK_AFTER_MESSAGE = 0.5;
// Chance of a light shy blush as the phone leaves, when he did not smirk (0 = never, 1 = always).
const BLUSH_AFTER_MESSAGE = 0.25;

const PHONE_COLORS = {
    purple: { top: '#8a74c9', bottom: '#4a3b86', island: '#2f2560' },
    green: { top: '#7fae8d', bottom: '#35604a', island: '#1f3d2f' },
    black: { top: '#3a3d46', bottom: '#14151a', island: '#0b0c10' },
    white: { top: '#f4f4f1', bottom: '#cfd0cc', island: '#a9abaa' }
};

// The picture is 560 by 1060 pixels at 200 pixels per world unit. The phone body sits inside it with room left for the shadow.
const PX = 200;
const TEX_W = 560;
const TEX_H = 1060;
const BODY = { x: 50, y: 50, w: 460, h: 960, r: 62 };

const phoneCanvas = document.createElement('canvas');
phoneCanvas.width = TEX_W;
phoneCanvas.height = TEX_H;
const pctx = phoneCanvas.getContext('2d');

function rrPath(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.lineTo(x + w - r, y);
    c.arcTo(x + w, y, x + w, y + r, r);
    c.lineTo(x + w, y + h - r);
    c.arcTo(x + w, y + h, x + w - r, y + h, r);
    c.lineTo(x + r, y + h);
    c.arcTo(x, y + h, x, y + h - r, r);
    c.lineTo(x, y + r);
    c.arcTo(x, y, x + r, y, r);
    c.closePath();
}

// A camera lens: a metal ring, black glass with a coloured reflection, inner rings and a small highlight.
function drawLens(c, cx, cy, r) {
    const ring = c.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
    ring.addColorStop(0, '#f2f3f6');
    ring.addColorStop(0.5, '#8a8e99');
    ring.addColorStop(1, '#d9dce3');
    c.beginPath();
    c.arc(cx, cy, r, 0, Math.PI * 2);
    c.fillStyle = ring;
    c.fill();
    c.beginPath();
    c.arc(cx, cy, r * 0.82, 0, Math.PI * 2);
    c.fillStyle = '#050608';
    c.fill();
    const glass = c.createRadialGradient(cx - r * 0.25, cy - r * 0.3, r * 0.05, cx, cy, r * 0.7);
    glass.addColorStop(0, '#5b4fa8');
    glass.addColorStop(0.5, '#171a3a');
    glass.addColorStop(1, '#05060a');
    c.beginPath();
    c.arc(cx, cy, r * 0.66, 0, Math.PI * 2);
    c.fillStyle = glass;
    c.fill();
    c.strokeStyle = 'rgba(200, 210, 255, 0.35)';
    c.lineWidth = 2;
    c.beginPath();
    c.arc(cx, cy, r * 0.45, 0, Math.PI * 2);
    c.stroke();
    c.beginPath();
    c.arc(cx, cy, r * 0.28, 0, Math.PI * 2);
    c.stroke();
    c.beginPath();
    c.arc(cx - r * 0.28, cy - r * 0.3, r * 0.1, 0, Math.PI * 2);
    c.fillStyle = 'rgba(255, 255, 255, 0.8)';
    c.fill();
}

function drawPhone(count) {
    const c = pctx;
    const colors = PHONE_COLORS[PHONE_COLOR] || PHONE_COLORS.purple;
    c.clearRect(0, 0, TEX_W, TEX_H);
    c.lineJoin = 'round';

    // The body with a soft drop shadow.
    c.save();
    c.shadowColor = 'rgba(0, 0, 0, 0.5)';
    c.shadowBlur = 38;
    c.shadowOffsetY = 16;
    rrPath(c, BODY.x, BODY.y, BODY.w, BODY.h, BODY.r);
    const bodyFill = c.createLinearGradient(0, BODY.y, 0, BODY.y + BODY.h);
    bodyFill.addColorStop(0, colors.top);
    bodyFill.addColorStop(1, colors.bottom);
    c.fillStyle = bodyFill;
    c.fill();
    c.restore();

    // The metal frame, with a thin dark line inside it.
    rrPath(c, BODY.x, BODY.y, BODY.w, BODY.h, BODY.r);
    const frame = c.createLinearGradient(BODY.x, 0, BODY.x + BODY.w, 0);
    frame.addColorStop(0, '#e9ebf0');
    frame.addColorStop(0.5, '#9da2ad');
    frame.addColorStop(1, '#e1e4ea');
    c.strokeStyle = frame;
    c.lineWidth = 9;
    c.stroke();
    rrPath(c, BODY.x + 6, BODY.y + 6, BODY.w - 12, BODY.h - 12, BODY.r - 6);
    c.strokeStyle = 'rgba(0, 0, 0, 0.35)';
    c.lineWidth = 2;
    c.stroke();

    // A diagonal sheen across the glass back.
    c.save();
    rrPath(c, BODY.x + 6, BODY.y + 6, BODY.w - 12, BODY.h - 12, BODY.r - 6);
    c.clip();
    const sheen = c.createLinearGradient(BODY.x, BODY.y, BODY.x + BODY.w, BODY.y + BODY.h);
    sheen.addColorStop(0, 'rgba(255, 255, 255, 0.28)');
    sheen.addColorStop(0.35, 'rgba(255, 255, 255, 0.05)');
    sheen.addColorStop(0.5, 'rgba(255, 255, 255, 0)');
    sheen.addColorStop(1, 'rgba(0, 0, 0, 0.18)');
    c.fillStyle = sheen;
    c.fillRect(BODY.x, BODY.y, BODY.w, BODY.h);
    c.restore();

    // The power key and the volume rocker on the right edge.
    [[330, 90], [470, 150]].forEach((key) => {
        rrPath(c, BODY.x + BODY.w - 3, key[0], 10, key[1], 5);
        c.fillStyle = '#b9bdc7';
        c.fill();
    });

    // The camera island: wide and almost edge to edge.
    const island = { x: 78, y: 78, w: 404, h: 330, r: 56 };
    rrPath(c, island.x, island.y, island.w, island.h, island.r);
    c.fillStyle = colors.island;
    c.fill();
    const islandShade = c.createLinearGradient(0, island.y, 0, island.y + island.h);
    islandShade.addColorStop(0, 'rgba(255, 255, 255, 0.14)');
    islandShade.addColorStop(1, 'rgba(0, 0, 0, 0.3)');
    c.fillStyle = islandShade;
    c.fill();
    c.strokeStyle = 'rgba(255, 255, 255, 0.4)';
    c.lineWidth = 3;
    c.stroke();

    // The rear screen inside the island.
    const screen = { x: 98, y: 98, w: 232, h: 290, r: 40 };
    rrPath(c, screen.x, screen.y, screen.w, screen.h, screen.r);
    c.fillStyle = '#04050a';
    c.fill();
    c.strokeStyle = '#1b1d28';
    c.lineWidth = 3;
    c.stroke();
    c.save();
    rrPath(c, screen.x, screen.y, screen.w, screen.h, screen.r);
    c.clip();
    const cx = screen.x + screen.w / 2;
    const stamp = new Date();
    const clock = String(stamp.getHours()).padStart(2, '0') + ':' + String(stamp.getMinutes()).padStart(2, '0');
    c.textAlign = 'center';
    c.textBaseline = 'alphabetic';
    c.fillStyle = 'rgba(255, 255, 255, 0.9)';
    c.font = '600 34px "Segoe UI", Arial, sans-serif';
    c.fillText(clock, cx, screen.y + 40);
    if (count > 0) {
        const glow = c.createRadialGradient(cx, screen.y + 100, 10, cx, screen.y + 100, 120);
        glow.addColorStop(0, 'rgba(37, 211, 102, 0.28)');
        glow.addColorStop(1, 'rgba(37, 211, 102, 0)');
        c.fillStyle = glow;
        c.fillRect(screen.x, screen.y, screen.w, screen.h);
        // A plain green chat bubble with three dots.
        rrPath(c, cx - 40, screen.y + 58, 80, 56, 22);
        c.fillStyle = '#25d366';
        c.fill();
        c.beginPath();
        c.moveTo(cx - 18, screen.y + 112);
        c.lineTo(cx - 30, screen.y + 132);
        c.lineTo(cx - 2, screen.y + 114);
        c.closePath();
        c.fill();
        c.fillStyle = '#ffffff';
        [-20, 0, 20].forEach((dx) => {
            c.beginPath();
            c.arc(cx + dx, screen.y + 86, 6, 0, Math.PI * 2);
            c.fill();
        });
        c.font = '700 50px "Segoe UI", Arial, sans-serif';
        c.fillText(String(count), cx, screen.y + 184);
        c.fillStyle = 'rgba(255, 255, 255, 0.6)';
        c.font = '600 18px "Segoe UI", Arial, sans-serif';
        c.fillText(count === 1 ? 'NEW MESSAGE' : 'NEW MESSAGES', cx, screen.y + 202);
    }
    c.restore();

    // The main and telephoto lenses sit in the lower part of the rear screen.
    drawLens(c, screen.x + 68, screen.y + screen.h - 44, 38);
    drawLens(c, screen.x + 164, screen.y + screen.h - 44, 32);

    // The ultra-wide lens, the flash and a small sensor in the column beside the screen.
    drawLens(c, 406, 160, 36);
    c.beginPath();
    c.arc(406, 250, 15, 0, Math.PI * 2);
    c.fillStyle = '#e8e3c8';
    c.fill();
    c.strokeStyle = '#9da2ad';
    c.lineWidth = 4;
    c.stroke();
    c.beginPath();
    c.arc(406, 318, 6, 0, Math.PI * 2);
    c.fillStyle = '#05060a';
    c.fill();

    // The brand wordmark low on the back.
    c.fillStyle = 'rgba(255, 255, 255, 0.4)';
    c.font = '600 40px "Segoe UI", Arial, sans-serif';
    c.textAlign = 'center';
    c.fillText('Xiaomi', TEX_W / 2, 930);
}

// ---- Message bubble picture (P3) ----
const BUB_W = 560;
const BUB_H = 180;

// Splits text into at most maxLines lines that fit maxWidth, ending with dots if it was cut.
function wrapLines(c, text, maxWidth, maxLines) {
    const words = String(text).split(/\s+/).filter((w) => w.length > 0);
    const lines = [];
    let line = '';
    words.forEach((word) => {
        const test = line ? line + ' ' + word : word;
        if (line && c.measureText(test).width > maxWidth) {
            lines.push(line);
            line = word;
        } else {
            line = test;
        }
    });
    if (line) lines.push(line);
    if (lines.length > maxLines) {
        lines.length = maxLines;
        let last = lines[maxLines - 1] + '...';
        while (last.length > 4 && c.measureText(last).width > maxWidth) last = last.slice(0, -4) + '...';
        lines[maxLines - 1] = last;
    }
    return lines;
}

// A chat bubble: a soft shadow, a small tail toward the phone, a coloured avatar with the sender's initial, the sender and up to two lines of text.
function drawBubble(c, sender, text) {
    c.clearRect(0, 0, BUB_W, BUB_H);
    c.lineJoin = 'round';
    c.save();
    c.shadowColor = 'rgba(0, 0, 0, 0.35)';
    c.shadowBlur = 18;
    c.shadowOffsetY = 6;
    rrPath(c, 14, 10, 532, 138, 34);
    c.fillStyle = '#f3f6f9';
    c.fill();
    c.restore();
    c.beginPath();
    c.moveTo(58, 144);
    c.lineTo(34, 176);
    c.lineTo(104, 144);
    c.closePath();
    c.fillStyle = '#f3f6f9';
    c.fill();
    let hash = 0;
    for (let i = 0; i < sender.length; i += 1) hash = (hash * 31 + sender.charCodeAt(i)) % 360;
    c.beginPath();
    c.arc(76, 79, 36, 0, Math.PI * 2);
    c.fillStyle = 'hsl(' + hash + ', 55%, 46%)';
    c.fill();
    c.fillStyle = '#ffffff';
    c.font = '700 38px "Segoe UI", Arial, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(sender.charAt(0).toUpperCase(), 76, 82);
    c.textAlign = 'left';
    c.textBaseline = 'alphabetic';
    c.fillStyle = '#1c2b3a';
    c.font = '700 30px "Segoe UI", Arial, sans-serif';
    c.fillText(sender, 132, 54);
    c.fillStyle = '#3d4b59';
    c.font = '500 28px "Segoe UI", Arial, sans-serif';
    wrapLines(c, text, 400, 2).forEach((line, i) => {
        c.fillText(line, 132, 92 + i * 34);
    });
}

const scene = window.orbiScene;
if (!scene) {
    console.warn('[Orbi] props: scene not found, the props are not available.');
} else {
    let phoneCount = 0;
    drawPhone(phoneCount);
    const phoneTexture = new THREE.CanvasTexture(phoneCanvas);
    phoneTexture.colorSpace = THREE.SRGBColorSpace;
    phoneTexture.anisotropy = 4;
    const phoneMaterial = new THREE.MeshBasicMaterial({ map: phoneTexture, transparent: true, depthTest: false, depthWrite: false });
    const phoneMesh = new THREE.Mesh(new THREE.PlaneGeometry(TEX_W / PX, TEX_H / PX), phoneMaterial);
    phoneMesh.renderOrder = 60;
    phoneMesh.frustumCulled = false;
    const phoneGroup = new THREE.Group();
    phoneGroup.add(phoneMesh);
    phoneGroup.position.z = 7;
    phoneGroup.visible = false;
    scene.add(phoneGroup);

    let phoneTarget = 0;
    let phoneAmount = 0;
    let phoneTime = 0;
    let lastFrame = performance.now();

    // Rising overshoots a little and settles. Leaving starts slowly and speeds up.
    const easeOutBack = (t) => {
        const c1 = 1.70158;
        const c3 = c1 + 1;
        return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
    };

    function tick(now) {
        requestAnimationFrame(tick);
        const dt = Math.min(0.1, (now - lastFrame) / 1000);
        lastFrame = now;
        phoneTime += dt;
        const speed = phoneTarget > phoneAmount ? 1 / PHONE_IN_SECONDS : 1 / PHONE_OUT_SECONDS;
        phoneAmount = phoneTarget > phoneAmount ? Math.min(1, phoneAmount + dt * speed) : Math.max(0, phoneAmount - dt * speed);
        phoneGroup.visible = phoneAmount > 0.001;
        if (!phoneGroup.visible) return;
        const p = phoneTarget > 0 ? easeOutBack(phoneAmount) : 1 - Math.pow(1 - phoneAmount, 3);
        const swayY = PHONE_SWAY * Math.sin(phoneTime * 2.2) * phoneAmount;
        const swayR = 0.02 * Math.sin(phoneTime * 1.7) * phoneAmount;
        phoneGroup.position.x = PHONE_X;
        phoneGroup.position.y = PHONE_START_Y + (PHONE_Y - PHONE_START_Y) * p + swayY;
        phoneGroup.rotation.z = PHONE_TILT * p + swayR + (1 - p) * 0.25;
        phoneGroup.scale.setScalar(PHONE_SCALE);
    }
    requestAnimationFrame(tick);

    function redraw() {
        drawPhone(phoneCount);
        phoneTexture.needsUpdate = true;
    }

    function phoneShow(count) {
        if (typeof count === 'number') phoneCount = Math.max(0, Math.round(count));
        redraw();
        phoneTarget = 1;
        if (window.orbiGlance) window.orbiGlance.set(0.25, -1);
    }

    function phoneHide() {
        phoneTarget = 0;
        if (window.orbiGlance) window.orbiGlance.clear();
    }

    function phoneSetCount(count) {
        phoneCount = Math.max(0, Math.round(count || 0));
        redraw();
    }

    // ---- Message bubbles ----
    const bubbles = [];
    let lastBubbleFrame = performance.now();

    function spawnBubble(sender, text) {
        const bubbleCanvas = document.createElement('canvas');
        bubbleCanvas.width = BUB_W;
        bubbleCanvas.height = BUB_H;
        drawBubble(bubbleCanvas.getContext('2d'), sender, text);
        const texture = new THREE.CanvasTexture(bubbleCanvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, opacity: 0, depthTest: false, depthWrite: false });
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(BUB_W / PX, BUB_H / PX), material);
        mesh.renderOrder = 70;
        mesh.frustumCulled = false;
        mesh.position.z = 7.5;
        scene.add(mesh);
        bubbles.forEach((b) => {
            b.slot += 1;
            if (b.slot >= BUBBLE_MAX) b.age = Math.max(b.age, BUBBLE_LIFE);
        });
        bubbles.push({ mesh: mesh, material: material, texture: texture, age: 0, slot: 0, slotPos: 0 });
    }

    function removeBubble(index) {
        const b = bubbles[index];
        scene.remove(b.mesh);
        b.mesh.geometry.dispose();
        b.material.dispose();
        b.texture.dispose();
        bubbles.splice(index, 1);
    }

    // Each bubble pops out of the phone's top corner, flies to its place in the stack, slides up as newer ones arrive, then fades.
    function bubbleTick(now) {
        requestAnimationFrame(bubbleTick);
        const dt = Math.min(0.1, (now - lastBubbleFrame) / 1000);
        lastBubbleFrame = now;
        if (bubbles.length === 0) return;
        const rot = phoneGroup.rotation.z;
        const cosR = Math.cos(rot);
        const sinR = Math.sin(rot);
        const hx = (BODY.w / 2 / PX) * PHONE_SCALE;
        const hy = (BODY.h / 2 / PX) * PHONE_SCALE;
        const cornerX = phoneGroup.position.x + hx * cosR - hy * sinR;
        const cornerY = phoneGroup.position.y + hx * sinR + hy * cosR;
        const halfW = 5 * (window.innerWidth / window.innerHeight);
        const bw = BUB_W / PX;
        const bh = BUB_H / PX;
        for (let i = bubbles.length - 1; i >= 0; i -= 1) {
            const b = bubbles[i];
            b.age += dt;
            b.slotPos += (b.slot - b.slotPos) * (1 - Math.exp(-dt * 10));
            const pop = Math.min(1, b.age / BUBBLE_POP_SECONDS);
            const moved = 1 - Math.pow(1 - pop, 3);
            const targetX = Math.min(cornerX + BUBBLE_DX + bw / 2, halfW - bw / 2 - 0.2);
            const targetY = cornerY + BUBBLE_DY + bh / 2 + b.slotPos * (bh + BUBBLE_GAP);
            b.mesh.position.set(cornerX + (targetX - cornerX) * moved, cornerY + (targetY - cornerY) * moved, 7.5);
            b.mesh.scale.setScalar(Math.max(0.01, easeOutBack(pop)));
            b.mesh.rotation.z = (1 - pop) * -0.35;
            let fade = 1;
            if (b.age > BUBBLE_LIFE) fade = 1 - (b.age - BUBBLE_LIFE) / 0.5;
            if (fade <= 0) {
                removeBubble(i);
                continue;
            }
            b.material.opacity = Math.max(0, Math.min(1, pop * 3, fade));
        }
    }
    requestAnimationFrame(bubbleTick);

    // ---- The pop sound, made with Web Audio (no sound files). Browsers allow it after the first click or key press. ----
    let audioCtx = null;
    function audioContext() {
        if (!audioCtx) {
            const Ctor = window.AudioContext || window.webkitAudioContext;
            if (Ctor) audioCtx = new Ctor();
        }
        return audioCtx;
    }
    ['pointerdown', 'keydown'].forEach((name) => {
        window.addEventListener(name, () => {
            const unlocked = audioContext();
            if (unlocked && unlocked.state === 'suspended') unlocked.resume();
        }, { once: true });
    });
    function playPop() {
        if (POP_VOLUME <= 0) return;
        try {
            const a = audioContext();
            if (!a) return;
            if (a.state === 'suspended') a.resume();
            const t = a.currentTime;
            const osc = a.createOscillator();
            const gain = a.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(740, t);
            osc.frequency.exponentialRampToValueAtTime(1320, t + 0.09);
            gain.gain.setValueAtTime(0.0001, t);
            gain.gain.exponentialRampToValueAtTime(POP_VOLUME, t + 0.01);
            gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
            osc.connect(gain);
            gain.connect(a.destination);
            osc.start(t);
            osc.stop(t + 0.18);
        } catch (e) {
            console.warn('[Orbi] pop sound failed:', e);
        }
    }

    // ---- The message sequence ----
    let brainHeld = false;
    function holdBrain() {
        if (window.orbiBrain && !brainHeld) {
            window.orbiBrain.pause();
            brainHeld = true;
        }
    }
    function releaseBrain() {
        if (window.orbiBrain && brainHeld) {
            window.orbiBrain.resume();
            brainHeld = false;
        }
    }

    let messageCount = 0;
    let quietTimer = 0;
    let resetTimer = 0;
    let reacted = false;

    // A message arrives: the phone comes out if it is not out, the count goes up, a bubble pops, and Orbi reacts when many arrive.
    function receive(sender, text) {
        clearTimeout(resetTimer);
        clearTimeout(quietTimer);
        messageCount += 1;
        if (phoneTarget !== 1) {
            if (window.orbiState && window.orbiExpressions && window.orbiState.face() === 'sleepy') window.orbiExpressions.set('neutral');
            holdBrain();
            phoneShow(messageCount);
        } else {
            phoneSetCount(messageCount);
        }
        if (messageCount === REACT_AT_COUNT && window.orbiExpressions) {
            reacted = true;
            window.orbiExpressions.set('surprised');
        }
        spawnBubble(String(sender || 'Message'), String(text || ''));
        playPop();
        quietTimer = setTimeout(endSequence, QUIET_SECONDS * 1000);
    }

    // After a quiet spell the phone drops away, the bubbles fade, the face settles and the brain carries on.
    function endSequence() {
        clearTimeout(quietTimer);
        phoneHide();
        bubbles.forEach((b) => {
            b.age = Math.max(b.age, BUBBLE_LIFE);
        });
        clearTimeout(resetTimer);
        resetTimer = setTimeout(() => {
            messageCount = 0;
            if (reacted) {
                reacted = false;
                if (window.orbiExpressions) window.orbiExpressions.set('neutral');
            }
            releaseBrain();
            if (window.orbiBrain && window.orbiBrain.trigger && Math.random() < SMIRK_AFTER_MESSAGE) window.orbiBrain.trigger('smirk');
            else if (window.orbiBlush && Math.random() < BLUSH_AFTER_MESSAGE) window.orbiBlush.show(2.5, { strength: 0.5, drops: false });
        }, PHONE_OUT_SECONDS * 1000 + 300);
    }

    // Made-up messages for testing.
    const SAMPLE_MESSAGES = [
        ['Mom', 'Call me!'],
        ['Amina', 'Are you coming to class today?'],
        ['Brian', 'Did you see the match highlights? Send me the link when you get a minute'],
        ['Orders', 'New order waiting for confirmation'],
        ['Sarah', 'Lunch at one?'],
        ['Dad', 'Please check your email']
    ];
    let sampleIndex = 0;
    function simulate(count) {
        const n = Math.max(1, Math.round(count || 1));
        for (let i = 0; i < n; i += 1) {
            const sample = SAMPLE_MESSAGES[sampleIndex % SAMPLE_MESSAGES.length];
            sampleIndex += 1;
            setTimeout(() => receive(sample[0], sample[1]), i * 600);
        }
    }

    // Test key: M sends one made-up message, Shift+M sends a burst of six.
    window.addEventListener('keydown', (event) => {
        if (event.key !== 'm' && event.key !== 'M') return;
        simulate(event.shiftKey ? 6 : 1);
    });

    window.orbiProps = Object.freeze({
        phone: phoneShow,
        phoneHide: phoneHide,
        phoneCount: phoneSetCount,
        phoneIsUp: () => phoneTarget === 1,
        receive: receive,
        simulate: simulate,
        endSequence: endSequence
    });
    console.log("[Orbi] props ready. Press M for a test message (Shift+M sends a burst), or try orbiProps.receive('Mom', 'Call me!').");
}
