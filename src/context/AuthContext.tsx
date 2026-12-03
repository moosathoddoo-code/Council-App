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
  createUserWithEmailAndPassword,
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
  updateDoc,
} from 'firebase/firestore';
import { auth, db } from '@/src/firebase/client';
import {
  bootstrapFirstAdmin,
  ensureDefaultRolesAndLookups,
  recordAuditLog,
  recoverOwnerAdminWithoutBootstrap,
} from '@/src/firebase/seedService';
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
  signInWithGoogle: (councilName?: string) => Promise<void>;
  setupFirstAdmin: (params: {
    email: string;
    password: string;
    fullName: string;
    councilName: string;
    councilSubtitle?: string;
    currencySymbol?: string;
  }) => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  logout: (reason?: string) => Promise<void>;
  getLockoutRemainingMs: (email: string) => number;
  hasPermission: (module: ModuleKey, action: string) => boolean;
}

const DEFAULT_CONFIG: AppPublicConfig = {
  initialized: false,
  councilName: 'Municipal Local Council',
  councilSubtitle: 'Stock & Inventory Management Office',
  currencySymbol: '$',
  currencyPosition: 'before',
  highValueThreshold: 500,
  lowStockAlertDays: 30,
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [roleDefinition, setRoleDefinition] = useState<RoleDefinition | null>(null);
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
  const selfHealInFlightRef = useRef<string | null>(null);

  // Listen to public appConfig (non-PII branding & initialized state)
  useEffect(() => {
    const ref = doc(db, 'appConfig', 'public');
    const unsub = onSnapshot(
      ref,
      (snap) => {
        if (snap.exists()) {
          setAppConfig(snap.data() as AppPublicConfig);
        } else {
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

  const logout = useCallback(async (reason?: string) => {
    setInactivitySecondsLeft(null);
    warningShownRef.current = false;
    setProfileError(null);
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

  const selfHealOwnerAdmin = useCallback(
    async (user: User, councilName?: string): Promise<UserProfile | null> => {
      if (selfHealInFlightRef.current === user.uid) return null;
      selfHealInFlightRef.current = user.uid;
      try {
        const pubSnap = await getDoc(doc(db, 'appConfig', 'public'));
        const userRef = doc(db, 'users', user.uid);
        let userSnap = await getDoc(userRef);

        const isInitialized =
          pubSnap.exists() && Boolean((pubSnap.data() as AppPublicConfig).initialized);

        if (!isInitialized) {
          try {
            await bootstrapFirstAdmin({
              uid: user.uid,
              email: user.email || 'admin@council.local',
              fullName:
                user.displayName || user.email?.split('@')[0] || 'System Administrator',
              councilName: councilName?.trim() || 'North Harbor Local Council',
            });
          } catch (bootErr) {
            if (user.emailVerified && user.email === 'moosa.thoddoo@gmail.com') {
              await recoverOwnerAdminWithoutBootstrap({
                uid: user.uid,
                email: user.email,
                fullName: user.displayName || 'System Administrator',
                councilName: councilName?.trim() || 'North Harbor Local Council',
                ensurePublicConfig: true,
              });
            } else {
              throw bootErr;
            }
          }
        } else if (
          !userSnap.exists() &&
          user.emailVerified &&
          user.email === 'moosa.thoddoo@gmail.com'
        ) {
          await recoverOwnerAdminWithoutBootstrap({
            uid: user.uid,
            email: user.email,
            fullName: user.displayName || 'System Administrator',
            councilName: councilName?.trim() || 'North Harbor Local Council',
            ensurePublicConfig: false,
          });
        }

        userSnap = await getDoc(userRef);
        if (userSnap.exists()) {
          const profile = userSnap.data() as UserProfile;
          if (profile.status === 'active') {
            await hydrateProfileAndRole(profile);
            return profile;
          }
        }
        return null;
      } catch (err) {
        console.error('Admin profile self-heal failed:', err);
        const msg = err instanceof Error ? err.message : String(err);
        setProfileError(
          `Signed in as ${user.email || user.uid}, but workspace initialization could not complete: ${msg}`
        );
        return null;
      } finally {
        selfHealInFlightRef.current = null;
      }
    },
    [hydrateProfileAndRole]
  );

  // Auth state listener + live user profile + live role permissions
  useEffect(() => {
    let unsubProfile: (() => void) | null = null;
    let unsubRole: (() => void) | null = null;

    const unsubAuth = onAuthStateChanged(auth, (user) => {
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
      const userRef = doc(db, 'users', user.uid);
      unsubProfile = onSnapshot(
        userRef,
        async (snap) => {
          if (!snap.exists()) {
            if (!authFlowBusyRef.current) {
              try {
                const pubSnap = await getDoc(doc(db, 'appConfig', 'public'));
                const isInitialized =
                  pubSnap.exists() && Boolean((pubSnap.data() as AppPublicConfig).initialized);

                if (
                  !isInitialized ||
                  (user.emailVerified && user.email === 'moosa.thoddoo@gmail.com')
                ) {
                  const healed = await selfHealOwnerAdmin(user);
                  if (healed) return;
                } else if (user.email === 'moosa.thoddoo@gmail.com' && !user.emailVerified) {
                  setProfileError(
                    `Signed in as ${user.email}, but this email/password sign-in has no staff profile yet because the workspace was initialized separately. Click "Sign In with Google" to enter the Administrator workspace.`
                  );
                } else {
                  setProfileError(
                    `Signed in as ${user.email || user.uid}, but no active council staff profile exists in the database for this account.`
                  );
                }
              } catch (checkErr) {
                const msg = checkErr instanceof Error ? checkErr.message : String(checkErr);
                setProfileError(`Unable to verify staff profile: ${msg}`);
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
  }, [selfHealOwnerAdmin]);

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
      // If warning modal isn't open, reset timer passively on user input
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

        const uRef = doc(db, 'users', cred.user.uid);
        let uSnap = await getDoc(uRef);

        if (!uSnap.exists()) {
          const pubSnap = await getDoc(doc(db, 'appConfig', 'public'));
          const isInitialized =
            pubSnap.exists() && Boolean((pubSnap.data() as AppPublicConfig).initialized);

          if (!isInitialized) {
            try {
              await bootstrapFirstAdmin({
                uid: cred.user.uid,
                email: cred.user.email || cleanEmail,
                fullName:
                  cred.user.displayName || cleanEmail.split('@')[0] || 'System Administrator',
                councilName: 'North Harbor Local Council',
              });
            } catch (bootErr) {
              if (
                cred.user.emailVerified &&
                cred.user.email === 'moosa.thoddoo@gmail.com'
              ) {
                await recoverOwnerAdminWithoutBootstrap({
                  uid: cred.user.uid,
                  email: cred.user.email,
                  fullName: cred.user.displayName || 'System Administrator',
                  councilName: 'North Harbor Local Council',
                  ensurePublicConfig: true,
                });
              } else {
                await signOut(auth).catch(() => undefined);
                const errMsg = bootErr instanceof Error ? bootErr.message : String(bootErr);
                throw new Error(
                  `Your password matched, but initial workspace setup could not complete (${errMsg}). If this workspace was already created with Google, click "Sign In with Google" instead.`
                );
              }
            }
            uSnap = await getDoc(uRef);
          } else if (
            cred.user.emailVerified &&
            cred.user.email === 'moosa.thoddoo@gmail.com'
          ) {
            await recoverOwnerAdminWithoutBootstrap({
              uid: cred.user.uid,
              email: cred.user.email,
              fullName: cred.user.displayName || 'System Administrator',
              councilName: 'North Harbor Local Council',
              ensurePublicConfig: false,
            });
            uSnap = await getDoc(uRef);
          } else {
            await signOut(auth).catch(() => undefined);
            if (cleanEmail === 'moosa.thoddoo@gmail.com') {
              throw new Error(
                'Your password matched, but this council workspace was initialized under another sign-in session. Please click "Sign In with Google" below to enter your Administrator workspace.'
              );
            }
            throw new Error(
              `Your email and password matched, but no council staff profile exists in the database for ${cleanEmail}. Ask your System Administrator to add your account in User Management.`
            );
          }
        }

        if (!uSnap.exists()) {
          await signOut(auth).catch(() => undefined);
          throw new Error(
            'Signed in to authentication, but your staff profile document could not be loaded. Please try again or use Google Sign-In.'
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

        if (profile.role === 'administrator') {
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
          actorRole: profile.role,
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
    [hydrateProfileAndRole]
  );

  const setupFirstAdmin = useCallback(
    async (params: {
      email: string;
      password: string;
      fullName: string;
      councilName: string;
      councilSubtitle?: string;
      currencySymbol?: string;
    }) => {
      authFlowBusyRef.current = true;
      try {
        const cred = await createUserWithEmailAndPassword(
          auth,
          params.email.trim().toLowerCase(),
          params.password
        );
        await bootstrapFirstAdmin({
          uid: cred.user.uid,
          email: params.email,
          fullName: params.fullName,
          councilName: params.councilName,
          councilSubtitle: params.councilSubtitle,
          currencySymbol: params.currencySymbol,
        });
        const uSnap = await getDoc(doc(db, 'users', cred.user.uid));
        if (uSnap.exists()) {
          await hydrateProfileAndRole(uSnap.data() as UserProfile);
        }
      } catch (err: unknown) {
        const code = (err as { code?: string })?.code || '';
        if (code === 'auth/operation-not-allowed' || code === 'auth/configuration-not-found') {
          throw new Error('AUTH_EMAIL_PASSWORD_DISABLED');
        }
        if (code === 'auth/email-already-in-use') {
          throw new Error('This email address is already registered. Please sign in instead.');
        }
        if (code === 'auth/weak-password') {
          throw new Error('Password must be at least 6 characters long.');
        }
        if (err instanceof Error) throw err;
        throw new Error('Failed to create the initial Administrator account.');
      } finally {
        authFlowBusyRef.current = false;
      }
    },
    [hydrateProfileAndRole]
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

  const signInWithGoogle = useCallback(
    async (councilName?: string) => {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      authFlowBusyRef.current = true;
      try {
        const cred = await signInWithPopup(auth, provider);
        const user = cred.user;
        setAuthNotice(null);
        setProfileError(null);

        const pubSnap = await getDoc(doc(db, 'appConfig', 'public'));
        const userRef = doc(db, 'users', user.uid);
        let userSnap = await getDoc(userRef);

        if (!pubSnap.exists() || !(pubSnap.data() as AppPublicConfig).initialized) {
          try {
            await bootstrapFirstAdmin({
              uid: user.uid,
              email: user.email || 'admin@council.local',
              fullName: user.displayName || 'System Administrator',
              councilName: councilName?.trim() || 'North Harbor Local Council',
            });
          } catch (bootErr) {
            if (user.emailVerified && user.email === 'moosa.thoddoo@gmail.com') {
              await recoverOwnerAdminWithoutBootstrap({
                uid: user.uid,
                email: user.email,
                fullName: user.displayName || 'System Administrator',
                councilName: councilName?.trim() || 'North Harbor Local Council',
                ensurePublicConfig: true,
              });
            } else {
              throw bootErr;
            }
          }
          userSnap = await getDoc(userRef);
          if (userSnap.exists()) {
            await hydrateProfileAndRole(userSnap.data() as UserProfile);
          }
          return;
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

          if (profile.role === 'administrator') {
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
            actorRole: profile.role,
          }).catch(() => undefined);
          return;
        }

        // If bootstrapped project owner email signs in via Google for the first time
        if (user.emailVerified && user.email === 'moosa.thoddoo@gmail.com') {
          await recoverOwnerAdminWithoutBootstrap({
            uid: user.uid,
            email: user.email,
            fullName: user.displayName || 'System Administrator',
            councilName: councilName?.trim() || 'North Harbor Local Council',
            ensurePublicConfig: false,
          });
          userSnap = await getDoc(userRef);
          if (userSnap.exists()) {
            await hydrateProfileAndRole(userSnap.data() as UserProfile);
          }
          return;
        }

        await signOut(auth);
        throw new Error(
          `No council staff account is registered for ${user.email}. Public registration is disabled—please contact your System Administrator.`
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
        if (err instanceof Error) {
          try {
            const parsed = JSON.parse(err.message) as { error?: string };
            if (parsed?.error) {
              throw new Error(`Sign-in setup could not complete: ${parsed.error}`);
            }
          } catch (parseErr) {
            if (parseErr instanceof Error && parseErr.message.startsWith('Sign-in setup')) {
              throw parseErr;
            }
          }
          throw err;
        }
        throw new Error('Unable to sign in with Google.');
      } finally {
        authFlowBusyRef.current = false;
      }
    },
    [hydrateProfileAndRole]
  );

  const retryProfileLoad = useCallback(async () => {
    const user = auth.currentUser;
    if (!user) return;
    setProfileError(null);
    const uSnap = await getDoc(doc(db, 'users', user.uid));
    if (uSnap.exists()) {
      const profile = uSnap.data() as UserProfile;
      if (profile.status === 'active') {
        await hydrateProfileAndRole(profile);
        return;
      }
    }
    await selfHealOwnerAdmin(user);
  }, [hydrateProfileAndRole, selfHealOwnerAdmin]);

  const hasPermission = useCallback(
    (module: ModuleKey, action: string): boolean => {
      if (!userProfile) return false;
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
        setupFirstAdmin,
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
