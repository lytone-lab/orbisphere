// orbi-brain.js - Autonomous behavior loop v6 (gesture table, interruptible gestures, test handles)
// Uses these hooks from main.js: orbiExpressions, orbiState, orbiGlance, orbiBrowBend, orbiHeadYaw, orbiScreenMotion, orbiSequences.
const BrainConfig = {
    boredThresholdMs: 15000,
    sleepyThresholdMs: 45000,
    nightSleepyThresholdMs: 20000,
    annoyedCooldownMs: 10000,
    tickRateMs: 1000,
    clickWindowMs: 1500,
    annoyedClicks: 4,
    curiousAfterIdleMs: 6000,
    clickLean: 0.8,
    yawnBeforeSleepChance: 0.6,
    happyHoldMs: 3200,
    surprisedHoldMs: 2400,
    pleadHoldMs: 4200,
    winkHoldMs: 1500,
    smirkHoldMs: 3000,
    smirkAfterChance: 0.35,
    excitedHoldMs: 3500,
    joyStep: 0.25,
    joyStepMs: 700,
    joyHoldMs: 2500,
    joyTapStep: 0.25,
    joyTapWindowMs: 3000,
    joyTapHoldMs: 4000,
    embarrassedHoldMs: 3500,
    confusedHoldMs: 3200,
    shadesHoldMs: 3000,
    shadesBragChance: 0.35,
    shadesStyleResetMs: 1500,
    heatFromC: 30,
    heatToC: 40,
    heatHoldMs: 8000,
    heatWeight: 4,
    coldFromC: 10,
    coldToC: 0,
    coldHoldMs: 8000,
    coldWeight: 4,
    workFrom: 9,
    workTo: 17,
    workSmartChance: 0.8,
    workShadesWeight: 3,
    msgShadesChance: 0.3,
    whoopsHoldMs: 3000,
    whoopsAfterMsgChance: 0.25,
    whoopsWeight: 2,
    burstChance: 0.35,
    burstCooldownMs: 120000
};

let currentMood = 'calm';
let lastInteractionTime = Date.now();
let isBusy = false;
let nextGestureTime = Date.now() + 2000;
let clickTimestamps = [];
let isTabVisible = true;
let brainPaused = false;
let runId = 0;
let currentGestureName = null;
let lastGesture = null;
const lastRunAt = {};
const INTERRUPTED = { interrupted: true };
const pendingWaits = new Set();

// A wait that can be cancelled the moment the user interacts.
function wait(ms) {
    return new Promise((resolve, reject) => {
        const entry = { timer: 0, reject: reject };
        entry.timer = setTimeout(() => {
            pendingWaits.delete(entry);
            resolve();
        }, ms);
        pendingWaits.add(entry);
    });
}

function cancelWaits() {
    const list = Array.from(pendingWaits);
    pendingWaits.clear();
    list.forEach((entry) => {
        clearTimeout(entry.timer);
        entry.reject(INTERRUPTED);
    });
}

function seqRunning() {
    return !!(window.orbiSequences && window.orbiSequences.isRunning && window.orbiSequences.isRunning());
}

// True while Orbi holds the phone (the message sequence, or orbiProps.phone() from the console). The brain stays still then.
function phoneUp() {
    return !!(window.orbiProps && window.orbiProps.phoneIsUp && window.orbiProps.phoneIsUp());
}

// Waits until the sequence that was just started has finished, instead of guessing how long it takes.
async function waitSequence(maxMs) {
    const end = Date.now() + maxMs;
    await wait(200);
    while (seqRunning() && Date.now() < end) await wait(200);
}

function faceName() {
    return (window.orbiState && window.orbiState.face) ? window.orbiState.face() : 'neutral';
}

// Faces change with the plain morph, the same as pressing a number key. The brain does not use the choreographed Z-key drift.
function goFace(name, opts) {
    window.orbiExpressions.set(name, opts);
}

function setGlance(x, y) {
    if (window.orbiGlance) window.orbiGlance.set(x, y);
    else if (window.orbiEyeExpressions) window.orbiEyeExpressions.setEyeTargets({ left: { pupilX: x * 0.4 }, right: { pupilX: x * 0.4 } });
}

function clearGlance() {
    if (window.orbiGlance) window.orbiGlance.clear();
    else if (window.orbiEyeExpressions) window.orbiEyeExpressions.reset();
}

