// TaterCam — face-tracked baked potato avatar. One file for the Windows app and the web/phone version.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildTater, RealFace, CartoonFace, OneEuro, TOP, BONE_Y } from './tater.js';
import { SLOTS, ITEMS, DEFAULT_OUTFIT, CUSTOM, CREDITS, OUTFITS } from './wardrobe.js';
import { initStreamAlerts } from './streamalerts.js';

const IS_DESKTOP = !!window.tater;
const IS_PHONE = !IS_DESKTOP && (matchMedia('(pointer: coarse)').matches || innerWidth < 760);
const MP = IS_DESKTOP
  ? { lib: './node_modules/@mediapipe/tasks-vision/vision_bundle.mjs', wasm: './node_modules/@mediapipe/tasks-vision/wasm', model: './assets/face_landmarker.task' }
  : { lib: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs', wasm: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm',
      model: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task' };
const $ = id => document.getElementById(id);
const store = {
  get(k, d) { try { const v = localStorage.getItem('tater.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('tater.' + k, JSON.stringify(v)); } catch {} }
};
const settings = Object.assign({ faceMode: 'real', tint: 0.3, featSize: 1, motion: 1, bg: 'green', steam: true, preview: true }, store.get('settings', {}));
// carry over settings from older versions
if (store.get('faceMode', null)) settings.faceMode = store.get('faceMode'); if (store.get('tint', null) !== null) settings.tint = store.get('tint', 0.3);
const saveSettings = () => store.set('settings', settings);

// ---------- Scene ----------
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, IS_PHONE ? 1.5 : 2));
renderer.setSize(innerWidth, innerHeight);
renderer.setClearColor(0x000000, 0);
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;
$('stage').appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.85;
const camera = new THREE.PerspectiveCamera(28, innerWidth / innerHeight, 0.1, 100);
// three-point studio lighting: warm key, cool fill, bright rim to separate the tater from the background
scene.add(new THREE.HemisphereLight(0xfff4e6, 0x3a2a1c, 0.55));
const key = new THREE.DirectionalLight(0xfff1de, 2.6); key.position.set(3, 4, 5); scene.add(key);
const fill = new THREE.DirectionalLight(0xcfdcff, 0.55); fill.position.set(-4, 1, 3); scene.add(fill);
const rimL = new THREE.DirectionalLight(0xffe2b8, 1.6); rimL.position.set(-3, 3, -4); scene.add(rimL);
const rimR = new THREE.DirectionalLight(0xd9e6ff, 1.0); rimR.position.set(3.5, 1.5, -3.5); scene.add(rimR);
let panelOpen = true;
function fitCamera() {
  camera.aspect = innerWidth / innerHeight;
  camera.position.set(0, 0.1, 9.6 * Math.max(1, 0.8 / camera.aspect)); camera.lookAt(0, 0.05, 0);
  // while the panel is open on a wide screen, centre the tater in the space beside it
  if (panelOpen && innerWidth > 760) camera.setViewOffset(innerWidth, innerHeight, -186, 0, innerWidth, innerHeight);
  else if (panelOpen) { camera.position.z *= 1.3; camera.setViewOffset(innerWidth, innerHeight, 0, innerHeight * 0.27, innerWidth, innerHeight); }   // phone: lift the tater above the bottom sheet
  else camera.clearViewOffset();
  camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight);
}
fitCamera(); addEventListener('resize', fitCamera);

// ---------- The tater ----------
const statusEl = $('status');
const setStatus = (text, kind = '') => { statusEl.textContent = text; statusEl.title = text; statusEl.dataset.kind = kind; };
const avatar = new THREE.Group(); scene.add(avatar);
const rig = buildTater({ skinSize: IS_PHONE ? 512 : 1024, textureBase: './assets/', hiRes: !IS_PHONE });
avatar.add(rig.mesh);
const { hip, waist, head } = rig.bones;
const cartoon = new CartoonFace(rig.anchors.head);
const realFace = new RealFace(rig.anchors.head);
setStatus('Camera off');

// ---------- Wardrobe ----------
const outfit = { ...DEFAULT_OUTFIT, ...store.get('outfit3', {}) };
const worn = {};
function disposeDeep(o) {
  o.traverse(n => {
    if (n.geometry) n.geometry.dispose();
    for (const m of (Array.isArray(n.material) ? n.material : n.material ? [n.material] : [])) { for (const k in m) if (m[k] && m[k].isTexture && !m[k].userData.shared) m[k].dispose(); m.dispose(); }
  });
}
function equip(slot, id) {
  const cur = worn[slot];
  if (cur && cur.obj) { cur.obj.parent && cur.obj.parent.remove(cur.obj); disposeDeep(cur.obj); }
  worn[slot] = { id: 'none' };
  const item = ITEMS.find(i => i.id === id && i.slot === slot);
  if (item) {
    try {
      const built = item.build();
      rig.anchors[item.anchor || SLOTS.find(s => s.id === slot).anchor].add(built.obj); worn[slot] = { id, ...built };
    } catch (e) { console.error('Could not build', id, e); setStatus('Could not load ' + item.name + '.', 'warn'); }
  }
  outfit[slot] = worn[slot].id; store.set('outfit3', outfit); renderWardrobe();
}
function wearOutfit(o) { for (const s of SLOTS) { const id = o[s.id] || 'none'; if ((worn[s.id] && worn[s.id].id) !== id) equip(s.id, id); } }

const SLOT_ORDER = ['head', 'eyes', 'face', 'ears', 'hair', 'beard', 'stache', 'neck', 'body', 'kit', 'back', 'pack', 'belt'];
const SLOT_LABEL = { head: 'Headwear', eyes: 'Eyewear', face: 'Face', ears: 'Headsets', hair: 'Hair', beard: 'Beard', stache: 'Mustache', neck: 'Neck', body: 'Armor & Suits', kit: 'Kit', back: 'Rifle', pack: 'Backpack', belt: 'Belt' };
let activeSlot = store.get('activeSlot', 'head');
const thumb = id => `./assets/thumbs/${id}.jpg`;
function renderWardrobe() {
  const chips = SLOT_ORDER.filter(s => ITEMS.some(i => i.slot === s)).map(s => {
    const on = outfit[s] && outfit[s] !== 'none';
    return `<button class="chip ${s === activeSlot ? 'active' : ''}" data-slot="${s}">${SLOT_LABEL[s]}${on ? '<i></i>' : ''}</button>`;
  }).join('');
  const items = ITEMS.filter(i => i.slot === activeSlot);
  const cards = [`<button class="card none ${outfit[activeSlot] === 'none' ? 'on' : ''}" data-slot="${activeSlot}" data-id="none"><span class="ph">∅</span><b>None</b></button>`]
    .concat(items.map(i => `<button class="card ${outfit[activeSlot] === i.id ? 'on' : ''}" data-slot="${i.slot}" data-id="${i.id}"><img loading="lazy" src="${thumb(i.id)}" alt="" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'ph',textContent:'${i.name[0]}'}))"><b>${i.name}</b></button>`)).join('');
  $('chips').innerHTML = chips; $('cards').innerHTML = cards;
  $('looks').innerHTML = OUTFITS.map((o, i) => `<button class="look" data-look="${i}">${o.name}</button>`).join('') + '<button class="look ghost" data-look="clear">Clear all</button>';
}
$('wardrobeTab').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.classList.contains('chip')) { activeSlot = b.dataset.slot; store.set('activeSlot', activeSlot); renderWardrobe(); }
  else if (b.classList.contains('card')) equip(b.dataset.slot, b.dataset.id);
  else if (b.dataset.look === 'clear') wearOutfit(DEFAULT_OUTFIT);
  else if (b.dataset.look !== undefined) wearOutfit(OUTFITS[+b.dataset.look].outfit);
  b.blur();
});
for (const s of SLOTS) equip(s.id, outfit[s.id]);

