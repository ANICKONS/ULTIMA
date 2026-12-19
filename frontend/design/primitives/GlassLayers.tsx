/**
 * Слои стеклянной кнопки (`.chip-glass`): неподвижное размытие и подсветка наведения.
 * Ставится первым ребёнком кнопки с классом `chip-glass`.
 */
export function GlassLayers() {
  return (
    <>
      <span className="chip-glass-layer" aria-hidden />
      <span className="chip-glass-hover" aria-hidden />
    </>
  );
}
