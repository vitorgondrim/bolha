import { 
  useState, 
  useCallback, 
  useMemo, 
  useEffect, 
  useRef
} from 'react';
import api from '../services/api';
import io from 'socket.io-client';
import AuthContext from './AuthContextValue';

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    try {
      const storedUser = localStorage.getItem('@Bolha:user');
      return storedUser ? JSON.parse(storedUser) : null;
    } catch {
      // localStorage corrompido — limpa e inicia sem usuário
      localStorage.removeItem('@Bolha:user');
      return null;
    }
  });

  const [socket, setSocket] = useState(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  // Usar ref + callback para newNotification evita re-renders desnecessários
  // em todos os consumers do AuthContext
  const newNotificationRef = useRef(null);
  const onNotificationCallbacksRef = useRef([]);

    const socketRef = useRef(null);
  const isInitializing = useRef(true);
  // Mantém referência estável para os handlers, permitindo cleanup explícito com socket.off
  const handlersRef = useRef({
    onConnect: null,
    onNewNotification: null,
    onDisconnect: null,
  });

    // Helper para padronizar o objeto usuário
  // SEGURANÇA: email NÃO é armazenado no localStorage para evitar exposição
  // em caso de ataque XSS. O email só é trafegado via cookies httpOnly.
  const formatUser = (fullUser) => {
    const userId = fullUser._id ?? fullUser.id;
    return {
      id: userId,
      _id: userId,
      username: fullUser.username,
      displayName: fullUser.displayName || '',
      featuredBadges: fullUser.featuredBadges ?? null,
      canChangeUsername: fullUser.canChangeUsername === true,
      role: fullUser.role,
      // email removido do localStorage por segurança
      avatarUrl: fullUser.avatarUrl,
      coverUrl: fullUser.coverUrl,
      bio: fullUser.bio,
      commonThemes: fullUser.commonThemes || [],
      verificationTypes: fullUser.verificationTypes || [],
      dailySoprosUsed: fullUser.dailySoprosUsed || 0,
      bubblesCreated: fullUser.totalBubblesCreated || 0,
      leaksCount: fullUser.timesLeaked || 0,
      soprosGiven: fullUser.totalSoprosGiven || 0,
      followerCount: fullUser.followerCount || 0,
      followingCount: fullUser.followingCount || 0,
      createdAt: fullUser.createdAt,
    };
  };

  const fetchProfile = useCallback(async () => {
    try {
      // O interceptor renova o token se ainda houver uma sessao valida.
      const { data } = await api.get('/users/me', { skipAuthRedirect: !localStorage.getItem('@Bolha:user') });
      const updatedUser = formatUser(data.user);
      localStorage.setItem('@Bolha:user', JSON.stringify(updatedUser));
      setUser(updatedUser);
      return updatedUser;
    } catch (err) {
      // Só descarte a sessão em uma resposta explícita de autenticação inválida.
      // Falhas de rede/servidor não devem transformar o estado local em logout.
      if (err.response?.status === 401) {
        setUser(null);
        localStorage.removeItem('@Bolha:user');
      }
      throw err;
    } finally {
      setLoading(false);
      isInitializing.current = false;
    }
  }, []);

  // ============================================================
  // FUNÇÃO: revalidateAuth (para GoogleAuthCallback)
  // ============================================================
  const revalidateAuth = useCallback(async () => {
    try {
      const { data } = await api.get('/users/me');
      const userData = formatUser(data.user);
      localStorage.setItem('@Bolha:user', JSON.stringify(userData));
      setUser(userData);
      return userData;
    } catch (err) {
      if (err.response?.status === 401) {
        setUser(null);
        localStorage.removeItem('@Bolha:user');
      }
      throw err;
    }
  }, []);

  // ============================================================
  // FUNÇÃO: authenticate (para Profile.jsx)
  // ============================================================
  const authenticate = useCallback((userData) => {
    if (!userData) {
      setUser(null);
      localStorage.removeItem('@Bolha:user');
      return;
    }
    const formatted = formatUser(userData);
    localStorage.setItem('@Bolha:user', JSON.stringify(formatted));
    setUser(formatted);
  }, []);

  // ============================================================
  // FUNÇÃO: refreshUnreadCount (para Notifications.jsx)
  // ============================================================
  const refreshUnreadCount = useCallback(async () => {
    try {
      const { data } = await api.get('/notifications/count');
      setUnreadCount(data.count);
      return data.count;
    } catch {
      // Erro silenciado — contagem ficará como 0
      return 0;
    }
  }, []);

  // ============================================================
  // FUNÇÃO: register (para AuthForm.jsx)
  // ============================================================
  const register = useCallback(async (username, email, inviteCode) => {
    try {
      const { data } = await api.post('/auth/register', { username, email, inviteCode });
      return { success: true, requiresEmailConfirmation: true, message: data.message,
        expiresInMs: data.expiresInMs, resendInMs: data.resendInMs };
    } catch (err) {
      return {
        success: false,
        message: err.response?.data?.message || err.response?.data?.errors?.[0]?.message || 'Registro falhou'
      };
    }
  }, []);

  const confirmRegistration = useCallback(async (email, code, password, inviteCode) => {
    try {
      const { data } = await api.post('/auth/confirm-email', { email, code, password, inviteCode });
      const userData = formatUser(data.user);
      localStorage.setItem('@Bolha:user', JSON.stringify(userData));
      setUser(userData);
      await refreshUnreadCount();
      return { success: true };
    } catch (err) {
      return { success: false, message: err.response?.data?.message || err.response?.data?.errors?.[0]?.message || 'Não foi possível confirmar o código.' };
    }
  }, [refreshUnreadCount]);

  // ============================================================
  // FUNÇÃO: login
  // ============================================================
  const login = useCallback(async (email, password) => {
    try {
      const { data } = await api.post('/auth/login', { email, password });
      const userData = formatUser(data.user);
      localStorage.setItem('@Bolha:user', JSON.stringify(userData));
      setUser(userData);
      await refreshUnreadCount();
      return { success: true };
    } catch (err) {
      return { 
        success: false, 
        message: err.response?.data?.message || 'Login falhou',
        credentialRejected: err.response?.status === 401,
        connectionError: !err.response,
      };
    }
  }, [refreshUnreadCount]);

  // ============================================================
  // FUNÇÃO: logout
  // ============================================================
  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout');
    } finally {
            localStorage.removeItem('@Bolha:user');
      setUser(null);
      setUnreadCount(0);
      if (socketRef.current) {
        const socket = socketRef.current;
        // Cleanup explícito: remove listeners registrados antes de desconectar
        socket.off('connect', handlersRef.current.onConnect);
        socket.off('new_notification', handlersRef.current.onNewNotification);
        socket.off('disconnect', handlersRef.current.onDisconnect);
        // Reseta referências dos handlers
        handlersRef.current = { onConnect: null, onNewNotification: null, onDisconnect: null };
        socket.disconnect();
        socketRef.current = null;
      }
    }
  }, []);

  // ============================================================
  // REFRESH USER (sinônimo de fetchProfile)
  // ============================================================
  const refreshUser = useCallback(async () => {
    return fetchProfile();
  }, [fetchProfile]);

  // Inicialização única
  useEffect(() => {
    fetchProfile().catch(() => {
      // Uma sessão ausente/inválida já limpa o estado no fetchProfile.
    });
  }, [fetchProfile]);

  useEffect(() => {
    const expireSession = () => {
      setUser(null);
      setUnreadCount(0);
      localStorage.removeItem('@Bolha:user');
    };
    window.addEventListener('bolha:session-expired', expireSession);
    return () => window.removeEventListener('bolha:session-expired', expireSession);
  }, []);

  // Buscar contagem inicial de notificações quando usuário logar
  useEffect(() => {
    if (user) {
      refreshUnreadCount();
    }
  }, [user, refreshUnreadCount]);

    // Gerenciamento de Socket com Lifecycle Management rigoroso
  useEffect(() => {
    if (!user) {
      if (socketRef.current) {
        const socket = socketRef.current;
        // Cleanup completo: remove listeners específicos antes de desconectar
        socket.off('connect', handlersRef.current.onConnect);
        socket.off('new_notification', handlersRef.current.onNewNotification);
        socket.off('disconnect', handlersRef.current.onDisconnect);
        // Reseta referências dos handlers
        handlersRef.current = { onConnect: null, onNewNotification: null, onDisconnect: null };
        socket.disconnect();
        socketRef.current = null;
      }
      setSocket(null);
      return;
    }

    if (!socketRef.current) {
      const API_URL = import.meta.env.VITE_API_BASE_URL?.replace('/api', '') || 'http://localhost:5000';
      const newSocket = io(API_URL, {
        withCredentials: true,
        reconnectionAttempts: 5,
        reconnectionDelay: 1000,
      });

      // ─── HANDLERS NOMEADOS (referências estáveis para cleanup explícito) ──────
      const handleConnect = () => {
        // A sala privada é derivada pelo backend a partir do JWT do handshake.
        // Não envia userId arbitrário: evita inscrição em canais de outros usuários.
        newSocket.emit('join_user_canvas');
      };

      const handleNewNotification = (notification) => {
        newNotificationRef.current = notification;
        setUnreadCount((prev) => prev + 1);
        // Notifica callbacks registrados (ex: Notifications page)
        onNotificationCallbacksRef.current.forEach((cb) => {
          try { cb(notification); } catch { /* ignore */ }
        });
      };

      const handleDisconnect = () => {
        // Socket desconectado — sem lógica adicional para evitar leaks
      };

      // Armazena referências dos handlers para cleanup com socket.off()
      handlersRef.current = {
        onConnect: handleConnect,
        onNewNotification: handleNewNotification,
        onDisconnect: handleDisconnect,
      };

            // ─── REGISTRO COM NAMESPACE NOS EVENTOS ──────────────────────────────
      // Uso de namespace 'auth:' para isolar eventos de autenticação
      newSocket.on('connect', handleConnect);
      // Evento 'new_notification' — emitido pelo backend (sem namespace)
      // O prefixo 'auth:' no nome do handler é apenas para organização interna
      newSocket.on('new_notification', handleNewNotification);
      newSocket.on('disconnect', handleDisconnect);

      socketRef.current = newSocket;
      setSocket(newSocket);
    }

    return () => {
      if (socketRef.current) {
        const socket = socketRef.current;
        // Cleanup rigoroso: remove listeners explícitos pelo handler (socket.off(event, handler))
        // Isso garante que NENHUM listener vaze, mesmo que o componente seja remontado
        socket.off('connect', handlersRef.current.onConnect);
        socket.off('new_notification', handlersRef.current.onNewNotification);
        socket.off('disconnect', handlersRef.current.onDisconnect);
        // Reseta referências dos handlers
        handlersRef.current = { onConnect: null, onNewNotification: null, onDisconnect: null };
        socket.disconnect();
        socketRef.current = null;
        setSocket(null);
      }
    };
  }, [user]);

  /**
   * Registra callback para receber notificações em tempo real.
   * Retorna função de cleanup para remover o callback.
   * Uso: useEffect(() => onNewNotification(handler), []) — NÃO re-renderiza o componente.
   */
  const subscribeToNotifications = useCallback((callback) => {
    onNotificationCallbacksRef.current.push(callback);
    return () => {
      onNotificationCallbacksRef.current = onNotificationCallbacksRef.current.filter((cb) => cb !== callback);
    };
  }, []);

  const value = useMemo(() => ({
    user,
    loading,
    signed: !!user,
    login,
    register,
    confirmRegistration,
    logout,
    refreshUser,
    revalidateAuth,
    authenticate,
    fetchProfile,
    refreshUnreadCount,
    socket,
    unreadCount,
    subscribeToNotifications,
  }), [user, loading, login, register, confirmRegistration, logout, refreshUser, revalidateAuth, authenticate, fetchProfile, refreshUnreadCount, socket, unreadCount, subscribeToNotifications]);

  return (
    <AuthContext.Provider value={value}>
      {!loading && children}
    </AuthContext.Provider>
  );
}