// Puts temporary gesture effects back to the face own values. Skipped while a main.js sequence is playing, because it resets itself.
function tidy() {
    if (seqRunning()) return;
    try {
        clearGlance();
        if (window.orbiBrowBend) window.orbiBrowBend.reset();
        if (window.orbiHeadYaw) window.orbiHeadYaw.set(0);
    } catch (e) {
        console.warn('[Orbi Brain] tidy failed:', e);
    }
}

function getTimeOfDay() {
    const hour = new Date().getHours();
    if (hour >= 23 || hour < 6) return 'night';
    if (hour >= 6 && hour < 12) return 'morning';
    return 'day';
}

// True while the glasses cover the eyes (Patch G2). Then only a few gestures are allowed, because most faces look wrong behind glasses (the brows, the eyes and the sad or happy looks all clash with the frame).
// Edit the list to allow more. Clicks get a smirk, and the Annoyed and Curious reactions are skipped.
const GLASSES_GESTURES = ['idle', 'wander', 'smirk'];
function glassesOn() {
    return !!(window.orbiShades && window.orbiShades.cover && window.orbiShades.cover() > 0.2);
}
const awake = () => faceName() !== 'sleepy';
const plainBrows = () => ['neutral', 'sad', 'pity', 'grumpy', 'judging'].indexOf(faceName()) >= 0;

// The smirk reaction: "you saw what I did there". Aims at the mouse if it moved lately, otherwise at a random spot near a screen edge, holds, then goes back to Neutral.
// After these gestures Orbi may follow up with a smirk by himself.
const SMIRK_AFTER = ['wink', 'plead', 'wander', 'glance', 'notice'];
async function smirkReaction() {
    let x = lastMouse.x;
    let y = lastMouse.y;
    if (Date.now() - lastInteractionTime > 8000 || Math.abs(x) < 0.15) {
        x = (Math.random() > 0.5 ? 1 : -1) * (0.5 + Math.random() * 0.4);
        y = (Math.random() * 1.2) - 0.6;
    }
    goFace('smirk', { side: x < 0 ? 'left' : 'right', look: [x, y], drift: [x * 0.5, y * 0.5] });
    await wait(BrainConfig.smirkHoldMs);
    goFace('neutral');
    await wait(500);
}
// Which glasses Orbi wears. The sunglasses come on a hot day (when a weather source says so, later) or when he just wants to brag.
// The smart glasses are for feeling confident, smart or professional. shadesBragChance (in BrainConfig) is how often he brags with the sunglasses.
// A weather source only needs to provide window.orbiWeather.isHot() returning true or false.
let shadesForced = null;
let messageShades = false;
// Working hours: weekdays between the two hours in BrainConfig. Then Orbi feels professional and prefers the smart glasses.
function workHours() {
    const d = new Date();
    const day = d.getDay();
    const h = d.getHours();
    return day >= 1 && day <= 5 && h >= BrainConfig.workFrom && h < BrainConfig.workTo;
}
function pickShadesStyle() {
    if (shadesForced) return shadesForced;
    const hot = !!(window.orbiWeather && window.orbiWeather.isHot && window.orbiWeather.isHot());
    if (hot) return 'sun';
    if (messageShades) return 'smart';
    if (workHours() && Math.random() < BrainConfig.workSmartChance) return 'smart';
    return Math.random() < BrainConfig.shadesBragChance ? 'sun' : 'smart';
}
// The hot face: how hot it feels comes from the temperature. The two temperatures (just warm = level 0, melting = level 1) are in BrainConfig. Without a reading it uses the middle level.
function weatherHot() {
    return !!(window.orbiWeather && window.orbiWeather.isHot && window.orbiWeather.isHot());
}
function heatLevelNow() {
    const t = (window.orbiWeather && window.orbiWeather.temp) ? Number(window.orbiWeather.temp()) : NaN;
    if (!Number.isFinite(t)) return 0.5;
    return Math.max(0, Math.min(1, (t - BrainConfig.heatFromC) / (BrainConfig.heatToC - BrainConfig.heatFromC)));
}

