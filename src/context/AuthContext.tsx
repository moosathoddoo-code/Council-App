import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  GoogleAuthProvider,
  signOut,
  sendPasswordResetEmail,
  EmailAuthProvider,
  reauthenticateWithCredential,
  updatePassword,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { auth, db } from '@/src/firebase/client';
import { ensureDefaultRolesAndLookups, recordAuditLog } from '@/src/firebase/seedService';
import { DEFAULT_ROLES, normalizeRoleId } from '@/src/config/defaultRoles';
import type {
  AppPublicConfig,
  ModuleKey,
  RoleDefinition,
  UserProfile,
} from '@/src/types/inventory';

const LOCKOUT_PREFIX = 'civicstore_lockout_';
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000; // 15 minutes
const INACTIVITY_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes
const INACTIVITY_WARNING_MS = 29 * 60 * 1000; // warn at 29 minutes

interface LockoutRecord {
  count: number;
  lockedUntil: number | null;
}

function getLockoutRecord(email: string): LockoutRecord {
  try {
    const raw = localStorage.getItem(`${LOCKOUT_PREFIX}${email.trim().toLowerCase()}`);
    if (!raw) return { count: 0, lockedUntil: null };
    const parsed = JSON.parse(raw) as LockoutRecord;
    if (parsed.lockedUntil && Date.now() >= parsed.lockedUntil) {
      localStorage.removeItem(`${LOCKOUT_PREFIX}${email.trim().toLowerCase()}`);
      return { count: 0, lockedUntil: null };
    }
    return parsed;
  } catch {
    return { count: 0, lockedUntil: null };
  }
}

