import { GRAVITY, HANDLING } from '@gz/config';
import { formatTime, loopDelta, ordinal } from '@gz/game-core';
import type { RaceSim, Racer } from '@gz/physics';
import { makeProjection, sampleMain, type Track } from '@gz/tracks';
import { device } from '../device';
import { settings, keyName } from '../settings';
import { el, svg } from './dom';

export interface HudState {
  sim: RaceSim;
  me: Racer;
  mode: string;
  aimX: number;
  aimY: number;
  best?: number;
  /** A lap somebody dared the player to beat. */
  beat?: number;
  rushLeft?: number;
}

const R = 58;
const polar = (a: number, r: number) => [Math.cos(a) * r, -Math.sin(a) * r];
function arc(a0: number, a1: number, r: number) {
  const [x0, y0] = polar(a0, r);
  const [x1, y1] = polar(a1, r);
  return `M${x0} ${y0}A${r} ${r} 0 ${Math.abs(a1 - a0) > Math.PI ? 1 : 0} 0 ${x1} ${y1}`;
}

/** Writes to the DOM only when a value actually changes. */
class Text {
  private last = '';
  constructor(readonly node: HTMLElement) {}
  set(v: string) {
    if (v !== this.last) this.node.textContent = this.last = v;
  }
}

const ahead = makeProjection().frame;

/** Plays a short movement on a node. Skipped for players who asked for a calmer picture. */
function play(node: HTMLElement, frames: Keyframe[], duration: number) {
  if (!settings.comfort) node.animate(frames, { duration, easing: 'cubic-bezier(.16,1,.3,1)' });
}

export class Hud {
  private t: Record<
    | 'speed'
    | 'lap'
    | 'time'
    | 'split'
    | 'pos'
    | 'posTotal'
    | 'gap'
    | 'call'
    | 'sub'
    | 'big'
    | 'level'
    | 'flash',
    Text
  >;
  private feed = el('div', { class: 'feed' });
  private boost: HTMLElement;
  private cells: SVGElement[] = [];
  private bars: SVGElement[] = [];
  private arrow: SVGElement;
  private aim: SVGElement;
  private dial: SVGElement;
  private map: HTMLCanvasElement;
  private mapPts: [number, number][] = [];
  private callBox: HTMLElement;
  private flashUntil = 0;
  private place = 0;
  private lit = -1;
  private wasHot = false;
  private boostBox: HTMLElement;
  private boostText: Text;
  private mapped = 0;
  private course = el('canvas', { width: 220, height: 220 });

  constructor(
    root: HTMLElement,
    private track: Track,
    mode: string,
  ) {
    const mk = (c: string) => el('div', { class: c });
    const T = (c: string) => new Text(mk(c));
    this.t = {
      speed: T('speed'),
      lap: T('lap'),
      time: T('time'),
      split: T('split'),
      pos: T('pos'),
      posTotal: T('pos-total'),
      gap: T('gap'),
      call: T('call-main'),
      sub: T('call-sub'),
      big: T('big'),
      level: T('level'),
      flash: T('flash'),
    };
    // Gravity dial: the craft seen from behind, with the pull and every reachable surface round it.
    const cellCount = 20;
    for (let i = 0; i < cellCount; i++) {
      const a = Math.PI * (1.25 - (1.5 * i) / cellCount);
      const b = a - (Math.PI * 1.5) / cellCount + 0.025;
      this.cells.push(svg('path', { d: arc(b, a, R + 11), class: 'cell' }));
    }
    for (let i = 0; i < 4; i++) this.bars.push(svg('path', { d: arc(-0.42, 0.42, R - 3), class: 'surf' }));
    this.arrow = svg('g', { class: 'pull' }, svg('path', { d: 'M12 0H40M33 -6L41 0L33 6' }));
    this.aim = svg('circle', { r: 4, class: 'aim' });
    this.dial = svg(
      'svg',
      { viewBox: '-76 -76 152 152', class: 'dial', 'aria-hidden': 'true' },
      svg('circle', { r: R + 3, class: 'face' }),
      ...this.cells,
      ...this.bars,
      this.arrow,
      svg('path', { d: 'M-17 2L-7 -3L0 -6L7 -3L17 2L9 5H-9Z', class: 'me' }),
      this.aim,
    );
    this.boost = mk('boost-fill');
    this.boostBox = el('div', { class: 'boost' }, this.boost);
    this.boostText = new Text(el('small'));
    this.map = el('canvas', { class: 'map', width: 220, height: 220 });
    this.callBox = el('div', { class: 'call' }, this.t.call.node, this.t.sub.node);
    root.replaceChildren(
      el('div', { class: 'tl' }, this.t.time.node, this.t.lap.node, this.t.split.node),
      el(
        'div',
        { class: 'tr' },
        mode === 'race' ? this.t.pos.node : null,
        mode === 'race' ? this.t.posTotal.node : null,
        mode === 'race' ? this.t.gap.node : null,
      ),
      this.callBox,
      this.t.big.node,
      this.t.flash.node,
      this.feed,
      mode === 'race'
        ? el(
            'button',
            { class: 'say', 'aria-label': 'Tease the others', onclick: () => this.onSay() },
            'Taunt',
          )
        : '',
      this.map,
      el('div', { class: 'grav' }, this.dial as unknown as HTMLElement, this.t.level.node),
      el(
        'div',
        { class: 'br' },
        el('div', { class: 'spd' }, this.t.speed.node, el('span', {}, 'km/h')),
        this.boostBox,
        this.boostText.node,
      ),
    );
    root.style.setProperty('--hud', String(settings.hudScale));
    this.prepareMap();
  }

