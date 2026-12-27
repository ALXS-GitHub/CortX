// The effects: one quad per shape, each drawn from its distance function.
cbuffer View : register(b0) { float4 view; }; // side of the surface, scale, -, -
struct Shape {
  float4 rect : RECT;   // center, half size
  float4 p : PARAMS;
  float4 q : MORE;
  float4 col : COLOR;   // alpha: the shape's opacity
  float4 kind : KIND;
};
struct V { float4 pos : SV_Position; float2 at : AT; nointerpolation float4 p : PARAMS; nointerpolation float4 q : MORE; nointerpolation float4 col : COLOR; nointerpolation float4 kind : KIND; };
Texture2D pointer : register(t0);
SamplerState linearClamp : register(s0);

V vs(uint id : SV_VertexID, Shape i) {
  float2 c = float2((id & 1) ? 1. : -1., (id & 2) ? 1. : -1.);
  V o;
  o.at = c * i.rect.zw;
  float2 xy = (i.rect.xy + o.at) / view.x * 2. - 1.;
  o.pos = float4(xy.x, -xy.y, 0., 1.);
  o.p = i.p; o.q = i.q; o.col = i.col; o.kind = i.kind;
  return o;
}
float4 premul(float3 c, float a) { return float4(c * a, a); }
float seg(float2 p, float2 a, float2 b) { float2 u = p - a, d = b - a; return length(u - d * saturate(dot(u, d) / max(dot(d, d), 1e-4))); }
// A shape with its outline: `d` is the distance to its edge.
float4 outlined(float d, float w, float3 fill, float3 line_, float a) {
  float in_ = saturate(.5 - d), out_ = saturate(.5 - (d - w));
  return premul(lerp(line_, fill, in_), out_ * a);
}
float4 ps(V i) : SV_Target {
  float k = view.y;
  float2 u = i.at;
  int kind = (int)(i.kind.x + .5);
  if (kind == 1) { // ring: p = radius, half width, white border
    float d = abs(length(u) - i.p.x);
    return outlined(d - i.p.y, i.p.z, i.col.rgb, float3(1, 1, 1), i.col.a);
  }
  if (kind == 2) { // star with four thin points: p.x = reach
    float2 v = abs(u) / i.p.x;
    float d = (sqrt(max(v.x, 1e-4)) + sqrt(max(v.y, 1e-4)) - 1.) * i.p.x * .55;
    return outlined(d, .9 * k, i.col.rgb, float3(.76, .35, 0.), i.col.a);
  }
  if (kind == 3) { // heart
    float2 v = float2(abs(u.x), -u.y) / i.p.x;
    v.y += .55;
    float d = v.y + v.x > 1. ? length(v - float2(.25, .75)) - .3536 : min(length(v - float2(0., 1.)), length(v - .5 * max(v.x + v.y, 0.))) * sign(v.x - v.y);
    return outlined(d * i.p.x, 1.6 * k, i.col.rgb, float3(1, 1, 1), i.col.a);
  }
  if (kind == 4) { // z
    float r = i.p.x;
    float d = min(seg(u, float2(-r, -r), float2(r, -r)), min(seg(u, float2(r, -r), float2(-r, r)), seg(u, float2(-r, r), float2(r, r))));
    return outlined(d - r * .28, 1.6 * k, i.col.rgb, float3(1, 1, 1), i.col.a);
  }
  if (kind == 5) { // a stretch of the ribbon: p = both ends, q = both half widths
    float2 a = i.p.xy, b = i.p.zw, d = b - a;
    float h = saturate(dot(u - a, d) / max(dot(d, d), 1e-4));
    float e = length(u - a - d * h) - lerp(i.q.x, i.q.y, h);
    return premul(i.col.rgb, i.col.a * saturate(.5 - e));
  }
  // The pointer's rubber tail: the pointer itself, held by the edge that goes
  // first and pulled back from there. p = direction, stretch; q = hot spot in
  // the picture (it may be outside: the picture is cut to what is drawn), size.
  float2 dir = i.p.xy, side = float2(-dir.y, dir.x);
  // The picture's two corners along the way it goes. (Written with min and
  // max: picking corners by sign breaks Microsoft's shader compiler.)
  float2 c0 = 0. - i.q.xy, c1 = i.q.zw - i.q.xy;
  float2 e0 = c0 * dir, e1 = c1 * dir;
  float lead = max(e0.x, e1.x) + max(e0.y, e1.y);
  float span = max(lead - min(e0.x, e1.x) - min(e0.y, e1.y), 1.);
  float behind = (lead - dot(u, dir)) / (1. + i.p.z);
  float middle = dot((c0 + c1) * .5, side);
  // Thinner towards its end, as rubber is.
  float across = middle + (dot(u, side) - middle) * (1. + i.p.z * .45 * saturate(behind / span));
  float2 at = dir * (lead - behind) + side * across + i.q.xy;
  if (any(at < 0.) || any(at > i.q.zw)) return 0;
  return pointer.SampleLevel(linearClamp, at / i.q.zw, 0) * i.col.a;
}