// The cold face: how cold it feels comes from the temperature. The two temperatures (just chilly = level 0, freezing = level 1) are in BrainConfig. Without a reading it uses the middle level.
function weatherCold() {
    return !!(window.orbiWeather && window.orbiWeather.isCold && window.orbiWeather.isCold());
}
function coldLevelNow() {
    const raw = (window.orbiWeather && window.orbiWeather.temp) ? window.orbiWeather.temp() : null;
    if (raw === null || raw === undefined) return 0.5;
    const t = Number(raw);
    if (!Number.isFinite(t)) return 0.5;
    return Math.max(0, Math.min(1, (BrainConfig.coldFromC - t) / (BrainConfig.coldFromC - BrainConfig.coldToC)));
}
// Plays the emoji wall and waits until it has finished. A click cancels the wall by itself, and the wait is cancelled with the gesture.
async function burstAndWait() {
    lastRunAt.burst = Date.now();
    window.orbiBurst.play();
    await wait(1500);
    while (window.orbiBurst.isOn()) await wait(300);
}
// Every gesture lives here. cooldown is the minimum time before it can be picked again. when says if it makes sense right now.
// gap is the pause range after it. repeatOk lets it run twice in a row.
const GESTURES = {
    idle: {
        repeatOk: true,
        run: async () => {
            await wait(1000);
        }
    },
    blink: {
        repeatOk: true,
        gap: [300, 2500],
        run: async () => {
            window.orbiExpressions.blink();
            await wait(400);
        }
    },
    reactClick: {
        repeatOk: true,
        gap: [800, 2500],
        run: async () => {
            if (glassesOn()) {
                // Behind glasses a click gets a smirk toward the click, not Happy or Surprised.
                goFace('smirk', { side: lastClick.x < 0 ? 'left' : 'right', look: [lastClick.x, lastClick.y], drift: [lastClick.x * 0.5, lastClick.y * 0.5] });
                await wait(BrainConfig.smirkHoldMs);
                goFace('neutral');
                await wait(500);
                return;
            }
            const face = Math.random() > 0.5 ? 'happy' : 'surprised';
            goFace(face, { drift: [lastClick.x * BrainConfig.clickLean, lastClick.y * BrainConfig.clickLean] });
            // Happy takes 1.6 seconds to grow and Surprised blinks in first, so each is held long enough to be seen before it relaxes.
            await wait(face === 'happy' ? BrainConfig.happyHoldMs : BrainConfig.surprisedHoldMs);
            goFace('neutral');
            await wait(500);
        }
    },
    annoyed: {
        repeatOk: true,
        gap: [2500, 4500],
        run: async () => {
            goFace('unamused');
            await wait(1000);
            goFace('judging');
            await wait(1000);
            goFace('grumpy');
            await wait(1500);
            goFace('neutral');
            await wait(500);
        }
    },
    smirk: {
        cooldown: 12000,
        when: awake,
        gap: [1500, 4000],
        run: async () => {
            await smirkReaction();
        }
    },
    excited: {
        cooldown: 30000,
        when: awake,
        gap: [1500, 4000],
        run: async () => {
            // Gets excited toward the mouse if it moved lately, otherwise toward a random spot near a screen edge.
            let x = lastMouse.x;
            let y = lastMouse.y;
            if (Date.now() - lastInteractionTime > 8000 || Math.abs(x) < 0.15) {
                x = (Math.random() > 0.5 ? 1 : -1) * (0.5 + Math.random() * 0.4);
                y = (Math.random() * 1.2) - 0.6;
            }
            goFace('excited', { look: [x, y], drift: [x * 0.5, y * 0.5] });
            await wait(BrainConfig.excitedHoldMs);
            goFace('neutral');
            await wait(500);
        }
    },
    joy: {
        cooldown: 20000,
        when: awake,
        gap: [1500, 4000],
        run: async () => {
            // Orbi decides how far the joy goes. It rises one step at a time toward the mouse (or a random spot near an edge) and stops at a level it picks:
            // a small thing makes a small smile, a big thing ends in the full crescent eyes.
            let x = lastMouse.x;
            let y = lastMouse.y;
            if (Date.now() - lastInteractionTime > 8000 || Math.abs(x) < 0.15) {
                x = (Math.random() > 0.5 ? 1 : -1) * (0.5 + Math.random() * 0.4);
                y = (Math.random() * 1.2) - 0.6;
            }
            const stops = [0, 0.25, 0.5, 0.75, 1];
            const stop = stops[Math.floor(Math.random() * stops.length)];
            const steps = Math.max(1, Math.round(stop / BrainConfig.joyStep));
            for (let i = 0; i <= steps; i += 1) {
                const level = Math.min(stop, i * BrainConfig.joyStep);
                goFace('joy', { level: level, look: [x, y], drift: [x * 0.5, y * 0.5] });
                await wait(BrainConfig.joyStepMs);
            }
            await wait(BrainConfig.joyHoldMs);
            if (stop >= 1 && window.orbiBurst && !glassesOn() && Date.now() - (lastRunAt.burst || 0) > BrainConfig.burstCooldownMs && Math.random() < BrainConfig.burstChance) await burstAndWait();
            goFace('neutral');
            await wait(500);
        }
    },
    embarrassed: {
        cooldown: 40000,
        when: () => awake() && !!window.orbiBlush,
        gap: [2000, 5000],
        run: async () => {
            // Sad face, a glance away and down, blush and sweat drops, then back to Neutral.
            const dir = Math.random() > 0.5 ? 1 : -1;
            goFace('sad', { drift: [dir * 0.35, -0.15] });
            setGlance(dir, -0.5);
            window.orbiBlush.show(BrainConfig.embarrassedHoldMs / 1000 + 0.5);
            await wait(BrainConfig.embarrassedHoldMs);
            window.orbiBlush.hide();
            goFace('neutral');
            await wait(500);
        }
    },
    confused: {
        cooldown: 35000,
        when: () => awake() && !!window.orbiQuestion,
        gap: [2000, 5000],
        run: async () => {
            // The Curious face, a head tilt, a look toward one side and a question mark floating there, then back to Neutral.
            const dir = Math.random() > 0.5 ? 1 : -1;
            goFace('curious', { side: Math.random() > 0.5 ? 'left' : 'right', look: [dir * 0.6, 0.3], drift: [dir * 0.3, 0.1] });
            window.orbiHeadYaw.set(dir * 0.6);
            window.orbiQuestion.show(BrainConfig.confusedHoldMs / 1000, dir);
            await wait(BrainConfig.confusedHoldMs);
            window.orbiQuestion.hide();
            window.orbiHeadYaw.set(0);
            goFace('neutral');
            await wait(500);
        }
    },
    shades: {
        cooldown: 60000,
        when: () => awake() && !!window.orbiShades,
        gap: [2500, 6000],
        run: async () => {
            // The sunglasses drop, he smirks toward a side and holds it, sometimes peeks over the glasses, then they lift off. They always come off, even if a click interrupts.
            const dir = Math.random() > 0.5 ? 1 : -1;
            const style = pickShadesStyle();
            const styleBefore = window.orbiShades.style();
            console.log('[Orbi Brain] shades style: ' + style);
            try {
                window.orbiShades.on(0, style);
                await wait(1300);
                goFace('smirk', { side: dir < 0 ? 'left' : 'right', look: [dir * 0.7, 0], drift: [dir * 0.4, 0] });
                await wait(BrainConfig.shadesHoldMs);
                if (Math.random() < 0.5) {
                    window.orbiShades.peek(0, style);
                    await wait(1600);
                }
            } finally {
                window.orbiShades.off();
                // Once the glasses are gone, the key X goes back to the style that was active before. The wait lets the lift-off finish first.
                setTimeout(() => {
                    if (window.orbiShades.state() === 'off') window.orbiShades.style(styleBefore);
                }, BrainConfig.shadesStyleResetMs);
            }
            goFace('neutral');
            await wait(800);
        }
    },
    hot: {
        cooldown: 180000,
        when: () => awake() && !!window.orbiHeat && weatherHot(),
        gap: [2500, 6000],
        run: async () => {
            // Too warm: the hot face starts a little below the wanted level, rises to the level the temperature asks for, holds, then goes back to Neutral. Skipped behind glasses.
            if (glassesOn()) return;
            const level = heatLevelNow();
            goFace('hot', { level: Math.max(0, level - 0.35) });
            await wait(1500);
            goFace('hot', { level: level });
            await wait(BrainConfig.heatHoldMs);
            goFace('neutral');
            await wait(800);
        }
    },
    cold: {
        cooldown: 180000,
        when: () => awake() && !!window.orbiCold && weatherCold(),
        gap: [2500, 6000],
        run: async () => {
            // Too cold: the cold face starts a little below the wanted level, rises to the level the temperature asks for, holds, then goes back to Neutral. Skipped behind glasses.
            if (glassesOn()) return;
            const level = coldLevelNow();
            goFace('cold', { level: Math.max(0, level - 0.35) });
            await wait(1500);
            goFace('cold', { level: level });
            await wait(BrainConfig.coldHoldMs);
            goFace('neutral');
            await wait(800);
        }
    },
    whoops: {
        cooldown: 40000,
        when: awake,
        gap: [2000, 5000],
        run: async () => {
            // Oops: the face glances to one side with a blush and a wobbly smirk, holds, then goes back to Neutral. Skipped behind glasses.
            if (glassesOn()) return;
            const dir = Math.random() > 0.5 ? 1 : -1;
            goFace('whoops', { side: dir < 0 ? 'left' : 'right', drift: [dir * 0.3, -0.1] });
            await wait(BrainConfig.whoopsHoldMs);
            goFace('neutral');
            await wait(500);
        }
    },
    burst: {
        cooldown: 120000,
        when: () => awake() && !!window.orbiBurst,
        gap: [3000, 7000],
        run: async () => {
            // Test handle: the emoji wall on its own. Skipped behind glasses.
            if (glassesOn()) return;
            await burstAndWait();
            goFace('neutral');
            await wait(500);
        }
    },
    wink: {
        cooldown: 25000,
        when: awake,
        gap: [1500, 4000],
        run: async () => {
            // Winks toward the mouse if it moved lately, otherwise toward a random spot near a screen edge. The closing eye is the one on that side.
            let x = lastMouse.x;
            let y = lastMouse.y;
            if (Date.now() - lastInteractionTime > 8000 || Math.abs(x) < 0.15) {
                x = (Math.random() > 0.5 ? 1 : -1) * (0.5 + Math.random() * 0.4);
                y = (Math.random() * 1.2) - 0.6;
            }
            goFace('wink', { side: x < 0 ? 'left' : 'right', look: [x, y], drift: [x * 0.6, y * 0.6] });
            await wait(BrainConfig.winkHoldMs);
            goFace('neutral');
            await wait(500);
        }
    },
    wander: {
        cooldown: 8000,
        when: awake,
        run: async () => {
            window.orbiScreenMotion.moveTo((Math.random() * 1.4) - 0.7, (Math.random() * 1.4) - 0.7);
            await wait(2500);
        }
    },
    glance: {
        cooldown: 3000,
        when: awake,
        run: async () => {
            setGlance(Math.random() > 0.5 ? 1 : -1, 0);
            await wait(800);
            clearGlance();
            await wait(300);
        }
    },
    browTwitch: {
        cooldown: 10000,
        when: plainBrows,
        run: async () => {
            window.orbiBrowBend.set('both', { mid: 0.15 });
            await wait(400);
            window.orbiBrowBend.reset();
            await wait(400);
        }
    },
    sigh: {
        cooldown: 20000,
        when: awake,
        run: async () => {
            goFace('sad');
            await wait(1500);
            goFace('neutral');
            await wait(300);
        }
    },
    plead: {
        cooldown: 40000,
        when: awake,
        run: async () => {
            goFace('pleading');
            await wait(BrainConfig.pleadHoldMs);
            goFace('neutral');
            await wait(300);
        }
    },
    yawn: {
        cooldown: 20000,
        gap: [1500, 4000],
        run: async () => {
            const ex = window.orbiExpressions;
            if (Math.random() > 0.5) ex.yawn();
            else ex.yawnFlat();
            await waitSequence(20000);
        }
    },
    wakeUp: {
        repeatOk: true,
        run: async () => {
            window.orbiExpressions.waking();
            await waitSequence(40000);
        }
    },
    goSleepy: {
        repeatOk: true,
        run: async () => {
            // A tired Orbi sometimes yawns first, then drops to Sleepy with the plain morph.
            if (Math.random() < BrainConfig.yawnBeforeSleepChance && faceName() !== 'sleepy') {
                const ex = window.orbiExpressions;
                if (Math.random() > 0.5) ex.yawn();
                else ex.yawnFlat();
                await waitSequence(20000);
            }
            goFace('sleepy');
            if (window.orbiScreenMotion) window.orbiScreenMotion.center();
            await wait(1000);
        }
    },
    curiousMouse: {
        cooldown: 15000,
        when: awake,
        gap: [1500, 4000],
        run: async () => {
            goFace('curious', { side: Math.random() > 0.5 ? 'left' : 'right', look: [lastMouse.x, lastMouse.y], drift: [lastMouse.x * 0.6, lastMouse.y * 0.6] });
            for (let i = 0; i < 8; i += 1) {
                await wait(350);
                if (window.orbiCuriousLook) window.orbiCuriousLook.set(lastMouse.x, lastMouse.y);
            }
            goFace('neutral');
            await wait(400);
        }
    },
    notice: {
        cooldown: 30000,
        when: awake,
        gap: [1500, 4000],
        run: async () => {
            const x = (Math.random() > 0.5 ? 1 : -1) * (0.6 + Math.random() * 0.35);
            const y = (Math.random() * 1.2) - 0.6;
            goFace('curious', { side: Math.random() > 0.5 ? 'left' : 'right', look: [x, y], drift: [x * 0.7, y * 0.7] });
            await wait(3200);
            goFace('neutral');
            await wait(400);
        }
    }
};

