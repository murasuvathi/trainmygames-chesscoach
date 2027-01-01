// The tilted wooden board on the Home page. Pure HTML and CSS 3D: nothing to load, nothing sent anywhere.
const FEN = 'r1bq1rk1/pppn1ppp/3p1n2/4p3/1bB1P3/2NP1N2/PPP2PPP/R1BQ1RK1', S = 60;
const NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
export function board3d() {
  let shadows = '', pieces = '', squares = '', labels = '';
  FEN.split('/').forEach((row, r) => {
    let f = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) { f += +ch; continue; }
      const cx = f * S + S / 2, cy = r * S + S / 2, k = (ch === ch.toUpperCase() ? 'w' : 'b') + ch.toUpperCase();
      shadows += `<i class="b3-sh" style="left:${cx - 22}px;top:${cy - 9}px"></i>`;
      pieces += `<span class="b3-pc" style="left:${cx - 36}px;top:${cy - 68}px"><img src="pieces/${k}.svg" width="72" height="72" alt="" draggable="false"></span>`;
      f++;
    }
  });
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) squares += `<b class="${(r + c) % 2 ? 'dk' : 'lt'}"></b>`;
  for (let i = 0; i < 8; i++) labels += `<em style="left:${i * S}px;top:${8 * S + 5}px;width:${S}px">${'abcdefgh'[i]}</em><em style="left:-24px;top:${i * S}px;height:${S}px;width:18px;display:flex;align-items:center;justify-content:center">${8 - i}</em>`;
  const layers = [3, 6, 9, 12, 15, 18].map((z) => `<i class="b3-ly" style="transform:translateZ(-${z}px);filter:brightness(${1 - z / 60})"></i>`).join('');
  return `<div class="b3-box" role="img" aria-label="A wooden chess board with pieces in the middle of a game"><div class="b3-stage"><div class="b3-board">
    <i class="b3-glow"></i>${layers}<i class="b3-frame"></i><div class="b3-lab">${labels}</div><i class="b3-well"></i>
    <div class="b3-sq">${squares}</div><i class="b3-gloss"></i><div class="b3-up">${shadows}${pieces}</div></div></div></div>`;
}
