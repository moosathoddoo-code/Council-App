#!/usr/bin/env node
/**
 * Safe Custom Claims & Role Migration Script (Zero Data Loss)
 * -----------------------------------------------------------
 * Reads all existing `users` documents, normalizes legacy role IDs without deleting
 * any documents, synchronizes Firebase Auth custom claims (`role`, `status`),
 * revokes tokens for inactive users, and logs a migration summary.
 *
 * Usage:
 *   GOOGLE_APPLICATION_CREDENTIALS=./service-account.json \
 *   node scripts/migrate-custom-claims.mjs [--dry-run]
 */

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

const LEGACY_ROLE_MAP = {
  administrator: 'administrator',
  council_executive: 'council_executive',
  assistant_council_executive: 'assistant_council_executive',
  admin_officer: 'admin_officer',
  financial_officer: 'financial_officer',
  procurement_officer: 'procurement_officer',
  auditor: 'auditor',
  president: 'council_executive',
  secretary: 'assistant_council_executive',
  finance_officer: 'financial_officer',
  store_keeper: 'procurement_officer',
  department_head: 'admin_officer',
  staff_member: 'admin_officer',
};

function loadFirebaseAdmin() {
  try {
    return require('firebase-admin');
  } catch {
    try {
      return require(path.resolve(process.cwd(), 'functions/node_modules/firebase-admin'));
    } catch {
      console.error(
        'Missing firebase-admin dependency. Run "cd functions && npm install" first.'
      );
      process.exit(1);
    }
  }
}

function readAppletConfig() {
  const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (!fs.existsSync(cfgPath)) return {};
  return JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
}

async function main() {
  if (!process.env.GOOGLE_APPLICATION_CREDENTIALS) {
    console.error(
      'ERROR: Set GOOGLE_APPLICATION_CREDENTIALS=/path/to/service-account.json before running this script.'
    );
    process.exit(1);
  }

  const dryRun = process.argv.includes('--dry-run');
  const appletCfg = readAppletConfig();
  const projectId = process.env.FIREBASE_PROJECT_ID || appletCfg.projectId;
  const databaseId = process.env.FIRESTORE_DATABASE_ID || appletCfg.firestoreDatabaseId || '(default)';

  const admin = loadFirebaseAdmin();
  const { FieldValue, getFirestore } = require('firebase-admin/firestore');

  admin.initializeApp({
    credential: admin.credential.applicationDefault(),
    projectId,
  });

  const db = databaseId === '(default)' ? getFirestore() : getFirestore(databaseId);
  const usersSnap = await db.collection('users').get();

  console.log(
    `Inspecting ${usersSnap.size} user profile(s) on project ${projectId} (${databaseId})${dryRun ? ' [DRY RUN]' : ''}...`
  );

  let updatedClaims = 0;
  let normalizedRoles = 0;
  let skippedMissingAuth = 0;

  for (const docSnap of usersSnap.docs) {
    const data = docSnap.data();
    const uid = docSnap.id;
    const rawRole = String(data.role || 'admin_officer');
    const canonicalRole = LEGACY_ROLE_MAP[rawRole] || 'admin_officer';
    const status = data.status === 'inactive' ? 'inactive' : 'active';

    if (!dryRun) {
      try {
        await admin.auth().getUser(uid);
      } catch {
        console.warn(`  [SKIP] Auth user ${uid} (${data.email || 'unknown'}) not found in Firebase Auth.`);
        skippedMissingAuth += 1;
        continue;
      }

      await admin.auth().setCustomUserClaims(uid, {
        role: canonicalRole,
        status,
      });

      if (status !== 'active') {
        await admin.auth().updateUser(uid, { disabled: true });
        await admin.auth().revokeRefreshTokens(uid);
      }

      updatedClaims += 1;

      if (canonicalRole !== rawRole) {
        const now = FieldValue.serverTimestamp();
        await docSnap.ref.update({ role: canonicalRole, updatedAt: now });
        await db.collection('userDirectory').doc(uid).set(
          {
            role: canonicalRole,
            status,
            updatedAt: now,
          },
          { merge: true }
        );
        normalizedRoles += 1;
      }
    } else {
      console.log(
        `  [DRY RUN] ${uid} (${data.email}): role ${rawRole} -> ${canonicalRole}, status=${status}`
      );
    }
  }

  console.log(
    `Migration complete. Claims updated: ${updatedClaims}, Legacy roles normalized: ${normalizedRoles}, Skipped missing Auth accounts: ${skippedMissingAuth}.`
  );
}

main().catch((err) => {
  console.error('MIGRATION FAILED:', err instanceof Error ? err.message : err);
  process.exit(1);
});
