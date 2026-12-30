/** Texels per row and rows per layer of the state texture: room for 8192 pieces. */
export const STATE_WIDTH = 256
export const STATE_ROWS = 32
/**
 * Layers, one RGBA texel per piece in each:
 *   0  colour, and state (0 hidden, 1 solid, 2 ghost, 3 veil)
 *   1  tendon or cartilage colour, and highlight (0 to 1)
 *   2  fibre direction, and fibre strength (negative: dry, less shine)
 *   3  where it moves to when the pieces are spread apart, and how far from what is isolated
 *      it shows, in metres (0: all of it)
 */
export const STATE_LAYERS = 4

/**
 * `uPass`: 0 solid pieces, 1 ghosts, -1 picking. `uLift`: metres towards the eye, only for depth.
 * `uSwell`: how much thicker what is marked is drawn, on screen and not on the model. Without it
 * a nerve is a line of one pixel. In metres for each metre of distance.
 */
export const VERTEX = `
attribute float aId;
attribute vec2 aExtra;
uniform sampler2D uState;
uniform float uOffset, uPass, uSpread, uLift, uBehind, uSwell, uTrim;
varying vec3 vPos, vPlaced, vNormal, vColor, vTint, vFibre;
varying vec4 vExtra;
varying float vVeil;
flat varying float vId, vReach;
void main() {
  float id = aId + uOffset;
  int k = int(id + .5);
  ivec2 t = ivec2(k % ${STATE_WIDTH}, k / ${STATE_WIDTH});
  vec4 a = texelFetch(uState, t, 0);
  vec4 b = texelFetch(uState, t + ivec2(0, ${STATE_ROWS}), 0);
  vec4 c = texelFetch(uState, t + ivec2(0, ${STATE_ROWS * 2}), 0);
  vId = id;
  vec4 d = texelFetch(uState, t + ivec2(0, ${STATE_ROWS * 3}), 0) * vec4(1., 1., 1., uTrim);
  bool ghost = a.a > 1.5;
  // The end of a long one fades out: that stretch is drawn with the ghosts. Below zero, it is it.
  bool fades = !ghost && d.w > 0. && uPass > .5;
  vReach = fades ? -d.w : d.w;
  if (a.a < .5 || (ghost != (uPass > .5) && !fades)) {
    gl_Position = vec4(2., 2., 2., 1.);
    return;
  }
  vVeil = step(2.5, a.a);
  vec4 world = modelMatrix * vec4(position * 1.75 - vec3(.875, .02, .875), 1.);
  vPos = world.xyz;
  world.xyz += d.xyz * uSpread;
  vNormal = normalize(mat3(modelMatrix) * normal);
  if (b.a > .25) world.xyz -= vNormal * uSwell * (viewMatrix * world).z;
  vPlaced = world.xyz;
  vColor = a.rgb;
  vTint = b.rgb;
  vFibre = c.xyz;
  vExtra = vec4(aExtra, b.a, c.a);
  vec4 seen = viewMatrix * world;
  gl_Position = projectionMatrix * seen;
  // Wins over what is this close behind, without moving on screen.
  seen.z += uLift - (ghost ? uBehind : 0.);
  vec4 lifted = projectionMatrix * seen;
  gl_Position.z = lifted.z / lifted.w * gl_Position.w;
}`

/** `uCut`: a plane. What is past it isn't drawn, nor picked. */
const CUT = `
uniform vec4 uCut;
uniform float uCutOn;
varying vec3 vPlaced;
bool cutAway() { return uCutOn > .5 && dot(vPlaced, uCut.xyz) > uCut.w; }`

/**
 * How much of a piece is left here: 1 near what is isolated, 0 past its reach. `uAway` has the
 * distance to it, in `AWAY_MOST` metres, in the box from `uAwayFrom`, `uAwaySize` metres long.
 */
export const AWAY_MOST = 0.15
const NEAR = `
uniform highp sampler3D uAway;
uniform vec3 uAwayFrom, uAwaySize;
float left(vec3 at, float reach) {
  if (reach == 0.) return 1.;
  float away = texture(uAway, (at - uAwayFrom) / uAwaySize).r * ${AWAY_MOST};
  return 1. - smoothstep(abs(reach) * .68, abs(reach), away);
}`