// ---------- Logos (cap + pouch tins) ----------
function loadLogo(kind, src) {
  return new Promise(res => {
    const im = new Image();
    im.onload = () => { const c = document.createElement('canvas'), s = Math.min(1, 512 / Math.max(im.width, im.height)); c.width = Math.max(1, Math.round(im.width * s)); c.height = Math.max(1, Math.round(im.height * s)); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); CUSTOM[kind] = c; res(c); };
    im.onerror = () => res(null); im.src = src;
  });
}
function refreshLogoItems() { if (outfit.head === 'blackcap') equip('head', 'blackcap'); if (outfit.belt === 'pouchbelt') equip('belt', 'pouchbelt'); }
for (const kind of ['cap', 'can']) {
  const saved = store.get('logo.' + kind, null);
  if (saved) loadLogo(kind, saved).then(refreshLogoItems);
  $('logo-' + kind).addEventListener('change', e => {
    const f = e.target.files && e.target.files[0]; if (!f) return;
    const r = new FileReader();
    r.onload = async () => { const c = await loadLogo(kind, r.result); if (!c) { setStatus('That picture could not be opened. Try a PNG or JPG.', 'warn'); return; } store.set('logo.' + kind, c.toDataURL('image/png')); refreshLogoItems(); setStatus(kind === 'cap' ? 'Cap logo updated.' : 'Tin lid design updated.', 'ok'); };
    r.readAsDataURL(f);
  });
}
$('logo-clear').onclick = () => { CUSTOM.cap = CUSTOM.can = null; store.set('logo.cap', null); store.set('logo.can', null); refreshLogoItems(); setStatus('Back to the built-in designs.'); };
$('credits').innerHTML = CREDITS.map(([t, by, url]) => `<div>“${t}” by ${by} · <a href="${url}" target="_blank" rel="noopener">Fab</a> · CC BY 4.0</div>`).join('');

