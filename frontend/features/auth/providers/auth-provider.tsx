import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import * as SplashScreen from "expo-splash-screen";
import { translate } from "@/constants/i18n";
import {
  changePassword as changeAccountPassword,
  ApiError,
  login,
  onAuthChange,
  restoreSession,
  deleteAccount as removeAccount,
  linkGoogle as linkGoogleAccount,
  requestPasswordReset as sendResetCode,
  resendEmailCode as resendCode,
  resetPassword as resetAccountPassword,
  setEmail as setAccountEmail,
  signInWithGoogle as googleSignIn,
  signOut as endSession,
  signUp as register,
  unlinkGoogle as unlinkGoogleAccount,
  updateProfile as updateAccountProfile,
  verifyEmail as verifyAccountEmail,
  type AuthUser,
} from "@/lib/api";
import {
  getGoogleIdToken,
  type GoogleTokenResult,
} from "@/features/auth/lib/google-sign-in";
import { formatAppError, logError } from "@/lib/errors";
import { takePushToken } from "@/features/notifications/api/push";
import { setPostAuthRoute } from "@/features/auth/lib/post-auth-route";

// Kept up until the launch intro has drawn the same logo over the app.
void SplashScreen.preventAutoHideAsync();

type AuthResult = {
  error: string | null;
};

/** `cancelled`: the person closed Google's picker; show nothing. */
type GoogleResult = AuthResult & { cancelled?: boolean };

function googleError(
  result: Exclude<GoogleTokenResult, { type: "success" }>,
): GoogleResult {
  if (result.type === "cancelled") return { error: null, cancelled: true };
  if (result.code === "unavailable")
    return { error: translate("googleUnavailable") };
  if (result.code === "play_services")
    return { error: translate("errorPlayServices") };
  return { error: translate("errorGoogleFailed") };
}

async function attempt(
  scope: string,
  run: () => Promise<unknown>,
): Promise<AuthResult> {
  try {
    await run();
    return { error: null };
  } catch (error) {
    logError(scope, error);
    return { error: formatAppError(error) };
  }
}

async function withGoogle(
  scope: string,
  run: (idToken: string) => Promise<unknown>,
): Promise<GoogleResult> {
  const token = await getGoogleIdToken();
  if (token.type !== "success") return googleError(token);
  return attempt(scope, () => run(token.idToken));
}

// The try/catch work lives out here, not in AuthProvider: the React Compiler
// can't compile a component holding try/finally or conditions inside a try.

/** The saved session's user, or null when there is none or it can't be read. */
async function restoredUser(): Promise<AuthUser | null> {
  try {
    return await restoreSession();
  } catch (error) {
    logError("get_session", error);
    return null;
  }
}

async function changePasswordWith(
  currentPassword: string | undefined,
  newPassword: string,
): Promise<GoogleResult> {
  if (currentPassword === newPassword) {
    return { error: translate("errorNewPasswordDifferent") };
  }

  try {
    // A first password has no old one to check: Google confirms instead.
    let googleIdToken: string | undefined;
    if (currentPassword === undefined) {
      const token = await getGoogleIdToken();
      if (token.type !== "success") return googleError(token);
      googleIdToken = token.idToken;
    }
    // A changed password ends every session, and the server removes their
    // notification devices. A first password keeps this session.
    const signedOut = await changeAccountPassword(currentPassword, newPassword, googleIdToken);
    if (signedOut) takePushToken();
    return { error: null };
  } catch (error) {
    logError("change_password", error);
    return { error: formatAppError(error) };
  }
}

async function deleteWithPassword(password: string): Promise<AuthResult> {
  try {
    // The server deletes the account's devices with it.
    await removeAccount({ password });
    takePushToken();
    return { error: null };
  } catch (error) {
    if (
      error instanceof ApiError &&
      error.code === "CURRENT_PASSWORD_WRONG"
    ) {
      return { error: translate("errorDeletePasswordWrong") };
    }
    logError("delete_account", error);
    return { error: formatAppError(error) };
  }
}

