// The rabbit: raymarched from distance functions, no mesh and no texture. The
// same model as the app's preview (GLSL, `modules/cursors/bunny.ts`), with its
// shadow on the ground.
cbuffer Params : register(b0) {
  float4 a;      // yaw, roll, blink, sleep
  float4 b;      // happy, step, head yaw, head pitch
  float4 c;      // squash x, squash y, lift (px at scale 1), pixels per unit
  float4 earL;
  float4 earR;
  float4 coat;
  float4 patchc;
  float4 scarf;
  float4 s;      // center x, ground y, pixels per px at scale 1, outline
};
#define yaw a.x
#define roll a.y
#define blink a.z
#define slp a.w
#define happy b.x
#define stride b.y
#define hyaw b.z
#define hpit b.w

float2 rot(float2 p, float r) { float cs = cos(r), sn = sin(r); return float2(p.x * cs - p.y * sn, p.x * sn + p.y * cs); }
float el(float3 p, float3 r) { float k = length(p / r); return k < .001 ? -min(r.x, min(r.y, r.z)) : k * (k - 1.) / length(p / (r * r)); }
float cap(float3 p, float3 q, float3 t, float r1, float r2) { float3 u = p - q, d = t - q; float h = saturate(dot(u, d) / dot(d, d)); return length(u - d * h) - lerp(r1, r2, h); }
float sm(float x, float y, float k) { float h = max(k - abs(x - y), 0.) / k; return min(x, y) - h * h * k * .25; }

float3 toHead(float3 p) {
  p -= lerp(float3(0, .34, .12), float3(0, -.42, .42), slp);
  p.xz = rot(p.xz, hyaw);
  p.yz = rot(p.yz, hpit);
  return p;
}
float ear(float3 h, float sd, float3 o) {
  float f = step(0., sd);
  float3 p = float3(.17 * sd, .36, -.04), q = float3(.25 * sd, .80, -.08) + o * .4;
  float3 t = lerp(float3(-.30, 1.22, -.05), float3(.60, .80, .20), f) + o;
  q = lerp(q, float3(.40 * sd, .36, -.34) + o * .4, slp);
  t = lerp(t, float3(.60 * sd, .02, -.62) + o, slp);
  h.z *= 1.5; p.z *= 1.5; q.z *= 1.5; t.z *= 1.5;
  return sm(cap(h, p, q, .12, .165), cap(h, q, t, .165, .115), .07) * .72;
}
float inner(float3 h, float sd, float3 o) { return cap(h, float3(.17 * sd, .40, .06), float3(.25 * sd, .80, .04) + o * .4, .045, .085); }
float bodyD(float3 p) {
  float d = el(p - lerp(float3(0, -.45, -.02), float3(0, -.66, -.1), slp), lerp(float3(.55, .55, .52), float3(.72, .40, .70), slp));
  float f = stride * .22;
  d = sm(d, el(p - float3(.36, -.93 + max(f, 0.) * .5, .24 + f), float3(.19, .13, .29)), .12);
  d = sm(d, el(p - float3(-.36, -.93 + max(-f, 0.) * .5, .24 - f), float3(.19, .13, .29)), .12);
  d = sm(d, el(p - float3(.19, -.62 - .2 * slp, .44 + .16 * slp), float3(.13, .2, .14)), .1);
  d = sm(d, el(p - float3(-.19, -.62 - .2 * slp, .44 + .16 * slp), float3(.13, .2, .14)), .1);
  return sm(d, length(p - float3(0, -.62, -.6)) - .2, .06);
}
float headD(float3 h) {
  float d = el(h, float3(.56, .47, .49));
  d = sm(d, el(h - float3(.13, -.17, .38), float3(.17, .13, .14)), .1);
  return sm(d, el(h - float3(-.13, -.17, .38), float3(.17, .13, .14)), .1);
}
float eyeD(float3 h) { float o = max(1. - blink, .02); h.x = abs(h.x) - .26; return o < .15 ? 9. : el(h - float3(0, .02, .415), float3(.082, .108 * o, .06)); }
float noseD(float3 h) { return el(h - float3(0, -.075, .515), float3(.062, .042, .045)); }
float scarfD(float3 p) {
  float3 q = p - lerp(float3(0, -.09, .02), float3(0, -.62, .16), slp);
  q.yz = rot(q.yz, -.12);
  float w = atan2(q.x, q.z);
  float d = length(float2(length(q.xz) - .37 - .1 * slp, q.y)) - .115 - .008 * sin(w * 22.);
  return sm(d, cap(q, float3(.2, -.04, .36), float3(.3, -.34, .5), .075, .105), .05);
}
float map(float3 p) {
  float3 h = toHead(p);
  float hd = headD(h);
  float d = sm(bodyD(p), hd, .06);
  d = min(d, sm(hd, min(ear(h, 1., earR.xyz), ear(h, -1., earL.xyz)), .05));
  return min(min(d, scarfD(p)), min(eyeD(h), noseD(h)));
}
float3 normalAt(float3 p) {
  const float2 e = float2(.004, -.004);
  return normalize(e.xyy * map(p + e.xyy) + e.yyx * map(p + e.yyx) + e.yxy * map(p + e.yxy) + e.xxx * map(p + e.xxx));
}