// ---------- Steam (subtle, only with nothing on top of the head) ----------
const steamTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,.8)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
const puffs = [];
function spawnPuff(strength = 1) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: steamTex, transparent: true, depthWrite: false, opacity: 0 }));
  s.position.set((Math.random() - 0.5) * 0.4, TOP + 0.05, (Math.random() - 0.5) * 0.3);
  s.userData = { vy: 0.3 + Math.random() * 0.3 * strength, vx: (Math.random() - 0.5) * 0.12, age: 0, life: 2.2 + Math.random(), peak: 0.18 + 0.18 * strength };
  s.renderOrder = 5; rig.anchors.head.add(s); puffs.push(s);
}

// ---------- Face tracking ----------
const startBtn = $('start'), camSelect = $('camSelect'), video = $('preview');
let landmarker = null, lastVideoTime = -1, lastFaceAt = 0, zBase = null, lastTrackT = 0;
let flipped = store.get('flipped', false);
const target = { pitch: 0, yaw: 0, roll: 0, tx: 0, ty: 0, tz: 0, blinkL: 0, blinkR: 0, jaw: 0, smile: 0, pucker: 0, browUp: 0, browDownL: 0, browDownR: 0, gx: 0, gy: 0 };
const cur = { ...target };
const filt = {
  pitch: new OneEuro(0.7, 0.35), yaw: new OneEuro(0.7, 0.35), roll: new OneEuro(0.7, 0.35),
  tx: new OneEuro(0.5, 0.4), ty: new OneEuro(0.4, 0.3), tz: new OneEuro(0.3, 0.2),
  jaw: new OneEuro(3, 2), smile: new OneEuro(2, 1), pucker: new OneEuro(2, 1), browUp: new OneEuro(2, 1),
  blinkL: new OneEuro(6, 3), blinkR: new OneEuro(6, 3), gx: new OneEuro(2, 1), gy: new OneEuro(2, 1)
};
const clamp01 = v => Math.min(1, Math.max(0, v));
const mat = new THREE.Matrix4(), euler = new THREE.Euler(), tpos = new THREE.Vector3();

// MediaPipe fits its head pose to the whole face, jaw included, so opening your mouth tips the head and moves it.
// We learn (while your mouth is closed) how a few jaw-proof landmarks — eye corners, brow, forehead — map to that pose,
// and use the learned mapping while you talk. Result: the tater stays put when you open your mouth.
class LinMap {
  constructor() { this.n = 0; this.mx = 0; this.my = 0; this.vxx = 0; this.vxy = 0; }
  add(x, y) { const k = 0.996; this.n = this.n * k + 1; const a = 1 / this.n; const dx = x - this.mx; this.mx += a * dx; this.my += a * (y - this.my);
    this.vxx = this.vxx * k + dx * (x - this.mx); this.vxy = this.vxy * k + dx * (y - this.my); }
  ready() { return this.n > 40 && this.vxx / this.n > 1e-7; }
  map(x) { return this.my + (this.vxy / this.vxx) * (x - this.mx); }
}
const maps = { pitch: new LinMap(), yaw: new LinMap(), roll: new LinMap(), tx: new LinMap(), ty: new LinMap(), tz: new LinMap() };
const held = { pitch: 0, yaw: 0, roll: 0, tx: 0, ty: 0, tz: 0 };
const _p = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
function rigidFeatures(lm, W, H) {
  const P = (i, o) => o.set(lm[i].x * W, lm[i].y * H, lm[i].z * W);
  const eR = P(33, _p[0]).add(P(133, _p[1])).multiplyScalar(0.5), eL = P(263, _p[2]).add(P(362, _p[3])).multiplyScalar(0.5);
  const mid = _p[4].copy(eL).add(eR).multiplyScalar(0.5), fore = P(10, _p[5]);
  const x = eL.clone().sub(eR), d = x.length(); x.divideScalar(d);
  const up = fore.clone().sub(mid); up.addScaledVector(x, -up.dot(x)).normalize();
  return { pitch: Math.atan2(up.z, -up.y), yaw: Math.asin(Math.max(-1, Math.min(1, x.z))), roll: Math.atan2(x.y, x.x), tx: mid.x / W, ty: mid.y / H, tz: d / W };
}

