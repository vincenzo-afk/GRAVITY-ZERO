import { defaultStyle, RACE, tuned, VEHICLES, type CraftStyle } from '@gz/config';
import {
  emptyInput,
  formatTime,
  goalText,
  GhostRecorder,
  RushClock,
  sampleGhost,
  PLAYER_SAYINGS,
  SAYINGS,
  type GhostLap,
  type VehicleInput,
} from '@gz/game-core';
import type { Moves, StageRun } from '@gz/game-core';
import { AiDriver, RaceSim, type Racer } from '@gz/physics';
import { getTrack, type Track } from '@gz/tracks';
import { Object3D, Quaternion, Scene, Vector3, type Sprite, type WebGLRenderer } from 'three';
import type { AudioEngine } from './audio/audio';
import type { ChaseCamera } from './camera/chase';
import { Craft } from './entities/craft';
import { Fleet, LIVERY_SLOTS } from './entities/fleet';
import { Effects } from './rendering/effects';
import { saving } from './power';
import { palette, themeFor } from './rendering/palette';
import { liveries, nameTag } from './rendering/textures';
import { worldFor, type World } from './rendering/world';
import type { Online, Start } from './net';
import { getGhost, getRecords, saveGhost, settings, submit } from './settings';
import { goal } from './ui/career';
import { Banter } from './banter';
import { Hud } from './ui/hud';
import type { Choice, Mode, ResultRow } from './ui/menu';

const RIVALS = ['Ines Calder', 'Tobias Renn', 'Mika Osei', 'Petra Lund', 'Joao Vance'];
const RIVAL_STYLES = [0xc9574b, 0x8a7be0, 0x5fae74, 0xd9c45a, 0x9aa6b1].map((paint, i) => ({
  ...defaultStyle(paint),
  number: [12, 23, 31, 48, 64][i],
  pattern: i,
}));
/** Seconds between the positions sent to other players. */
const SEND_EVERY = 0.05;

const rel = new Vector3();

interface Pose {
  p0: Vector3;
  p1: Vector3;
  q0: Quaternion;
  q1: Quaternion;
  p: Vector3;
  q: Quaternion;
}

export interface Outcome {
  /** Asked for again while the results show, as news of an earlier finish can still arrive. */
  title: () => string;
  lines: string[];
  rows: () => ResultRow[];
  /** In a race, the finishing order so far. */
  order?: () => string[];
  run: StageRun;
}

/** One run of one mode: owns the simulation and everything drawn from it. */
export class Session {
  readonly scene = new Scene();
  readonly sim: RaceSim;
  readonly me: Racer;
  readonly hud: Hud | null;
  onEnd: (o: Outcome) => void = () => {};
  private track: Track;
  private world: World;
  private fx: Effects;
  private crafts: Craft[];
  private fleet = new Fleet();
  private roots: Object3D[];
  private poses: Pose[];
  private ai: (AiDriver | null)[];
  private autopilot = new AiDriver('intermediate', 5);
  private input: VehicleInput = emptyInput();
  private acc = 0;
  private recorder = new GhostRecorder();
  private ghost: GhostLap | null = null;
  private ghostCraft: Craft | null = null;
  private ghostPose: number[] = [];
  private lastSpeed: number[] = Array(8).fill(0);
  private accel: number[] = Array(8).fill(0);

  private rush: RushClock | null = null;
  /** What the player did, for the career totals. */
  readonly tally = { metres: 0, shifts: 0, falls: 0, top: 0 };
  private wet = false;
  private flames: number[] = [];
  /** When each craft last burned, so that tapping the boost does not set off a ring every time. */
  private burned: number[] = [];
  /** Bends the picture as gravity changes sides; fades within half a second. */
  warp = 0;
  private tags: Sprite[] = [];
  private sent = -Infinity;
  private asked = false;
  private banter: Banter;
  private counted = 99;
  /** When the HUD was last brought up to date. */
  private told = 0;
  private endAt = Infinity;
  private outcome: Outcome | null = null;
  private live = document.getElementById('live')!;

