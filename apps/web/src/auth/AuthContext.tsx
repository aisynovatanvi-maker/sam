import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { getCurrentUser, login as apiLogin, logout as apiLogout, fetchCsrfToken, ApiError, type AuthUser } from "../services/api.js";

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  error: string | null;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  hasPermission: (permission: string) => boolean;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

let initialUserPromise: Promise<AuthUser | null> | null = null;

function getInitialUser(): Promise<AuthUser | null> {
  if (!initialUserPromise) {
    const promise = getCurrentUser();
    initialUserPromise = promise;
    void promise.finally(() => {
      Promise.resolve().then(() => {
        if (initialUserPromise === promise) {
          initialUserPromise = null;
        }
      });
    });
  }
  return initialUserPromise;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const loginPromiseRef = useRef<Promise<void> | null>(null);

  useEffect(() => {
    let active = true;
    getInitialUser()
      .then((nextUser) => {
        if (active) setUser(nextUser);
      })
      .catch((err: unknown) => {
        if (active) {
          const message = err instanceof Error ? err.message : "Unable to restore session.";
          setError(message.includes("Cannot reach the backend") ? message : null);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => { active = false; };
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    if (loginPromiseRef.current) {
      return loginPromiseRef.current;
    }

    setError(null);
    setLoading(true);
    initialUserPromise = null;

    const promise = (async () => {
      try {
        const nextUser = await apiLogin(email, password);
        setUser(nextUser);
      } catch (err) {
        if (err instanceof ApiError && err.status === 429) {
          const retry = err.retryAfterSeconds;
          setError(retry ? `Too many login attempts. Please try again in ${retry} seconds.` : "Too many login attempts. Please try again later.");
        } else {
          setError(err instanceof Error ? err.message : "Login failed.");
        }
        throw err;
      } finally {
        setLoading(false);
      }
    })();

    loginPromiseRef.current = promise;
    try {
      await promise;
    } finally {
      loginPromiseRef.current = null;
    }
  }, []);

  const logout = useCallback(async () => {
    const csrfToken = await fetchCsrfToken();
    await apiLogout(csrfToken);
    setUser(null);
    initialUserPromise = null;
  }, []);

  const hasPermission = useCallback(
    (permission: string) => Boolean(user?.permissions.includes(permission)),
    [user]
  );

  return (
    <AuthContext.Provider value={{ user, loading, error, login, logout, hasPermission }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within AuthProvider.");
  }
  return context;
}