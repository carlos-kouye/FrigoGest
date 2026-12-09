import { useEffect, useState } from 'react';
import { AlertCircle, Building2, CheckCircle2, Clock, CreditCard, Download, ExternalLink, Plus, RefreshCw, Shield, Smartphone, UserPlus } from 'lucide-react';
import { ROLE_LABELS, apiFetch, downloadAuthorizedFile, formatDateFr, formatMoney } from '../api/client.ts';
import type {
  BillingCycle,
  BillingSubscriptionInfo,
  PaymentChannel,
  Store,
  SubscriptionPlan,
  User,
  UserRole,
} from '../types.ts';
import { useToast } from './Toast.tsx';

interface AdminModuleProps {
  currentUser: User;
  stores: Store[];
  onStoresChanged: () => void;
}

interface AuditLog {
  id: number;
  user_name: string;
  action: string;
  entity_type: string;
  entity_id: string;
  details: string;
  created_at: string;
}

const CHANNEL_LABELS: Record<string, string> = {
  feexpay: 'FeexPay (Automatique)',
  stripe: 'Stripe (Carte bancaire)',
  mtn_momo: 'MTN MoMo',
  moov_money: 'Moov Money',
  celtiis_cash: 'Celtiis Cash',
  bank_transfer: 'Virement bancaire',
  manual: 'Validation manuelle',
};

const PAYMENT_STATUS_META = {
  pending_validation: {
    label: 'En attente validation',
    cls: 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800',
  },
  paid: {
    label: 'Validé & Payé',
    cls: 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
  },
  rejected: {
    label: 'Rejeté',
    cls: 'bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800',
  },
  cancelled: {
    label: 'Annulé',
    cls: 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700',
  },
} as const;

