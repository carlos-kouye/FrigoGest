import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Boxes,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  CreditCard,
  FileSpreadsheet,
  Fish,
  Layers,
  Lock,
  Menu,
  Minus,
  Monitor,
  Package,
  Plus,
  Quote,
  ShieldCheck,
  ShoppingCart,
  Smartphone,
  Snowflake,
  Star,
  Store,
  TrendingDown,
  TrendingUp,
  Truck,
  Users,
  Utensils,
  Wallet,
  X,
} from 'lucide-react';
import {
  AnimatePresence,
  motion,
  useMotionTemplate,
  useMotionValue,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
} from 'motion/react';
import { apiFetch, formatMoney } from '../api/client.ts';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';
import { ThemeToggle } from '../theme.tsx';
import type { SubscriptionPlan } from '../types.ts';
import { FrigoGestLogo } from './AquaGestLogo.tsx';
import { PWAInstallButton } from './PWAInstallButton.tsx';

interface VitrinePageProps {
  onOpenApp: (mode?: 'register' | 'login', plan?: SubscriptionPlan) => void;
  onOpenSuperAdmin: () => void;
  isAuthenticated: boolean;
}

const EASE_OUT = [0.16, 1, 0.3, 1] as const;

const OCEAN_BUBBLES = [
  { left: '12%', size: 6, delay: '0s', duration: '10s' },
  { left: '28%', size: 9, delay: '2s', duration: '12s' },
  { left: '49%', size: 5, delay: '1s', duration: '9s' },
  { left: '68%', size: 11, delay: '3.4s', duration: '13s' },
  { left: '83%', size: 7, delay: '0.6s', duration: '11s' },
  { left: '92%', size: 8, delay: '4.2s', duration: '12.5s' },
];

const DEMO_PACKAGINGS = [
  { label: 'Au kilo', unit: 'kg', weightKg: 1, price: 1450 },
  { label: 'Carton 20 kg', unit: 'Carton', weightKg: 20, price: 28000 },
  { label: 'Paquet 5 kg', unit: 'Paquet', weightKg: 5, price: 7150 },
];

const PREVIEW_BARS = [
  { day: 'Lun', rev: 52, profit: 30 },
  { day: 'Mar', rev: 68, profit: 42 },
  { day: 'Mer', rev: 59, profit: 36 },
  { day: 'Jeu', rev: 82, profit: 51 },
  { day: 'Ven', rev: 93, profit: 59 },
  { day: 'Sam', rev: 100, profit: 65 },
  { day: 'Dim', rev: 76, profit: 48 },
];

const PROCESS_STEPS = [
  {
    step: '01',
    icon: Layers,
    title: 'Création guidée',
    summary: 'Ouvrez votre espace isolé, choisissez votre devise et créez votre premier point de vente en 2 minutes.',
    outcome: 'Import Excel (.xlsx) prêt dès le départ',
  },
  {
    step: '02',
    icon: Snowflake,
    title: 'Catalogue & Réceptions',
    summary: 'Définissez vos espèces, poids par carton et arrivages fournisseurs en kilogrammes.',
    outcome: 'Coût Moyen Pondéré (CMP) calculé auto',
  },
  {
    step: '03',
    icon: ShoppingCart,
    title: 'Caisse & Crédits',
    summary: 'Vendez au kilo, paquet ou carton avec remises fidélité et suivi des acomptes clients.',
    outcome: 'Stock déduit et ticket imprimé en 1 clic',
  },
  {
    step: '04',
    icon: ClipboardCheck,
    title: 'Inventaires & Bénéfices',
    summary: 'Saisissez la pesée physique, les avaries et vos dépenses pour isoler la marge réelle.',
    outcome: 'Écarts exacts & export comptable .xlsx',
  },
];

const TESTIMONIALS = [
  {
    name: 'Clarisse Dossou',
    role: 'Gérante · Poissonnerie Océan Frais',
    city: 'Cotonou',
    photo: '/src/assets/images/testimonial_fishshop_owner_1796200883147.jpg',
    quote:
      'Avant, nos fiches Excel décalaient dès qu’on vendait à la fois au kilo et au carton. Aujourd’hui, chaque passage en caisse met à jour notre stock réel et nos caissières encaissent deux fois plus vite.',
    result: 'Inventaires bouclés en 15 min · Zéro écart caché',
  },
  {
    name: 'Moussa Adebayo',
    role: 'Directeur · Dépôt Frigorifique Atlantique',
    city: 'Lomé',
    photo: '/src/assets/images/testimonial_depot_manager_1796200885052.jpg',
    quote:
      'Avec plusieurs chambres froides et des grossistes à crédit, on perdait la trace de certains règlements partiels. FrigoGest nous donne l’état exact de chaque client et de nos dettes fournisseurs à la minute.',
    result: 'Suivi multi-dépôts · Recouvrement crédit maîtrisé',
  },
  {
    name: 'Koffi Mensah',
    role: 'Responsable achats · Comptoir Halieutique CHR',
    city: 'Abidjan',
    photo: '/src/assets/images/testimonial_chr_supplier_1796200885778.jpg',
    quote:
      'Ce qui nous a convaincus, c’est l’export comptable Excel et le calcul du bénéfice net après déduction des avaries et dépenses de glace. On sait enfin ce qu’on gagne vraiment chaque semaine.',
    result: 'Bénéfice net calculé en direct · Exports .xlsx',
  },
];

const SUBSCRIPTION_PLANS: {
  id: SubscriptionPlan;
  name: string;
  audience: string;
  monthlyPrice: number;
  annualPrice: number;
  limits: string;
  summary: string;
  features: string[];
  cta: string;
  recommended?: boolean;
}[] = [
  {
    id: 'decouverte',
    name: 'Découverte',
    audience: 'Pour démarrer votre poissonnerie sans engagement',
    monthlyPrice: 0,
    annualPrice: 0,
    limits: '1 point de vente · 25 articles actifs · 2 comptes utilisateurs',
    summary:
      'Un espace complet et réellement exploitable dès le premier jour pour remplacer vos cahiers et classeurs Excel.',
    features: [
      'Catalogue complet (achat/kg, vente kg & carton, seuils)',
      'Caisse rapide avec tickets et sorties de stock automatiques',
      'Suivi en direct des bénéfices nets et des pertes',
      'Export comptable Excel (.xlsx)',
    ],
    cta: 'Démarrer gratuitement',
  },
  {
    id: 'croissance',
    name: 'Croissance',
    audience: 'Pour poissonneries établies et gestion des crédits',
    monthlyPrice: 15000,
    annualPrice: 150000,
    limits: 'Jusqu’à 3 points de vente · Articles illimités · 10 utilisateurs',
    summary:
      'Débloquez la fidélisation client, le recouvrement des ventes à crédit et le pilotage complet des fournisseurs.',
    features: [
      'Plafonds de crédit clients & remises fidélité automatiques',
      'Grand livre fournisseurs, réceptions et soldes dus',
      'Journal des écarts de caisse & dépenses d’exploitation',
      'Droits d’accès dédiés (Gérant, Caissier, Magasinier)',
    ],
    cta: 'Choisir Croissance',
    recommended: true,
  },
  {
    id: 'entreprise',
    name: 'Entreprise',
    audience: 'Pour grossistes et réseaux multi-chambres froides',
    monthlyPrice: 35000,
    annualPrice: 350000,
    limits: 'Points de vente illimités · Utilisateurs illimités · Multi-dépôts',
    summary:
      'Centralisez tous vos comptoirs et entrepôts frigorifiques avec sauvegarde complète et accompagnement prioritaire.',
    features: [
      'Consolidation instantanée sur tous vos dépôts',
      'Importation & audit multi-feuilles de gros volumes Excel',
      'Sauvegarde complète JSON à la demande',
      'Accompagnement personnalisé à la mise en service',
    ],
    cta: 'Choisir Entreprise',
  },
];

const FAQ_ITEMS = [
  {
    q: 'Le plan gratuit Découverte permet-il vraiment de travailler au quotidien ?',
    a: 'Oui. Il inclut la gestion complète des produits au kilo et au carton, la caisse rapide avec tickets, le suivi des pertes et bénéfices nets ainsi que l’export Excel jusqu’à 25 articles actifs et 2 utilisateurs. Vous évoluez vers Croissance ou Entreprise uniquement lorsque votre volume l’exige.',
  },
  {
    q: 'Faut-il savoir utiliser des logiciels complexes pour être à l’aise ?',
    a: 'Non. Dès votre inscription, un assistant guidé configure votre établissement en trois étapes. Chaque écran est pensé autour du vocabulaire réel d’une poissonnerie (espèces, cartons, kilos, avaries, crédits clients, règlements fournisseurs) et s’utilise aussi bien au bureau que sur smartphone en chambre froide.',
  },
  {
    q: 'Comment sont gérés les achats en cartons et les ventes au détail au kilo ?',
    a: 'Vous définissez une seule fois le poids standard d’un carton par produit (par exemple 10 kg ou 20 kg). Lorsque vous réceptionnez 15 cartons, le stock augmente de 300 kg et le Coût Moyen Pondéré (CMP) est mis à jour. En caisse, vous vendez librement au kilo, au paquet ou au carton : tout est converti et déduit sans calcul manuel.',
  },
  {
    q: 'Comment sont suivis les clients à crédit et les dettes fournisseurs ?',
    a: 'Chaque client dispose d’un plafond de crédit paramétrable, d’un palier fidélité appliquant sa remise en caisse et d’un grand livre des acomptes et règlements. Côté fournisseurs, vous tracez chaque bon de réception et vos paiements successifs pour connaître votre solde exact à tout moment.',
  },
  {
    q: 'Mes données sont-elles séparées des autres commerces inscrits ?',
    a: 'Oui, totalement. Chaque compte créé ouvre un espace commercial cloisonné. Vos stocks, prix d’achat, clients, ventes et collaborateurs (Gérant, Caissier, Magasinier) restent strictement privés et inaccessibles aux autres établissements.',
  },
  {
    q: 'Comment fonctionne l’activation des plans payants par Mobile Money ?',
    a: 'Les connecteurs MTN MoMo, Moov Money, Celtiis Cash, Fedapay et Kkiapay sont architecturés dans la plateforme. Tant que les clés API marchands de production ne sont pas renseignées, toute demande soumise depuis l’onglet Abonnement est vérifiée et activée manuellement par le propriétaire FrigoGest.',
  },
];