  constructor(
    readonly choice: Choice,
    private attract: boolean,
    detail: boolean,
    private chase: ChaseCamera,
    private audio: AudioEngine,
    hudRoot: HTMLElement,
    gl: WebGLRenderer,
    private net?: { link: Online; start: Start },
  ) {
    const mode: Mode = attract ? 'race' : choice.mode;
    this.track = getTrack(choice.track);
    const styles: CraftStyle[] = [];
    const entrant = (vehicle: string, style: CraftStyle, name: string) => {
      const cfg = VEHICLES.find((v) => v.id === vehicle) ?? VEHICLES[0];
      styles.push(style);
      return { vehicle: { ...tuned(cfg, style.setup), color: style.paint }, name };
    };
    let entrants: ReturnType<typeof entrant>[];
    let mi = 0;
    if (net) {
      entrants = net.start.grid.map((g) => entrant(g.vehicle, g.style, g.name));
      mi = net.start.seat ?? net.start.grid.findIndex((g) => g.owner === net.link.id);
    } else {
      entrants = [];
      const rivals = mode !== 'race' ? 0 : attract ? 2 : RACE.gridSize - 1;
      if (attract) entrants.push(entrant(choice.vehicle, settings.style, 'You'));
      for (let i = 0; i < rivals; i++)
        entrants.push(entrant(VEHICLES[(i + 1) % VEHICLES.length].id, RIVAL_STYLES[i], RIVALS[i]));
      // The player starts at the back of the grid.
      if (!attract) mi = entrants.push(entrant(choice.vehicle, settings.style, 'You')) - 1;
    }
    const laps = attract || mode === 'practice' ? 0 : (choice.laps ?? RACE.laps);
    this.sim = new RaceSim(this.track, entrants, {
      laps,
      infiniteEnergy: mode === 'practice',
      countdown: net ? (net.start.at - net.link.now) / 1000 : attract ? 0.1 : RACE.countdown,
    });
    this.me = this.sim.racers[mi];
    this.ai = entrants.map((_, i) =>
      i === mi && !attract ? null : new AiDriver(attract ? 'advanced' : choice.difficulty, i * 7 + 3),
    );
    if (mode === 'rush') this.rush = new RushClock(this.track);

    this.world = worldFor(this.track, detail, gl);
    this.world.enter(this.scene);
    this.flames = styles.map((s) => (s.flame === 0xffffff ? 0x9cc8ff : s.flame));
    const paint = liveries(styles, LIVERY_SLOTS);
    this.crafts = entrants.map(
      (e, i) => new Craft(e.vehicle, { fleet: this.fleet, liveries: paint, slot: i, pbr: detail }, styles[i]),
    );
    this.roots = this.crafts.map((c) => c.root);
    this.scene.add(this.fleet.group);
    const theme = themeFor(this.track.id);
    this.wet = (theme.wet ?? 0) > 0.6;
    this.fx = new Effects(
      this.scene,
      styles.map((s) => (s.trail === 0xffffff ? s.paint : s.trail)),
      theme.weather,
    );
    if (net) this.goOnline();
    this.poses = this.sim.racers.map((r) => ({
      p0: r.car.pos.clone(),
      p1: r.car.pos.clone(),
      q0: r.car.rot.clone(),
      q1: r.car.rot.clone(),
      p: r.car.pos.clone(),
      q: r.car.rot.clone(),
    }));
    if (mode === 'trial') this.ghost = getGhost(choice.track);
    if (this.ghost) {
      this.ghostCraft = new Craft(VEHICLES.find((v) => v.id === this.ghost!.vehicle) ?? VEHICLES[0]);
      this.scene.add(this.ghostCraft.root);
    }
    this.hud = attract ? null : new Hud(hudRoot, this.track, mode);
    if (this.hud) this.hud.onSay = () => this.say(Math.floor(Math.random() * PLAYER_SAYINGS));
    chase.snap(this.me.car.rot);
    this.banter = new Banter(this.sim);
    if (this.hud && !net) this.introduce();
  }

