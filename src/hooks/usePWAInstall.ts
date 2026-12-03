import { useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const INSTALLED_STORAGE_KEY = 'frigogest_pwa_installed';

function checkStandaloneDisplayMode(): boolean {
  if (typeof window === 'undefined') return false;
  const displayModes = ['standalone', 'minimal-ui', 'fullscreen', 'window-controls-overlay'];
  const matchesMode = displayModes.some((mode) =>
    window.matchMedia(`(display-mode: ${mode})`).matches
  );
  const navigatorStandalone =
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;
  const androidAppReferrer =
    typeof document !== 'undefined' && document.referrer.startsWith('android-app://');
  return matchesMode || navigatorStandalone || androidAppReferrer;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    if (checkStandaloneDisplayMode()) return true;
    try {
      return window.localStorage.getItem(INSTALLED_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    const syncInstalledState = () => {
      const standalone = checkStandaloneDisplayMode();
      if (standalone) {
        setIsInstalled(true);
        try {
          window.localStorage.setItem(INSTALLED_STORAGE_KEY, '1');
        } catch {
          // ignore
        }
      }
    };

    syncInstalledState();

    // Check installed related apps API when supported by Chromium
    const navWithApps = window.navigator as Navigator & {
      getInstalledRelatedApps?: () => Promise<Array<{ platform?: string; url?: string }>>;
    };
    if (typeof navWithApps.getInstalledRelatedApps === 'function') {
      navWithApps
        .getInstalledRelatedApps()
        .then((apps) => {
          if (Array.isArray(apps) && apps.length > 0) {
            setIsInstalled(true);
            try {
              window.localStorage.setItem(INSTALLED_STORAGE_KEY, '1');
            } catch {
              // ignore
            }
          }
        })
        .catch(() => {
          // ignore
        });
    }

    const userAgent = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(userAgent));

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      // If the browser fires beforeinstallprompt, the app is not currently installed
      try {
        window.localStorage.removeItem(INSTALLED_STORAGE_KEY);
      } catch {
        // ignore
      }
      setIsInstalled(false);
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
      try {
        window.localStorage.setItem(INSTALLED_STORAGE_KEY, '1');
      } catch {
        // ignore
      }
    };

    const mql = window.matchMedia('(display-mode: standalone)');
    const handleDisplayChange = () => syncInstalledState();
    mql.addEventListener?.('change', handleDisplayChange);

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      mql.removeEventListener?.('change', handleDisplayChange);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      try {
        window.localStorage.setItem(INSTALLED_STORAGE_KEY, '1');
      } catch {
        // ignore
      }
      return true;
    }
    return false;
  };

  return {
    isInstallable: !!deferredPrompt,
    isInstalled,
    isIOS,
    install,
  };
}
