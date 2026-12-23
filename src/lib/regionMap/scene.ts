import { geoCentroid, geoContains, geoDistance, geoOrthographic, geoPath } from 'd3-geo';
import { feature } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import world from 'world-atlas/countries-110m.json';
import turtleUrl from '../../assets/strafe-turtle.png';
import { planRoute, type Point, type Route } from './route';

/**
 * The map in Settings -> Region: a globe with the instance's regions on it and the Strafe
 * turtle at the one in use. Moving to another region sends the turtle there, over land on
 * foot and across water swimming. Draws only while something moves.
 */
export interface MapRegion {
  id: string;
  name: string;
  lat: number;
  lon: number;
}

// The map is an illustration with its own colours in every theme, like the app's own art.
const C = { space: '#121316', ocean: '#1a2433', land: '#3a5745', here: '#92c4a0', label: '#f0f1f3', ink: '#10251a', ripple: '#8db7e6' };
const TAU = Math.PI * 2;
const SWIM_MS = 4600;
const LAND_MS = 1700;

const topology = world as unknown as Topology<{ countries: GeometryCollection; land: GeometryCollection }>;
const countries = feature(topology, topology.objects.countries).features;
const land = feature(topology, topology.objects.land);

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const part = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
/** Sets off and arrives gently, at an even pace between. */
const pace = (x: number) => (x < 0.12 ? (x * x) / 0.24 / 0.88 : x > 0.88 ? 1 - ((1 - x) * (1 - x)) / 0.24 / 0.88 : (x - 0.06) / 0.88);

interface Camera {
  lon: number;
  lat: number;
  scale: number;
}