function track() {
  if (!landmarker || video.readyState < 2 || video.currentTime === lastVideoTime) return;
  lastVideoTime = video.currentTime;
  const now = performance.now(), fdt = lastTrackT ? Math.min(0.2, (now - lastTrackT) / 1000) : 1 / 30; lastTrackT = now;
  const res = landmarker.detectForVideo(video, now);
  if (!res.faceBlendshapes || !res.faceBlendshapes.length) return;
  lastFaceAt = now;
  const m = {}; for (const c of res.faceBlendshapes[0].categories) m[c.categoryName] = c.score;
  const F = (k, v) => { target[k] = filt[k] ? filt[k].filter(v, fdt) : v; };
  let bL = clamp01((m.eyeBlinkLeft - 0.3) / 0.4), bR = clamp01((m.eyeBlinkRight - 0.3) / 0.4), dL = m.browDownLeft, dR = m.browDownRight;
  if (flipped) { [bL, bR] = [bR, bL]; [dL, dR] = [dR, dL]; }
  F('blinkL', bL); F('blinkR', bR); target.browDownL = dL; target.browDownR = dR;
  const jaw = clamp01(m.jawOpen * 1.6);
  F('jaw', jaw); F('smile', clamp01((m.mouthSmileLeft + m.mouthSmileRight) * 0.7)); F('pucker', clamp01(m.mouthPucker * 1.3)); F('browUp', clamp01(m.browInnerUp * 1.4));
  const lookLeft = (m.eyeLookOutLeft + m.eyeLookInRight - m.eyeLookInLeft - m.eyeLookOutRight) / 2;
  F('gx', (flipped ? 1 : -1) * lookLeft); F('gy', (m.eyeLookUpLeft + m.eyeLookUpRight - m.eyeLookDownLeft - m.eyeLookDownRight) / 2);

  if (res.facialTransformationMatrixes && res.facialTransformationMatrixes.length && res.faceLandmarks && res.faceLandmarks.length) {
    mat.fromArray(res.facialTransformationMatrixes[0].data);
    euler.setFromRotationMatrix(mat, 'YXZ'); tpos.setFromMatrixPosition(mat);
    const s = flipped ? -1 : 1;
    if (zBase === null) zBase = tpos.z; zBase += (tpos.z - zBase) * 0.002;
    const pose = { pitch: euler.x, yaw: euler.y * s, roll: euler.z * s,
      tx: THREE.MathUtils.clamp(tpos.x * 0.03 * s, -1, 1), ty: THREE.MathUtils.clamp(tpos.y * 0.025, -0.5, 0.5), tz: THREE.MathUtils.clamp((tpos.z - zBase) * 0.012, -0.2, 0.25) };
    const rf = rigidFeatures(res.faceLandmarks[0], video.videoWidth || 1280, video.videoHeight || 720);
    const talking = Math.max(jaw, clamp01((m.mouthFunnel || 0) * 1.5), clamp01((m.mouthPucker || 0) * 1.2));
    const w = Math.min(1, Math.max(0, (talking - 0.05) / 0.12));   // 0 = mouth closed, 1 = talking
    for (const k in pose) {
      if (w < 0.05) { maps[k].add(rf[k], pose[k]); held[k] = pose[k]; }
      const steady = maps[k].ready() ? maps[k].map(rf[k]) : held[k];
      F(k, pose[k] * (1 - w) + steady * w);
    }
  }
  if (settings.faceMode === 'real' && res.faceLandmarks && res.faceLandmarks.length)
    realFace.capture(video, res.faceLandmarks[0], { mirror: !flipped, tint: settings.tint, size: settings.featSize, dt: fdt });
}