function ShowcaseImage({
  src,
  alt,
  className = '',
}: {
  src: string;
  alt: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        className={`w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-[#0B1F3A] via-[#102B4F] to-teal-900 text-teal-200 p-6 ${className}`}
      >
        <Fish className="w-10 h-10 mb-2 opacity-70" />
        <span className="text-xs font-medium text-center opacity-80">{alt}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`w-full h-full object-cover ${className}`}
    />
  );
}

function OceanTorchCard({
  title,
  meta,
  img,
  idx,
}: {
  title: string;
  meta: string;
  img: string;
  idx: number;
}) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [isLit, setIsLit] = useState(false);

  const rawX = useMotionValue(150);
  const rawY = useMotionValue(105);
  const smoothX = useSpring(rawX, { stiffness: 280, damping: 24 });
  const smoothY = useSpring(rawY, { stiffness: 280, damping: 24 });

  const tiltX = useSpring(0, { stiffness: 220, damping: 22 });
  const tiltY = useSpring(0, { stiffness: 220, damping: 22 });

  const spotlightMask = useMotionTemplate`radial-gradient(190px circle at ${smoothX}px ${smoothY}px, rgba(0,0,0,1) 0%, rgba(0,0,0,0.88) 42%, rgba(0,0,0,0.08) 80%, transparent 100%)`;
  const beamOverlay = useMotionTemplate`radial-gradient(210px circle at ${smoothX}px ${smoothY}px, rgba(20, 184, 166, 0.34), rgba(249, 115, 22, 0.12) 48%, transparent 78%)`;

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const rect = cardRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    rawX.set(x);
    rawY.set(y);
    const nx = (x / rect.width - 0.5) * 2;
    const ny = (y / rect.height - 0.5) * 2;
    tiltX.set(-ny * 3.5);
    tiltY.set(nx * 3.5);
    if (!isLit) setIsLit(true);
  }

  function handlePointerLeave() {
    tiltX.set(0);
    tiltY.set(0);
    setIsLit(false);
  }

  return (
    <motion.div
      ref={cardRef}
      initial={{ opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.2 }}
      transition={{ duration: 0.4, delay: idx * 0.06, ease: EASE_OUT }}
      style={{ rotateX: tiltX, rotateY: tiltY, transformPerspective: 900 }}
      onPointerMove={handlePointerMove}
      onPointerEnter={() => setIsLit(true)}
      onPointerLeave={handlePointerLeave}
      onClick={() => setIsLit((v) => !v)}
      className="group relative bg-white dark:bg-[#0B1C33] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-md shadow-slate-900/5 hover:shadow-xl hover:shadow-teal-950/15 transition-shadow duration-300 cursor-pointer"
    >
      <div className="relative aspect-[4/3] bg-[#03101E] overflow-hidden">
        <div className="absolute inset-0 transition-transform duration-500 group-hover:scale-105 opacity-60 sm:opacity-45 brightness-75 sm:brightness-55 saturate-90">
          <ShowcaseImage src={img} alt={title} />
        </div>

        <motion.div
          style={{
            WebkitMaskImage: spotlightMask,
            maskImage: spotlightMask,
          }}
          animate={{ opacity: isLit ? 1 : 0.25 }}
          transition={{ duration: 0.2 }}
          className="absolute inset-0 transition-transform duration-500 group-hover:scale-105"
        >
          <ShowcaseImage src={img} alt={title} className="brightness-115 contrast-110 saturate-120" />
        </motion.div>

        <motion.div
          style={{ background: beamOverlay }}
          animate={{ opacity: isLit ? 1 : 0 }}
          transition={{ duration: 0.18 }}
          className="absolute inset-0 pointer-events-none mix-blend-screen"
        />
      </div>

      <div className="p-5 bg-white dark:bg-[#0D213B] border-t border-slate-100 dark:border-slate-800/80">
        <h3 className="font-display text-base font-bold text-[#0B1F3A] dark:text-white">{title}</h3>
        <p className="mt-1 text-xs sm:text-sm text-slate-600 dark:text-slate-300">{meta}</p>
      </div>
    </motion.div>
  );
}

