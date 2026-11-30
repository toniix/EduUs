/* eslint-disable react-refresh/only-export-components */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  getSession,
  signOut as authSignOut,
  signInWithGoogle as authSignInWithGoogle,
  onAuthStateChange,
} from "../services/AuthService";
import {
  checkOrCreateProfile,
  updateLastLogin,
  getCurrentUserProfile,
} from "../services/userService";
import { getCurrentUserRole } from "../services/rolesService";

const AuthContext = createContext({
  profile: null,
  loading: true,
  isAuthenticated: false,
  signOut: async () => {},
  signInWithGoogle: async () => {},
});

export const useAuth = () => useContext(AuthContext);

export const AuthProvider = ({ children }) => {
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState(false);

  // Construye el perfil completo del usuario antes de marcar isAuthenticated=true
  const buildUserProfile = async (currentUser, profileData = null, resolvedRole = null) => {
    try {
      const data = profileData || (await getCurrentUserProfile());

      if (!data) {
        return {
          id: currentUser.id,
          full_name: currentUser?.user_metadata?.full_name || "",
          email: currentUser?.email || "",
          role: resolvedRole || "user",
        };
      }

      return {
        id: currentUser.id,
        full_name:
          data?.full_name || currentUser?.user_metadata?.full_name || "",
        email: data?.email || currentUser?.email || "",
        avatar_url: data?.avatar_url || currentUser?.user_metadata?.avatar_url,
        role: resolvedRole || data?.role || "user",
        last_login: data?.last_login || null,
      };
    } catch (error) {
      console.error("Error cargando perfil:", error);
      return {
        id: currentUser.id,
        full_name: currentUser?.user_metadata?.full_name || "",
        email: currentUser?.email || "",
        role: resolvedRole || "user",
      };
    }
  };

  // Esta useEffect maneja la autenticación y el estado del usuario
  useEffect(() => {
    let isMounted = true;
    let lastAuthState = null;

    // Función para procesar autenticación completa (primera carga)
    const handleInitialAuth = async (session) => {
      const currentUser = session?.user ?? null;
      if (!isMounted) return;

      if (!currentUser?.email_confirmed_at) {
        setProfile(null);
        setIsAuthenticated(false);
        setLoading(false);
        return;
      }

      try {
        // Ejecutar checkOrCreateProfile y updateLastLogin en paralelo
        const [profileResult] = await Promise.allSettled([
          checkOrCreateProfile(currentUser),
          updateLastLogin(currentUser),
        ]);

        // Usar el perfil retornado por checkOrCreateProfile
        const profileData =
          profileResult.status === "fulfilled"
            ? profileResult.value?.profile
            : null;

        // Obtener el rol del usuario y construir el perfil completo antes de autenticar
        const userRole = await getCurrentUserRole(currentUser.id);
        const completeProfile = await buildUserProfile(
          currentUser,
          profileData,
          userRole,
        );

        if (isMounted) {
          setProfile(completeProfile);
          setIsAuthenticated(true);
        }
      } catch (error) {
        console.error("Error en autenticación:", error);
        if (isMounted) {
          setProfile({
            id: currentUser.id,
            full_name: currentUser?.user_metadata?.full_name || "",
            email: currentUser?.email || "",
            role: "user",
          });
          setIsAuthenticated(true);
        }
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    // Función para detectar cambios de autenticación (solo logout/cambios reales)
    const handleAuthStateChange = (session) => {
      const currentUser = session?.user ?? null;

      // Si estaba autenticado y sigue autenticado → NO hacer nada (evita reprocesamiento)
      if (lastAuthState?.user?.id === currentUser?.id && currentUser) {
        console.log("✅ Usuario sigue autenticado, sin cambios innecesarios");
        return;
      }

      // Si hubo cambio real (logout o cambio de usuario)
      if (!currentUser) {
        console.log("🔴 Logout detectado");
        if (isMounted) {
          setProfile(null);
          setIsAuthenticated(false);
          setLoading(false);
        }
      } else if (!lastAuthState?.user && currentUser) {
        // Usuario se acaba de loguear (nuevo inicio de sesión)
        console.log("🟢 Login detectado, procesando autenticación");
        if (isMounted) {
          setLoading(true);
        }
        handleInitialAuth(session);
      }

      lastAuthState = session;
    };

    // 1. Cargar sesión actual (solo una vez al inicio)
    getSession()
      .then((session) => {
        lastAuthState = session;
        handleInitialAuth(session);
      })
      .catch((error) => {
        console.error("Error obteniendo sesión:", error);
        if (isMounted) {
          setLoading(false);
        }
      });

    // 2. Suscribirse a cambios futuros (solo detecta cambios reales)
    const { data: { subscription } = {} } =
      onAuthStateChange(handleAuthStateChange) || {};

    // Limpieza al desmontar
    return () => {
      isMounted = false;
      subscription?.unsubscribe();
    };
  }, []);

  // Función para cerrar sesión
  const signOut = useCallback(async () => {
    await authSignOut();
    setIsAuthenticated(false);
    setProfile(null);
  }, []);

  // Función para iniciar sesión con Google
  const signInWithGoogle = useCallback(async () => {
    return await authSignInWithGoogle();
  }, []);

  const value = useMemo(
    () => ({
      profile,
      loading,
      isAuthenticated,
      signOut,
      signInWithGoogle,
    }),
    [profile, loading, isAuthenticated, signOut, signInWithGoogle],
  );

  return (
    <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
  );
};
