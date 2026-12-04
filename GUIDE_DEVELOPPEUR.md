# Guide Développeur FrigoGest — Web, Supabase, FeexPay, Vercel, VS Code & Migration Laravel

Bienvenue dans la documentation technique complète de **FrigoGest**.
Ce guide est pensé pour un développeur habitué à **PHP / Laravel / phpMyAdmin** qui souhaite comprendre exactement comment le projet fonctionne, où sont stockées les données, comment brancher **Supabase** et **FeexPay**, comment déployer sur **Vercel**, comment modifier le code librement dans **VS Code** (ou en ligne), et comment migrer vers **Laravel** plus tard si vous le souhaitez.

---

## 1. Comment fonctionne l’application ? (L’architecture en clair)

En PHP classique, Apache reçoit une requête, lance Laravel/Blade et interroge MySQL.
Ici, l’architecture est moderne (API + Interface séparées dans un même projet) :

1. **Frontend (L’interface visible)** : dossier `src/` (React + TypeScript + Tailwind CSS).
   - Le navigateur télécharge le site compilé (`dist/`).
   - Quand l’utilisateur clique sur « Se connecter », « Valider une vente » ou « Payer avec FeexPay », React envoie une requête HTTP (`fetch`) vers `/api/...` (fichier `src/api/client.ts`).
2. **Backend (L’API serveur)** : dossier `src/server/` (Node.js + Express) + point d’entrée Vercel `api/index.ts`.
   - Reçoit les appels `/api/...`, vérifie le jeton d’authentification (`auth.ts`), calcule les stocks/marges et enregistre dans la base de données.
3. **Base de données (Le stockage permanent)** : dossier `src/server/db.ts`.
   - **En production sur Vercel (ou avec `.env` configuré)** : dès que la variable `DATABASE_URL` est définie avec votre lien **Supabase**, toutes les données (commerces, utilisateurs, produits, ventes, paiements, messages) sont stockées dans **PostgreSQL sur Supabase**.
   - **En local sans `DATABASE_URL`** : le serveur crée automatiquement une petite base SQLite locale dans `data/aquagest.db` pour tester hors-ligne sans configuration.

---

## 2. Étape 1 — Créer et connecter Supabase (PostgreSQL gratuit)

Supabase remplace **MySQL + phpMyAdmin** par une base **PostgreSQL** gratuite dans le cloud avec une interface visuelle très propre.