float4 rabbit(float2 u, float pxl) {
  float outl = s.w;
  u = rot(u, roll);
  u.y = (u.y + 1.) / c.y - 1.;
  u.x /= c.x;
  float3 ro = float3(u, 3.), rd = float3(0, 0, -1);
  ro.yz = rot(ro.yz, .30); rd.yz = rot(rd.yz, .30);
  ro.xz = rot(ro.xz, yaw); rd.xz = rot(rd.xz, yaw);
  ro.y += .14;
  float t = 1., m = 9., d = 9.;
  bool hit = false;
  [loop] for (int i = 0; i < 64; i++) {
    d = map(ro + rd * t);
    m = min(m, d);
    if (d < .002) { hit = true; break; }
    t += d * .9;
    if (t > 5.) break;
  }
  if (!hit && t < 5. && d < .02) hit = true;
  if (!hit) { float al = smoothstep(outl + pxl, outl - pxl, m); return float4(al, al, al, al); }

  float3 p = ro + rd * t, n = normalAt(p), h = toHead(p);
  float D = map(p), de = eyeD(h), dn = noseD(h), ds = scarfD(p), dh = headD(h), db = bodyD(p);
  float dr = min(ear(h, 1., earR.xyz), ear(h, -1., earL.xyz));
  float3 col = coat.rgb;
  float gl = 0.;
  col = lerp(col, patchc.rgb, smoothstep(.02, -.02, dr - min(dh, db)));
  if (dr < min(dh, db)) {
    float q = min(inner(h, 1., earR.xyz), inner(h, -1., earL.xyz));
    col = lerp(col, float3(1., .66, .62), smoothstep(.05, -.01, q) * step(0., n.z) * (1. - slp));
  } else if (dh < db) {
    col = lerp(col, patchc.rgb, smoothstep(.27, .23, length((h - float3(.27, .1, .38)) * float3(1., .82, .7))));
    col = lerp(col, patchc.rgb, smoothstep(-.02, -.14, h.z) * smoothstep(-.3, .0, h.y));
    float2 k = float2(abs(h.x) - .37, h.y + .13);
    col = lerp(col, float3(1., .50, .47), .6 * smoothstep(.115, .03, length(k * float2(1., 1.35))) * step(0., h.z));
    col = lerp(col, float3(.25, .12, .10), smoothstep(.013, .004, abs(length(float2(abs(h.x) - .055, h.y + .145)) - .055)) * step(h.y, -.15) * step(0., h.z));
    if (blink > .84) {
      float2 q = float2(abs(h.x) - .26, h.y);
      float cv = lerp(1., -1., happy) * (q.x * q.x * 7. - .045);
      col = lerp(col, float3(.17, .09, .08), smoothstep(.026, .012, abs(q.y - cv)) * smoothstep(.1, .085, abs(q.x)) * step(0., h.z));
    }
  } else {
    col = lerp(col, patchc.rgb, smoothstep(.08, -.1, p.z + .28 + .05 * sin(p.x * 9.)) * smoothstep(-.95, -.7, p.y) * step(.24, length(p - float3(0, -.62, -.6))));
  }
  if (ds <= D + .004) col = scarf.rgb * (.93 + .07 * sin(atan2(p.x, p.z) * 22.));
  if (dn <= D + .004) { col = float3(.93, .40, .42); gl = .5; }
  if (de <= D + .004) { col = float3(.075, .045, .05); gl = 1.; }

  float3 V = -rd, L = float3(-.45, .75, .62);
  L.yz = rot(L.yz, .30);
  L.xz = rot(L.xz, yaw);
  L = normalize(L);
  float df = dot(n, L) * .5 + .5;
  float ao = saturate(.45 + map(p + n * .12) / .12 * .55) * saturate(.6 + map(p + n * .3) / .3 * .4);
  float3 lit = lerp(float3(.60, .47, .56), float3(1.10, 1.05, .98), smoothstep(.12, .92, df));
  float3 o = col * col * lit * lerp(.55, 1., ao) * 1.08;
  o += col * pow(1. - max(dot(n, V), 0.), 3.) * .22 * (1. - gl);
  o += pow(max(dot(n, normalize(L + V)), 0.), lerp(18., 90., gl)) * lerp(.05, 1.3, gl);
  if (de <= D + .004) {
    float2 q = float2(h.x - sign(h.x) * .26, h.y);
    o += smoothstep(.036, .024, length(q - float2(-.028, .062))) + .45 * smoothstep(.02, .012, length(q - float2(.03, -.02)));
  }
  return float4(sqrt(saturate(o)), 1.);
}

float4 vs(uint id : SV_VertexID) : SV_Position { return float4(id == 1 ? 3. : -1., id == 2 ? 3. : -1., 0., 1.); }

float4 ps(float4 pos : SV_Position) : SV_Target {
  float unit = c.w;
  float2 mid = float2(s.x, s.y - (33. + c.z) * s.z);
  float4 sum = 0;
  // Four rays a pixel: the inner edges have no outline to soften them.
  for (int i = 0; i < 4; i++) {
    float2 at = pos.xy + float2((i & 1) ? .25 : -.25, (i & 2) ? .25 : -.25);
    float2 u = float2(at.x - mid.x, mid.y - at.y) / unit;
    if (abs(u.x) < 1.9 && u.y > -1.75 && u.y < 2.1) sum += rabbit(u, .8 / unit);
  }
  sum *= .25;
  // The shadow, under it: smaller as it jumps.
  float up = 1. - c.z / 110.;
  float2 g = (pos.xy - float2(s.x, s.y + (3. + 7. * slp) * s.z)) / (float2(27. + 11. * slp, 7.) * up * s.z);
  float sh = .2 * (1. - c.z / 90.) * smoothstep(1.12, .82, length(g));
  return sum + float4(.10, .07, .03, 1.) * sh * (1. - sum.a);
}