const withTimeout = (p, ms, what) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(what + ' timed out')), ms))]);
function cameraError(e) {
  const n = e && e.name;
  if (n === 'NotAllowedError') return IS_DESKTOP ? 'Windows blocked the camera. Settings → Privacy & security → Camera → allow desktop apps.' : 'Camera access was blocked. Allow the camera for this site, then press Start again.';
  if (n === 'NotReadableError' || n === 'TrackStartError') return 'That camera is busy. Close OBS, Discord or anything else using it, then press Start.';
  if (n === 'NotFoundError' || n === 'OverconstrainedError') return 'Camera not found. Plug it in, press Refresh, and pick it again.';
  return (e && (e.message || e.name)) || String(e);
}
async function listCameras() {
  try {
    const devs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput');
    const keep = camSelect.value || store.get('camId', '');
    camSelect.innerHTML = devs.length ? devs.map((d, i) => `<option value="${d.deviceId}">${d.label || 'Camera ' + (i + 1)}</option>`).join('') : '<option value="">No cameras found</option>';
    if (devs.some(d => d.deviceId === keep)) camSelect.value = keep;
    return devs;
  } catch (e) { console.error(e); return []; }
}
async function unlockCameraNames() {
  try { const s = await navigator.mediaDevices.getUserMedia({ video: true, audio: false }); s.getTracks().forEach(t => t.stop()); } catch (e) { console.warn(e); }
  return listCameras();
}
async function loadTracker() {
  if (landmarker) return;
  const { FaceLandmarker, FilesetResolver } = await import(MP.lib);
  const fileset = await FilesetResolver.forVisionTasks(MP.wasm);
  const opts = delegate => ({ baseOptions: { modelAssetPath: MP.model, delegate }, runningMode: 'VIDEO', numFaces: 1, outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true });
  try { landmarker = await withTimeout(FaceLandmarker.createFromOptions(fileset, opts('GPU')), 20000, 'GPU face tracker'); }
  catch (e) { console.warn('GPU tracker failed, using CPU', e); landmarker = await withTimeout(FaceLandmarker.createFromOptions(fileset, opts('CPU')), 30000, 'Face tracker'); }
}
async function startCamera() {
  startBtn.disabled = true;
  try {
    setStatus('Starting camera…');
    if (video.srcObject) video.srcObject.getTracks().forEach(t => t.stop());
    const id = camSelect.value, base = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } };
    video.srcObject = await withTimeout(navigator.mediaDevices.getUserMedia({ video: id ? { deviceId: { exact: id }, ...base } : { facingMode: 'user', ...base }, audio: false }), 15000, 'Opening the camera');
    await video.play(); store.set('camId', id); await listCameras();
  } catch (e) { console.error(e); setStatus(cameraError(e), 'warn'); startBtn.disabled = false; return; }
  try {
    setStatus('Loading face tracking…');
    await loadTracker(); store.set('autostart', true);
    setStatus('Tracking', 'ok'); startBtn.textContent = 'Restart camera';
  } catch (e) { console.error(e); setStatus('Face tracking failed: ' + (e.message || e), 'warn'); }
  startBtn.disabled = false;
}
startBtn.onclick = startCamera;
camSelect.onchange = () => { if (video.srcObject) startCamera(); };
$('refresh').onclick = unlockCameraNames;
navigator.mediaDevices && navigator.mediaDevices.addEventListener('devicechange', listCameras);
addEventListener('unhandledrejection', e => console.error(e.reason));
(IS_DESKTOP ? unlockCameraNames() : listCameras()).then(() => { if (store.get('autostart', false)) startCamera(); });

// ---------- Reactions (used by stream alerts and hotkeys) ----------
let hopY = 0, hopV = 0, spinT = -1, kick = 0, visorDown = store.get('visorDown', false), nvgDown = false;
function react(kind) {
  if ((kind === 'hop' || kind === 'party') && hopY === 0) hopV = 3.2;
  if (kind === 'spin' && spinT < 0) spinT = 0;
  if (kind === 'steam' || kind === 'party') for (let i = 0; i < 10; i++) spawnPuff(2);
  if (kind === 'party') setTimeout(() => { if (spinT < 0) spinT = 0; }, 650);
}