### A. Créer le projet Supabase
1. Allez sur [https://supabase.com](https://supabase.com) et connectez-vous (avec GitHub par exemple).
2. Cliquez sur **New Project**.
3. Choisissez un nom (`frigogest-prod`), créez un **mot de passe de base de données solide** (notez-le soigneusement, sans caractères spéciaux compliqués comme `@` ou `#` si possible pour éviter d’avoir à les encoder dans l’URL), choisissez une région proche (ex : `West EU (Paris)` ou `Frankfurt`), puis cliquez sur **Create new project**.

### B. Créer toutes les tables en 1 clic (SQL Editor)
1. Dans le menu gauche de Supabase, cliquez sur **SQL Editor**.
2. Cliquez sur **+ New query**.
3. Ouvrez le fichier `supabase/schema.sql` de ce projet, copiez **tout son contenu** et collez-le dans l’éditeur SQL de Supabase.
4. Cliquez sur **Run** (en bas à droite).
5. Vous devez voir `Success. No rows returned`.
6. Cliquez sur **Table Editor** dans le menu gauche de Supabase : vous verrez immédiatement vos 20 tables (`organizations`, `stores`, `users`, `products`, `sales`, `subscription_payments`, `contact_messages`, etc.) exactement comme dans phpMyAdmin !

### C. Récupérer le lien de connexion (`DATABASE_URL`)
> **Très important pour Vercel :** Vercel utilise des fonctions Serverless (courtes et nombreuses). Utilisez le **Connection Pooler** de Supabase (port `6543`) plutôt que la connexion directe IPv6.

1. En haut de Supabase, cliquez sur le bouton **Connect** (ou allez dans **Project Settings → Database**).
2. Choisissez **Connection String → Type: URI**.
3. Sélectionnez l’onglet **Transaction pooler** (port `6543`, hôte du type `aws-0-eu-central-1.pooler.supabase.com`).
4. Copiez l’URL complète et remplacez `[YOUR-PASSWORD]` par votre mot de passe Supabase :
   ```text
   postgresql://postgres.abcdefghijkl:VOTRE_MOT_DE_PASSE@aws-0-eu-central-1.pooler.supabase.com:6543/postgres
   ```
   *(Astuce : si vous testez depuis un serveur longue durée ou VS Code en local, le Session pooler port `5432` ou Transaction pooler port `6543` fonctionnent tous les deux).*

---

## 3. Étape 2 — Configurer FeexPay (Mobile Money & Cartes)

**FeexPay** est un très bon choix pour l’Afrique de l’Ouest (Bénin, Togo, Côte d’Ivoire, Sénégal, etc.) :
- Il centralise **MTN MoMo, Moov Money, Celtiis Cash, Orange Money, Wave et Cartes bancaires** sous une seule API.
- Il fournit un **mode Sandbox gratuit** pour simuler des paiements avant d’encaisser de l’argent réel.

### A. Récupérer vos clés FeexPay
1. Créez un compte marchand sur [https://feexpay.me](https://feexpay.me) (ou le portail développeur FeexPay).
2. Récupérez :
   - Votre **Shop ID** (`FEEXPAY_SHOP_ID`)
   - Votre **Clé API / Token Bearer** (`FEEXPAY_API_KEY`)
3. Choisissez le mode :
   - `FEEXPAY_MODE=sandbox` pour vos tests gratuits.
   - `FEEXPAY_MODE=live` quand votre compte marchand est validé pour la production.

### B. Comment fonctionne le flux FeexPay dans FrigoGest ?
1. Un client ouvre **Administration → Abonnement & Paiements**, choisit *Croissance* ou *Entreprise*, sélectionne **FeexPay**, indique son opérateur et son numéro avec indicatif (ex : `2290197000000`).
2. Le backend (`POST /api/billing/feexpay/initiate` dans `src/server/routes/authBillingRoutes.ts`) envoie un `RequestToPay` à FeexPay et crée une ligne `pending_validation` dans `subscription_payments` avec la référence FeexPay.
3. Deux mécanismes activent automatiquement l’abonnement dès que le client valide son code secret :
   - **Bouton « Vérifier statut »** (côté client ou Console Propriétaire) qui interroge directement l’API FeexPay (`GET /api/transactions/public/single/status/{reference}`).
   - **Webhook FeexPay automatique** (`POST /api/webhooks/feexpay`) : configurez dans votre tableau de bord FeexPay l’URL de callback :
     ```text
     https://votre-projet.vercel.app/api/webhooks/feexpay?token=VOTRE_SECRET_WEBHOOK
     ```
     *(Le serveur re-vérifie toujours le vrai statut et le montant auprès de l’API FeexPay avant d’activer un plan — aucune fraude possible).*

---

## 4. Étape 3 — Déployer sur Vercel (Gratuit pour tester en ligne)

1. Envoyez votre code sur un dépôt **GitHub** (privé ou public).
2. Connectez-vous sur [https://vercel.com](https://vercel.com) → **Add New → Project**.
3. Sélectionnez votre dépôt GitHub `FrigoGest`.
4. Vérifiez les réglages de build :
   - **Framework Preset** : `Vite` (ou `Other`)
   - **Root Directory** : laissez vide (`./`) — **ne sélectionnez ni `src` ni `public`**.
   - **Build Command** : `npm run build`
   - **Output Directory** : `dist`
5. Ouvrez **Environment Variables** et ajoutez ces variables :

| Variable (Key) | Valeur (Value) | Obligatoire ? |
|---|---|---|
| `DATABASE_URL` | Votre URI Supabase Transaction Pooler (`postgresql://...`) | **Oui** |
| `FRIGOGEST_SESSION_SECRET` | Une phrase secrète longue (32+ caractères aléatoires) | **Oui** |
| `FRIGOGEST_SUPER_ADMIN_KEY` | Mot de passe maître pour ouvrir la Console Propriétaire (`/super-admin`) | Recommandé |
| `FEEXPAY_MODE` | `sandbox` (pour tests) ou `live` (en production) | Pour FeexPay |
| `FEEXPAY_SHOP_ID` | Votre ID boutique FeexPay | Pour FeexPay |
| `FEEXPAY_API_KEY` | Votre clé API secrète FeexPay | Pour FeexPay |
| `FEEXPAY_WEBHOOK_SECRET` | Un mot de passe aléatoire pour sécuriser `/api/webhooks/feexpay` | Recommandé |

6. Cliquez sur **Deploy**.
7. Une fois terminé, ouvrez `https://votre-projet.vercel.app/api/health` dans votre navigateur :
   - Si tout est bon, vous verrez : `{"ok":true,"engine":"postgresql","timestamp":"..."}`.

---

## 5. Étape 4 — Travailler vous-même avec VS Code & GitHub

### Option A : Sur votre ordinateur avec VS Code
1. Installez **Node.js (v20 ou v22)** et **Git**.
2. Clonez votre dépôt :
   ```bash
   git clone https://github.com/VOTRE_COMPTE/VOTRE_REPO.git
   cd VOTRE_REPO
   npm install
   ```
3. Copiez `.env.example` en `.env` :
   ```bash
   cp .env.example .env
   ```
   Remplissez `DATABASE_URL`, `FRIGOGEST_SESSION_SECRET`, etc. dans `.env` (ce fichier reste local sur votre PC et n’est jamais envoyé sur GitHub).
4. Lancez le projet en local :
   ```bash
   npm run dev
   ```
   Ouvrez `http://localhost:3000`.
5. Pour envoyer vos modifications en ligne :
   ```bash
   git add .
   git commit -m "Ma modification"
   git push
   ```
   Vercel redéploie automatiquement la nouvelle version en ~30 secondes.

### Option B : Modifier en ligne sans rien installer (`github.dev`)
1. Ouvrez votre dépôt sur `github.com`.
2. Appuyez simplement sur la touche **`.` (point)** de votre clavier.
3. Un **VS Code complet dans le navigateur** s’ouvre gratuitement !
4. Modifiez vos fichiers, puis cliquez sur l’icône **Contrôle de code source** à gauche → entrez un message → **Commit & Push** → Vercel met à jour votre site automatiquement.

---

## 6. Cartographie complète des fichiers du projet

| Fichier / Dossier | Rôle exact |
|---|---|
| `api/index.ts` | Point d’entrée Serverless utilisé par **Vercel** pour exécuter toutes les routes `/api/*`. |
| `vercel.json` | Règles de routage Vercel (`/api/*` vers `api/index.ts`, fichiers PWA/manifest, SPA fallback). |
| `server.ts` | Serveur local Express + Vite utilisé pour `npm run dev` (VS Code, Render, VPS). |
| `supabase/schema.sql` | Script SQL complet de création des 20 tables PostgreSQL à exécuter dans Supabase. |
| `.env.example` | Modèle des variables d’environnement à copier dans `.env` ou sur Vercel. |
| `src/server/db.ts` | Adaptateur double-moteur : utilise **PostgreSQL (`pg`)** si `DATABASE_URL` est défini, sinon **SQLite** en local. |
| `src/server/auth.ts` | Hashage de mots de passe (`scrypt`), jetons HMAC signés, middleware `requireAuth`, `requireSuperAdmin` et `logAudit`. |
| `src/server/lib/helpers.ts` | Quotas des plans (`decouverte`/`croissance`/`entreprise`), config FeexPay & vérification transaction `verifyAndSyncFeexPayReference`. |
| `src/server/routes.ts` | Routeur principal `/api` qui assemble les 5 modules backend. |
| `src/server/routes/authBillingRoutes.ts` | Inscription, connexion, points de vente, onboarding, FeexPay (`initiate`, `verify`, `webhook`), demandes manuelles. |
| `src/server/routes/catalogStockRoutes.ts` | Tableau de bord, catégories, unités, produits/conditionnements, mouvements de stock & inventaires. |
| `src/server/routes/ordersSalesRoutes.ts` | Fournisseurs, commandes & réceptions, Caisse POS, ventes & clients à crédit. |
| `src/server/routes/financeAdminRoutes.ts` | Écarts de caisse, dépenses, rapports, import/export Excel `.xlsx`, utilisateurs & sauvegarde JSON. |
| `src/server/routes/superAdminRoutes.ts` | Routes Console Propriétaire SaaS (vue globale, gestion commerces, validation paiements, messages). |
| `src/api/client.ts` | Client HTTP frontend (gère les appels `/api`, le token JWT/HMAC et le mode hors-ligne). |
| `src/types.ts` | Interfaces TypeScript partagées (Produits, Ventes, Abonnements, FeexPay, SuperAdmin). |
| `src/App.tsx` | Routeur principal de l’interface (Site Vitrine → Connexion → Espace Commerce → Console Propriétaire). |
| `src/components/VitrinePage.tsx` | Page vitrine publique, présentation, calculateur démo, tarifs et formulaire de contact. |
| `src/components/AuthScreen.tsx` | Écran de connexion / inscription et assistant de démarrage en 3 étapes. |
| `src/components/DashboardModule.tsx` | Tableau de bord KPI du gérant (CA, bénéfice net, alertes stock, graphique). |
| `src/components/CatalogModule.tsx` | Catalogue poissons/produits (prix achat/vente kg et carton, conditionnements). |
| `src/components/StocksModule.tsx` | Entrées/sorties manuelles, pertes/avaries et inventaire physique. |
| `src/components/OrdersModule.tsx` | Commandes fournisseurs, réceptions partielles/totales et dettes fournisseurs. |
| `src/components/PosModule.tsx` | Caisse rapide (vente au kilo/carton/paquet, remises fidélité, crédits, impression ticket). |
| `src/components/CustomersModule.tsx` | Fichier clients, plafonds de crédit et encaissement des créances. |
| `src/components/FinanceModule.tsx` | Écarts sur recettes et journal des dépenses d’exploitation (glace, courant, transport). |
| `src/components/ReportsExcelModule.tsx` | Rapports de rentabilité et import/export multi-feuilles Excel `.xlsx`. |
| `src/components/AdminModule.tsx` | Administration du commerce : équipe, points de vente, paramètres, **Abonnement & Paiement FeexPay**. |
| `src/components/SuperAdminModule.tsx` | **Console SaaS Propriétaire** (barre latérale, Vue d’ensemble, Commerces + tiroir latéral, Paiements, Messagerie). |

---

## 7. Comment migrer vers Laravel / PHP plus tard (Hébergement PHP)

Si vous décidez plus tard de réécrire le backend en **Laravel (PHP 8.2+)** sur un hébergement PHP classique (Hostinger, LWS, o2switch, VPS), **vous n’aurez rien à réinventer** :

1. **Base de données (MySQL ou PostgreSQL)** :
   - Les 20 tables de `supabase/schema.sql` se traduisent directement en **Migrations Laravel** (`php artisan make:migration`).
   - Vous pouvez même garder Supabase (PostgreSQL) avec Laravel (`DB_CONNECTION=pgsql` dans le `.env` de Laravel) ou exporter vers MySQL/phpMyAdmin !
2. **Modèles Eloquent (`app/Models/`)** :
   - `Organization` (`hasMany Stores`, `hasMany SubscriptionPayments`)
   - `Store` (`belongsTo Organization`, `hasMany Products`, `hasMany Sales`)
   - `Product`, `StockMovement`, `Order`, `OrderItem`, `Sale`, `SaleItem`, `Customer`, `Expense`, `CashVariance`.
3. **Authentification & Permissions (`Laravel Sanctum` + Middleware)** :
   - `requireAuth` → `auth:sanctum` + vérification `user->is_active` et `organization->status !== 'suspended'`.
   - `requirePermission('...')` → `Gate` ou middleware personnalisé lisant la colonne `permissions`.
4. **Contrôleurs Laravel (`routes/api.php`)** :
   - Gardez exactement les mêmes URLs (`/api/auth/login`, `/api/products`, `/api/sales`, `/api/billing/feexpay/initiate`, `/api/webhooks/feexpay`, etc.) et les mêmes formats JSON : **votre frontend React continuera de fonctionner sans aucune réécriture !**
   - Utilisez `DB::transaction(function () { ... })` en Laravel là où nous utilisons `db.transaction(async (tx) => { ... })`.
   - Pour FeexPay en Laravel, utilisez `Http::withToken(config('services.feexpay.key'))->post(...)` (le client HTTP Guzzle intégré à Laravel).

---

*Bon développement et bon lancement avec FrigoGest !*
