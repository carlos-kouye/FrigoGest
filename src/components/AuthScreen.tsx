import { useRef, useState } from 'react';
import { ArrowLeft, Lock, ShieldCheck, UserPlus } from 'lucide-react';
import { motion, useMotionTemplate, useMotionValue, useSpring } from 'motion/react';
import { apiFetch, setActiveStoreId, setAuthToken } from '../api/client.ts';
import { ThemeToggle } from '../theme.tsx';
import type { BillingCycle, SubscriptionPlan, User } from '../types.ts';
import { FrigoGestLogo } from './AquaGestLogo.tsx';
import { useToast } from './Toast.tsx';

interface AuthScreenProps {
  defaultMode?: 'register' | 'login';
  defaultPlan?: SubscriptionPlan;
  onAuthenticated: (user: User) => void;
  onBackToVitrine: () => void;
  onOpenSuperAdmin?: () => void;
}

const CURRENCIES = [
  { code: 'FCFA', label: 'FCFA (Franc CFA)' },
  { code: 'EUR', label: 'EUR (€)' },
  { code: 'USD', label: 'USD ($)' },
  { code: 'MAD', label: 'MAD (Dirham)' },
  { code: 'GNF', label: 'GNF (Franc guinéen)' },
];

const PLANS: { id: SubscriptionPlan; label: string; monthly: string; annual: string }[] = [
  { id: 'decouverte', label: 'Découverte', monthly: 'Gratuit', annual: 'Gratuit' },
  { id: 'croissance', label: 'Croissance', monthly: '15 000/m', annual: '150 000/an' },
  { id: 'entreprise', label: 'Entreprise', monthly: '35 000/m', annual: '350 000/an' },
];