  private prepareMap() {
    const m = this.track.main;
    const xs = m.map((p) => p.p.x);
    const zs = m.map((p) => p.p.z);
    const x0 = Math.min(...xs),
      x1 = Math.max(...xs),
      z0 = Math.min(...zs),
      z1 = Math.max(...zs);
    const k = 196 / Math.max(x1 - x0, z1 - z0);
    const ox = 110 - ((x0 + x1) / 2) * k;
    const oz = 110 - ((z0 + z1) / 2) * k;
    this.toMap = (x, z) => [x * k + ox, z * k + oz];
    this.mapPts = m.map((p) => this.toMap(p.p.x, p.p.z));
    // The course never changes, so draw it once and only move the dots.
    const g = this.course.getContext('2d')!;
    g.lineJoin = 'round';
    for (const [w, style] of [
      [7, 'rgba(6,9,14,.75)'],
      [3, '#8fa3b3'],
    ] as const) {
      g.lineWidth = w;
      g.strokeStyle = style;
      g.beginPath();
      this.mapPts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.closePath();
      g.stroke();
    }
    g.strokeStyle = settings.colorblind ? '#ffe14d' : '#ffb340';
    for (const n of this.track.shifts) {
      g.beginPath();
      let started = false;
      this.track.main.forEach((p, i) => {
        if (p.s < n.from || p.s > n.to) return;
        const [x, y] = this.mapPts[i];
        if (started) g.lineTo(x, y);
        else g.moveTo(x, y);
        started = true;
      });
      g.stroke();
    }
  }
  private toMap: (x: number, z: number) => [number, number] = () => [0, 0];

  private drawMap(s: HudState) {
    const g = this.map.getContext('2d')!;
    g.clearRect(0, 0, 220, 220);
    g.drawImage(this.course, 0, 0);
    for (const r of [...s.sim.racers].reverse()) {
      const [x, y] = this.toMap(r.car.pos.x, r.car.pos.z);
      g.fillStyle = r === s.me ? '#fff' : '#' + r.car.cfg.color.toString(16).padStart(6, '0');
      g.beginPath();
      g.arc(x, y, r === s.me ? 6 : 4, 0, 7);
      g.fill();
    }
  }

  flash(text: string, seconds = 1.6, tone = '') {
    this.t.flash.set(text);
    this.t.flash.node.dataset.tone = tone;
    this.t.flash.node.classList.add('on');
    play(
      this.t.flash.node,
      [{ opacity: 0, transform: 'translateY(.5em)', letterSpacing: '.12em' }, { opacity: 1 }],
      320,
    );
    this.flashUntil = performance.now() + seconds * 1000;
  }

  /** The boost was asked for before it had loaded. */
  refuseBoost() {
    play(
      this.boostBox,
      [0, -5, 5, -3, 0].map((x) => ({ transform: `translateX(${x}px)` })),
      260,
    );
  }

