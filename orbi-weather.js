// orbi-weather.js - The current temperature for Orbi, from Open-Meteo (free for non-commercial use, no key, no account).
// It gives the brain one answer: is it hot? The shades gesture then wears the sunglasses. Everything fails quietly: with no location or no network, isHot() is false.
// Weather data by Open-Meteo.com (CC BY 4.0). Keep that credit in the README and in any about screen.
// Test from the DevTools console: orbiWeather.set(35) fakes a temperature, orbiWeather.set(null) goes back to the real one, orbiWeather.temp() shows it, orbiWeather.refresh() asks again.
// HOT_AT_C is the temperature (in Celsius) that counts as hot. REFRESH_MINUTES is how often it asks. PLACE_DECIMALS rounds the place before it is sent (2 is about one kilometre).
const HOT_AT_C = 30;
// The temperature (in Celsius) at or below which it counts as a cold day, for the shiver face.
const COLD_AT_C = 10;
const REFRESH_MINUTES = 30;
const PLACE_DECIMALS = 2;

let realTemp = null;
let fakeTemp = null;
let place = null;
let busy = false;

function getPlace() {
    if (place) return Promise.resolve(place);
    return new Promise((resolve, reject) => {
        if (!navigator.geolocation) {
            reject(new Error('this browser has no location'));
            return;
        }
        navigator.geolocation.getCurrentPosition((pos) => {
            place = { lat: pos.coords.latitude, lon: pos.coords.longitude };
            resolve(place);
        }, (err) => {
            reject(new Error((err && err.message) ? err.message : 'location not allowed'));
        }, { timeout: 15000, maximumAge: 3600000 });
    });
}

async function refresh() {
    if (busy) return;
    busy = true;
    try {
        const p = await getPlace();
        const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + p.lat.toFixed(PLACE_DECIMALS) + '&longitude=' + p.lon.toFixed(PLACE_DECIMALS) + '&current=temperature_2m';
        const response = await fetch(url);
        if (!response.ok) throw new Error('the weather service answered ' + response.status);
        const data = await response.json();
        const raw = (data && data.current) ? data.current.temperature_2m : null;
        const t = (raw === null || raw === undefined) ? NaN : Number(raw);
        if (!Number.isFinite(t)) throw new Error('no temperature in the answer');
        realTemp = t;
        console.log('[Orbi] weather: ' + t + ' C' + (t >= HOT_AT_C ? ' (hot)' : ''));
    } catch (e) {
        console.warn('[Orbi] weather unavailable: ' + ((e && e.message) ? e.message : e));
    } finally {
        busy = false;
    }
}

function currentTemp() {
    return fakeTemp !== null ? fakeTemp : realTemp;
}

function isHot() {
    const t = currentTemp();
    return t !== null && t >= HOT_AT_C;
}

function isCold() {
    const t = currentTemp();
    return t !== null && t <= COLD_AT_C;
}

function setFake(value) {
    if (value === null || value === undefined) fakeTemp = null;
    else if (Number.isFinite(Number(value))) fakeTemp = Number(value);
    console.log('[Orbi] weather test value: ' + (fakeTemp === null ? 'off, using the real temperature' : fakeTemp + ' C'));
    return currentTemp();
}

window.orbiWeather = Object.freeze({
    isHot: isHot,
    isCold: isCold,
    temp: currentTemp,
    refresh: refresh,
    set: setFake
});

refresh();
setInterval(refresh, REFRESH_MINUTES * 60000);
console.log('[Orbi] weather ready. The browser may ask for your location. Try orbiWeather.set(35) to fake a hot day.');