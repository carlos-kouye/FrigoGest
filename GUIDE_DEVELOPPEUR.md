# Guide Développeur FrigoGest — Web, Supabase, Stripe, FeexPay, Vercel, VS Code & Laravel

Bienvenue dans le cours et manuel technique complet de **FrigoGest**.
Ce guide explique de zéro — comme dans un vrai cours pratique — comment fonctionne l’architecture Web moderne, pourquoi Render effaçait vos données et comment rendre **Vercel + Supabase** 100 % permanents, comment sécuriser les connexions (limitation de tentatives), comment brancher **FeexPay** et **Stripe**, la différence entre **Intégrations, API et MCP**, comment retrouver et modifier tout le code dans **VS Code**, et comment migrer vers **Laravel** plus tard.

---

## 1. Pourquoi Render efface les données vs Supabase + Vercel

### Ce qui se passait sur Render (et pourquoi vos données disparaissaient)
- Quand aucune variable `DATABASE_URL` n’est configurée, FrigoGest crée un fichier local SQLite (`data/aquagest.db`) directement sur le disque du serveur.
- Sur le plan gratuit de **Render**, le serveur s’endort ou redémarre régulièrement et utilise un **disque éphémère** : à chaque redémarrage, tout le dossier `data/` est remis à zéro. C’est aussi pour cela que vous pouviez recréer un compte sur Render après un redémarrage, mais que tout disparaissait ensuite !
- Sur **Vercel**, c’est l’inverse : Vercel exécute votre API sous forme de fonctions éphémères (Serverless), donc Vercel **doit** obligatoirement être relié à une vraie base de données externe permanente : **Supabase (PostgreSQL)**.

### Pourquoi la connexion Propriétaire sur Vercel pouvait refuser ?
1. Si vous n’aviez **pas encore exécuté** `supabase/schema.sql` dans le **SQL Editor** de Supabase, les tables (`platform_owner`, `users`, `login_attempts`, `organizations`…) n’existaient pas encore dans PostgreSQL.
2. Si `FRIGOGEST_SESSION_SECRET` ou `DATABASE_URL` manquait dans **Vercel → Settings → Environment Variables**, le serveur ne pouvait pas enregistrer ni signer la session.
3. Si `FRIGOGEST_SUPER_ADMIN_KEY` est défini dans Vercel, la console propriétaire demande cette clé exacte ; sinon elle utilise le compte créé via l’écran d’initialisation (`platform_owner`).

> **Note Build Vercel (`TS2688`) :** L’erreur TypeScript `TS2688 (vite/client, vite-plugin-pwa/client)` a été corrigée dans `tsconfig.json` et `src/vite-env.d.ts` afin que `npm run build` compile proprement sur Vercel.

---

## 2. Étape 1 — Créer et connecter Supabase (PostgreSQL permanent gratuit)

Supabase remplace **MySQL + phpMyAdmin** par une base **PostgreSQL** gratuite dans le cloud avec une interface visuelle.