  /** The name of the place over the countdown, with what there is to win. */
  private introduce() {
    const { stage, beat } = this.choice;
    this.hud!.introduce(
      this.track.name,
      stage
        ? `Stage ${stage.id}. ${stage.goals.map(goalText).join('. ')}.`
        : beat
          ? `Beat ${beat.by}: ${formatTime(beat.lap)}`
          : this.track.blurb,
    );
  }
  announce(text: string) {
    this.hud?.flash(text, 4);
  }
  /** Tease everyone, in one of the ready-made phrases. */
  say(n: number) {
    const now = performance.now();
    if (now - this.spoke < 1500 || this.attract || this.choice.mode !== 'race') return;
    this.spoke = now;
    this.hear(this.me.index, n);
    this.net?.link.send({ t: 'say', i: this.me.index, n });
  }
  private spoke = 0;
  private hear(i: number, n: number) {
    const r = this.sim.racers[i];
    if (r && SAYINGS[n] && settings.banter) this.hud?.said(r.name, SAYINGS[n], r.car.cfg.color);
  }
  /** Computer drivers speak up too. Online, only the computer that drives them decides what they say. */
  private chatter() {
    if (this.attract || this.choice.mode !== 'race') return;
    const isBot = (r: Racer) => !!this.ai[r.index] && !r.gone;
    const people = this.net
      ? this.sim.racers.filter((r) => this.net!.start.grid[r.index].owner > 0 && !r.gone)
      : [this.me];
    const said = this.banter.listen(isBot, people);
    if (!said) return;
    this.hear(said.i, said.n);
    this.net?.link.send({ t: 'say', ...said });
  }

  /** Everyone simulates their own craft and hears where the others are. One of them also drives the bots. */
  private goOnline() {
    const { link, start } = this.net!;
    const { racers } = this.sim;
    this.claim();
    start.grid.forEach((_, i) => this.label(i));
    link.onSwap = (i, owner, name) => {
      const r = racers[i];
      if (!r) return;
      Object.assign(start.grid[i], { owner, name });
      r.name = name;
      this.label(i);
      this.claim();
      this.hud?.flash(r === this.me ? 'You are in' : `${name} joined`, 1.6, r === this.me ? 'good' : '');
    };
    link.onSay = (i, n) => this.hear(i, n);
    link.onState = (i, d) => {
      const r = racers[i]?.remote;
      if (r && (!r.state || d[0] >= r.state[0])) r.state = d;
    };
    link.onDone = (i, time) => {
      const r = racers[i];
      if (r?.remote) Object.assign(r.progress, { finished: true, finishTime: time });
    };
    link.onGone = (i) => {
      const r = racers[i];
      if (!r || r === this.me) return;
      this.hud?.flash(`${r.name} left`, 1.6);
      this.sim.retire(r);
      if (this.tags[i]) this.tags[i].visible = false;
    };
  }
  /** Floats the name of a person over their craft. Computer drivers go without. */
  private label(i: number) {
    const { link, start } = this.net!;
    const g = start.grid[i];
    if (g.owner <= 0 || g.owner === link.id || this.tags[i]) return;
    this.scene.add((this.tags[i] = nameTag(g.name)));
  }
  /** Work out which craft this computer drives. Changes if that player leaves and the bots need a new one. */
  private claim() {
    const { link, start } = this.net!;
    start.grid.forEach((g, i) => {
      const r = this.sim.racers[i];
      const ours = g.owner === link.id || (g.owner === 0 && link.piloting);
      if (!ours) {
        r.remote ??= { state: null };
        this.ai[i] = null;
      } else if (r.remote || (r !== this.me && !this.ai[i])) {
        if (r.remote) this.sim.takeOver(r);
        if (r === this.me) return;
        this.ai[i] = new AiDriver(start.difficulty, i * 7 + 3);
      }
    });
  }
  private report() {
    const { link } = this.net!;
    const t = this.sim.time;
    if (t - this.sent < SEND_EVERY - 0.005 && t >= this.sent) return;
    this.sent = t;
    if (this.net!.start.seat !== undefined && !this.asked) {
      this.asked = true;
      link.send({ t: 'take' });
    }
    this.claim();
    const c: Moves = [];
    for (const r of this.sim.racers) if (!r.remote && !r.gone) c.push([r.index, r.car.write(t, r.progress)]);
    if (c.length) link.send({ t: 'state', c });
  }

