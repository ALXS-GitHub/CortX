//! What moves: the rabbit and the effects, with no Windows in it (tested on
//! every platform). Positions are physical pixels of the virtual screen, `k`
//! is the scale of the monitor under the pointer.

use crate::config::Config;
use std::collections::VecDeque;
use std::f32::consts::{PI, TAU};

/// The ribbon's length and the reach of a particle stay under half the side
/// of the effects' surface (`FX_SIDE`), which follows the pointer.
pub const RIBBON_LENGTH: f32 = 380.0;

#[derive(Clone, Copy, Debug, Default)]
pub struct Input {
    pub x: f32,
    pub y: f32,
    pub down: bool,
    pub clicked: bool,
    pub now: f32,
    pub dt: f32,
    pub k: f32,
}

/// The rabbit's shape for one frame (the uniforms of `bunny.hlsl`).
#[derive(Clone, Copy, Debug)]
pub struct Pose {
    pub yaw: f32,
    pub roll: f32,
    pub blink: f32,
    pub sleep: f32,
    pub happy: f32,
    pub step: f32,
    pub head_yaw: f32,
    pub head_pitch: f32,
    pub squash: [f32; 2],
    pub ear_l: [f32; 3],
    pub ear_r: [f32; 3],
    /// Height above the ground, in pixels at scale 1.
    pub lift: f32,
}