### A. Créer le projet Supabase
1. Allez sur [https://supabase.com](https://supabase.com) et connectez-vous.
2. Cliquez sur **New Project**, nommez-le (ex : `frigogest-prod`), choisissez un **mot de passe solide** (notez-le bien ; évitez `@` ou `#` si possible) et choisissez une région proche (ex : `West EU (Paris)` ou `Frankfurt`).

### B. Créer les 21 tables en 1 clic (SQL Editor)
1. Dans le menu gauche de Supabase, ouvrez **SQL Editor** → **+ New query**.
2. Ouvrez le fichier `supabase/schema.sql` de ce projet, sélectionnez **tout** le texte, copiez et collez dans Supabase.
3. Cliquez sur **Run** (si Supabase vous propose un choix, cliquez sur **« Run and enable RLS »** : votre backend `postgres` contourne le RLS normalement, tandis que l’accès public extérieur reste bloqué). Vous devez obtenir `Success. No rows returned`.
4. Vérifiez dans **Table Editor** : vos tables (`organizations`, `stores`, `users`, `products`, `sales`, `subscription_payments`, `login_attempts`, `platform_owner`, etc.) sont prêtes.

### C. Récupérer le lien `DATABASE_URL` (ou `POSTGRES_URL`) pour Vercel
> **Important pour Vercel :** utilisez le **Transaction pooler (port `6543`)** et non la connexion directe IPv6. Si vous utilisez l’intégration automatique Vercel ↔ Supabase, Vercel crée `POSTGRES_URL` / `POSTGRES_PRISMA_URL`, que FrigoGest reconnaît aussi automatiquement.
1. Dans Supabase, cliquez sur **Connect** (en haut) → **Connection String → URI → Transaction pooler**.
2. Remplacez `[YOUR-PASSWORD]` par votre mot de passe Supabase :
   ```text
   postgresql://postgres.abcdefghijkl:VOTRE_MOT_DE_PASSE@aws-0-eu-central-1.pooler.supabase.com:6543/postgres
   ```

---

## 3. Étape 2 — Sécurité : Limitation des tentatives de connexion (Anti-Brute-Force)

Pour empêcher les robots ou pirates de tester des milliers de mots de passe en boucle :
- La table SQL `login_attempts` (compatible SQLite & Supabase PostgreSQL) enregistre chaque échec de connexion par adresse IP et email (`src/server/auth.ts`).
- **Règle appliquée :**
  - Maximum **5 tentatives échouées** sur une fenêtre de 15 minutes (sur `/api/auth/login` et `/api/super-admin/login`).
  - Dès la 5ᵉ erreur, le serveur renvoie le code HTTP **`429 Too Many Requests`** avec l’en-tête `Retry-After` et bloque la connexion pendant **15 minutes**.
  - Avant le blocage, l’utilisateur voit exactement combien de tentatives lui restent.
  - Dès qu’une connexion réussit, le compteur de ce compte est automatiquement remis à zéro (`clearRateLimit`).

---

## 4. Étape 3 — Comment fonctionnent les API et les Paiements (FeexPay + Stripe)

### A. Comment ajouter ou brancher une API dans ce projet ?
En architecture Node.js / Express + React, une API tierce (Stripe, FeexPay, WhatsApp, SMS…) suit toujours **3 règles de sécurité** :
1. **Les clés secrètes ne vont JAMAIS dans `src/components/`** (sinon n’importe quel visiteur peut les voler avec F12). Elles restent dans les variables d’environnement du serveur (`.env` en local, Vercel Environment Variables en ligne).
2. **Le frontend appelle votre propre backend** (`/api/billing/stripe/initiate` ou `/api/billing/feexpay/initiate`).
3. **Votre backend appelle l’API du fournisseur** avec `fetch(...)` et la clé secrète `Authorization: Bearer ...`, enregistre la référence en base de données, puis écoute le **Webhook** de confirmation.

### B. Configurer Stripe (Cartes bancaires Visa / Mastercard / Apple Pay)
Stripe permet à vos clients d’abonnement de payer par carte bancaire dans le monde entier, avec un **mode Test gratuit** (`sk_test_...`).
1. Créez un compte sur [https://dashboard.stripe.com](https://dashboard.stripe.com).
2. Activez le **Mode Test** (en haut à droite) → allez dans **Developers → API keys** → copiez la **Secret key** (`sk_test_...`).
3. Dans `.env` (ou sur Vercel), ajoutez :
   ```env
   STRIPE_SECRET_KEY="sk_test_votre_cle_secrete"
   STRIPE_CURRENCY="xof"
   ```
   *(Note : Stripe gère nativement le Franc CFA `xof` sans décimales, ou `eur` / `usd` si vous préférez facturer en Euro ou Dollar).*
4. **Webhook Stripe automatique (recommandé en production) :**
   - Dans Stripe Dashboard → **Developers → Webhooks → Add endpoint**.
   - URL du endpoint : `https://votre-projet.vercel.app/api/webhooks/stripe`
   - Événement à écouter : `checkout.session.completed` et `checkout.session.async_payment_succeeded`.
   - Copiez le **Signing secret** (`whsec_...`) dans `STRIPE_WEBHOOK_SECRET`.
   - FrigoGest vérifie la signature cryptographique HMAC-SHA256 (`Stripe-Signature` sur le `rawBody`) et revérifie la session directement auprès de l’API Stripe avant d’activer le plan !

### C. Configurer FeexPay (Mobile Money Afrique de l’Ouest)
1. Créez un compte sur [https://feexpay.me](https://feexpay.me).
2. Récupérez `FEEXPAY_SHOP_ID` et `FEEXPAY_API_KEY`, choisissez `FEEXPAY_MODE="sandbox"` (test) ou `"live"` (réel).
3. Webhook FeexPay : `https://votre-projet.vercel.app/api/webhooks/feexpay?token=VOTRE_FEEXPAY_WEBHOOK_SECRET`.

---

## 5. Cours — Les différents types d’API & Intégrations vs MCP

### Les 5 grands types d’API à connaître
1. **API REST (HTTP + JSON)** — *Utilisée par FrigoGest, FeexPay et Stripe.*
   - On envoie une URL avec une méthode : `GET` (lire), `POST` (créer), `PATCH`/`PUT` (modifier), `DELETE` (supprimer).
2. **Webhooks (API inversée)** — *Utilisés par FeexPay et Stripe pour confirmer un paiement.*
   - Ce n’est plus vous qui appelez Stripe/FeexPay, c’est Stripe/FeexPay qui appelle votre URL `/api/webhooks/...` dès que le client a payé.
3. **SDK (Bibliothèque prête à l’emploi)** — Ex : `@google/genai`, `pg`, `stripe`.
   - Un paquet `npm` (ou `composer` en PHP) qui encapsule les requêtes HTTP pour vous éviter d’écrire les `fetch` à la main.
4. **GraphQL** — Un seul endpoint `/graphql` où le client demande exactement les champs voulus.
5. **RPC (Remote Procedure Call)** — Appeler directement une fonction distante par son nom (ex : `ProvisionFirebase`, `gRPC`, `tRPC`).

### Différence entre Intégration classique et MCP (Model Context Protocol)
- **Intégration classique (API / SDK / Webhook)** : C’est un branchement codé par le développeur dans l’application pour relier deux logiciels (ex : *FrigoGest ↔ Supabase* ou *FrigoGest ↔ Stripe*). Elle s’exécute de manière fixe et déterministe pour vos utilisateurs finaux.
- **MCP (Model Context Protocol)** : C’est un standard ouvert créé pour permettre à un **assistant IA (comme dans VS Code, Claude Desktop ou Cursor)** de se connecter à vos outils (GitHub, Supabase, fichiers locaux) afin de *lire des tables, inspecter le code ou exécuter des actions pendant que vous développez*.
  - En résumé : **les API/Intégrations font tourner votre application pour vos clients** ; **le MCP aide un assistant IA à travailler avec vous dans votre éditeur de code**.

---

## 6. Étape 4 — Retrouver et modifier vos codes dans VS Code (Pas à pas)

Si vous ne savez pas comment retrouver tous vos fichiers dans **VS Code** sur votre ordinateur, suivez ces 6 étapes simples :

1. **Installez 3 outils gratuits sur votre PC :**
   - [Visual Studio Code](https://code.visualstudio.com/)
   - [Node.js LTS (v20 ou v22)](https://nodejs.org/)
   - [Git](https://git-scm.com/)
2. **Téléchargez votre projet depuis GitHub :**
   - Ouvrez un terminal (ou Git Bash) dans votre dossier `Documents` et tapez :
     ```bash
     git clone https://github.com/VOTRE_COMPTE/VOTRE_DEPOT_FRIGOGEST.git
     ```
   - *(Ou sur GitHub, cliquez sur le bouton vert **<> Code → Download ZIP**, décompressez le dossier sur votre Bureau).*
3. **Ouvrez le dossier dans VS Code :**
   - Lancez VS Code → menu **File → Open Folder…** (Fichier → Ouvrir le dossier) → choisissez le dossier `FrigoGest` (celui qui contient `package.json`).
4. **Où trouver vos fichiers dans la barre de gauche (Explorer) ?**
   - `src/components/` → Toutes les pages visibles (Vitrine, Caisse POS, Stocks, Admin, SuperAdmin).
   - `src/server/` → Tout le backend (routes API, connexion base `db.ts`, sécurité `auth.ts`, paiements `helpers.ts`).
   - `supabase/schema.sql` → Le fichier SQL des tables PostgreSQL.
   - *(Astuce VS Code : appuyez sur **`Ctrl + P`** et tapez le nom d’un fichier, ex : `AdminModule`, pour l’ouvrir en 1 seconde !)*
5. **Installer et tester sur votre PC :**
   - Dans VS Code, ouvrez le terminal intégré avec **`Ctrl + ù`** (ou menu **Terminal → New Terminal**).
   - Tapez une seule fois :
     ```bash
     npm install
     ```
   - Créez votre fichier `.env` en copiant `.env.example`, puis collez votre `DATABASE_URL` Supabase et `FRIGOGEST_SESSION_SECRET`.
   - Lancez le projet en local :
     ```bash
     npm run dev
     ```
   - Ouvrez `http://localhost:3000` dans votre navigateur : vos modifications apparaissent dès que vous sauvegardez !
6. **Envoyer vos modifications sur GitHub et Vercel :**
   - Dans le terminal VS Code (ou l’icône Source Control à gauche) :
     ```bash
     git add .
     git commit -m "Mise a jour personnalisee"
     git push
     ```
   - Vercel détecte le `git push` et met automatiquement votre site en ligne en ~30 secondes.

*(Bonus sans installation : sur GitHub, appuyez simplement sur la touche **`.`** (point) de votre clavier pour ouvrir **github.dev**, un VS Code directement dans votre navigateur).*

---

## 7. Récapitulatif des Variables d’Environnement (Vercel & `.env`)

| Variable | Rôle | Exemple |
|---|---|---|
| `DATABASE_URL` (ou `POSTGRES_URL`) | URI PostgreSQL Supabase (Transaction Pooler port `6543`) | `postgresql://postgres.xxx:MDP@aws-0-eu-central-1.pooler.supabase.com:6543/postgres` |
| `FRIGOGEST_SESSION_SECRET` | Secret HMAC pour signer les sessions (32+ caractères) | `MonSecretFrigoGest2026SuperSolide99!` |
| `FRIGOGEST_SUPER_ADMIN_KEY` | Clé maîtresse Console Propriétaire (verrouille la création de compte `/super-admin`) | `AdminMasterFrigo2026#` |
| `FEEXPAY_MODE` | `sandbox` (test) ou `live` (production) | `sandbox` |
| `FEEXPAY_SHOP_ID` | ID boutique marchand FeexPay | `65f1a...` |
| `FEEXPAY_API_KEY` | Clé secrète API FeexPay | `fp_...` |
| `FEEXPAY_WEBHOOK_SECRET` | Secret pour sécuriser `/api/webhooks/feexpay` | `webhook_feex_secret_123` |
| `STRIPE_SECRET_KEY` | Optionnel — Clé secrète Stripe (`sk_test_...` ou `sk_live_...`) | `sk_test_51...` |
| `STRIPE_WEBHOOK_SECRET` | Optionnel — Secret signature Webhook Stripe (`whsec_...`) | `whsec_...` |
| `STRIPE_CURRENCY` | Optionnel — Devise envoyée à Stripe (`xof`, `eur` ou `usd`) | `xof` |

### Brancher votre nom de domaine (Namecheap ou Hostinger) sur Vercel
Quand vous achèterez votre domaine (`monfrigogest.com`) sur **Namecheap** ou **Hostinger** :
1. Dans **Vercel → votre projet → Settings → Domains**, ajoutez `monfrigogest.com`.
2. Vercel vous donne 2 réglages DNS gratuits (SSL HTTPS inclus automatiquement) :
   - Un enregistrement **`A`** pour `@` pointant vers `76.76.21.21` (ou l’IP affichée par Vercel).
   - Un enregistrement **`CNAME`** pour `www` pointant vers `cname.vercel-dns.com`.
3. Collez ces 2 lignes dans **Namecheap (Advanced DNS)** ou **Hostinger (Zone DNS)** : en quelques minutes, votre site Vercel répond sur votre propre nom de domaine professionnel !

---

## 8. Comment migrer vers Laravel / PHP plus tard ?

Quand vous souhaiterez basculer le backend sur un hébergement PHP / **Laravel 11+** :
1. **Base de données** : Les 21 tables de `supabase/schema.sql` deviennent directement vos migrations Laravel (`php artisan make:migration`). Vous pouvez garder Supabase PostgreSQL (`DB_CONNECTION=pgsql`) ou passer sur MySQL/phpMyAdmin.
2. **Authentification & Rate Limit** : `requireAuth` → `Laravel Sanctum` ; `checkRateLimit` → `RateLimiter::attempt('login:'.$ip, 5, ...)` natif de Laravel.
3. **API Paiements** : En Laravel, utilisez `Http::withToken(config('services.stripe.secret'))->asForm()->post('https://api.stripe.com/v1/checkout/sessions', ...)` (ou le package officiel `stripe/stripe-php` / `laravel/cashier`) en conservant les mêmes routes `/api/...` : **votre interface React continuera de fonctionner sans réécriture**.

---

*Bon développement et bon lancement avec FrigoGest !*
