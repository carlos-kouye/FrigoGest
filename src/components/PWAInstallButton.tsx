import { Download, Share, Smartphone, X } from 'lucide-react';
import { useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';

interface PWAInstallButtonProps {
  variant?: 'navbar' | 'hero' | 'cta' | 'sidebar' | 'mobile-menu';
  className?: string;
}

export function PWAInstallButton({ variant = 'hero', className = '' }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [guideOpen, setGuideOpen] = useState(false);

  if (isInstalled) {
    return null;
  }

  // Keep the top navbar sleek unless native prompt or iOS install is directly available
  if (variant === 'navbar' && !isInstallable && !isIOS) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setGuideOpen(true);
  };

  const buttonClasses = (() => {
    switch (variant) {
      case 'navbar':
        return 'inline-flex items-center gap-1.5 px-3 py-2 text-xs sm:text-sm font-semibold text-teal-800 dark:text-teal-200 bg-teal-50 dark:bg-teal-950/70 border border-teal-200 dark:border-teal-800 rounded-lg hover:bg-teal-100 dark:hover:bg-teal-900/70 transition-colors whitespace-nowrap shrink-0 cursor-pointer';
      case 'cta':
        return 'w-full sm:w-auto px-6 py-3.5 text-sm font-semibold text-white bg-teal-600/90 hover:bg-teal-500 border border-teal-400/40 rounded-lg transition-colors inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap';
      case 'sidebar':
        return 'w-full flex items-center gap-2 px-3 py-2 rounded-lg text-teal-200 bg-teal-500/15 hover:bg-teal-500/25 border border-teal-400/25 transition-colors text-xs font-medium cursor-pointer whitespace-nowrap';
      case 'mobile-menu':
        return 'w-full py-2.5 px-4 text-sm font-semibold text-teal-800 dark:text-teal-200 bg-teal-50 dark:bg-teal-950/70 border border-teal-200 dark:border-teal-800 rounded-lg inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap';
      case 'hero':
      default:
        return 'px-4 sm:px-5 py-2.5 sm:py-3.5 text-xs sm:text-sm font-semibold text-teal-100 bg-teal-500/20 border border-teal-400/45 rounded-lg hover:bg-teal-500/30 transition-colors whitespace-nowrap backdrop-blur-sm inline-flex items-center justify-center gap-1.5 sm:gap-2 cursor-pointer';
    }
  })();

  const label = variant === 'navbar' ? 'Installer' : 'Installer l’application';

  return (
    <>
      <button type="button" onClick={handleClick} className={`${buttonClasses} ${className}`}>
        <Download className="w-4 h-4 shrink-0" />
        <span>{label}</span>
      </button>

      {guideOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-xs p-4"
          onClick={() => setGuideOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0B1C33] border border-slate-200 dark:border-slate-700 p-6 shadow-2xl text-left"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="w-11 h-11 rounded-xl bg-white border border-slate-200 p-1.5 shrink-0 inline-flex items-center justify-center shadow-xs">
                  <img
                    src="/assets/aistudio/gemini-svg__2__7d8f3102.svg"
                    alt="FrigoGest"
                    className="w-full h-full object-contain"
                  />
                </span>
                <div>
                  <h3 className="font-display text-lg font-bold text-[#0B1F3A] dark:text-white">
                    Installer FrigoGest sur votre appareil
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Application Web Progressive (sans passer par le Play Store)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                aria-label="Fermer"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="mt-5 space-y-3 text-sm text-slate-700 dark:text-slate-200">
                <li className="flex items-start gap-2.5">
                  <span className="w-6 h-6 rounded-md bg-teal-50 dark:bg-teal-950 text-teal-700 dark:text-teal-300 font-mono text-xs font-bold flex items-center justify-center shrink-0">
                    1
                  </span>
                  <span>
                    Appuyez sur le bouton{' '}
                    <strong className="inline-flex items-center gap-1 font-semibold text-[#0B1F3A] dark:text-white">
                      Partager <Share className="w-3.5 h-3.5" />
                    </strong>{' '}
                    dans la barre de Safari.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="w-6 h-6 rounded-md bg-teal-50 dark:bg-teal-950 text-teal-700 dark:text-teal-300 font-mono text-xs font-bold flex items-center justify-center shrink-0">
                    2
                  </span>
                  <span>
                    Faites défiler vers le bas et choisissez{' '}
                    <strong className="font-semibold text-[#0B1F3A] dark:text-white">
                      Sur l’écran d’accueil
                    </strong>
                    .
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="w-6 h-6 rounded-md bg-teal-50 dark:bg-teal-950 text-teal-700 dark:text-teal-300 font-mono text-xs font-bold flex items-center justify-center shrink-0">
                    3
                  </span>
                  <span>Validez : l’icône FrigoGest s’ajoute à côté de vos autres applications.</span>
                </li>
              </ol>
            ) : (
              <div className="mt-5 space-y-3 text-sm text-slate-700 dark:text-slate-200">
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#081528] border border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="flex items-center gap-2 font-semibold text-[#0B1F3A] dark:text-white text-xs uppercase tracking-wider">
                    <Smartphone className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                    <span>Sur Android (Chrome)</span>
                  </div>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    Ouvrez le menu <strong>⋮</strong> en haut à droite du navigateur, puis appuyez sur{' '}
                    <strong>« Installer l’application »</strong> ou <strong>« Ajouter à l’écran d’accueil »</strong>.
                  </p>
                </div>

                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#081528] border border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="font-semibold text-[#0B1F3A] dark:text-white text-xs uppercase tracking-wider">
                    Sur ordinateur (Chrome / Edge)
                  </div>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    Cliquez sur l’icône d’installation à droite de la barre d’adresse (ou dans le menu{' '}
                    <strong>⋮ → Enregistrer et partager → Installer FrigoGest</strong>).
                  </p>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => setGuideOpen(false)}
              className="mt-5 w-full py-2.5 rounded-lg bg-[#0B1F3A] dark:bg-teal-600 hover:bg-[#132D52] dark:hover:bg-teal-500 text-sm font-semibold text-white transition-colors cursor-pointer"
            >
              Compris
            </button>
          </div>
        </div>
      )}
    </>
  );
}
