import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Boxes,
  CheckCircle2,
  CloudOff,
  Fish,
  Globe,
  LayoutDashboard,
  LogOut,
  Menu,
  MoreHorizontal,
  RefreshCw,
  ShieldCheck,
  ShoppingCart,
  Store as StoreIcon,
  Trash2,
  Truck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { ROLE_LABELS, apiFetch, formatDateFr, getAuthToken, setActiveStoreId, setAuthToken, setUnauthorizedHandler } from './api/client.ts';
import { AdminModule } from './components/AdminModule.tsx';
import { FrigoGestLogo } from './components/AquaGestLogo.tsx';
import { AuthScreen } from './components/AuthScreen.tsx';
import { CatalogModule } from './components/CatalogModule.tsx';
import { CustomersModule } from './components/CustomersModule.tsx';
import { DashboardModule } from './components/DashboardModule.tsx';
import { FinanceModule } from './components/FinanceModule.tsx';
import { useOnlineStatus } from './components/OfflineIndicator.tsx';
import { OrdersModule } from './components/OrdersModule.tsx';
import { PosModule } from './components/PosModule.tsx';
import { PublicInvoicePage } from './components/PublicInvoicePage.tsx';
import { PWAInstallButton } from './components/PWAInstallButton.tsx';
import { ReportsExcelModule } from './components/ReportsExcelModule.tsx';
import { StocksModule } from './components/StocksModule.tsx';
import { SuperAdminModule } from './components/SuperAdminModule.tsx';
import { useToast } from './components/Toast.tsx';
import { VitrinePage } from './components/VitrinePage.tsx';
import {
  OFFLINE_QUEUE_EVENT,
  type OfflineQueueItem,
  cacheAuthProfile,
  clearCachedAuthProfile,
  getCachedAuthProfile,
  getOfflineQueue,
  isOfflineOrNetworkError,
  removeOfflineQueueItem,
  retryFailedOfflineItems,
  syncOfflineQueue,
} from './lib/offlineSync.ts';
import { ThemeToggle } from './theme.tsx';
import type { Store, SubscriptionPlan, User } from './types.ts';

type AppView = 'vitrine' | 'auth' | 'app' | 'super-admin';

interface NavItem {
  id: string;
  label: string;
  shortLabel: string;
  perm: string;
  icon: typeof LayoutDashboard;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Tableau de bord', shortLabel: 'Accueil', perm: 'dashboard.view', icon: LayoutDashboard },
  { id: 'pos', label: 'Caisse & Ventes', shortLabel: 'Caisse', perm: 'sales.pos', icon: ShoppingCart },
  { id: 'catalog', label: 'Catalogue produits', shortLabel: 'Catalogue', perm: 'products.view', icon: Fish },
  { id: 'stocks', label: 'Stocks & Inventaires', shortLabel: 'Stocks', perm: 'stocks.view', icon: Boxes },
  { id: 'orders', label: 'Commandes & Fournisseurs', shortLabel: 'Achats', perm: 'orders.view', icon: Truck },
  { id: 'finance', label: 'Recettes, Écarts & Dépenses', shortLabel: 'Finances', perm: 'variances.view', icon: Wallet },
  { id: 'customers', label: 'Clients, Crédits & Fidélité', shortLabel: 'Clients', perm: 'customers.view', icon: Users },
  { id: 'reports', label: 'Rapports & Excel', shortLabel: 'Excel', perm: 'reports.view', icon: BarChart3 },
  { id: 'admin', label: 'Administration', shortLabel: 'Admin', perm: 'admin.manage', icon: ShieldCheck },
];

const BUSINESS_TYPES = [
  'Poissonnerie de détail',
  'Dépôt frigorifique & chambre froide',
  'Grossiste / Demi-gros produits congelés',
  'Distributeur Hôtels & Restaurants',
];