function poolFor(mood, timeOfDay) {
    if (mood === 'calm') {
        if (timeOfDay === 'morning') return [['blink', 30], ['glance', 20], ['wander', 20], ['browTwitch', 5], ['notice', 5], ['wink', 3], ['joy', 4], ['embarrassed', 2], ['confused', 2], ['shades', 1], ['idle', 15]];
        if (timeOfDay === 'night') return [['blink', 40], ['yawn', 10], ['glance', 10], ['idle', 40]];
        return [['blink', 35], ['glance', 15], ['wander', 15], ['browTwitch', 10], ['plead', 2], ['notice', 4], ['wink', 3], ['joy', 4], ['embarrassed', 2], ['confused', 2], ['shades', 1], ['idle', 18]];
    }
    if (mood === 'bored') return [['blink', 15], ['glance', 20], ['wander', 25], ['sigh', 10], ['plead', 5], ['yawn', 5], ['notice', 8], ['wink', 4], ['idle', 20]];
    if (mood === 'sleepy') return [['blink', 10], ['yawn', 20], ['idle', 70]];
    if (mood === 'annoyed') return [['idle', 80], ['glance', 20]];
    return [['idle', 100]];
}

// Weighted pick that skips gestures on cooldown, gestures that do not fit the face right now, and an immediate repeat.
function pickFrom(pool) {
    const now = Date.now();
    const usable = pool.filter((item) => {
        const gesture = GESTURES[item[0]];
        if (!gesture) return false;
        if (gesture.when && !gesture.when()) return false;
        if (glassesOn() && GLASSES_GESTURES.indexOf(item[0]) < 0) return false;
        if (item[0] === lastGesture && !gesture.repeatOk) return false;
        if (gesture.cooldown && now - (lastRunAt[item[0]] || 0) < gesture.cooldown) return false;
        return true;
    });
    const total = usable.reduce((sum, item) => sum + item[1], 0);
    if (total <= 0) return 'idle';
    let roll = Math.random() * total;
    for (const item of usable) {
        roll -= item[1];
        if (roll <= 0) return item[0];
    }
    return 'idle';
}