  /** Advance by real time and draw-ready state. `read` supplies player input per tick. */
  update(dt: number, read: () => VehicleInput, aimX: number, aimY: number) {
    if (this.net) {
      // Keep to the shared clock: lean toward it when close, and jump after a stall.
      const off = (this.net.link.now - this.net.start.at) / 1000 - this.sim.time - this.acc;
      if (Math.abs(off) > 1) this.sim.time += off;
      else this.acc = Math.max(0, this.acc + off * Math.min(0.1, dt * 2));
    }
    this.acc = Math.min(this.acc + dt, this.sim.dt * 10);
    while (this.acc >= this.sim.dt) {
      this.acc -= this.sim.dt;
      this.tick(read());
    }
    if (this.net) this.report();
    const a = this.acc / this.sim.dt;
    this.sim.racers.forEach((r, i) => {
      const o = this.poses[i];
      o.p.lerpVectors(o.p0, o.p1, a);
      o.q.slerpQuaternions(o.q0, o.q1, a);
      const c = this.crafts[i];
      c.root.position.copy(o.p);
      c.root.quaternion.copy(o.q);
      const thrust = r.car.boosting || r.car.padTime > 0 ? 1 : 0.1 + r.car.spool * 0.4;
      const v = r.car.vel.dot(r.car.fwd);
      const accel = dt > 0 ? Math.max(-90, Math.min(90, (v - this.lastSpeed[i]) / dt)) : 0;
      this.lastSpeed[i] = v;
      this.accel[i] += (accel - this.accel[i]) * Math.min(1, dt * 9);
      c.update(
        {
          steer: r.car.steer,
          thrust,
          height: r.car.height,
          grounded: r.car.grounded,
          accel: this.accel[i],
          slip: r.car.vel.dot(r.car.right),
          speed: r.car.speed,
        },
        dt,
        o.p.distanceTo(this.chase.camera.position),
      );
      this.fx.trail(i, o.p, o.q, thrust === 1, dt);
      // A rival right in front of the lens would hide the road.
      const close = r !== this.me && o.p.distanceToSquared(this.chase.camera.position) < 30;
      c.root.visible = !r.gone && !close;
      const tag = this.tags[i];
      if (tag) {
        tag.position.copy(o.p).addScaledVector(r.car.up, 2.6);
        // Right behind you, a name would hang in front of the lens.
        const away = tag.position.distanceTo(this.chase.camera.position);
        tag.material.opacity = Math.min(1, Math.max(0, (away - 4) / 5));
        tag.visible = !r.gone && away > 4;
      }
      const near = o.p.distanceToSquared(this.chase.camera.position) < 6400;
      if (near && !r.gone) {
        if (thrust === 1 && this.sim.time - (this.burned[i] ?? -9) > 0.8) {
          this.fx.ignite(o.p, o.q, r.car.vel, this.flames[i]);
          if (r === this.me && !this.attract) this.chase.surge();
        }
        if (thrust === 1 && Math.random() < dt * 40) this.fx.embers(o.p, o.q, r.car.vel, this.flames[i]);
        if (r.car.grounded && Math.random() < (dt * (r.car.speed - 25)) / (this.wet ? 1.6 : 4))
          this.fx.wake(o.p, o.q, r.car.vel, r.car.height, this.wet);
      }
      if (thrust === 1) this.burned[i] = this.sim.time;
      if (c.damage > 0.45 && Math.random() < dt * 26 * c.damage) this.fx.smoke(o.p, r.car.vel);
    });
    this.fleet.sync(this.roots);
    const mine = this.poses[this.me.index];
    const car = this.me.car;
    const playing = !this.attract;
    this.chase.update(
      mine.p,
      mine.q,
      car.speed,
      car.boosting || car.padTime > 0,
      playing ? aimX : 0,
      playing ? aimY : 0,
      dt,
      this.accel[this.me.index],
      car.steer,
      // Joining a race that is under way, or a hidden menu run, has no opening to show.
      playing ? this.sim.time : 0,
      playing && !!(this.me.progress.finished || this.rush?.expired),
    );
    this.warp *= Math.exp(-dt * 7);
    this.world.update(this.sim.time, this.chase.camera, mine.p);
    this.world.setActiveGate(this.me.progress.next);
    this.fx.target(playing && !this.me.progress.finished ? car.picked : null, mine.p, car.energy.ready);
    this.fx.update(dt, this.chase.camera, car.speed, settings.comfort);
    this.drawGhost();
    this.audio.engine(car.speed, this.input.throttle, car.boosting, car.grounded, playing);
    this.hearRivals(playing);
    this.audio.intensity = playing ? Math.min(1, car.speed / 80) : 0.1;
    if (this.hud) {
      const t = this.sim.time;
      const n = Math.ceil(-t);
      this.hud.countdown(t < 0 ? (n <= 3 ? String(n) : '') : t < 0.8 ? 'Go' : '');
      if (n !== this.counted && n <= 3 && n >= 0) this.audio.count(n === 0);
      this.counted = n;
      // Nobody can read faster than thirty times a second, and every change makes the browser lay out text.
      const clock = performance.now();
      if (saving() && clock - this.told < 30) return;
      this.told = clock;
      this.hud.update({
        sim: this.sim,
        me: this.me,
        mode: this.choice.mode,
        aimX,
        aimY,
        best: getRecords(this.choice.track).lap,
        beat: this.choice.beat?.lap,
        rushLeft: this.rush?.left,
      });
    }
  }