  /** Something a driver said. Three lines at most, each for a few seconds. */
  said(name: string, text: string, colour: number) {
    const row = el(
      'p',
      { style: `--c:#${colour.toString(16).padStart(6, '0')}` },
      el('b', {}, name),
      ` ${text}`,
    );
    this.feed.append(row);
    while (this.feed.children.length > 3) this.feed.firstChild!.remove();
    setTimeout(() => row.remove(), 4200);
  }

  update(s: HudState) {
    const { sim, me } = s;
    const car = me.car;
    const t = this.t;
    t.speed.set(String(Math.round(car.speed * 3.6)));
    this.boost.style.transform = `scaleX(${car.boostTank.toFixed(3)})`;
    if (car.boosting !== this.wasHot) {
      this.wasHot = car.boosting;
      this.boost.classList.toggle('hot', car.boosting);
      if (car.boosting) play(t.speed.node, [{ color: '#fff3c4', textShadow: '0 0 .35em #ffb340' }, {}], 700);
    }
    const ready = car.boostTank >= 1;
    this.boostBox.classList.toggle('ready', ready);
    const wait = (1 - car.boostTank) / HANDLING.boostRecharge;
    this.boostText.set(
      car.boosting
        ? 'Boosting'
        : ready
          ? device.touch
            ? 'Boost ready'
            : `Boost ready: ${keyName(settings.keys.boost)}`
          : `Boost in ${Math.ceil(wait)} s`,
    );

    const laps = me.progress.laps;
    const time = Math.max(0, me.progress.finished ? me.progress.finishTime : sim.time);
    if (s.rushLeft !== undefined) {
      t.time.set(s.rushLeft.toFixed(1));
      t.time.node.classList.toggle('low', s.rushLeft < 5);
    } else
      t.time.set(formatTime(s.mode === 'practice' ? Math.max(0, sim.time - me.progress.lapStart) : time));
    t.lap.set(
      laps > 0 ? `Lap ${Math.min(laps, me.progress.lap + 1)} of ${laps}` : `Lap ${me.progress.lap + 1}`,
    );
    const last = me.progress.lapTimes.at(-1);
    t.split.set(
      `${last ? `Last ${formatTime(last)}   ` : ''}${s.beat ? `Beat ${formatTime(s.beat)}` : s.best ? `Best ${formatTime(s.best)}` : ''}`,
    );
    if (s.mode === 'race') {
      const place = sim.order().indexOf(me) + 1;
      if (place !== this.place) {
        // Comes up from below when a place is won and down from above when one is lost.
        if (this.place && sim.time > 1)
          play(
            t.pos.node,
            [
              {
                transform: `translateY(${place < this.place ? 0.45 : -0.45}em)`,
                color: place < this.place ? 'var(--good)' : 'var(--red)',
              },
              {},
            ],
            600,
          );
        this.place = place;
      }
      t.pos.set(ordinal(place));
      t.posTotal.set(`of ${sim.racers.length}`);
      t.gap.set(this.gap(s));
    }

    const lit = Math.ceil(car.energy.fraction * this.cells.length);
    const cost = GRAVITY.shiftEnergyCost / GRAVITY.energyCapacity;
    if (lit !== this.lit) this.cells.forEach((c, i) => c.classList.toggle('on', i < lit));
    this.lit = lit;
    this.dial.classList.toggle('dry', !car.energy.infinite && car.energy.fraction < cost);
    const dx = -car.gravityUp.dot(car.right);
    const dy = -car.gravityUp.dot(car.up);
    const size = car.level === 'high' ? 1.25 : car.level === 'low' ? 0.7 : 1;
    this.arrow.setAttribute(
      'transform',
      `rotate(${((-Math.atan2(dy, dx) * 180) / Math.PI).toFixed(1)}) scale(${size})`,
    );
    this.bars.forEach((b, i) => {
      const g = car.targets[i];
      b.style.display = g ? '' : 'none';
      if (!g) return;
      b.setAttribute('transform', `rotate(${((-Math.atan2(g.dirY, g.dirX) * 180) / Math.PI).toFixed(0)})`);
      b.classList.toggle('pick', g === car.picked);
    });
    this.aim.setAttribute('cx', (s.aimX * 44).toFixed(1));
    this.aim.setAttribute('cy', (-s.aimY * 44).toFixed(1));
    t.level.set(
      car.shifting
        ? 'Shifting'
        : !car.grounded
          ? 'Airborne'
          : car.draft > 0.3
            ? 'Slipstream'
            : car.level === 'low'
              ? 'Low G'
              : car.level === 'high'
                ? 'High G'
                : 'Normal G',
    );

    this.callout(s);
    if (this.flashUntil && performance.now() > this.flashUntil) {
      t.flash.node.classList.remove('on');
      this.flashUntil = 0;
    }
    // Fifteen times a second is plenty for dots this small, whatever the frame rate.
    const now = performance.now();
    if (now - this.mapped > 62) {
      this.mapped = now;
      this.drawMap(s);
    }
  }

