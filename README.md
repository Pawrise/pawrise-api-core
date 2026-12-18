# pawrise-api-core

**API-CORE** de Pawrise Care (NestJS + Prisma + PostgreSQL « APP-DB », port 3000) : le cerveau métier que
partagent l'app iOS, l'app Android et le chatbot (pawrise-assistant). Un chien créé ou une photo changée sur une
app se voit sur l'autre ; le chatbot lit le même chien, dans le même scénario de santé.

- **Contrat** : [`openapi.yaml`](https://github.com/AadiDevv/pawrise-doc/blob/main/contrat-interface/openapi.yaml)
  et `conventions.md` de pawrise-doc (camelCase, `/v1`, Problem Details avec `code`, `X-Request-Id`, `{ items }`).
- **Comptes** : gérés par [pawrise-auth](../pawrise-auth). L'API vérifie ses jetons d'accès (RS256, JWKS) ;
  l'utilisateur est le `sub`. On ne stocke que son identifiant (`pet_owner.id_user`).
- **Santé** : simulée par chien (scénario `normal` ou `anomaly`), avec les valeurs et textes de la maquette repris des
  `HealthRepository` iOS / Android, en attendant TimescaleDB (DATA-INGESTION) et le score de l'IA-ENGINE.

## Lancer en local

Prérequis : Node 22+, Docker, pawrise-auth lancé sur http://localhost:8200 (pour son JWKS).

```sh
cp .env.example .env
npm install
docker compose up -d   # Postgres APP-DB sur localhost:54331 (+ base pawrise_core_test)
npm run db:migrate     # prisma migrate deploy
npm run db:seed        # races + stock de colliers de dev (PW-ABC123, PW-C28A4F, PW-8A4F2C, PW-DEMO01…09)
npm run db:seed:demo   # démo de la maquette : Nala et Rex (comptes de `npm run db:seed` de pawrise-auth)
npm run dev            # http://localhost:3000
```

Essai rapide avec le compte de démo de pawrise-auth :

```sh
TOKEN=$(curl -s localhost:8200/v1/auth/login -H 'content-type: application/json' \
  -d '{"email":"demo@pawrise.fr","password":"pawrise2026"}' | jq -r .accessToken)
curl -s localhost:3000/v1/pets -H "Authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' -d '{"name":"Nala","sex":"female","breedCodes":["golden_retriever"]}'
```

Chatbot : `PAWRISE_CORE_API_URL=http://localhost:3000/internal` dans pawrise-assistant.

## Variables d'environnement

| Variable | Défaut | Rôle |
|---|---|---|
| `DATABASE_URL` | — (obligatoire) | APP-DB (`postgresql://pawrise_core:pawrise_core@localhost:54331/pawrise_core` en local) |
| `PORT` | `3000` | Port HTTP |
| `PUBLIC_BASE_URL` | `http://localhost:3000` | Base des URL absolues renvoyées (`photoUrl`) |
| `PHOTO_DIR` | `var/photos` | Dossier des photos (créé au démarrage, ignoré par git) |
| `JWKS_URL` | `http://localhost:8200/.well-known/jwks.json` | Clés publiques de pawrise-auth |
| `JWT_ISSUER` / `JWT_AUDIENCE` | `https://auth.pawrise.fr` / `pawrise-api` | Identiques à la config de pawrise-auth |
| `DEV_ROUTES` | `true` hors production | Active `/v1/dev/...` ; refusé au démarrage en production |
| `INTERNAL_TOKEN` | vide | Jeton partagé des routes `/internal` (`X-Internal-Token` ou `Bearer`) ; obligatoire (≥ 32 car.) en production |
| `AUTH_INTERNAL_URL` / `USER_DIRECTORY_TOKEN` | `http://localhost:8200/internal` / vide (503) | Annuaire de pawrise-auth (`POST /internal/users/lookup`) : noms et e-mails des co-propriétaires, destinataire d'une invitation ; même jeton des deux côtés |
| `ASSISTANT_URL` | `http://localhost:8100` | pawrise-assistant (`POST /v1/turns`) pour le Chat IA |
| `ACCOUNT_PURGE_TOKEN` | vide (route fermée) | Jeton de pawrise-auth pour `DELETE /internal/owners/{userId}` (`Bearer` uniquement), distinct d'`INTERNAL_TOKEN` ; même valeur que dans pawrise-auth ; obligatoire (≥ 32 car.) en production |
| `TRUST_PROXY_HOPS` | `0` | Proxys de confiance (Traefik, Cloudflare) |
| `NODE_ENV` | `development` | `production` : `.env` ignoré, contrôles ci-dessus |

## Routes livrées

Sous `/v1`, jeton d'accès de pawrise-auth obligatoire. Chien inexistant ou d'un autre compte : 404 `PET_NOT_FOUND`.

| Route | Rôle |
|---|---|
| `GET /v1/pets`, `POST /v1/pets` | Mes chiens ; ajout (le créateur devient chef, pesée dans le carnet) |
| `GET`, `PATCH`, `DELETE /v1/pets/{petId}` | Un chien ; modification (convention 9) ; suppression par le chef (204, 403 `NOT_PET_CHIEF` pour un second) |
| `POST /v1/pets/{petId}/photo` | Multipart `file` (JPEG / PNG vérifiés par leurs octets, 1,5 Mo → 413 `FILE_TOO_LARGE`) ou JSON `{"sample":"sample_2"}` |
| `GET /media/pets/{fichier}` | Photos servies par l'API (nom aléatoire, immuable) |
| `GET /v1/breeds?q=&limit=` | Races (sans casse ni accents ; « Croisé » en tête sans `q`) |
| `GET`, `PUT /v1/pets/{petId}/collar` | Collier : association, remplacement, 409 `COLLAR_ALREADY_ASSIGNED` |
| `GET /v1/pets/{petId}/health` | Tableau de bord (score, 5 indicateurs, collier) |
| `GET /v1/pets/{petId}/health/{indicator}?period=today\|7d\|30d` | Détail : état, textes, plage normale, série |
| `GET`, `POST /v1/pets/{petId}/reminders` ; `PATCH`, `DELETE /v1/reminders/{id}` | Rappels ; `status` calculé (`upcoming`, `overdue`, `done`) |
| `GET /v1/pets/{petId}/location`, `/trail?limit=` | Position et trajet **simulés** (près de la première zone, ou hors de la zone quittée) |
| `GET`, `POST /v1/pets/{petId}/zones` ; `PATCH`, `DELETE /v1/zones/{id}` | Zones de sécurité (cercle), `petInside` calculé |
| `GET /v1/notifications`, `PATCH /v1/notifications/{id}`, `POST /v1/notifications/read-all` | Une ligne par destinataire ; échéance < 24 h notifiée à la lecture de la liste ; collier remplacé, alerte santé, sortie de zone |
| `GET`, `POST /v1/pets/{petId}/conversation/messages`, `POST …/context` | Chat IA : fil par chien et par propriétaire, relayé à pawrise-assistant (503 `AI_UNAVAILABLE`) |
| `GET /v1/pets/{petId}/owners`, `POST …/owners/{userId}/chief`, `POST …/invitations`, `GET /v1/me/invitations`, `POST /v1/invitations/{id}/accept\|decline` | Partage (noms et e-mails lus dans l'annuaire de pawrise-auth) |
| `PUT /v1/dev/pets/{petId}/scenario` | **Dev** : `{"scenario":"normal"\|"anomaly"}` → 204 (si `DEV_ROUTES`) ; `anomaly` lève une alerte santé notifiée |
| `PUT /v1/dev/pets/{petId}/location` | **Dev** : `{"state":"home"\|"escaped", "zoneId"?}` → 204 : sortie de zone simulée (alerte + notifications) ou retour |
| `GET /internal/pets/{ref}/profile` | **Chatbot** : `PetProfile` |
| `GET /internal/pets/{ref}/telemetry?period_days=` | **Chatbot** : `TelemetrySummary` (1–30, ramené à 7 comme le faux Core API) |
| `GET /internal/pets/{ref}/alerts?period_days=` | **Chatbot** : `Alert[]` (alertes du jour en `anomaly`) |
| `DELETE /internal/owners/{userId}` | **pawrise-auth** (D17) : purge d'un compte supprimé, voir ci-dessous |
| `GET /health` | Sonde (base comprise) |

Les routes `/internal` ne doivent jamais être routées depuis l'extérieur (pas de règle Traefik vers `/internal`).

### Suppression d'un compte (D17)

pawrise-auth appelle `DELETE /internal/owners/{userId}` (`Authorization: Bearer <ACCOUNT_PURGE_TOKEN>`) avant de
supprimer le compte ; si la purge échoue, le compte n'est pas supprimé. Une seule transaction, idempotente (204 même
si le compte n'a rien ou a déjà été purgé), règles du contrat `DELETE /me` :

- chien dont le compte est le seul propriétaire : chien, races, carnet de santé, scénario simulé, affectations de
  collier et **fichier photo** effacés ; le collier repasse `inactive` (associable à un autre chien) ;
- chien partagé dont il est second : seul son lien `pet_owner` disparaît (RG16) ;
- chien partagé dont il est chef : 409 `CHIEF_TRANSFER_REQUIRED` (`detail` = noms des chiens), rien n'est effacé ;
- l'identifiant est noté 24 h dans `deleted_owner` : ses jetons d'accès encore valides (15 min) sont refusés (401) et
  il ne peut plus créer de chien (verrou par compte entre la purge et `POST /v1/pets`).

## Écarts avec le contrat et le schéma

- **Ajouts** : `GET` et `DELETE /v1/pets/{petId}` (absents du contrat, demandés pour ce lot) ; route de dev du scénario ;
  `photoSample` accepté comme synonyme de `sample` dans le JSON de la photo ; codes `EMPTY_PATCH` (PATCH vide),
  `INVALID_DATE`, `INVALID_INDICATOR`, `NOT_PET_CHIEF`, `AUTH_UNAVAILABLE` (503 si le JWKS est injoignable).
- **Santé simulée** : sans collier, tout est à `null` comme le dit le contrat (télémétrie interne : 404 `NO_TELEMETRY`).
  Batterie 100 %, connecté, comme les apps. Série `today` du sommeil : minutes dormies par heure (la maquette montre
  des phases). Les 23 premiers jours de la série 30 jours sont les habitudes du chien (série normale) dans les deux
  scénarios, pour que la baseline du chatbot reste cohérente avec « contre 95 min en moyenne ».
- **Collier** : notification « Nouveau collier associé » au remplacement seulement (la première association fait partie de l'ajout du chien).
- **Premier jet** : localisation simulée (E2, comme la santé) ; zones ordonnées par création (`id` en UUID v7, pas de colonne de date) ; notification d'échéance créée à la lecture de `GET /notifications` (pas de tâche planifiée) ; contexte du chat écrit par l'API (gabarits de la maquette), réponses par pawrise-assistant sans suggestions.
- **Chatbot** : `PetProfile` exige des nombres : âge et poids inconnus valent `0`.
- **Schéma** (`prisma/migrations`) : tables de pawrise_app_db.sql nécessaires au lot, noms repris ; `pet_owner.id_user`
  sans clé étrangère (comptes dans pawrise-auth) ; `pet.ordinal_number` sans FK (annuaire véto plus tard) ; table
  provisoire `pet_health_simulation` (scénario). Une pesée par jour (la saisie du jour corrige celle du jour).
  Tables du premier jet créées sans route pour l'instant (`20261218000000_premier_jet`) : `invitation`, `reminder`,
  `geo_zone_security`, `alert`, `notification`, `conversation`, `message` ; `id_user` sans FK (même règle). La purge
  d'un compte devra effacer ses notifications, conversations et invitations envoyées quand les routes les rempliront.
- **Révocation** : la comparaison `ver` / `token_version` reste dans pawrise-auth ; ici un jeton vaut jusqu'à son
  expiration (15 min), sauf celui d'un compte supprimé (`deleted_owner`, voir « Suppression d'un compte »).
- **Suppression de compte** : métriques santé anonymisées conservées si `anonymizedDataSharing` (hypothèse Q1) : pas
  encore de mesures réelles (TimescaleDB), tout est effacé. Codes ajoutés : `CHIEF_TRANSFER_REQUIRED` (409, déjà au
  contrat de `DELETE /me`), `INVALID_USER_ID`.

## Lots suivants (aucune route ici)

Abonnements, rendez-vous (Portail Vet). Puis : mesures réelles (TimescaleDB) et score de l'IA-ENGINE
à la place de la simulation, stockage objet des photos.

## Tests

```sh
npm test            # unitaires : simulation santé, règles du chien, formats d'image, configuration
npm run test:e2e    # bout en bout sur pawrise_core_test (faux pawrise-auth : clé de test servie en JWKS)
npm run lint && npm run typecheck
```

## Architecture

```
src/
  domain/      Règles pures : simulation santé (maquette), chien / collier, format d'image, erreurs typées
  infra/       Prisma, vérification des jetons (JWKS), stockage des photos, horloge
  features/    pets (+ photo), breeds, collar, health, dev (scénario), internal (chatbot), probe
  common/      Filtre Problem Details, validation → VALIDATION_FAILED, X-Request-Id
  seed/        Races et colliers de dev (npm run db:seed)
prisma/
  migrations/  SQL : seule source du schéma (base d'abord)
  schema.prisma  Modèle camelCase ↔ colonnes snake_case (@map)
```
