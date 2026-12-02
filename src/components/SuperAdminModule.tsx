import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  CheckCircle2,
  Clock,
  CreditCard,
  Inbox,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Store as StoreIcon,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react';
import { formatMoney } from '../api/client.ts';
import { ThemeToggle } from '../theme.tsx';
import type {
  ContactLead,
  OrganizationSummary,
  PaymentChannel,
  SubscriptionPlan,
  SuperAdminOverview,
} from '../types.ts';
import { FrigoGestLogo } from './AquaGestLogo.tsx';
import { useToast } from './Toast.tsx';

interface SuperAdminModuleProps {
  onBackToVitrine: () => void;
}

interface OwnerStatus {
  claimed: boolean;
  envPasscodeConfigured: boolean;
  ownerEmail: string | null;
}

const PLAN_LABELS: Record<SubscriptionPlan, string> = {
  decouverte: 'Découverte (Gratuit)',
  croissance: 'Croissance (15 000 FCFA)',
  entreprise: 'Entreprise (35 000 FCFA)',
};

const LEAD_STATUS_LABELS: Record<ContactLead['status'], string> = {
  new: 'Nouveau',
  read: 'Lu',
  replied: 'Répondu',
};

function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const normalized = iso.includes('T') ? iso : iso.replace(' ', 'T') + 'Z';
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' });
}

const CHANNEL_LABELS: Record<PaymentChannel, string> = {
  mtn_momo: 'MTN MoMo',
  moov_money: 'Moov Money',
  celtiis_cash: 'Celtiis Cash',
  fedapay: 'Fedapay',
  kkiapay: 'Kkiapay',
  bank_transfer: 'Virement bancaire',
  manual: 'Validation manuelle',
};

