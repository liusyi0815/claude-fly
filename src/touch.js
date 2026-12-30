// 觸控操作：左邊虛擬搖桿、右邊加速與減速。只在觸控裝置出現；一按鍵盤就收起來
const $ = (id) => document.getElementById(id), body = document.body;
export const TOUCH = { dead: 0.12, curveX: 1.15, curveY: 1.35 }; // 中央死區、推桿曲線（越大，小幅度越細膩）

export const isTouch = () => body.dataset.touch === 'yes';
const setTouch = (on) => { body.dataset.touch = on ? 'yes' : 'no'; };
const curve = (v, p) => Math.sign(v) * Math.pow(Math.max(0, Math.abs(v) - TOUCH.dead) / (1 - TOUCH.dead), p);

export function makeTouch(input) {
  setTouch(matchMedia('(pointer:coarse)').matches || (navigator.maxTouchPoints > 0 && /Android|iPhone|iPad|Mobile/.test(navigator.userAgent)));
  // 觸控筆電、平板接鍵盤：最後用哪個就顯示哪個
  addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch' && !isTouch()) setTouch(true); }, { capture: true });
  input.onPress = () => { if (isTouch()) { setTouch(false); input.onClear(); } };

  /* 搖桿：在左下區域按哪裡，底座就移到哪裡 */
  const zone = $('stick-zone'), base = $('stick'), knob = $('knob');
  let id = null, cx = 0, cy = 0, R = 1;
  const move = (e) => {
    let x = (e.clientX - cx) / R, y = (e.clientY - cy) / R; const m = Math.hypot(x, y); if (m > 1) { x /= m; y /= m; }
    knob.style.transform = `translate(${x * R}px,${y * R}px)`;
    input.stick.x = curve(x, TOUCH.curveX); input.stick.y = curve(-y, TOUCH.curveY); // 往上推＝往上飛，和 W 一樣
  };
  const drop = () => { id = null; input.stick.x = input.stick.y = 0; knob.style.transform = base.style.transform = ''; base.classList.remove('on'); };
  zone.addEventListener('pointerdown', (e) => {
    if (id !== null || !input.on || e.button > 0) return; e.preventDefault(); id = e.pointerId;
    base.style.transform = ''; const b = base.getBoundingClientRect(), z = zone.getBoundingClientRect(), h = b.width / 2, edge = h + 8;
    R = h * 0.72; cx = Math.max(z.left + edge, Math.min(z.right - h * 0.4, e.clientX)); cy = Math.max(z.top + h * 0.4, Math.min(z.bottom - edge, e.clientY));
    base.style.transform = `translate(${cx - b.left - h}px,${cy - b.top - h}px)`; base.classList.add('on'); move(e);
  });

  /* 加速、減速：按住有效，放開恢復 */
  const held = new Map(); // 手指 → 按鈕
  for (const b of document.querySelectorAll('[data-hold]')) b.addEventListener('pointerdown', (e) => {
    if (!input.on || e.button > 0) return; e.preventDefault(); held.set(e.pointerId, b); b.classList.add('on'); input.hold(b.dataset.hold, true);
  });
  const release = (pid) => { const b = held.get(pid); if (!b) return; held.delete(pid); if (![...held.values()].includes(b)) { b.classList.remove('on'); input.hold(b.dataset.hold, false); } };

  addEventListener('pointermove', (e) => { if (e.pointerId === id) move(e); });
  for (const t of ['pointerup', 'pointercancel']) addEventListener(t, (e) => { if (e.pointerId === id) drop(); release(e.pointerId); });
  input.onClear = () => { drop(); for (const pid of [...held.keys()]) release(pid); };
  // iPhone 不完全照 touch-action 走，雙指縮放要另外擋
  addEventListener('gesturestart', (e) => { if (input.on) e.preventDefault(); }, { passive: false });
}