export function VitrinePage({ onOpenApp, onOpenSuperAdmin, isAuthenticated }: VitrinePageProps) {
  const heroRef = useRef<HTMLElement>(null);
  const dashboardStageRef = useRef<HTMLDivElement>(null);
  const prefersReducedMotion = useReducedMotion();
  const { isInstalled } = usePWAInstall();

  const [heroBeamActive, setHeroBeamActive] = useState(false);
  const [heroTab, setHeroTab] = useState<'overview' | 'pos' | 'coldroom'>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>('monthly');

  const heroRawX = useMotionValue(700);
  const heroRawY = useMotionValue(240);
  const heroX = useSpring(heroRawX, { stiffness: 190, damping: 24, mass: 0.45 });
  const heroY = useSpring(heroRawY, { stiffness: 190, damping: 24, mass: 0.45 });

  const heroTorchMask = useMotionTemplate`radial-gradient(320px circle at ${heroX}px ${heroY}px, rgba(0,0,0,1) 0%, rgba(0,0,0,0.9) 36%, rgba(0,0,0,0.32) 62%, transparent 80%)`;
  const heroTorchHalo = useMotionTemplate`radial-gradient(400px circle at ${heroX}px ${heroY}px, rgba(20, 184, 166, 0.34), rgba(14, 165, 233, 0.14) 45%, transparent 74%)`;
  const heroHotspot = useMotionTemplate`radial-gradient(130px circle at ${heroX}px ${heroY}px, rgba(204, 251, 241, 0.25), transparent 72%)`;

  // Smooth 3D perspective scroll-driven lift that straightens upright on scroll
  const { scrollYProgress: dashboardScroll } = useScroll({
    target: dashboardStageRef,
    offset: ['start 85%', 'start 26%'],
  });
  const smoothScroll = useSpring(dashboardScroll, { stiffness: 140, damping: 24, mass: 0.4 });
  const rawRotateX = useTransform(smoothScroll, [0, 1], [10, 0]);
  const rawScale = useTransform(smoothScroll, [0, 1], [0.97, 1]);
  const rawY = useTransform(smoothScroll, [0, 1], [22, 0]);

  useEffect(() => {
    const el = heroRef.current;
    if (el) {
      const rect = el.getBoundingClientRect();
      heroRawX.set(rect.width * 0.5);
      heroRawY.set(rect.height * 0.32);
    }
  }, [heroRawX, heroRawY]);

  const [selectedDemoPkg, setSelectedDemoPkg] = useState(1);
  const [demoQty, setDemoQty] = useState(3);
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  const [contactForm, setContactForm] = useState({
    fullName: '',
    businessName: '',
    email: '',
    phone: '',
    message: '',
  });
  const [contactLoading, setContactLoading] = useState(false);
  const [contactSuccess, setContactSuccess] = useState('');
  const [contactError, setContactError] = useState('');

  const activePkg = DEMO_PACKAGINGS[selectedDemoPkg];
  const simTotalKg = demoQty * activePkg.weightKg;
  const simTotalAmount = demoQty * activePkg.price;

  function handleHeroPointerMove(e: React.PointerEvent<HTMLElement>) {
    const rect = heroRef.current?.getBoundingClientRect();
    if (!rect) return;
    heroRawX.set(e.clientX - rect.left);
    heroRawY.set(e.clientY - rect.top);
    if (!heroBeamActive) setHeroBeamActive(true);
  }

  function closeMenuAndScroll(href: string) {
    setMobileMenuOpen(false);
    const target = document.querySelector(href);
    if (target) target.scrollIntoView({ behavior: 'smooth' });
  }

  async function handleContactSubmit(e: React.FormEvent) {
    e.preventDefault();
    setContactError('');
    setContactSuccess('');
    setContactLoading(true);
    try {
      const res = await apiFetch<{ ok: boolean; message: string }>('/contact', {
        method: 'POST',
        body: JSON.stringify(contactForm),
      });
      setContactSuccess(res.message);
      setContactForm({ fullName: '', businessName: '', email: '', phone: '', message: '' });
    } catch (err) {
      setContactError(err instanceof Error ? err.message : 'Impossible d’envoyer votre message.');
    } finally {
      setContactLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F4F7FB] dark:bg-[#040E1C] text-slate-900 dark:text-slate-100 transition-colors duration-200">
      {/* 3-Zone Single-Line Top Navigation Bar */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-[#051427]/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3.5 flex items-center justify-between gap-4 lg:gap-8">
          <a href="#top" className="whitespace-nowrap shrink-0">
            <FrigoGestLogo />
          </a>

          <nav className="hidden lg:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300">
            <a href="#processus" className="hover:text-[#0B1F3A] dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              Processus
            </a>
            <a href="#apercu" className="hover:text-[#0B1F3A] dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              Aperçu
            </a>
            <a href="#temoignages" className="hover:text-[#0B1F3A] dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              Témoignages
            </a>
            <a href="#tarifs" className="hover:text-[#0B1F3A] dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              Tarifs
            </a>
            <a href="#faq" className="hover:text-[#0B1F3A] dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              FAQ
            </a>
          </nav>

          <div className="hidden lg:flex items-center gap-3 shrink-0">
            <ThemeToggle />
            <PWAInstallButton variant="navbar" />
            {!isAuthenticated && (
              <button
                type="button"
                onClick={() => onOpenApp('login')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-semibold text-slate-700 dark:text-slate-100 bg-slate-100 dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Se connecter</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onOpenApp('register')}
              className="px-4 py-2 text-sm font-semibold text-white bg-[#F97316] hover:bg-[#EA580C] rounded-lg transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer shadow-sm shadow-[#F97316]/25"
            >
              <span>{isAuthenticated ? 'Mon espace' : 'Créer un compte'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          <div className="flex lg:hidden items-center gap-2 shrink-0">
            <ThemeToggle />
            <button
              type="button"
              aria-label={mobileMenuOpen ? 'Fermer le menu' : 'Ouvrir le menu'}
              aria-expanded={mobileMenuOpen}
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="p-2.5 rounded-lg text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700 cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        <AnimatePresence>
          {mobileMenuOpen && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.22, ease: EASE_OUT }}
              className="lg:hidden overflow-hidden border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#06162B]"
            >
              <div className="px-4 py-4 space-y-2">
                {[
                  { href: '#processus', label: 'Processus' },
                  { href: '#apercu', label: 'Aperçu & Caisse' },
                  { href: '#temoignages', label: 'Témoignages' },
                  { href: '#tarifs', label: 'Tarifs' },
                  { href: '#faq', label: 'FAQ' },
                  { href: '#contact', label: 'Contact' },
                ].map((item) => (
                  <button
                    key={item.href}
                    type="button"
                    onClick={() => closeMenuAndScroll(item.href)}
                    className="w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
                  >
                    {item.label}
                  </button>
                ))}
                <div className="pt-3 mt-2 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {!isAuthenticated && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        onOpenApp('login');
                      }}
                      className="w-full py-2.5 px-4 text-sm font-semibold text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg inline-flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Lock className="w-4 h-4" />
                      <span>Se connecter</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onOpenApp('register');
                    }}
                    className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#F97316] hover:bg-[#EA580C] rounded-lg inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>{isAuthenticated ? 'Mon espace' : 'Créer un compte'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <PWAInstallButton variant="mobile-menu" className="sm:col-span-2" />
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </header>

      {/* SaaSy-Inspired Centered Ocean Hero + 3D Perspective Dashboard Showcase */}
      <section
        ref={heroRef}
        id="top"
        onPointerMove={handleHeroPointerMove}
        onPointerEnter={() => setHeroBeamActive(true)}
        onPointerLeave={() => setHeroBeamActive(false)}
        className="relative overflow-hidden bg-[#041022] text-white"
      >
        {/* Underwater Ocean Photo + Interactive Torchlight Beam + Caustic Rays */}
        <div className="absolute inset-0 pointer-events-none select-none overflow-hidden">
          <img
            src="/src/assets/images/ocean_fish_depths_hero_1795559478987.jpg"
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover object-center brightness-[0.36] saturate-95 contrast-110 scale-[1.02]"
          />

          <motion.div
            style={{
              WebkitMaskImage: heroTorchMask,
              maskImage: heroTorchMask,
            }}
            animate={{ opacity: heroBeamActive ? 1 : 0.65 }}
            transition={{ duration: 0.25 }}
            className="hidden lg:block absolute inset-0"
          >
            <img
              src="/src/assets/images/ocean_fish_depths_hero_1795559478987.jpg"
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover object-center brightness-[1.25] contrast-[1.12] saturate-[1.28] scale-[1.02]"
            />
          </motion.div>

          <div className="absolute -top-24 left-[20%] w-48 h-[140%] bg-gradient-to-b from-teal-200/18 via-teal-400/8 to-transparent blur-2xl animate-ocean-ray" />
          <div className="absolute -top-24 left-[58%] w-56 h-[140%] bg-gradient-to-b from-cyan-200/18 via-sky-400/8 to-transparent blur-2xl animate-ocean-ray-alt" />

          <motion.div
            style={{ background: heroTorchHalo }}
            animate={{ opacity: heroBeamActive ? 1 : 0.6 }}
            transition={{ duration: 0.2 }}
            className="hidden lg:block absolute inset-0 mix-blend-screen"
          />
          <motion.div
            style={{ background: heroHotspot }}
            animate={{ opacity: heroBeamActive ? 0.9 : 0.35 }}
            transition={{ duration: 0.2 }}
            className="hidden lg:block absolute inset-0 mix-blend-screen"
          />

          {/* Radial ambient spotlight behind dashboard frame */}
          <div
            className="absolute inset-0"
            style={{
              background:
                'radial-gradient(62% 48% at 50% 62%, rgba(13, 148, 136, 0.28) 0%, rgba(4, 16, 34, 0.45) 55%, rgba(4, 16, 34, 0.95) 100%)',
            }}
          />

          <div className="absolute inset-0 overflow-hidden">
            {OCEAN_BUBBLES.map((b, i) => (
              <span
                key={i}
                style={{
                  left: b.left,
                  width: `${b.size}px`,
                  height: `${b.size}px`,
                  animationDelay: b.delay,
                  ['--bubble-duration' as string]: b.duration,
                }}
                className="absolute bottom-8 rounded-full border border-teal-200/35 bg-teal-200/15 animate-ocean-bubble"
              />
            ))}
          </div>
        </div>

        <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 pt-7 pb-12 sm:pt-10 sm:pb-16 lg:pt-12 lg:pb-20">
          {/* Centered Commanding Headline & CTAs — tuned so Dashboard peeks through Chambre above the fold on Mobile */}
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.42, ease: EASE_OUT }}
            className="max-w-3xl mx-auto text-center"
          >
            <div className="mb-3 sm:mb-4 flex justify-center">
              <span className="inline-flex items-center justify-center max-w-[92vw] sm:max-w-none px-3 py-1 sm:px-4 sm:py-1.5 rounded-full bg-teal-500/12 border border-teal-400/30 text-[10px] sm:text-xs font-semibold tracking-wide text-teal-200 leading-tight">
                Plateforme dédiée · Poissonneries & dépôts frigorifiques
              </span>
            </div>

            <h1 className="mt-1 mb-3 sm:mb-4 font-display text-[24px] sm:text-5xl lg:text-[54px] font-extrabold tracking-tight text-white leading-[1.16] sm:leading-[1.09] max-w-[330px] sm:max-w-none mx-auto sm:[text-wrap:balance]">
              Votre{' '}
              <span className="text-[#FB923C]">poissonnerie</span>
              <br className="sm:hidden" />{' '}
              et chambre froide,
              <br className="sm:hidden" />{' '}
              parfaitement{' '}
              <span className="text-[#FB923C]">maîtrisées</span>.
            </h1>

            <p className="mt-3 sm:mt-4 text-xs sm:text-base lg:text-lg text-slate-200/90 leading-relaxed max-w-2xl mx-auto">
              Passez d’Excel à un logiciel dédié isolé pour votre commerce : stocks en kilos ou cartons, caisse rapide, marges nettes en direct et suivi des avaries.
            </p>

            <div className="mt-5 sm:mt-6 flex flex-row flex-wrap items-center justify-center gap-3 sm:gap-4">
              <motion.button
                type="button"
                whileHover={{ y: -2, scale: 1.01 }}
                whileTap={{ scale: 0.98 }}
                onClick={() => onOpenApp('register')}
                className="px-4 sm:px-6 py-2.5 sm:py-3.5 text-xs sm:text-sm font-semibold text-white bg-[#F97316] hover:bg-[#EA580C] rounded-lg transition-colors inline-flex items-center justify-center gap-1.5 sm:gap-2 cursor-pointer whitespace-nowrap shadow-lg shadow-[#F97316]/30"
              >
                <span>{isAuthenticated ? 'Ouvrir mon espace' : 'Créer mon compte gratuit'}</span>
                <ArrowRight className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </motion.button>
              {isInstalled ? (
                <a
                  href="#processus"
                  className="px-4 sm:px-5 py-2.5 sm:py-3.5 text-xs sm:text-sm font-semibold text-white bg-white/10 border border-white/25 rounded-lg hover:bg-white/20 transition-colors whitespace-nowrap backdrop-blur-sm text-center"
                >
                  Voir le processus
                </a>
              ) : (
                <PWAInstallButton variant="hero" />
              )}
            </div>

            <div className="hidden sm:flex mt-5 flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-teal-100/80">
              <span>Espace isolé par commerce</span>
              <span aria-hidden="true">·</span>
              <span>Calculs kg / carton automatiques</span>
              <span aria-hidden="true">·</span>
              <span>Import & export Excel (.xlsx)</span>
            </div>
          </motion.div>

          {/* 3D Perspective Product Dashboard Showcase — compact miniature multi-pane dashboard on Mobile, Tablet & Desktop */}
          <div
            ref={dashboardStageRef}
            className="mt-5 sm:mt-8 max-w-5xl mx-auto"
            style={{ perspective: '1300px' }}
          >
            <motion.div
              initial={prefersReducedMotion ? false : { opacity: 0, y: 18, rotateX: 10, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, rotateX: 0, scale: 1 }}
              transition={{ duration: 0.55, delay: 0.08, ease: EASE_OUT }}
              style={
                prefersReducedMotion
                  ? undefined
                  : {
                      rotateX: rawRotateX,
                      scale: rawScale,
                      y: rawY,
                      transformOrigin: 'center bottom',
                    }
              }
              className="relative rounded-xl sm:rounded-2xl bg-[#07182E]/95 backdrop-blur-xl border border-teal-400/30 shadow-[0_24px_85px_-12px_rgba(20,184,166,0.34)] overflow-hidden"
            >
              {/* Top Glowing Edge Line */}
              <div className="h-[1px] w-full bg-gradient-to-r from-transparent via-teal-400/70 to-transparent" />

              {/* Window Chrome + Interactive Screen Switcher */}
              <div className="px-3 sm:px-5 py-2 sm:py-3 border-b border-white/10 bg-[#051224]/95 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="hidden sm:flex items-center gap-1.5" aria-hidden="true">
                    <span className="w-2.5 h-2.5 rounded-full bg-slate-600" />
                    <span className="w-2.5 h-2.5 rounded-full bg-slate-600" />
                    <span className="w-2.5 h-2.5 rounded-full bg-slate-600" />
                  </div>
                  <span className="text-[10px] sm:text-xs font-medium text-teal-300/90 truncate">
                    FrigoGest · Simulation interface
                  </span>
                </div>

                <div className="flex items-center gap-0.5 sm:gap-1 p-0.5 rounded-lg bg-white/5 border border-white/10 shrink-0">
                  {[
                    { id: 'overview' as const, label: 'Tableau' },
                    { id: 'pos' as const, label: 'Caisse' },
                    { id: 'coldroom' as const, label: 'Stocks' },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setHeroTab(tab.id)}
                      className={`px-2 sm:px-3 py-1 text-[10px] sm:text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                        heroTab === tab.id
                          ? 'bg-[#0D9488] text-white shadow-sm'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Miniature Split SaaS Workspace (preserved multi-pane layout even on phone screens) */}
              <div className="flex min-h-[220px] sm:min-h-[340px]">
                {/* Left Compact Sidebar Rail */}
                <aside className="w-[74px] sm:w-44 shrink-0 border-r border-white/10 bg-[#051122]/85 p-2 sm:p-4 flex flex-col justify-between">
                  <div className="space-y-1 sm:space-y-1.5">
                    <div className="px-1 py-0.5 mb-2 flex items-center gap-1.5 min-w-0">
                      <span className="w-4 h-4 sm:w-5 sm:h-5 rounded bg-white/95 p-0.5 shrink-0 inline-flex items-center justify-center">
                        <img src="/assets/aistudio/gemini-svg__2__7d8f3102.svg" alt="" aria-hidden="true" className="w-full h-full object-contain" />
                      </span>
                      <span className="text-[9px] sm:text-xs font-display font-bold text-white truncate">
                        Frigo<span className="text-[#22D3EE]">Gest</span>
                      </span>
                    </div>
                    {[
                      { id: 'overview' as const, label: 'Accueil', icon: BarChart3 },
                      { id: 'pos' as const, label: 'Caisse', icon: ShoppingCart },
                      { id: 'coldroom' as const, label: 'Chambre', icon: Snowflake },
                    ].map((nav) => {
                      const Icon = nav.icon;
                      const active = heroTab === nav.id;
                      return (
                        <button
                          key={nav.id}
                          type="button"
                          onClick={() => setHeroTab(nav.id)}
                          className={`w-full flex items-center gap-1.5 sm:gap-2 px-1.5 sm:px-2.5 py-1.5 rounded-md text-left text-[9px] sm:text-xs font-medium transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#0D9488]/25 text-teal-300 border border-teal-400/30'
                              : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          <Icon className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                          <span className="truncate">{nav.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={() => onOpenApp('register')}
                    className="w-full py-1.5 px-1.5 sm:px-2.5 rounded-md bg-[#F97316] hover:bg-[#EA580C] text-[8px] sm:text-[11px] font-semibold text-white text-center truncate cursor-pointer"
                  >
                    Ouvrir →
                  </button>
                </aside>

                {/* Right Main Analytics & Operations Pane */}
                <div className="flex-1 min-w-0 p-2.5 sm:p-5">
                  <AnimatePresence mode="wait">
                    {heroTab === 'overview' && (
                      <motion.div
                        key="overview"
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6 }}
                        transition={{ duration: 0.18 }}
                        className="space-y-2.5 sm:space-y-4"
                      >
                        {/* 4-Column KPI Row kept intact on Mobile & Desktop */}
                        <div className="grid grid-cols-4 gap-1.5 sm:gap-3">
                          {[
                            { label: 'Ventes 7j', val: '2,48 M', accent: 'text-white' },
                            { label: 'Marge net', val: '+485 K', accent: 'text-teal-300' },
                            { label: 'Stock kg', val: '3 840', accent: 'text-sky-300' },
                            { label: 'Avaries', val: '14,5 kg', accent: 'text-[#F97316]' },
                          ].map((kpi) => (
                            <div
                              key={kpi.label}
                              className="p-1.5 sm:p-3 rounded-lg bg-white/[0.04] border border-white/10 min-w-0"
                            >
                              <div className="text-[8px] sm:text-[11px] text-slate-400 truncate">{kpi.label}</div>
                              <div className={`mt-0.5 sm:mt-1 font-display text-[11px] sm:text-lg font-bold tabular-nums truncate ${kpi.accent}`}>
                                {kpi.val}
                              </div>
                            </div>
                          ))}
                        </div>

                        {/* 2-Column Split Chart + Operations kept intact on Mobile & Desktop */}
                        <div className="grid grid-cols-12 gap-2 sm:gap-4">
                          <div className="col-span-7 p-2 sm:p-4 rounded-lg sm:rounded-xl bg-white/[0.04] border border-white/10 flex flex-col justify-between">
                            <div className="flex items-center justify-between gap-1 mb-1.5 sm:mb-3">
                              <span className="font-display text-[9px] sm:text-xs font-semibold text-white truncate">
                                Revenus & Bénéfices
                              </span>
                              <div className="hidden sm:flex items-center gap-2 text-[10px] text-slate-300 shrink-0">
                                <span className="inline-flex items-center gap-1">
                                  <span className="w-2 h-2 rounded-xs bg-teal-400" />
                                  Ventes
                                </span>
                                <span className="inline-flex items-center gap-1">
                                  <span className="w-2 h-2 rounded-xs bg-[#F97316]" />
                                  Marge
                                </span>
                              </div>
                            </div>
                            <div className="h-20 sm:h-36 flex items-end gap-1 sm:gap-2.5 pt-1">
                              {PREVIEW_BARS.map((bar, i) => (
                                <div key={bar.day} className="flex-1 flex flex-col items-center gap-1">
                                  <div className="w-full flex items-end justify-center gap-0.5 sm:gap-1 h-16 sm:h-28">
                                    <motion.div
                                      initial={{ scaleY: 0 }}
                                      animate={{ scaleY: 1 }}
                                      transition={{ duration: 0.4, delay: 0.08 + i * 0.04, ease: EASE_OUT }}
                                      style={{ height: `${bar.rev}%`, transformOrigin: 'bottom' }}
                                      className="w-1.5 sm:w-3 bg-teal-400/90 rounded-t"
                                    />
                                    <motion.div
                                      initial={{ scaleY: 0 }}
                                      animate={{ scaleY: 1 }}
                                      transition={{ duration: 0.4, delay: 0.12 + i * 0.04, ease: EASE_OUT }}
                                      style={{ height: `${bar.profit}%`, transformOrigin: 'bottom' }}
                                      className="w-1 sm:w-2.5 bg-[#F97316]/95 rounded-t"
                                    />
                                  </div>
                                  <span className="text-[7px] sm:text-[10px] font-mono text-slate-400">{bar.day}</span>
                                </div>
                              ))}
                            </div>
                          </div>

                          <div className="col-span-5 flex flex-col gap-2 sm:gap-3">
                            <div className="flex-1 p-2 sm:p-3.5 rounded-lg sm:rounded-xl bg-white/[0.04] border border-white/10 space-y-1.5">
                              <div className="font-display text-[9px] sm:text-xs font-semibold text-white truncate">
                                Activité récente
                              </div>
                              {[
                                { op: 'Chinchard 2 crts', amt: '+56 000', tone: 'text-teal-300' },
                                { op: 'Tilapia +200 kg', amt: 'CMP maj', tone: 'text-sky-300' },
                                { op: 'Écart inventaire', amt: '-1,5 kg', tone: 'text-[#F97316]' },
                              ].map((row) => (
                                <div key={row.op} className="flex items-center justify-between gap-1 text-[8px] sm:text-[11px] border-t border-white/5 pt-1">
                                  <span className="text-slate-300 truncate">{row.op}</span>
                                  <span className={`font-display font-semibold shrink-0 ${row.tone}`}>{row.amt}</span>
                                </div>
                              ))}
                            </div>

                            <div className="p-2 sm:p-3 rounded-lg sm:rounded-xl bg-teal-500/10 border border-teal-400/20 flex items-center justify-between gap-1">
                              <div className="min-w-0">
                                <div className="text-[8px] sm:text-[10px] text-teal-200 truncate">Crédits suivis</div>
                                <div className="font-display text-[10px] sm:text-sm font-bold text-white truncate">145 000 FCFA</div>
                              </div>
                              <TrendingUp className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-teal-300 shrink-0" />
                            </div>
                          </div>
                        </div>
                      </motion.div>
                    )}

                    {heroTab === 'pos' && (
                      <motion.div
                        key="pos"
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6 }}
                        transition={{ duration: 0.18 }}
                        className="grid grid-cols-12 gap-2.5 sm:gap-4"
                      >
                        <div className="col-span-7 grid grid-cols-2 gap-1.5 sm:gap-3">
                          {[
                            { name: 'Chinchard 14+', unit: 'Carton 20 kg', price: '28 000 FCFA' },
                            { name: 'Tilapia calibré', unit: 'Au kilo', price: '1 850 FCFA' },
                            { name: 'Sardinelle', unit: 'Carton 20 kg', price: '21 500 FCFA' },
                            { name: 'Filet Saumon', unit: 'Paquet 5 kg', price: '42 000 FCFA' },
                          ].map((p) => (
                            <div key={p.name} className="p-2 sm:p-3 rounded-lg bg-white/[0.04] border border-white/10">
                              <div className="font-display font-semibold text-[9px] sm:text-xs text-white truncate">{p.name}</div>
                              <div className="text-[8px] sm:text-[10px] text-slate-400 truncate">{p.unit}</div>
                              <div className="mt-1 font-display text-[10px] sm:text-sm font-bold text-teal-300 truncate">{p.price}</div>
                            </div>
                          ))}
                        </div>
                        <div className="col-span-5 p-2 sm:p-4 rounded-lg bg-white/[0.04] border border-white/10 flex flex-col justify-between">
                          <div className="space-y-1 text-[8px] sm:text-xs">
                            <div className="font-semibold text-teal-300 border-b border-white/10 pb-1">Ticket · -45 kg</div>
                            <div className="flex justify-between text-slate-200">
                              <span className="truncate">2× Chinchard</span>
                              <span className="tabular-nums">56 000</span>
                            </div>
                            <div className="flex justify-between text-slate-200">
                              <span className="truncate">5× Tilapia kg</span>
                              <span className="tabular-nums">9 250</span>
                            </div>
                            <div className="flex justify-between text-teal-300">
                              <span>Fidélité -5%</span>
                              <span className="tabular-nums">-3 260</span>
                            </div>
                          </div>
                          <div className="pt-2 border-t border-white/10">
                            <div className="text-[8px] sm:text-[10px] text-slate-400">Net encaissé</div>
                            <div className="font-display text-xs sm:text-lg font-bold text-[#F97316] tabular-nums">61 990 FCFA</div>
                          </div>
                        </div>
                      </motion.div>
                    )}

                    {heroTab === 'coldroom' && (
                      <motion.div
                        key="coldroom"
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6 }}
                        transition={{ duration: 0.18 }}
                        className="space-y-2 sm:space-y-3"
                      >
                        <div className="grid grid-cols-3 gap-1.5 sm:gap-3">
                          <div className="p-2 sm:p-3 rounded-lg bg-white/[0.04] border border-white/10">
                            <span className="text-[8px] sm:text-[11px] text-slate-400 block truncate">Inventaire</span>
                            <span className="font-display text-[10px] sm:text-sm font-bold text-white truncate block">Physique − Théo</span>
                          </div>
                          <div className="p-2 sm:p-3 rounded-lg bg-white/[0.04] border border-white/10">
                            <span className="text-[8px] sm:text-[11px] text-slate-400 block truncate">Valorisation</span>
                            <span className="font-display text-[10px] sm:text-sm font-bold text-teal-300 truncate block">CMP / kg auto</span>
                          </div>
                          <div className="p-2 sm:p-3 rounded-lg bg-white/[0.04] border border-white/10">
                            <span className="text-[8px] sm:text-[11px] text-slate-400 block truncate">Seuils</span>
                            <span className="font-display text-[10px] sm:text-sm font-bold text-[#F97316] truncate block">Alertes actives</span>
                          </div>
                        </div>
                        <div className="rounded-lg border border-white/10 overflow-hidden bg-white/[0.03] text-[9px] sm:text-xs">
                          <div className="grid grid-cols-4 px-2 sm:px-4 py-1.5 sm:py-2 font-semibold text-slate-400 border-b border-white/10">
                            <span>Espèce</span>
                            <span>Théo.</span>
                            <span>Physique</span>
                            <span>Écart</span>
                          </div>
                          {[
                            { name: 'Chinchard', theo: '642 kg', phys: '640 kg', diff: '-2 kg', tone: 'text-slate-300' },
                            { name: 'Tilapia', theo: '310 kg', phys: '310 kg', diff: '0 kg', tone: 'text-teal-300' },
                            { name: 'Maquereau', theo: '48 kg', phys: '45,5 kg', diff: 'Seuil bas', tone: 'text-[#F97316]' },
                          ].map((r) => (
                            <div key={r.name} className="grid grid-cols-4 px-2 sm:px-4 py-1.5 sm:py-2.5 border-b border-white/5 last:border-0">
                              <span className="font-medium text-white truncate">{r.name}</span>
                              <span className="font-mono text-slate-300 tabular-nums">{r.theo}</span>
                              <span className="font-mono text-white tabular-nums">{r.phys}</span>
                              <span className={`font-medium truncate ${r.tone}`}>{r.diff}</span>
                            </div>
                          ))}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </div>
            </motion.div>
          </div>

          <div className="mt-4 flex sm:hidden flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[10px] text-teal-100/80 text-center">
            <span>Espace isolé par commerce</span>
            <span aria-hidden="true">·</span>
            <span>Calculs kg / carton automatiques</span>
            <span aria-hidden="true">·</span>
            <span>Import & export Excel (.xlsx)</span>
          </div>
        </div>

        {/* Smooth Bottom Ocean Wave */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-10 sm:h-14 overflow-hidden">
          <svg viewBox="0 0 1440 90" preserveAspectRatio="none" className="w-[108%] h-full animate-ocean-wave">
            <path
              d="M0,36 C240,86 480,0 720,42 C960,84 1200,12 1440,48 L1440,90 L0,90 Z"
              className="fill-teal-400/20"
            />
            <path
              d="M0,54 C320,10 640,88 960,44 C1180,15 1320,58 1440,44 L1440,90 L0,90 Z"
              className="fill-[#F4F7FB] dark:fill-[#040E1C]"
            />
          </svg>
        </div>
      </section>

      {/* Section 1: Processus complet — Cartes compactes sur mobile & desktop */}
      <section id="processus" className="py-10 sm:py-16 lg:py-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-10 sm:space-y-14">
          <div>
            <motion.div
              initial={{ opacity: 0, y: 14 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.2 }}
              transition={{ duration: 0.4, ease: EASE_OUT }}
              className="max-w-3xl mb-6 sm:mb-8"
            >
              <p className="text-xs sm:text-sm font-semibold text-teal-700 dark:text-teal-400 mb-1">
                Processus métier de bout en bout
              </p>
              <h2 className="font-display text-2xl sm:text-4xl font-bold tracking-tight text-[#0B1F3A] dark:text-white leading-tight [text-wrap:balance]">
                Comment fonctionne FrigoGest au quotidien
              </h2>
              <p className="mt-2 text-xs sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
                Quatre étapes claires alignées sur le rythme réel de votre poissonnerie ou dépôt frigorifique.
              </p>
            </motion.div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
              {PROCESS_STEPS.map((item, idx) => {
                const Icon = item.icon;
                return (
                  <motion.div
                    key={item.step}
                    initial={{ opacity: 0, y: 14 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true, amount: 0.15 }}
                    transition={{ duration: 0.35, delay: idx * 0.05, ease: EASE_OUT }}
                    className="bg-white dark:bg-[#0B1C33] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xs flex flex-col justify-between gap-4 min-h-[200px] sm:min-h-[230px]"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-3">
                        <div className="w-10 h-10 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
                          <Icon className="w-5 h-5" />
                        </div>
                        <span className="font-display text-2xl font-extrabold text-slate-300 dark:text-slate-600 tabular-nums">
                          {item.step}
                        </span>
                      </div>

                      <h3 className="mt-4 font-display text-lg font-bold text-[#0B1F3A] dark:text-white leading-snug">
                        {item.title}
                      </h3>
                      <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                        {item.summary}
                      </p>
                    </div>

                    <p className="pt-3 border-t border-slate-100 dark:border-slate-800 text-xs font-semibold text-teal-700 dark:text-teal-400">
                      {item.outcome}
                    </p>
                  </motion.div>
                );
              })}
            </div>
          </div>

          {/* Ce qu'il faut savoir avant de démarrer */}
          <div className="bg-white dark:bg-[#0B1C33] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-md shadow-slate-900/5">
            <div className="grid lg:grid-cols-12">
              <div className="lg:col-span-7 p-5 sm:p-8 lg:p-10 space-y-5 sm:space-y-6">
                <div>
                  <p className="text-xs sm:text-sm font-semibold text-teal-700 dark:text-teal-400 mb-1">
                    Prise en main sereine
                  </p>
                  <h3 className="font-display text-xl sm:text-3xl font-bold text-[#0B1F3A] dark:text-white leading-tight [text-wrap:balance]">
                    Ce qu’il faut savoir pour être à l’aise dès le premier jour
                  </h3>
                  <p className="mt-2 text-xs sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
                    Chaque détail a été pensé pour éviter les blocages au comptoir et sécuriser vos chiffres face aux erreurs humaines.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                  {[
                    {
                      icon: ShieldCheck,
                      title: 'Espace privé par commerce',
                      desc: 'Vos articles, marges et clients restent strictement isolés dans votre propre environnement.',
                    },
                    {
                      icon: Users,
                      title: 'Rôles adaptés à l’équipe',
                      desc: 'Admin, Gérant, Caissier ou Magasinier : chacun accède uniquement aux écrans dont il a besoin.',
                    },
                    {
                      icon: FileSpreadsheet,
                      title: 'Import Excel sans ressaisie',
                      desc: 'Importez vos anciens classeurs .xlsx avec aperçu avant validation et exportez à tout moment.',
                    },
                    {
                      icon: BarChart3,
                      title: 'Zéro formule cassée',
                      desc: 'Marges, CMP, remises fidélité et soldes crédits sont calculés côté serveur en temps réel.',
                    },
                  ].map((pt) => {
                    const Icon = pt.icon;
                    return (
                      <div key={pt.title} className="p-3.5 sm:p-4 rounded-xl bg-[#F4F7FB] dark:bg-[#081528] border border-slate-200/80 dark:border-slate-800 space-y-1">
                        <div className="flex items-center gap-2 text-[#0B1F3A] dark:text-white font-display font-bold text-sm">
                          <Icon className="w-4 h-4 text-[#0D9488] shrink-0" />
                          <span>{pt.title}</span>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{pt.desc}</p>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="lg:col-span-5 h-48 sm:h-60 lg:h-auto lg:min-h-[260px] bg-slate-100 dark:bg-slate-900 border-t lg:border-t-0 lg:border-l border-slate-200 dark:border-slate-800">
                <ShowcaseImage
                  src="/src/assets/images/cold_storage_logistics_1795557575577.jpg"
                  alt="Organisation d’une chambre froide et gestion des cartons"
                />
              </div>
            </div>
          </div>

          {/* 4 Profils Métiers — listés un à un proprement sur mobile */}
          <div>
            <h3 className="font-display text-xl sm:text-2xl font-bold text-[#0B1F3A] dark:text-white mb-5 sm:mb-6">
              Conçu pour quatre profils de la filière halieutique et du froid
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
              {[
                {
                  icon: Store,
                  title: 'Poissonneries de détail',
                  desc: 'Encaissement rapide au kilo, gestion des clients fidèles et suivi de caisse quotidien.',
                },
                {
                  icon: Snowflake,
                  title: 'Dépôts frigorifiques',
                  desc: 'Suivi précis des cartons en stock, valorisation CMP et inventaires physiques sans écart.',
                },
                {
                  icon: Building2,
                  title: 'Grossistes & demi-gros',
                  desc: 'Ventes par lots de cartons, plafonds de crédit et grand livre fournisseurs structuré.',
                },
                {
                  icon: Utensils,
                  title: 'Fournisseurs CHR',
                  desc: 'Tarification dédiée hôtels et restaurants, bons de commande et suivi des recouvrements.',
                },
              ].map((p) => {
                const Icon = p.icon;
                return (
                  <div key={p.title} className="bg-white dark:bg-[#0B1C33] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2.5">
                    <div className="w-10 h-10 rounded-lg bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 flex items-center justify-center">
                      <Icon className="w-5 h-5" />
                    </div>
                    <h4 className="font-display font-bold text-base text-[#0B1F3A] dark:text-white">{p.title}</h4>
                    <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{p.desc}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Section 2: Aperçu Bureau vs Mobile + Calculateur + Galerie Torche */}
      <section id="apercu" className="py-14 sm:py-20 bg-white dark:bg-[#081426] border-y border-slate-200 dark:border-slate-800/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-14 sm:space-y-16">
          {/* Interactive Desktop vs Mobile Preview Switcher */}
          <div>
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6 sm:mb-8">
              <div className="max-w-2xl">
                <p className="text-xs sm:text-sm font-semibold text-teal-700 dark:text-teal-400 mb-1">
                  Expérience multi-écrans
                </p>
                <h2 className="font-display text-2xl sm:text-4xl font-bold text-[#0B1F3A] dark:text-white leading-tight [text-wrap:balance]">
                  Aussi fluide sur poste de caisse que sur smartphone en chambre froide
                </h2>
              </div>

              <div className="grid grid-cols-2 sm:inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-[#0C1D35] border border-slate-200 dark:border-slate-700 rounded-xl w-full sm:w-auto shrink-0">
                <button
                  type="button"
                  onClick={() => setPreviewDevice('desktop')}
                  className={`px-3 py-2 text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                    previewDevice === 'desktop'
                      ? 'bg-[#0B1F3A] dark:bg-[#0D9488] text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Monitor className="w-3.5 h-3.5 shrink-0" />
                  <span>Vue Bureau</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewDevice('mobile')}
                  className={`px-3 py-2 text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                    previewDevice === 'mobile'
                      ? 'bg-[#0B1F3A] dark:bg-[#0D9488] text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5 shrink-0" />
                  <span>Vue Mobile</span>
                </button>
              </div>
            </div>

            <div className="bg-[#F4F7FB] dark:bg-[#0B1C33] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-8">
              {previewDevice === 'desktop' ? (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
                  <div className="lg:col-span-5 space-y-3.5 sm:space-y-4">
                    <h3 className="font-display text-lg sm:text-xl font-bold text-[#0B1F3A] dark:text-white">
                      Poste de pilotage complet sur grand écran
                    </h3>
                    <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                      Retrouvez vos courbes d’activité sur 7, 14 ou 30 jours, les alertes de réapprovisionnement par seuil en kilogrammes, la caisse multi-conditionnements et l’import Excel guidé.
                    </p>
                    <ul className="space-y-2 text-xs sm:text-sm text-slate-700 dark:text-slate-200">
                      <li className="flex items-start gap-2">
                        <CheckCircle2 className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0 mt-0.5" />
                        <span>Bascule instantanée entre vos dépôts et comptoirs</span>
                      </li>
                      <li className="flex items-start gap-2">
                        <CheckCircle2 className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0 mt-0.5" />
                        <span>Tickets de caisse imprimables au kilo ou au carton</span>
                      </li>
                      <li className="flex items-start gap-2">
                        <CheckCircle2 className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0 mt-0.5" />
                        <span>Journal d’audit complet des opérations sensibles</span>
                      </li>
                    </ul>
                  </div>

                  <div className="lg:col-span-7 bg-white dark:bg-[#081528] border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 shadow-sm space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <FrigoGestLogo size="sm" />
                        <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">Dépôt Principal · Exemple</span>
                      </div>
                      <span className="text-[11px] font-semibold text-teal-700 dark:text-teal-400">Plan Croissance</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3">
                      {[
                        { label: 'Chiffre d’affaires', val: '1 240 000 FCFA', color: 'text-[#0B1F3A] dark:text-white' },
                        { label: 'Valeur stock', val: '3 850 kg', color: 'text-teal-700 dark:text-teal-400' },
                        { label: 'Créances clients', val: '145 000 FCFA', color: 'text-[#F97316]' },
                      ].map((m) => (
                        <div key={m.label} className="p-3 rounded-lg bg-slate-50 dark:bg-[#0D1F38] border border-slate-100 dark:border-slate-800 flex sm:block items-center justify-between gap-2">
                          <div className="text-xs sm:text-[11px] text-slate-500 dark:text-slate-400">{m.label}</div>
                          <div className={`sm:mt-1 font-display text-sm sm:text-base font-bold tabular-nums ${m.color}`}>{m.val}</div>
                        </div>
                      ))}
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
                      {[
                        { label: 'Nouvelle vente', icon: ShoppingCart },
                        { label: 'Entrée stock', icon: Boxes },
                        { label: 'Inventaire', icon: ClipboardCheck },
                        { label: 'Commande', icon: Truck },
                      ].map((act) => {
                        const Icon = act.icon;
                        return (
                          <div key={act.label} className="p-2.5 rounded-lg bg-slate-50 dark:bg-[#0D1F38] border border-slate-100 dark:border-slate-800 text-center">
                            <Icon className="w-4 h-4 mx-auto text-teal-600 dark:text-teal-400 mb-1" />
                            <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300">{act.label}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="grid lg:grid-cols-12 gap-8 items-center">
                  <div className="lg:col-span-6 space-y-4">
                    <h3 className="font-display text-xl font-bold text-[#0B1F3A] dark:text-white">
                      Ergonomie mobile adaptée au comptoir et au froid
                    </h3>
                    <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                      Sur mobile, les grands tableaux s’effacent au profit de cartes lisibles, d’une barre de raccourcis fixes en bas d’écran et de 4 actions rapides (Vente, Stock, Inventaire, Clients) utilisables d’une seule main.
                    </p>
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={() => onOpenApp('register')}
                        className="px-5 py-2.5 text-xs font-semibold text-white bg-[#F97316] hover:bg-[#EA580C] rounded-lg inline-flex items-center gap-2 cursor-pointer"
                      >
                        <span>Tester l’espace mobile</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                      <PWAInstallButton variant="mobile-menu" className="!w-auto !py-2.5 !px-4 !text-xs" />
                    </div>
                  </div>

                  {/* Mobile Device Frame Simulation */}
                  <div className="lg:col-span-6 flex justify-center">
                    <div className="w-full max-w-[320px] rounded-[28px] bg-white dark:bg-[#081528] border-4 border-[#0B1F3A] dark:border-slate-700 p-4 shadow-xl space-y-4">
                      <div className="rounded-2xl bg-gradient-to-br from-[#0B1F3A] to-[#0D9488] text-white p-4 space-y-2">
                        <div className="flex items-center justify-between text-[11px] text-teal-100">
                          <span>Recettes encaissées</span>
                          <Wallet className="w-4 h-4 text-teal-200" />
                        </div>
                        <div className="font-display text-2xl font-bold tabular-nums">485 000 FCFA</div>
                        <div className="text-[11px] text-teal-100/90 flex justify-between font-mono tabular-nums">
                          <span>Stock : 2 140 kg</span>
                          <span>Pertes : 4,5 kg</span>
                        </div>
                      </div>

                      <div className="grid grid-cols-4 gap-2 text-center">
                        {[
                          { label: 'Vendre', icon: ShoppingCart, cls: 'bg-orange-50 dark:bg-orange-950/50 text-[#F97316]' },
                          { label: 'Stock', icon: Boxes, cls: 'bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300' },
                          { label: 'Compter', icon: ClipboardCheck, cls: 'bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300' },
                          { label: 'Clients', icon: Users, cls: 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300' },
                        ].map((q) => {
                          const Icon = q.icon;
                          return (
                            <div key={q.label} className="space-y-1">
                              <div className={`w-11 h-11 mx-auto rounded-xl flex items-center justify-center ${q.cls}`}>
                                <Icon className="w-4 h-4" />
                              </div>
                              <div className="text-[10px] font-semibold text-slate-700 dark:text-slate-300">{q.label}</div>
                            </div>
                          );
                        })}
                      </div>

                      <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0D1F38] border border-slate-200 dark:border-slate-800 space-y-1.5">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-medium text-slate-600 dark:text-slate-300">Santé trésorerie</span>
                          <span className="font-display font-bold text-teal-700 dark:text-teal-400">84 %</span>
                        </div>
                        <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                          <div className="h-full w-[84%] rounded-full bg-[#0D9488]" />
                        </div>
                      </div>

                      <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-around text-[10px] text-slate-500 dark:text-slate-400">
                        <span className="font-semibold text-teal-700 dark:text-teal-400">Accueil</span>
                        <span>Caisse</span>
                        <span>Stocks</span>
                        <span>Plus</span>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Redesigned 2-Panel Tactile POS Simulator */}
          <div className="bg-[#F4F7FB] dark:bg-[#0C1D35] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm grid lg:grid-cols-12">
            {/* Left: Species strip, packaging selector & tactile stepper */}
            <div className="lg:col-span-7 p-5 sm:p-7 space-y-5">
              <div className="flex items-center gap-4">
                <div className="w-20 h-16 sm:w-24 sm:h-20 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 shrink-0 bg-slate-100 dark:bg-slate-900">
                  <ShowcaseImage
                    src="/src/assets/images/fish_chinchard_product_1795555573479.jpg"
                    alt="Chinchard 14+ sur glace — exemple de fiche produit"
                  />
                </div>
                <div>
                  <p className="text-xs font-semibold text-teal-700 dark:text-teal-400">
                    Simulateur de caisse multi-conditionnements
                  </p>
                  <h2 className="font-display text-xl sm:text-2xl font-bold text-[#0B1F3A] dark:text-white leading-snug">
                    Chinchard 14+ · Conversion kg & carton en direct
                  </h2>
                  <p className="mt-1 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                    Choisissez un format de vente et ajustez la quantité pour voir le ticket se calculer.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
                {DEMO_PACKAGINGS.map((pkg, i) => {
                  const selected = selectedDemoPkg === i;
                  return (
                    <button
                      key={pkg.label}
                      type="button"
                      onClick={() => setSelectedDemoPkg(i)}
                      className={`p-3 sm:p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${
                        selected
                          ? 'border-[#0D9488] bg-white dark:bg-[#081528] ring-2 ring-[#0D9488]/25'
                          : 'border-slate-200 dark:border-slate-700 bg-white/70 dark:bg-[#081528]/60 hover:border-teal-400'
                      }`}
                    >
                      <div className="text-xs font-semibold text-[#0B1F3A] dark:text-white truncate">{pkg.label}</div>
                      <div className="mt-1 font-display text-sm sm:text-base font-bold text-teal-700 dark:text-teal-400 tabular-nums">
                        {formatMoney(pkg.price)}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                        = {pkg.weightKg} kg
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-slate-200/80 dark:border-slate-700/80">
                <span className="text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-300">
                  Quantité ({activePkg.unit})
                </span>
                <div className="inline-flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="Diminuer la quantité"
                    onClick={() => setDemoQty((q) => Math.max(1, q - 1))}
                    className="w-10 h-10 rounded-lg bg-white dark:bg-[#081528] border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center hover:border-teal-500 cursor-pointer"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <input
                    id="demo-qty"
                    type="number"
                    min={1}
                    max={100}
                    value={demoQty}
                    onChange={(e) => setDemoQty(Math.max(1, Number(e.target.value) || 1))}
                    className="w-16 h-10 text-center font-display font-bold bg-white dark:bg-[#081528] border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white tabular-nums"
                  />
                  <button
                    type="button"
                    aria-label="Augmenter la quantité"
                    onClick={() => setDemoQty((q) => Math.min(100, q + 1))}
                    className="w-10 h-10 rounded-lg bg-white dark:bg-[#081528] border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center hover:border-teal-500 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            {/* Right: Live POS Receipt Summary */}
            <div className="lg:col-span-5 bg-white dark:bg-[#081528] border-t lg:border-t-0 lg:border-l border-slate-200 dark:border-slate-800 p-5 sm:p-7 flex flex-col justify-between gap-5">
              <div className="space-y-3">
                <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                  <span className="font-display text-sm font-bold text-[#0B1F3A] dark:text-white">
                    Ticket simulé en direct
                  </span>
                  <span className="text-xs font-mono text-teal-700 dark:text-teal-400">
                    -{simTotalKg} kg stock
                  </span>
                </div>

                <div className="space-y-2 text-xs sm:text-sm">
                  <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                    <span>Article</span>
                    <span className="font-medium text-[#0B1F3A] dark:text-white">Chinchard 14+</span>
                  </div>
                  <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                    <span>Conditionnement</span>
                    <span className="font-medium text-[#0B1F3A] dark:text-white">
                      {demoQty} × {activePkg.label}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                    <span>Poids déduit de la chambre</span>
                    <span className="font-mono font-semibold text-teal-700 dark:text-teal-400 tabular-nums">
                      {simTotalKg} kg
                    </span>
                  </div>
                </div>
              </div>

              <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex items-end justify-between gap-4">
                <div>
                  <span className="text-xs text-slate-500 dark:text-slate-400 block">Net à encaisser</span>
                  <span className="font-display text-2xl sm:text-3xl font-extrabold text-[#F97316] tabular-nums">
                    {formatMoney(simTotalAmount)}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenApp('register')}
                  className="px-4 py-2.5 text-xs font-semibold text-white bg-[#0B1F3A] dark:bg-[#0D9488] hover:bg-[#132d52] dark:hover:bg-[#0F766E] rounded-lg inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <span>Ouvrir la caisse</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* 4-Card Ocean Torchlight Fish Gallery */}
          <div id="galerie">
            <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
              <div>
                <p className="text-sm font-semibold text-teal-700 dark:text-teal-400 mb-1.5">
                  Survolez ou touchez une fiche pour l’éclairer
                </p>
                <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#0B1F3A] dark:text-white">
                  Adapté à toutes vos références de poissonnerie
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onOpenApp('register', 'decouverte')}
                className="text-sm font-semibold text-[#F97316] hover:underline inline-flex items-center gap-1.5 cursor-pointer"
              >
                <span>Créer mon catalogue</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {[
                {
                  title: 'Tilapia calibré',
                  meta: 'Carton 10 kg · Vente kg & carton',
                  img: '/src/assets/images/fish_tilapia_product_1795555573369.jpg',
                },
                {
                  title: 'Sardinelle argentée',
                  meta: 'Carton 20 kg · Forte rotation',
                  img: '/src/assets/images/fish_sardinelle_product_1795555574367.jpg',
                },
                {
                  title: 'Saumon & filets',
                  meta: 'Carton 10 kg · Haute valeur',
                  img: '/src/assets/images/fish_saumon_product_1795555573859.jpg',
                },
                {
                  title: 'Étal frais & crustacés',
                  meta: 'Vente au détail & restaurateurs',
                  img: '/src/assets/images/seafood_ice_display_1795557574891.jpg',
                },
              ].map((card, idx) => (
                <OceanTorchCard
                  key={card.title}
                  title={card.title}
                  meta={card.meta}
                  img={card.img}
                  idx={idx}
                />
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Section 2B: Témoignages Clients Professionnels avec Portraits (pleinement responsive) */}
      <section id="temoignages" className="py-14 sm:py-20 bg-[#F4F7FB] dark:bg-[#040E1C] border-b border-slate-200 dark:border-slate-800/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="max-w-2xl mb-8 sm:mb-10">
            <p className="text-xs sm:text-sm font-semibold text-teal-700 dark:text-teal-400 mb-1.5">
              Témoignages professionnels
            </p>
            <h2 className="font-display text-2xl sm:text-4xl font-bold tracking-tight text-[#0B1F3A] dark:text-white leading-tight [text-wrap:balance]">
              Ils gèrent leurs poissonneries et dépôts avec FrigoGest
            </h2>
            <p className="mt-2.5 text-sm sm:text-base text-slate-600 dark:text-slate-300">
              Retours d’expérience concrets de commerçants, grossistes et responsables de chambres froides.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6">
            {TESTIMONIALS.map((t, idx) => (
              <motion.article
                key={t.name}
                initial={{ opacity: 0, y: 16 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.15 }}
                transition={{ duration: 0.4, delay: idx * 0.06, ease: EASE_OUT }}
                className="bg-white dark:bg-[#0B1C33] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm flex flex-col justify-between gap-5"
              >
                <div className="space-y-3.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-1 text-[#F97316]" aria-label="Avis 5 sur 5">
                      {[0, 1, 2, 3, 4].map((s) => (
                        <Star key={s} className="w-4 h-4 fill-current" />
                      ))}
                    </div>
                    <Quote className="w-5 h-5 text-teal-600/35 dark:text-teal-400/35 shrink-0" />
                  </div>

                  <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
                    « {t.quote} »
                  </p>
                </div>

                <div className="space-y-3 pt-4 border-t border-slate-100 dark:border-slate-800">
                  <p className="text-xs font-semibold text-teal-700 dark:text-teal-400 leading-snug">
                    {t.result}
                  </p>
                  <div className="flex items-center gap-3.5">
                    <div className="w-12 h-12 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 shrink-0 bg-slate-100 dark:bg-slate-900">
                      <ShowcaseImage src={t.photo} alt={`Portrait de ${t.name}`} />
                    </div>
                    <div className="min-w-0">
                      <div className="font-display text-sm font-bold text-[#0B1F3A] dark:text-white">
                        {t.name}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 leading-snug">
                        {t.role} · {t.city}
                      </div>
                    </div>
                  </div>
                </div>
              </motion.article>
            ))}
          </div>
        </div>
      </section>

      {/* Section 3: Tarifs transparents avec typographie Display (Outfit) */}
      <section id="tarifs" className="py-16 sm:py-20 lg:py-24 bg-white dark:bg-[#081426] border-b border-slate-200 dark:border-slate-800/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="flex flex-wrap items-end justify-between gap-6 mb-12">
            <div className="max-w-2xl">
              <p className="text-sm font-semibold text-teal-700 dark:text-teal-400 mb-2">
                Tarification transparente
              </p>
              <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-[#0B1F3A] dark:text-white leading-tight [text-wrap:balance]">
                Commencez gratuitement, évoluez selon votre volume
              </h2>
              <p className="mt-3 text-base text-slate-600 dark:text-slate-300">
                Le plan Découverte est gratuit pour piloter un premier point de vente. Passez à Croissance ou Entreprise lorsque votre équipe ou vos dépôts s’agrandissent.
              </p>
            </div>

            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-[#0C1D35] border border-slate-200 dark:border-slate-700 rounded-xl">
              <button
                type="button"
                onClick={() => setBillingCycle('monthly')}
                className={`px-4 py-2 text-xs font-semibold rounded-lg cursor-pointer transition-colors ${
                  billingCycle === 'monthly'
                    ? 'bg-[#0B1F3A] dark:bg-[#0D9488] text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Mensuel
              </button>
              <button
                type="button"
                onClick={() => setBillingCycle('annual')}
                className={`px-4 py-2 text-xs font-semibold rounded-lg cursor-pointer transition-colors ${
                  billingCycle === 'annual'
                    ? 'bg-[#0B1F3A] dark:bg-[#0D9488] text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Annuel (-2 mois offerts)
              </button>
            </div>
          </div>

          <div className="grid lg:grid-cols-3 gap-6 items-stretch">
            {SUBSCRIPTION_PLANS.map((plan) => {
              const rawPrice = billingCycle === 'annual' ? plan.annualPrice : plan.monthlyPrice;
              const amountDigits =
                rawPrice === 0
                  ? '0'
                  : new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(rawPrice);
              const periodLabel =
                rawPrice === 0 ? 'Gratuit à vie' : billingCycle === 'annual' ? '/ an' : '/ mois';

              return (
                <div
                  key={plan.id}
                  className={`rounded-2xl p-7 flex flex-col justify-between transition-shadow ${
                    plan.recommended
                      ? 'bg-[#0B1F3A] dark:bg-[#0D2340] text-white ring-2 ring-[#0D9488] shadow-xl shadow-teal-950/20'
                      : 'bg-[#F4F7FB] dark:bg-[#0B1C33] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className={`font-display text-xl font-bold ${plan.recommended ? 'text-white' : 'text-[#0B1F3A] dark:text-white'}`}>
                        {plan.name}
                      </h3>
                      {plan.recommended && (
                        <span className="text-[11px] font-semibold uppercase tracking-wider px-2.5 py-1 rounded-md bg-[#0D9488] text-white">
                          Recommandé
                        </span>
                      )}
                    </div>
                    <p className={`mt-1.5 text-xs sm:text-sm ${plan.recommended ? 'text-teal-200' : 'text-slate-500 dark:text-slate-400'}`}>
                      {plan.audience}
                    </p>

                    {/* Refined Outfit Display Pricing Numerals */}
                    <div className="mt-6 flex items-baseline gap-2">
                      <span
                        className={`font-display text-4xl sm:text-[44px] font-extrabold tracking-tight leading-none tabular-nums ${
                          plan.recommended ? 'text-white' : 'text-[#0B1F3A] dark:text-white'
                        }`}
                      >
                        {amountDigits}
                      </span>
                      <div className="flex items-baseline gap-1">
                        <span
                          className={`font-display text-base font-bold ${
                            plan.recommended ? 'text-teal-300' : 'text-teal-700 dark:text-teal-400'
                          }`}
                        >
                          FCFA
                        </span>
                        <span className={`text-xs sm:text-sm ${plan.recommended ? 'text-teal-100/80' : 'text-slate-500 dark:text-slate-400'}`}>
                          {periodLabel}
                        </span>
                      </div>
                    </div>

                    <p
                      className={`mt-4 text-xs font-medium pb-4 border-b ${
                        plan.recommended
                          ? 'text-teal-200 border-white/15'
                          : 'text-teal-700 dark:text-teal-400 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {plan.limits}
                    </p>

                    <p className={`mt-4 text-sm leading-relaxed ${plan.recommended ? 'text-slate-200' : 'text-slate-600 dark:text-slate-300'}`}>
                      {plan.summary}
                    </p>

                    <ul className="mt-5 space-y-2.5 text-sm">
                      {plan.features.map((feat) => (
                        <li key={feat} className="flex items-start gap-2.5">
                          <CheckCircle2 className={`w-4 h-4 shrink-0 mt-0.5 ${plan.recommended ? 'text-teal-400' : 'text-[#0D9488]'}`} />
                          <span className={plan.recommended ? 'text-slate-100' : 'text-slate-700 dark:text-slate-200'}>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <button
                    type="button"
                    onClick={() => onOpenApp('register', plan.id)}
                    className={`mt-8 w-full py-3 px-4 text-sm font-semibold rounded-lg transition-colors inline-flex items-center justify-center gap-2 cursor-pointer ${
                      plan.recommended
                        ? 'bg-[#F97316] hover:bg-[#EA580C] text-white'
                        : 'bg-[#0B1F3A] dark:bg-[#0D9488] hover:bg-[#132d52] dark:hover:bg-[#0F766E] text-white'
                    }`}
                  >
                    <span>{isAuthenticated ? 'Ouvrir mon espace' : plan.cta}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              );
            })}
          </div>

          {/* Honest Mobile Money Readiness Banner */}
          <div className="mt-8 rounded-2xl bg-[#F4F7FB] dark:bg-[#0B1C33] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
                <CreditCard className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-display text-sm sm:text-base font-bold text-[#0B1F3A] dark:text-white">
                  Architecture prête pour les paiements Bénin & Afrique de l’Ouest
                </h3>
                <p className="mt-1 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                  Passerelles prises en charge : MTN MoMo, Moov Money, Celtiis Cash, Fedapay, Kkiapay et virement bancaire. Tant que les clés API marchands ne sont pas connectées, chaque demande est vérifiée et activée manuellement par le propriétaire.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 text-xs font-medium text-slate-600 dark:text-slate-300 shrink-0">
              <span>MTN MoMo</span>
              <span>·</span>
              <span>Moov Money</span>
              <span>·</span>
              <span>Celtiis</span>
              <span>·</span>
              <span>Fedapay</span>
              <span>·</span>
              <span>Kkiapay</span>
            </div>
          </div>
        </div>
      </section>

      {/* Section 4: FAQ Accordéon Stylisé (visuellement séparée du CTA) */}
      <section id="faq" className="py-16 sm:py-24 bg-[#F4F7FB] dark:bg-[#040E1C] border-b border-slate-200 dark:border-slate-800/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 grid lg:grid-cols-12 gap-10 lg:gap-14 items-start">
          <div className="lg:col-span-4 lg:sticky lg:top-24">
            <p className="text-xs sm:text-sm font-semibold text-teal-700 dark:text-teal-400 mb-2">
              Questions fréquentes
            </p>
            <h2 className="font-display text-2xl sm:text-4xl font-bold text-[#0B1F3A] dark:text-white leading-tight [text-wrap:balance]">
              Tout comprendre avant de lancer votre espace
            </h2>
            <p className="mt-3 sm:mt-4 text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
              Vous hésitez sur le fonctionnement du stock au kilo, des crédits clients ou de l’import Excel ? Ouvrez une question pour afficher la réponse détaillée.
            </p>
            <div className="mt-5 sm:mt-6">
              <a
                href="#contact"
                className="inline-flex items-center gap-2 text-sm font-semibold text-teal-700 dark:text-teal-400 hover:underline"
              >
                <span>Poser une question spécifique</span>
                <ArrowRight className="w-4 h-4" />
              </a>
            </div>
          </div>

          <div className="lg:col-span-8 space-y-3">
            {FAQ_ITEMS.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div
                  key={item.q}
                  className={`rounded-2xl border transition-all duration-200 overflow-hidden ${
                    isOpen
                      ? 'bg-white dark:bg-[#0B1C33] border-teal-500/50 dark:border-teal-500/50 shadow-md shadow-teal-950/5'
                      : 'bg-white/85 dark:bg-[#0B1C33]/65 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    aria-expanded={isOpen}
                    className="w-full px-4 sm:px-6 py-4 sm:py-5 flex items-center justify-between gap-4 text-left cursor-pointer"
                  >
                    <div className="flex items-start gap-3 sm:gap-4 min-w-0">
                      <span
                        className={`font-display text-xs sm:text-sm font-bold mt-0.5 tabular-nums shrink-0 ${
                          isOpen ? 'text-[#0D9488]' : 'text-slate-400 dark:text-slate-500'
                        }`}
                      >
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <span className="font-display text-sm sm:text-lg font-bold text-[#0B1F3A] dark:text-white leading-snug">
                        {item.q}
                      </span>
                    </div>

                    <span
                      aria-hidden="true"
                      className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                        isOpen
                          ? 'bg-[#0D9488] text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {isOpen ? <Minus className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                    </span>
                  </button>

                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.22, ease: EASE_OUT }}
                        className="overflow-hidden"
                      >
                        <div className="px-4 sm:px-6 pb-5 pt-3 border-t border-slate-100 dark:border-slate-800/80 pl-10 sm:pl-14 text-xs sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
                          {item.a}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Section 5: Bloc CTA Encadré avec Marges Latérales Distinctes */}
      <section className="py-14 sm:py-20 bg-[#F4F7FB] dark:bg-[#040E1C] border-t border-slate-200 dark:border-slate-800/80">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.25 }}
            transition={{ duration: 0.45, ease: EASE_OUT }}
            className="relative overflow-hidden rounded-2xl sm:rounded-3xl bg-[#061830] dark:bg-[#030B17] border-2 border-teal-400/40 px-6 py-12 sm:px-12 sm:py-16 text-center text-white shadow-2xl shadow-slate-950/25"
          >
            {/* Sculpted Deep Oceanic Atmosphere contained inside the framed CTA card */}
            <div
              aria-hidden="true"
              className="absolute inset-0 pointer-events-none"
              style={{
                background:
                  'radial-gradient(58% 72% at 18% 10%, rgba(20, 184, 166, 0.28) 0%, transparent 65%), radial-gradient(48% 65% at 84% 90%, rgba(249, 115, 22, 0.20) 0%, transparent 65%)',
              }}
            />
            <div
              aria-hidden="true"
              className="absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-teal-300/70 to-transparent pointer-events-none"
            />

            <div className="relative z-10 max-w-2xl mx-auto">
              <p className="text-xs sm:text-sm font-semibold text-teal-300 mb-3">
                Prise en main immédiate · Plan Découverte gratuit
              </p>
              <h2 className="font-display text-2xl sm:text-4xl font-extrabold tracking-tight text-white leading-[1.12] [text-wrap:balance]">
                Prêt à maîtriser chaque kilo en stock et chaque franc encaissé ?
              </h2>
              <p className="mt-4 text-sm sm:text-base text-slate-200/90 leading-relaxed">
                Créez votre compte administrateur en moins d’une minute, configurez votre poissonnerie ou dépôt frigorifique et commencez à enregistrer vos premières ventes sans risquer d’erreur Excel.
              </p>

              <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3.5">
                <button
                  type="button"
                  onClick={() => onOpenApp('register', 'decouverte')}
                  className="w-full sm:w-auto px-7 py-3.5 text-sm font-semibold text-white bg-[#F97316] hover:bg-[#EA580C] rounded-lg transition-colors inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap shadow-lg shadow-[#F97316]/30"
                >
                  <span>{isAuthenticated ? 'Accéder à mon espace' : 'Créer mon compte gratuitement'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <PWAInstallButton variant="cta" />
              </div>
            </div>
          </motion.div>
        </div>
      </section>

      {/* Section 6: Contact & Déploiement */}
      <section id="contact" className="py-16 sm:py-20 bg-white dark:bg-[#081426] border-t border-slate-200 dark:border-slate-800/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 grid lg:grid-cols-12 gap-10 items-start">
          <div className="lg:col-span-5 space-y-4">
            <p className="text-sm font-semibold text-teal-700 dark:text-teal-400">
              Contact & Accompagnement
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#0B1F3A] dark:text-white leading-tight [text-wrap:balance]">
              Demander une démonstration ou une intégration pour votre dépôt
            </h2>
            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
              Vous gérez plusieurs chambres froides, souhaitez migrer un historique Excel volumineux ou activer un abonnement ? Écrivez-nous directement via ce formulaire.
            </p>
            <div className="pt-2 space-y-2.5 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#0D9488] shrink-0" />
                <span>Réponse directe dans la console propriétaire FrigoGest</span>
              </div>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#0D9488] shrink-0" />
                <span>Accompagnement import Excel (.xlsx) & paramétrage multi-dépôts</span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7">
            <div className="bg-[#F4F7FB] dark:bg-[#0B1C33] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 shadow-sm">
              <form onSubmit={handleContactSubmit} className="space-y-4">
                <div className="grid sm:grid-cols-2 gap-4">
                  <input
                    type="text"
                    required
                    value={contactForm.fullName}
                    onChange={(e) => setContactForm({ ...contactForm, fullName: e.target.value })}
                    className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-[#081528] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500"
                    placeholder="Nom complet *"
                  />
                  <input
                    type="text"
                    value={contactForm.businessName}
                    onChange={(e) => setContactForm({ ...contactForm, businessName: e.target.value })}
                    className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-[#081528] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500"
                    placeholder="Nom de la poissonnerie ou du dépôt"
                  />
                </div>
                <div className="grid sm:grid-cols-2 gap-4">
                  <input
                    type="email"
                    required
                    value={contactForm.email}
                    onChange={(e) => setContactForm({ ...contactForm, email: e.target.value })}
                    className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-[#081528] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500"
                    placeholder="Adresse email *"
                  />
                  <input
                    type="tel"
                    value={contactForm.phone}
                    onChange={(e) => setContactForm({ ...contactForm, phone: e.target.value })}
                    className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-[#081528] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500"
                    placeholder="Téléphone"
                  />
                </div>
                <textarea
                  required
                  rows={3}
                  value={contactForm.message}
                  onChange={(e) => setContactForm({ ...contactForm, message: e.target.value })}
                  className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-[#081528] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500"
                  placeholder="Décrivez votre besoin ou votre volume actuel *"
                />

                {contactError && (
                  <p className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-lg px-3.5 py-2">
                    {contactError}
                  </p>
                )}
                {contactSuccess && (
                  <div className="text-xs text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 rounded-lg px-3.5 py-2.5 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{contactSuccess}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={contactLoading}
                  className="w-full sm:w-auto px-6 py-2.5 text-sm font-semibold text-white bg-[#F97316] hover:bg-[#EA580C] rounded-lg transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {contactLoading ? 'Envoi...' : 'Envoyer la demande'}
                </button>
              </form>
            </div>
          </div>
        </div>
      </section>

      {/* Quiet Footer */}
      <footer className="bg-[#0B1F3A] dark:bg-[#040B16] text-slate-300 py-8 border-t border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-4">
            <FrigoGestLogo darkText={false} />
            <span className="text-xs text-slate-400">
              Votre poissonnerie et dépôt frigorifique, parfaitement maîtrisés.
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-5 text-xs text-slate-400">
            <a href="#processus" className="hover:text-white transition-colors">Processus</a>
            <a href="#apercu" className="hover:text-white transition-colors">Aperçu</a>
            <a href="#temoignages" className="hover:text-white transition-colors">Témoignages</a>
            <a href="#tarifs" className="hover:text-white transition-colors">Tarifs</a>
            <a href="#faq" className="hover:text-white transition-colors">FAQ</a>
            <a href="#contact" className="hover:text-white transition-colors">Contact</a>
            <button
              type="button"
              onClick={() => onOpenApp('register', 'decouverte')}
              className="text-teal-400 hover:text-teal-300 font-medium cursor-pointer"
            >
              Créer un compte
            </button>
            <button
              type="button"
              onClick={onOpenSuperAdmin}
              className="text-slate-400 hover:text-white underline underline-offset-4 transition-colors cursor-pointer"
            >
              Console Propriétaire
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