  /** The nearest rival, panned to where it is, with pitch bent by how fast it closes. */
  private hearRivals(on: boolean) {
    const me = this.me.car;
    let near: Racer | null = null;
    let gap = 70;
    for (const r of this.sim.racers) {
      const d = r === this.me ? Infinity : r.car.pos.distanceTo(me.pos);
      if (d < gap) {
        gap = d;
        near = r;
      }
    }
    if (!near || !on) return this.audio.rival(0, 0, 0, 0);
    rel.subVectors(near.car.pos, me.pos).divideScalar(Math.max(1, gap));
    const closing = -(near.car.vel.dot(rel) - me.vel.dot(rel));
    this.audio.rival((1 - gap / 70) ** 2, rel.dot(me.right), near.car.speed, closing);
  }

  private drawGhost() {
    if (!this.ghostCraft || !this.ghost) return;
    const t = this.sim.time - this.me.progress.lapStart;
    const show =
      settings.ghost && t > 0 && !this.me.progress.finished && sampleGhost(this.ghost, t, this.ghostPose);
    this.ghostCraft.root.visible = show;
    if (!show) return;
    const [x, y, z, qx, qy, qz, qw] = this.ghostPose;
    this.ghostCraft.root.position.set(x, y, z);
    this.ghostCraft.root.quaternion.set(qx, qy, qz, qw);
  }

  private tick(player: VehicleInput) {
    const over = this.me.progress.finished || this.rush?.expired;
    this.input = over ? this.autopilot.think(this.sim, this.me) : player;
    const inputs = this.sim.racers.map((r, i) => this.ai[i]?.think(this.sim, r) ?? this.input);
    this.sim.racers.forEach((r, i) => {
      this.poses[i].p0.copy(r.car.pos);
      this.poses[i].q0.copy(r.car.rot);
    });
    this.sim.step(inputs);
    this.sim.racers.forEach((r, i) => {
      const o = this.poses[i];
      o.p1.copy(r.car.pos);
      o.q1.copy(r.car.rot);
      // A respawn is a cut, not a flight across the map.
      if (o.p0.distanceToSquared(o.p1) > 100) {
        o.p0.copy(o.p1);
        o.q0.copy(o.q1);
        if (r === this.me) this.chase.snap(o.q1);
      }
      this.carEvents(r);
    });
    const p = this.me.progress;
    const wasOver = p.finished || this.rush?.expired;
    if (this.choice.mode === 'trial' && !this.attract && this.sim.time >= 0 && !p.finished)
      this.recorder.sample(this.sim.time - p.lapStart, this.me.car.pos, this.me.car.rot);
    if (!over && this.sim.time > 0) {
      this.tally.metres += this.me.car.speed * this.sim.dt;
      this.tally.top = Math.max(this.tally.top, this.me.car.speed);
    }
    this.raceEvents();
    this.chatter();
    if (this.rush && !wasOver && this.sim.time > 0) {
      this.rush.update(this.sim.dt);
      if (this.rush.expired) this.finish();
    }
    if (this.outcome && this.sim.time > this.endAt) {
      this.onEnd(this.outcome);
      this.outcome = null;
    }
  }