export function SuperAdminModule({ onBackToVitrine }: SuperAdminModuleProps) {
  const toast = useToast();
  // Token kept strictly in JS memory — never persisted to Web Storage
  const [token, setToken] = useState<string | null>(null);
  const [owner, setOwner] = useState<{ email: string; fullName: string } | null>(null);

  const [statusLoading, setStatusLoading] = useState(true);
  const [status, setStatus] = useState<OwnerStatus>({
    claimed: false,
    envPasscodeConfigured: false,
    ownerEmail: null,
  });

  // Claim & Login form state
  const [fullName, setFullName] = useState('Propriétaire FrigoGest');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState('');

  // Dashboard state
  const [overview, setOverview] = useState<SuperAdminOverview | null>(null);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [activeTab, setActiveTab] = useState<'orgs' | 'payments' | 'leads'>('orgs');

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [planFilter, setPlanFilter] = useState<'all' | SubscriptionPlan>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'suspended'>('all');
  const [pendingDeleteLeadId, setPendingDeleteLeadId] = useState<number | null>(null);
  const [busyOrgId, setBusyOrgId] = useState<number | null>(null);
  const [busyPaymentId, setBusyPaymentId] = useState<number | null>(null);
  const [busyLeadId, setBusyLeadId] = useState<number | null>(null);

  const loadStatus = useCallback(async () => {
    setStatusLoading(true);
    try {
      const res = await fetch('/api/super-admin/status');
      const data = (await res.json()) as OwnerStatus;
      setStatus(data);
      if (data.ownerEmail) {
        setEmail((prev) => prev || data.ownerEmail || '');
      }
    } catch {
      setAuthError('Impossible de vérifier le statut propriétaire.');
    } finally {
      setStatusLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  const ownerFetch = useCallback(
    async <T,>(path: string, init?: RequestInit): Promise<T> => {
      if (!token) throw new Error('Session propriétaire requise.');
      const res = await fetch(`/api${path}`, {
        ...init,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          ...(init?.headers ?? {}),
        },
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 401) {
          setToken(null);
          setOwner(null);
        }
        throw new Error((json as { error?: string }).error || 'Erreur serveur');
      }
      return json as T;
    },
    [token]
  );

  const loadOverview = useCallback(async () => {
    if (!token) return;
    setDataLoading(true);
    setDataError('');
    try {
      const data = await ownerFetch<SuperAdminOverview>('/super-admin/overview');
      setOverview(data);
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Erreur lors du chargement.');
    } finally {
      setDataLoading(false);
    }
  }, [token, ownerFetch]);

  useEffect(() => {
    if (token) loadOverview();
  }, [token, loadOverview]);

  async function handleClaim(e: React.FormEvent) {
    e.preventDefault();
    setAuthError('');
    if (password !== confirmPassword) {
      setAuthError('Les deux mots de passe ne correspondent pas.');
      return;
    }
    setAuthLoading(true);
    try {
      const res = await fetch('/api/super-admin/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName, email, password }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error((json as { error?: string }).error || 'Initialisation impossible.');
      }
      const data = json as { token: string; owner: { email: string; fullName: string } };
      setToken(data.token);
      setOwner(data.owner);
      setPassword('');
      setConfirmPassword('');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Erreur lors de la création.');
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setAuthError('');
    setAuthLoading(true);
    try {
      const res = await fetch('/api/super-admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error((json as { error?: string }).error || 'Connexion refusée.');
      }
      const data = json as { token: string; owner: { email: string; fullName: string } };
      setToken(data.token);
      setOwner(data.owner);
      setPassword('');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Erreur de connexion.');
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleLogout() {
    if (token) {
      try {
        await ownerFetch('/super-admin/logout', { method: 'POST' });
      } catch {
        // ignore
      }
    }
    setToken(null);
    setOwner(null);
    setOverview(null);
    setPassword('');
  }

  async function handleUpdateOrganization(
    org: OrganizationSummary,
    patch: { plan?: SubscriptionPlan; status?: 'active' | 'suspended' }
  ) {
    setBusyOrgId(org.id);
    setFeedback('');
    setDataError('');
    try {
      await ownerFetch(`/super-admin/organizations/${org.id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      const msg = `Commerce « ${org.name} » mis à jour.`;
      setFeedback(msg);
      toast.success(msg);
      await loadOverview();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Mise à jour impossible.';
      setDataError(msg);
      toast.error(msg);
    } finally {
      setBusyOrgId(null);
    }
  }

  async function handlePaymentAction(paymentId: number, action: 'approve' | 'reject') {
    setBusyPaymentId(paymentId);
    setFeedback('');
    setDataError('');
    try {
      await ownerFetch(`/super-admin/subscription-payments/${paymentId}`, {
        method: 'PATCH',
        body: JSON.stringify({ action }),
      });
      const msg =
        action === 'approve'
          ? 'Paiement validé et abonnement activé pour le commerce.'
          : 'Demande de paiement marquée comme rejetée.';
      setFeedback(msg);
      toast.success(msg);
      await loadOverview();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Validation impossible.';
      setDataError(msg);
      toast.error(msg);
    } finally {
      setBusyPaymentId(null);
    }
  }

  async function handleUpdateLeadStatus(leadId: number, nextStatus: ContactLead['status']) {
    setBusyLeadId(leadId);
    setFeedback('');
    try {
      await ownerFetch(`/super-admin/messages/${leadId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      toast.success('Statut du message mis à jour.');
      await loadOverview();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Mise à jour impossible.';
      setDataError(msg);
      toast.error(msg);
    } finally {
      setBusyLeadId(null);
    }
  }

  async function handleDeleteLead(leadId: number) {
    setBusyLeadId(leadId);
    setFeedback('');
    try {
      await ownerFetch(`/super-admin/messages/${leadId}`, { method: 'DELETE' });
      setPendingDeleteLeadId(null);
      setFeedback('Message supprimé.');
      toast.success('Message supprimé.');
      await loadOverview();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Suppression impossible.';
      setDataError(msg);
      toast.error(msg);
    } finally {
      setBusyLeadId(null);
    }
  }

  const filteredOrgs = useMemo(() => {
    if (!overview) return [];
    const q = searchQuery.trim().toLowerCase();
    return overview.organizations.filter((org) => {
      if (planFilter !== 'all' && org.plan !== planFilter) return false;
      if (statusFilter !== 'all' && org.status !== statusFilter) return false;
      if (!q) return true;
      return (
        org.name.toLowerCase().includes(q) ||
        (org.owner_name ?? '').toLowerCase().includes(q) ||
        (org.owner_email ?? '').toLowerCase().includes(q)
      );
    });
  }, [overview, searchQuery, planFilter, statusFilter]);

  if (!token) {
    const needsFirstClaim = !status.claimed && !status.envPasscodeConfigured;

    return (
      <div className="min-h-screen bg-[#F4F7FB] dark:bg-[#050E1B] text-slate-900 dark:text-slate-100 flex flex-col justify-center px-4 py-10 transition-colors duration-200">
        <div className="max-w-md w-full mx-auto">
          <div className="mb-6 flex items-center justify-between gap-4">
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

          <div className="bg-white dark:bg-[#0B1C33] border border-slate-200 dark:border-sky-900/60 rounded-2xl p-8 shadow-xl shadow-slate-950/10">
            <div className="mb-6">
              <div className="flex items-center justify-between gap-3">
                <FrigoGestLogo />
                <span className="text-[11px] font-semibold uppercase tracking-wider px-2.5 py-1 rounded-md bg-teal-50 dark:bg-teal-950 text-teal-800 dark:text-teal-300 border border-teal-200 dark:border-teal-800">
                  Propriétaire
                </span>
              </div>

              <h1 className="mt-5 font-display text-2xl font-bold text-[#0B1F3A] dark:text-white">
                {statusLoading
                  ? 'Vérification...'
                  : needsFirstClaim
                  ? 'Initialiser votre Console Propriétaire'
                  : 'Accès Propriétaire Plateforme'}
              </h1>
              <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-300">
                {needsFirstClaim
                  ? 'Créez l’unique compte propriétaire pour superviser les poissonneries inscrites, gérer leurs abonnements et consulter les messages.'
                  : status.envPasscodeConfigured
                  ? 'Entrez votre clé propriétaire configurée côté serveur.'
                  : 'Connectez-vous pour piloter vos commerces clients et vos abonnements.'}
              </p>
            </div>

            {statusLoading ? (
              <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                Chargement de la console...
              </div>
            ) : needsFirstClaim ? (
              <form onSubmit={handleClaim} className="space-y-4">
                <div>
                  <label htmlFor="sa-fullname" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Nom complet *
                  </label>
                  <input
                    id="sa-fullname"
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm bg-white dark:bg-[#081528] border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>
                <div>
                  <label htmlFor="sa-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Email propriétaire *
                  </label>
                  <input
                    id="sa-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="proprietaire@frigogest.app"
                    className="w-full px-3.5 py-2 text-sm bg-white dark:bg-[#081528] border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>
                <div>
                  <label htmlFor="sa-pass" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Mot de passe propriétaire (8 caractères min.) *
                  </label>
                  <input
                    id="sa-pass"
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full px-3.5 py-2 text-sm bg-white dark:bg-[#081528] border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>
                <div>
                  <label htmlFor="sa-confirm" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Confirmer le mot de passe *
                  </label>
                  <input
                    id="sa-confirm"
                    type="password"
                    required
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full px-3.5 py-2 text-sm bg-white dark:bg-[#081528] border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>

                {authError && (
                  <div className="text-sm text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-lg px-3.5 py-2.5">
                    {authError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={authLoading}
                  className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#0B1F3A] dark:bg-sky-600 rounded-lg hover:bg-[#132d52] dark:hover:bg-sky-500 transition-colors flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>{authLoading ? 'Initialisation...' : 'Activer mon compte propriétaire'}</span>
                </button>
              </form>
            ) : (
              <form onSubmit={handleLogin} className="space-y-4">
                {!status.envPasscodeConfigured && (
                  <div>
                    <label htmlFor="sa-login-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Email propriétaire *
                    </label>
                    <input
                      id="sa-login-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="proprietaire@frigogest.app"
                      className="w-full px-3.5 py-2 text-sm bg-white dark:bg-[#081528] border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500"
                    />
                  </div>
                )}
                <div>
                  <label htmlFor="sa-login-pass" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {status.envPasscodeConfigured ? 'Clé propriétaire serveur *' : 'Mot de passe *'}
                  </label>
                  <input
                    id="sa-login-pass"
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full px-3.5 py-2 text-sm bg-white dark:bg-[#081528] border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>

                {authError && (
                  <div className="text-sm text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-lg px-3.5 py-2.5">
                    {authError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={authLoading}
                  className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#0B1F3A] dark:bg-sky-600 rounded-lg hover:bg-[#132d52] dark:hover:bg-sky-500 transition-colors flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                >
                  {status.envPasscodeConfigured ? <KeyRound className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
                  <span>{authLoading ? 'Connexion...' : 'Accéder à la console'}</span>
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    );
  }

  const stats = overview?.stats;

  return (
    <div className="min-h-screen bg-[#F4F7FB] dark:bg-[#060E1B] text-slate-900 dark:text-slate-100 transition-colors duration-200">
      {/* Header */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-[#091526]/95 backdrop-blur border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <FrigoGestLogo />
            <span className="hidden sm:inline-block text-[11px] font-semibold uppercase tracking-wider px-2.5 py-1 rounded-md bg-teal-50 dark:bg-teal-950 text-teal-800 dark:text-teal-300 border border-teal-200 dark:border-teal-800">
              Console Propriétaire
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="hidden md:inline text-xs text-slate-500 dark:text-slate-400">
              {owner?.fullName} ({owner?.email})
            </span>
            <ThemeToggle />
            <button
              type="button"
              onClick={loadOverview}
              disabled={dataLoading}
              className="px-3 py-1.5 text-xs font-medium bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${dataLoading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Actualiser</span>
            </button>
            <button
              type="button"
              onClick={onBackToVitrine}
              className="px-3 py-1.5 text-xs font-medium bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Site vitrine</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="px-3 py-1.5 text-xs font-semibold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-lg hover:bg-red-100 dark:hover:bg-red-950 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Déconnexion</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        {/* Summary KPI Strip (8 balanced cards in 2 rows of 4 on desktop) */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            {
              label: 'Commerces inscrits',
              value: String(stats?.totalOrgs ?? 0),
              sub: `${stats?.activeOrgs ?? 0} actifs · ${stats?.suspendedOrgs ?? 0} suspendus`,
              icon: Building2,
            },
            {
              label: 'Abonnements payants',
              value: String(stats?.paidOrgs ?? 0),
              sub: 'Croissance & Entreprise',
              icon: ShieldCheck,
            },
            {
              label: 'Paiements en attente',
              value: String(stats?.pendingPaymentRequests ?? 0),
              sub: 'Demandes à valider',
              icon: Clock,
              highlight: (stats?.pendingPaymentRequests ?? 0) > 0,
            },
            {
              label: 'Revenus validés',
              value: formatMoney(stats?.verifiedBillingRevenue ?? 0),
              sub: 'Souscriptions encaissées',
              icon: CreditCard,
            },
            {
              label: 'Points de vente',
              value: String(stats?.totalStores ?? 0),
              sub: 'Boutiques & dépôts',
              icon: StoreIcon,
            },
            {
              label: 'Comptes utilisateurs',
              value: String(stats?.totalUsers ?? 0),
              sub: 'Gérants & équipes',
              icon: Users,
            },
            {
              label: 'Ventes globales',
              value: String(stats?.totalSales ?? 0),
              sub: `${stats?.totalProducts ?? 0} articles catalogués`,
              icon: CheckCircle2,
            },
            {
              label: 'Messages vitrine',
              value: String(stats?.unreadLeads ?? 0),
              sub: `${overview?.messages.length ?? 0} reçus au total`,
              icon: Inbox,
            },
          ].map((kpi) => {
            const Icon = kpi.icon;
            return (
              <div
                key={kpi.label}
                className={`bg-white dark:bg-[#0B1C33] border rounded-xl p-4 shadow-xs ${
                  kpi.highlight
                    ? 'border-[#F97316]/60 dark:border-[#F97316]/60'
                    : 'border-slate-200 dark:border-sky-900/60'
                }`}
              >
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <span className="truncate">{kpi.label}</span>
                  <Icon className={`w-4 h-4 shrink-0 ${kpi.highlight ? 'text-[#F97316]' : 'text-teal-600 dark:text-teal-400'}`} />
                </div>
                <div className="mt-2 font-mono text-xl sm:text-2xl font-bold text-[#0B1F3A] dark:text-white tabular-nums truncate">
                  {kpi.value}
                </div>
                <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {kpi.sub}
                </div>
              </div>
            );
          })}
        </div>

        {(feedback || dataError) && (
          <div
            className={`px-4 py-2.5 rounded-lg text-sm border ${
              dataError
                ? 'bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-900 text-red-700 dark:text-red-300'
                : 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
            }`}
          >
            {dataError || feedback}
          </div>
        )}

        {/* Section Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('orgs')}
              className={`px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors cursor-pointer ${
                activeTab === 'orgs'
                  ? 'bg-[#0B1F3A] dark:bg-[#0D9488] text-white'
                  : 'bg-white dark:bg-[#0B1C33] text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              Commerces & Abonnements ({overview?.organizations.length ?? 0})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('payments')}
              className={`px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors inline-flex items-center gap-2 cursor-pointer ${
                activeTab === 'payments'
                  ? 'bg-[#0B1F3A] dark:bg-[#0D9488] text-white'
                  : 'bg-white dark:bg-[#0B1C33] text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <CreditCard className="w-4 h-4" />
              <span>Paiements & Abonnements ({overview?.subscriptionPayments?.length ?? 0})</span>
              {(stats?.pendingPaymentRequests ?? 0) > 0 && (
                <span className="px-1.5 py-0.5 text-[10px] font-mono font-bold rounded bg-[#F97316] text-white tabular-nums">
                  {stats?.pendingPaymentRequests}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('leads')}
              className={`px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors inline-flex items-center gap-2 cursor-pointer ${
                activeTab === 'leads'
                  ? 'bg-[#0B1F3A] dark:bg-[#0D9488] text-white'
                  : 'bg-white dark:bg-[#0B1C33] text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <Mail className="w-4 h-4" />
              <span>Messages Vitrine ({overview?.messages.length ?? 0})</span>
            </button>
          </div>
        </div>

        {/* Tab 1: Registered Businesses */}
        {activeTab === 'orgs' && (
          <div className="space-y-4">
            <div className="bg-white dark:bg-[#0B1C33] border border-slate-200 dark:border-sky-900/60 rounded-xl p-4 flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Rechercher un commerce, un gérant ou un email..."
                  className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 dark:bg-[#081528] border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>
              <select
                value={planFilter}
                onChange={(e) => setPlanFilter(e.target.value as 'all' | SubscriptionPlan)}
                className="px-3 py-2 text-sm bg-slate-50 dark:bg-[#081528] border border-slate-200 dark:border-slate-700 rounded-lg"
              >
                <option value="all">Tous les plans</option>
                <option value="decouverte">Découverte (Gratuit)</option>
                <option value="croissance">Croissance</option>
                <option value="entreprise">Entreprise</option>
              </select>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'suspended')}
                className="px-3 py-2 text-sm bg-slate-50 dark:bg-[#081528] border border-slate-200 dark:border-slate-700 rounded-lg"
              >
                <option value="all">Tous les statuts</option>
                <option value="active">Actifs uniquement</option>
                <option value="suspended">Suspendus uniquement</option>
              </select>
            </div>

            {filteredOrgs.length === 0 ? (
              <div className="bg-white dark:bg-[#0B1C33] border border-slate-200 dark:border-sky-900/60 rounded-xl p-10 text-center text-sm text-slate-500 dark:text-slate-400">
                Aucun commerce ne correspond à vos critères pour le moment.
              </div>
            ) : (
              <div className="bg-white dark:bg-[#0B1C33] border border-slate-200 dark:border-sky-900/60 rounded-xl overflow-hidden shadow-xs">
                {/* Mobile organization cards */}
                <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800">
                  {filteredOrgs.map((org) => {
                    const isBusy = busyOrgId === org.id;
                    const isSuspended = org.status === 'suspended';
                    return (
                      <div key={org.id} className="p-4 space-y-3 text-xs">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="font-semibold text-sm text-[#0B1F3A] dark:text-white">{org.name}</div>
                            <div className="text-slate-500 dark:text-slate-400">
                              {org.owner_name ?? 'Admin'} · {org.owner_email ?? '—'}
                            </div>
                          </div>
                          <span
                            className={`inline-block font-semibold px-2 py-0.5 rounded-md ${
                              isSuspended
                                ? 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-900'
                                : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900'
                            }`}
                          >
                            {isSuspended ? 'Suspendu' : 'Actif'}
                          </span>
                        </div>

                        <div className="font-mono text-slate-600 dark:text-slate-300 tabular-nums flex flex-wrap gap-x-3 gap-y-1">
                          <span>{org.stores_count} dépôt(s)</span>
                          <span>{org.users_count} util.</span>
                          <span>{org.products_count} articles</span>
                          <span>{org.sales_count} ventes</span>
                        </div>

                        <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          Cycle : {org.billing_cycle === 'annual' ? 'Annuel' : 'Mensuel'}
                          {org.plan_expires_at ? ` · Expire le ${formatDate(org.plan_expires_at)}` : ''}
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <select
                            aria-label={`Plan de ${org.name}`}
                            disabled={isBusy}
                            value={org.plan}
                            onChange={(e) =>
                              handleUpdateOrganization(org, {
                                plan: e.target.value as SubscriptionPlan,
                              })
                            }
                            className="flex-1 min-w-[160px] px-2.5 py-1.5 text-xs font-medium bg-slate-50 dark:bg-[#081528] border border-slate-200 dark:border-slate-700 rounded-lg"
                          >
                            <option value="decouverte">{PLAN_LABELS.decouverte}</option>
                            <option value="croissance">{PLAN_LABELS.croissance}</option>
                            <option value="entreprise">{PLAN_LABELS.entreprise}</option>
                          </select>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              handleUpdateOrganization(org, {
                                status: isSuspended ? 'active' : 'suspended',
                              })
                            }
                            className={`px-3 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer ${
                              isSuspended
                                ? 'bg-emerald-600 text-white border-emerald-600'
                                : 'bg-white dark:bg-[#081528] text-red-700 dark:text-red-300 border-red-200 dark:border-red-900'
                            }`}
                          >
                            {isSuspended ? 'Réactiver' : 'Suspendre'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Desktop table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 dark:bg-[#081528] text-xs uppercase text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="px-4 py-3 font-semibold">Commerce & Responsable</th>
                        <th className="px-4 py-3 font-semibold">Abonnement</th>
                        <th className="px-4 py-3 font-semibold">Activité</th>
                        <th className="px-4 py-3 font-semibold">Dates & Cycle</th>
                        <th className="px-4 py-3 font-semibold">Statut</th>
                        <th className="px-4 py-3 font-semibold text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {filteredOrgs.map((org) => {
                        const isBusy = busyOrgId === org.id;
                        const isSuspended = org.status === 'suspended';
                        return (
                          <tr key={org.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                            <td className="px-4 py-3.5">
                              <div className="font-semibold text-[#0B1F3A] dark:text-white">{org.name}</div>
                              <div className="text-xs text-slate-500 dark:text-slate-400">
                                {org.owner_name ?? 'Admin'} · {org.owner_email ?? '—'}
                              </div>
                            </td>
                            <td className="px-4 py-3.5">
                              <select
                                aria-label={`Plan de ${org.name}`}
                                disabled={isBusy}
                                value={org.plan}
                                onChange={(e) =>
                                  handleUpdateOrganization(org, {
                                    plan: e.target.value as SubscriptionPlan,
                                  })
                                }
                                className="px-2.5 py-1.5 text-xs font-medium bg-slate-50 dark:bg-[#081528] border border-slate-200 dark:border-slate-700 rounded-lg"
                              >
                                <option value="decouverte">{PLAN_LABELS.decouverte}</option>
                                <option value="croissance">{PLAN_LABELS.croissance}</option>
                                <option value="entreprise">{PLAN_LABELS.entreprise}</option>
                              </select>
                            </td>
                            <td className="px-4 py-3.5 font-mono text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                              <div>{org.stores_count} dépôt(s) · {org.users_count} util.</div>
                              <div className="text-slate-500 dark:text-slate-400">
                                {org.products_count} articles · {org.sales_count} ventes
                              </div>
                            </td>
                            <td className="px-4 py-3.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                              <div>Créé : {formatDate(org.created_at)}</div>
                              <div>
                                {org.billing_cycle === 'annual' ? 'Annuel' : 'Mensuel'}
                                {org.plan_expires_at ? ` · Exp: ${formatDate(org.plan_expires_at)}` : ''}
                              </div>
                            </td>
                            <td className="px-4 py-3.5">
                              <span
                                className={`inline-block text-xs font-semibold px-2.5 py-1 rounded-md ${
                                  isSuspended
                                    ? 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-900'
                                    : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900'
                                }`}
                              >
                                {isSuspended ? 'Suspendu' : 'Actif'}
                              </span>
                            </td>
                            <td className="px-4 py-3.5 text-right">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  handleUpdateOrganization(org, {
                                    status: isSuspended ? 'active' : 'suspended',
                                  })
                                }
                                className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                                  isSuspended
                                    ? 'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-500'
                                    : 'bg-white dark:bg-[#081528] text-red-700 dark:text-red-300 border-red-200 dark:border-red-900 hover:bg-red-50 dark:hover:bg-red-950/50'
                                }`}
                              >
                                {isSuspended ? (
                                  <>
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    <span>Réactiver</span>
                                  </>
                                ) : (
                                  <>
                                    <ShieldAlert className="w-3.5 h-3.5" />
                                    <span>Suspendre</span>
                                  </>
                                )}
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Tab 2: Subscription Payments & Approvals */}
        {activeTab === 'payments' && (
          <div className="space-y-4">
            {!overview || (overview.subscriptionPayments?.length ?? 0) === 0 ? (
              <div className="bg-white dark:bg-[#0B1C33] border border-slate-200 dark:border-sky-900/60 rounded-xl p-10 text-center text-sm text-slate-500 dark:text-slate-400">
                Aucune demande de paiement d’abonnement enregistrée pour le moment.
              </div>
            ) : (
              <div className="bg-white dark:bg-[#0B1C33] border border-slate-200 dark:border-sky-900/60 rounded-xl overflow-hidden shadow-xs">
                {/* Mobile payment cards */}
                <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800">
                  {overview.subscriptionPayments.map((p) => {
                    const isBusy = busyPaymentId === p.id;
                    const isPending = p.status === 'pending_validation';
                    return (
                      <div key={p.id} className="p-4 space-y-2.5 text-xs">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="font-semibold text-sm text-[#0B1F3A] dark:text-white">
                              {p.organization_name || `Org #${p.organization_id}`}
                            </div>
                            <div className="text-slate-500 dark:text-slate-400">
                              {p.owner_email || p.created_by_name || '—'}
                            </div>
                          </div>
                          <span className="font-mono font-bold text-sm text-[#0B1F3A] dark:text-white tabular-nums">
                            {formatMoney(p.amount)}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-slate-600 dark:text-slate-300">
                          <span className="capitalize font-medium">
                            {p.plan} ({p.billing_cycle === 'annual' ? 'Annuel' : 'Mensuel'}) · {CHANNEL_LABELS[p.payment_channel] || p.payment_channel}
                          </span>
                          <span className="font-mono text-[11px]">{p.provider_reference || 'Sans réf.'}</span>
                        </div>
                        <div className="flex items-center justify-between gap-2 pt-1">
                          <span
                            className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${
                              p.status === 'paid'
                                ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900'
                                : p.status === 'rejected'
                                ? 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 border-red-200 dark:border-red-900'
                                : 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-900'
                            }`}
                          >
                            {p.status === 'paid' ? 'Validé & Payé' : p.status === 'rejected' ? 'Rejeté' : 'En attente'}
                          </span>
                          {isPending && (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handlePaymentAction(p.id, 'approve')}
                                className="px-2.5 py-1.5 text-xs font-semibold text-white bg-[#0D9488] hover:bg-[#0F766E] rounded-lg cursor-pointer"
                              >
                                Valider & Activer
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handlePaymentAction(p.id, 'reject')}
                                className="px-2.5 py-1.5 text-xs font-semibold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-lg cursor-pointer"
                              >
                                Rejeter
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Desktop table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-[#081528] uppercase text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="px-4 py-3 font-semibold">Commerce</th>
                        <th className="px-4 py-3 font-semibold">Plan & Cycle</th>
                        <th className="px-4 py-3 font-semibold">Canal & Réf.</th>
                        <th className="px-4 py-3 font-semibold text-right">Montant</th>
                        <th className="px-4 py-3 font-semibold">Statut & Dates</th>
                        <th className="px-4 py-3 font-semibold text-right">Validation</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {overview.subscriptionPayments.map((p) => {
                        const isBusy = busyPaymentId === p.id;
                        const isPending = p.status === 'pending_validation';
                        return (
                          <tr key={p.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                            <td className="px-4 py-3.5">
                              <div className="font-semibold text-sm text-[#0B1F3A] dark:text-white">
                                {p.organization_name || `Org #${p.organization_id}`}
                              </div>
                              <div className="text-slate-500 dark:text-slate-400">
                                {p.owner_email || p.created_by_name || '—'}
                              </div>
                            </td>
                            <td className="px-4 py-3.5 capitalize font-medium text-slate-800 dark:text-slate-200">
                              <div>Plan {p.plan}</div>
                              <div className="text-slate-500 dark:text-slate-400">
                                {p.billing_cycle === 'annual' ? 'Annuel (12 mois)' : 'Mensuel'}
                              </div>
                            </td>
                            <td className="px-4 py-3.5">
                              <div className="font-medium text-slate-800 dark:text-slate-200">
                                {CHANNEL_LABELS[p.payment_channel] || p.payment_channel}
                              </div>
                              <div className="font-mono text-slate-500 dark:text-slate-400">
                                {p.provider_reference || 'Aucune référence'}
                              </div>
                            </td>
                            <td className="px-4 py-3.5 text-right font-mono font-bold text-sm text-[#0B1F3A] dark:text-white tabular-nums">
                              {formatMoney(p.amount)}
                            </td>
                            <td className="px-4 py-3.5">
                              <span
                                className={`inline-block px-2.5 py-1 rounded border text-[11px] font-semibold ${
                                  p.status === 'paid'
                                    ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900'
                                    : p.status === 'rejected'
                                    ? 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 border-red-200 dark:border-red-900'
                                    : 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-900'
                                }`}
                              >
                                {p.status === 'paid' ? 'Validé & Payé' : p.status === 'rejected' ? 'Rejeté' : 'En attente'}
                              </span>
                              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                                {formatDate(p.created_at)}
                                {p.period_end ? ` → ${formatDate(p.period_end)}` : ''}
                              </div>
                            </td>
                            <td className="px-4 py-3.5 text-right">
                              {isPending ? (
                                <div className="inline-flex items-center gap-2">
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handlePaymentAction(p.id, 'approve')}
                                    className="px-3 py-1.5 text-xs font-semibold text-white bg-[#0D9488] hover:bg-[#0F766E] rounded-lg inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    <span>Valider & Activer</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handlePaymentAction(p.id, 'reject')}
                                    className="px-2.5 py-1.5 text-xs font-semibold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-lg inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                  >
                                    <XCircle className="w-3.5 h-3.5" />
                                    <span>Rejeter</span>
                                  </button>
                                </div>
                              ) : (
                                <span className="text-slate-400 dark:text-slate-500">
                                  {p.validated_by ? `Par ${p.validated_by}` : 'Traité'}
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Tab 2: Contact Leads */}
        {activeTab === 'leads' && (
          <div className="space-y-4">
            {!overview || overview.messages.length === 0 ? (
              <div className="bg-white dark:bg-[#0B1C33] border border-slate-200 dark:border-sky-900/60 rounded-xl p-10 text-center text-sm text-slate-500 dark:text-slate-400">
                Aucun message envoyé depuis le formulaire de contact pour le moment.
              </div>
            ) : (
              <div className="grid gap-4">
                {overview.messages.map((lead) => {
                  const isBusy = busyLeadId === lead.id;
                  const confirmingDelete = pendingDeleteLeadId === lead.id;
                  return (
                    <div
                      key={lead.id}
                      className="bg-white dark:bg-[#0B1C33] border border-slate-200 dark:border-sky-900/60 rounded-xl p-5 shadow-xs space-y-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="font-display font-bold text-base text-[#0B1F3A] dark:text-white">
                              {lead.full_name}
                            </h3>
                            {lead.business_name && (
                              <span className="text-xs font-medium text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950 px-2 py-0.5 rounded-md border border-sky-200 dark:border-sky-800">
                                {lead.business_name}
                              </span>
                            )}
                          </div>
                          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 flex flex-wrap gap-x-4 gap-y-1">
                            <span>{lead.email}</span>
                            {lead.phone && <span>{lead.phone}</span>}
                            <span>Reçu le {formatDate(lead.created_at)}</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <select
                            aria-label={`Statut du message de ${lead.full_name}`}
                            disabled={isBusy}
                            value={lead.status}
                            onChange={(e) =>
                              handleUpdateLeadStatus(lead.id, e.target.value as ContactLead['status'])
                            }
                            className="px-2.5 py-1.5 text-xs font-medium bg-slate-50 dark:bg-[#081528] border border-slate-200 dark:border-slate-700 rounded-lg"
                          >
                            <option value="new">{LEAD_STATUS_LABELS.new}</option>
                            <option value="read">{LEAD_STATUS_LABELS.read}</option>
                            <option value="replied">{LEAD_STATUS_LABELS.replied}</option>
                          </select>

                          {confirmingDelete ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleDeleteLead(lead.id)}
                                className="px-2.5 py-1.5 text-xs font-semibold text-white bg-red-600 rounded-lg hover:bg-red-500 cursor-pointer"
                              >
                                Confirmer
                              </button>
                              <button
                                type="button"
                                onClick={() => setPendingDeleteLeadId(null)}
                                className="px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 rounded-lg cursor-pointer"
                              >
                                Annuler
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setPendingDeleteLeadId(lead.id)}
                              className="p-1.5 text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                              aria-label="Supprimer ce message"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>

                      <p className="text-sm text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-[#081528] border border-slate-200/80 dark:border-slate-800 rounded-lg p-3.5 whitespace-pre-wrap">
                        {lead.message}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