export class RegionScene {
  private ctx: CanvasRenderingContext2D;
  private turtle = new Image();
  private width = 0;
  private height = 0;
  private regions: MapRegion[] = [];
  /** Region the turtle is at, or heading for. */
  private at: string | null = null;
  private trip: { route: Route; from: string | null; start: number; startedAtU: number; back: boolean } | null = null;
  private u = 0;
  private landedAt = -Infinity;
  private raf = 0;
  private facingLeft = false;
  /** How far the camera has pulled in on the turtle, 0 to 1. */
  private near = 0;
  private lastFrame = 0;

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    this.turtle.onload = () => this.draw();
    this.turtle.src = turtleUrl;
    // The labels are drawn, so they need the app's font to have arrived first.
    void document.fonts?.load('600 13px Outfit').then(() => this.draw());
  }

  resize(width: number, height: number): void {
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    this.width = width;
    this.height = height;
    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.draw();
  }

  setRegions(regions: MapRegion[]): void {
    this.regions = regions;
    this.draw();
  }

  /** Put the turtle at a region, travelling there when `animate` and there is somewhere to
   * come from. Called with the region it just left, it turns round where it is. */
  goTo(id: string | null, animate: boolean): void {
    if (id === this.at) return;
    const from = this.find(this.at);
    const to = this.find(id);
    if (!animate || !from || !to) {
      this.trip = null;
      this.at = id;
      this.draw();
      return;
    }
    const now = performance.now();
    if (this.trip && this.trip.from === id) {
      this.trip = { ...this.trip, from: this.at, start: now, startedAtU: this.u, back: !this.trip.back };
    } else {
      this.u = 0;
      this.trip = {
        route: planRoute([from.lon, from.lat], [to.lon, to.lat], land),
        from: this.at,
        start: now,
        startedAtU: 0,
        back: false,
      };
    }
    this.at = id;
    this.run();
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    this.turtle.onload = null;
  }

  private find(id: string | null): MapRegion | undefined {
    return id === null ? undefined : this.regions.find((r) => r.id === id);
  }

  private run(): void {
    cancelAnimationFrame(this.raf);
    this.lastFrame = performance.now();
    const step = (now: number) => {
      this.advance(now);
      const close = this.trip || now - this.landedAt < 800 ? 1 : 0;
      this.near += (close - this.near) * (1 - Math.exp(-(now - this.lastFrame) / 380));
      this.lastFrame = now;
      const moving = !!this.trip || now - this.landedAt < LAND_MS || this.near > 0.004;
      if (!moving) this.near = 0;
      this.draw(now);
      if (moving) this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
  }

  private advance(now: number): void {
    const trip = this.trip;
    if (!trip) return;
    const end = trip.back ? 0 : 1;
    const distance = Math.abs(end - trip.startedAtU);
    const t = distance ? clamp((now - trip.start) / (SWIM_MS * Math.max(0.25, distance))) : 1;
    this.u = lerp(trip.startedAtU, end, pace(t));
    if (t >= 1) {
      this.trip = null;
      this.landedAt = now;
    }
  }

  /** All the regions in view, centred a little low so the turtle has room above the northernmost. */
  private restingCamera(): Camera {
    const pts = this.regions.map((r): Point => [r.lon, r.lat]);
    if (!pts.length) return { lon: 0, lat: 20, scale: this.height };
    const [lon, lat] = pts.length === 1 ? pts[0]! : geoCentroid({ type: 'MultiPoint', coordinates: pts });
    const reach = Math.max(0.25, ...pts.map((p) => geoDistance(p, [lon, lat])));
    const scale = Math.min((this.width * 0.36) / Math.sin(Math.min(Math.PI / 2, reach)), this.width * 1.5);
    return { lon, lat: lat - 2, scale };
  }

  /** The resting view, pulled in on the turtle while it travels and lands. */
  private camera(turtle: Point | null): Camera {
    const rest = this.restingCamera();
    if (!turtle || !this.near) return rest;
    const dLon = ((turtle[0] - rest.lon + 540) % 360) - 180;
    return {
      lon: rest.lon + dLon * this.near,
      lat: lerp(rest.lat, turtle[1] - 3, this.near),
      scale: rest.scale * lerp(1, 1.75, this.near),
    };
  }

  private draw(now = performance.now()): void {
    const { ctx, width: w, height: h } = this;
    if (!w || !h) return;
    const here = this.find(this.at);
    const turtleAt = this.trip ? this.trip.route.at(this.u) : here ? ([here.lon, here.lat] as Point) : null;
    const cam = this.camera(turtleAt);
    const projection = geoOrthographic()
      .rotate([-cam.lon, -cam.lat])
      .scale(cam.scale)
      .translate([w / 2, h / 2])
      .clipAngle(90)
      .precision(0.4);
    const path = geoPath(projection, ctx);

    ctx.fillStyle = C.space;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = C.ocean;
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, cam.scale, 0, TAU);
    ctx.fill();

    const arrived = !this.trip;
    const lit = arrived && here ? countries.find((c) => geoContains(c, [here.lon, here.lat])) : undefined;
    ctx.lineWidth = 0.8;
    ctx.strokeStyle = C.ocean;
    for (const c of countries) {
      ctx.beginPath();
      path(c);
      ctx.fillStyle = c === lit ? C.here : C.land;
      ctx.fill();
      ctx.stroke();
    }

    if (this.trip) this.drawTrail(projection, this.trip);

    const shown = (p: Point) => geoDistance(p, [cam.lon, cam.lat]) < Math.PI / 2;
    const place = (p: Point) => (shown(p) ? projection(p) : null);
    for (const r of this.regions) {
      const p = place([r.lon, r.lat]);
      if (!p) continue;
      const current = r === here && arrived;
      if (!current) {
        ctx.beginPath();
        ctx.arc(p[0], p[1], 5.5, 0, TAU);
        ctx.fillStyle = C.label;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = C.space;
        ctx.stroke();
      }
      this.label(r.name, p[0], p[1] + 24, current ? C.here : C.label);
    }

    const p = turtleAt && place(turtleAt);
    if (p) this.drawTurtle(p, now, arrived);
  }

  private drawTrail(projection: ReturnType<typeof geoOrthographic>, trip: { route: Route; back: boolean }): void {
    const { ctx } = this;
    ctx.save();
    ctx.beginPath();
    const from = trip.back ? 1 : 0;
    for (let i = 0; i <= 80; i++) {
      const p = projection(trip.route.at(lerp(from, this.u, i / 80)));
      if (!p) continue;
      if (i) ctx.lineTo(p[0], p[1]);
      else ctx.moveTo(p[0], p[1]);
    }
    ctx.setLineDash([0.5, 8]);
    ctx.lineCap = 'round';
    ctx.lineWidth = 2.6;
    ctx.globalAlpha = 0.75;
    ctx.strokeStyle = C.label;
    ctx.stroke();
    ctx.restore();
  }

  private drawTurtle([x, y]: [number, number], now: number, arrived: boolean): void {
    const { ctx } = this;
    const size = Math.min(84, Math.max(60, this.width * 0.12));
    const t = now / 1000;
    const sea = this.trip ? this.trip.route.sea(this.u) : 0;
    const landing = now - this.landedAt;

    if (this.trip) {
      const { route, back } = this.trip;
      const ahead = route.at(this.u + (back ? -0.02 : 0.02));
      const [lon] = route.at(this.u);
      const heading = ((ahead[0] - lon + 540) % 360) - 180;
      if (Math.abs(heading) > 0.01) this.facingLeft = heading < 0;
    }

    if (sea > 0.05) {
      for (let k = 0; k < 3; k++) {
        const v = (t * 0.9 + k / 3) % 1;
        ctx.save();
        ctx.globalAlpha = 0.6 * sea * (1 - v);
        ctx.strokeStyle = C.ripple;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.ellipse(x + (this.facingLeft ? 1 : -1) * 9 * v, y - size * 0.1, size * (0.36 + v * 0.38), size * (0.085 + v * 0.1), 0, 0, TAU);
        ctx.stroke();
        ctx.restore();
      }
    }
    if (arrived && landing < LAND_MS) {
      for (let k = 0; k < 3; k++) {
        const v = part(landing, 380 + k * 130, 1250 + k * 130);
        if (v <= 0 || v >= 1) continue;
        ctx.save();
        ctx.globalAlpha = (1 - v) * 0.85;
        ctx.strokeStyle = C.here;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(x, y - 4, size * (0.35 + (1 - (1 - v) ** 3) * 1.3), 0, TAU);
        ctx.stroke();
        ctx.restore();
      }
    }

    const walking = this.trip ? (1 - sea) * Math.abs(Math.sin(t * 9)) * size * 0.08 : 0;
    const jump = arrived ? Math.sin(Math.PI * part(landing, 0, 430)) * size * 0.42 : 0;
    const squash = arrived ? Math.sin(Math.PI * part(landing, 420, 600)) * 0.12 : 0;
    ctx.save();
    ctx.translate(x, y - 4 - walking - jump + sea * (Math.sin(t * 4.2 + 1) * 2 + size * 0.06));
    if (sea > 0) {
      // Below the waterline.
      ctx.beginPath();
      ctx.rect(-size, -size * 1.5, size * 2, size * 1.5 - size * 0.14 * sea);
      ctx.clip();
    }
    ctx.rotate(sea * Math.sin(t * 4.2) * 0.09);
    ctx.scale((this.facingLeft ? 1 : -1) * (1 + squash), 1 - squash);
    ctx.imageSmoothingQuality = 'high';
    // The feet are three quarters of the way down the picture.
    if (this.turtle.complete) ctx.drawImage(this.turtle, -size / 2, -size * 0.74, size, size);
    ctx.restore();
  }

  private label(text: string, x: number, y: number, fill: string): void {
    const { ctx } = this;
    ctx.save();
    ctx.font = '600 13px Outfit, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const w = ctx.measureText(text).width + 18;
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.roundRect(x - w / 2, y - 11, w, 22, 11);
    ctx.fill();
    ctx.fillStyle = C.ink;
    ctx.fillText(text, x, y + 0.5);
    ctx.restore();
  }
}
