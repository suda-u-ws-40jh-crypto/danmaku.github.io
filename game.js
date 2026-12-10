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
    this.vx = 0.1 * vx;
    this.vy = 0.1 * vy;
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
      ctx.ellipse(this.x, this.y, this.radius * 0.7, this.radius * 2.2, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.shadowColor = this.color;
      ctx.shadowBlur = 10;
      ctx.fillStyle = this.color;
      ctx.beginPath();
      ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(this.x, this.y, this.radius * 0.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

// ==========================================
// 自機クラス
// ==========================================
class Player {
  constructor() {
    this.reset();
  }
  reset() {
    this.x = W / 2;
    this.y = H - 80;
    this.hitboxRadius = 3;
    this.grazeRadius = 22;
    this.speed = 4.6;
    this.focusSpeed = 2.0;
    this.focus = false;
    this.shotCooldown = 0;
    this.invulnTimer = 0;
  }
  update(bullets) {
    this.focus = Boolean(keys['ShiftLeft'] || keys['ShiftRight']);
    const spd = this.focus ? this.focusSpeed : this.speed;

    let dx = 0;
    let dy = 0;
    if (keys['ArrowLeft'] || keys['KeyA']) dx -= 1;
    if (keys['ArrowRight'] || keys['KeyD']) dx += 1;
    if (keys['ArrowUp'] || keys['KeyW']) dy -= 1;
    if (keys['ArrowDown'] || keys['KeyS']) dy += 1;

    if (dx !== 0 && dy !== 0) {
      const inv = 1 / Math.SQRT2;
      dx *= inv;
      dy *= inv;
    }

    this.x = Math.max(16, Math.min(W - 16, this.x + dx * spd));
    this.y = Math.max(24, Math.min(H - 20, this.y + dy * spd));

    if (this.shotCooldown > 0) this.shotCooldown--;
    if (this.invulnTimer > 0) this.invulnTimer--;

    if ((keys['KeyZ'] || keys['Space']) && this.shotCooldown === 0) {
      this.shoot(bullets);
      this.shotCooldown = 5;
    }
  }
  shoot(bullets) {
    sfx.shoot();
    const spread = this.focus ? 0.03 : 0.11;
    bullets.push(new Bullet(this.x - 6, this.y - 12, 0, -12, 3.5, '#5cf2ff', true, 1));
    bullets.push(new Bullet(this.x + 6, this.y - 12, 0, -12, 3.5, '#5cf2ff', true, 1));
    bullets.push(new Bullet(this.x - 12, this.y - 6, -Math.sin(spread) * 11, -Math.cos(spread) * 11, 3, '#a88bff', true, 0.8));
    bullets.push(new Bullet(this.x + 12, this.y - 6, Math.sin(spread) * 11, -Math.cos(spread) * 11, 3, '#a88bff', true, 0.8));
  }
  draw() {
    if (this.invulnTimer > 0 && Math.floor(this.invulnTimer / 4) % 2 === 0) {
      return;
    }

    ctx.save();
    ctx.translate(this.x, this.y);

    // 機体本体
    ctx.shadowColor = '#4deeea';
    ctx.shadowBlur = 12;
    ctx.fillStyle = '#e6f7ff';
    ctx.beginPath();
    ctx.moveTo(0, -18);
    ctx.lineTo(15, 14);
    ctx.lineTo(0, 8);
    ctx.lineTo(-15, 14);
    ctx.closePath();
    ctx.fill();

    // ウィング装飾
    ctx.fillStyle = '#ff5ea8';
    ctx.beginPath();
    ctx.moveTo(-7, 2);
    ctx.lineTo(-18, 15);
    ctx.lineTo(-5, 10);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(7, 2);
    ctx.lineTo(18, 15);
    ctx.lineTo(5, 10);
    ctx.closePath();
    ctx.fill();

    // 低速移動時の当たり判定コア表示
    if (this.focus) {
      ctx.strokeStyle = 'rgba(92, 242, 255, 0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, this.grazeRadius, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = '#ff2a85';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, this.hitboxRadius + 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();
  }
}

// ==========================================
// 敵・ボスクラス
// ==========================================
class Enemy {
  constructor(x, y, type = 'fairy') {
    this.x = x;
    this.y = y;
    this.type = type;
    this.timer = 0;
    this.angleOffset = rand(0, Math.PI * 2);
    this.dead = false;

    if (type === 'boss') {
      this.radius = 28;
      this.hp = 420;
      this.maxHp = 420;
      this.targetY = 120;
      this.scoreValue = 50000;
      this.color = '#ff4d94';
    } else if (type === 'spinner') {
      this.radius = 16;
      this.hp = 26;
      this.maxHp = 26;
      this.targetY = rand(90, 210);
      this.scoreValue = 2500;
      this.color = '#ffb84d';
    } else {
      this.radius = 13;
      this.hp = 12;
      this.maxHp = 12;
      this.targetY = rand(70, 230);
      this.scoreValue = 1000;
      this.color = '#b366ff';
    }
  }
  update(player, bullets) {
    this.timer++;

    if (this.type === 'boss') {
      if (this.y < this.targetY) {
        this.y += 2;
      } else {
        this.x = W / 2 + Math.sin(this.timer * 0.02) * 130;
        this.y = this.targetY + Math.cos(this.timer * 0.035) * 18;
      }
      this.fireBoss(player, bullets);
      return;
    }

    // 通常敵の移動
    if (this.timer < 50) {
      this.y += (this.targetY - this.y) * 0.08;
    } else {
      this.x += Math.sin(this.timer * 0.03 + this.angleOffset) * 1.3;
      if (this.timer > 360) {
        this.y += 2.2;
      }
    }

    if (this.y > H + 40) {
      this.dead = true;
      return;
    }

    // 弾幕発射
    if (this.type === 'fairy' && this.timer % 55 === 25) {
      const baseAngle = Math.atan2(player.y - this.y, player.x - this.x);
      for (let i = -1; i <= 1; i++) {
        const a = baseAngle + i * 0.22;
        bullets.push(new Bullet(this.x, this.y, Math.cos(a) * 3.1, Math.sin(a) * 3.1, 4.5, '#ff66b3', false));
      }
    } else if (this.type === 'spinner' && this.timer % 24 === 0) {
      const ways = 8;
      const spin = this.timer * 0.07;
      for (let i = 0; i < ways; i++) {
        const a = spin + (Math.PI * 2 * i) / ways;
        bullets.push(new Bullet(this.x, this.y, Math.cos(a) * 2.5, Math.sin(a) * 2.5, 4, '#ffd166', false));
      }
    }
  }
  fireBoss(player, bullets) {
    const hpRatio = this.hp / this.maxHp;

    // パターン1: 回転フラワー全方位弾
    if (this.timer % 14 === 0) {
      const ways = hpRatio < 0.5 ? 14 : 10;
      const base = this.timer * 0.055;
      for (let i = 0; i < ways; i++) {
        const a = base + (Math.PI * 2 * i) / ways;
        bullets.push(new Bullet(this.x, this.y, Math.cos(a) * 2.6, Math.sin(a) * 2.6, 4.5, '#ff5ea8', false));
      }
    }

    // パターン2: 自機狙い5-way針弾
    if (this.timer % 48 === 0) {
      const aim = Math.atan2(player.y - this.y, player.x - this.x);
      for (let i = -2; i <= 2; i++) {
        const a = aim + i * 0.14;
        bullets.push(new Bullet(this.x, this.y, Math.cos(a) * 4.0, Math.sin(a) * 4.0, 4, '#5cf2ff', false));
      }
    }

    // HP半分以下で追加交差弾
    if (hpRatio < 0.5 && this.timer % 18 === 9) {
      const ways = 8;
      const rev = -this.timer * 0.06;
      for (let i = 0; i < ways; i++) {
        const a = rev + (Math.PI * 2 * i) / ways;
        bullets.push(new Bullet(this.x, this.y, Math.cos(a) * 2.1, Math.sin(a) * 2.1, 4, '#c77dff', false));
      }
    }
  }
  draw() {
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.shadowColor = this.color;
    ctx.shadowBlur = 14;

    if (this.type === 'boss') {
      // 魔法陣リング
      ctx.save();
      ctx.rotate(this.timer * 0.02);
      ctx.strokeStyle = 'rgba(255, 94, 168, 0.55)';
      ctx.lineWidth = 2;
      ctx.strokeRect(-26, -26, 52, 52);
      ctx.rotate(Math.PI / 4);
      ctx.strokeRect(-26, -26, 52, 52);
      ctx.restore();

      ctx.fillStyle = '#ff4d94';
      ctx.beginPath();
      ctx.arc(0, 0, this.radius * 0.75, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(0, 0, 8, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.rotate(this.timer * 0.05);
      ctx.fillStyle = this.color;
      ctx.beginPath();
      ctx.moveTo(0, -this.radius);
      ctx.lineTo(this.radius, 0);
      ctx.lineTo(0, this.radius);
      ctx.lineTo(-this.radius, 0);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(0, 0, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // ボスHPバー
    if (this.type === 'boss') {
      const barW = W - 60;
      const ratio = Math.max(0, this.hp / this.maxHp);
      ctx.save();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.15)';
      ctx.fillRect(30, 16, barW, 6);
      ctx.fillStyle = '#ff4d94';
      ctx.fillRect(30, 16, barW * ratio, 6);
      ctx.restore();
    }
  }
}

// ==========================================
// ゲーム管理クラス
// ==========================================
class Game {
  constructor() {
    this.state = 'title'; // 'title' | 'playing' | 'gameover' | 'clear'
    this.paused = false;
    this.stars = Array.from({ length: 70 }, () => new Star());
    this.player = new Player();
    this.bullets = [];
    this.enemies = [];
    this.particles = [];

    this.score = 0;
    this.hiScore = Number(localStorage.getItem('starlight_danmaku_hiscore') || 0);
    this.graze = 0;
    this.life = 3;
    this.bomb = 3;
    this.wave = 1;
    this.waveTimer = 0;
    this.bombFlash = 0;

    this.updateUI();
  }
  start() {
    this.state = 'playing';
    this.paused = false;
    this.player.reset();
    this.bullets = [];
    this.enemies = [];
    this.particles = [];

    this.score = 0;
    this.graze = 0;
    this.life = 3;
    this.bomb = 3;
    this.wave = 1;
    this.waveTimer = 0;
    this.bombFlash = 0;

    overlay.classList.add('hidden');
    finalScoreBox.classList.add('hidden');
    this.updateUI();
  }
  addScore(pts) {
    this.score += pts;
    if (this.score > this.hiScore) {
      this.hiScore = this.score;
      localStorage.setItem('starlight_danmaku_hiscore', String(this.hiScore));
    }
  }
  spawnParticles(x, y, color, count = 14, speed = 3.5) {
    for (let i = 0; i < count; i++) {
      this.particles.push(new Particle(x, y, color, speed, 24));
    }
  }
  triggerBomb() {
    if (this.bomb <= 0) return;
    this.bomb--;
    sfx.bomb();
    this.bombFlash = 24;
    this.player.invulnTimer = 140;

    // 敵弾をすべて消去してスコア化
    let cleared = 0;
    for (const b of this.bullets) {
      if (!b.isPlayer) {
        b.dead = true;
        cleared++;
        this.spawnParticles(b.x, b.y, '#5cf2ff', 3, 2);
      }
    }
    this.addScore(cleared * 50);

    // 全敵に大ダメージ
    for (const e of this.enemies) {
      e.hp -= 65;
      this.spawnParticles(e.x, e.y, '#ffd166', 12, 4);
      if (e.hp <= 0 && !e.dead) {
        this.killEnemy(e);
      }
    }
    this.updateUI();
  }
  killEnemy(enemy) {
    enemy.dead = true;
    sfx.explode();
    this.addScore(enemy.scoreValue);
    this.spawnParticles(enemy.x, enemy.y, enemy.color, enemy.type === 'boss' ? 50 : 18, enemy.type === 'boss' ? 6 : 3.5);

    if (enemy.type === 'boss') {
      // ボス撃破で全弾消去＆クリア
      for (const b of this.bullets) {
        if (!b.isPlayer) b.dead = true;
      }
      this.finishGame(true);
    }
  }
  damagePlayer() {
    if (this.player.invulnTimer > 0) return;
    sfx.playerHit();
    this.life--;
    this.spawnParticles(this.player.x, this.player.y, '#ff5ea8', 25, 4.5);
    this.player.invulnTimer = 150;

    // 被弾時は周囲の敵弾を消去
    for (const b of this.bullets) {
      if (!b.isPlayer) b.dead = true;
    }

    this.updateUI();
    if (this.life <= 0) {
      this.finishGame(false);
    }
  }
  finishGame(isClear) {
    this.state = isClear ? 'clear' : 'gameover';
    overlayTitle.innerHTML = isClear ? 'STAGE<br>CLEAR!' : 'GAME<br>OVER';
    overlaySubtitle.textContent = isClear
      ? 'すべての弾幕を突破し、星屑の守護者を撃破した！'
      : '星屑の弾幕に散った……再挑戦しよう！';
    finalScoreEl.textContent = String(this.score).padStart(7, '0');
    finalScoreBox.classList.remove('hidden');
    startBtn.textContent = 'PLAY AGAIN';
    overlay.classList.remove('hidden');
  }
  updateWaves() {
    this.waveTimer++;

    if (this.wave === 1) {
      if (this.waveTimer === 40 || this.waveTimer === 160) {
        for (let i = 0; i < 4; i++) {
          this.enemies.push(new Enemy(90 + i * 100, -20, 'fairy'));
        }
      }
      if (this.waveTimer === 300) {
        this.enemies.push(new Enemy(150, -20, 'spinner'));
        this.enemies.push(new Enemy(330, -20, 'spinner'));
      }
      if (this.waveTimer > 450 && this.enemies.length === 0) {
        this.wave = 2;
        this.waveTimer = 0;
        this.updateUI();
      }
    } else if (this.wave === 2) {
      if (this.waveTimer === 30) {
        this.enemies.push(new Enemy(120, -20, 'spinner'));
        this.enemies.push(new Enemy(240, -20, 'fairy'));
        this.enemies.push(new Enemy(360, -20, 'spinner'));
      }
      if (this.waveTimer === 190) {
        for (let i = 0; i < 5; i++) {
          this.enemies.push(new Enemy(70 + i * 85, -20, i % 2 === 0 ? 'fairy' : 'spinner'));
        }
      }
      if (this.waveTimer > 360 && this.enemies.length === 0) {
        this.wave = 3;
        this.waveTimer = 0;
        this.enemies.push(new Enemy(W / 2, -40, 'boss'));
        this.updateUI();
      }
    }
  }
  update() {
    for (const s of this.stars) s.update();

    if (this.state !== 'playing' || this.paused) return;

    if (this.bombFlash > 0) this.bombFlash--;

    this.updateWaves();
    this.player.update(this.bullets);

    for (const e of this.enemies) e.update(this.player, this.bullets);
    for (const b of this.bullets) b.update();
    for (const p of this.particles) p.update();

    // 当たり判定・グレイズ処理
    for (const b of this.bullets) {
      if (b.dead) continue;

      if (b.isPlayer) {
        for (const e of this.enemies) {
          if (e.dead) continue;
          if (dist(b.x, b.y, e.x, e.y) < e.radius + b.radius) {
            b.dead = true;
            e.hp -= b.damage;
            this.addScore(20);
            sfx.hitEnemy();
            this.spawnParticles(b.x, b.y, '#5cf2ff', 3, 2);
            if (e.hp <= 0) {
              this.killEnemy(e);
            }
            break;
          }
        }
      } else {
        const d = dist(b.x, b.y, this.player.x, this.player.y);

        // グレイズ（かすり）判定
        if (!b.grazed && d < this.player.grazeRadius + b.radius) {
          b.grazed = true;
          this.graze++;
          this.addScore(150);
          sfx.graze();
          this.spawnParticles(this.player.x, this.player.y, '#5cf2ff', 2, 1.8);
        }

        // 被弾判定
        if (d < this.player.hitboxRadius + b.radius * 0.7) {
          b.dead = true;
          this.damagePlayer();
        }
      }
    }

    this.enemies = this.enemies.filter((e) => !e.dead);
    this.bullets = this.bullets.filter((b) => !b.dead);
    this.particles = this.particles.filter((p) => p.life > 0);

    this.updateUI();
  }
  draw() {
    ctx.fillStyle = '#070b19';
    ctx.fillRect(0, 0, W, H);

    for (const s of this.stars) s.draw();

    if (this.bombFlash > 0) {
      ctx.fillStyle = `rgba(92, 242, 255, ${(this.bombFlash / 24) * 0.25})`;
      ctx.fillRect(0, 0, W, H);
    }

    for (const e of this.enemies) e.draw();
    if (this.state === 'playing' || this.state === 'clear') {
      this.player.draw();
    }
    for (const b of this.bullets) b.draw();
    for (const p of this.particles) p.draw();

    if (this.paused) {
      ctx.fillStyle = 'rgba(7, 11, 25, 0.65)';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 28px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('PAUSED', W / 2, H / 2);
      ctx.font = '14px sans-serif';
      ctx.fillText('Pキーで再開', W / 2, H / 2 + 30);
    }
  }
  updateUI() {
    uiScore.textContent = String(this.score).padStart(7, '0');
    uiHiScore.textContent = String(this.hiScore).padStart(7, '0');
    uiGraze.textContent = String(this.graze);
    uiLife.textContent = '♥'.repeat(Math.max(0, this.life)) || '0';
    uiBomb.textContent = '★'.repeat(Math.max(0, this.bomb)) || '0';
    uiWave.textContent = this.wave === 3 ? 'BOSS' : String(this.wave);
  }
}

const game = new Game();

startBtn.addEventListener('click', () => {
  sfx.init();
  game.start();
});

function loop() {
  game.update();
  game.draw();
  requestAnimationFrame(loop);
}
loop();
