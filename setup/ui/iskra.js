// Искра — помощница ULTIMA: четырёхлучевая звезда из знака программы внутри его разомкнутого
// кольца с иглой. Настроения: idle (моргает), happy (шаг сделан), think (идёт работа),
// wink (совет), wow (удивлена, ошибка), sad (человек уходит). Анимации — в setup.css (.iskra-*).
'use strict';

(() => {
  const INK = '#17151f';
  const CHEEK = '#f0abfc';

  const cheeks = (opacity, y = 66) =>
    `<circle cx="47" cy="${y}" r="2.6" fill="${CHEEK}" opacity="${opacity}"/>` +
    `<circle cx="73" cy="${y}" r="2.6" fill="${CHEEK}" opacity="${opacity}"/>`;

  const FACES = {
    idle:
      `<g class="iskra-blink"><rect x="51" y="53" width="5.5" height="10" rx="2.75" fill="${INK}"/>` +
      `<rect x="63.5" y="53" width="5.5" height="10" rx="2.75" fill="${INK}"/></g>` +
      cheeks(0.55),
    happy:
      `<path d="M50.5 60 Q53.5 55 56.5 60" fill="none" stroke="${INK}" stroke-width="2.6" stroke-linecap="round"/>` +
      `<path d="M63.5 60 Q66.5 55 69.5 60" fill="none" stroke="${INK}" stroke-width="2.6" stroke-linecap="round"/>` +
      `<path d="M56.5 66 Q60 69.5 63.5 66" fill="none" stroke="${INK}" stroke-width="2.2" stroke-linecap="round"/>` +
      cheeks(0.7, 65),
    think:
      `<rect x="54" y="52" width="5" height="9" rx="2.5" fill="${INK}"/>` +
      `<rect x="65.5" y="52" width="5" height="9" rx="2.5" fill="${INK}"/>` +
      `<path d="M57 67 L63 66" fill="none" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>` +
      `<g class="iskra-dots"><circle cx="74" cy="47" r="1.6" fill="#fff" opacity=".85"/>` +
      `<circle cx="79" cy="41.5" r="2.2" fill="#fff" opacity=".65"/>` +
      `<circle cx="84.5" cy="35.5" r="2.8" fill="#fff" opacity=".45"/></g>`,
    wink:
      `<rect x="51" y="53" width="5.5" height="10" rx="2.75" fill="${INK}"/>` +
      `<path d="M63.5 59 Q66.5 56 69.5 59" fill="none" stroke="${INK}" stroke-width="2.6" stroke-linecap="round"/>` +
      `<path d="M55.5 66 Q60 70 64.5 66" fill="none" stroke="${INK}" stroke-width="2.2" stroke-linecap="round"/>` +
      cheeks(0.6),
    wow:
      `<circle cx="53.5" cy="57" r="3.6" fill="${INK}"/><circle cx="66.5" cy="57" r="3.6" fill="${INK}"/>` +
      `<ellipse cx="60" cy="67" rx="2.6" ry="3.2" fill="${INK}"/>`,
    // Грустит: брови домиком, уголки рта вниз (человек уходит).
    sad:
      `<path d="M50 52.5 L56.5 50.5" fill="none" stroke="${INK}" stroke-width="1.8" stroke-linecap="round"/>` +
      `<path d="M63.5 50.5 L70 52.5" fill="none" stroke="${INK}" stroke-width="1.8" stroke-linecap="round"/>` +
      `<rect x="51.5" y="55" width="5" height="8" rx="2.5" fill="${INK}"/>` +
      `<rect x="63.5" y="55" width="5" height="8" rx="2.5" fill="${INK}"/>` +
      `<path d="M56.5 69 Q60 66 63.5 69" fill="none" stroke="${INK}" stroke-width="2.2" stroke-linecap="round"/>` +
      cheeks(0.4),
  };

  const DEFS =
    '<defs>' +
    '<radialGradient id="iskra-body" cx="50%" cy="42%" r="60%">' +
    '<stop offset="0%" stop-color="#ffffff"/><stop offset="70%" stop-color="#e9e3ff"/>' +
    '<stop offset="100%" stop-color="#c4b5fd"/></radialGradient>' +
    '<filter id="iskra-glow" x="-50%" y="-50%" width="200%" height="200%">' +
    '<feGaussianBlur stdDeviation="4" result="b"/>' +
    '<feColorMatrix in="b" type="matrix" values="0 0 0 0 0.65  0 0 0 0 0.55  0 0 0 0 0.98  0 0 0 0.9 0"/>' +
    '<feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter>' +
    '</defs>';

  // Кольцо знака с разрывом и игла, как на логотипе.
  const FRAME =
    '<g class="iskra-ring"><circle cx="60" cy="60" r="47" fill="none" stroke="rgba(255,255,255,0.55)" ' +
    'stroke-width="2.2" stroke-dasharray="232 63" stroke-linecap="round" transform="rotate(-150 60 60)"/></g>' +
    '<line x1="92" y1="28" x2="112" y2="8" stroke="rgba(255,255,255,0.7)" stroke-width="2.4" stroke-linecap="round"/>' +
    '<line x1="28" y1="92" x2="16" y2="104" stroke="rgba(255,255,255,0.5)" stroke-width="2" stroke-linecap="round"/>';

  const SPARK =
    '<path d="M60 14 C63 40 70 54 104 60 C70 66 63 80 60 106 C57 80 50 66 16 60 C50 54 57 40 60 14 Z" ' +
    'fill="url(#iskra-body)" filter="url(#iskra-glow)"/>';

  function svg(mood) {
    const face = FACES[mood] ?? FACES.idle;
    return (
      `<svg viewBox="0 0 120 120" class="iskra-svg" data-mood="${mood}" aria-hidden="true">` +
      DEFS +
      FRAME +
      `<g class="iskra-float">${SPARK}${face}</g></svg>`
    );
  }

  window.Iskra = { svg, moods: Object.keys(FACES) };
})();