  private carEvents(r: Racer) {
    const pal = palette();
    const mine = r === this.me && !this.attract;
    const car = r.car;
    for (const e of car.events) {
      if (e.type === 'scrape') this.fx.burst(car.pos, car.vel, 4, pal.signal, 5);
      const craft = this.crafts[r.index];
      if (e.type === 'hit') craft.damage = Math.min(1, craft.damage + e.speed * 0.008);
      if (e.type === 'scrape') craft.damage = Math.min(0.5, craft.damage + 0.004);
      if (e.type === 'respawn' || e.type === 'charge') craft.damage = 0;
      if (e.type === 'hit') this.fx.burst(car.pos, car.vel, 16, 0xffffff, 12);
      if (e.type === 'shift' && mine) this.fx.shock(car.pos, car.rot, car.vel);
      if (e.type === 'land' && e.speed > 8) this.fx.slam(car.pos, car.rot, car.vel, e.speed, this.wet);
      if (!mine) continue;
      if (!r.progress.finished && e.type === 'shift') this.tally.shifts++;
      if (!r.progress.finished && e.type === 'respawn') this.tally.falls++;
      switch (e.type) {
        case 'shift':
          this.audio.shift();
          this.warp = 1;
          this.chase.kick(0.3);
          break;
        case 'denied':
          this.audio.denied();
          this.hud?.flash(car.energy.ready ? 'No surface that way' : 'Not enough energy', 0.9);
          break;
        case 'land':
          if (e.speed > 3) this.audio.land(e.speed);
          this.chase.kick(e.speed * 0.02);
          break;
        case 'pad':
          this.audio.pad();
          break;
        case 'charge':
        case 'boostReady':
          this.audio.charge();
          break;
        case 'boostLoading':
          this.audio.denied();
          this.hud?.refuseBoost();
          break;
        case 'hit':
          this.audio.hit(e.speed);
          this.chase.kick(e.speed * 0.03);
          break;
        case 'scrape':
          this.audio.scrape();
          this.chase.kick(0.06);
          break;
        case 'respawn':
          this.audio.respawn();
          this.hud?.flash('Back on track', 1.2);
          break;
      }
    }
    car.events.length = 0;
  }

  private raceEvents() {
    for (const r of this.sim.racers) {
      if (this.net && !r.remote)
        for (const e of r.raceEvents)
          if (e.type === 'finish') this.net.link.send({ t: 'done', i: r.index, time: e.time });
      if (r !== this.me) r.raceEvents.length = 0;
    }
    const p = this.me.progress;
    for (const e of this.me.raceEvents) {
      if (this.attract) continue;
      if (this.rush && !this.rush.expired && (e.type === 'checkpoint' || e.type === 'lap') && !p.finished)
        this.hud?.flash(`+${this.rush.gate(p.next, p.lap).toFixed(1)} s`, 1.3, 'good');
      if (e.type === 'checkpoint' || e.type === 'lap') {
        const { pos, rot, vel } = this.me.car;
        this.fx.gate(pos, rot, vel, e.type === 'lap' ? 0xffffff : palette().track);
      }
      if (e.type === 'checkpoint') this.audio.checkpoint();
      else if (e.type === 'lap') {
        this.audio.lap();
        const best = submit(this.choice.track, 'lap', e.lapTime);
        const { beat } = this.choice;
        if (beat && e.lapTime < beat.lap && !this.beaten) {
          this.beaten = true;
          this.hud?.flash(`You beat ${beat.by} by ${(beat.lap - e.lapTime).toFixed(3)} s`, 3, 'good');
          this.fx.confetti(this.me.car.pos, this.me.car.vel, this.me.car.up);
        } else if (!this.rush)
          this.hud?.flash(`${formatTime(e.lapTime)}${best ? '  New best lap' : ''}`, 2.4, best ? 'good' : '');
        this.live.textContent = `Lap ${e.lap}, ${formatTime(e.lapTime)}`;
        if (this.choice.mode === 'trial') {
          const lap = this.recorder.finish(e.lapTime, this.me.car.cfg.id);
          if (e.lapTime < (this.ghost?.time ?? Infinity)) {
            this.ghost = lap;
            saveGhost(this.choice.track, lap);
            if (!this.ghostCraft) {
              this.ghostCraft = new Craft(this.me.car.cfg);
              this.scene.add(this.ghostCraft.root);
            }
          }
          this.recorder.reset();
        }
      } else if (e.type === 'finish') {
        this.audio.finish();
        this.fx.confetti(this.me.car.pos, this.me.car.vel, this.me.car.up);
        this.finish();
      }
    }
    this.me.raceEvents.length = 0;
  }

