/**
 * MAGIC ARENA — Cinematic Three.js 3D Main Menu Scene
 * Renders a living fantasy game launcher background with:
 *   - Giant rotating golden & royal-purple magical portal
 *   - Floating ancient castles, mountains, and glowing crystals
 *   - Detailed 3D Fantasy Mage (left) with glowing golden eyes & purple cloak
 *   - Mysterious Boss silhouette (right) with glowing fiery red eyes
 *   - Golden/cyan/purple particle streams, lightning arcs, and mouse parallax
 */

const THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.169.0/three.module.js';

export class Menu3DScene {
  constructor(canvas) {
    this.canvas = canvas;
    this.THREE = null;
    this.ready = false;
    this.failed = false;
    this.paused = false;

    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.time = 0;
    this.mouseX = 0;
    this.mouseY = 0;

    this.rings = [];
    this.crystals = [];
    this.mageGroup = null;
    this.bossGroup = null;
    this.particles = null;
    this.particleVel = [];
    this.lightningLines = [];
    this.nextLightning = 1.8;
    this.performanceMode = false;
  }

  async init() {
    if (this.ready) return true;
    if (this.failed) return false;

    try {
      const THREE = await import(THREE_URL);
      this.THREE = THREE;

      this.renderer = new THREE.WebGLRenderer({
        canvas: this.canvas,
        antialias: !this.performanceMode,
        powerPreference: 'high-performance',
        alpha: false,
      });
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.2;
      this.renderer.setPixelRatio(this.performanceMode ? 1 : Math.min(window.devicePixelRatio || 1, 2));

      this.scene = new THREE.Scene();
      this.scene.background = new THREE.Color(0x080b20);
      this.scene.fog = new THREE.FogExp2(0x110a2d, 0.022);

      this.camera = new THREE.PerspectiveCamera(56, window.innerWidth / Math.max(1, window.innerHeight), 0.1, 160);
      this.camera.position.set(0, 1.8, 12.5);

      // Dramatic multi-colored fantasy lighting (Gold + Royal Purple + Neon Cyan)
      const hemi = new THREE.HemisphereLight(0x963cff, 0x080b20, 0.9);
      this.scene.add(hemi);

      const goldKey = new THREE.PointLight(0xffd700, 6.5, 42);
      goldKey.position.set(0, 5.5, 2.5);
      this.scene.add(goldKey);

      const cyanLeft = new THREE.PointLight(0x00d9ff, 5.0, 26);
      cyanLeft.position.set(-7.5, 2.2, 4);
      this.scene.add(cyanLeft);

      const redRight = new THREE.PointLight(0xff4500, 5.2, 26);
      redRight.position.set(7.5, 2.5, 3.5);
      this.scene.add(redRight);

      const glowTex = this._makeGlowTexture();
      this._buildNebulaDome();
      this._buildPortal();
      this._buildFloatingCastlesAndMountains();
      this._buildMageCharacter(glowTex);
      this._buildBossSilhouette(glowTex);
      this._buildParticles(glowTex);

      this.resize(window.innerWidth, window.innerHeight);
      this.ready = true;
      return true;
    } catch (err) {
      console.warn('Menu3DScene failed to initialize; keeping 2D fallback canvas.', err);
      this.failed = true;
      return false;
    }
  }

  _makeGlowTexture() {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(32, 32, 1, 32, 32, 31);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.3, 'rgba(255,255,255,0.72)');
    g.addColorStop(0.65, 'rgba(255,255,255,0.16)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    return new this.THREE.CanvasTexture(c);
  }