export default function App() {
  const toast = useToast();
  const isOnline = useOnlineStatus();
  const [factureToken, setFactureToken] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const raw = new URLSearchParams(window.location.search).get('facture');
    return raw && raw.trim() ? raw.trim() : null;
  });
  const [view, setView] = useState<AppView>('vitrine');
  const [authMode, setAuthMode] = useState<'register' | 'login'>('register');
  const [authPlan, setAuthPlan] = useState<SubscriptionPlan>('decouverte');
  const [authStatus, setAuthStatus] = useState<{ defaultStoreName: string; currency: string }>({
    defaultStoreName: 'Ma Poissonnerie',
    currency: 'FCFA',
  });
  const [user, setUser] = useState<User | null>(null);
  const [stores, setStores] = useState<Store[]>([]);
  const [activeTab, setActiveTab] = useState('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const mainScrollRef = useRef<HTMLElement>(null);

  // Offline queue & sync state
  const [offlineQueue, setOfflineQueue] = useState<OfflineQueueItem[]>(() => getOfflineQueue());
  const [syncingQueue, setSyncingQueue] = useState(false);
  const [showQueueModal, setShowQueueModal] = useState(false);

  // Onboarding setup state
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [setupSaving, setSetupSaving] = useState(false);
  const [setupForm, setSetupForm] = useState({
    storeName: '',
    businessType: BUSINESS_TYPES[0],
    phone: '',
    address: '',
    currency: 'FCFA',
  });

  async function checkStatus() {
    try {
      const res = await apiFetch<{ defaultStoreName: string; currency: string }>('/auth/status');
      setAuthStatus(res);
    } catch {
      // keep defaults
    }
  }

  async function loadStores(currentUser?: User | null): Promise<Store[]> {
    try {
      const res = await apiFetch<{ stores: Store[] }>('/stores');
      setStores(res.stores);
      if (currentUser) {
        cacheAuthProfile(currentUser, res.stores);
      }
      return res.stores;
    } catch {
      return [];
    }
  }

  async function runOfflineSync(silentIfEmpty = true) {
    const token = getAuthToken();
    const pending = getOfflineQueue().filter((i) => i.status === 'pending');
    if (!token || !navigator.onLine || pending.length === 0) {
      if (!silentIfEmpty && pending.length === 0) {
        toast.info('Aucune opération en attente.');
      }
      return;
    }
    setSyncingQueue(true);
    try {
      const result = await syncOfflineQueue(token);
      setOfflineQueue(getOfflineQueue());
      if (result.synced > 0) {
        toast.success(`${result.synced} opération(s) synchronisée(s) avec le serveur.`);
      }
      if (result.failed > 0) {
        toast.error(`${result.failed} opération(s) nécessitent votre vérification (voir la file).`);
      }
    } finally {
      setSyncingQueue(false);
    }
  }

  useEffect(() => {
    const onQueueChanged = () => setOfflineQueue(getOfflineQueue());
    window.addEventListener(OFFLINE_QUEUE_EVENT, onQueueChanged);
    return () => window.removeEventListener(OFFLINE_QUEUE_EVENT, onQueueChanged);
  }, []);

  useEffect(() => {
    if (isOnline && user) {
      runOfflineSync(true);
    }
  }, [isOnline, user]);

  useEffect(() => {
    mainScrollRef.current?.scrollTo({ top: 0 });
    window.scrollTo({ top: 0 });
  }, [activeTab, user?.activeStoreId]);

  useEffect(() => {
    checkStatus();

    setUnauthorizedHandler(() => {
      clearCachedAuthProfile();
      setUser(null);
      setStores([]);
      setShowOnboarding(false);
      setAuthMode('login');
      setView('auth');
      toast.error('Session expirée ou invalide. Veuillez vous reconnecter.');
    });

    const savedToken = getAuthToken();
    if (savedToken) {
      apiFetch<{ user: User }>('/auth/me')
        .then(async (res) => {
          setUser(res.user);
          setActiveStoreId(res.user.activeStoreId);
          await loadStores(res.user);
          const params = new URLSearchParams(window.location.search);
          if (params.has('stripe_session_id') || params.has('stripe_cancelled')) {
            setActiveTab('admin');
            setView('app');
          } else {
            const firstAllowed = NAV_ITEMS.find(
              (n) => res.user.role === 'admin' || res.user.permissions.includes(n.perm)
            );
            setActiveTab(firstAllowed?.id ?? 'dashboard');
            setView('app');
          }
        })
        .catch((err) => {
          if (isOfflineOrNetworkError(err)) {
            const cached = getCachedAuthProfile();
            if (cached?.user) {
              setUser(cached.user);
              setStores(cached.stores || []);
              setActiveStoreId(cached.user.activeStoreId);
              const firstAllowed = NAV_ITEMS.find(
                (n) => cached.user.role === 'admin' || cached.user.permissions.includes(n.perm)
              );
              setActiveTab(firstAllowed?.id ?? 'dashboard');
              setView('app');
              return;
            }
          }
          setAuthToken(null);
        });
    }

    return () => {
      setUnauthorizedHandler(null);
    };
  }, []);

  function hasPerm(perm: string): boolean {
    if (!user) return false;
    return user.role === 'admin' || user.permissions.includes(perm);
  }

  function handleOpenApp(mode: 'register' | 'login' = 'register', plan: SubscriptionPlan = 'decouverte') {
    if (user) {
      setView('app');
    } else {
      setAuthMode(mode);
      setAuthPlan(plan);
      setView('auth');
    }
  }

  async function handleAuthenticated(loggedInUser: User) {
    setUser(loggedInUser);
    setActiveStoreId(loggedInUser.activeStoreId);
    const loadedStores = await loadStores(loggedInUser);
    const firstStore = loadedStores.find((s) => s.id === loggedInUser.activeStoreId) ?? loadedStores[0];

    if (loggedInUser.role === 'admin' && loggedInUser.onboarding_completed === 0) {
      setSetupForm({
        storeName: firstStore?.name || '',
        businessType: BUSINESS_TYPES[0],
        phone: firstStore?.phone || '',
        address: firstStore?.address || '',
        currency: firstStore?.currency || 'FCFA',
      });
      setShowOnboarding(true);
    } else {
      setShowOnboarding(false);
    }

    const firstAllowed = NAV_ITEMS.find(
      (n) => loggedInUser.role === 'admin' || loggedInUser.permissions.includes(n.perm)
    );
    setActiveTab(firstAllowed?.id ?? 'dashboard');
    setView('app');
  }

  async function handleCompleteOnboarding(e: React.FormEvent) {
    e.preventDefault();
    setSetupSaving(true);
    try {
      await apiFetch('/organization/setup', {
        method: 'PATCH',
        body: JSON.stringify(setupForm),
      });
      await loadStores(user);
      setUser((prev) => (prev ? { ...prev, onboarding_completed: 1 } : prev));
      setShowOnboarding(false);
      toast.success('Votre entreprise FrigoGest est configurée.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur lors de la configuration.');
    } finally {
      setSetupSaving(false);
    }
  }

  async function handleLogout() {
    try {
      await apiFetch('/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    clearCachedAuthProfile();
    setAuthToken(null);
    setUser(null);
    setStores([]);
    setShowOnboarding(false);
    setActiveTab('dashboard');
    setView('vitrine');
    toast.info('Session fermée.');
  }

  function handleSwitchStore(storeId: number) {
    if (!user) return;
    setActiveStoreId(storeId);
    const nextUser = { ...user, activeStoreId: storeId };
    setUser(nextUser);
    cacheAuthProfile(nextUser, stores);
    const target = stores.find((s) => s.id === storeId);
    if (target) toast.info(`Dépôt actif : ${target.name}`);
  }

  if (factureToken) {
    return (
      <PublicInvoicePage
        token={factureToken}
        onBackToHome={() => {
          const nextUrl = new URL(window.location.href);
          nextUrl.searchParams.delete('facture');
          window.history.replaceState({}, '', nextUrl.toString());
          setFactureToken(null);
        }}
      />
    );
  }

  if (view === 'super-admin') {
    return <SuperAdminModule onBackToVitrine={() => setView('vitrine')} />;
  }

  if (view === 'vitrine') {
    return (
      <VitrinePage
        onOpenApp={handleOpenApp}
        onOpenSuperAdmin={() => setView('super-admin')}
        isAuthenticated={Boolean(user)}
      />
    );
  }

  if (view === 'auth' || !user) {
    return (
      <AuthScreen
        key={`${authMode}-${authPlan}`}
        defaultMode={authMode}
        defaultPlan={authPlan}
        onAuthenticated={handleAuthenticated}
        onBackToVitrine={() => setView('vitrine')}
        onOpenSuperAdmin={() => setView('super-admin')}
      />
    );
  }

  const currentStore = stores.find((s) => s.id === user.activeStoreId) ?? stores[0];
  const currency = currentStore?.currency ?? authStatus.currency ?? 'FCFA';
  const visibleNav = NAV_ITEMS.filter((item) => hasPerm(item.perm));
  const currentNavLabel = NAV_ITEMS.find((n) => n.id === activeTab)?.label ?? 'Tableau de bord';
  const mobileQuickTabs = visibleNav.filter((item) =>
    ['dashboard', 'pos', 'stocks', 'customers'].includes(item.id)
  ).slice(0, 4);

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden print:h-auto print:overflow-visible bg-[#F4F7FB] dark:bg-[#060E1B] text-slate-900 dark:text-slate-100 flex flex-col lg:flex-row transition-colors duration-200">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:h-screen lg:overflow-hidden bg-[#0B1F3A] dark:bg-[#091526] border-r border-transparent dark:border-slate-800 text-slate-200 shrink-0 no-print">
        <div className="px-5 py-5 border-b border-white/10">
          <FrigoGestLogo darkText={false} />
          <p className="mt-1.5 text-[11px] text-slate-400 truncate">
            {currentStore?.name || authStatus.defaultStoreName}
          </p>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`relative w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'text-white'
                    : 'text-slate-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="sidebar-active-item"
                    transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                    className="absolute inset-0 bg-teal-600 rounded-lg pointer-events-none"
                  />
                )}
                <Icon className="w-4 h-4 shrink-0 relative z-10" />
                <span className="truncate relative z-10">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/10 space-y-2.5 text-xs">
          <div className="px-2">
            <div className="font-semibold text-white truncate">{user.full_name}</div>
            <div className="text-slate-400">{ROLE_LABELS[user.role] ?? user.role}</div>
          </div>
          <PWAInstallButton variant="sidebar" />
          <button
            type="button"
            onClick={() => setView('vitrine')}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <Globe className="w-4 h-4" />
            <span>Voir le site vitrine</span>
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-slate-300 hover:bg-red-500/20 hover:text-red-200 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>Déconnexion</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 z-50 lg:hidden flex no-print"
          >
            <motion.div
              initial={{ x: -280 }}
              animate={{ x: 0 }}
              exit={{ x: -280 }}
              transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
              className="w-72 bg-[#0B1F3A] dark:bg-[#091526] text-slate-200 flex flex-col h-full"
            >
              <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
                <FrigoGestLogo darkText={false} />
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Fermer le menu"
                  className="p-2 text-slate-300 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="px-5 py-2.5 bg-white/5 border-b border-white/10 text-xs">
                <div className="font-semibold text-white truncate">{currentStore?.name || authStatus.defaultStoreName}</div>
                <div className="text-slate-400 truncate">
                  {user.full_name} · {ROLE_LABELS[user.role] ?? user.role}
                </div>
              </div>
              <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
                {visibleNav.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActiveTab(item.id);
                        setMobileMenuOpen(false);
                      }}
                      className={`w-full flex items-center gap-3 px-3.5 py-3 rounded-lg text-xs font-medium cursor-pointer ${
                        active ? 'bg-teal-600 text-white' : 'text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </nav>
              <div className="p-4 border-t border-white/10 space-y-2 text-xs">
                <PWAInstallButton variant="sidebar" />
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setView('vitrine');
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2.5 rounded-lg text-slate-300 hover:bg-white/10 cursor-pointer"
                >
                  <Globe className="w-4 h-4" />
                  <span>Site vitrine</span>
                </button>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="w-full flex items-center gap-2 px-3 py-2.5 rounded-lg text-red-300 hover:bg-red-500/20 cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Déconnexion</span>
                </button>
              </div>
            </motion.div>
            <div className="flex-1 bg-slate-900/60" onClick={() => setMobileMenuOpen(false)} />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 lg:h-screen lg:overflow-hidden print:h-auto print:overflow-visible">
        <header className="sticky top-0 z-20 lg:static shrink-0 bg-white/95 dark:bg-[#091526]/95 backdrop-blur border-b border-slate-200 dark:border-slate-800 px-4 sm:px-5 py-3 flex items-center justify-between gap-3 no-print">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Ouvrir le menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <FrigoGestLogo variant="icon" size="sm" className="lg:hidden" />
            <div className="text-sm text-slate-500 dark:text-slate-400 truncate">
              <span className="hidden sm:inline">FrigoGest</span>
              <span className="hidden sm:inline mx-2">/</span>
              <span className="font-semibold text-[#0B1F3A] dark:text-white">{currentNavLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {user.role === 'admin' && stores.length > 1 && (
              <select
                value={user.activeStoreId}
                onChange={(e) => handleSwitchStore(Number(e.target.value))}
                className="max-w-[140px] sm:max-w-none px-2.5 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg bg-slate-50 dark:bg-[#0B172A] text-slate-900 dark:text-slate-100"
              >
                {stores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            )}
            <ThemeToggle />
            <span className="hidden md:inline text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
              {user.full_name} · {ROLE_LABELS[user.role] ?? user.role}
            </span>
          </div>
        </header>

        <main ref={mainScrollRef} className="flex-1 p-4 sm:p-5 lg:p-8 pb-24 lg:pb-8 lg:overflow-y-auto print:overflow-visible w-full">
          <div className="max-w-[1440px] w-full mx-auto">
          {/* Offline / Sync Queue Banner */}
          {(!isOnline || offlineQueue.length > 0) && (
            <div
              role="status"
              className={`mb-5 rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs no-print ${
                !isOnline
                  ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-950 dark:text-amber-100'
                  : offlineQueue.some((q) => q.status === 'failed')
                  ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800 text-red-900 dark:text-red-100'
                  : 'bg-teal-50 dark:bg-teal-950/40 border-teal-200 dark:border-teal-800 text-teal-950 dark:text-teal-100'
              }`}
            >
              <div className="flex items-start sm:items-center gap-2.5">
                {!isOnline ? (
                  <CloudOff className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5 sm:mt-0" />
                ) : offlineQueue.some((q) => q.status === 'failed') ? (
                  <AlertTriangle className="w-4 h-4 shrink-0 text-red-600 dark:text-red-400 mt-0.5 sm:mt-0" />
                ) : (
                  <RefreshCw className={`w-4 h-4 shrink-0 text-teal-600 dark:text-teal-400 ${syncingQueue ? 'animate-spin' : ''}`} />
                )}
                <div>
                  <span className="font-semibold block sm:inline">
                    {!isOnline
                      ? 'Mode hors connexion actif'
                      : offlineQueue.some((q) => q.status === 'failed')
                      ? 'Synchronisation partielle — action requise'
                      : 'Opérations en attente d’envoi'}
                  </span>
                  <span className="sm:ml-2 opacity-90">
                    {!isOnline
                      ? 'Vos ventes, mouvements et encaissements sont sauvegardés sur cet appareil.'
                      : `${offlineQueue.filter((q) => q.status === 'pending').length} en attente · ${
                          offlineQueue.filter((q) => q.status === 'failed').length
                        } en conflit`}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {isOnline && offlineQueue.some((q) => q.status === 'pending') && (
                  <button
                    type="button"
                    disabled={syncingQueue}
                    onClick={() => runOfflineSync(false)}
                    className="px-3 py-1.5 text-xs font-semibold text-white bg-teal-600 hover:bg-teal-700 rounded-lg inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncingQueue ? 'animate-spin' : ''}`} />
                    <span>{syncingQueue ? 'Envoi...' : 'Synchroniser maintenant'}</span>
                  </button>
                )}
                {offlineQueue.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowQueueModal(true)}
                    className="px-3 py-1.5 text-xs font-semibold bg-white/80 dark:bg-slate-900/70 border border-current/20 rounded-lg cursor-pointer"
                  >
                    Voir la file ({offlineQueue.length})
                  </button>
                )}
              </div>
            </div>
          )}

          <AnimatePresence mode="wait">
            <motion.div
              key={`${activeTab}-${user.activeStoreId}`}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            >
              {activeTab === 'dashboard' && (
                <DashboardModule
                  currency={currency}
                  storeName={currentStore?.name || authStatus.defaultStoreName}
                  onNavigate={setActiveTab}
                />
              )}
              {activeTab === 'pos' && (
                <PosModule
                  currency={currency}
                  storeName={currentStore?.name || authStatus.defaultStoreName}
                  canSell={hasPerm('sales.pos')}
                  onNavigate={setActiveTab}
                />
              )}
              {activeTab === 'catalog' && (
                <CatalogModule currency={currency} canManage={hasPerm('products.manage')} />
              )}
              {activeTab === 'stocks' && (
                <StocksModule currency={currency} canManage={hasPerm('stocks.manage')} />
              )}
              {activeTab === 'orders' && (
                <OrdersModule currency={currency} canManage={hasPerm('orders.manage')} />
              )}
              {activeTab === 'finance' && (
                <FinanceModule
                  currency={currency}
                  canManageVariances={hasPerm('variances.manage')}
                  canManageExpenses={hasPerm('expenses.manage')}
                />
              )}
              {activeTab === 'customers' && (
                <CustomersModule
                  currency={currency}
                  storeName={currentStore?.name || authStatus.defaultStoreName}
                  canManage={hasPerm('customers.manage')}
                />
              )}
              {activeTab === 'reports' && (
                <ReportsExcelModule currency={currency} canManageExcel={hasPerm('excel.manage')} />
              )}
              {activeTab === 'admin' && hasPerm('admin.manage') && (
                <AdminModule currentUser={user} stores={stores} onStoresChanged={() => loadStores(user)} />
              )}
            </motion.div>
          </AnimatePresence>
          </div>
        </main>
      </div>

      {/* Fixed Mobile Bottom Navigation Bar (< lg, compact 64px height) */}
      <nav
        aria-label="Navigation mobile rapide"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-[#091526]/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 pb-safe no-print"
      >
        <div className="grid grid-cols-5 h-16 px-1">
          {mobileQuickTabs.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] rounded-lg transition-colors cursor-pointer ${
                  active
                    ? 'text-teal-600 dark:text-teal-400 font-semibold'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[11px] leading-tight whitespace-nowrap">{item.shortLabel}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] rounded-lg transition-colors cursor-pointer ${
              !mobileQuickTabs.some((t) => t.id === activeTab)
                ? 'text-teal-600 dark:text-teal-400 font-semibold'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <MoreHorizontal className="w-5 h-5" />
            <span className="text-[11px] leading-tight whitespace-nowrap">Plus</span>
          </button>
        </div>
      </nav>

      {/* Guided First-Time Company Setup Modal */}
      <AnimatePresence>
        {showOnboarding && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 no-print"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.97, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: 12 }}
              className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full p-6 shadow-2xl"
            >
              <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-teal-50 dark:bg-teal-900/40 text-teal-600 dark:text-teal-400 flex items-center justify-center shrink-0">
                    <StoreIcon className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="font-display text-lg font-bold text-[#0B1F3A] dark:text-white">
                      Configuration de votre entreprise
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Ces coordonnées figureront sur vos reçus de caisse et exports Excel.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowOnboarding(false)}
                  className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                  aria-label="Compléter plus tard"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleCompleteOnboarding} className="mt-4 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Nom commercial du point de vente *
                  </label>
                  <input
                    type="text"
                    required
                    value={setupForm.storeName}
                    onChange={(e) => setSetupForm({ ...setupForm, storeName: e.target.value })}
                    className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white"
                  />
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Type d’activité
                    </label>
                    <select
                      value={setupForm.businessType}
                      onChange={(e) => setSetupForm({ ...setupForm, businessType: e.target.value })}
                      className="w-full px-3 py-2.5 text-sm bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white"
                    >
                      {BUSINESS_TYPES.map((bt) => (
                        <option key={bt} value={bt}>
                          {bt}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Devise principale
                    </label>
                    <select
                      value={setupForm.currency}
                      onChange={(e) => setSetupForm({ ...setupForm, currency: e.target.value })}
                      className="w-full px-3 py-2.5 text-sm bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white"
                    >
                      <option value="FCFA">FCFA</option>
                      <option value="EUR">EUR</option>
                      <option value="USD">USD</option>
                      <option value="MAD">MAD</option>
                      <option value="GNF">GNF</option>
                    </select>
                  </div>
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Téléphone du comptoir
                    </label>
                    <input
                      type="tel"
                      placeholder="+229 01 ..."
                      value={setupForm.phone}
                      onChange={(e) => setSetupForm({ ...setupForm, phone: e.target.value })}
                      className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Adresse / Quartier
                    </label>
                    <input
                      type="text"
                      placeholder="Ex : Cotonou, Akpakpa"
                      value={setupForm.address}
                      onChange={(e) => setSetupForm({ ...setupForm, address: e.target.value })}
                      className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setShowOnboarding(false)}
                    className="px-4 py-2 text-sm text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    Compléter plus tard
                  </button>
                  <button
                    type="submit"
                    disabled={setupSaving}
                    className="px-5 py-2.5 text-sm font-semibold text-white bg-teal-600 hover:bg-teal-700 rounded-xl inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{setupSaving ? 'Enregistrement...' : 'Valider et accéder à mon espace'}</span>
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Offline Queue Inspector Modal */}
      <AnimatePresence>
        {showQueueModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 no-print"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.97, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: 10 }}
              className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full max-h-[85vh] flex flex-col overflow-hidden"
            >
              <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <div>
                  <h2 className="font-display text-base font-bold text-[#0B1F3A] dark:text-white">
                    File d’attente hors ligne ({offlineQueue.length})
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Opérations enregistrées localement en attente de validation serveur
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowQueueModal(false)}
                  className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-5 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                {offlineQueue.length === 0 ? (
                  <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                    Toutes vos opérations sont synchronisées.
                  </p>
                ) : (
                  offlineQueue.map((item) => (
                    <div key={item.id} className="py-3 flex items-start justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 dark:text-white">{item.label}</p>
                        <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                          {formatDateFr(item.createdAt)} · {item.status === 'failed' ? 'Conflit / Erreur' : 'En attente'}
                        </p>
                        {item.lastError && (
                          <p className="mt-1 text-[11px] text-red-700 dark:text-red-400 font-medium">
                            {item.lastError}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => removeOfflineQueueItem(item.id)}
                        className="p-2 text-slate-400 hover:text-red-600 cursor-pointer shrink-0"
                        title="Retirer de la file"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))
                )}
              </div>

              <div className="px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                {offlineQueue.some((q) => q.status === 'failed') ? (
                  <button
                    type="button"
                    onClick={() => {
                      retryFailedOfflineItems();
                      if (isOnline) runOfflineSync(false);
                    }}
                    className="px-3.5 py-2 text-xs font-semibold text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 rounded-lg cursor-pointer"
                  >
                    Réessayer les erreurs
                  </button>
                ) : (
                  <span />
                )}
                <div className="flex items-center gap-2">
                  {isOnline && offlineQueue.some((q) => q.status === 'pending') && (
                    <button
                      type="button"
                      disabled={syncingQueue}
                      onClick={() => runOfflineSync(false)}
                      className="px-4 py-2 text-xs font-semibold text-white bg-teal-600 hover:bg-teal-700 rounded-lg cursor-pointer"
                    >
                      {syncingQueue ? 'Synchronisation...' : 'Synchroniser maintenant'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowQueueModal(false)}
                    className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 rounded-lg cursor-pointer"
                  >
                    Fermer
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
