# Backoffice Deployment

Project: Camera Marketplace Backoffice

## Deployment target

Recommended current deployment path:
- static Nuxt build via `nuxt generate`
- Firebase Hosting target for development: `backoffice`
- Firebase Hosting target for production: `backoffice-prod`

Reasoning:
- the backoffice currently reads and writes directly to Firebase from the client
- no server routes are required for the current backoffice feature set
- Firebase Hosting is sufficient for static asset delivery

## Required files

- `.env`
- `.firebaserc`
- `firebase.json`
- `firestore.rules`
- `storage.rules`
- `firestore.indexes.json`

## One-time setup

1. Copy `.firebaserc.example` to `.firebaserc`.
2. Set the default Firebase project id.
3. Bind hosting target `backoffice` to the development Firebase Hosting site.
4. Create or confirm the production Hosting site `ratchaburi-camera-prod`.
5. Bind hosting target `backoffice-prod` to the production Firebase Hosting site.
6. Fill `.env` with the real Firebase values for the target environment.
7. Make sure the production owner allowlist exists in `owners/{uid}`.
8. Grant Firebase Auth custom claim `backoffice_owner=true` to each owner account that should upload media.
9. After granting or revoking the storage-owner claim, force the user to sign out and sign in again so Firebase refreshes the auth token.
10. Set Firestore database id and storage bucket envs to the explicit environment mapping:
   - `ratchaburi-camera-prod` -> `gs://ratchaburi-camera-prod`
   - `ratchaburi-camera-dev` -> `gs://ratchaburi-camera-dev`

Recommended values for this project:
- Firebase project id: `ratchaburi-camera`
- Firestore database id for production: `ratchaburi-camera-prod`
- Firestore database id for development: `ratchaburi-camera-dev`
- Storage bucket for production: `gs://ratchaburi-camera-prod`
- Storage bucket for development: `gs://ratchaburi-camera-dev`
- Hosting site for production: `ratchaburi-camera-prod`
- Hosting site for development: `ratchaburi-camera`

Example target binding:

```bash
firebase target:apply hosting backoffice your-hosting-site-id
firebase target:apply hosting backoffice-prod ratchaburi-camera-prod
```

## Build

`yarn deploy:hosting:prod` and `yarn deploy:backoffice:prod` build the static bundle automatically before deploy.

Expected output:
- static files in `.output/public`
- `index.html` present for Hosting deployment

## Deploy

Hosting:

```bash
yarn deploy:hosting:prod
```

All at once:

```bash
yarn deploy:backoffice:prod
```

Public API only:

```bash
yarn deploy:public-api:prod
```

Each deploy command reaches one environment. Use the matching `:dev` command for development.
When a release needs a new index or a data backfill, do not deploy all at once. Follow the
rollout order in [`phase8-public-api-contract.md`](./phase8-public-api-contract.md).

## Public API environment split

The public catalog API is intentionally split into separate Cloud Functions so
dev and prod no longer depend on a shared runtime `FIRESTORE_DATABASE_ID`.

- `publicApi`
  - stable production alias used by the `backoffice-prod` Hosting rewrite on `/api/**`
- `publicApiProd`
  - pinned to Firestore database `ratchaburi-camera-prod`
- `publicApiDev`
  - pinned to Firestore database `ratchaburi-camera-dev`
  - used by the `backoffice` (dev) Hosting rewrite on `/api/**`

Recommended verification after deploy:

```bash
curl https://backoffice.rbcamera2hand.com/api/health
curl https://ratchaburi-camera.web.app/api/health
```

And check the direct dev function URL once deployed:

```bash
curl "https://asia-southeast1-ratchaburi-camera.cloudfunctions.net/publicApiDev/api/health"
```

Expected result:
- `backoffice.rbcamera2hand.com` (production) returns `database_id = ratchaburi-camera-prod`
- `ratchaburi-camera.web.app` (dev site) returns `database_id = ratchaburi-camera-dev`
- direct `publicApiDev` function returns `database_id = ratchaburi-camera-dev`

## Production smoke test

After deploy, verify:
- hosting site loads without console build errors
- owner login succeeds
- non-owner login is rejected and redirected back to `/login?denied=1`
- category list loads
- brand list loads and the backoffice `subcategory` view still resolves from global `brands` plus `category_brands`
- product list loads
- create/edit product works
- toggle show works
- reserve/active works
- confirm sale / undo sale works
- image upload and replacement work

## Important caveat

Firestore owner access and Storage owner access are separate controls:
- Firestore browser access uses `owners/{uid}`
- Storage writes use Firebase Auth custom claim `backoffice_owner=true`

Do not treat rollout as complete until both are verified with a real owner account:
- the account can read and write backoffice Firestore data through the UI
- the same account can upload and replace category, brand, and product media