export function AdminModule({ currentUser, stores, onStoresChanged }: AdminModuleProps) {
  const toast = useToast();
  const [tab, setTab] = useState<'users' | 'stores' | 'settings' | 'audit' | 'billing'>('users');
  const [users, setUsers] = useState<User[]>([]);
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [paymentMethods, setPaymentMethods] = useState<{ id: number; name: string }[]>([]);
  const [billingInfo, setBillingInfo] = useState<BillingSubscriptionInfo | null>(null);

  const [newUser, setNewUser] = useState({ fullName: '', email: '', password: '', role: 'cashier' as UserRole });
  const [newStore, setNewStore] = useState({ name: '', code: '', address: '', phone: '', currency: 'FCFA' });
  const [newPm, setNewPm] = useState('');
  const [billingForm, setBillingForm] = useState<{
    plan: 'croissance' | 'entreprise';
    billingCycle: BillingCycle;
    paymentChannel: PaymentChannel;
    phoneNumber: string;
    network: 'MTN' | 'MOOV' | 'CELTIIS' | 'ORANGE' | 'WAVE';
    providerReference: string;
    notes: string;
  }>({
    plan: 'croissance',
    billingCycle: 'monthly',
    paymentChannel: 'feexpay',
    phoneNumber: '',
    network: 'MTN',
    providerReference: '',
    notes: '',
  });
  const [submittingBilling, setSubmittingBilling] = useState(false);
  const [verifyingRef, setVerifyingRef] = useState<string | null>(null);
  const [stripeCheckoutUrl, setStripeCheckoutUrl] = useState<string | null>(null);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  async function loadAll() {
    const [uRes, aRes, sRes, bRes] = await Promise.all([
      apiFetch<{ users: User[] }>('/admin/users'),
      apiFetch<{ logs: AuditLog[] }>('/admin/audit'),
      apiFetch<{ settings: Record<string, string>; paymentMethods: { id: number; name: string }[] }>('/admin/settings'),
      apiFetch<BillingSubscriptionInfo>('/billing/subscription'),
    ]);
    setUsers(uRes.users);
    setLogs(aRes.logs);
    setSettings(sRes.settings);
    setPaymentMethods(sRes.paymentMethods);
    setBillingInfo(bRes);
  }

  useEffect(() => {
    loadAll();
  }, [currentUser.activeStoreId]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const sessionId = params.get('stripe_session_id');
    const cancelled = params.get('stripe_cancelled');
    if (sessionId) {
      setTab('billing');
      apiFetch<{ remoteStatus: string }>(`/billing/stripe/verify/${encodeURIComponent(sessionId)}`, {
        method: 'POST',
      })
        .then((res) => {
          if (res.remoteStatus === 'PAID') {
            toast.success('Paiement Stripe confirmé ! Votre formule est activée.');
            setFeedback('Paiement Stripe confirmé ! Votre formule a été activée.');
          } else {
            toast.info(`Statut Stripe : ${res.remoteStatus}`);
          }
          return loadAll();
        })
        .catch((err) => {
          toast.error(err instanceof Error ? err.message : 'Vérification Stripe impossible.');
        })
        .finally(() => {
          window.history.replaceState({}, '', window.location.pathname);
        });
    } else if (cancelled) {
      setTab('billing');
      toast.info('Paiement Stripe annulé.');
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, []);

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setFeedback('');
    try {
      await apiFetch('/admin/users', {
        method: 'POST',
        body: JSON.stringify(newUser),
      });
      setNewUser({ fullName: '', email: '', password: '', role: 'cashier' });
      setFeedback('Compte utilisateur créé.');
      toast.success('Compte utilisateur créé.');
      await loadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur création utilisateur.';
      setError(msg);
      toast.error(msg);
    }
  }

  async function handleToggleUserActive(u: User) {
    setError('');
    try {
      await apiFetch(`/admin/users/${u.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: u.is_active !== 1 }),
      });
      toast.success(u.is_active === 1 ? 'Compte désactivé.' : 'Compte réactivé.');
      await loadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Action refusée.';
      setError(msg);
      toast.error(msg);
    }
  }

  async function handleChangeRole(u: User, role: UserRole) {
    try {
      await apiFetch(`/admin/users/${u.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ role }),
      });
      toast.success(`Rôle mis à jour pour ${u.full_name}.`);
      await loadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Impossible de modifier le rôle.';
      setError(msg);
      toast.error(msg);
    }
  }

  async function handleCreateStore(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setFeedback('');
    try {
      await apiFetch('/stores', { method: 'POST', body: JSON.stringify(newStore) });
      setNewStore({ name: '', code: '', address: '', phone: '', currency: 'FCFA' });
      setFeedback('Nouvel établissement créé avec ses paramètres par défaut.');
      toast.success('Nouvel établissement créé.');
      onStoresChanged();
      await loadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur création établissement.';
      setError(msg);
      toast.error(msg);
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setFeedback('');
    setError('');
    try {
      await apiFetch('/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({ settings }),
      });
      setFeedback('Paramètres de calcul enregistrés.');
      toast.success('Paramètres enregistrés.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur sauvegarde paramètres.';
      setError(msg);
      toast.error(msg);
    }
  }

  async function handleAddPaymentMethod(e: React.FormEvent) {
    e.preventDefault();
    if (!newPm.trim()) return;
    try {
      await apiFetch('/admin/payment-methods', { method: 'POST', body: JSON.stringify({ name: newPm }) });
      setNewPm('');
      toast.success('Mode de paiement ajouté.');
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur ajout mode de paiement.');
    }
  }

  async function handleSubmitBillingRequest(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setFeedback('');
    setStripeCheckoutUrl(null);
    setSubmittingBilling(true);
    try {
      if (billingForm.paymentChannel === 'feexpay' && billingInfo?.feexpay?.configured) {
        const res = await apiFetch<{ message: string; reference: string }>('/billing/feexpay/initiate', {
          method: 'POST',
          body: JSON.stringify({
            plan: billingForm.plan,
            billingCycle: billingForm.billingCycle,
            phoneNumber: billingForm.phoneNumber,
            network: billingForm.network,
          }),
        });
        setBillingForm((prev) => ({ ...prev, phoneNumber: '' }));
        setFeedback(`${res.message} (Référence : ${res.reference})`);
        toast.success('Demande Mobile Money envoyée via FeexPay.');
      } else if (billingForm.paymentChannel === 'stripe' && billingInfo?.stripe?.configured) {
        const res = await apiFetch<{ message: string; sessionId: string; checkoutUrl: string }>('/billing/stripe/initiate', {
          method: 'POST',
          body: JSON.stringify({
            plan: billingForm.plan,
            billingCycle: billingForm.billingCycle,
          }),
        });
        setStripeCheckoutUrl(res.checkoutUrl);
        setFeedback(`${res.message} (Session : ${res.sessionId})`);
        toast.success('Lien Stripe Checkout prêt. Cliquez sur le bouton pour payer par carte.');
      } else {
        const res = await apiFetch<{ message: string }>('/billing/requests', {
          method: 'POST',
          body: JSON.stringify(billingForm),
        });
        setBillingForm((prev) => ({ ...prev, providerReference: '', notes: '' }));
        setFeedback(res.message);
        toast.success('Demande d’abonnement transmise au propriétaire FrigoGest.');
      }
      await loadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur envoi demande abonnement.';
      setError(msg);
      toast.error(msg);
    } finally {
      setSubmittingBilling(false);
    }
  }

  async function handleVerifyGatewayPayment(channel: string, reference: string) {
    setError('');
    setFeedback('');
    setVerifyingRef(reference);
    try {
      const endpoint =
        channel === 'stripe'
          ? `/billing/stripe/verify/${encodeURIComponent(reference)}`
          : `/billing/feexpay/verify/${encodeURIComponent(reference)}`;
      const providerName = channel === 'stripe' ? 'Stripe' : 'FeexPay';
      const res = await apiFetch<{ remoteStatus: string }>(endpoint, {
        method: 'POST',
      });
      if (res.remoteStatus === 'SUCCESSFUL' || res.remoteStatus === 'SUCCESS' || res.remoteStatus === 'PAID') {
        toast.success(`Paiement confirmé par ${providerName} ! Votre formule est activée.`);
        setFeedback(`Paiement confirmé par ${providerName} ! Votre formule a été activée automatiquement.`);
      } else if (res.remoteStatus === 'FAILED' || res.remoteStatus === 'CANCELLED' || res.remoteStatus === 'EXPIRED') {
        toast.error(`La transaction ${providerName} a échoué, expiré ou été annulée.`);
        setError(`La transaction ${providerName} a échoué, expiré ou été annulée.`);
      } else {
        toast.info(`Statut ${providerName} actuel : ${res.remoteStatus || 'EN ATTENTE'}. Finalisez le paiement puis réessayez.`);
      }
      await loadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Vérification impossible.';
      setError(msg);
      toast.error(msg);
    } finally {
      setVerifyingRef(null);
    }
  }

  const inputCls =
    'w-full px-3 py-2 text-sm bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#0B1F3A] dark:text-white">Administration & Sécurité</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Utilisateurs, rôles configurables, multi-établissements, règles de calcul, sauvegardes et audit
          </p>
        </div>
        <button
          type="button"
          onClick={async () => {
            try {
              await downloadAuthorizedFile('/admin/backup', `FrigoGest_Backup_${new Date().toISOString().slice(0, 10)}.json`);
              toast.success('Sauvegarde JSON téléchargée.');
            } catch (err) {
              toast.error(err instanceof Error ? err.message : 'Erreur sauvegarde.');
            }
          }}
          className="px-4 py-2 text-xs font-semibold text-white bg-[#0B1F3A] dark:bg-[#0D9488] rounded-lg hover:bg-[#132d52] dark:hover:bg-[#0F766E] inline-flex items-center gap-2 cursor-pointer transition-colors"
        >
          <Download className="w-4 h-4" />
          <span>Sauvegarde JSON complète</span>
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg w-full sm:w-fit">
        {[
          { id: 'users', label: 'Utilisateurs & Rôles' },
          { id: 'stores', label: 'Établissements' },
          { id: 'billing', label: 'Abonnement & Paiements' },
          { id: 'settings', label: 'Calculs & Paiements' },
          { id: 'audit', label: 'Journal d’audit' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as typeof tab)}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
              tab === t.id ? 'bg-white dark:bg-[#0B1F3A] text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && <div className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-lg p-3">{error}</div>}
      {feedback && <div className="text-xs text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 rounded-lg p-3">{feedback}</div>}

      {tab === 'users' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-4 bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl p-6">
            <h2 className="font-display text-base font-bold text-[#0B1F3A] dark:text-white flex items-center gap-2 mb-4">
              <UserPlus className="w-4 h-4 text-sky-600 dark:text-sky-400" />
              <span>Créer un compte équipe</span>
            </h2>
            <form onSubmit={handleCreateUser} className="space-y-3">
              <input type="text" required placeholder="Nom complet *" value={newUser.fullName} onChange={(e) => setNewUser({ ...newUser, fullName: e.target.value })} className={inputCls} />
              <input type="email" required placeholder="Email *" value={newUser.email} onChange={(e) => setNewUser({ ...newUser, email: e.target.value })} className={inputCls} />
              <input type="password" required minLength={6} placeholder="Mot de passe (min 6 car.) *" value={newUser.password} onChange={(e) => setNewUser({ ...newUser, password: e.target.value })} className={inputCls} />
              <select value={newUser.role} onChange={(e) => setNewUser({ ...newUser, role: e.target.value as UserRole })} className={inputCls}>
                <option value="manager">Gestionnaire</option>
                <option value="cashier">Caissier</option>
                <option value="warehouse">Magasinier</option>
                <option value="admin">Administrateur</option>
              </select>
              <button type="submit" className="w-full py-2.5 text-sm font-semibold text-white bg-[#F97316] hover:bg-[#EA580C] rounded-lg cursor-pointer transition-colors">
                Créer le compte
              </button>
            </form>
          </div>

          <div className="lg:col-span-8 bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 font-display text-base font-semibold text-[#0B1F3A] dark:text-white flex items-center gap-2">
              <Shield className="w-4 h-4 text-teal-600 dark:text-teal-400" />
              <span>Comptes de l’établissement</span>
            </div>

            {/* Mobile user cards */}
            <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800/80">
              {users.map((u) => (
                <div key={u.id} className="p-4 space-y-2.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-white">{u.full_name}</div>
                      <div className="text-slate-500 dark:text-slate-400">{u.email}</div>
                    </div>
                    <span className={`font-semibold ${u.is_active === 1 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'}`}>
                      {u.is_active === 1 ? 'Actif' : 'Désactivé'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <select
                      value={u.role}
                      disabled={u.id === currentUser.id}
                      onChange={(e) => handleChangeRole(u, e.target.value as UserRole)}
                      className="px-2.5 py-1.5 bg-white dark:bg-[#0B172A] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
                    >
                      {Object.entries(ROLE_LABELS).map(([k, lbl]) => (
                        <option key={k} value={k}>{lbl}</option>
                      ))}
                    </select>
                    {u.id !== currentUser.id && (
                      <button type="button" onClick={() => handleToggleUserActive(u)} className="px-3 py-1.5 text-teal-700 dark:text-teal-400 bg-teal-50 dark:bg-teal-950/50 rounded-lg font-medium cursor-pointer">
                        {u.is_active === 1 ? 'Désactiver' : 'Activer'}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-[#11223B] text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="text-left px-5 py-3 font-medium">Nom</th>
                    <th className="text-left px-3 py-3 font-medium">Email</th>
                    <th className="text-left px-3 py-3 font-medium">Rôle</th>
                    <th className="text-left px-3 py-3 font-medium">Statut</th>
                    <th className="text-right px-5 py-3 font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td className="px-5 py-3 font-semibold text-slate-900 dark:text-white">{u.full_name}</td>
                      <td className="px-3 py-3 text-slate-600 dark:text-slate-300">{u.email}</td>
                      <td className="px-3 py-3">
                        <select
                          value={u.role}
                          disabled={u.id === currentUser.id}
                          onChange={(e) => handleChangeRole(u, e.target.value as UserRole)}
                          className="px-2 py-1 bg-white dark:bg-[#0B172A] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded"
                        >
                          {Object.entries(ROLE_LABELS).map(([k, lbl]) => (
                            <option key={k} value={k}>{lbl}</option>
                          ))}
                        </select>
                      </td>
                      <td className="px-3 py-3 font-semibold">
                        {u.is_active === 1 ? <span className="text-emerald-700 dark:text-emerald-400">Actif</span> : <span className="text-red-700 dark:text-red-400">Désactivé</span>}
                      </td>
                      <td className="px-5 py-3 text-right">
                        {u.id !== currentUser.id && (
                          <button type="button" onClick={() => handleToggleUserActive(u)} className="text-teal-700 dark:text-teal-400 hover:underline font-medium cursor-pointer">
                            {u.is_active === 1 ? 'Désactiver' : 'Activer'}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'stores' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl p-6">
            <h2 className="font-display text-base font-bold text-[#0B1F3A] dark:text-white flex items-center gap-2 mb-4">
              <Building2 className="w-4 h-4 text-sky-600 dark:text-sky-400" />
              <span>Ajouter un commerce / point de vente</span>
            </h2>
            <form onSubmit={handleCreateStore} className="space-y-3">
              <input type="text" required placeholder="Nom de la poissonnerie *" value={newStore.name} onChange={(e) => setNewStore({ ...newStore, name: e.target.value })} className={inputCls} />
              <div className="grid grid-cols-2 gap-3">
                <input type="text" required placeholder="Code (ex : BOUTIQUE-02)" value={newStore.code} onChange={(e) => setNewStore({ ...newStore, code: e.target.value })} className={`${inputCls} font-mono`} />
                <input type="text" placeholder="Devise (FCFA, EUR...)" value={newStore.currency} onChange={(e) => setNewStore({ ...newStore, currency: e.target.value })} className={inputCls} />
              </div>
              <input type="text" placeholder="Adresse" value={newStore.address} onChange={(e) => setNewStore({ ...newStore, address: e.target.value })} className={inputCls} />
              <button type="submit" className="w-full py-2.5 text-sm font-semibold text-white bg-[#F97316] hover:bg-[#EA580C] rounded-lg cursor-pointer transition-colors">
                Créer l’établissement
              </button>
            </form>
          </div>
          <div className="lg:col-span-7 bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
            <h2 className="font-display text-base font-semibold text-[#0B1F3A] dark:text-white">Établissements isolés dans FrigoGest</h2>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
              {stores.map((s) => (
                <div key={s.id} className="p-4 flex items-center justify-between text-sm">
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-white">{s.name}</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 font-mono">{s.code} · {s.address || 'Adresse non renseignée'}</div>
                  </div>
                  <span className="font-mono text-xs font-semibold text-sky-700 dark:text-sky-400">{s.currency}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'billing' && billingInfo && (
        <div className="space-y-6">
          {/* Plan overview & usage quotas */}
          <div className="grid lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Formule active</span>
                  <h2 className="font-display text-xl font-bold text-[#0B1F3A] dark:text-white">
                    Plan {billingInfo.pricing[billingInfo.organization.plan as SubscriptionPlan]?.label || billingInfo.organization.plan}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono">
                    Cycle : {billingInfo.organization.billing_cycle === 'annual' ? 'Annuel' : 'Mensuel'}
                    {billingInfo.organization.plan_expires_at
                      ? ` · Valide jusqu’au ${formatDateFr(billingInfo.organization.plan_expires_at)}`
                      : ''}
                  </p>
                </div>
                <span className="text-xs font-semibold px-2.5 py-1 rounded-md bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800">
                  {billingInfo.organization.status === 'active' ? 'Actif' : 'Suspendu'}
                </span>
              </div>

              <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                {[
                  {
                    label: 'Établissements / dépôts',
                    used: billingInfo.usage.storesCount,
                    max: billingInfo.limits.maxStores,
                  },
                  {
                    label: 'Articles actifs au catalogue',
                    used: billingInfo.usage.activeProductsCount,
                    max: billingInfo.limits.maxProducts,
                  },
                  {
                    label: 'Comptes utilisateurs',
                    used: billingInfo.usage.usersCount,
                    max: billingInfo.limits.maxUsers,
                  },
                ].map((q) => {
                  const pct = q.max ? Math.min(100, Math.round((q.used / q.max) * 100)) : 28;
                  const nearCap = q.max !== null && q.used >= q.max;
                  return (
                    <div key={q.label} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-600 dark:text-slate-300">{q.label}</span>
                        <span className="font-mono font-semibold text-[#0B1F3A] dark:text-white tabular-nums">
                          {q.used} / {q.max ?? 'Illimité'}
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          style={{ width: `${pct}%` }}
                          className={`h-full rounded-full transition-all ${
                            nearCap ? 'bg-[#F97316]' : 'bg-[#0D9488]'
                          }`}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Upgrade / FeexPay & Mobile Money Request Form */}
            <form
              onSubmit={handleSubmitBillingRequest}
              className="lg:col-span-7 bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-base font-bold text-[#0B1F3A] dark:text-white flex items-center gap-2">
                  <CreditCard className="w-4 h-4 text-[#F97316]" />
                  <span>Passer à un plan supérieur ou renouveler</span>
                </h2>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`text-[11px] font-semibold px-2.5 py-1 rounded-md border ${
                      billingInfo.feexpay?.configured
                        ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                        : 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                    }`}
                  >
                    {billingInfo.feexpay?.configured
                      ? `FeexPay (${billingInfo.feexpay.mode === 'live' ? 'Live' : 'Sandbox'})`
                      : 'FeexPay prêt · Manuel actif'}
                  </span>
                  {billingInfo.stripe?.configured && (
                    <span className="text-[11px] font-semibold px-2.5 py-1 rounded-md border bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800">
                      Stripe ({billingInfo.stripe.mode === 'live' ? 'Live' : 'Test'})
                    </span>
                  )}
                </div>
              </div>

              <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#081528] border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-[#0D9488] shrink-0 mt-0.5" />
                <span>
                  {billingForm.paymentChannel === 'feexpay' && billingInfo.feexpay?.configured
                    ? 'Paiement direct par notification push Mobile Money via FeexPay : entrez votre numéro avec indicatif (ex : 2290197000000) puis validez votre code secret sur votre téléphone.'
                    : billingForm.paymentChannel === 'stripe' && billingInfo.stripe?.configured
                    ? `Paiement sécurisé par carte bancaire (Visa, Mastercard) via Stripe Checkout en ${billingInfo.stripe.currency.toUpperCase()}. Cliquez sur « Payer par carte via Stripe » pour générer votre lien de paiement.`
                    : 'En mode transfert direct ou tant que les clés API (FeexPay / Stripe) ne sont pas renseignées sur le serveur, envoyez le montant puis saisissez votre référence pour activation rapide.'}
                </span>
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Formule souhaitée</label>
                  <select
                    value={billingForm.plan}
                    onChange={(e) => setBillingForm({ ...billingForm, plan: e.target.value as 'croissance' | 'entreprise' })}
                    className={inputCls}
                  >
                    <option value="croissance">
                      Croissance ({formatMoney(billingCyclePrice(billingInfo, 'croissance', billingForm.billingCycle))})
                    </option>
                    <option value="entreprise">
                      Entreprise ({formatMoney(billingCyclePrice(billingInfo, 'entreprise', billingForm.billingCycle))})
                    </option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Périodicité</label>
                  <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 dark:bg-[#081528] rounded-lg border border-slate-200 dark:border-slate-700">
                    <button
                      type="button"
                      onClick={() => setBillingForm({ ...billingForm, billingCycle: 'monthly' })}
                      className={`py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                        billingForm.billingCycle === 'monthly' ? 'bg-white dark:bg-[#0B1F3A] text-[#0B1F3A] dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Mensuel
                    </button>
                    <button
                      type="button"
                      onClick={() => setBillingForm({ ...billingForm, billingCycle: 'annual' })}
                      className={`py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                        billingForm.billingCycle === 'annual' ? 'bg-white dark:bg-[#0B1F3A] text-[#0B1F3A] dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Annuel (-2 mois)
                    </button>
                  </div>
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Canal de paiement</label>
                  <select
                    value={billingForm.paymentChannel}
                    onChange={(e) => {
                      setStripeCheckoutUrl(null);
                      setBillingForm({ ...billingForm, paymentChannel: e.target.value as PaymentChannel });
                    }}
                    className={inputCls}
                  >
                    {billingInfo.gateways.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.label}
                      </option>
                    ))}
                  </select>
                </div>

                {billingForm.paymentChannel === 'feexpay' && billingInfo.feexpay?.configured ? (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Opérateur Mobile Money</label>
                    <select
                      value={billingForm.network}
                      onChange={(e) => setBillingForm({ ...billingForm, network: e.target.value as typeof billingForm.network })}
                      className={inputCls}
                    >
                      <option value="MTN">MTN MoMo</option>
                      <option value="MOOV">Moov Money</option>
                      <option value="CELTIIS">Celtiis Cash</option>
                      <option value="ORANGE">Orange Money</option>
                      <option value="WAVE">Wave</option>
                    </select>
                  </div>
                ) : billingForm.paymentChannel === 'stripe' && billingInfo.stripe?.configured ? (
                  <div className="flex items-end">
                    <div className="w-full px-3 py-2 text-xs rounded-lg bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 text-sky-800 dark:text-sky-200">
                      Carte Visa / Mastercard · Activation automatique après paiement
                    </div>
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Référence transaction / ID transfert</label>
                    <input
                      type="text"
                      value={billingForm.providerReference}
                      onChange={(e) => setBillingForm({ ...billingForm, providerReference: e.target.value })}
                      placeholder="Ex : MOMO-2026-84512"
                      className={`${inputCls} font-mono`}
                    />
                  </div>
                )}
              </div>

              {billingForm.paymentChannel === 'feexpay' && billingInfo.feexpay?.configured ? (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Numéro Mobile Money avec indicatif *
                  </label>
                  <div className="relative">
                    <Smartphone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="tel"
                      required
                      value={billingForm.phoneNumber}
                      onChange={(e) => setBillingForm({ ...billingForm, phoneNumber: e.target.value })}
                      placeholder="Ex : 2290197000000"
                      className={`${inputCls} pl-9 font-mono`}
                    />
                  </div>
                </div>
              ) : billingForm.paymentChannel === 'stripe' && billingInfo.stripe?.configured ? null : (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Note complémentaire (optionnel)</label>
                  <input
                    type="text"
                    value={billingForm.notes}
                    onChange={(e) => setBillingForm({ ...billingForm, notes: e.target.value })}
                    placeholder="Numéro expéditeur ou précision pour la validation..."
                    className={inputCls}
                  />
                </div>
              )}

              {stripeCheckoutUrl && (
                <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs font-medium text-emerald-900 dark:text-emerald-200">
                    Votre page de paiement sécurisée Stripe est prête :
                  </span>
                  <a
                    href={stripeCheckoutUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white inline-flex items-center gap-1.5"
                  >
                    <span>Ouvrir Stripe Checkout</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div className="text-xs text-slate-600 dark:text-slate-300">
                  Montant à régler :{' '}
                  <strong className="font-mono text-base text-[#0B1F3A] dark:text-white tabular-nums">
                    {formatMoney(billingCyclePrice(billingInfo, billingForm.plan, billingForm.billingCycle))}
                  </strong>
                </div>
                <button
                  type="submit"
                  disabled={submittingBilling}
                  className="px-5 py-2.5 text-xs font-semibold text-white bg-[#F97316] hover:bg-[#EA580C] rounded-lg cursor-pointer transition-colors disabled:opacity-60"
                >
                  {submittingBilling
                    ? 'Traitement...'
                    : billingForm.paymentChannel === 'feexpay' && billingInfo.feexpay?.configured
                    ? 'Payer maintenant via FeexPay'
                    : billingForm.paymentChannel === 'stripe' && billingInfo.stripe?.configured
                    ? 'Payer par carte via Stripe'
                    : 'Enregistrer la demande d’activation'}
                </button>
              </div>
            </form>
          </div>

          {/* Billing Requests History */}
          <div className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 font-display text-base font-semibold text-[#0B1F3A] dark:text-white">
              Historique des demandes & paiements d’abonnement ({billingInfo.payments.length})
            </div>

            {billingInfo.payments.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                Aucune demande de paiement enregistrée pour votre organisation.
              </div>
            ) : (
              <>
                {/* Mobile cards */}
                <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800/80">
                  {billingInfo.payments.map((p) => {
                    const meta = PAYMENT_STATUS_META[p.status] || PAYMENT_STATUS_META.pending_validation;
                    return (
                      <div key={p.id} className="p-4 space-y-2 text-xs">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="font-semibold text-slate-900 dark:text-white capitalize">
                              Plan {p.plan} ({p.billing_cycle === 'annual' ? 'Annuel' : 'Mensuel'})
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              {CHANNEL_LABELS[p.payment_channel] || p.payment_channel} · {formatDateFr(p.created_at)}
                            </div>
                          </div>
                          <span className="font-mono font-bold text-[#0B1F3A] dark:text-white tabular-nums">
                            {formatMoney(p.amount)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            Réf : {p.provider_reference || '—'}
                          </span>
                          <div className="flex items-center gap-2">
                            <span className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${meta.cls}`}>
                              {meta.label}
                            </span>
                            {(p.payment_channel === 'feexpay' || p.payment_channel === 'stripe') && p.status === 'pending_validation' && p.provider_reference && (
                              <button
                                type="button"
                                disabled={verifyingRef === p.provider_reference}
                                onClick={() => handleVerifyGatewayPayment(p.payment_channel, p.provider_reference)}
                                className="px-2 py-0.5 rounded bg-teal-600 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                              >
                                <RefreshCw className={`w-3 h-3 ${verifyingRef === p.provider_reference ? 'animate-spin' : ''}`} />
                                <span>Vérifier</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Desktop table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 dark:bg-[#11223B] text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="text-left px-5 py-3 font-medium">Date</th>
                        <th className="text-left px-3 py-3 font-medium">Plan & Cycle</th>
                        <th className="text-left px-3 py-3 font-medium">Canal</th>
                        <th className="text-left px-3 py-3 font-medium">Référence</th>
                        <th className="text-right px-3 py-3 font-medium">Montant</th>
                        <th className="text-left px-5 py-3 font-medium">Statut</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {billingInfo.payments.map((p) => {
                        const meta = PAYMENT_STATUS_META[p.status] || PAYMENT_STATUS_META.pending_validation;
                        return (
                          <tr key={p.id}>
                            <td className="px-5 py-3 font-mono text-slate-600 dark:text-slate-300">{formatDateFr(p.created_at)}</td>
                            <td className="px-3 py-3 font-semibold text-slate-900 dark:text-white capitalize">
                              {p.plan} · {p.billing_cycle === 'annual' ? 'Annuel' : 'Mensuel'}
                            </td>
                            <td className="px-3 py-3 text-slate-700 dark:text-slate-300">
                              {CHANNEL_LABELS[p.payment_channel] || p.payment_channel}
                            </td>
                            <td className="px-3 py-3 font-mono text-slate-600 dark:text-slate-400">
                              {p.provider_reference || '—'}
                            </td>
                            <td className="px-3 py-3 text-right font-mono font-bold text-[#0B1F3A] dark:text-white tabular-nums">
                              {formatMoney(p.amount)}
                            </td>
                            <td className="px-5 py-3">
                              <div className="flex items-center gap-2">
                                <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border text-[11px] font-semibold ${meta.cls}`}>
                                  {p.status === 'paid' ? (
                                    <CheckCircle2 className="w-3 h-3" />
                                  ) : (
                                    <Clock className="w-3 h-3" />
                                  )}
                                  <span>{meta.label}</span>
                                </span>
                                {(p.payment_channel === 'feexpay' || p.payment_channel === 'stripe') && p.status === 'pending_validation' && p.provider_reference && (
                                  <button
                                    type="button"
                                    disabled={verifyingRef === p.provider_reference}
                                    onClick={() => handleVerifyGatewayPayment(p.payment_channel, p.provider_reference)}
                                    className="px-2.5 py-1 rounded bg-teal-600 hover:bg-teal-500 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                  >
                                    <RefreshCw className={`w-3 h-3 ${verifyingRef === p.provider_reference ? 'animate-spin' : ''}`} />
                                    <span>Vérifier statut</span>
                                  </button>
                                )}
                              </div>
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

      {tab === 'settings' && (
        <div className="grid lg:grid-cols-2 gap-6">
          <form onSubmit={handleSaveSettings} className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <h2 className="font-display text-base font-bold text-[#0B1F3A] dark:text-white">Méthodes de calcul centralisées</h2>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Valorisation du stock</label>
              <select
                value={settings.valuation_method || 'weighted_avg'}
                onChange={(e) => setSettings({ ...settings, valuation_method: e.target.value })}
                className={inputCls}
              >
                <option value="weighted_avg">Coût Moyen Pondéré (recommandé)</option>
                <option value="last_entry_cost">Dernier prix d’entrée</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Convention de signe des écarts d’inventaire</label>
              <select
                value={settings.variance_sign_convention || 'physical_minus_theoretical'}
                onChange={(e) => setSettings({ ...settings, variance_sign_convention: e.target.value })}
                className={inputCls}
              >
                <option value="physical_minus_theoretical">Physique − Théorique (négatif = manquant)</option>
              </select>
            </div>
            <button type="submit" className="px-5 py-2 text-sm font-semibold text-white bg-[#0B1F3A] dark:bg-[#0D9488] rounded-lg cursor-pointer">
              Sauvegarder les règles
            </button>
          </form>

          <div className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <h2 className="font-display text-base font-bold text-[#0B1F3A] dark:text-white">Modes de paiement en caisse</h2>
            <form onSubmit={handleAddPaymentMethod} className="flex gap-2">
              <input type="text" value={newPm} onChange={(e) => setNewPm(e.target.value)} placeholder="Ex : Chèque, Wave, MTN MoMo..." className={`flex-1 ${inputCls}`} />
              <button type="submit" className="px-4 py-2 text-xs font-semibold text-white bg-[#0D9488] hover:bg-[#0F766E] rounded-lg inline-flex items-center gap-1 cursor-pointer">
                <Plus className="w-4 h-4" />
                <span>Ajouter</span>
              </button>
            </form>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
              {paymentMethods.map((pm) => (
                <div key={pm.id} className="px-4 py-2.5 text-sm text-slate-800 dark:text-slate-200">{pm.name}</div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'audit' && (
        <div className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 font-display text-base font-semibold text-[#0B1F3A] dark:text-white">
            Historique des opérations sensibles
          </div>

          {/* Mobile audit cards */}
          <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800/80">
            {logs.map((l) => (
              <div key={l.id} className="p-4 space-y-1 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-semibold text-teal-700 dark:text-teal-400">{l.action}</span>
                  <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">{l.created_at}</span>
                </div>
                <div className="font-medium text-slate-900 dark:text-white">{l.user_name}</div>
                <p className="text-slate-600 dark:text-slate-300">{l.details}</p>
              </div>
            ))}
          </div>

          {/* Desktop audit table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-[#11223B] text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="text-left px-5 py-3 font-medium">Horodatage</th>
                  <th className="text-left px-3 py-3 font-medium">Utilisateur</th>
                  <th className="text-left px-3 py-3 font-medium">Action</th>
                  <th className="text-left px-5 py-3 font-medium">Détails</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {logs.map((l) => (
                  <tr key={l.id}>
                    <td className="px-5 py-2.5 font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap">{l.created_at}</td>
                    <td className="px-3 py-2.5 font-medium text-slate-900 dark:text-white whitespace-nowrap">{l.user_name}</td>
                    <td className="px-3 py-2.5 font-mono text-teal-700 dark:text-teal-400 whitespace-nowrap">{l.action}</td>
                    <td className="px-5 py-2.5 text-slate-600 dark:text-slate-300">{l.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

function billingCyclePrice(
  info: BillingSubscriptionInfo,
  plan: 'croissance' | 'entreprise',
  cycle: BillingCycle
): number {
  const entry = info.pricing[plan];
  if (!entry) return plan === 'entreprise' ? (cycle === 'annual' ? 350000 : 35000) : cycle === 'annual' ? 150000 : 15000;
  return cycle === 'annual' ? entry.annual : entry.monthly;
}
