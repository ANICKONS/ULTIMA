/**
 * 160 px header band with the game art fading into the page background. The layers are stacked
 * in one grid cell, so nothing is absolutely positioned.
 * @param {{ backdrop: string, title: string, subtitle: string, action: any }} props
 */
export function ProjectsHero({ backdrop, title, subtitle, action }) {
  return (
    <div className="grid h-40 grid-cols-1 grid-rows-1 overflow-hidden">
      <img
        src={backdrop}
        alt=""
        decoding="async"
        className="col-start-1 row-start-1 h-full w-full object-cover object-[center_28%] opacity-35"
      />
      {/* `relative` paints these layers above the image, which gets its own stacking context from opacity. */}
      <div aria-hidden className="relative col-start-1 row-start-1 bg-gradient-to-r from-bg/80 via-bg/20 to-bg/0" />
      <div aria-hidden className="relative col-start-1 row-start-1 bg-gradient-to-b from-bg/0 via-bg/30 to-bg" />
      <div className="relative col-start-1 row-start-1 mx-auto flex w-full max-w-[1200px] items-end justify-between gap-6 px-8 pb-5">
        <div className="min-w-0">
          <h1 className="text-display text-fg">{title}</h1>
          <p className="mt-1 truncate text-body-lg text-fg-2">{subtitle}</p>
        </div>
        <div className="shrink-0">{action}</div>
      </div>
    </div>
  )
}
