// Our own line icons for the player, drawn on a 20 px grid.

const make = (path, { fill = false, width = 1.5 } = {}) =>
  function PlayerIcon({ size = 16 }) {
    return (
      <svg width={size} height={size} viewBox="0 0 20 20" fill={fill ? "currentColor" : "none"} stroke="currentColor" strokeWidth={fill ? 0 : width} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={path} />
      </svg>
    );
  };

export const MenuIcon = make("M4 6h12M4 10h12M4 14h12");
export const PlayIcon = make("M6 3.5v13l10.5-6.5z", { fill: true });
export const PauseIcon = make("M5.5 4h3.2v12H5.5zM11.3 4h3.2v12h-3.2z", { fill: true });
export const PrevFrameIcon = make("M5 5v10M15 5l-7 5 7 5z");
export const NextFrameIcon = make("M15 5v10M5 5l7 5-7 5z");
export const SafeIcon = make("M3 4h14v12H3zM6 7h8v6H6z");
export const ZoomIcon = make("M8.5 3.5a5 5 0 1 0 0 10a5 5 0 1 0 0-10zM12.3 12.3L17 17M6.5 8.5h4M8.5 6.5v4");
export const FullIcon = make("M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4", { width: 1.8 });
export const ExitFullIcon = make("M7 3v4H3M17 7h-4V3M13 17v-4h4M3 13h4v4", { width: 1.8 });
export const VolumeIcon = make("M3 8h3l4-3.5v11L6 12H3zM13 7.5a3.5 3.5 0 0 1 0 5M15.2 5.5a6.5 6.5 0 0 1 0 9");
export const MutedIcon = make("M3 8h3l4-3.5v11L6 12H3zM13 8l4 4M17 8l-4 4");
export const CheckIcon = make("M4 10.5l4 4 8-9");
export const MinusIcon = make("M5 10h10");
export const PlusIcon = make("M5 10h10M10 5v10");
export const CloseIcon = make("M5 5l10 10M15 5L5 15", { width: 2.2 });
export const RotateIcon = make("M15.5 10a5.5 5.5 0 1 1-1.8-4M14 2.5v4h-4", { width: 2 });
