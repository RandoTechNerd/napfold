// The ground round the house, from plan.extras.site.terrain ([{ side, rise, length }], from the owner's words or
// measured from the address by src/ground.js). Level for a metre round the house, then each side rises or falls at
// its own rate, carried on (up to 2.5 times the measured distance) and then flat. Plan metres in, metres up out.
export function heightFn(M) {
  const T = M?.plan?.extras?.site?.terrain || [], o = M?.outer, F = M?.plan?.extras?.site?.fall;
  if ((!T.length && !F) || !o) return null;
  // site.fall { side, drop, dir }: the street along that wall runs downhill, `drop` metres lower at one end of the wall
  // than the other (dir +1: lower towards bigger x or y, -1: towards smaller). The floor stays level, so the drop shows
  // as a plinth under that end. The whole site tilts the same way, levelling off past the wall's ends.
  const fallAt = !F ? () => 0 : (x, y) => {
    const alongX = F.side === "bottom" || F.side === "top", u = alongX ? x : y, u0 = alongX ? o[0] : o[1], u1 = alongX ? o[2] : o[3];
    const k = Math.min(1, Math.max(0, (u - u0) / (u1 - u0 || 1)));
    return -Math.abs(Number(F.drop) || 0) * ((F.dir ?? 1) > 0 ? k : 1 - k);
  };
  const side = Object.fromEntries((T || []).map((t) => [t.side, { rise: Number(t.rise) || 0, len: Math.max(1, Number(t.length) || 8) }]));
  // g(k): a gentle start over the first metre or so (quadratic), then a straight slope; scaled so that at the
  // measured distance (k = 1) the ground is exactly the measured rise; flat beyond 2.5 times that distance
  const along = (d, s) => {
    if (!s || d <= 0) return 0;
    const a = Math.min(0.6, 2 / s.len), g = (k) => (k <= a ? (k * k) / (2 * a) : k - a / 2), k = Math.min(d / s.len, 2.5);
    return s.rise * (g(k) / g(1));
  };
  return (x, y) => {
    const hx = x > o[2] ? along(x - o[2], side.right) : x < o[0] ? along(o[0] - x, side.left) : 0;
    const hy = y > o[3] ? along(y - o[3], side.top) : y < o[1] ? along(o[1] - y, side.bottom) : 0;
    return hx + hy + fallAt(x, y);
  };
}
