#!/usr/bin/env node
/**
 * Safe Notifications `recipientUid` Backfill Script (Zero Data Loss)
 * ------------------------------------------------------------------
 * Existing broadcast notifications created prior to the split-listener fix
 * may omit `recipientUid`. Non-admin listeners now query `recipientUid == ''`
 * and `recipientUid == uid`. This script scans `notifications` and sets
 * `recipientUid: ''` on any document where `recipientUid` is missing or null.
 *
 * Usage:
 *   GOOGLE_APPLICATION_CREDENTIALS=./service-account.json \
 *   node scripts/migrate-notifications.mjs [--dry-run]
 */

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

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
  const databaseId =
    process.env.FIRESTORE_DATABASE_ID || appletCfg.firestoreDatabaseId || '(default)';

  const admin = loadFirebaseAdmin();
  const { getFirestore } = require('firebase-admin/firestore');

  admin.initializeApp({
    credential: admin.credential.applicationDefault(),
    projectId,
  });

  const db = databaseId === '(default)' ? getFirestore() : getFirestore(databaseId);
  const snap = await db.collection('notifications').get();

  console.log(
    `Inspecting ${snap.size} notification(s) on project ${projectId} (${databaseId})${dryRun ? ' [DRY RUN]' : ''}...`
  );

  let needsUpdate = 0;
  let updated = 0;
  let batch = db.batch();
  let batchOps = 0;

  for (const docSnap of snap.docs) {
    const data = docSnap.data();
    const hasStringRecipient = typeof data.recipientUid === 'string';
    if (hasStringRecipient) continue;

    needsUpdate += 1;
    if (dryRun) {
      console.log(`  [DRY RUN] ${docSnap.id} (${data.title || 'untitled'}): recipientUid -> ""`);
    } else {
      batch.update(docSnap.ref, { recipientUid: '' });
      batchOps += 1;
      updated += 1;
      if (batchOps >= 400) {
        await batch.commit();
        batch = db.batch();
        batchOps = 0;
      }
    }
  }

  if (!dryRun && batchOps > 0) {
    await batch.commit();
  }

  console.log(
    `Notification migration complete. Candidates needing backfill: ${needsUpdate}, Updated: ${updated}.`
  );
}

main().catch((err) => {
  console.error('MIGRATION FAILED:', err instanceof Error ? err.message : err);
  process.exit(1);
});