type AuthContextValue = {
  user: AuthUser | null;
  isLoading: boolean;
  signIn: (email: string, password: string) => Promise<AuthResult>;
  signUp: (
    name: string,
    username: string,
    password: string,
    email: string,
  ) => Promise<AuthResult>;
  signInWithGoogle: () => Promise<GoogleResult>;
  linkGoogle: () => Promise<GoogleResult>;
  unlinkGoogle: () => Promise<AuthResult>;
  /**
   * `password` confirms replacing an email that is already verified; an
   * account without a password confirms with Google instead.
   */
  setEmail: (email: string, password?: string) => Promise<GoogleResult>;
  resendEmailCode: () => Promise<AuthResult>;
  verifyEmail: (code: string) => Promise<AuthResult>;
  requestPasswordReset: (login: string) => Promise<AuthResult>;
  resetPassword: (
    login: string,
    code: string,
    newPassword: string,
  ) => Promise<AuthResult>;
  updateProfile: (input: {
    name?: string;
    email?: string;
  }) => Promise<AuthResult>;
  /** Omit `currentPassword` to set a first password on a Google-only account. */
  changePassword: (
    currentPassword: string | undefined,
    newPassword: string,
  ) => Promise<GoogleResult>;
  deleteAccount: (password: string) => Promise<AuthResult>;
  deleteAccountWithGoogle: () => Promise<GoogleResult>;
  signOut: () => Promise<AuthResult>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let isMounted = true;
    const unsubscribe = onAuthChange((next) => {
      if (isMounted) setUser(next);
    });

    void restoredUser().then((restored) => {
      if (!isMounted) return;
      setUser(restored);
      // The launch intro (components/ui/LaunchIntro) hides the native splash.
      setIsLoading(false);
    });

    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, []);

  const signIn = useCallback(
    (email: string, password: string) =>
      attempt("sign_in", () => login(email.trim(), password)),
    [],
  );

  const signUp = useCallback(
    (name: string, username: string, password: string, email: string) =>
      attempt("sign_up", () =>
        register(name.trim(), username.trim(), password, email.trim()),
      ),
    [],
  );

  const signInWithGoogle = useCallback(
    () => withGoogle("google_sign_in", (idToken) => googleSignIn(idToken)),
    [],
  );
  const linkGoogle = useCallback(
    () => withGoogle("google_link", (idToken) => linkGoogleAccount(idToken)),
    [],
  );
  const unlinkGoogle = useCallback(
    () => attempt("google_unlink", unlinkGoogleAccount),
    [],
  );
  const setEmail = useCallback(
    async (email: string, password?: string): Promise<GoogleResult> => {
      const replacingVerified = user?.emailVerified === true;
      // No password on the account: Google confirms it is really them.
      if (replacingVerified && !password && user?.hasPassword === false) {
        return withGoogle("set_email", (idToken) =>
          setAccountEmail(email.trim(), { googleIdToken: idToken }),
        );
      }
      return attempt("set_email", () =>
        setAccountEmail(email.trim(), password ? { password } : {}),
      );
    },
    [user?.emailVerified, user?.hasPassword],
  );
  const resendEmailCode = useCallback(
    () => attempt("resend_code", resendCode),
    [],
  );
  const verifyEmail = useCallback(
    (code: string) =>
      attempt("verify_email", () => verifyAccountEmail(code.trim())),
    [],
  );
  const requestPasswordReset = useCallback(
    (login: string) =>
      attempt("forgot_password", () => sendResetCode(login.trim())),
    [],
  );
  const resetPassword = useCallback(
    (login: string, code: string, newPassword: string) =>
      attempt("reset_password", () =>
        resetAccountPassword(login.trim(), code.trim(), newPassword),
      ),
    [],
  );

  const updateProfile = useCallback(
    (input: { name?: string; email?: string }) =>
      attempt("update_profile", () => updateAccountProfile(input)),
    [],
  );

  const changePassword = useCallback(
    (currentPassword: string | undefined, newPassword: string) =>
      changePasswordWith(currentPassword, newPassword),
    [],
  );

  const deleteAccount = useCallback(
    (password: string) => deleteWithPassword(password),
    [],
  );

  const deleteAccountWithGoogle = useCallback(async () => {
    const token = await getGoogleIdToken();
    if (token.type !== "success") return googleError(token);
    return attempt("delete_account", async () => {
      await removeAccount({ googleIdToken: token.idToken });
      takePushToken();
    });
  }, []);

  const signOut = useCallback(
    () =>
      attempt("sign_out", async () => {
        // Signs out on this phone at once; the server is told in the same
        // request to stop this phone's notifications.
        await endSession(takePushToken());
        // A "verify your email next" left over from signing up belongs to that account.
        setPostAuthRoute(null);
      }),
    [],
  );

  const value = useMemo(
    () => ({
      user,
      isLoading,
      signIn,
      signUp,
      signInWithGoogle,
      linkGoogle,
      unlinkGoogle,
      setEmail,
      resendEmailCode,
      verifyEmail,
      requestPasswordReset,
      resetPassword,
      updateProfile,
      changePassword,
      deleteAccount,
      deleteAccountWithGoogle,
      signOut,
    }),
    [
      user,
      isLoading,
      signIn,
      signUp,
      signInWithGoogle,
      linkGoogle,
      unlinkGoogle,
      setEmail,
      resendEmailCode,
      verifyEmail,
      requestPasswordReset,
      resetPassword,
      updateProfile,
      changePassword,
      deleteAccount,
      deleteAccountWithGoogle,
      signOut,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return context;
}