function decideNextGesture() {
    if (!isTabVisible || brainPaused) return 'idle';
    const elapsed = Date.now() - lastInteractionTime;
    const timeOfDay = getTimeOfDay();

    if (currentMood === 'annoyed' && elapsed > BrainConfig.annoyedCooldownMs) currentMood = 'calm';

    if (currentMood !== 'annoyed') {
        const sleepThreshold = timeOfDay === 'night' ? BrainConfig.nightSleepyThresholdMs : BrainConfig.sleepyThresholdMs;
        if (elapsed > sleepThreshold && currentMood !== 'sleepy') {
            currentMood = 'sleepy';
            return 'goSleepy';
        }
        if (elapsed > BrainConfig.boredThresholdMs && elapsed <= sleepThreshold) currentMood = 'bored';
        else if (elapsed <= BrainConfig.boredThresholdMs) currentMood = 'calm';
    }
    const pool = poolFor(currentMood, timeOfDay);
    if ((currentMood === 'calm' || currentMood === 'bored') && weatherHot()) pool.push(['hot', BrainConfig.heatWeight]);
    if ((currentMood === 'calm' || currentMood === 'bored') && weatherCold()) pool.push(['cold', BrainConfig.coldWeight]);
    if (currentMood === 'calm') pool.push(['whoops', BrainConfig.whoopsWeight]);
    if (currentMood === 'calm' && workHours()) pool.push(['shades', BrainConfig.workShadesWeight]);
    return pickFrom(pool);
}

