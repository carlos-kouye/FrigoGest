import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  ArrowUpRight,
  Building2,
  CalendarPlus,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  FileText,
  Inbox,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogOut,
  Mail,
  Menu,
  Phone,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Store as StoreIcon,
  Trash2,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { formatMoney } from '../api/client.ts';
import { ThemeToggle } from '../theme.tsx';
import type {
  ContactLead,
  OrganizationDetail,
  OrganizationSummary,
  PaymentChannel,
  SubscriptionPaymentStatus,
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

type AdminView = 'overview' | 'orgs' | 'payments' | 'leads';

const PLAN_LABELS: Record<SubscriptionPlan, string> = {
  decouverte: 'Découverte',
  croissance: 'Croissance',
  entreprise: 'Entreprise',
};

const PLAN_PRICES: Record<SubscriptionPlan, string> = {
  decouverte: 'Gratuit',
  croissance: '15 000 FCFA/mois',
  entreprise: '35 000 FCFA/mois',
};

const LEAD_STATUS_LABELS: Record<ContactLead['status'], string> = {
  new: 'Nouveau',
  read: 'Lu',
  replied: 'Répondu',
};

const CHANNEL_LABELS: Record<string, string> = {
  feexpay: 'FeexPay (Auto)',
  stripe: 'Stripe (Carte)',
  mtn_momo: 'MTN MoMo',
  moov_money: 'Moov Money',
  celtiis_cash: 'Celtiis Cash',
  bank_transfer: 'Virement bancaire',
  manual: 'Validation manuelle',
};

function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const normalized = iso.includes('T') ? iso : iso.replace(' ', 'T') + 'Z';
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' });
}

function isExpiringOrExpired(iso: string | undefined): boolean {
  if (!iso) return false;
  const target = new Date(iso.slice(0, 10) + 'T23:59:59Z').getTime();
  if (Number.isNaN(target)) return false;
  const sevenDaysFromNow = Date.now() + 7 * 24 * 60 * 60 * 1000;
  return target <= sevenDaysFromNow;
}