impl Default for Pose {
    fn default() -> Self {
        Self {
            yaw: 0.0,
            roll: 0.0,
            blink: 0.0,
            sleep: 0.0,
            happy: 0.0,
            step: 0.0,
            head_yaw: 0.0,
            head_pitch: 0.0,
            squash: [1.0, 1.0],
            ear_l: [0.0; 3],
            ear_r: [0.0; 3],
            lift: 0.0,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Kind {
    Star = 2,
    Ring = 1,
    Heart = 3,
    Zed = 4,
}

#[derive(Clone, Copy, Debug)]
pub struct Particle {
    pub kind: Kind,
    pub x: f32,
    pub y: f32,
    vx: f32,
    vy: f32,
    life: f32,
    span: f32,
    pub reach: f32,
}

impl Particle {
    /// 1 when born, 0 when gone.
    pub fn left(&self) -> f32 {
        self.life / self.span
    }
}

/// The pointer's rubber tail: how far it is stretched, and towards where.
#[derive(Clone, Copy, Debug, Default)]
pub struct Stretch {
    pub angle: f32,
    pub amount: f32,
}

pub struct Sim {
    pub x: f32,
    pub y: f32,
    vx: f32,
    vy: f32,
    yaw: f32,
    phase: f32,
    going: bool,
    pub idle: f32,
    pub sleep: f32,
    ear: [f32; 2],
    ear_v: [f32; 2],
    jump: f32,
    stroke: f32,
    next_mote: f32,
    blink: f32,
    head: [f32; 2],
    last: Option<(f32, f32)>,
    pub pose: Pose,
    pub particles: Vec<Particle>,
    /// Oldest first.
    pub ribbon: VecDeque<(f32, f32)>,
    pub stretch: Stretch,
    seed: u32,
}

fn smooth(x: f32) -> f32 {
    let x = x.clamp(0.0, 1.0);
    x * x * (3.0 - 2.0 * x)
}

/// The shortest way from one angle to another.
fn turn(from: f32, to: f32) -> f32 {
    (to - from + PI).rem_euclid(TAU) - PI
}

impl Sim {
    pub fn new(x: f32, y: f32) -> Self {
        Self {
            x: x + 60.0,
            y: y + 60.0,
            vx: 0.0,
            vy: 0.0,
            yaw: 0.0,
            phase: 0.0,
            going: false,
            idle: 0.0,
            sleep: 0.0,
            ear: [0.0; 2],
            ear_v: [0.0; 2],
            jump: 9.0,
            stroke: 0.0,
            next_mote: 0.0,
            blink: 2.0,
            head: [0.0; 2],
            last: None,
            pose: Pose::default(),
            particles: Vec::new(),
            ribbon: VecDeque::new(),
            stretch: Stretch::default(),
            seed: 0x9e37_79b9,
        }
    }

    fn random(&mut self) -> f32 {
        self.seed ^= self.seed << 13;
        self.seed ^= self.seed >> 17;
        self.seed ^= self.seed << 5;
        (self.seed >> 8) as f32 / 16_777_216.0
    }

    #[allow(clippy::too_many_arguments)]
    fn emit(&mut self, kind: Kind, x: f32, y: f32, vx: f32, vy: f32, span: f32, reach: f32) {
        if self.particles.len() < 240 {
            self.particles.push(Particle { kind, x, y, vx, vy, life: span, span, reach });
        }
    }

    pub fn step(&mut self, i: &Input, c: &Config) {
        let dt = i.dt.clamp(0.0005, 0.05);
        let (px, py) = self.last.unwrap_or((i.x, i.y));
        let (mvx, mvy) = ((i.x - px) / dt, (i.y - py) / dt);
        // A jump (a remote session, a game letting the pointer go) is not a move.
        let teleport = (i.x - px).hypot(i.y - py) > 1500.0 * i.k;
        self.last = Some((i.x, i.y));

        if c.bunny {
            let pointer_speed = if teleport { 0.0 } else { mvx.hypot(mvy) / i.k };
            self.rabbit(i, c, dt, pointer_speed);
        }
        if i.clicked {
            self.jump = 0.0;
            self.idle = 0.0;
            if c.waves {
                self.emit(Kind::Ring, i.x, i.y, 0.0, 0.0, 0.5, 28.0 * i.k);
                self.emit(Kind::Ring, i.x, i.y, 0.0, 0.0, 0.75, 46.0 * i.k);
            }
            if c.sparks {
                for n in 0..16 {
                    let a = n as f32 / 16.0 * TAU;
                    self.emit(Kind::Star, i.x, i.y, a.cos() * 150.0 * i.k, a.sin() * 150.0 * i.k, 0.5, 4.0 * i.k);
                }
            }
        }
        let speed = mvx.hypot(mvy) / i.k;
        if c.sparks && speed > 120.0 && !teleport && self.random() < dt * 70.0 {
            let (a, b) = (self.random() - 0.5, self.random() - 0.5);
            let (vx, vy) = (-mvx * 0.05 + a * 60.0 * i.k, -mvy * 0.05 + (b * 60.0 + 20.0) * i.k);
            self.emit(Kind::Star, i.x + 4.0 * i.k, i.y + 6.0 * i.k, vx, vy, 0.6, 4.0 * i.k);
        }

        if c.ribbon && !teleport {
            self.ribbon(i);
        } else {
            self.ribbon.clear();
        }

        // The tail: quick to stretch, springs back.
        if c.elastic && !teleport {
            if speed > 60.0 {
                self.stretch.angle += turn(self.stretch.angle, mvy.atan2(mvx)) * (1.0 - (-dt * 28.0).exp());
            }
            let want = (speed / 1500.0).min(1.5);
            let rate = if want > self.stretch.amount { 26.0 } else { 11.0 };
            self.stretch.amount += (want - self.stretch.amount) * (1.0 - (-dt * rate).exp());
            if self.stretch.amount < 0.02 {
                self.stretch.amount = 0.0;
            }
        } else {
            self.stretch.amount = 0.0;
        }

        let k = i.k;
        self.particles.retain_mut(|p| {
            p.life -= dt;
            if p.kind == Kind::Star {
                p.vy += 160.0 * k * dt;
            }
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.life > 0.0
        });
    }

    fn ribbon(&mut self, i: &Input) {
        if self.ribbon.back() != Some(&(i.x, i.y)) {
            self.ribbon.push_back((i.x, i.y));
        }
        // It catches up with the pointer by itself, and is never longer than its surface allows.
        let mut length = 0.0;
        let mut keep = 0;
        for n in (1..self.ribbon.len()).rev() {
            let (a, b) = (self.ribbon[n], self.ribbon[n - 1]);
            length += (a.0 - b.0).hypot(a.1 - b.1);
            keep += 1;
            if length > RIBBON_LENGTH * i.k {
                break;
            }
        }
        while self.ribbon.len() > keep + 1 {
            self.ribbon.pop_front();
        }
        let mut eat = (length * 6.5 + 60.0 * i.k) * i.dt.min(0.05);
        while eat > 0.0 && self.ribbon.len() > 1 {
            let (a, b) = (self.ribbon[0], self.ribbon[1]);
            let d = (a.0 - b.0).hypot(a.1 - b.1);
            if d <= eat {
                self.ribbon.pop_front();
                eat -= d;
            } else {
                let t = eat / d;
                self.ribbon[0] = (a.0 + (b.0 - a.0) * t, a.1 + (b.1 - a.1) * t);
                break;
            }
        }
    }

    fn rabbit(&mut self, i: &Input, c: &Config, dt: f32, pointer_speed: f32) {
        // Everything below is in pixels at scale 1, around the rabbit.
        let k = i.k;
        let size = c.bunny_size;
        // It trails behind the pointer: it comes up to `rest` from it and stays
        // on the side it came from. The pointer coming to it never sends it
        // away, so that it can be stroked.
        let rest = 58.0 + 16.0 * size;
        let middle = 30.0 * size;
        let (dx, dy) = ((i.x - self.x) / k, (i.y - self.y) / k + middle);
        let d = dx.hypot(dy);
        // Too far behind (another screen, back from a pause): it comes back at once.
        if d > 2600.0 {
            self.x = i.x - dx / d * rest * k;
            self.y = i.y - (dy / d * rest - middle) * k;
        }
        self.going = d > rest + if self.going { 6.0 } else { 44.0 };
        let top = 900.0;
        let speed = if self.going { (60.0 + (d - rest) * 3.6).min(top) } else { 0.0 };
        let (ax, ay) = if self.going { (dx / d * speed, dy / d * speed) } else { (0.0, 0.0) };
        let q = 1.0 - (-dt * 7.0).exp();
        let (ox, oy) = (self.vx, self.vy);
        self.vx += (ax - self.vx) * q;
        self.vy += (ay - self.vy) * q;
        self.x += self.vx * k * dt;
        self.y += self.vy * k * dt;
        let v = self.vx.hypot(self.vy);
        let moving = v > 24.0;
        if moving || i.down {
            self.idle = 0.0;
        } else {
            self.idle += dt;
        }
        let (mx, my) = ((i.x - self.x) / k, (i.y - self.y) / k);

        let want = if moving { self.vx.atan2(self.vy) } else { (mx / 90.0).clamp(-0.7, 0.7) };
        self.yaw += turn(self.yaw, want) * (1.0 - (-dt * if moving { 9.0 } else { 5.0 }).exp());
        let asleep = self.idle > 7.0;
        self.sleep += (if asleep { 1.0 } else { 0.0 } - self.sleep) * (1.0 - (-dt * if asleep { 2.4 } else { 9.0 }).exp());

        if moving {
            self.phase += dt * (5.0 + v.min(620.0) * 0.012);
        } else {
            self.phase = 0.0;
        }
        let hop = if moving { self.phase.sin().abs() } else { 0.0 };
        self.jump += dt;
        let j = if self.jump < 0.62 { self.jump / 0.62 } else { 0.0 };
        let near = mx.hypot(my + middle) < 44.0 * size && !moving;
        // Stroked: the pointer goes back and forth on it.
        self.stroke = (self.stroke + if near { pointer_speed.min(600.0) * dt / 90.0 } else { 0.0 } - dt * 0.9).clamp(0.0, 1.6);
        let stroked = near && self.stroke > 0.25;

        // The ears are on springs, pushed by the changes of speed.
        let fx = -(self.vx - ox) / dt * 0.0011 - self.vx * 0.0012;
        let fy = (self.vy - oy) / dt * 0.0007
            - if moving { (self.phase * 2.0).cos() * 0.35 } else { 0.0 }
            - if j > 0.0 { (PI * j).cos() * 0.55 } else { 0.0 };
        for (n, target) in [fx.clamp(-0.6, 0.6), fy.clamp(-0.4, 0.35)].into_iter().enumerate() {
            // Two half steps: stiff springs blow up on a long frame.
            for _ in 0..2 {
                self.ear_v[n] += ((target - self.ear[n]) * 150.0 - self.ear_v[n] * 9.0) * dt * 0.5;
                self.ear[n] += self.ear_v[n] * dt * 0.5;
            }
        }
        self.blink -= dt;
        if self.blink < -0.13 {
            self.blink = 1.4 + self.random() * 3.0;
        }

        let happy = j > 0.0 || near || (i.down && self.idle < 1.0 && !moving);
        if (stroked && self.random() < dt * 4.0) || (j > 0.0 && self.next_mote < i.now) {
            self.next_mote = i.now + 0.5;
            let (a, b) = (self.random() - 0.5, self.random() - 0.5);
            let s = size * k;
            self.emit(Kind::Heart, self.x + a * 44.0 * s, self.y - 54.0 * s, b * 20.0 * k, -38.0 * k, 1.2, 5.0 * k);
        }
        if self.sleep > 0.8 && self.next_mote < i.now {
            self.next_mote = i.now + 1.1;
            let s = size * k;
            self.emit(Kind::Zed, self.x + 22.0 * s, self.y - 26.0 * s, 9.0 * k, -20.0 * k, 2.0, 6.0 * k);
        }

        let pace = (v / 300.0).min(1.0);
        let bounce = if moving {
            (hop - 0.45) * 0.2 * pace
        } else if j > 0.0 {
            if j < 0.5 { 0.14 } else { -0.05 }
        } else {
            0.0
        };
        let squash = 1.0 + bounce + (i.now * 2.2).sin() * 0.012 - if i.down && !moving { 0.1 } else { 0.0 };
        let look = [(mx / 160.0).clamp(-0.45, 0.45), ((my + 30.0) / 260.0).clamp(-0.3, 0.3)];
        self.head[0] += (if moving { 0.0 } else { look[0] } - self.head[0]) * q;
        self.head[1] += (if moving { -0.05 } else { look[1] } - self.head[1]) * q;

        let (sy, cy) = self.yaw.sin_cos();
        let side = self.ear[0].clamp(-0.5, 0.5);
        let up = self.ear[1].clamp(-0.35, 0.3);
        let lean = if moving { -(v / 620.0).min(1.0) * 0.4 } else { 0.0 };
        let ear = [side * cy, up, -side * sy + lean];
        let awake = 1.0 - self.sleep;
        self.pose = Pose {
            yaw: self.yaw,
            roll: if moving { (self.vx / 620.0).clamp(-1.0, 1.0) * 0.12 } else { 0.0 },
            blink: if happy || self.sleep > 0.5 || self.blink < 0.0 { 1.0 } else { 0.0 },
            sleep: smooth(self.sleep),
            happy: if happy && (stroked || self.sleep < 0.5) { 1.0 } else { 0.0 },
            step: if moving { (self.phase * 2.0).sin() * (v / 150.0).min(1.0) } else { 0.0 },
            head_yaw: self.head[0] * awake,
            head_pitch: self.head[1] * awake,
            squash: [1.0 / squash.sqrt(), squash],
            ear_l: ear,
            ear_r: [ear[0] * 1.2, ear[1] * 1.3, ear[2] * 0.8],
            lift: hop * 13.0 * (v / 200.0).min(1.0) + if j > 0.0 { (PI * j).sin() * 34.0 } else { 0.0 },
        };
    }

    /// Whether the effects' surface has anything on it.
    pub fn effects_visible(&self) -> bool {
        !self.particles.is_empty() || self.ribbon.len() > 1 || self.stretch.amount > 0.0
    }

    /// Frames worth drawing one by one; else the rabbit only breathes.
    pub fn lively(&self) -> bool {
        self.effects_visible() || self.vx.hypot(self.vy) > 2.0 || self.jump < 0.7 || self.idle < 9.0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(c: &Config, seconds: f32, mut at: impl FnMut(f32) -> (f32, f32, bool)) -> Sim {
        let mut s = Sim::new(0.0, 0.0);
        let dt = 1.0 / 60.0;
        for n in 0..(seconds / dt) as usize {
            let now = n as f32 * dt;
            let (x, y, clicked) = at(now);
            s.step(&Input { x, y, clicked, down: false, now, dt, k: 1.0 }, c);
            assert!(s.x.is_finite() && s.pose.ear_l.iter().all(|v| v.abs() < 1.0), "unstable at {now}");
        }
        s
    }

    fn all() -> Config {
        Config { ribbon: true, sparks: true, waves: true, elastic: true, ..Config::default() }
    }

    #[test]
    fn the_rabbit_catches_up_then_sleeps() {
        let s = run(&Config::default(), 4.0, |_| (800.0, 300.0, false));
        assert!((s.x - 800.0).hypot(s.y - 300.0) < 130.0, "{} {}", s.x, s.y);
        assert!(s.sleep < 0.1);
        let s = run(&Config::default(), 16.0, |_| (800.0, 300.0, false));
        assert!(s.sleep > 0.95 && s.pose.blink == 1.0);
        assert!(!s.lively() || s.effects_visible());
    }

    /// Brought 400 px further one way, it stops short of the pointer, on the side it came from.
    #[test]
    fn it_stays_on_the_side_it_came_from() {
        for (gx, gy) in [(1.0, 0.0), (-1.0, 0.0), (0.0, 1.0), (0.0, -1.0), (0.7, 0.7)] {
            let s = run(&Config::default(), 6.0, |t| {
                let f = t.min(2.0) * 200.0;
                (1000.0 + gx * f, 1000.0 + gy * f, false)
            });
            let (px, py) = (1000.0 + gx * 400.0, 1000.0 + gy * 400.0);
            let behind = (s.x - px) * gx + (s.y - 30.0 - py) * gy;
            assert!((-130.0..-40.0).contains(&behind), "{gx} {gy}: {behind}");
        }
    }

    #[test]
    fn it_lets_itself_be_stroked() {
        // Settled, then the pointer comes onto it and goes back and forth.
        let rest = run(&Config::default(), 4.0, |_| (800.0, 300.0, false));
        let (x, y) = (rest.x, rest.y - 30.0);
        let s = run(&Config::default(), 7.0, |t| if t < 4.0 { (800.0, 300.0, false) } else { (x + (t * 9.0).sin() * 22.0, y, false) });
        assert!((s.x - rest.x).hypot(s.y - rest.y) < 2.0, "it moved away");
        assert!(s.pose.happy == 1.0 && s.particles.iter().any(|p| p.kind == Kind::Heart));
    }

    #[test]
    fn a_click_wakes_it_up() {
        let s = run(&Config::default(), 16.3, |t| (800.0, 300.0, (16.0..16.02).contains(&t)));
        assert!(s.sleep < 0.4 && s.pose.lift > 10.0, "{} {}", s.sleep, s.pose.lift);
    }

    #[test]
    fn effects_add_up_and_die_out() {
        let circle = |t: f32| if t < 2.0 { ((t * 5.0).cos() * 300.0, (t * 5.0).sin() * 300.0, (1.9..1.93).contains(&t)) } else { (0.0, 0.0, false) };
        let s = run(&all(), 2.0, circle);
        for kind in [Kind::Star, Kind::Ring] {
            assert!(s.particles.iter().any(|p| p.kind == kind), "{kind:?}");
        }
        assert!(s.ribbon.len() > 5 && s.stretch.amount > 0.3);
        let quiet = Config { bunny: false, ..all() };
        let s = run(&quiet, 6.0, circle);
        assert!(!s.effects_visible());
    }

    #[test]
    fn the_ribbon_fits_its_surface() {
        let s = run(&all(), 1.0, |t| (t * 6000.0, 0.0, false));
        let far = s.ribbon.iter().map(|p| (p.0 - s.ribbon.back().unwrap().0).abs()).fold(0.0, f32::max);
        assert!(far <= RIBBON_LENGTH + 110.0, "{far}");
    }

    #[test]
    fn particles_are_bounded() {
        let s = run(&all(), 3.0, |t| ((t * 40.0).sin() * 500.0, 0.0, true));
        assert!(s.particles.len() <= 240);
    }
}