export function AuthScreen({
  defaultMode = 'register',
  defaultPlan = 'decouverte',
  onAuthenticated,
  onBackToVitrine,
  onOpenSuperAdmin,
}: AuthScreenProps) {
  const toast = useToast();
  const containerRef = useRef<HTMLDivElement>(null);
  const rawX = useMotionValue(500);
  const rawY = useMotionValue(300);
  const smoothX = useSpring(rawX, { stiffness: 180, damping: 26 });
  const smoothY = useSpring(rawY, { stiffness: 180, damping: 26 });
  const torchBg = useMotionTemplate`radial-gradient(480px circle at ${smoothX}px ${smoothY}px, rgba(20, 184, 166, 0.22), rgba(249, 115, 22, 0.08) 45%, transparent 75%)`;

  const [mode, setMode] = useState<'register' | 'login'>(defaultMode);
  const [plan, setPlan] = useState<SubscriptionPlan>(defaultPlan);
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('monthly');
  const [storeName, setStoreName] = useState('');
  const [currency, setCurrency] = useState('FCFA');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [seedDemo, setSeedDemo] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const isRegister = mode === 'register';

  function switchMode(next: 'register' | 'login') {
    setMode(next);
    setError('');
  }

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    rawX.set(e.clientX - rect.left);
    rawY.set(e.clientY - rect.top);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (isRegister) {
        const res = await apiFetch<{ token: string; user: User }>('/auth/register', {
          method: 'POST',
          body: JSON.stringify({ fullName, email, password, storeName, currency, seedDemo, plan, billingCycle }),
        });
        setAuthToken(res.token);
        setActiveStoreId(res.user.activeStoreId);
        toast.success(`Bienvenue sur FrigoGest, ${res.user.full_name} !`);
        onAuthenticated(res.user);
      } else {
        const res = await apiFetch<{ token: string; user: User }>('/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });
        setAuthToken(res.token);
        setActiveStoreId(res.user.activeStoreId);
        toast.success('Connexion réussie.');
        onAuthenticated(res.user);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur d’authentification.';
      setError(msg);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      ref={containerRef}
      onPointerMove={handlePointerMove}
      className="relative overflow-hidden min-h-screen frigogest-hero-bg flex flex-col justify-center py-8 sm:py-10 px-4 sm:px-6 transition-colors duration-200"
    >
      <div className="absolute inset-0 pointer-events-none overflow-hidden">
        <div className="absolute -top-24 left-[25%] w-40 h-[140%] bg-gradient-to-b from-teal-300/25 via-teal-400/8 to-transparent dark:from-teal-300/18 dark:via-cyan-400/6 dark:to-transparent blur-xl animate-ocean-ray" />
        <div className="absolute -top-24 left-[68%] w-48 h-[140%] bg-gradient-to-b from-cyan-300/22 via-teal-400/8 to-transparent dark:from-teal-200/15 dark:via-teal-400/6 dark:to-transparent blur-2xl animate-ocean-ray-alt" />
        <motion.div style={{ background: torchBg }} className="absolute inset-0 mix-blend-screen" />
      </div>

      <div className="relative z-10 max-w-md w-full mx-auto">
        <div className="mb-5 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={onBackToVitrine}
            className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Retour au site vitrine</span>
          </button>
          <ThemeToggle />
        </div>

        <motion.div
          initial={{ opacity: 0, y: 14, scale: 0.99 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
          className="bg-white/95 dark:bg-[#0D1A2D]/95 backdrop-blur-md border border-slate-200 dark:border-teal-900/50 rounded-2xl p-6 sm:p-8 shadow-xl shadow-slate-900/10 dark:shadow-black/40"
        >
          <div className="mb-6">
            <div className="flex justify-center">
              <FrigoGestLogo variant="stacked" />
            </div>

            <div className="mt-5 grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-xl border border-slate-200 dark:border-slate-700">
              {(['register', 'login'] as const).map((tabId) => {
                const active = mode === tabId;
                return (
                  <button
                    key={tabId}
                    type="button"
                    onClick={() => switchMode(tabId)}
                    className={`relative py-2.5 px-3 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                      active
                        ? 'text-[#0B1F3A] dark:text-white'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="auth-mode-pill"
                        transition={{ type: 'spring', stiffness: 450, damping: 35 }}
                        className="absolute inset-0 bg-white dark:bg-[#0B1F3A] rounded-lg border border-slate-200/80 dark:border-slate-700 shadow-xs"
                      />
                    )}
                    <span className="relative z-10">
                      {tabId === 'register' ? 'Créer un compte' : 'Se connecter'}
                    </span>
                  </button>
                );
              })}
            </div>

            <h1 className="mt-5 font-display text-2xl font-bold text-[#0B1F3A] dark:text-white">
              {isRegister ? 'Ouvrir votre espace FrigoGest' : 'Connexion à votre espace'}
            </h1>
            <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-300">
              {isRegister
                ? 'Configurez votre commerce en moins d’une minute pour piloter vos stocks, caisse, crédits clients et marges.'
                : 'Accédez à votre poissonnerie ou dépôt frigorifique avec vos identifiants.'}
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {isRegister && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label htmlFor="auth-store" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Nom de votre entreprise *
                    </label>
                    <input
                      id="auth-store"
                      type="text"
                      required
                      value={storeName}
                      onChange={(e) => setStoreName(e.target.value)}
                      placeholder="Ex : Dépôt Froid du Port"
                      className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500"
                    />
                  </div>
                  <div>
                    <label htmlFor="auth-currency" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Devise
                    </label>
                    <select
                      id="auth-currency"
                      value={currency}
                      onChange={(e) => setCurrency(e.target.value)}
                      className="w-full px-3 py-2.5 text-sm bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500"
                    >
                      {CURRENCIES.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.code}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      Formule souhaitée
                    </label>
                    <div className="inline-flex rounded-md border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-[#0B172A] text-[11px]">
                      <button
                        type="button"
                        onClick={() => setBillingCycle('monthly')}
                        className={`px-2 py-0.5 rounded font-medium cursor-pointer ${
                          billingCycle === 'monthly'
                            ? 'bg-teal-600 text-white'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        Mensuel
                      </button>
                      <button
                        type="button"
                        onClick={() => setBillingCycle('annual')}
                        className={`px-2 py-0.5 rounded font-medium cursor-pointer ${
                          billingCycle === 'annual'
                            ? 'bg-teal-600 text-white'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        Annuel (-2 mois)
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {PLANS.map((p) => {
                      const active = plan === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setPlan(p.id)}
                          className={`p-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                            active
                              ? 'border-teal-600 dark:border-teal-400 bg-teal-50/90 dark:bg-teal-950/60 text-[#0B1F3A] dark:text-white'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B172A] text-slate-600 dark:text-slate-300 hover:border-slate-300'
                          }`}
                        >
                          <div className="text-xs font-semibold truncate">{p.label}</div>
                          <div className="text-[10px] font-mono text-teal-700 dark:text-teal-300 truncate tabular-nums">
                            {billingCycle === 'annual' ? p.annual : p.monthly}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                  {plan !== 'decouverte' && (
                    <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                      Votre espace s’ouvre immédiatement en mode Découverte. Finalisez ensuite votre demande dans <strong>Administration → Abonnement</strong>.
                    </p>
                  )}
                </div>

                <div>
                  <label htmlFor="auth-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Votre nom complet (Administrateur) *
                  </label>
                  <input
                    id="auth-name"
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Ex : Aminata Diallo"
                    className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>
              </>
            )}

            <div>
              <label htmlFor="auth-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Adresse email *
              </label>
              <input
                id="auth-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="contact@votrepoissonnerie.com"
                className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>

            <div>
              <label htmlFor="auth-pass" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Mot de passe {isRegister ? '(6 caractères minimum)' : ''} *
              </label>
              <input
                id="auth-pass"
                type="password"
                required
                minLength={isRegister ? 6 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>

            {isRegister && (
              <label className="flex items-start gap-2.5 p-3 rounded-lg bg-slate-50 dark:bg-[#11223B] border border-slate-200 dark:border-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={seedDemo}
                  onChange={(e) => setSeedDemo(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                />
                <span className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  <strong className="text-[#0B1F3A] dark:text-white">Pré-remplir avec un catalogue d’exemple</strong> (optionnel — laissez décoché pour démarrer avec une base vierge).
                </span>
              </label>
            )}

            {error && (
              <div className="text-sm text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-lg px-3.5 py-2.5">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 px-4 text-sm font-semibold text-white bg-[#F97316] hover:bg-[#EA580C] rounded-xl transition-colors flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer shadow-sm"
            >
              {isRegister ? <UserPlus className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
              <span>
                {loading
                  ? 'Traitement...'
                  : isRegister
                  ? 'Créer mon compte et démarrer'
                  : 'Se connecter'}
              </span>
            </button>

            {isRegister && (
              <div className="pt-2 flex items-center justify-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                <ShieldCheck className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                <span>Chaque entreprise dispose de sa base isolée et de ses accès multi-rôles.</span>
              </div>
            )}
          </form>

          {onOpenSuperAdmin && (
            <div className="mt-5 pt-4 border-t border-slate-200 dark:border-slate-800 text-center">
              <button
                type="button"
                onClick={onOpenSuperAdmin}
                className="text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-teal-700 dark:hover:text-teal-300 transition-colors cursor-pointer"
              >
                Propriétaire de la plateforme ? Accéder à la console
              </button>
            </div>
          )}
        </motion.div>
      </div>
    </div>
  );
}
