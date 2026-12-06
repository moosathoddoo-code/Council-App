# Deployment, Security, Migration & Operations Guide — Council Inventory System

This document provides step-by-step instructions for deploying, securing, migrating, and maintaining the Council App (Maldives Local Council Inventory & Supply Management System).

---

## 1. Security Architecture Summary

- **Zero Hardcoded Administrator Access**: Neither the frontend nor `firestore.rules` contains any hardcoded administrator email address.
- **No Public Self-Registration**: Public first-administrator self-signup has been disabled. Initial administrator creation is strictly server-side.
- **Server-Verified Authorization**: User privileges rely on Firebase Auth Custom Claims (`role`, `status`) combined with Firestore profile verification (`isActiveUser()`) and database-stored `roles` permissions.
- **Zero Permanent Deletion**: All Firestore rules enforce `allow delete: if false;` across every collection. Records are archived, deactivated, or cancelled with full audit history.
- **Atomic Ledger Integrity**: Inventory quantity updates, movements, Purchase Order deliveries, stock count adjustments, and location transfers run inside Firestore `runTransaction()` with paired `lastMovementId` `getAfter()` verification in `firestore.rules` and `idempotencyKeys` duplicate-submission protection.

---

## 2. Initial Administrator Provisioning (Server-Side)

Before anyone signs in to a fresh environment, provision the first Administrator using Firebase Admin SDK from a trusted machine:

1. Download a Firebase Service Account JSON key from **Firebase Console -> Project Settings -> Service Accounts -> Generate New Private Key**. Store it securely outside git (never commit it).
2. Install Cloud Functions dependencies (provides `firebase-admin`):
   ```bash
   cd functions && npm install && cd ..
   ```
3. Run the provisioning script:
   ```bash
   GOOGLE_APPLICATION_CREDENTIALS=./service-account.json \
   node scripts/provision-admin.mjs \
     --email "admin@yourcouncil.gov.mv" \
     --name "Council Administrator" \
     --council "Your Island Council"
   ```
   This script:
   - Creates (or locates) the Firebase Auth user.
   - Assigns Custom Claims `{ role: "administrator", status: "active" }`.
   - Creates `users/{uid}`, `userDirectory/{uid}`, and `appConfig/public` (defaulting to `MVR` and `Indian/Maldives` UTC+5).
   - Locks `system/bootstrap` (`completed: true`) so public bootstrap cannot be claimed.

### Emergency Administrator Recovery Procedure
If the sole Administrator loses access (for example, forgotten credentials or lost device):
1. Reset password or add a recovery email directly via **Firebase Console -> Authentication -> Users**, OR
2. Provision a replacement/backup Administrator using a trusted Service Account key:
   ```bash
   GOOGLE_APPLICATION_CREDENTIALS=./service-account.json \
   node scripts/provision-admin.mjs \
     --email "backup.admin@yourcouncil.gov.mv" \
     --name "Backup Council Administrator" \
     --force
   ```
   Every recovery action is permanently logged in `auditLogs` (`ADMIN_RECOVERY_PROVISIONED`).

---

## 3. Existing Data & User Claims Migration (Zero Data Loss)

If upgrading an existing deployment whose users were previously created without Firebase Custom Claims or with legacy role names (`president`, `secretary`, `finance_officer`, `store_keeper`, `department_head`, `staff_member`):

1. Preview changes safely with `--dry-run`:
   ```bash
   GOOGLE_APPLICATION_CREDENTIALS=./service-account.json \
   node scripts/migrate-custom-claims.mjs --dry-run
   ```
2. Apply Custom Claims and normalize legacy role identifiers in place (no documents deleted or overwritten):
   ```bash
   GOOGLE_APPLICATION_CREDENTIALS=./service-account.json \
   node scripts/migrate-custom-claims.mjs
   ```
3. All existing `items`, `stockMovements`, `stockRequests`, `auditLogs`, and Base64 PO/Council-form attachments remain readable. `resolveDocumentUrl()` seamlessly renders both legacy Base64 DataURLs and new Firebase Storage URLs.

---

## 4. Firebase Console Configuration & Deployment

### A. Enable Authentication & Storage
1. **Authentication -> Sign-in method**: Enable **Email/Password**. Ensure public signup links are not shared externally.
2. **Firebase Storage**: Initialize the default bucket (`gen-lang-client-0174736543.firebasestorage.app`). Ensure the project is on the **Blaze (Pay-as-you-go)** plan if deploying Storage and Cloud Functions.

### B. Deploy Rules and Cloud Functions
```bash
# 1. Authenticate Firebase CLI
firebase login

# 2. Deploy Firestore & Storage Security Rules
firebase deploy --only firestore:rules,storage

# 3. Set secret for optional callable initial admin bootstrapper
firebase functions:secrets:set BOOTSTRAP_ADMIN_SECRET

# 4. Build & Deploy Cloud Functions
cd functions && npm install && npm run build && cd ..
firebase deploy --only functions
```

### Deployed Cloud Functions (`/functions/src/index.ts`)
- `bootstrapInitialAdmin` (`onCall`): One-time secret-protected bootstrap callable.
- `syncUserClaimsOnWrite` (`onDocumentWritten` on `users/{uid}`): Automatically mirrors role/status changes into Auth Custom Claims and revokes refresh tokens immediately when a user is deactivated or has their role changed.
- `adminCreateUser` / `adminUpdateUserAccess` (`onCall`): Server-enforced user provisioning and access updates blocking self-demotion/self-deactivation.
- `executeStockOperationServer` (`onCall`): Server-verified transactional stock movement endpoint.

---

## 5. Automated Firestore Backups & Point-in-Time Recovery (PITR)

Protect council records against accidental client misconfiguration or operational errors:

```bash
# Enable Point-in-Time Recovery (7-day window) on the named Firestore database
gcloud firestore databases update \
  --database="ai-studio-e03801eb-19f3-44ce-9cc8-9f56a004a5d7" \
  --enable-pitr \
  --project="gen-lang-client-0174736543"

# Configure Daily Automated Backups retained for 30 days
gcloud firestore backups schedules create \
  --database="ai-studio-e03801eb-19f3-44ce-9cc8-9f56a004a5d7" \
  --recurrence=daily \
  --retention=30d \
  --project="gen-lang-client-0174736543"
```

---

## 6. Automated Testing Commands

- **Unit, Workflow & Component Tests (Vitest)**:
  ```bash
  npm test
  ```
- **Firestore Security Rules Unit Tests** (requires Java JDK 17+ and `firebase emulators:exec`):
  ```bash
  firebase emulators:exec --only firestore "npm run test:rules"
  ```
- **Security Rules Linter**:
  ```bash
  npx eslint firestore.rules
  ```

---

## 7. GitHub Pages Build & Hosting Notes

- `vite.config.ts` sets `base: '/Council-App/'` in production builds for GitHub Pages (`https://moosathoddoo-code.github.io/Council-App/`) and uses `./` relative asset resolution / Hash-safe routing fallback.
- Ensure `Authorized domains` under **Firebase Console -> Authentication -> Settings** includes `moosathoddoo-code.github.io`.
