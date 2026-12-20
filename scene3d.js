/**
 * MAGIC ARENA — Three.js 3D WebGL Scene Renderer
 * Renders two full 3D fantasy environments:
 *   1. 'celestial' — Bright sky, floating islands, golden sunlight, ancient stone pillars,
 *                    blue crystals, distant castle silhouette, glowing circular platform.
 *   2. 'void'      — Dark cosmic purple nebula, shattered moon, giant glowing portal,
 *                    floating ruins, violet crystal braziers, purple lightning bolts.
 *
 * Includes articulated 3D boss ("Novice Construct"), first-person 3D magical hands
 * with glowing wrist bracers reacting to real webcam gestures, projectiles, explosions,
 * shields, particles, and screen shake.
 */

const THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.169.0/build/three.module.js';

export class Arena3DRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.THREE = null;
    this.ready = false;
    this.failed = false;

    this.renderer = null;
    this.scene = null;
    this.camera = null;

    this.arenaTheme = 'celestial'; // 'celestial' | 'void'
    this.quality = 'high';
    this.time = 0;
    this.shake = 0;

    // Scene groups
    this.envGroup = null;
    this.bossGroup = null;
    this.handsGroup = null;
    this.fxGroup = null;

    // Boss animated parts
    this.bossParts = {
      core: null,
      leftArm: null,
      rightArm: null,
      shards: [],
      eyeLeft: null,
      eyeRight: null,
      auraLight: null,
      shieldMesh: null,
      rageActive: false,
      defeatProgress: 0,
    };

    // First-person hand animated parts
    this.handParts = {
      left: null,
      right: null,
      leftRing: null,
      rightRing: null,
      leftBracelet: null,
      rightBracelet: null,
      leftFingers: [],
      rightFingers: [],
      playerShield: null,
      handLight: null,
    };

    // Dynamic FX collections
    this.projectileMeshes = new Map();
    this.explosions = [];
    this.lightningMeshes = [];
    this.portalRings = [];
    this.ambientParticles = null;
    this.ambientVel = [];
    this.nextLightningTime = 2;

    // Key lights adjusted per theme
    this.sunLight = null;
    this.hemiLight = null;
    this.rimLight = null;
    this.portalLight = null;
  }

  async init() {
    if (this.ready) return true;
    if (this.failed) return false;

    try {
      const THREE = await import(THREE_URL);
      this.THREE = THREE;

      this.renderer = new THREE.WebGLRenderer({
        canvas: this.canvas,
        antialias: this.quality !== 'low',
        powerPreference: 'high-performance',
        alpha: false,
      });
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.18;
      this.setQuality(this.quality);

      this.scene = new THREE.Scene();
      this.camera = new THREE.PerspectiveCamera(58, window.innerWidth / Math.max(1, window.innerHeight), 0.1, 220);
      this.camera.position.set(0, 2.3, 9.2);
      this.camera.lookAt(0, 2.6, -2);

      // Base lights
      this.hemiLight = new THREE.HemisphereLight(0x88ccff, 0x223355, 1.1);
      this.scene.add(this.hemiLight);

      this.sunLight = new THREE.DirectionalLight(0xfff1d6, 2.0);
      this.sunLight.position.set(14, 24, 10);
      this.scene.add(this.sunLight);

      this.rimLight = new THREE.DirectionalLight(0x60a5fa, 1.2);
      this.rimLight.position.set(-12, 8, -14);
      this.scene.add(this.rimLight);

      this.portalLight = new THREE.PointLight(0x38bdf8, 3.0, 28);
      this.portalLight.position.set(0, 3.5, -5.5);
      this.scene.add(this.portalLight);

      // Groups
      this.envGroup = new THREE.Group();
      this.bossGroup = new THREE.Group();
      this.handsGroup = new THREE.Group();
      this.fxGroup = new THREE.Group();
      this.scene.add(this.envGroup, this.bossGroup, this.fxGroup);
      // Attach first-person hands to camera so they move naturally with subtle camera shake
      this.camera.add(this.handsGroup);
      this.scene.add(this.camera);

      this._buildBoss();
      this._buildFirstPersonHands();
      this.setArena(this.arenaTheme);
      this.resize(window.innerWidth, window.innerHeight);

      this.ready = true;
      return true;
    } catch (err) {
      console.warn('Three.js WebGL init failed; falling back to 2D Canvas renderer.', err);
      this.failed = true;
      return false;
    }
  }

  setQuality(quality) {
    this.quality = quality || 'high';
    if (!this.renderer) return;
    const dpr =
      this.quality === 'low'
        ? 1
        : this.quality === 'medium'
          ? Math.min(window.devicePixelRatio || 1, 1.5)
          : Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(dpr);
  }

  resize(width, height) {
    if (!this.renderer || !this.camera) return;
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  addShake(amount) {
    this.shake = Math.min(0.65, this.shake + amount);
  }

  _clearGroup(group) {
    if (!group) return;
    while (group.children.length > 0) {
      const child = group.children[0];
      group.remove(child);
      if (child.geometry) child.geometry.dispose();
      if (child.material) {
        if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
        else child.material.dispose();
      }
    }
  }

  setArena(theme) {
    this.arenaTheme = theme === 'void' ? 'void' : 'celestial';
    if (!this.THREE || !this.envGroup) return;
    const THREE = this.THREE;

    this._clearGroup(this.envGroup);
    this.portalRings = [];
    this.ambientVel = [];

    const isVoid = this.arenaTheme === 'void';

    // Sky & Fog
    if (isVoid) {
      this.scene.background = new THREE.Color(0x070414);
      this.scene.fog = new THREE.FogExp2(0x110726, 0.022);
      this.hemiLight.color.setHex(0x8b5cf6);
      this.hemiLight.groundColor.setHex(0x1a0826);
      this.hemiLight.intensity = 0.85;
      this.sunLight.color.setHex(0xc084fc);
      this.sunLight.intensity = 1.1;
      this.rimLight.color.setHex(0xf43f5e);
      this.rimLight.intensity = 1.6;
      this.portalLight.color.setHex(0xa855f7);
      this.portalLight.intensity = 4.2;
    } else {
      this.scene.background = new THREE.Color(0x4b8fe8);
      this.scene.fog = new THREE.FogExp2(0x8ac4ff, 0.014);
      this.hemiLight.color.setHex(0xe0f2fe);
      this.hemiLight.groundColor.setHex(0x3b6088);
      this.hemiLight.intensity = 1.35;
      this.sunLight.color.setHex(0xfff0c2);
      this.sunLight.intensity = 2.4;
      this.rimLight.color.setHex(0x38bdf8);
      this.rimLight.intensity = 1.25;
      this.portalLight.color.setHex(0x38bdf8);
      this.portalLight.intensity = 3.0;
    }

    // Update hand glow colors to match arena
    if (this.handParts.leftBracelet) {
      const col = isVoid ? 0xa855f7 : 0x38bdf8;
      this.handParts.leftBracelet.material.color.setHex(col);
      this.handParts.leftBracelet.material.emissive.setHex(col);
      this.handParts.rightBracelet.material.color.setHex(col);
      this.handParts.rightBracelet.material.emissive.setHex(col);
      this.handParts.leftRing.material.color.setHex(isVoid ? 0xe879f9 : 0x7dd3fc);
      this.handParts.rightRing.material.color.setHex(isVoid ? 0xe879f9 : 0x7dd3fc);
      this.handParts.handLight.color.setHex(col);
    }

    // Sky gradient dome
    const skyGeo = new THREE.SphereGeometry(95, 24, 16);
    const skyCanvas = document.createElement('canvas');
    skyCanvas.width = 256;
    skyCanvas.height = 256;
    const sctx = skyCanvas.getContext('2d');
    const grad = sctx.createLinearGradient(0, 0, 0, 256);
    if (isVoid) {
      grad.addColorStop(0, '#070316');
      grad.addColorStop(0.45, '#1d0b3d');
      grad.addColorStop(0.75, '#3b105a');
      grad.addColorStop(1, '#0c051a');
    } else {
      grad.addColorStop(0, '#1d4ed8');
      grad.addColorStop(0.42, '#60a5fa');
      grad.addColorStop(0.72, '#bae6fd');
      grad.addColorStop(1, '#fde68a');
    }
    sctx.fillStyle = grad;
    sctx.fillRect(0, 0, 256, 256);
    const skyTex = new THREE.CanvasTexture(skyCanvas);
    const skyMat = new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false });
    this.envGroup.add(new THREE.Mesh(skyGeo, skyMat));

    // Glowing circular battle platform
    const platGeo = new THREE.CylinderGeometry(7.2, 8.2, 1.2, 48);
    const platMat = new THREE.MeshStandardMaterial({
      color: isVoid ? 0x1a1333 : 0xdbeafe,
      roughness: isVoid ? 0.55 : 0.35,
      metalness: isVoid ? 0.45 : 0.2,
    });
    const platform = new THREE.Mesh(platGeo, platMat);
    platform.position.set(0, -0.6, -1.2);
    this.envGroup.add(platform);

    // Concentric glowing runes on platform floor
    const ringColors = isVoid ? [0xc084fc, 0xf43f5e, 0x7c3aed] : [0x38bdf8, 0xfbbf24, 0x93c5fd];
    [2.6, 4.4, 6.4].forEach((r, idx) => {
      const rGeo = new THREE.RingGeometry(r - 0.12, r + 0.12, 48);
      const rMat = new THREE.MeshBasicMaterial({
        color: ringColors[idx],
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.78,
      });
      const rMesh = new THREE.Mesh(rGeo, rMat);
      rMesh.rotation.x = -Math.PI / 2;
      rMesh.position.set(0, 0.04 + idx * 0.01, -1.2);
      this.envGroup.add(rMesh);
      this.portalRings.push({ mesh: rMesh, speed: (idx % 2 === 0 ? 1 : -1) * (0.22 + idx * 0.1) });
    });

    // Pillars & Crystals around the arena perimeter
    const pillarMat = new THREE.MeshStandardMaterial({
      color: isVoid ? 0x1f1638 : 0xe2e8f0,
      roughness: 0.7,
      metalness: isVoid ? 0.25 : 0.08,
    });
    const crystalMat = new THREE.MeshStandardMaterial({
      color: isVoid ? 0xc084fc : 0x38bdf8,
      emissive: isVoid ? 0x9333ea : 0x0ea5e9,
      emissiveIntensity: 1.5,
      roughness: 0.15,
      metalness: 0.2,
    });

    const pillarCount = 8;
    for (let i = 0; i < pillarCount; i++) {
      const angle = (i / pillarCount) * Math.PI * 2 + 0.3;
      const dist = 9.5;
      const px = Math.cos(angle) * dist;
      const pz = Math.sin(angle) * dist - 2.0;
      if (pz > 5.5) continue; // Keep camera sightline completely clear

      const pHeight = 5.2 + (i % 3) * 1.4;
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(1.1, pHeight, 1.1), pillarMat);
      pillar.position.set(px, pHeight / 2 - 0.8, pz);
      this.envGroup.add(pillar);

      // Pillar cap
      const cap = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.38, 1.5), pillarMat);
      cap.position.set(px, pHeight - 0.7, pz);
      this.envGroup.add(cap);

      // Floating crystal above every pillar
      const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.45, 0), crystalMat);
      crystal.position.set(px, pHeight + 0.35, pz);
      this.envGroup.add(crystal);
      this.portalRings.push({ mesh: crystal, speed: 1.1, bobY: pHeight + 0.35, bobPhase: i * 1.2 });
    }

    if (isVoid) {
      // Giant glowing circular portal behind the boss
      const outerPortal = new THREE.Mesh(
        new THREE.TorusGeometry(5.3, 0.28, 16, 64),
        new THREE.MeshBasicMaterial({ color: 0xc084fc })
      );
      outerPortal.position.set(0, 3.8, -6.5);
      this.envGroup.add(outerPortal);
      this.portalRings.push({ mesh: outerPortal, speed: 0.35, axis: 'z' });

      const innerPortal = new THREE.Mesh(
        new THREE.TorusGeometry(4.4, 0.14, 12, 48),
        new THREE.MeshBasicMaterial({ color: 0xf43f5e })
      );
      innerPortal.position.set(0, 3.8, -6.5);
      this.envGroup.add(innerPortal);
      this.portalRings.push({ mesh: innerPortal, speed: -0.55, axis: 'z' });

      const vortex = new THREE.Mesh(
        new THREE.CircleGeometry(4.3, 48),
        new THREE.MeshBasicMaterial({
          color: 0x3b0764,
          transparent: true,
          opacity: 0.55,
          side: THREE.DoubleSide,
        })
      );
      vortex.position.set(0, 3.8, -6.6);
      this.envGroup.add(vortex);

      // Shattered Moon in upper-right sky
      const moon = new THREE.Mesh(
        new THREE.SphereGeometry(5.5, 24, 24),
        new THREE.MeshStandardMaterial({ color: 0x7e8ce0, emissive: 0x312e81, emissiveIntensity: 0.5, roughness: 0.85 })
      );
      moon.position.set(16, 17, -36);
      this.envGroup.add(moon);
    } else {
      // Celestial floating islands + distant ancient castle spires + golden sun disc
      const sunDisc = new THREE.Mesh(
        new THREE.CircleGeometry(7.5, 32),
        new THREE.MeshBasicMaterial({ color: 0xfef08a, fog: false })
      );
      sunDisc.position.set(-18, 20, -48);
      this.envGroup.add(sunDisc);

      const islandPositions = [
        [-14, 6.5, -18, 3.4],
        [15, 7.2, -16, 3.1],
        [0, 5.5, -28, 6.2],
        [-22, 11, -30, 3.0],
        [21, 12, -26, 2.8],
      ];
      islandPositions.forEach(([ix, iy, iz, scale], idx) => {
        const rock = new THREE.Mesh(
          new THREE.ConeGeometry(scale, scale * 1.4, 7),
          new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.85 })
        );
        rock.rotation.x = Math.PI;
        rock.position.set(ix, iy - scale * 0.7, iz);
        this.envGroup.add(rock);

        const grass = new THREE.Mesh(
          new THREE.CylinderGeometry(scale * 0.98, scale, 0.5, 7),
          new THREE.MeshStandardMaterial({ color: 0x34d399, roughness: 0.7 })
        );
        grass.position.set(ix, iy, iz);
        this.envGroup.add(grass);

        // Distant floating castle spires on center island
        if (idx === 2) {
          const castleMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.55 });
          [-2.2, 0, 2.2].forEach((tx, tIdx) => {
            const h = tIdx === 1 ? 8.5 : 5.5;
            const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.15, h, 8), castleMat);
            tower.position.set(ix + tx, iy + h / 2, iz);
            this.envGroup.add(tower);
            const roof = new THREE.Mesh(
              new THREE.ConeGeometry(1.3, 2.6, 8),
              new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.4 })
            );
            roof.position.set(ix + tx, iy + h + 1.2, iz);
            this.envGroup.add(roof);
          });
        }
      });

      // Subtle glowing halo ring behind boss in Celestial Arena
      const halo = new THREE.Mesh(
        new THREE.TorusGeometry(4.6, 0.14, 12, 64),
        new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.7 })
      );
      halo.position.set(0, 3.6, -5.5);
      this.envGroup.add(halo);
      this.portalRings.push({ mesh: halo, speed: 0.25, axis: 'z' });
    }

    // Floating magical dust / ember particles
    const count = this.quality === 'low' ? 90 : this.quality === 'medium' ? 180 : 300;
    const pos = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const c1 = new THREE.Color(isVoid ? 0xc084fc : 0x38bdf8);
    const c2 = new THREE.Color(isVoid ? 0xf43f5e : 0xfbbf24);

    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 32;
      pos[i * 3 + 1] = Math.random() * 14;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 28 - 4;
      const mix = i % 2 === 0 ? c1 : c2;
      colors[i * 3] = mix.r;
      colors[i * 3 + 1] = mix.g;
      colors[i * 3 + 2] = mix.b;
      this.ambientVel.push(0.35 + Math.random() * 0.65);
    }

    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    pGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const pMat = new THREE.PointsMaterial({
      size: 0.22,
      vertexColors: true,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.ambientParticles = new THREE.Points(pGeo, pMat);
    this.envGroup.add(this.ambientParticles);
  }

  _buildBoss() {
    const THREE = this.THREE;
    this.bossGroup.position.set(0, 2.75, -3.2);

    const armorMat = new THREE.MeshStandardMaterial({
      color: 0x26293d,
      roughness: 0.35,
      metalness: 0.78,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xdc2626,
      emissiveIntensity: 0.9,
      roughness: 0.3,
      metalness: 0.5,
    });

    // Sculpted floating armored torso
    const chest = new THREE.Mesh(new THREE.OctahedronGeometry(1.35, 1), armorMat);
    chest.scale.set(1.05, 1.2, 0.72);
    this.bossGroup.add(chest);

    // Lower tapering crystal tail
    const lower = new THREE.Mesh(new THREE.ConeGeometry(0.95, 2.2, 6), armorMat);
    lower.rotation.x = Math.PI;
    lower.position.y = -1.65;
    this.bossGroup.add(lower);

    // Glowing Red Energy Core
    const core = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.42, 0),
      new THREE.MeshBasicMaterial({ color: 0xff3b5c })
    );
    core.position.set(0, 0.15, 0.95);
    this.bossGroup.add(core);
    this.bossParts.core = core;

    // Horned Helm & Bright Red Eyes
    const head = new THREE.Mesh(new THREE.DodecahedronGeometry(0.62, 0), armorMat);
    head.position.set(0, 1.62, 0.15);
    this.bossGroup.add(head);

    [-0.52, 0.52].forEach((hx) => {
      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.72, 5), trimMat);
      horn.position.set(hx, 2.15, 0.1);
      horn.rotation.z = hx > 0 ? -0.4 : 0.4;
      this.bossGroup.add(horn);
    });

    const eyeGeo = new THREE.SphereGeometry(0.1, 8, 8);
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xff2244 });
    const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
    eyeL.position.set(-0.22, 1.65, 0.72);
    const eyeR = new THREE.Mesh(eyeGeo, eyeMat);
    eyeR.position.set(0.22, 1.65, 0.72);
    this.bossGroup.add(eyeL, eyeR);
    this.bossParts.eyeLeft = eyeL;
    this.bossParts.eyeRight = eyeR;

    // Shoulder Pauldrons
    [-1.48, 1.48].forEach((sx) => {
      const pauldron = new THREE.Mesh(new THREE.DodecahedronGeometry(0.65, 0), armorMat);
      pauldron.position.set(sx, 0.92, 0.05);
      pauldron.scale.set(1.15, 0.8, 0.95);
      this.bossGroup.add(pauldron);
    });

    // Articulated Floating Arms
    const buildArm = (side) => {
      const g = new THREE.Group();
      g.position.set(side * 1.95, 0.45, 0.25);
      const upper = new THREE.Mesh(new THREE.BoxGeometry(0.48, 1.25, 0.48), armorMat);
      upper.position.y = -0.35;
      upper.rotation.z = side * 0.25;
      g.add(upper);

      const forearm = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.3, 6), trimMat);
      forearm.position.set(side * 0.25, -1.25, 0.35);
      forearm.rotation.x = Math.PI * 0.7;
      g.add(forearm);
      return g;
    };
    this.bossParts.leftArm = buildArm(-1);
    this.bossParts.rightArm = buildArm(1);
    this.bossGroup.add(this.bossParts.leftArm, this.bossParts.rightArm);

    // Floating orbiting armor fragments
    this.bossParts.shards = [];
    for (let i = 0; i < 8; i++) {
      const shard = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.24 + (i % 3) * 0.08, 0),
        i % 2 === 0 ? armorMat : trimMat
      );
      this.bossGroup.add(shard);
      this.bossParts.shards.push({
        mesh: shard,
        angle: (i / 8) * Math.PI * 2,
        radius: 2.3 + (i % 2) * 0.6,
        height: -0.6 + (i % 4) * 0.75,
        speed: 0.9 + (i % 3) * 0.35,
      });
    }

    // Aura point light on boss
    const aura = new THREE.PointLight(0xff3b5c, 4.5, 10);
    aura.position.set(0, 0.2, 1.6);
    this.bossGroup.add(aura);
    this.bossParts.auraLight = aura;

    // Boss shield dome
    const bShield = new THREE.Mesh(
      new THREE.IcosahedronGeometry(3.0, 1),
      new THREE.MeshBasicMaterial({
        color: 0x2dd4bf,
        wireframe: true,
        transparent: true,
        opacity: 0.45,
      })
    );
    bShield.visible = false;
    this.bossGroup.add(bShield);
    this.bossParts.shieldMesh = bShield;
  }

  _buildFirstPersonHands() {
    const THREE = this.THREE;
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xd4a281, roughness: 0.65, metalness: 0.05 });
    const armorMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.35, metalness: 0.75 });
    const glowMatL = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x38bdf8,
      emissiveIntensity: 2.0,
      roughness: 0.2,
    });
    const glowMatR = glowMatL.clone();

    const makeHand = (side, bracerMat) => {
      const group = new THREE.Group();
      const basePos = new THREE.Vector3(side * 1.65, -1.05, -2.25);
      group.position.copy(basePos);
      group.userData.basePos = basePos.clone();

      // Forearm
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.26, 1.4, 12), armorMat);
      arm.position.set(side * 0.2, -0.58, 0.55);
      arm.rotation.x = Math.PI * 0.38;
      arm.rotation.z = side * 0.28;
      group.add(arm);

      // Glowing bracelet cuff
      const bracelet = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.045, 10, 24), bracerMat);
      bracelet.position.set(side * 0.1, -0.25, 0.2);
      bracelet.rotation.x = Math.PI * 0.42;
      bracelet.rotation.y = side * 0.22;
      group.add(bracelet);

      // Orbiting magic wrist ring
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.42, 0.022, 8, 32),
        new THREE.MeshBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.75 })
      );
      ring.position.set(side * 0.06, -0.1, 0.08);
      ring.rotation.x = Math.PI * 0.35;
      group.add(ring);

      // Palm
      const palm = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.36, 0.12), skinMat);
      palm.position.set(0, 0.08, -0.04);
      palm.rotation.y = -side * 0.3;
      palm.rotation.x = -0.2;
      group.add(palm);

      // Articulated fingers
      const fingers = [];
      [-0.13, -0.04, 0.045, 0.13].forEach((fx, idx) => {
        const f = new THREE.Mesh(new THREE.CapsuleGeometry(0.036, 0.2 + (idx === 1 || idx === 2 ? 0.05 : 0), 4, 8), skinMat);
        f.position.set(fx, 0.36, -0.08);
        f.rotation.x = -0.3;
        group.add(f);
        fingers.push(f);
      });

      // Thumb
      const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.04, 0.16, 4, 8), skinMat);
      thumb.position.set(-side * 0.2, 0.05, -0.05);
      thumb.rotation.z = side * 0.65;
      group.add(thumb);
      fingers.push(thumb);

      return { group, bracelet, ring, fingers };
    };

    const left = makeHand(-1, glowMatL);
    const right = makeHand(1, glowMatR);
    this.handsGroup.add(left.group, right.group);

    this.handParts.left = left.group;
    this.handParts.right = right.group;
    this.handParts.leftBracelet = left.bracelet;
    this.handParts.rightBracelet = right.bracelet;
    this.handParts.leftRing = left.ring;
    this.handParts.rightRing = right.ring;
    this.handParts.leftFingers = left.fingers;
    this.handParts.rightFingers = right.fingers;

    // Foreground energy shield barrier
    const shield = new THREE.Mesh(
      new THREE.SphereGeometry(2.1, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.55),
      new THREE.MeshBasicMaterial({
        color: 0x2dd4bf,
        wireframe: true,
        transparent: true,
        opacity: 0.36,
        side: THREE.DoubleSide,
      })
    );
    shield.rotation.x = -Math.PI / 2;
    shield.position.set(0, -0.1, -2.5);
    shield.visible = false;
    this.handsGroup.add(shield);
    this.handParts.playerShield = shield;

    const handLight = new THREE.PointLight(0x38bdf8, 2.5, 6);
    handLight.position.set(0, -0.2, -1.6);
    this.handsGroup.add(handLight);
    this.handParts.handLight = handLight;
  }

  spawnExplosion(isPlayerHit, isSpecial, shielded) {
    if (!this.ready) return;
    const THREE = this.THREE;
    const pos = isPlayerHit ? new THREE.Vector3(0, 1.3, 4.2) : new THREE.Vector3(0, 2.9, -2.4);
    const color = shielded ? 0x2dd4bf : isSpecial ? 0xc084fc : isPlayerHit ? 0xf43f5e : 0x38bdf8;

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.25, 0.55, 32),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, side: THREE.DoubleSide })
    );
    ring.position.copy(pos);
    this.fxGroup.add(ring);

    const sparks = [];
    const sparkCount = this.quality === 'low' ? 10 : 22;
    for (let i = 0; i < sparkCount; i++) {
      const m = new THREE.Mesh(
        new THREE.OctahedronGeometry(isSpecial ? 0.18 : 0.12, 0),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1 })
      );
      m.position.copy(pos);
      const v = new THREE.Vector3(
        (Math.random() - 0.5) * (isSpecial ? 9 : 6),
        (Math.random() - 0.5) * (isSpecial ? 9 : 6),
        (Math.random() - 0.5) * 6
      );
      this.fxGroup.add(m);
      sparks.push({ mesh: m, vel: v });
    }

    this.explosions.push({ ring, sparks, age: 0, maxAge: 0.65 });
    this.addShake(shielded ? 0.12 : isSpecial ? 0.36 : 0.2);
  }

  _spawnLightningBolt() {
    const THREE = this.THREE;
    const isVoid = this.arenaTheme === 'void';
    const pts = [];
    const startX = (Math.random() < 0.5 ? -1 : 1) * (5 + Math.random() * 6);
    const startY = 12 + Math.random() * 4;
    const endX = startX * 0.65 + (Math.random() - 0.5) * 2;
    const endY = 0;
    const segs = 7;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const jitter = i === 0 || i === segs ? 0 : (Math.random() - 0.5) * 1.8;
      pts.push(new THREE.Vector3(startX + (endX - startX) * t + jitter, startY + (endY - startY) * t, -7 - Math.random() * 4));
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineBasicMaterial({
      color: isVoid ? 0xe879f9 : 0x7dd3fc,
      transparent: true,
      opacity: 0.95,
    });
    const line = new THREE.Line(geo, mat);
    this.fxGroup.add(line);
    this.lightningMeshes.push({ line, age: 0, maxAge: 0.22 });
  }

  render(engine, dt) {
    if (!this.ready) return;
    const THREE = this.THREE;
    this.time += dt;

    // Camera subtle breathing + screen shake
    const baseCamX = Math.sin(this.time * 0.45) * 0.16;
    const baseCamY = 2.3 + Math.sin(this.time * 0.7) * 0.08;
    if (this.shake > 0.005) {
      this.camera.position.set(
        baseCamX + (Math.random() - 0.5) * this.shake,
        baseCamY + (Math.random() - 0.5) * this.shake,
        9.2
      );
      this.shake *= Math.pow(0.02, dt);
    } else {
      this.shake = 0;
      this.camera.position.set(baseCamX, baseCamY, 9.2);
    }

    // Rotate portal rings & floating crystals
    for (const item of this.portalRings) {
      if (item.axis === 'z') {
        item.mesh.rotation.z += item.speed * dt;
      } else {
        item.mesh.rotation.y += item.speed * dt;
        if (item.bobY !== undefined) {
          item.mesh.position.y = item.bobY + Math.sin(this.time * 1.8 + item.bobPhase) * 0.28;
        }
      }
    }

    // Float ambient particles upward
    if (this.ambientParticles) {
      const arr = this.ambientParticles.geometry.attributes.position.array;
      for (let i = 0; i < this.ambientVel.length; i++) {
        arr[i * 3 + 1] += this.ambientVel[i] * dt;
        if (arr[i * 3 + 1] > 14) arr[i * 3 + 1] = 0.2;
      }
      this.ambientParticles.geometry.attributes.position.needsUpdate = true;
    }

    // Periodic dramatic lightning bolts (frequent in Void, occasional in Celestial)
    this.nextLightningTime -= dt;
    if (this.nextLightningTime <= 0) {
      this._spawnLightningBolt();
      this.nextLightningTime = this.arenaTheme === 'void' ? 1.4 + Math.random() * 2.4 : 4.5 + Math.random() * 4.5;
    }
    for (let i = this.lightningMeshes.length - 1; i >= 0; i--) {
      const l = this.lightningMeshes[i];
      l.age += dt;
      l.line.material.opacity = Math.max(0, 1 - l.age / l.maxAge);
      if (l.age >= l.maxAge) {
        this.fxGroup.remove(l.line);
        l.line.geometry.dispose();
        l.line.material.dispose();
        this.lightningMeshes.splice(i, 1);
      }
    }

    // Animate Boss ("Novice Construct")
    const boss = engine.fighters.p2;
    const isRage = boss.hp > 0 && boss.hp <= 40;
    const isDefeated = boss.hp <= 0;

    if (isDefeated) {
      this.bossParts.defeatProgress = Math.min(1, this.bossParts.defeatProgress + dt * 0.9);
      this.bossGroup.position.y = 2.75 - this.bossParts.defeatProgress * 2.8;
      this.bossGroup.rotation.z = Math.sin(this.time * 18) * 0.15 * (1 - this.bossParts.defeatProgress);
      this.bossGroup.scale.setScalar(Math.max(0.01, 1 - this.bossParts.defeatProgress * 0.55));
    } else {
      this.bossParts.defeatProgress = 0;
      const hover = Math.sin(this.time * (isRage ? 4.2 : 2.1)) * (isRage ? 0.34 : 0.22);
      const hitRecoil = boss.hitFlash * 0.65;
      this.bossGroup.position.set(
        Math.sin(this.time * 1.1) * 0.22 + (boss.hitFlash > 0.2 ? (Math.random() - 0.5) * 0.25 : 0),
        2.75 + hover,
        -3.2 - hitRecoil
      );
      this.bossGroup.rotation.z = 0;
      this.bossGroup.scale.setScalar(1);
    }

    // Boss core pulse & hit flash
    const coreColor = boss.hitFlash > 0.25 ? 0xffffff : isRage ? 0xff1144 : this.arenaTheme === 'void' ? 0xe879f9 : 0xff3b5c;
    this.bossParts.core.material.color.setHex(coreColor);
    this.bossParts.core.scale.setScalar(1 + Math.sin(this.time * (isRage ? 14 : 6)) * 0.18 + boss.hitFlash * 0.45);
    this.bossParts.auraLight.color.setHex(coreColor);
    this.bossParts.auraLight.intensity = 3.5 + boss.hitFlash * 5 + (isRage ? 2.5 : 0);

    // Boss arms animate for idle / attack / cast
    const armCast = boss.castAnim * 0.9;
    this.bossParts.leftArm.rotation.x = -0.3 - armCast + Math.sin(this.time * 2.2) * 0.15;
    this.bossParts.rightArm.rotation.x = -0.3 - armCast + Math.cos(this.time * 2.2) * 0.15;

    // Orbiting armor shards
    for (const s of this.bossParts.shards) {
      s.angle += s.speed * (isRage ? 2.1 : 1) * dt;
      const spread = isDefeated ? 1 + this.bossParts.defeatProgress * 2.4 : 1;
      s.mesh.position.set(
        Math.cos(s.angle) * s.radius * spread,
        s.height + Math.sin(this.time * 2.4 + s.angle) * 0.3,
        Math.sin(s.angle) * s.radius * 0.65 * spread
      );
      s.mesh.rotation.x += dt * 1.4;
      s.mesh.rotation.y += dt * 1.9;
    }
    this.bossParts.shieldMesh.visible = Boolean(boss.shieldActive);
    if (boss.shieldActive) {
      this.bossParts.shieldMesh.rotation.y += dt * 1.4;
    }

    // Animate First-Person Player Hands
    const p1 = engine.fighters.p1;
    const bob = Math.sin(this.time * 3.0) * 0.04;
    const castKick = p1.castAnim * 0.48;
    const chargeShake = p1.charging ? (Math.random() - 0.5) * 0.04 : 0;

    this.handParts.left.position.set(
      this.handParts.left.userData.basePos.x + chargeShake,
      this.handParts.left.userData.basePos.y + bob + (p1.shieldActive ? 0.25 : 0),
      this.handParts.left.userData.basePos.z - (p1.shieldActive ? 0.35 : 0)
    );
    this.handParts.right.position.set(
      this.handParts.right.userData.basePos.x + chargeShake,
      this.handParts.right.userData.basePos.y + bob + castKick * 0.22 + (p1.shieldActive ? 0.25 : 0),
      this.handParts.right.userData.basePos.z - castKick - (p1.shieldActive ? 0.35 : 0)
    );

    this.handParts.leftRing.rotation.z += dt * (p1.charging ? 5.5 : 1.4);
    this.handParts.rightRing.rotation.z -= dt * (p1.castAnim > 0.1 || p1.charging ? 6.5 : 1.4);

    // Curl fingers when charging (fist)
    const curl = p1.charging ? 0.9 : p1.shieldActive ? -0.15 : 0.1;
    for (const f of [...this.handParts.leftFingers, ...this.handParts.rightFingers]) {
      f.rotation.x = -0.25 - curl;
    }

    this.handParts.playerShield.visible = Boolean(p1.shieldActive);
    if (p1.shieldActive) {
      this.handParts.playerShield.rotation.z += dt * 0.6;
    }
    this.handParts.handLight.intensity = 2.2 + p1.castAnim * 4 + (p1.charging ? 2.0 : 0);

    // Sync active 3D projectiles
    const activeIds = new Set();
    for (const p of engine.projectiles) {
      activeIds.add(p.id);
      let mesh = this.projectileMeshes.get(p.id);
      if (!mesh) {
        const isP1 = p.ownerId === 'p1';
        const isSpecial = p.attackType === 'special';
        const col = isP1
          ? (isSpecial ? 0xc084fc : this.arenaTheme === 'void' ? 0xe879f9 : 0x38bdf8)
          : (isSpecial ? 0xfb923c : 0xf43f5e);
        mesh = new THREE.Mesh(
          new THREE.SphereGeometry(isSpecial ? 0.42 : 0.24, 16, 16),
          new THREE.MeshBasicMaterial({ color: col })
        );
        this.fxGroup.add(mesh);
        this.projectileMeshes.set(p.id, mesh);
      }
      const isP1 = p.ownerId === 'p1';
      const rawT = isP1
        ? (p.x - 0.16) / (0.84 - 0.16)
        : (0.84 - p.x) / (0.84 - 0.16);
      const t = Math.max(0, Math.min(1, rawT));

      if (isP1) {
        mesh.position.set(1.25 * (1 - t), 1.55 + t * 1.25, 5.8 - t * 8.4);
      } else {
        mesh.position.set(0, 2.75 - t * 1.15, -2.5 + t * 8.5);
      }
      mesh.scale.setScalar(1 + Math.sin(this.time * 24) * 0.12);
    }

    for (const [id, mesh] of this.projectileMeshes.entries()) {
      if (!activeIds.has(id)) {
        this.fxGroup.remove(mesh);
        mesh.geometry.dispose();
        mesh.material.dispose();
        this.projectileMeshes.delete(id);
      }
    }

    // Update explosions
    for (let i = this.explosions.length - 1; i >= 0; i--) {
      const ex = this.explosions[i];
      ex.age += dt;
      const frac = ex.age / ex.maxAge;
      ex.ring.scale.setScalar(1 + frac * 6.5);
      ex.ring.material.opacity = Math.max(0, 1 - frac);
      for (const sp of ex.sparks) {
        sp.mesh.position.addScaledVector(sp.vel, dt);
        sp.mesh.material.opacity = Math.max(0, 1 - frac);
        sp.mesh.rotation.x += dt * 5;
      }
      if (ex.age >= ex.maxAge) {
        this.fxGroup.remove(ex.ring);
        ex.ring.geometry.dispose();
        ex.ring.material.dispose();
        for (const sp of ex.sparks) {
          this.fxGroup.remove(sp.mesh);
          sp.mesh.geometry.dispose();
          sp.mesh.material.dispose();
        }
        this.explosions.splice(i, 1);
      }
    }

    this.renderer.render(this.scene, this.camera);
  }
}
