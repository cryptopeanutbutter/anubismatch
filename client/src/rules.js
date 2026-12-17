// The 3-step rules, used in the menu pop-up, the in-round "?" pop-up and the 5s countdown.
import { scarab } from './art.js';
import { sfx } from './sound.js';

const mt = (l, cls = '') => `<span class="mt ${cls}">${l}</span>`;

export function rulesSteps() {
  return `
  <ol class="rules">
    <li><div class="ill">${mt('A')}<span class="arr">➜</span>${mt('A', 'dash')}</div>
      <p><b>Drag the stones</b> anywhere on the board.</p></li>
    <li><div class="ill">${mt('C', 'ok')}${mt('A', 'ok')}${mt('T', 'ok')}</div>
      <p><b>Spell words</b> of 3+ letters, reading → across or ↓ down.</p></li>
    <li><div class="ill">${mt('?', 'sand')}<span class="arr">⛏</span>${mt('Z')}</div>
      <p><b>Dig out sandy stones</b> by making words right next to them.</p></li>
    <li><div class="ill">${mt(`${scarab('mt-scarab')}Q`, 'gold')}<span class="x2">×2</span></div>
      <p><b>Score big</b> with long words, rare letters, fast combos and the golden scarab.</p></li>
  </ol>`;
}

// Modal pop-up with a close button. onMore (optional) shows a "More details" link.
export function openRules({ onClose, onMore } = {}) {
  const el = document.createElement('div');
  el.className = 'modal-back';
  el.innerHTML = `
    <div class="modal" role="dialog" aria-modal="true" aria-label="How to play">
      <button class="modal-x" aria-label="Close">✕</button>
      <h2>How to play</h2>
      ${rulesSteps()}
      ${onMore ? '<button class="link" data-more>More details (letter values, multipliers)</button>' : ''}
    </div>`;
  document.body.appendChild(el);
  const close = () => { el.remove(); document.removeEventListener('keydown', esc); onClose?.(); };
  const esc = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', esc);
  el.querySelector('.modal-x').onclick = () => { sfx.click(); close(); };
  el.addEventListener('click', (e) => { if (e.target === el) close(); });
  el.querySelector('[data-more]')?.addEventListener('click', () => { sfx.click(); el.remove(); document.removeEventListener('keydown', esc); onMore(); });
  return close;
}