export const FRAGMENT = `
precision highp float;
uniform float uFocus, uOcclusion, uPass, uBehind;
uniform vec3 uEye, uKey, uFill;${CUT}${NEAR}
varying vec3 vPos, vNormal, vColor, vTint, vFibre;
varying vec4 vExtra;
varying float vVeil;
flat varying float vReach;
float hash(vec3 p) {
  p = fract(p * vec3(.1031, .1030, .0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}
float noise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(
    mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y),
    f.z);
}
void main() {
  if (cutAway()) discard;
  float stays = left(vPos, vReach);
  bool fades = vReach < 0.;
  if (stays < .02 || (fades ? stays > .97 || !gl_FrontFacing : uPass < .5 && stays <= .97)) discard;
  vec3 V = normalize(uEye - vPlaced), N = normalize(vNormal);
  float highlight = vExtra.z, tendon = smoothstep(.12, .75, vExtra.x);
  float fibre = abs(vExtra.w), shine = vExtra.w < 0. ? .05 : .2;
  vec3 base = mix(vColor, vTint, tendon);
  // The inside, seen through the cut: flat colour, so the piece reads as solid.
  if (!gl_FrontFacing && uCutOn > .5 && uPass < .5) {
    vec3 inside = base * (highlight > .4 ? 1.1 : .82);
    if (highlight > .4) inside = mix(inside, vec3(1., .62, .05), .6);
    gl_FragColor = vec4(pow(inside / (inside + .16) * 1.12, vec3(1. / 2.2)), 1.);
    return;
  }
  if (dot(N, V) < 0.) N = -N;
  float px = length(fwidth(vPos));
  // Muscle fibres: noise stretched along the muscle, at two sizes that fade with distance.
  float along = dot(vPos, vFibre);
  vec3 across = vPos - vFibre * along;
  float near = 1. - smoothstep(.0003, .0011, px), mid = 1. - smoothstep(.0012, .0042, px);
  float strands = (noise(across * 1500. + vFibre * along * 45.) - .5) * .45 * near
                + (noise(across * 430. + vFibre * along * 16.) - .5) * mid;
  float grain = noise(vPos * 420.) - .5, patches = noise(vPos * 38.) - .5;
  float amount = fibre * (1. - tendon * .55), fibrous = step(.01, fibre);
  float height = mix(grain * mid * .22, strands, fibrous);
  vec3 dx = dFdx(vPos), dy = dFdy(vPos);
  vec3 r1 = cross(dy, N), r2 = cross(N, dx);
  float det = dot(dx, r1);
  vec3 grad = sign(det) * (dFdx(height) * r1 + dFdy(height) * r2);
  vec3 bumped = abs(det) * N - grad * mix(.0004, .00055 * (.3 + amount), fibrous);
  if (dot(bumped, bumped) > 0.) N = normalize(bumped);
  base *= 1. + strands * .46 * amount + patches * .16 + grain * mid * .07;
  float gray = dot(base, vec3(.3, .59, .11));
  if (highlight < .25) base = mix(base, vec3(gray) * vec3(1.1, 1.02, .96) + .02, .5 * uFocus);
  else if (highlight > .4) base = mix(base, vec3(1., .60, .04), highlight > .75 ? .62 : .3);
  float ao = mix(1., vExtra.y, uOcclusion);
  float diffuse = pow(clamp((dot(N, uKey) + .3) / 1.3, 0., 1.), 1.25);
  vec3 light = vec3(1.5, 1.42, 1.32) * diffuse
             + vec3(.30, .36, .46) * clamp(dot(N, uFill) * .5 + .5, 0., 1.) * .75
             + mix(vec3(.24, .17, .15), vec3(.50, .50, .54), N.y * .5 + .5) * .62;
  vec3 shade = pow(vec3(clamp(ao, .02, 1.)), vec3(1.15, 1.5, 1.6));
  float nh = clamp(dot(N, normalize(uKey + V)), 0., 1.), nv = clamp(dot(N, V), 0., 1.);
  float spec = pow(nh, 34.) * shine * 1.5 + pow(nh, 9.) * shine * .28;
  vec3 c = base * light * shade + (spec * ao + pow(1. - nv, 4.) * .16 * ao) * vec3(1., .97, .94);
  c *= .92;
  c = (c * (2.51 * c + .03)) / (c * (2.43 * c + .59) + .14);
  // A darker edge, or what is marked melts into the paper and into pale tissue.
  if (highlight > .75) c = mix(c, vec3(.42, .13, .0), .8 * pow(1. - nv, 1.8));
  // Fainter, for the pieces of a question that keep their own colour.
  else if (highlight > .25) c *= 1. - .6 * pow(1. - nv, 1.8);
  float alpha = 1.;
  if (fades) alpha = stays;
  else if (uPass > .5) {
    float rim = pow(1. - nv, 2.2);
    // A veil is one they made transparent: it keeps its colour, and it has to be seen.
    alpha = mix((.045 + .42 * rim) * (1. - .4 * uBehind), .2 + .5 * rim, vVeil);
    if (vVeil > .5 && highlight > .32) alpha = .5 + .45 * rim;
    alpha *= stays;
    c = mix(c, vec3(.62, .42, .40), .35 * (1. - vVeil));
  }
  gl_FragColor = vec4(pow(clamp(c, 0., 1.), vec3(1. / 2.2)), alpha);
}`

export const PICK_FRAGMENT = `
precision highp float;${CUT}${NEAR}
varying vec3 vPos;
flat varying float vId, vReach;
void main() {
  if (cutAway() || left(vPos, vReach) < .3) discard;
  float k = floor(vId + .5) + 1.;
  // How far it is from the eye, in 1/2048 of a metre: enough to know where a pixel is.
  float d = min(65535., floor(2048. / gl_FragCoord.w));
  gl_FragColor = vec4(mod(k, 256.), floor(k / 256.), mod(d, 256.), floor(d / 256.)) / 255.;
}`