// options.ignoreSequence lets a user action override a running sequence. options.ignorePause is for manual tests.
async function executeGesture(name, options) {
    const o = options || {};
    const gesture = GESTURES[name];
    if (!gesture) {
        console.warn('[Orbi Brain] unknown gesture: ' + name);
        return;
    }
    if (!window.orbiExpressions) return;
    if (isBusy) return;
    if (brainPaused && !o.ignorePause) return;
    if (seqRunning() && !o.ignoreSequence) return;
    if (phoneUp() && !o.ignorePause) return;

    isBusy = true;
    const myRun = ++runId;
    currentGestureName = name;
    lastGesture = name;
    lastRunAt[name] = Date.now();
    try {
        await gesture.run();
        if (SMIRK_AFTER.indexOf(name) >= 0 && awake() && Date.now() - (lastRunAt.smirk || 0) > 12000 && Math.random() < BrainConfig.smirkAfterChance) {
            lastRunAt.smirk = Date.now();
            currentGestureName = 'smirk';
            await smirkReaction();
        }
    } catch (e) {
        if (e !== INTERRUPTED) console.error('[Orbi Brain] gesture "' + name + '" failed:', e);
    } finally {
        if (myRun === runId) {
            isBusy = false;
            currentGestureName = null;
            const gap = gesture.gap || [500, 3000];
            nextGestureTime = Date.now() + gap[0] + Math.random() * (gap[1] - gap[0]);
        }
    }
}