// ---------- Stream alerts tab ----------
const alerts = initStreamAlerts({ ITEMS, SLOTS, store, getOutfit: () => ({ ...outfit }), setOutfit: wearOutfit, react, mount: $('alertsTab'), builtins: OUTFITS,
  onState: s => { $('alertsDot').dataset.on = s === 'on' ? '1' : ''; } });

// ---------- Settings ----------
const BGS = { green: '#00ff00', blue: '#0047ff', dark: '#14161a', magenta: '#ff00ff' };
function applySettings() {
  document.body.style.background = BGS[settings.bg] || BGS.green;
  video.classList.toggle('off', !settings.preview);
  document.querySelectorAll('[data-set]').forEach(el => { const k = el.dataset.set; if (el.type === 'checkbox') el.checked = !!settings[k]; else if (el.type === 'radio') el.checked = el.value === settings[k]; else el.value = settings[k]; });
}
document.querySelectorAll('[data-set]').forEach(el => el.addEventListener(el.type === 'range' ? 'input' : 'change', () => {
  const k = el.dataset.set; settings[k] = el.type === 'checkbox' ? el.checked : el.type === 'range' ? +el.value : el.value; saveSettings(); applySettings();
}));
$('flip').onclick = () => { flipped = !flipped; store.set('flipped', flipped); setStatus(flipped ? 'Mirror: flipped' : 'Mirror: normal'); };
applySettings();

// ---------- Panel / tabs / hotkeys ----------
const app = $('app');
function setTab(name) { document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === name)); document.querySelectorAll('.pane').forEach(p => p.classList.toggle('active', p.id === name + 'Tab')); store.set('tab', name); }
document.querySelectorAll('.tab').forEach(t => t.onclick = () => setTab(t.dataset.tab));
setTab(store.get('tab', 'camera'));
function setPanel(show) { app.classList.toggle('collapsed', !show); store.set('panelHidden', !show); panelOpen = show; fitCamera(); }
setPanel(!store.get('panelHidden', false));
$('collapse').onclick = () => setPanel(false);
$('reopen').onclick = () => setPanel(true);
renderer.domElement.addEventListener('dblclick', () => setPanel(app.classList.contains('collapsed')));
addEventListener('keydown', e => {
  if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
  const k = e.key.toLowerCase();
  if (k === 'h') setPanel(app.classList.contains('collapsed'));
  else if (k === '1' || k === ' ') { react('hop'); e.preventDefault(); }
  else if (k === '2') react('spin');
  else if (k === '3') react('steam');
  else if (k === 'v') { visorDown = !visorDown; store.set('visorDown', visorDown); }
  else if (k === 'g') nvgDown = !nvgDown;
  else if (k === 'e') { settings.faceMode = settings.faceMode === 'real' ? 'cartoon' : 'real'; saveSettings(); applySettings(); }
  else if (k === 'b') { const keys = Object.keys(BGS); settings.bg = keys[(keys.indexOf(settings.bg) + 1) % keys.length]; saveSettings(); applySettings(); }
  else if (k === 'm') $('flip').click();
  else if (k === 'c') { settings.preview = !settings.preview; saveSettings(); applySettings(); }
  else if (k === 'w') { setPanel(true); setTab('wardrobe'); }
  else if (k === 'a') { setPanel(true); setTab('alerts'); }
  else if (k === 't' && IS_DESKTOP) window.tater.toggleOnTop();
  else if (k === 'f' || k === 'f11') { if (IS_DESKTOP) window.tater.toggleFullscreen(); else { try { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen(); } catch {} } e.preventDefault(); }
});