function exportCsvFile(filename: string, headers: string[], rows: (string | number)[][]) {
  const escape = (v: string | number) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = [headers.map(escape).join(';'), ...rows.map((r) => r.map(escape).join(';'))].join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function SuperAdminModule({ onBackToVitrine }: SuperAdminModuleProps) {
  const toast = useToast();
  const [token, setToken] = useState<string | null>(null);
  const [owner, setOwner] = useState<{ email: string; fullName: string } | null>(null);

  const [statusLoading, setStatusLoading] = useState(true);
  const [status, setStatus] = useState<OwnerStatus>({
    claimed: false,
    envPasscodeConfigured: false,
    ownerEmail: null,
  });

  // Auth form state
  const [fullName, setFullName] = useState('Propriétaire FrigoGest');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState('');

  // Workspace navigation & state
  const [overview, setOverview] = useState<SuperAdminOverview | null>(null);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState('');
  const [activeView, setActiveView] = useState<AdminView>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Organizations filter bar
  const [searchQuery, setSearchQuery] = useState('');
  const [planFilter, setPlanFilter] = useState<'all' | SubscriptionPlan>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'suspended'>('all');
  const [activityFilter, setActivityFilter] = useState<'all' | 'active_sales' | 'inactive_zero' | 'expiring'>('all');
  const [sortBy, setSortBy] = useState<'newest' | 'sales_desc' | 'revenue_desc' | 'name_asc'>('newest');

  // Payments filter bar
  const [paymentSearch, setPaymentSearch] = useState('');
  const [paymentStatusFilter, setPaymentStatusFilter] = useState<'all' | SubscriptionPaymentStatus>('pending_validation');
  const [paymentChannelFilter, setPaymentChannelFilter] = useState<'all' | PaymentChannel>('all');

  // Leads inbox
  const [leadSearch, setLeadSearch] = useState('');
  const [leadStatusFilter, setLeadStatusFilter] = useState<'all' | ContactLead['status']>('all');
  const [selectedLeadId, setSelectedLeadId] = useState<number | null>(null);

  // Slide-over Inspector & actions
  const [selectedOrgId, setSelectedOrgId] = useState<number | null>(null);
  const [orgDetail, setOrgDetail] = useState<OrganizationDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [pendingDeleteOrgId, setPendingDeleteOrgId] = useState<number | null>(null);
  const [pendingDeleteLeadId, setPendingDeleteLeadId] = useState<number | null>(null);
  const [resetUserId, setResetUserId] = useState<number | null>(null);
  const [resetPasswordValue, setResetPasswordValue] = useState('');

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
      if (data.messages.length > 0) {
        setSelectedLeadId((prev) => prev ?? data.messages[0].id);
      }
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Erreur lors du chargement.');
    } finally {
      setDataLoading(false);
    }
  }, [token, ownerFetch]);

  const loadOrgDetail = useCallback(
    async (orgId: number) => {
      setSelectedOrgId(orgId);
      setPendingDeleteOrgId(null);
      setDetailLoading(true);
      setResetUserId(null);
      setResetPasswordValue('');
      try {
        const detail = await ownerFetch<OrganizationDetail>(`/super-admin/organizations/${orgId}`);
        setOrgDetail(detail);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Impossible de charger la fiche commerce.');
      } finally {
        setDetailLoading(false);
      }
    },
    [ownerFetch, toast]
  );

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
      if (!res.ok) throw new Error((json as { error?: string }).error || 'Initialisation impossible.');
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
      if (!res.ok) throw new Error((json as { error?: string }).error || 'Connexion refusée.');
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
    setSelectedOrgId(null);
    setOrgDetail(null);
    setPassword('');
  }

  async function handleUpdateOrganization(
    org: OrganizationSummary,
    patch: {
      plan?: SubscriptionPlan;
      status?: 'active' | 'suspended';
      billing_cycle?: 'monthly' | 'annual';
      extend_days?: number;
    }
  ) {
    setBusyOrgId(org.id);
    try {
      await ownerFetch(`/super-admin/organizations/${org.id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      toast.success(
        patch.extend_days
          ? `Abonnement de « ${org.name} » prolongé de ${patch.extend_days} jours.`
          : `Commerce « ${org.name} » mis à jour.`
      );
      await loadOverview();
      if (selectedOrgId === org.id) {
        await loadOrgDetail(org.id);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Mise à jour impossible.');
    } finally {
      setBusyOrgId(null);
    }
  }

  async function handleDeleteOrganization(org: OrganizationSummary) {
    setBusyOrgId(org.id);
    try {
      await ownerFetch(`/super-admin/organizations/${org.id}`, { method: 'DELETE' });
      setPendingDeleteOrgId(null);
      setSelectedOrgId(null);
      setOrgDetail(null);
      toast.success(`Commerce « ${org.name} » supprimé définitivement.`);
      await loadOverview();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Suppression impossible.');
    } finally {
      setBusyOrgId(null);
    }
  }

  async function handleResetUserPassword(userId: number) {
    if (resetPasswordValue.length < 6) {
      toast.error('Le mot de passe provisoire doit contenir au moins 6 caractères.');
      return;
    }
    try {
      await ownerFetch(`/super-admin/users/${userId}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({ newPassword: resetPasswordValue }),
      });
      toast.success('Mot de passe utilisateur réinitialisé.');
      setResetUserId(null);
      setResetPasswordValue('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Réinitialisation impossible.');
    }
  }

  async function handlePaymentAction(paymentId: number, action: 'approve' | 'reject') {
    setBusyPaymentId(paymentId);
    try {
      await ownerFetch(`/super-admin/subscription-payments/${paymentId}`, {
        method: 'PATCH',
        body: JSON.stringify({ action }),
      });
      toast.success(
        action === 'approve'
          ? 'Paiement validé et formule activée pour le commerce.'
          : 'Demande marquée comme rejetée.'
      );
      await loadOverview();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Validation impossible.');
    } finally {
      setBusyPaymentId(null);
    }
  }

  async function handleVerifyFeexPayPayment(paymentId: number) {
    setBusyPaymentId(paymentId);
    try {
      const res = await ownerFetch<{ remoteStatus: string }>(`/super-admin/subscription-payments/${paymentId}/verify-feexpay`, {
        method: 'POST',
      });
      if (res.remoteStatus === 'SUCCESSFUL' || res.remoteStatus === 'SUCCESS' || res.remoteStatus === 'PAID') {
        toast.success('Paiement confirmé via FeexPay et formule activée !');
      } else {
        toast.info(`Statut FeexPay actuel : ${res.remoteStatus}`);
      }
      await loadOverview();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Impossible de joindre FeexPay.');
    } finally {
      setBusyPaymentId(null);
    }
  }

  async function handleVerifyStripePayment(paymentId: number) {
    setBusyPaymentId(paymentId);
    try {
      const res = await ownerFetch<{ remoteStatus: string }>(`/super-admin/subscription-payments/${paymentId}/verify-stripe`, {
        method: 'POST',
      });
      if (res.remoteStatus === 'PAID') {
        toast.success('Paiement confirmé via Stripe et formule activée !');
      } else {
        toast.info(`Statut Stripe actuel : ${res.remoteStatus}`);
      }
      await loadOverview();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Impossible de joindre Stripe.');
    } finally {
      setBusyPaymentId(null);
    }
  }

  async function handleUpdateLeadStatus(leadId: number, nextStatus: ContactLead['status']) {
    setBusyLeadId(leadId);
    try {
      await ownerFetch(`/super-admin/messages/${leadId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      toast.success('Statut du message mis à jour.');
      await loadOverview();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Mise à jour impossible.');
    } finally {
      setBusyLeadId(null);
    }
  }

  async function handleDeleteLead(leadId: number) {
    setBusyLeadId(leadId);
    try {
      await ownerFetch(`/super-admin/messages/${leadId}`, { method: 'DELETE' });
      setPendingDeleteLeadId(null);
      if (selectedLeadId === leadId) setSelectedLeadId(null);
      toast.success('Message supprimé.');
      await loadOverview();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Suppression impossible.');
    } finally {
      setBusyLeadId(null);
    }
  }

  const filteredOrgs = useMemo(() => {
    if (!overview) return [];
    const q = searchQuery.trim().toLowerCase();
    const list = overview.organizations.filter((org) => {
      if (planFilter !== 'all' && org.plan !== planFilter) return false;
      if (statusFilter !== 'all' && org.status !== statusFilter) return false;
      if (activityFilter === 'inactive_zero' && org.sales_count > 0) return false;
      if (activityFilter === 'active_sales' && org.sales_count === 0) return false;
      if (activityFilter === 'expiring' && !isExpiringOrExpired(org.plan_expires_at)) return false;
      if (!q) return true;
      return (
        org.name.toLowerCase().includes(q) ||
        (org.owner_name ?? '').toLowerCase().includes(q) ||
        (org.owner_email ?? '').toLowerCase().includes(q) ||
        (org.owner_phone ?? '').toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'sales_desc') return b.sales_count - a.sales_count;
      if (sortBy === 'revenue_desc') return (b.revenue_total ?? 0) - (a.revenue_total ?? 0);
      if (sortBy === 'name_asc') return a.name.localeCompare(b.name, 'fr');
      return b.id - a.id;
    });
  }, [overview, searchQuery, planFilter, statusFilter, activityFilter, sortBy]);

  const filteredPayments = useMemo(() => {
    if (!overview?.subscriptionPayments) return [];
    const q = paymentSearch.trim().toLowerCase();
    return overview.subscriptionPayments.filter((p) => {
      if (paymentStatusFilter !== 'all' && p.status !== paymentStatusFilter) return false;
      if (paymentChannelFilter !== 'all' && p.payment_channel !== paymentChannelFilter) return false;
      if (!q) return true;
      return (
        (p.organization_name ?? '').toLowerCase().includes(q) ||
        (p.owner_email ?? '').toLowerCase().includes(q) ||
        (p.provider_reference ?? '').toLowerCase().includes(q)
      );
    });
  }, [overview, paymentSearch, paymentStatusFilter, paymentChannelFilter]);

  const filteredLeads = useMemo(() => {
    if (!overview?.messages) return [];
    const q = leadSearch.trim().toLowerCase();
    return overview.messages.filter((lead) => {
      if (leadStatusFilter !== 'all' && lead.status !== leadStatusFilter) return false;
      if (!q) return true;
      return (
        lead.full_name.toLowerCase().includes(q) ||
        (lead.business_name ?? '').toLowerCase().includes(q) ||
        lead.email.toLowerCase().includes(q) ||
        lead.message.toLowerCase().includes(q)
      );
    });
  }, [overview, leadSearch, leadStatusFilter]);

  const activeLead = useMemo(() => {
    if (filteredLeads.length === 0) return null;
    return filteredLeads.find((l) => l.id === selectedLeadId) ?? filteredLeads[0];
  }, [filteredLeads, selectedLeadId]);

  const pendingPayments = useMemo(
    () => (overview?.subscriptionPayments ?? []).filter((p) => p.status === 'pending_validation'),
    [overview]
  );

  const expiringOrgs = useMemo(
    () => (overview?.organizations ?? []).filter((o) => isExpiringOrExpired(o.plan_expires_at)),
    [overview]
  );

  function handleExportCurrentCsv() {
    if (!overview) return;
    if (activeView === 'payments') {
      exportCsvFile(
        `FrigoGest_Paiements_${new Date().toISOString().slice(0, 10)}.csv`,
        ['ID', 'Commerce', 'Email', 'Plan', 'Cycle', 'Canal', 'Référence', 'Montant', 'Statut', 'Date'],
        filteredPayments.map((p) => [
          p.id,
          p.organization_name ?? '',
          p.owner_email ?? '',
          p.plan,
          p.billing_cycle,
          p.payment_channel,
          p.provider_reference,
          p.amount,
          p.status,
          p.created_at,
        ])
      );
      toast.success('Export CSV des paiements téléchargé.');
      return;
    }
    if (activeView === 'leads') {
      exportCsvFile(
        `FrigoGest_Messages_${new Date().toISOString().slice(0, 10)}.csv`,
        ['ID', 'Nom', 'Commerce', 'Email', 'Téléphone', 'Statut', 'Date', 'Message'],
        filteredLeads.map((l) => [l.id, l.full_name, l.business_name, l.email, l.phone, l.status, l.created_at, l.message])
      );
      toast.success('Export CSV des messages téléchargé.');
      return;
    }
    exportCsvFile(
      `FrigoGest_Commerces_${new Date().toISOString().slice(0, 10)}.csv`,
      ['ID', 'Commerce', 'Responsable', 'Email', 'Téléphone', 'Plan', 'Statut', 'Dépôts', 'Utilisateurs', 'Ventes', 'CA Total', 'Expiration'],
      filteredOrgs.map((o) => [
        o.id,
        o.name,
        o.owner_name ?? '',
        o.owner_email ?? '',
        o.owner_phone ?? '',
        o.plan,
        o.status,
        o.stores_count,
        o.users_count,
        o.sales_count,
        Math.round(o.revenue_total ?? 0),
        o.plan_expires_at ?? '',
      ])
    );
    toast.success('Export CSV des commerces téléchargé.');
  }

  async function handleDownloadCoursePdf() {
    try {
      const response = await fetch('/Cours_Complet_FrigoGest.pdf');
      if (!response.ok) {
        throw new Error('Impossible de récupérer le document PDF.');
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'Cours_Complet_FrigoGest.pdf';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success('Cours complet PDF téléchargé.');
    } catch {
      toast.error('Le téléchargement du PDF a échoué.');
    }
  }

  // ============================================================================
  // AUTH GATE (LOGIN OR FIRST OWNER CLAIM)
  // ============================================================================
  if (!token) {
    const needsFirstClaim = !status.claimed && !status.envPasscodeConfigured;

    return (
      <div className="min-h-screen bg-[#F4F7FB] dark:bg-[#050E1B] text-slate-900 dark:text-slate-100 flex flex-col justify-center px-4 py-10">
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

          <div className="bg-white dark:bg-[#0B1C33] border border-slate-200 dark:border-slate-800 rounded-2xl p-8 shadow-lg shadow-slate-950/5">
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
                  : 'Accès Console SaaS FrigoGest'}
              </h1>
              <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-300">
                {needsFirstClaim
                  ? 'Créez l’unique compte propriétaire pour superviser les poissonneries inscrites, gérer leurs abonnements et suivre les paiements.'
                  : status.envPasscodeConfigured
                  ? 'Entrez votre clé propriétaire configurée côté serveur.'
                  : 'Connectez-vous pour piloter vos clients, abonnements FeexPay et demandes.'}
              </p>
            </div>

            {statusLoading ? (
              <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">Chargement de la console...</div>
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
                    className="w-full px-3.5 py-2 text-sm bg-white dark:bg-[#081528] border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500"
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
                    Mot de passe (8 caractères min.) *
                  </label>
                  <input
                    id="sa-pass"
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full px-3.5 py-2 text-sm bg-white dark:bg-[#081528] border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500"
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
                    className="w-full px-3.5 py-2 text-sm bg-white dark:bg-[#081528] border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500"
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
                  className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#0B1F3A] dark:bg-teal-600 rounded-lg hover:bg-[#132d52] dark:hover:bg-teal-500 transition-colors flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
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
                    className="w-full px-3.5 py-2 text-sm bg-white dark:bg-[#081528] border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500"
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
                  className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#0B1F3A] dark:bg-teal-600 rounded-lg hover:bg-[#132d52] dark:hover:bg-teal-500 transition-colors flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                >
                  {status.envPasscodeConfigured ? <KeyRound className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
                  <span>{authLoading ? 'Connexion...' : 'Accéder à la console'}</span>
                </button>
              </form>
            )}

            <div className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Documentation &amp; cours complet (API, MCP, Supabase, Laravel)
              </span>
              <button
                type="button"
                onClick={handleDownloadCoursePdf}
                className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 border border-teal-200 dark:border-teal-800 hover:bg-teal-100 dark:hover:bg-teal-900/60 transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Cours PDF</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ============================================================================
  // AUTHENTICATED CLEAN SAAS CONSOLE
  // ============================================================================
  const stats = overview?.stats;

  const navItems: {
    id: AdminView;
    label: string;
    icon: typeof LayoutDashboard;
    badge?: number;
    badgeTone?: 'amber' | 'neutral';
  }[] = [
    { id: 'overview', label: 'Vue d’ensemble', icon: LayoutDashboard },
    { id: 'orgs', label: 'Commerces & Clients', icon: Building2, badge: stats?.totalOrgs ?? 0, badgeTone: 'neutral' },
    {
      id: 'payments',
      label: 'Paiements',
      icon: CreditCard,
      badge: stats?.pendingPaymentRequests ?? 0,
      badgeTone: (stats?.pendingPaymentRequests ?? 0) > 0 ? 'amber' : 'neutral',
    },
    {
      id: 'leads',
      label: 'Messages Vitrine',
      icon: Inbox,
      badge: stats?.unreadLeads ?? 0,
      badgeTone: (stats?.unreadLeads ?? 0) > 0 ? 'amber' : 'neutral',
    },
  ];

  const viewMeta: Record<AdminView, { title: string; subtitle: string }> = {
    overview: {
      title: 'Vue d’ensemble de la plateforme',
      subtitle: 'Indicateurs clés, paiements à valider et échéances prioritaires',
    },
    orgs: {
      title: 'Commerces & Clients inscrits',
      subtitle: 'Pilotez les formules, dépôts et comptes utilisateurs de chaque poissonnerie',
    },
    payments: {
      title: 'Paiements & Abonnements',
      subtitle: 'Vérification FeexPay automatique ou validation manuelle des transferts',
    },
    leads: {
      title: 'Messages & Demandes Vitrine',
      subtitle: 'Suivi commercial des prospects issus du site public',
    },
  };

  const renderSidebarContent = (onNavigate?: () => void) => (
    <div className="flex flex-col h-full bg-white dark:bg-[#081528] border-r border-slate-200 dark:border-slate-800">
      <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800/80">
        <FrigoGestLogo />
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Console Propriétaire</span>
          <div className="flex items-center gap-1">
            <span
              className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${
                overview?.feexpay?.configured
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
              }`}
            >
              {overview?.feexpay?.configured
                ? `FeexPay ${overview.feexpay.mode === 'live' ? 'Live' : 'Test'}`
                : 'Manuel'}
            </span>
            {overview?.stripe?.configured && (
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded border bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800">
                Stripe {overview.stripe.mode === 'live' ? 'Live' : 'Test'}
              </span>
            )}
          </div>
        </div>
      </div>

      <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveView(item.id);
                onNavigate?.();
              }}
              className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                active
                  ? 'bg-[#0B1F3A] text-white dark:bg-teal-600 dark:text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </span>
              {item.badge !== undefined && item.badge > 0 && (
                <span
                  className={`font-mono text-[11px] font-semibold px-2 py-0.5 rounded-md tabular-nums ${
                    active
                      ? 'bg-white/20 text-white'
                      : item.badgeTone === 'amber'
                      ? 'bg-[#F97316]/15 text-[#EA580C] dark:text-[#FB923C]'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="p-4 border-t border-slate-100 dark:border-slate-800/80 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">{owner?.fullName || 'Propriétaire'}</div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{owner?.email}</div>
          </div>
          <ThemeToggle />
        </div>

        <button
          type="button"
          onClick={handleDownloadCoursePdf}
          className="w-full px-3 py-2 rounded-lg text-xs font-semibold bg-teal-50 dark:bg-teal-950/50 text-teal-800 dark:text-teal-300 border border-teal-200 dark:border-teal-800 hover:bg-teal-100 dark:hover:bg-teal-900/60 inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
        >
          <FileText className="w-3.5 h-3.5" />
          <span>Cours Développeur (PDF)</span>
        </button>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onBackToVitrine}
            className="px-2.5 py-2 rounded-lg text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700 inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Vitrine</span>
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="px-2.5 py-2 rounded-lg text-xs font-medium bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-950/70 inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sortir</span>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F4F7FB] dark:bg-[#050E1B] text-slate-900 dark:text-slate-100 flex">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">{renderSidebarContent()}</aside>

      {/* Mobile Sidebar Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-950/50" onClick={() => setMobileNavOpen(false)} />
          <div className="relative w-72 max-w-[85vw] h-full z-10">{renderSidebarContent(() => setMobileNavOpen(false))}</div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Clean Sticky Header */}
        <header className="sticky top-0 z-20 bg-white/95 dark:bg-[#081528]/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-4 sm:px-8 py-3.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Ouvrir le menu"
              className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h1 className="font-display text-lg sm:text-xl font-bold text-[#0B1F3A] dark:text-white truncate">
                {viewMeta[activeView].title}
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate hidden sm:block">
                {viewMeta[activeView].subtitle}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={loadOverview}
              disabled={dataLoading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${dataLoading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Actualiser</span>
            </button>
            <button
              type="button"
              onClick={handleExportCurrentCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#0B1F3A] dark:bg-teal-600 text-white hover:bg-[#132D52] dark:hover:bg-teal-500 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Exporter CSV</span>
            </button>
          </div>
        </header>

        {/* Main Workspace Body */}
        <main className="flex-1 p-4 sm:p-8 max-w-6xl w-full mx-auto space-y-6">
          {dataError && (
            <div className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-xl px-4 py-3">
              {dataError}
            </div>
          )}

          {/* ================================================================ */}
          {/* VIEW 1: VUE D'ENSEMBLE                                           */}
          {/* ================================================================ */}
          {activeView === 'overview' && (
            <div className="space-y-6">
              {/* 4 Crisp KPI Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                <div className="bg-white dark:bg-[#0B1C33] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                    <span>Commerces actifs</span>
                    <Building2 className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                  </div>
                  <div className="mt-3 font-display text-2xl font-bold text-[#0B1F3A] dark:text-white tabular-nums">
                    {stats?.activeOrgs ?? 0}
                    <span className="ml-1.5 text-xs font-normal text-slate-400">/ {stats?.totalOrgs ?? 0} inscrits</span>
                  </div>
                  <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {stats?.totalStores ?? 0} dépôts · {stats?.totalUsers ?? 0} comptes
                  </div>
                </div>

                <div className="bg-white dark:bg-[#0B1C33] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                    <span>Abonnements payants</span>
                    <ShieldCheck className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                  </div>
                  <div className="mt-3 font-display text-2xl font-bold text-[#0B1F3A] dark:text-white tabular-nums">
                    {stats?.paidOrgs ?? 0}
                  </div>
                  <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">Plans Croissance & Entreprise</div>
                </div>

                <div className="bg-white dark:bg-[#0B1C33] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                    <span>Revenus abonnements</span>
                    <CreditCard className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  </div>
                  <div className="mt-3 font-display text-2xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                    {formatMoney(stats?.verifiedBillingRevenue ?? 0)}
                  </div>
                  <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">Encaissements validés</div>
                </div>

                <div className="bg-white dark:bg-[#0B1C33] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                    <span>Actions en attente</span>
                    <Clock className="w-4 h-4 text-[#F97316]" />
                  </div>
                  <div className="mt-3 font-display text-2xl font-bold text-[#F97316] tabular-nums">
                    {(stats?.pendingPaymentRequests ?? 0) + (stats?.unreadLeads ?? 0)}
                  </div>
                  <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {stats?.pendingPaymentRequests ?? 0} paiements · {stats?.unreadLeads ?? 0} messages
                  </div>
                </div>
              </div>

              {/* Action Queues */}
              <div className="grid lg:grid-cols-2 gap-6">
                {/* Pending Payments Queue */}
                <section className="bg-white dark:bg-[#0B1C33] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
                    <div>
                      <h2 className="font-display text-base font-bold text-[#0B1F3A] dark:text-white">
                        Paiements en attente ({pendingPayments.length})
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">À vérifier via FeexPay ou valider manuellement</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveView('payments')}
                      className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <span>Voir tout</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {pendingPayments.length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                      Aucun paiement en attente pour le moment.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {pendingPayments.slice(0, 5).map((p) => (
                        <div key={p.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                              {p.organization_name || `Org #${p.organization_id}`}
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                              {PLAN_LABELS[p.plan]} ({p.billing_cycle === 'annual' ? 'Annuel' : 'Mensuel'}) ·{' '}
                              {CHANNEL_LABELS[p.payment_channel] || p.payment_channel}
                            </div>
                            {p.provider_reference && (
                              <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                Réf : {p.provider_reference}
                              </div>
                            )}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-mono text-sm font-bold text-[#0B1F3A] dark:text-white tabular-nums mr-1">
                              {formatMoney(p.amount)}
                            </span>
                            {p.payment_channel === 'feexpay' && p.provider_reference && (
                              <button
                                type="button"
                                disabled={busyPaymentId === p.id}
                                onClick={() => handleVerifyFeexPayPayment(p.id)}
                                className="px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 cursor-pointer disabled:opacity-50"
                              >
                                Vérifier FeexPay
                              </button>
                            )}
                            {p.payment_channel === 'stripe' && p.provider_reference && (
                              <button
                                type="button"
                                disabled={busyPaymentId === p.id}
                                onClick={() => handleVerifyStripePayment(p.id)}
                                className="px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 cursor-pointer disabled:opacity-50"
                              >
                                Vérifier Stripe
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={busyPaymentId === p.id}
                              onClick={() => handlePaymentAction(p.id, 'approve')}
                              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer disabled:opacity-50"
                            >
                              Valider
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {/* Expiring Orgs & Recent Leads */}
                <section className="bg-white dark:bg-[#0B1C33] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
                    <div>
                      <h2 className="font-display text-base font-bold text-[#0B1F3A] dark:text-white">
                        Échéances & Derniers messages
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Renouvellements &lt; 7 jours et prospects récents
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveView('leads')}
                      className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <span>Messagerie</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {expiringOrgs.slice(0, 3).map((org) => (
                      <div key={`exp-${org.id}`} className="p-4 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">{org.name}</div>
                          <div className="text-xs text-amber-700 dark:text-amber-400 mt-0.5">
                            Échéance : {formatDate(org.plan_expires_at)} ({PLAN_LABELS[org.plan]})
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setActiveView('orgs');
                            loadOrgDetail(org.id);
                          }}
                          className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          Gérer
                        </button>
                      </div>
                    ))}

                    {(overview?.messages ?? []).slice(0, 4).map((lead) => (
                      <div key={`lead-${lead.id}`} className="p-4 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                              {lead.full_name}
                            </span>
                            {lead.status === 'new' && (
                              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#F97316]/15 text-[#EA580C] dark:text-[#FB923C]">
                                Nouveau
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">{lead.message}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedLeadId(lead.id);
                            setActiveView('leads');
                          }}
                          className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                        >
                          Lire
                        </button>
                      </div>
                    ))}

                    {expiringOrgs.length === 0 && (overview?.messages ?? []).length === 0 && (
                      <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                        Tout est à jour sur la plateforme.
                      </div>
                    )}
                  </div>
                </section>
              </div>
            </div>
          )}

          {/* ================================================================ */}
          {/* VIEW 2: COMMERCES & CLIENTS                                      */}
          {/* ================================================================ */}
          {activeView === 'orgs' && (
            <div className="space-y-4">
              {/* Compact Horizontal Filter Bar */}
              <div className="bg-white dark:bg-[#0B1C33] border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
                <div className="relative lg:col-span-2">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Rechercher commerce, gérant, email..."
                    className="w-full pl-8 pr-3 py-2 text-xs bg-slate-50 dark:bg-[#081528] border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>

                <select
                  value={planFilter}
                  onChange={(e) => setPlanFilter(e.target.value as 'all' | SubscriptionPlan)}
                  className="px-3 py-2 text-xs bg-slate-50 dark:bg-[#081528] border border-slate-200 dark:border-slate-700 rounded-lg"
                >
                  <option value="all">Tous les plans</option>
                  <option value="decouverte">Découverte</option>
                  <option value="croissance">Croissance</option>
                  <option value="entreprise">Entreprise</option>
                </select>

                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'suspended')}
                  className="px-3 py-2 text-xs bg-slate-50 dark:bg-[#081528] border border-slate-200 dark:border-slate-700 rounded-lg"
                >
                  <option value="all">Tous statuts</option>
                  <option value="active">Actifs</option>
                  <option value="suspended">Suspendus</option>
                </select>

                <select
                  value={activityFilter}
                  onChange={(e) => setActivityFilter(e.target.value as typeof activityFilter)}
                  className="px-3 py-2 text-xs bg-slate-50 dark:bg-[#081528] border border-slate-200 dark:border-slate-700 rounded-lg"
                >
                  <option value="all">Toute activité</option>
                  <option value="active_sales">Avec ventes</option>
                  <option value="inactive_zero">Inactifs (0 vente)</option>
                  <option value="expiring">Échéance &lt; 7 jours</option>
                </select>

                <div className="flex items-center gap-2">
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                    className="flex-1 px-2.5 py-2 text-xs bg-slate-50 dark:bg-[#081528] border border-slate-200 dark:border-slate-700 rounded-lg"
                  >
                    <option value="newest">Plus récents</option>
                    <option value="sales_desc">Nb ventes</option>
                    <option value="revenue_desc">CA cumulé</option>
                    <option value="name_asc">Nom A–Z</option>
                  </select>
                  <button
                    type="button"
                    title="Réinitialiser"
                    onClick={() => {
                      setSearchQuery('');
                      setPlanFilter('all');
                      setStatusFilter('all');
                      setActivityFilter('all');
                      setSortBy('newest');
                    }}
                    className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-800 dark:hover:text-white cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Clean 5-Column Breathable Table */}
              <div className="bg-white dark:bg-[#0B1C33] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                {filteredOrgs.length === 0 ? (
                  <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">
                    Aucun commerce ne correspond à vos filtres.
                  </div>
                ) : (
                  <>
                    {/* Mobile Cards */}
                    <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800/80">
                      {filteredOrgs.map((org) => (
                        <div key={org.id} className="p-4 space-y-2.5 text-xs">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="font-semibold text-sm text-slate-900 dark:text-white truncate">{org.name}</div>
                              <div className="text-slate-500 dark:text-slate-400 truncate">
                                {org.owner_name || 'Gérant'} · {org.owner_email || '—'}
                              </div>
                            </div>
                            <span
                              className={`px-2 py-0.5 rounded font-semibold shrink-0 ${
                                org.status === 'active'
                                  ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300'
                              }`}
                            >
                              {org.status === 'active' ? 'Actif' : 'Suspendu'}
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                            <span>
                              {PLAN_LABELS[org.plan]} · {org.sales_count} ventes
                            </span>
                            <span className="font-mono font-bold tabular-nums">{formatMoney(org.revenue_total ?? 0)}</span>
                          </div>
                          <div className="flex items-center justify-between pt-1">
                            <span className="text-[11px] text-slate-400">
                              Exp : {formatDate(org.plan_expires_at)}
                            </span>
                            <button
                              type="button"
                              onClick={() => loadOrgDetail(org.id)}
                              className="px-3 py-1.5 rounded-lg bg-[#0B1F3A] dark:bg-teal-600 text-white font-semibold cursor-pointer"
                            >
                              Gérer
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Desktop 5-Column Table */}
                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead className="bg-slate-50 dark:bg-[#11223B] text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                          <tr>
                            <th className="text-left px-5 py-3 font-semibold">Commerce & Gérant</th>
                            <th className="text-left px-4 py-3 font-semibold">Formule</th>
                            <th className="text-right px-4 py-3 font-semibold">Activité / CA</th>
                            <th className="text-left px-4 py-3 font-semibold">Statut & Échéance</th>
                            <th className="text-right px-5 py-3 font-semibold">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                          {filteredOrgs.map((org) => {
                            const expiringSoon = isExpiringOrExpired(org.plan_expires_at);
                            return (
                              <tr
                                key={org.id}
                                className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                              >
                                <td className="px-5 py-3.5">
                                  <div className="font-semibold text-sm text-[#0B1F3A] dark:text-white">{org.name}</div>
                                  <div className="text-slate-500 dark:text-slate-400 mt-0.5">
                                    {org.owner_name || 'Administrateur'} · {org.owner_email || '—'}
                                  </div>
                                </td>
                                <td className="px-4 py-3.5">
                                  <span
                                    className={`inline-block px-2.5 py-1 rounded-md font-semibold ${
                                      org.plan === 'entreprise'
                                        ? 'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300'
                                        : org.plan === 'croissance'
                                        ? 'bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300'
                                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                                    }`}
                                  >
                                    {PLAN_LABELS[org.plan]}
                                  </span>
                                  <div className="text-[11px] text-slate-400 mt-1">
                                    {org.stores_count} dépôt(s) · {org.users_count} compte(s)
                                  </div>
                                </td>
                                <td className="px-4 py-3.5 text-right font-mono tabular-nums">
                                  <div className="font-bold text-slate-900 dark:text-white">
                                    {formatMoney(org.revenue_total ?? 0)}
                                  </div>
                                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                    {org.sales_count} ventes · {org.products_count} art.
                                  </div>
                                </td>
                                <td className="px-4 py-3.5">
                                  <div className="flex items-center gap-2">
                                    <span
                                      className={`px-2 py-0.5 rounded font-semibold ${
                                        org.status === 'active'
                                          ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                          : 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300'
                                      }`}
                                    >
                                      {org.status === 'active' ? 'Actif' : 'Suspendu'}
                                    </span>
                                  </div>
                                  <div
                                    className={`text-[11px] mt-1 font-mono ${
                                      expiringSoon ? 'text-amber-600 dark:text-amber-400 font-semibold' : 'text-slate-400'
                                    }`}
                                  >
                                    {org.plan_expires_at ? `Exp : ${formatDate(org.plan_expires_at)}` : 'Sans expiration'}
                                  </div>
                                </td>
                                <td className="px-5 py-3.5 text-right">
                                  <button
                                    type="button"
                                    onClick={() => loadOrgDetail(org.id)}
                                    className="px-3 py-1.5 rounded-lg bg-[#0B1F3A] dark:bg-teal-600 hover:bg-[#132D52] dark:hover:bg-teal-500 text-white font-semibold cursor-pointer"
                                  >
                                    Gérer
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {/* ================================================================ */}
          {/* VIEW 3: PAIEMENTS                                                */}
          {/* ================================================================ */}
          {activeView === 'payments' && (
            <div className="space-y-4">
              {/* Filter Tabs + Search + Channel */}
              <div className="bg-white dark:bg-[#0B1C33] border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-[#081528] rounded-lg">
                  {(
                    [
                      { id: 'pending_validation', label: `À valider (${pendingPayments.length})` },
                      { id: 'all', label: 'Tous' },
                      { id: 'paid', label: 'Validés' },
                      { id: 'rejected', label: 'Rejetés' },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setPaymentStatusFilter(t.id)}
                      className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer transition-colors ${
                        paymentStatusFilter === t.id
                          ? 'bg-white dark:bg-[#0B1C33] text-[#0B1F3A] dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2.5 flex-1 sm:flex-initial">
                  <div className="relative flex-1 sm:w-56">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={paymentSearch}
                      onChange={(e) => setPaymentSearch(e.target.value)}
                      placeholder="Commerce ou référence..."
                      className="w-full pl-8 pr-3 py-2 text-xs bg-slate-50 dark:bg-[#081528] border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500"
                    />
                  </div>
                  <select
                    value={paymentChannelFilter}
                    onChange={(e) => setPaymentChannelFilter(e.target.value as 'all' | PaymentChannel)}
                    className="px-3 py-2 text-xs bg-slate-50 dark:bg-[#081528] border border-slate-200 dark:border-slate-700 rounded-lg"
                  >
                    <option value="all">Tous canaux</option>
                    {Object.entries(CHANNEL_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="bg-white dark:bg-[#0B1C33] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                {filteredPayments.length === 0 ? (
                  <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">
                    Aucune transaction dans cette catégorie.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 dark:bg-[#11223B] text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                        <tr>
                          <th className="text-left px-5 py-3 font-semibold">Date</th>
                          <th className="text-left px-4 py-3 font-semibold">Commerce</th>
                          <th className="text-left px-4 py-3 font-semibold">Formule</th>
                          <th className="text-left px-4 py-3 font-semibold">Canal & Référence</th>
                          <th className="text-right px-4 py-3 font-semibold">Montant</th>
                          <th className="text-right px-5 py-3 font-semibold">Statut / Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                        {filteredPayments.map((p) => (
                          <tr key={p.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                            <td className="px-5 py-3.5 font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap">
                              {formatDate(p.created_at)}
                            </td>
                            <td className="px-4 py-3.5">
                              <div className="font-semibold text-slate-900 dark:text-white">
                                {p.organization_name || `Org #${p.organization_id}`}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">{p.owner_email || '—'}</div>
                            </td>
                            <td className="px-4 py-3.5">
                              <span className="font-semibold text-slate-800 dark:text-slate-200">{PLAN_LABELS[p.plan]}</span>
                              <div className="text-[11px] text-slate-400">{p.billing_cycle === 'annual' ? 'Annuel' : 'Mensuel'}</div>
                            </td>
                            <td className="px-4 py-3.5">
                              <div className="font-medium text-slate-800 dark:text-slate-200">
                                {CHANNEL_LABELS[p.payment_channel] || p.payment_channel}
                              </div>
                              <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                {p.provider_reference || 'Sans référence'}
                              </div>
                            </td>
                            <td className="px-4 py-3.5 text-right font-mono font-bold text-[#0B1F3A] dark:text-white tabular-nums whitespace-nowrap">
                              {formatMoney(p.amount)}
                            </td>
                            <td className="px-5 py-3.5 text-right whitespace-nowrap">
                              {p.status === 'pending_validation' ? (
                                <div className="inline-flex items-center gap-1.5">
                                  {p.payment_channel === 'feexpay' && p.provider_reference && (
                                    <button
                                      type="button"
                                      disabled={busyPaymentId === p.id}
                                      onClick={() => handleVerifyFeexPayPayment(p.id)}
                                      className="px-2.5 py-1.5 rounded-lg bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 font-semibold cursor-pointer disabled:opacity-50"
                                    >
                                      FeexPay API
                                    </button>
                                  )}
                                  {p.payment_channel === 'stripe' && p.provider_reference && (
                                    <button
                                      type="button"
                                      disabled={busyPaymentId === p.id}
                                      onClick={() => handleVerifyStripePayment(p.id)}
                                      className="px-2.5 py-1.5 rounded-lg bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 font-semibold cursor-pointer disabled:opacity-50"
                                    >
                                      Stripe API
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    disabled={busyPaymentId === p.id}
                                    onClick={() => handlePaymentAction(p.id, 'approve')}
                                    className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer disabled:opacity-50"
                                  >
                                    Valider
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busyPaymentId === p.id}
                                    onClick={() => handlePaymentAction(p.id, 'reject')}
                                    className="px-2.5 py-1.5 rounded-lg bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-900 font-semibold cursor-pointer disabled:opacity-50"
                                  >
                                    Rejeter
                                  </button>
                                </div>
                              ) : p.status === 'paid' ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 font-semibold">
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>Validé</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 font-semibold">
                                  <XCircle className="w-3.5 h-3.5" />
                                  <span>Rejeté</span>
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ================================================================ */}
          {/* VIEW 4: MESSAGES VITRINE (INBOX SPLIT VIEW)                      */}
          {/* ================================================================ */}
          {activeView === 'leads' && (
            <div className="space-y-4">
              <div className="bg-white dark:bg-[#0B1C33] border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-[#081528] rounded-lg">
                  {(
                    [
                      { id: 'all', label: 'Tous' },
                      { id: 'new', label: `Nouveaux (${stats?.unreadLeads ?? 0})` },
                      { id: 'read', label: 'Lus' },
                      { id: 'replied', label: 'Répondus' },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setLeadStatusFilter(t.id)}
                      className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                        leadStatusFilter === t.id
                          ? 'bg-white dark:bg-[#0B1C33] text-[#0B1F3A] dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                <div className="relative w-full sm:w-64">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={leadSearch}
                    onChange={(e) => setLeadSearch(e.target.value)}
                    placeholder="Nom, commerce, email..."
                    className="w-full pl-8 pr-3 py-2 text-xs bg-slate-50 dark:bg-[#081528] border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>
              </div>

              {filteredLeads.length === 0 ? (
                <div className="bg-white dark:bg-[#0B1C33] border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center text-xs text-slate-500 dark:text-slate-400">
                  Aucun message prospect pour le moment.
                </div>
              ) : (
                <div className="grid lg:grid-cols-12 gap-5 items-start">
                  {/* Left Inbox List */}
                  <div className="lg:col-span-5 bg-white dark:bg-[#0B1C33] border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800/80 overflow-hidden">
                    {filteredLeads.map((lead) => {
                      const selected = activeLead?.id === lead.id;
                      return (
                        <button
                          key={lead.id}
                          type="button"
                          onClick={() => {
                            setSelectedLeadId(lead.id);
                            setPendingDeleteLeadId(null);
                          }}
                          className={`w-full text-left p-4 transition-colors cursor-pointer ${
                            selected
                              ? 'bg-teal-50/70 dark:bg-teal-950/40'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/30'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-sm text-[#0B1F3A] dark:text-white truncate">{lead.full_name}</span>
                            <span
                              className={`text-[10px] font-semibold px-2 py-0.5 rounded ${
                                lead.status === 'new'
                                  ? 'bg-[#F97316]/15 text-[#EA580C] dark:text-[#FB923C]'
                                  : lead.status === 'replied'
                                  ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              {LEAD_STATUS_LABELS[lead.status]}
                            </span>
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                            {lead.business_name || lead.email}
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2 mt-1.5">{lead.message}</p>
                        </button>
                      );
                    })}
                  </div>

                  {/* Right Thread View */}
                  {activeLead && (
                    <div className="lg:col-span-7 bg-white dark:bg-[#0B1C33] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
                      <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
                        <div>
                          <h2 className="font-display text-lg font-bold text-[#0B1F3A] dark:text-white">
                            {activeLead.full_name}
                          </h2>
                          {activeLead.business_name && (
                            <div className="text-xs font-medium text-teal-700 dark:text-teal-400 mt-0.5">
                              {activeLead.business_name}
                            </div>
                          )}
                          <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                            <a href={`mailto:${activeLead.email}`} className="inline-flex items-center gap-1 hover:text-teal-600">
                              <Mail className="w-3.5 h-3.5" />
                              <span>{activeLead.email}</span>
                            </a>
                            {activeLead.phone && (
                              <span className="inline-flex items-center gap-1">
                                <Phone className="w-3.5 h-3.5" />
                                <span>{activeLead.phone}</span>
                              </span>
                            )}
                            <span className="font-mono text-[11px]">{formatDate(activeLead.created_at)}</span>
                          </div>
                        </div>

                        <select
                          value={activeLead.status}
                          disabled={busyLeadId === activeLead.id}
                          onChange={(e) => handleUpdateLeadStatus(activeLead.id, e.target.value as ContactLead['status'])}
                          className="px-3 py-1.5 text-xs font-semibold bg-slate-50 dark:bg-[#081528] border border-slate-200 dark:border-slate-700 rounded-lg"
                        >
                          <option value="new">Nouveau</option>
                          <option value="read">Lu</option>
                          <option value="replied">Répondu</option>
                        </select>
                      </div>

                      <div className="text-sm leading-relaxed text-slate-700 dark:text-slate-200 whitespace-pre-wrap">
                        {activeLead.message}
                      </div>

                      <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                        <a
                          href={`mailto:${activeLead.email}?subject=FrigoGest%20-%20Suite%20à%20votre%20demande`}
                          onClick={() => {
                            if (activeLead.status !== 'replied') handleUpdateLeadStatus(activeLead.id, 'replied');
                          }}
                          className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#0B1F3A] dark:bg-teal-600 text-white hover:bg-[#132D52] dark:hover:bg-teal-500 inline-flex items-center gap-1.5"
                        >
                          <Mail className="w-3.5 h-3.5" />
                          <span>Répondre par email</span>
                        </a>

                        {pendingDeleteLeadId === activeLead.id ? (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={busyLeadId === activeLead.id}
                              onClick={() => handleDeleteLead(activeLead.id)}
                              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-red-600 text-white cursor-pointer"
                            >
                              Confirmer suppression
                            </button>
                            <button
                              type="button"
                              onClick={() => setPendingDeleteLeadId(null)}
                              className="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-100 dark:bg-slate-800 cursor-pointer"
                            >
                              Annuler
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setPendingDeleteLeadId(activeLead.id)}
                            className="px-3 py-1.5 rounded-lg text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Supprimer</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </main>
      </div>

      {/* ==================================================================== */}
      {/* DEDICATED SLIDE-OVER DRAWER: COMMERCE INSPECTOR                      */}
      {/* ==================================================================== */}
      {selectedOrgId !== null && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="fixed inset-0 bg-slate-950/45 backdrop-blur-[1px]"
            onClick={() => {
              setSelectedOrgId(null);
              setOrgDetail(null);
            }}
          />
          <aside className="relative z-10 w-full max-w-md h-full bg-white dark:bg-[#0B1C33] border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-teal-600 dark:text-teal-400">
                  Fiche commerce #{selectedOrgId}
                </span>
                <h2 className="font-display text-lg font-bold text-[#0B1F3A] dark:text-white truncate">
                  {orgDetail?.organization.name || 'Chargement...'}
                </h2>
              </div>
              <button
                type="button"
                aria-label="Fermer la fiche"
                onClick={() => {
                  setSelectedOrgId(null);
                  setOrgDetail(null);
                }}
                className="p-2 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-6 text-xs">
              {detailLoading || !orgDetail ? (
                <div className="py-12 text-center text-slate-500">Chargement des informations...</div>
              ) : (
                <>
                  {/* Contact & Summary */}
                  <div className="space-y-2 pb-5 border-b border-slate-100 dark:border-slate-800">
                    <div className="text-sm font-semibold text-[#0B1F3A] dark:text-white">
                      {orgDetail.organization.owner_name || 'Administrateur'}
                    </div>
                    <div className="text-slate-500 dark:text-slate-400">{orgDetail.organization.owner_email || '—'}</div>
                    {orgDetail.organization.owner_phone && (
                      <div className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                        <Phone className="w-3.5 h-3.5 text-teal-600" />
                        <span>{orgDetail.organization.owner_phone}</span>
                      </div>
                    )}
                    <div className="pt-2 flex items-center justify-between">
                      <span className="text-slate-500">CA cumulé enregistré</span>
                      <span className="font-mono text-sm font-bold text-teal-700 dark:text-teal-300 tabular-nums">
                        {formatMoney(orgDetail.organization.revenue_total ?? 0)}
                      </span>
                    </div>
                  </div>

                  {/* Plan & Status Controls */}
                  <div className="space-y-3 pb-5 border-b border-slate-100 dark:border-slate-800">
                    <div className="font-semibold text-slate-800 dark:text-slate-200">Abonnement & Accès</div>
                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1">Formule</label>
                        <select
                          value={orgDetail.organization.plan}
                          disabled={busyOrgId === orgDetail.organization.id}
                          onChange={(e) =>
                            handleUpdateOrganization(orgDetail.organization, {
                              plan: e.target.value as SubscriptionPlan,
                            })
                          }
                          className="w-full px-2.5 py-2 bg-slate-50 dark:bg-[#081528] border border-slate-200 dark:border-slate-700 rounded-lg font-medium"
                        >
                          <option value="decouverte">Découverte ({PLAN_PRICES.decouverte})</option>
                          <option value="croissance">Croissance ({PLAN_PRICES.croissance})</option>
                          <option value="entreprise">Entreprise ({PLAN_PRICES.entreprise})</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1">Statut du compte</label>
                        <button
                          type="button"
                          disabled={busyOrgId === orgDetail.organization.id}
                          onClick={() =>
                            handleUpdateOrganization(orgDetail.organization, {
                              status: orgDetail.organization.status === 'active' ? 'suspended' : 'active',
                            })
                          }
                          className={`w-full py-2 px-3 rounded-lg font-semibold border cursor-pointer ${
                            orgDetail.organization.status === 'active'
                              ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                              : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                          }`}
                        >
                          {orgDetail.organization.status === 'active' ? 'Suspendre l’accès' : 'Réactiver l’accès'}
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 pt-1">
                      <button
                        type="button"
                        disabled={busyOrgId === orgDetail.organization.id}
                        onClick={() => handleUpdateOrganization(orgDetail.organization, { extend_days: 30 })}
                        className="py-2 px-3 rounded-lg bg-teal-50 dark:bg-teal-950/50 border border-teal-200 dark:border-teal-800 text-teal-800 dark:text-teal-200 font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <CalendarPlus className="w-3.5 h-3.5" />
                        <span>Prolonger +30 j</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyOrgId === orgDetail.organization.id}
                        onClick={() => handleUpdateOrganization(orgDetail.organization, { extend_days: 365 })}
                        className="py-2 px-3 rounded-lg bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-800 text-sky-800 dark:text-sky-200 font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <CalendarPlus className="w-3.5 h-3.5" />
                        <span>Prolonger +1 an</span>
                      </button>
                    </div>
                  </div>

                  {/* Stores */}
                  <div className="space-y-2 pb-5 border-b border-slate-100 dark:border-slate-800">
                    <div className="font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                      <StoreIcon className="w-3.5 h-3.5 text-teal-600" />
                      <span>Points de vente ({orgDetail.stores.length})</span>
                    </div>
                    <div className="space-y-1.5">
                      {orgDetail.stores.map((s) => (
                        <div
                          key={s.id}
                          className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#081528] flex items-center justify-between gap-2"
                        >
                          <span className="font-medium text-slate-800 dark:text-slate-100 truncate">{s.name}</span>
                          <span className="font-mono text-[11px] text-slate-400">{s.code}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Team & Password Reset */}
                  <div className="space-y-2 pb-5 border-b border-slate-100 dark:border-slate-800">
                    <div className="font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5 text-sky-600" />
                      <span>Comptes utilisateurs ({orgDetail.users.length})</span>
                    </div>
                    <div className="space-y-2">
                      {orgDetail.users.map((u) => (
                        <div key={u.id} className="p-3 rounded-lg bg-slate-50 dark:bg-[#081528] space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-900 dark:text-white truncate">{u.full_name}</div>
                              <div className="text-[11px] text-slate-500 truncate">
                                {u.email} · {u.role}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setResetUserId(resetUserId === u.id ? null : u.id);
                                setResetPasswordValue('');
                              }}
                              className="px-2.5 py-1 rounded text-[11px] font-semibold bg-white dark:bg-[#0B1C33] border border-slate-200 dark:border-slate-700 cursor-pointer shrink-0"
                            >
                              Réinitialiser MDP
                            </button>
                          </div>
                          {resetUserId === u.id && (
                            <div className="flex items-center gap-2 pt-1">
                              <input
                                type="password"
                                minLength={6}
                                value={resetPasswordValue}
                                onChange={(e) => setResetPasswordValue(e.target.value)}
                                placeholder="Nouveau MDP (min 6 car.)"
                                className="flex-1 px-2.5 py-1.5 text-xs bg-white dark:bg-[#0B1C33] border border-slate-300 dark:border-slate-700 rounded-md"
                              />
                              <button
                                type="button"
                                onClick={() => handleResetUserPassword(u.id)}
                                className="px-3 py-1.5 rounded-md bg-teal-600 text-white font-semibold cursor-pointer"
                              >
                                OK
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Recent Audit Logs */}
                  {orgDetail.recentLogs.length > 0 && (
                    <div className="space-y-2 pb-5 border-b border-slate-100 dark:border-slate-800">
                      <div className="font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                        <Activity className="w-3.5 h-3.5 text-slate-500" />
                        <span>Dernières opérations</span>
                      </div>
                      <div className="space-y-1.5">
                        {orgDetail.recentLogs.slice(0, 8).map((log) => (
                          <div key={log.id} className="text-[11px] text-slate-600 dark:text-slate-300 flex justify-between gap-2">
                            <span className="truncate">
                              <strong className="font-mono text-teal-700 dark:text-teal-400">{log.action}</strong> · {log.details}
                            </span>
                            <span className="font-mono text-slate-400 shrink-0">{formatDate(log.created_at)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Danger Zone */}
                  <div className="space-y-2.5">
                    <div className="font-semibold text-red-700 dark:text-red-400 flex items-center gap-1.5">
                      <ShieldAlert className="w-3.5 h-3.5" />
                      <span>Zone sensible</span>
                    </div>
                    {pendingDeleteOrgId === orgDetail.organization.id ? (
                      <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 space-y-2.5">
                        <p className="text-red-700 dark:text-red-300">
                          Cette action supprime définitivement tous les dépôts, stocks, ventes et comptes de ce commerce.
                        </p>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={busyOrgId === orgDetail.organization.id}
                            onClick={() => handleDeleteOrganization(orgDetail.organization)}
                            className="px-3 py-1.5 rounded-lg bg-red-600 text-white font-semibold cursor-pointer"
                          >
                            Confirmer la suppression
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingDeleteOrgId(null)}
                            className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 cursor-pointer"
                          >
                            Annuler
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setPendingDeleteOrgId(orgDetail.organization.id)}
                        className="w-full py-2 px-3 rounded-lg border border-red-200 dark:border-red-900/70 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Supprimer ce commerce définitivement</span>
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