function recordFailedAttempt(email: string): LockoutRecord {
  const key = `${LOCKOUT_PREFIX}${email.trim().toLowerCase()}`;
  const current = getLockoutRecord(email);
  const nextCount = current.count + 1;
  const next: LockoutRecord = {
    count: nextCount,
    lockedUntil: nextCount >= MAX_FAILED_ATTEMPTS ? Date.now() + LOCKOUT_DURATION_MS : null,
  };
  try {
    localStorage.setItem(key, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
  return next;
}

function clearLockoutRecord(email: string): void {
  try {
    localStorage.removeItem(`${LOCKOUT_PREFIX}${email.trim().toLowerCase()}`);
  } catch {
    // ignore
  }
}

interface AuthContextValue {
  firebaseUser: User | null;
  userProfile: UserProfile | null;
  roleDefinition: RoleDefinition | null;
  tokenClaims: Record<string, unknown> | null;
  appConfig: AppPublicConfig;
  authLoading: boolean;
  configLoading: boolean;
  authNotice: string | null;
  profileError: string | null;
  clearAuthNotice: () => void;
  retryProfileLoad: () => Promise<void>;
  inactivitySecondsLeft: number | null;
  staySignedIn: () => void;
  signIn: (email: string, password: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  logout: (reason?: string) => Promise<void>;
  getLockoutRemainingMs: (email: string) => number;
  hasPermission: (module: ModuleKey, action: string) => boolean;
}

export const DEFAULT_CONFIG: AppPublicConfig = {
  initialized: false,
  councilName: 'AA. Thoddoo Council',
  councilSubtitle: 'Inventory & Asset Management Office',
  address: 'Thoddoo Council Building, Orchid Magu, Thoddoo.',
  contactEmail: 'info@thoddoo.gov.mv',
  contactPhone: '6660537',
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
};

const LEGACY_COUNCIL_NAMES = new Set([
  'north harbor local council',
  'north harbor',
  'maldives island council',
  'local council',
]);

export function normalizeCouncilName(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed || LEGACY_COUNCIL_NAMES.has(trimmed.toLowerCase())) {
    return DEFAULT_CONFIG.councilName;
  }
  return trimmed;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [roleDefinition, setRoleDefinition] = useState<RoleDefinition | null>(null);
  const [tokenClaims, setTokenClaims] = useState<Record<string, unknown> | null>(null);
  const [appConfig, setAppConfig] = useState<AppPublicConfig>(DEFAULT_CONFIG);
  const [authLoading, setAuthLoading] = useState(true);
  const [configLoading, setConfigLoading] = useState(true);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [inactivitySecondsLeft, setInactivitySecondsLeft] = useState<number | null>(null);

  const lastActivityRef = useRef<number>(Date.now());
  const warningShownRef = useRef<boolean>(false);
  const initialResolvedRef = useRef<boolean>(false);
  const authFlowBusyRef = useRef<boolean>(false);

  const rawCouncilNameRef = useRef<string>('');
  const migratedLegacyCouncilRef = useRef<boolean>(false);

  // Listen to public appConfig (non-PII branding, Maldives defaults & initialized state)
  useEffect(() => {
    const ref = doc(db, 'appConfig', 'public');
    const unsub = onSnapshot(
      ref,
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as Partial<AppPublicConfig>;
          rawCouncilNameRef.current = (data.councilName || '').trim();
          setAppConfig({
            ...DEFAULT_CONFIG,
            ...data,
            councilName: normalizeCouncilName(data.councilName),
            approvalWorkflow: {
              requireDepartmentApproval:
                data.approvalWorkflow?.requireDepartmentApproval ??
                DEFAULT_CONFIG.approvalWorkflow!.requireDepartmentApproval,
              requireExecutiveForHighValue:
                data.approvalWorkflow?.requireExecutiveForHighValue ??
                DEFAULT_CONFIG.approvalWorkflow!.requireExecutiveForHighValue,
            },
          });
        } else {
          rawCouncilNameRef.current = '';
          setAppConfig(DEFAULT_CONFIG);
        }
        setConfigLoading(false);
      },
      (err) => {
        console.warn('Unable to load public config:', err.message);
        setConfigLoading(false);
      }
    );
    return () => unsub();
  }, []);

  // Automatically migrate legacy stored councilName (e.g. "North Harbor Local Council") in Firestore when an admin signs in
  useEffect(() => {
    if (migratedLegacyCouncilRef.current) return;
    if (userProfile?.role !== 'administrator') return;
    const raw = rawCouncilNameRef.current;
    if (!raw || !LEGACY_COUNCIL_NAMES.has(raw.toLowerCase())) return;
    migratedLegacyCouncilRef.current = true;
    void updateDoc(doc(db, 'appConfig', 'public'), {
      councilName: DEFAULT_CONFIG.councilName,
      updatedAt: serverTimestamp(),
    }).catch((err) => {
      console.warn('Unable to persist legacy councilName migration:', err);
    });
  }, [userProfile?.role, appConfig.councilName]);

  const logout = useCallback(async (reason?: string) => {
    setInactivitySecondsLeft(null);
    warningShownRef.current = false;
    setProfileError(null);
    setTokenClaims(null);
    if (reason) {
      setAuthNotice(reason);
    }
    try {
      await signOut(auth);
    } catch {
      // ignore signOut errors
    }
  }, []);

  const hydrateProfileAndRole = useCallback(async (profile: UserProfile) => {
    setProfileError(null);
    setUserProfile(profile);
    const resolvedRoleId = normalizeRoleId(profile.role);
    try {
      const roleSnap = await getDoc(doc(db, 'roles', resolvedRoleId));
      if (roleSnap.exists()) {
        setRoleDefinition(roleSnap.data() as RoleDefinition);
      } else {
        setRoleDefinition(DEFAULT_ROLES.find((r) => r.id === resolvedRoleId) ?? null);
      }
    } catch {
      setRoleDefinition(DEFAULT_ROLES.find((r) => r.id === resolvedRoleId) ?? null);
    }
    initialResolvedRef.current = true;
    setAuthLoading(false);
  }, []);

  /**
   * When a server-provisioned administrator has a verified `role: 'administrator'`
   * Firebase Custom Claim on their ID token, ensure their active Firestore user profile
   * and public council config exist if missing (e.g. claim was applied via CLI before first sign-in).
   */
  const syncClaimedAdminProfileIfMissing = useCallback(
    async (user: User, claims: Record<string, unknown>): Promise<UserProfile | null> => {
      if (claims.role !== 'administrator') return null;
      if (claims.status === 'inactive') return null;

      const userRef = doc(db, 'users', user.uid);
      const existingSnap = await getDoc(userRef);
      if (existingSnap.exists()) {
        const profile = existingSnap.data() as UserProfile;
        if (profile.status === 'active') {
          await hydrateProfileAndRole(profile);
          return profile;
        }
        return null;
      }

      const now = serverTimestamp();
      const fullName =
        user.displayName?.trim() ||
        user.email?.split('@')[0] ||
        'System Administrator';

      await setDoc(userRef, {
        uid: user.uid,
        email: (user.email || '').trim().toLowerCase(),
        fullName: fullName.slice(0, 100),
        role: 'administrator',
        departmentId: 'dept_admin',
        departmentName: 'Admin',
        status: 'active',
        isSample: false,
        orgId: 'council',
        createdAt: now,
        updatedAt: now,
        lastLoginAt: now,
      });

      await setDoc(doc(db, 'userDirectory', user.uid), {
        uid: user.uid,
        fullName: fullName.slice(0, 100),
        role: 'administrator',
        departmentId: 'dept_admin',
        departmentName: 'Admin',
        status: 'active',
        isSample: false,
        orgId: 'council',
        updatedAt: now,
      });

      const pubSnap = await getDoc(doc(db, 'appConfig', 'public'));
      if (!pubSnap.exists() || !(pubSnap.data() as AppPublicConfig).initialized) {
        await setDoc(doc(db, 'appConfig', 'public'), {
          initialized: true,
          councilName: DEFAULT_CONFIG.councilName,
          councilSubtitle: DEFAULT_CONFIG.councilSubtitle,
          address: DEFAULT_CONFIG.address,
          contactEmail: user.email || '',
          contactPhone: '',
          currencySymbol: DEFAULT_CONFIG.currencySymbol,
          currencyPosition: DEFAULT_CONFIG.currencyPosition,
          dateFormat: DEFAULT_CONFIG.dateFormat,
          timeZone: DEFAULT_CONFIG.timeZone,
          highValueThreshold: DEFAULT_CONFIG.highValueThreshold,
          lowStockAlertDays: DEFAULT_CONFIG.lowStockAlertDays,
          approvalWorkflow: DEFAULT_CONFIG.approvalWorkflow,
          updatedAt: now,
        });
      }

      await ensureDefaultRolesAndLookups();
      const createdSnap = await getDoc(userRef);
      if (createdSnap.exists()) {
        const profile = createdSnap.data() as UserProfile;
        await hydrateProfileAndRole(profile);
        return profile;
      }
      return null;
    },
    [hydrateProfileAndRole]
  );

  // Auth state listener + Firebase custom claims + live user profile + live role permissions
  useEffect(() => {
    let unsubProfile: (() => void) | null = null;
    let unsubRole: (() => void) | null = null;

    const unsubAuth = onAuthStateChanged(auth, async (user) => {
      if (unsubProfile) {
        unsubProfile();
        unsubProfile = null;
      }
      if (unsubRole) {
        unsubRole();
        unsubRole = null;
      }

      setFirebaseUser(user);

      if (!user) {
        setTokenClaims(null);
        setUserProfile(null);
        setRoleDefinition(null);
        setProfileError(null);
        initialResolvedRef.current = true;
        setAuthLoading(false);
        return;
      }

      if (!initialResolvedRef.current) {
        setAuthLoading(true);
      }

      let claims: Record<string, unknown> = {};
      try {
        const tokenRes = await user.getIdTokenResult();
        claims = (tokenRes.claims ?? {}) as Record<string, unknown>;
        setTokenClaims(claims);
        if (claims.status === 'inactive') {
          setAuthNotice(
            'Your account has been deactivated by an Administrator. Access has been revoked.'
          );
          await signOut(auth);
          return;
        }
      } catch {
        setTokenClaims(null);
      }

      const userRef = doc(db, 'users', user.uid);
      unsubProfile = onSnapshot(
        userRef,
        async (snap) => {
          if (!snap.exists()) {
            if (!authFlowBusyRef.current) {
              if (claims.role === 'administrator') {
                try {
                  const synced = await syncClaimedAdminProfileIfMissing(user, claims);
                  if (synced) return;
                } catch (err) {
                  const msg = err instanceof Error ? err.message : String(err);
                  setProfileError(`Administrator profile sync failed: ${msg}`);
                }
              } else {
                setProfileError(
                  `Signed in as ${user.email || user.uid}, but no active council staff profile exists in the database for this account. Contact your System Administrator to provision your profile.`
                );
              }
            }
            setUserProfile(null);
            setRoleDefinition(null);
            initialResolvedRef.current = true;
            setAuthLoading(false);
            return;
          }

          const profile = snap.data() as UserProfile;
          if (profile.status === 'inactive') {
            setAuthNotice(
              'Your account has been deactivated. Please contact your System Administrator.'
            );
            await signOut(auth);
            return;
          }

          setProfileError(null);
          setUserProfile(profile);

          const resolvedRoleId = normalizeRoleId(profile.role);
          if (resolvedRoleId === 'administrator') {
            void ensureDefaultRolesAndLookups().catch(() => undefined);
          }

          if (unsubRole) {
            unsubRole();
            unsubRole = null;
          }

          const roleRef = doc(db, 'roles', resolvedRoleId);
          unsubRole = onSnapshot(
            roleRef,
            (roleSnap) => {
              if (roleSnap.exists()) {
                setRoleDefinition(roleSnap.data() as RoleDefinition);
              } else {
                const fallback = DEFAULT_ROLES.find((r) => r.id === resolvedRoleId) ?? null;
                setRoleDefinition(fallback);
              }
              initialResolvedRef.current = true;
              setAuthLoading(false);
            },
            (err) => {
              console.warn('Error loading role definition, using fallback:', err.message);
              const fallback = DEFAULT_ROLES.find((r) => r.id === resolvedRoleId) ?? null;
              setRoleDefinition(fallback);
              initialResolvedRef.current = true;
              setAuthLoading(false);
            }
          );
        },
        (err) => {
          console.error('Error loading user profile:', err);
          setProfileError(
            `Unable to load your staff profile from Firestore: ${err.message}`
          );
          initialResolvedRef.current = true;
          setAuthLoading(false);
        }
      );
    });

    return () => {
      unsubAuth();
      if (unsubProfile) unsubProfile();
      if (unsubRole) unsubRole();
    };
  }, [syncClaimedAdminProfileIfMissing]);

  // 30-minute inactivity auto-logout timer
  const staySignedIn = useCallback(() => {
    lastActivityRef.current = Date.now();
    warningShownRef.current = false;
    setInactivitySecondsLeft(null);
  }, []);

  useEffect(() => {
    if (!firebaseUser || !userProfile) {
      setInactivitySecondsLeft(null);
      return;
    }

    lastActivityRef.current = Date.now();
    warningShownRef.current = false;

    const handleActivity = () => {
      if (!warningShownRef.current) {
        lastActivityRef.current = Date.now();
      }
    };

    const events = ['mousemove', 'keydown', 'mousedown', 'touchstart', 'scroll'];
    events.forEach((evt) => window.addEventListener(evt, handleActivity, { passive: true }));

    const interval = window.setInterval(() => {
      const elapsed = Date.now() - lastActivityRef.current;
      if (elapsed >= INACTIVITY_TIMEOUT_MS) {
        void logout('You were automatically signed out after 30 minutes of inactivity.');
      } else if (elapsed >= INACTIVITY_WARNING_MS) {
        warningShownRef.current = true;
        const secs = Math.max(1, Math.ceil((INACTIVITY_TIMEOUT_MS - elapsed) / 1000));
        setInactivitySecondsLeft(secs);
      } else {
        if (warningShownRef.current) {
          warningShownRef.current = false;
        }
        setInactivitySecondsLeft(null);
      }
    }, 1000);

    return () => {
      events.forEach((evt) => window.removeEventListener(evt, handleActivity));
      window.clearInterval(interval);
    };
  }, [firebaseUser, userProfile, logout]);

  const getLockoutRemainingMs = useCallback((email: string) => {
    if (!email.trim()) return 0;
    const rec = getLockoutRecord(email);
    if (!rec.lockedUntil) return 0;
    return Math.max(0, rec.lockedUntil - Date.now());
  }, []);

  const signIn = useCallback(
    async (email: string, password: string) => {
      const cleanEmail = email.trim().toLowerCase();
      const lock = getLockoutRecord(cleanEmail);
      if (lock.lockedUntil && Date.now() < lock.lockedUntil) {
        const mins = Math.ceil((lock.lockedUntil - Date.now()) / 60000);
        throw new Error(
          `This account is temporarily locked due to 5 failed sign-in attempts. Try again in ${mins} minute${mins === 1 ? '' : 's'}.`
        );
      }

      authFlowBusyRef.current = true;
      try {
        const cred = await signInWithEmailAndPassword(auth, cleanEmail, password);
        clearLockoutRecord(cleanEmail);
        setAuthNotice(null);
        setProfileError(null);

        const tokenRes = await cred.user.getIdTokenResult(true);
        const claims = (tokenRes.claims ?? {}) as Record<string, unknown>;
        setTokenClaims(claims);

        if (claims.status === 'inactive') {
          await signOut(auth);
          throw new Error(
            'Your account has been deactivated. Please contact your System Administrator.'
          );
        }

        const uRef = doc(db, 'users', cred.user.uid);
        let uSnap = await getDoc(uRef);

        if (!uSnap.exists() && claims.role === 'administrator') {
          await syncClaimedAdminProfileIfMissing(cred.user, claims);
          uSnap = await getDoc(uRef);
        }

        if (!uSnap.exists()) {
          await signOut(auth).catch(() => undefined);
          throw new Error(
            `No active council staff profile exists for ${cleanEmail}. Public self-registration is disabled—ask your System Administrator to provision your account.`
          );
        }

        const profile = uSnap.data() as UserProfile;
        if (profile.status === 'inactive') {
          await signOut(auth);
          throw new Error(
            'Your account has been deactivated. Please contact your System Administrator.'
          );
        }

        await hydrateProfileAndRole(profile);

        if (normalizeRoleId(profile.role) === 'administrator') {
          void ensureDefaultRolesAndLookups().catch(() => undefined);
        }

        void updateDoc(uRef, {
          lastLoginAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch(() => undefined);

        void recordAuditLog({
          action: 'USER_LOGIN',
          module: 'auth',
          targetId: cred.user.uid,
          targetLabel: profile.fullName,
          details: `${profile.fullName} signed in successfully.`,
          actorUid: cred.user.uid,
          actorName: profile.fullName,
          actorRole: normalizeRoleId(profile.role),
        }).catch(() => undefined);
      } catch (err: unknown) {
        const code = (err as { code?: string })?.code || '';
        if (
          code === 'auth/wrong-password' ||
          code === 'auth/invalid-credential' ||
          code === 'auth/user-not-found'
        ) {
          const updated = recordFailedAttempt(cleanEmail);
          const remaining = MAX_FAILED_ATTEMPTS - updated.count;
          if (remaining <= 0) {
            throw new Error(
              'Too many failed sign-in attempts. This account is locked for 15 minutes.'
            );
          }
          throw new Error(
            `Incorrect email or password. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining before a 15-minute lockout.`
          );
        }
        if (code === 'auth/operation-not-allowed' || code === 'auth/configuration-not-found') {
          throw new Error('AUTH_EMAIL_PASSWORD_DISABLED');
        }
        if (code === 'auth/too-many-requests') {
          throw new Error(
            'Sign-in temporarily throttled by security policy. Please wait a few minutes and try again.'
          );
        }
        if (err instanceof Error) throw err;
        throw new Error('Unable to sign in. Please verify your credentials and connection.');
      } finally {
        authFlowBusyRef.current = false;
      }
    },
    [hydrateProfileAndRole, syncClaimedAdminProfileIfMissing]
  );

  const sendPasswordReset = useCallback(async (email: string) => {
    const clean = email.trim().toLowerCase();
    try {
      await sendPasswordResetEmail(auth, clean);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/invalid-email') {
        throw new Error('Please enter a valid email address.');
      }
      if (code === 'auth/operation-not-allowed') {
        throw new Error('AUTH_EMAIL_PASSWORD_DISABLED');
      }
      if (err instanceof Error) throw err;
      throw new Error('Unable to send password reset email.');
    }
  }, []);

  const changePassword = useCallback(
    async (currentPassword: string, newPassword: string) => {
      const user = auth.currentUser;
      if (!user || !user.email) {
        throw new Error('No authenticated email session is active.');
      }
      const hasPasswordProvider = user.providerData.some((p) => p.providerId === 'password');
      if (!hasPasswordProvider) {
        throw new Error(
          'Your account signs in via Google SSO. Manage your password in your Google Account settings.'
        );
      }
      try {
        const credential = EmailAuthProvider.credential(user.email, currentPassword);
        await reauthenticateWithCredential(user, credential);
        await updatePassword(user, newPassword);
      } catch (err: unknown) {
        const code = (err as { code?: string })?.code || '';
        if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
          throw new Error('Current password is incorrect.');
        }
        if (code === 'auth/weak-password') {
          throw new Error('New password must be at least 6 characters long.');
        }
        if (err instanceof Error) throw err;
        throw new Error('Unable to update password right now.');
      }
    },
    []
  );

  const signInWithGoogle = useCallback(async () => {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    authFlowBusyRef.current = true;
    try {
      const cred = await signInWithPopup(auth, provider);
      const user = cred.user;
      setAuthNotice(null);
      setProfileError(null);

      const tokenRes = await user.getIdTokenResult(true);
      const claims = (tokenRes.claims ?? {}) as Record<string, unknown>;
      setTokenClaims(claims);

      if (claims.status === 'inactive') {
        await signOut(auth);
        throw new Error(
          'Your account has been deactivated. Please contact your System Administrator.'
        );
      }

      const userRef = doc(db, 'users', user.uid);
      let userSnap = await getDoc(userRef);

      if (!userSnap.exists() && claims.role === 'administrator') {
        await syncClaimedAdminProfileIfMissing(user, claims);
        userSnap = await getDoc(userRef);
      }

      if (userSnap.exists()) {
        const profile = userSnap.data() as UserProfile;
        if (profile.status === 'inactive') {
          await signOut(auth);
          throw new Error(
            'Your account has been deactivated. Please contact your System Administrator.'
          );
        }
        await hydrateProfileAndRole(profile);

        void updateDoc(userRef, {
          lastLoginAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch(() => undefined);

        if (normalizeRoleId(profile.role) === 'administrator') {
          void ensureDefaultRolesAndLookups().catch(() => undefined);
        }

        void recordAuditLog({
          action: 'USER_LOGIN',
          module: 'auth',
          targetId: user.uid,
          targetLabel: profile.fullName,
          details: `${profile.fullName} signed in via Google.`,
          actorUid: user.uid,
          actorName: profile.fullName,
          actorRole: normalizeRoleId(profile.role),
        }).catch(() => undefined);
        return;
      }

      await signOut(auth);
      throw new Error(
        `No active council staff account is registered for ${user.email}. Public registration is disabled—please contact your System Administrator.`
      );
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        throw new Error('Google sign-in popup was closed before completing.');
      }
      if (code === 'auth/popup-blocked') {
        throw new Error(
          'Your browser blocked the Google sign-in popup. Please allow popups for this site and try again.'
        );
      }
      if (code === 'auth/operation-not-allowed' || code === 'auth/configuration-not-found') {
        throw new Error('Google Sign-In is not enabled in your Firebase Authentication providers.');
      }
      if (err instanceof Error) throw err;
      throw new Error('Unable to sign in with Google.');
    } finally {
      authFlowBusyRef.current = false;
    }
  }, [hydrateProfileAndRole, syncClaimedAdminProfileIfMissing]);

  const retryProfileLoad = useCallback(async () => {
    const user = auth.currentUser;
    if (!user) return;
    setProfileError(null);
    const tokenRes = await user.getIdTokenResult(true);
    const claims = (tokenRes.claims ?? {}) as Record<string, unknown>;
    setTokenClaims(claims);

    const uSnap = await getDoc(doc(db, 'users', user.uid));
    if (uSnap.exists()) {
      const profile = uSnap.data() as UserProfile;
      if (profile.status === 'active') {
        await hydrateProfileAndRole(profile);
        return;
      }
      setProfileError('Your account status is currently inactive.');
      return;
    }
    if (claims.role === 'administrator') {
      await syncClaimedAdminProfileIfMissing(user, claims);
      return;
    }
    setProfileError(
      `No council staff profile exists in Firestore for ${user.email || user.uid}. Contact your System Administrator.`
    );
  }, [hydrateProfileAndRole, syncClaimedAdminProfileIfMissing]);

  const hasPermission = useCallback(
    (module: ModuleKey, action: string): boolean => {
      if (!userProfile || userProfile.status !== 'active') return false;
      const resolvedRoleId = normalizeRoleId(userProfile.role);
      if (resolvedRoleId === 'administrator') return true;
      const roleObj =
        roleDefinition ?? DEFAULT_ROLES.find((r) => r.id === resolvedRoleId);
      if (!roleObj) return false;
      const modPerms = roleObj.permissions?.[module] as Record<string, boolean> | undefined;
      return Boolean(modPerms?.[action]);
    },
    [userProfile, roleDefinition]
  );

  const clearAuthNotice = useCallback(() => setAuthNotice(null), []);

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        userProfile,
        roleDefinition,
        tokenClaims,
        appConfig,
        authLoading,
        configLoading,
        authNotice,
        profileError,
        clearAuthNotice,
        retryProfileLoad,
        inactivitySecondsLeft,
        staySignedIn,
        signIn,
        signInWithGoogle,
        sendPasswordReset,
        changePassword,
        logout,
        getLockoutRemainingMs,
        hasPermission,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
