interface LogoProps {
  className?: string;
  showText?: boolean;
  darkText?: boolean;
  variant?: 'horizontal' | 'stacked' | 'icon';
  size?: 'sm' | 'md' | 'lg';
}

const FAVICON_SVG_PATH = '/assets/aistudio/gemini-svg__2__7d8f3102.svg';
const HORIZONTAL_SVG_PATH = '/assets/aistudio/gemini-svg__1__1bc5ba28.svg';
const STACKED_SVG_PATH = '/assets/aistudio/gemini-svg_19dd841d.svg';

export function FrigoGestLogo({
  className = '',
  showText = true,
  darkText = true,
  variant = 'horizontal',
  size = 'md',
}: LogoProps) {
  const effectiveVariant = !showText ? 'icon' : variant;

  const iconBoxSize =
    size === 'sm'
      ? 'w-7 h-7 rounded-lg p-1'
      : size === 'lg'
      ? 'w-11 h-11 rounded-xl p-1.5'
      : 'w-8 h-8 rounded-[10px] p-1';

  const horizontalImgHeight =
    size === 'sm' ? 'h-7' : size === 'lg' ? 'h-10' : 'h-8 sm:h-9';

  const textSize =
    size === 'sm' ? 'text-base' : size === 'lg' ? 'text-xl' : 'text-lg';

  if (effectiveVariant === 'icon') {
    return (
      <span className={`inline-flex items-center justify-center select-none shrink-0 ${className}`}>
        <span
          className={`${iconBoxSize} inline-flex items-center justify-center bg-white/95 border border-slate-200/80 dark:border-white/20 shadow-xs`}
        >
          <img
            src={FAVICON_SVG_PATH}
            alt="FrigoGest"
            className="w-full h-full object-contain"
          />
        </span>
      </span>
    );
  }

  if (effectiveVariant === 'stacked') {
    if (!darkText) {
      return (
        <div className={`inline-flex flex-col items-center gap-2.5 select-none ${className}`}>
          <span className="w-14 h-14 rounded-2xl bg-white/95 p-2 shadow-sm ring-1 ring-white/20 inline-flex items-center justify-center">
            <img
              src={FAVICON_SVG_PATH}
              alt="FrigoGest"
              className="w-full h-full object-contain"
            />
          </span>
          <span className="font-display text-2xl font-bold tracking-tight whitespace-nowrap text-white">
            Frigo<span className="font-semibold text-[#22D3EE]">Gest</span>
          </span>
        </div>
      );
    }

    return (
      <div className={`inline-flex flex-col items-center select-none ${className}`}>
        <img
          src={STACKED_SVG_PATH}
          alt="FrigoGest"
          className="h-24 w-auto object-contain dark:hidden"
        />
        <div className="hidden dark:inline-flex flex-col items-center gap-2.5">
          <span className="w-14 h-14 rounded-2xl bg-white/95 p-2 shadow-sm ring-1 ring-white/20 inline-flex items-center justify-center">
            <img
              src={FAVICON_SVG_PATH}
              alt="FrigoGest"
              className="w-full h-full object-contain"
            />
          </span>
          <span className="font-display text-2xl font-bold tracking-tight whitespace-nowrap text-white">
            Frigo<span className="font-semibold text-[#22D3EE]">Gest</span>
          </span>
        </div>
      </div>
    );
  }

  if (!darkText) {
    return (
      <span className={`inline-flex items-center gap-2.5 select-none whitespace-nowrap shrink-0 ${className}`}>
        <span
          className={`${iconBoxSize} inline-flex items-center justify-center bg-white/95 ring-1 ring-white/20 shadow-xs shrink-0`}
        >
          <img
            src={FAVICON_SVG_PATH}
            alt=""
            aria-hidden="true"
            className="w-full h-full object-contain"
          />
        </span>
        <span className={`font-display ${textSize} font-bold tracking-tight text-white whitespace-nowrap`}>
          Frigo<span className="font-semibold text-[#22D3EE]">Gest</span>
        </span>
      </span>
    );
  }

  return (
    <span className={`inline-flex items-center select-none whitespace-nowrap shrink-0 ${className}`}>
      <img
        src={HORIZONTAL_SVG_PATH}
        alt="FrigoGest"
        className={`${horizontalImgHeight} w-auto object-contain dark:hidden`}
      />
      <span className="hidden dark:inline-flex items-center gap-2.5">
        <span
          className={`${iconBoxSize} inline-flex items-center justify-center bg-white/95 ring-1 ring-white/20 shadow-xs shrink-0`}
        >
          <img
            src={FAVICON_SVG_PATH}
            alt=""
            aria-hidden="true"
            className="w-full h-full object-contain"
          />
        </span>
        <span className={`font-display ${textSize} font-bold tracking-tight text-white whitespace-nowrap`}>
          Frigo<span className="font-semibold text-[#22D3EE]">Gest</span>
        </span>
      </span>
    </span>
  );
}

export const AquaGestLogo = FrigoGestLogo;