  private beaten = false;
  private finish() {
    const { mode, track, beat } = this.choice;
    const p = this.me.progress;
    const bestLap = p.lapTimes.length ? Math.min(...p.lapTimes) : undefined;
    const run: StageRun = {
      finished: p.finished,
      place: this.sim.order().indexOf(this.me) + 1,
      falls: this.tally.falls,
      bestLap,
      length: this.track.length,
      top: this.tally.top,
    };
    const dare = beat
      ? [
          this.beaten
            ? `You beat ${beat.by}'s lap of ${formatTime(beat.lap)}.`
            : `${beat.by}'s lap of ${formatTime(beat.lap)} still stands.`,
        ]
      : [];
    this.endAt = this.sim.time + 1.8;
    const laps = (): ResultRow[] =>
      p.lapTimes.map((t, i) => ({
        place: `Lap ${i + 1}`,
        name: t === Math.min(...p.lapTimes) ? 'fastest' : '',
        time: formatTime(t),
        me: false,
      }));
    if (mode === 'race') {
      this.outcome = {
        run,
        order: () => this.sim.order().map((r) => r.name),
        title: () => {
          const place = this.sim.order().indexOf(this.me);
          return place ? `You finished ${['1st', '2nd', '3rd', '4th', '5th', '6th'][place]}` : 'You won';
        },
        lines: [
          ...dare,
          `Fastest lap ${formatTime(Math.min(...p.lapTimes))}. ${goal(track, getRecords(track).lap)}.`,
        ],
        rows: () =>
          this.sim.order().map((r, i) => ({
            place: String(i + 1),
            name: this.net?.start.grid[r.index].owner === 0 ? `${r.name} (computer)` : r.name,
            time: r.progress.finished ? formatTime(r.progress.finishTime) : r.gone ? 'left' : 'racing',
            me: r === this.me,
          })),
      };
    } else if (mode === 'rush' && !p.finished) {
      this.hud?.flash('Out of time', 2);
      this.outcome = {
        run,
        title: () => 'Out of time',
        lines: [`You reached lap ${p.lap + 1} of ${p.laps}.`],
        rows: laps,
      };
    } else {
      const kind = mode === 'rush' ? 'rush' : 'race';
      // Records are for the usual three laps.
      const usual = p.laps === RACE.laps;
      const best = usual && submit(track, kind, p.finishTime);
      const record = getRecords(track)[kind] ?? p.finishTime;
      this.outcome = {
        run,
        title: () => formatTime(p.finishTime),
        lines: [
          ...dare,
          ...(mode === 'trial' ? [`${goal(track, getRecords(track).lap)}.`] : []),
          ...(best
            ? ['A new record for this track.']
            : usual
              ? [`${(p.finishTime - record).toFixed(3)} s off your record of ${formatTime(record)}.`]
              : []),
        ],
        rows: laps,
      };
    }
  }

  dispose() {
    for (const t of Object.values(this.tags)) {
      t.material.map?.dispose();
      t.material.dispose();
    }
    if (this.net) {
      const { link } = this.net;
      link.onState = link.onDone = link.onGone = link.onSwap = link.onSay = () => {};
    }
    this.crafts.forEach((c) => c.dispose());
    this.fleet.dispose();
    this.ghostCraft?.dispose();
    this.fx.dispose();
    this.world.leave();
    this.sim.dispose();
  }
}
