// The TripTab mark (Mike's pick, 12/24): a trip ticket with a T cut through it, its stub torn off and
// lifted in coral: one ticket, split. Every picture of the logo is drawn from here (make-app-icons,
// make-og-image, make-email-header); src/components/Brand.tsx holds the same paths for the app.
const LAGOON = '#006584';
const CORAL = '#ff8a70';

const tee = (x, y, w, h, s) => `M${x} ${y}h${w}v${s}h${-(w - s) / 2}v${h - s}h${-s}v${-(h - s)}h${-(w - s) / 2}z`;
const body = (r, n) => `M${40 + r} 140H296a8 8 0 0 1 8 8V364a8 8 0 0 1 -8 8H${40 + r}a${r} ${r} 0 0 1 ${-r} ${-r}V${256 + n}a${n} ${n} 0 0 0 0 ${-2 * n}V${140 + r}a${r} ${r} 0 0 1 ${r} ${-r}z`;
const stub = (r, n) => `M312 140H${472 - r}a${r} ${r} 0 0 1 ${r} ${r}V${256 - n}a${n} ${n} 0 0 0 0 ${2 * n}V${372 - r}a${r} ${r} 0 0 1 ${-r} ${r}H312a8 8 0 0 1 -8 -8V148a8 8 0 0 1 8 -8z`;

/** The ticket in a 512 square. `k` is its share of the square; `small` has a thicker T and a wider tear, for 32px and under. */
function ticket(fill, accent, { k = 0.94, small = false } = {}) {
  const notch = small ? 36 : 42;
  const gap = small ? 26 : 20;
  const t = small ? tee(100, 184, 168, 150, 58) : tee(106, 190, 156, 138, 48);
  return `<g transform="translate(256 256) rotate(-12) scale(${k}) translate(-${256 + gap / 2} -${256 - 9})"><path fill="${fill}" fill-rule="evenodd" d="${body(28, notch)}${t}"/><path fill="${accent}" transform="translate(${gap} -18)" d="${stub(28, notch)}"/></g>`;
}

const svg = (inner, size = 512) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">${inner}</svg>`;
/** The app icon's art: a white ticket and coral stub on lagoon, with corners rounded by `radius`. */
const tile = (size = 512, { radius = 0, ...opts } = {}) =>
  svg(`<rect width="512" height="512" rx="${radius}" fill="${LAGOON}"/>${ticket('#fff', CORAL, opts)}`, size);

module.exports = { LAGOON, CORAL, ticket, svg, tile };