// ---------- Motion ----------
// The body follows your head with a little lag; nothing moves when you talk.
function spring3(k, d) { return { x: new THREE.Vector3(), v: new THREE.Vector3(), step(dt, tgt) { this.v.add(tgt.clone().sub(this.x).multiplyScalar(k * dt)).addScaledVector(this.v, -d * dt); this.x.addScaledVector(this.v, dt); return this.x; } }; }
const waistSpring = spring3(38, 11), hipSpring = spring3(24, 10), posSpring = spring3(30, 11);
const headT = new THREE.Vector3(), totalRot = { x: 0, y: 0, z: 0 }, prevTotal = { x: 0, y: 0, z: 0 }, drot = { x: 0, y: 0, z: 0 };
const clock = new THREE.Clock();
let t = 0, puffTimer = 0, nextIdleBlink = 3, idleBlink = 0;

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.max(1 / 240, Math.min(clock.getDelta(), 0.05)); t += dt;
  try { track(); } catch (e) { console.error(e); }
  const tracking = performance.now() - lastFaceAt < 800;
  if (!tracking) {
    for (const k in target) target[k] *= 0.94;
    nextIdleBlink -= dt; if (nextIdleBlink < 0) { idleBlink = 0.14; nextIdleBlink = 3 + Math.random() * 3; }
    if (idleBlink > 0) { idleBlink -= dt; target.blinkL = target.blinkR = 1; }
  }
  const a = 1 - Math.exp(-dt * 30);
  for (const k in cur) cur[k] += (target[k] - cur[k]) * a;
  const idle = tracking ? 0 : 1, M = settings.motion;

  headT.set(cur.pitch + Math.sin(t * 0.7) * 0.03 * idle, cur.yaw + Math.sin(t * 0.45) * 0.08 * idle, cur.roll + Math.sin(t * 0.55) * 0.03 * idle);
  const w = waistSpring.step(dt, headT.clone().multiplyScalar(0.22 * M));
  const hipTarget = headT.clone().multiplyScalar(0.08 * M); hipTarget.z += -cur.tx * 0.25 * M;
  const hp = hipSpring.step(dt, hipTarget);
  hip.rotation.set(hp.x, hp.y, hp.z);
  waist.rotation.set(w.x, w.y, w.z);
  head.rotation.set(headT.x - w.x - hp.x, headT.y - w.y - hp.y, headT.z - w.z - hp.z);   // the head always lands where yours is

  hopV -= 10 * dt; hopY += hopV * dt; if (hopY <= 0) { if (hopV < -1) kick = 4; hopY = 0; hopV = 0; }
  let spinY = 0;
  if (spinT >= 0) { spinT += dt / 0.8; const e = spinT >= 1 ? 1 : (spinT < 0.5 ? 2 * spinT * spinT : 1 - (-2 * spinT + 2) ** 2 / 2); spinY = e * Math.PI * 2; if (spinT >= 1) spinT = -1; }
  const breathe = Math.sin(t * 1.5) * 0.006;
  waist.scale.set(1 + breathe, 1 - breathe * 0.4, 1 + breathe);
  head.position.y = BONE_Y.head - BONE_Y.waist;
  const pos = posSpring.step(dt, new THREE.Vector3(cur.tx * 0.45, cur.ty * 0.35, cur.tz));
  avatar.scale.setScalar(1 + pos.z);
  avatar.position.set(pos.x, -0.15 + pos.y + hopY, 0);
  avatar.rotation.set(0, spinY, 0);

  const realOn = settings.faceMode === 'real' && realFace.hasFrame && tracking;
  realFace.group.visible = realOn; cartoon.group.visible = !realOn;
  if (!realOn) cartoon.update(cur);

  totalRot.x = hip.rotation.x + waist.rotation.x + head.rotation.x;
  totalRot.y = hip.rotation.y + waist.rotation.y + head.rotation.y + spinY;
  totalRot.z = hip.rotation.z + waist.rotation.z + head.rotation.z;
  for (const k of ['x', 'y', 'z']) { const v = (totalRot[k] - prevTotal[k]) / Math.max(dt, 1 / 240); drot[k] = isFinite(v) ? Math.max(-20, Math.min(20, v)) : 0; prevTotal[k] = totalRot[k]; }
  const st = { t, dt, jaw: cur.jaw, smile: cur.smile, rot: totalRot, drot, kick, visorDown, nvgDown, vest: !!(worn.body && worn.body.id !== 'none') };
  for (const s in worn) if (worn[s].update) { try { worn[s].update(st); } catch (e) { console.error(e); } }
  kick = 0;

  puffTimer -= dt;
  if (settings.steam && worn.head && worn.head.id === 'none' && puffTimer < 0) { spawnPuff(1); puffTimer = 0.5 + Math.random() * 0.4; }
  for (let i = puffs.length - 1; i >= 0; i--) {
    const s = puffs[i], u = s.userData; u.age += dt; const k = u.age / u.life;
    s.position.y += u.vy * dt; s.position.x += (u.vx + Math.sin(u.age * 3 + i) * 0.06) * dt;
    s.material.opacity = Math.sin(Math.min(1, k) * Math.PI) * u.peak; s.scale.setScalar(0.25 + k * 0.6);
    if (k >= 1) { s.parent.remove(s); s.material.dispose(); puffs.splice(i, 1); }
  }
  renderer.render(scene, camera);
}
animate();