// Stops the running gesture right away. The gesture ends without running its remaining steps.
function interruptGesture() {
    if (!isBusy) return;
    runId += 1;
    isBusy = false;
    currentGestureName = null;
    cancelWaits();
    tidy();
}

document.addEventListener('visibilitychange', () => {
    isTabVisible = !document.hidden;
    if (isTabVisible) lastInteractionTime = Date.now();
    if (brainPaused) return;
    if (!isTabVisible) {
        currentMood = 'sleepy';
        interruptGesture();
        executeGesture('goSleepy', { ignoreSequence: true });
    } else {
        currentMood = 'calm';
        interruptGesture();
        executeGesture('wakeUp', { ignoreSequence: true });
    }
});

// Where the mouse and the last click are, from -1 to 1 (x right, y up). The stimulus for Curious and for the lean.
const lastMouse = { x: 0, y: 0 };
const lastClick = { x: 0, y: 0 };

window.addEventListener('mousemove', (event) => {
    const now = Date.now();
    const idleBefore = now - lastInteractionTime;
    lastInteractionTime = now;
    lastMouse.x = (event.clientX / window.innerWidth) * 2 - 1;
    lastMouse.y = -(event.clientY / window.innerHeight) * 2 + 1;
    if (brainPaused) return;
    if (currentMood === 'annoyed') currentMood = 'calm';
    if (currentMood === 'sleepy' || currentMood === 'bored') {
        currentMood = 'calm';
        if (isBusy && currentGestureName === 'goSleepy') interruptGesture();
        else if (!isBusy) executeGesture('wakeUp', { ignoreSequence: true });
    } else if (idleBefore >= BrainConfig.curiousAfterIdleMs && !isBusy && awake() && !glassesOn()) {
        executeGesture('curiousMouse');
    }
});
window.addEventListener('mousedown', (event) => {
    lastClick.x = (event.clientX / window.innerWidth) * 2 - 1;
    lastClick.y = -(event.clientY / window.innerHeight) * 2 + 1;
    const now = Date.now();
    lastInteractionTime = now;
    if (brainPaused) return;
    clickTimestamps.push(now);
    clickTimestamps = clickTimestamps.filter((t) => now - t < BrainConfig.clickWindowMs);
    if (currentMood === 'sleepy' || currentMood === 'bored') currentMood = 'calm';

    if (clickTimestamps.length >= BrainConfig.annoyedClicks && !glassesOn()) {
        currentMood = 'annoyed';
        clickTimestamps = [];
        interruptGesture();
        executeGesture('annoyed', { ignoreSequence: true });
    } else if (!(isBusy && (currentGestureName === 'reactClick' || currentGestureName === 'annoyed'))) {
        interruptGesture();
        executeGesture('reactClick', { ignoreSequence: true });
    }
});

setInterval(() => {
    if (isBusy || brainPaused) return;
    if (seqRunning() || phoneUp()) return;
    if (Date.now() >= nextGestureTime) {
        executeGesture(decideNextGesture());
    }
}, BrainConfig.tickRateMs);

