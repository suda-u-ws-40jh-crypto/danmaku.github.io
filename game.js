// ==========================================
// 初期設定・DOM取得
// ==========================================
const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');
const W = canvas.width;
const H = canvas.height;

const overlay = document.getElementById('overlay');
const overlayTitle = document.getElementById('overlay-title');
const overlaySubtitle = document.getElementById('overlay-subtitle');
const finalScoreBox = document.getElementById('final-score-box');
const finalScoreEl = document.getElementById('final-score');
const startBtn = document.getElementById('start-btn');

const uiScore = document.getElementById('ui-score');
const uiHiScore = document.getElementById('ui-hiscore');
const uiGraze = document.getElementById('ui-graze');
const uiLife = document.getElementById('ui-life');
const uiBomb = document.getElementById('ui-bomb');
const uiWave = document.getElementById('ui-wave');

// ==========================================
// Web Audio API によるシンセ効果音
// ==========================================
class SoundFX {
  constructor() {
    this.ctx = null;
  }
  init() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
  }
  playTone(freq, endFreq, duration, type = 'sine', volume = 0.08) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(endFreq, 20), now + duration);

    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }
  shoot() { this.playTone(880, 440, 0.05, 'triangle', 0.03); }
  graze() { this.playTone(1400, 2000, 0.04, 'sine', 0.04); }
  hitEnemy() { this.playTone(300, 120, 0.06, 'square', 0.03); }
  explode() { this.playTone(180, 40, 0.25, 'sawtooth', 0.1); }
  playerHit() { this.playTone(220, 50, 0.4, 'sawtooth', 0.14); }
  bomb() { this.playTone(600, 60, 0.6, 'sawtooth', 0.15); }
}
const sfx = new SoundFX();

// ==========================================
// 入力管理
// ==========================================
const keys = {};
window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
    e.preventDefault();
  }
  keys[e.code] = true;

  if (e.code === 'KeyP' && game.state === 'playing') {
    game.paused = !game.paused;
  }
  if (e.code === 'KeyX' && game.state === 'playing' && !game.paused) {
    game.triggerBomb();
  }
});
window.addEventListener('keyup', (e) => {
  keys[e.code] = false;
});

// ==========================================
// ユーティリティ
// ==========================================
const rand = (min, max) => Math.random() * (max - min) + min;
const dist = (x1, y1, x2, y2) => Math.hypot(x2 - x1, y2 - y1);

// ==========================================
// 背景の星
// ==========================================
class Star {
  constructor() {
    this.reset(true);
  }
  reset(randomY = false) {
    this.x = rand(0, W);
    this.y = randomY ? rand(0, H) : -5;
    this.speed = rand(0.6, 3.2);
    this.size = rand(0.8, 2.2);
    this.alpha = rand(0.25, 0.9);
  }
  update() {
    this.y += this.speed;
    if (this.y > H + 5) this.reset(false);
  }
  draw() {
    ctx.fillStyle = `rgba(200, 230, 255, ${this.alpha})`;
    ctx.fillRect(this.x, this.y, this.size, this.size);
  }
}

// ==========================================
// パーティクル（爆発・火花）
// ==========================================
class Particle {
  constructor(x, y, color, speed = 3, life = 25) {
    const angle = rand(0, Math.PI * 2);
    const spd = rand(0.5, speed);
    this.x = x;
    this.y = y;
    this.vx = Math.cos(angle) * spd;
    this.vy = Math.sin(angle) * spd;
    this.color = color;
    this.life = life;
    this.maxLife = life;
    this.size = rand(1.5, 4);
  }
  update() {
    this.x += this.vx;
    this.y += this.vy;
    this.vx *= 0.96;
    this.vy *= 0.96;
    this.life--;
  }
  draw() {
    ctx.save();
    ctx.globalAlpha = Math.max(this.life / this.maxLife, 0);
    ctx.fillStyle = this.color;
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.size, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

// ==========================================
// 弾クラス（自機弾・敵弾共通）
// ==========================================
class Bullet {
  constructor(x, y, vx, vy, radius, color, isPlayer = false, damage = 1) {
    this.x = x;
    this.y = y;
    this.vx = vx;
    this.vy = vy;
    this.radius = radius;
    this.color = color;
    this.isPlayer = isPlayer;
    this.damage = damage;
    this.grazed = false;
    this.dead = false;
  }
  update() {
    this.x += this.vx;
    this.y += this.vy;
    if (this.x < -30 || this.x > W + 30 || this.y < -30 || this.y > H + 30) {
      this.dead = true;
    }
  }
  draw() {
    ctx.save();
    if (this.isPlayer) {
      ctx.fillStyle = this.color;
      ctx.shadowColor = this.color;
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.ellipse(this.x, this.y, this.radius * 0.7, this.radius * 2.2, 0)
