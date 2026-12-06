#!/usr/bin/env node
/**
 * Server-Side Initial Administrator Provisioning Script
 * -----------------------------------------------------
 * Authenticates via GOOGLE_APPLICATION_CREDENTIALS (Firebase Service Account JSON).
 * Never stores secrets or passwords in source code.
 *
 * Usage:
 *   GOOGLE_APPLICATION_CREDENTIALS=./service-account.json \
 *   node scripts/provision-admin.mjs \
 *     --email "admin@council.gov.mv" \
 *     --name "Council Administrator" \
 *     --council "Island Council"
 */

import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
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

function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i += 1) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        args[key] = true;
      } else {
        args[key] = next;
        i += 1;
      }
    }
  }
  return args;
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

  const args = parseArgs(process.argv);
  const appletCfg = readAppletConfig();
  const projectId =
    args.project || process.env.FIREBASE_PROJECT_ID || appletCfg.projectId;
  const databaseId =
    args.database || process.env.FIRESTORE_DATABASE_ID || appletCfg.firestoreDatabaseId || '(default)';

  if (!projectId) {
    console.error('ERROR: Missing Firebase projectId. Pass --project or configure firebase-applet-config.json.');
    process.exit(1);
  }

  const rl = readline.createInterface({ input, output });
  try {
    const email = (
      args.email ||
      (await rl.question('Administrator Email: '))
    ).trim().toLowerCase();
    const fullName = (
      args.name ||
      (await rl.question('Administrator Full Name: '))
    ).trim();
    const councilName = (
      args.council ||
      (await rl.question('Council Name (e.g. AA. Thoddoo Council): '))
    ).trim();

    if (!email || !email.includes('@')) {
      throw new Error('A valid administrator email is required.');
    }
    if (fullName.length < 2) {
      throw new Error('Full name must be at least 2 characters.');
    }

    const admin = loadFirebaseAdmin();
    const { FieldValue, getFirestore } = loadFirebaseAdmin().firestore
      ? require('firebase-admin/firestore')
      : require(path.resolve(process.cwd(), 'functions/node_modules/firebase-admin/firestore'));

    admin.initializeApp({
      credential: admin.credential.applicationDefault(),
      projectId,
    });

    const db = databaseId === '(default)' ? getFirestore() : getFirestore(databaseId);

    const bootstrapRef = db.collection('system').doc('bootstrap');
    const bootstrapSnap = await bootstrapRef.get();
    if (bootstrapSnap.exists && bootstrapSnap.data()?.completed === true && !args.force) {
      throw new Error(
        'system/bootstrap is already locked. Pass --force only for emergency administrator recovery.'
      );
    }

    let authUser;
    try {
      authUser = await admin.auth().getUserByEmail(email);
      console.log(`Found existing Auth user ${authUser.uid} (${email}). Updating claims...`);
    } catch {
      const password =
        args.password ||
        (await rl.question('Temporary Password (min 10 chars): '));
      if (!password || String(password).length < 10) {
        throw new Error('Temporary password must be at least 10 characters.');
      }
      authUser = await admin.auth().createUser({
        email,
        password: String(password),
        displayName: fullName,
        emailVerified: true,
      });
      console.log(`Created Firebase Auth user ${authUser.uid} (${email}).`);
    }

    await admin.auth().setCustomUserClaims(authUser.uid, {
      role: 'administrator',
      status: 'active',
    });

    const now = FieldValue.serverTimestamp();
    const batch = db.batch();

    batch.set(
      db.collection('users').doc(authUser.uid),
      {
        uid: authUser.uid,
        email,
        fullName,
        role: 'administrator',
        departmentId: 'dept_admin',
        departmentName: 'Admin',
        status: 'active',
        isSample: false,
        orgId: 'council',
        createdAt: now,
        updatedAt: now,
      },
      { merge: true }
    );

    batch.set(
      db.collection('userDirectory').doc(authUser.uid),
      {
        uid: authUser.uid,
        fullName,
        role: 'administrator',
        departmentId: 'dept_admin',
        departmentName: 'Admin',
        status: 'active',
        isSample: false,
        orgId: 'council',
        updatedAt: now,
      },
      { merge: true }
    );

    batch.set(
      db.collection('appConfig').doc('public'),
      {
        initialized: true,
        councilName: councilName || 'AA. Thoddoo Council',
        councilSubtitle: 'Council Inventory & Supply Management',
        currencySymbol: 'MVR',
        currencyPosition: 'before',
        dateFormat: 'DD MMM YYYY',
        timeZone: 'Indian/Maldives',
        highValueThreshold: 5000,
        lowStockAlertDays: 30,
        approvalWorkflow: {
          requireDepartmentApproval: true,
          requireExecutiveForHighValue: true,
        },
        updatedAt: now,
      },
      { merge: true }
    );

    batch.set(bootstrapRef, {
      completed: true,
      initialAdminUid: authUser.uid,
      lockedAt: now,
      orgId: 'council',
    });

    const audId = `aud_cli_admin_${Date.now()}`;
    batch.set(db.collection('auditLogs').doc(audId), {
      id: audId,
      action: args.force ? 'ADMIN_RECOVERY_PROVISIONED' : 'INITIAL_ADMIN_PROVISIONED',
      module: 'administration',
      targetId: authUser.uid,
      targetLabel: fullName,
      details: `CLI script granted administrator custom claims to ${email} on project ${projectId} (${databaseId}).`,
      actorUid: authUser.uid,
      actorName: fullName,
      actorRole: 'administrator',
      isSample: false,
      orgId: 'council',
      createdAt: now,
    });

    await batch.commit();
    console.log('SUCCESS: Initial administrator provisioned and system/bootstrap locked.');
  } finally {
    rl.close();
  }
}

main().catch((err) => {
  console.error('PROVISION FAILED:', err instanceof Error ? err.message : err);
  process.exit(1);
});
