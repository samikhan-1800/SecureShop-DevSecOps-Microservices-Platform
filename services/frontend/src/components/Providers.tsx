'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, ApiError } from '@/lib/api';
import { errorMessage } from '@/lib/format';
import type { User } from '@/lib/types';
import { Lottie } from './Lottie';

interface Toast {
  id: number;
  message: string;
  animation?: 'cart-add' | 'success';
}

interface Shop {
  user: User | null;
  sessionLoaded: boolean;
  setUser(user: User | null): void;
  logout(): Promise<void>;
  cartCount: number;
  cartBump: number;
  refreshCart(): Promise<void>;
  setCartCount(count: number): void;
  addToCart(productId: string, name: string): Promise<boolean>;
  toast(message: string, animation?: Toast['animation']): void;
}

const ShopContext = createContext<Shop | null>(null);

export function useShop(): Shop {
  const ctx = useContext(ShopContext);
  if (!ctx) throw new Error('useShop must be used inside <Providers>');
  return ctx;
}

export function Providers({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [sessionLoaded, setSessionLoaded] = useState(false);
  const [cartCount, setCartCountState] = useState(0);
  const [cartBump, setCartBump] = useState(0);
  const [toastState, setToast] = useState<Toast | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    api
      .me()
      .then(setUser)
      .catch(() => setUser(null))
      .finally(() => setSessionLoaded(true));
  }, []);

  const refreshCart = useCallback(async () => {
    if (!user) {
      setCartCountState(0);
      return;
    }
    try {
      setCartCountState((await api.cart()).itemCount);
    } catch {
      /* cart temporarily unavailable - keep last known count */
    }
  }, [user]);

  useEffect(() => {
    void refreshCart();
  }, [refreshCart]);

  const toast = useCallback((message: string, animation?: Toast['animation']) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ id: Date.now(), message, animation });
    toastTimer.current = setTimeout(() => setToast(null), 2800);
  }, []);

  const setCartCount = useCallback((count: number) => {
    setCartCountState(count);
    setCartBump((b) => b + 1);
  }, []);

  const addToCart = useCallback(
    async (productId: string, name: string) => {
      if (!user) {
        window.location.assign(`/login?next=${encodeURIComponent(window.location.pathname)}`);
        return false;
      }
      try {
        const cart = await api.addToCart(productId);
        setCartCount(cart.itemCount);
        toast(`${name} added to your cart`, 'cart-add');
        return true;
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          window.location.assign(`/login?next=${encodeURIComponent(window.location.pathname)}`);
          return false;
        }
        toast(err instanceof ApiError && err.code !== 'upstream_unavailable' ? errorMessage(err.code) : 'Could not add to cart - please try again');
        return false;
      }
    },
    [user, toast, setCartCount],
  );

  const logout = useCallback(async () => {
    await api.logout().catch(() => undefined);
    setUser(null);
    setCartCountState(0);
    window.location.assign('/');
  }, []);

  const value = useMemo<Shop>(
    () => ({ user, sessionLoaded, setUser, logout, cartCount, cartBump, refreshCart, setCartCount, addToCart, toast }),
    [user, sessionLoaded, logout, cartCount, cartBump, refreshCart, setCartCount, addToCart, toast],
  );

  return (
    <ShopContext.Provider value={value}>
      {children}
      {toastState && (
        <div className="ss-toast" role="status" aria-live="polite" key={toastState.id} data-testid="toast">
          {toastState.animation && <Lottie name={toastState.animation} loop={false} className="ss-toast__anim" />}
          <span>{toastState.message}</span>
        </div>
      )}
    </ShopContext.Provider>
  );
}