// Pause and resume as before. trigger, setMood, status and gestures are for testing from the DevTools console.
window.orbiBrain = {
    pause: () => { brainPaused = true; },
    resume: () => { brainPaused = false; },
    trigger: (name) => {
        interruptGesture();
        return executeGesture(name, { ignorePause: true, ignoreSequence: true });
    },
    setMood: (mood) => { currentMood = mood; },
    gestures: () => Object.keys(GESTURES),
    shadesStyle: (name) => {
        shadesForced = (name === 'sun' || name === 'smart') ? name : null;
        console.log('[Orbi Brain] shades style: ' + (shadesForced || 'by reason (hot day or bragging = sun, otherwise smart)'));
        return shadesForced || 'random';
    },
    status: () => ({
        mood: currentMood,
        face: faceName(),
        busy: isBusy,
        gesture: currentGestureName,
        last: lastGesture,
        paused: brainPaused,
        tabVisible: isTabVisible,
        idleSeconds: Math.round((Date.now() - lastInteractionTime) / 1000),
        nextGestureInSeconds: Math.max(0, Math.round((nextGestureTime - Date.now()) / 1000))
    })
};
// A message that arrives through the phone sequence can make Orbi put on the smart glasses afterwards, as if reading something important.
// The chance is in BrainConfig. The hook wraps the receive function of the props once it exists.
const sleepPlain = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function watchMessageEnd() {
    const end = Date.now() + 60000;
    await sleepPlain(1500);
    while (phoneUp() && Date.now() < end) await sleepPlain(500);
    const roll = Math.random();
    if (roll >= BrainConfig.msgShadesChance) {
        if (roll < BrainConfig.msgShadesChance + BrainConfig.whoopsAfterMsgChance && awake() && !glassesOn() && !brainPaused) {
            await sleepPlain(1500);
            await executeGesture('whoops');
        }
        return;
    }
    if (glassesOn() || !awake() || brainPaused) return;
    if (Date.now() - (lastRunAt.shades || 0) < 60000) return;
    await sleepPlain(1500);
    messageShades = true;
    try {
        await executeGesture('shades');
    } finally {
        messageShades = false;
    }
}
function hookMessages() {
    const p = window.orbiProps;
    if (!p || typeof p.receive !== 'function') return false;
    if (Object.isFrozen(p)) {
        console.warn('[Orbi Brain] props are frozen, the message glasses signal is off');
        return true;
    }
    const original = p.receive;
    p.receive = function () {
        const result = original.apply(this, arguments);
        watchMessageEnd();
        return result;
    };
    return true;
}
const hookTimer = setInterval(() => {
    if (hookMessages()) clearInterval(hookTimer);
}, 1000);
// Joy test mode: while it is on the brain is paused and each click raises the joy level one step. Clicks that come within joyTapWindowMs of each other keep raising it,
// a longer pause starts again from the Happy level. After joyTapHoldMs without a click Orbi goes back to Neutral. Turn it on with orbiBrain.joyTest(true).
let joyTestOn = false;
let joyTapLevel = 0;
let joyTapLast = 0;
let joyTapTimer = 0;
window.addEventListener('mousedown', () => {
    if (!joyTestOn) return;
    const now = Date.now();
    joyTapLevel = (now - joyTapLast > BrainConfig.joyTapWindowMs) ? 0 : Math.min(1, joyTapLevel + BrainConfig.joyTapStep);
    joyTapLast = now;
    window.orbiExpressions.set('joy', { level: joyTapLevel, look: [lastClick.x, lastClick.y], drift: [lastClick.x * 0.5, lastClick.y * 0.5] });
    clearTimeout(joyTapTimer);
    joyTapTimer = setTimeout(() => { window.orbiExpressions.set('neutral'); }, BrainConfig.joyTapHoldMs);
});
window.orbiBrain.joyTest = (on) => {
    joyTestOn = !!on;
    clearTimeout(joyTapTimer);
    if (joyTestOn) {
        interruptGesture();
        brainPaused = true;
    } else {
        brainPaused = false;
    }
    console.log('[Orbi Brain] joy test mode: ' + (joyTestOn ? 'on, click to raise the level' : 'off'));
    return joyTestOn;
};console.log('Orbi Brain v6 online. Interruptible gestures, test handles active.');
