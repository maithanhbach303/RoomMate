import { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { getToken } from '../lib/api';

function resolveSocketUrl() {
  const explicit = import.meta.env.VITE_SOCKET_URL?.trim();
  if (explicit) return explicit.replace(/\/$/, '');

  const apiUrl = import.meta.env.VITE_API_URL?.trim();
  if (apiUrl && /^https?:\/\//i.test(apiUrl)) {
    return apiUrl.replace(/\/api\/?$/, '');
  }

  // Same origin (uses Vite /socket.io ws proxy in dev and reverse proxy in prod)
  return undefined;
}

/**
 * Maintains a single Socket.IO connection per authenticated user session.
 * Status values: 'disconnected' | 'connecting' | 'connected' | 'reconnecting' | 'error'
 */
export function useSocket(user) {
  const socketRef = useRef(null);
  const [socket, setSocket] = useState(null);
  const [status, setStatus] = useState('disconnected');
  const [reconnectCount, setReconnectCount] = useState(0);

  useEffect(() => {
    const token = getToken();
    if (!user?.id || !token) {
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
      }
      setSocket(null);
      setStatus('disconnected');
      return undefined;
    }

    setStatus('connecting');
    const url = resolveSocketUrl();
    const instance = io(url, {
      auth: { token },
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 10000,
      timeout: 15000
    });

    socketRef.current = instance;
    setSocket(instance);

    const onConnect = () => {
      setStatus('connected');
      if (instance.recovered === false && instance._rmHadConnected) {
        setReconnectCount(c => c + 1);
      }
      instance._rmHadConnected = true;
    };

    const onDisconnect = reason => {
      if (reason === 'io client disconnect') {
        setStatus('disconnected');
      } else {
        setStatus('reconnecting');
      }
    };

    const onReconnectAttempt = () => setStatus('reconnecting');
    const onReconnect = () => {
      setStatus('connected');
      setReconnectCount(c => c + 1);
    };
    const onConnectError = () => {
      setStatus(prev => (prev === 'connected' ? 'reconnecting' : 'error'));
    };

    instance.on('connect', onConnect);
    instance.on('disconnect', onDisconnect);
    instance.io.on('reconnect_attempt', onReconnectAttempt);
    instance.io.on('reconnect', onReconnect);
    instance.on('connect_error', onConnectError);

    return () => {
      instance.off('connect', onConnect);
      instance.off('disconnect', onDisconnect);
      instance.io.off('reconnect_attempt', onReconnectAttempt);
      instance.io.off('reconnect', onReconnect);
      instance.off('connect_error', onConnectError);
      instance.disconnect();
      socketRef.current = null;
      setSocket(null);
      setStatus('disconnected');
    };
  }, [user?.id]);

  return {
    socket,
    status,
    connected: status === 'connected',
    reconnectCount
  };
}