  /** Seconds to the craft in front, or the lead over second place. */
  private gap({ sim, me }: HudState) {
    if (sim.time < 3 || me.progress.finished) return '';
    const order = sim.order();
    const at = order.indexOf(me);
    const other = order[at ? at - 1 : 1];
    if (!other || other.gone || other.progress.finished) return '';
    const behind = at ? me : other;
    const metres = Math.abs(other.progress.distance - me.progress.distance);
    const time = (metres / Math.max(25, behind.car.speed)).toFixed(1);
    return at ? `${other.name} +${time} s` : `Leading by ${time} s`;
  }

  private callout({ sim, me }: HudState) {
    const car = me.car;
    const L = this.track.length;
    let main = '';
    let sub = '';
    let now = false;
    if (sim.time > 0 && !me.progress.finished && car.hold <= 0) {
      if (me.progress.missed) {
        main = 'Missed checkpoint';
        sub = `${device.touch ? 'Tap ↺' : `Press ${keyName(settings.keys.respawn)}`} to go back to the last one`;
        now = true;
      }
      // Backing away from a wall is normal, so only speak up when it goes on.
      if (car.grounded && car.speed > 9) {
        sampleMain(this.track, car.s, ahead);
        if (car.vel.dot(ahead.f) > -6) this.wrong = sim.time;
      } else this.wrong = sim.time;
      if (!main && sim.time - this.wrong > 1.2) {
        main = 'Wrong way';
        sub = 'Turn around';
        now = true;
      }
      for (const n of main ? [] : this.track.shifts) {
        if (n.fromSurface !== car.surface) continue;
        const d = loopDelta(car.s, n.from, L);
        if (d > 170 || car.s > n.to) continue;
        now = d <= 0;
        const [name, key] =
          n.kind === 'left'
            ? (['left wall', 'shiftLeft'] as const)
            : n.kind === 'right'
              ? (['right wall', 'shiftRight'] as const)
              : (['ceiling', 'shiftUp'] as const);
        const glyph = n.kind === 'left' ? '←' : n.kind === 'right' ? '→' : '↑';
        main = `${glyph} ${name[0].toUpperCase()}${name.slice(1)}`;
        sub = now
          ? device.touch
            ? `Shift now: tap ${glyph}`
            : `Shift now: aim and ${keyName(settings.keys.shift).toLowerCase()}, or ${keyName(settings.keys[key])}`
          : `in ${Math.round(d / 10) * 10} m`;
      }
      for (const g of main ? [] : this.track.gaps) {
        const d = loopDelta(car.s, g.from, L);
        if (d < 0 || d > 130 || !car.grounded) continue;
        main = 'Gap ahead';
        sub = device.touch
          ? 'Tap Low G to float further'
          : `Hold ${keyName(settings.keys.low)} to float further`;
      }
    }
    this.callBox.classList.toggle('on', !!main);
    this.callBox.classList.toggle('now', now);
    if (main) {
      this.t.call.set(main);
      this.t.sub.set(sub);
    }
  }

  onSay: () => void = () => {};
  private wrong = 0;
  private count = '';
  /** Names the place while the lights count down. */
  introduce(name: string, about: string) {
    const card = el('div', { class: 'intro' }, el('b', {}, name), el('span', {}, about));
    this.t.big.node.before(card);
    setTimeout(() => card.remove(), 3400);
  }
  countdown(text: string) {
    if (text === this.count) return;
    this.count = text;
    this.t.big.set(text);
    if (text)
      play(
        this.t.big.node,
        [
          { opacity: 0, transform: 'scale(1.7)' },
          { opacity: 1, transform: 'scale(1)', offset: 0.45 },
          { transform: text === 'Go' ? 'scale(1.12)' : 'scale(.97)' },
        ],
        800,
      );
  }
}