  _buildNebulaDome() {
    const THREE = this.THREE;
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 256;
    const ctx = c.getContext('2d');
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, '#050614');
    grad.addColorStop(0.35, '#190b3b');
    grad.addColorStop(0.68, '#3b105a');
    grad.addColorStop(1, '#080b20');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 256);

    // Nebula cloud washes
    const drawCloud = (x, y, r, color) => {
      const g = ctx.createRadialGradient(x, y, 2, x, y, r);
      g.addColorStop(0, color);
      g.addColorStop(1, 'transparent');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    };
    drawCloud(130, 100, 95, 'rgba(150, 60, 255, 0.34)');
    drawCloud(390, 95, 105, 'rgba(255, 122, 0, 0.22)');
    drawCloud(260, 130, 110, 'rgba(0, 217, 255, 0.16)');

    const mat = new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(c),
      side: THREE.BackSide,
      fog: false,
    });
    this.scene.add(new THREE.Mesh(new THREE.SphereGeometry(85, 24, 16), mat));
  }

  _buildPortal() {
    const THREE = this.THREE;
    const specs = [
      { r: 5.8, tube: 0.18, color: 0xffd700, z: -7.5, speed: 0.22 },
      { r: 5.1, tube: 0.08, color: 0xffea00, z: -7.3, speed: -0.35 },
      { r: 4.5, tube: 0.12, color: 0x963cff, z: -7.4, speed: 0.42 },
      { r: 3.7, tube: 0.06, color: 0x00d9ff, z: -7.2, speed: -0.58 },
    ];
    for (const s of specs) {
      const mesh = new THREE.Mesh(
        new THREE.TorusGeometry(s.r, s.tube, 14, 72),
        new THREE.MeshBasicMaterial({ color: s.color, transparent: true, opacity: 0.88 })
      );
      mesh.position.set(0, 2.2, s.z);
      this.scene.add(mesh);
      this.rings.push({ mesh, speed: s.speed });
    }

    // Soft portal energy disc
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(4.4, 48),
      new THREE.MeshBasicMaterial({
        color: 0x2b0a5e,
        transparent: true,
        opacity: 0.42,
        side: THREE.DoubleSide,
      })
    );
    disc.position.set(0, 2.2, -7.7);
    this.scene.add(disc);
  }

  _buildFloatingCastlesAndMountains() {
    const THREE = this.THREE;
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x1a1530, roughness: 0.85, metalness: 0.2 });
    const goldRoofMat = new THREE.MeshStandardMaterial({ color: 0xd97706, emissive: 0x92400e, emissiveIntensity: 0.35, metalness: 0.65, roughness: 0.35 });
    const crystalMat = new THREE.MeshStandardMaterial({
      color: 0x00d9ff,
      emissive: 0x00d9ff,
      emissiveIntensity: 1.5,
      roughness: 0.15,
    });
    const goldCrystalMat = new THREE.MeshStandardMaterial({
      color: 0xffd700,
      emissive: 0xffa500,
      emissiveIntensity: 1.6,
      roughness: 0.15,
    });

    // Distant floating castle islands
    const castles = [
      [-14, 4.5, -24, 1.0],
      [14.5, 5.2, -26, 0.9],
    ];
    castles.forEach(([x, y, z, sc]) => {
      const g = new THREE.Group();
      g.position.set(x, y, z);
      g.scale.setScalar(sc);

      const rock = new THREE.Mesh(new THREE.ConeGeometry(3.8, 5.2, 6), stoneMat);
      rock.rotation.x = Math.PI;
      rock.position.y = -2.6;
      g.add(rock);

      [-1.4, 0, 1.4].forEach((tx, idx) => {
        const h = idx === 1 ? 5.6 : 3.8;
        const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.85, h, 8), stoneMat);
        tower.position.set(tx, h / 2, 0);
        g.add(tower);
        const roof = new THREE.Mesh(new THREE.ConeGeometry(0.95, 1.9, 8), goldRoofMat);
        roof.position.set(tx, h + 0.95, 0);
        g.add(roof);
      });
      this.scene.add(g);
    });

    // Distant dark mountain range across bottom horizon
    for (let i = -5; i <= 5; i++) {
      const peak = new THREE.Mesh(
        new THREE.ConeGeometry(4.5 + (Math.abs(i) % 3) * 1.5, 7 + (Math.abs(i) % 2) * 3, 5),
        stoneMat
      );
      peak.position.set(i * 5.2, -4.2, -22 - Math.abs(i) * 0.8);
      this.scene.add(peak);
    }

    // Orbiting floating crystals
    for (let i = 0; i < 10; i++) {
      const c = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.32 + (i % 3) * 0.1, 0),
        i % 2 === 0 ? goldCrystalMat : crystalMat
      );
      const ang = (i / 10) * Math.PI * 2;
      const dist = 6.6 + (i % 2) * 1.2;
      c.position.set(Math.cos(ang) * dist, 1.5 + Math.sin(ang) * 3.0, -4.5);
      this.scene.add(c);
      this.crystals.push({ mesh: c, ang, dist, baseY: c.position.y, speed: 0.35 + (i % 3) * 0.14 });
    }
  }

  _buildMageCharacter(glowTex) {
    const THREE = this.THREE;
    const g = new THREE.Group();
    g.position.set(-5.7, -0.45, 2.2);
    g.rotation.y = 0.45;

    const armorMat = new THREE.MeshStandardMaterial({ color: 0x1e2240, metalness: 0.78, roughness: 0.3 });
    const cloakMat = new THREE.MeshStandardMaterial({ color: 0x581c87, roughness: 0.65, metalness: 0.15 });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xffd700, emissive: 0xd97706, emissiveIntensity: 0.6, metalness: 0.85, roughness: 0.25 });

    // Purple magical cloak
    const cloak = new THREE.Mesh(new THREE.ConeGeometry(1.45, 3.8, 8), cloakMat);
    cloak.position.set(0, 1.35, -0.2);
    g.add(cloak);

    // Armored torso
    const torso = new THREE.Mesh(new THREE.OctahedronGeometry(0.9, 1), armorMat);
    torso.scale.set(0.95, 1.25, 0.68);
    torso.position.set(0, 2.0, 0.1);
    g.add(torso);

    // Gold shoulder pauldrons
    [-1.02, 1.02].forEach((sx) => {
      const p = new THREE.Mesh(new THREE.DodecahedronGeometry(0.45, 0), goldMat);
      p.position.set(sx, 2.65, 0.1);
      g.add(p);
    });

    // Hooded head & glowing golden eyes
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.48, 12, 12), cloakMat);
    head.position.set(0, 3.2, 0.12);
    g.add(head);

    [-0.16, 0.16].forEach((ex) => {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.065, 8, 8), new THREE.MeshBasicMaterial({ color: 0xffea00 }));
      eye.position.set(ex, 3.22, 0.56);
      g.add(eye);
    });

    // Energy orbs floating around both hands
    [-1.35, 1.35].forEach((hx, idx) => {
      const orb = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: glowTex,
          color: idx === 0 ? 0x00d9ff : 0xffd700,
          transparent: true,
          blending: THREE.AdditiveBlending,
        })
      );
      orb.position.set(hx, 2.05, 0.55);
      orb.scale.set(1.25, 1.25, 1);
      g.add(orb);
    });

    this.scene.add(g);
    this.mageGroup = g;
  }

  _buildBossSilhouette(glowTex) {
    const THREE = this.THREE;
    const g = new THREE.Group();
    g.position.set(5.9, 0.1, 1.8);
    g.rotation.y = -0.45;

    const darkMat = new THREE.MeshStandardMaterial({ color: 0x160a1e, metalness: 0.72, roughness: 0.42 });
    const redMat = new THREE.MeshBasicMaterial({ color: 0xff2244 });

    const body = new THREE.Mesh(new THREE.OctahedronGeometry(1.35, 1), darkMat);
    body.scale.set(1.1, 1.35, 0.75);
    body.position.set(0, 2.2, 0);
    g.add(body);

    const head = new THREE.Mesh(new THREE.DodecahedronGeometry(0.62, 0), darkMat);
    head.position.set(0, 3.65, 0.12);
    g.add(head);

    [-0.52, 0.52].forEach((hx) => {
      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.8, 5), darkMat);
      horn.position.set(hx, 4.2, 0.1);
      horn.rotation.z = hx > 0 ? -0.42 : 0.42;
      g.add(horn);
    });

    // Glowing fiery red eyes
    [-0.2, 0.2].forEach((ex) => {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.085, 8, 8), redMat);
      eye.position.set(ex, 3.68, 0.68);
      g.add(eye);
    });

    // Fiery red core sprite
    const coreGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTex,
        color: 0xff3b30,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
      })
    );
    coreGlow.position.set(0, 2.25, 0.95);
    coreGlow.scale.set(1.85, 1.85, 1);
    g.add(coreGlow);

    this.scene.add(g);
    this.bossGroup = g;
  }

  _buildParticles(glowTex) {
    const THREE = this.THREE;
    const count = this.performanceMode ? 120 : 280;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const palette = [
      new THREE.Color(0xffd700),
      new THREE.Color(0xffea00),
      new THREE.Color(0x00d9ff),
      new THREE.Color(0x963cff),
      new THREE.Color(0xff7a00),
    ];

    this.particleVel = [];
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 30;
      pos[i * 3 + 1] = (Math.random() - 0.2) * 16;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 20 - 3;
      const c = palette[i % palette.length];
      col[i * 3] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;
      this.particleVel.push(0.35 + Math.random() * 0.75);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mat = new THREE.PointsMaterial({
      size: 0.42,
      map: glowTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.particles = new THREE.Points(geo, mat);
    this.scene.add(this.particles);
  }

  _spawnLightning() {
    const THREE = this.THREE;
    const pts = [];
    const side = Math.random() < 0.5 ? -1 : 1;
    const sx = side * (6 + Math.random() * 6);
    for (let i = 0; i <= 6; i++) {
      const t = i / 6;
      pts.push(new THREE.Vector3(sx + (Math.random() - 0.5) * 2.2, 9 - t * 11, -8));
    }
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({
        color: Math.random() < 0.5 ? 0xffd700 : 0x00d9ff,
        transparent: true,
        opacity: 0.9,
      })
    );
    this.scene.add(line);
    this.lightningLines.push({ line, age: 0, maxAge: 0.22 });
  }

  setMouseParallax(nx, ny) {
    this.mouseX = nx;
    this.mouseY = ny;
  }

  setPerformanceMode(enabled) {
    this.performanceMode = Boolean(enabled);
    if (this.renderer) {
      this.renderer.setPixelRatio(this.performanceMode ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    }
  }

  resize(width, height) {
    if (!this.renderer || !this.camera) return;
    this.camera.aspect = Math.max(1, width) / Math.max(1, height);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(Math.max(1, width), Math.max(1, height), false);
  }

  render(dt) {
    if (!this.ready || this.paused) return;
    this.time += dt;

    // Gentle camera sway + mouse parallax
    const targetX = Math.sin(this.time * 0.25) * 0.45 + this.mouseX * 0.85;
    const targetY = 1.85 + Math.cos(this.time * 0.3) * 0.2 - this.mouseY * 0.45;
    this.camera.position.x += (targetX - this.camera.position.x) * Math.min(1, dt * 3);
    this.camera.position.y += (targetY - this.camera.position.y) * Math.min(1, dt * 3);
    this.camera.lookAt(0, 2.0, -4);

    // Rotate portal rings
    for (const r of this.rings) {
      r.mesh.rotation.z += r.speed * dt;
    }

    // Orbit crystals
    for (const c of this.crystals) {
      c.ang += c.speed * dt * 0.35;
      c.mesh.position.x = Math.cos(c.ang) * c.dist;
      c.mesh.position.y = c.baseY + Math.sin(this.time * 1.5 + c.ang) * 0.35;
      c.mesh.rotation.y += dt * 1.4;
      c.mesh.rotation.x += dt * 0.8;
    }

    // Idle character animations
    if (this.mageGroup) {
      this.mageGroup.position.y = -0.45 + Math.sin(this.time * 1.8) * 0.18;
    }
    if (this.bossGroup) {
      this.bossGroup.position.y = 0.1 + Math.sin(this.time * 1.4 + 1.2) * 0.24;
    }

    // Floating particles
    if (this.particles) {
      const arr = this.particles.geometry.attributes.position.array;
      for (let i = 0; i < this.particleVel.length; i++) {
        arr[i * 3 + 1] += this.particleVel[i] * dt;
        if (arr[i * 3 + 1] > 12) arr[i * 3 + 1] = -3;
      }
      this.particles.geometry.attributes.position.needsUpdate = true;
    }

    // Lightning flashes
    this.nextLightning -= dt;
    if (this.nextLightning <= 0 && !this.performanceMode) {
      this._spawnLightning();
      this.nextLightning = 2.0 + Math.random() * 3.0;
    }
    for (let i = this.lightningLines.length - 1; i >= 0; i--) {
      const l = this.lightningLines[i];
      l.age += dt;
      l.line.material.opacity = Math.max(0, 1 - l.age / l.maxAge);
      if (l.age >= l.maxAge) {
        this.scene.remove(l.line);
        l.line.geometry.dispose();
        l.line.material.dispose();
        this.lightningLines.splice(i, 1);
      }
    }

    this.renderer.render(this.scene, this.camera);
  }
}
