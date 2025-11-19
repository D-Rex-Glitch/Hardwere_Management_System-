import React, { createContext, useEffect, useState } from "react";

export const AdminCartContext = createContext();

const STORAGE_KEY = "adminCartItems";

export const AdminCartProvider = ({ children }) => {
  const [cartItems, setCartItems] = useState(() => {
    if (typeof window === "undefined") return [];
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (!saved) return [];
      const parsed = JSON.parse(saved);
      if (!Array.isArray(parsed)) return [];
      return parsed.map((item) => {
        const quantity = Number(item?.quantity ?? 1);
        return {
          ...item,
          quantity: Number.isFinite(quantity) && quantity > 0 ? quantity : 1,
        };
      });
    } catch (error) {
      console.error("Failed to restore admin cart", error);
      return [];
    }
  });

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      if (!cartItems || cartItems.length === 0) {
        window.localStorage.removeItem(STORAGE_KEY);
      } else {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(cartItems));
      }
    } catch (error) {
      console.error("Failed to persist admin cart", error);
    }
  }, [cartItems]);

  const addToCart = (item) => {
    const incomingQty = Number(item?.quantity ?? 1);
    const safeQty = Number.isFinite(incomingQty) && incomingQty > 0 ? incomingQty : 1;
    setCartItems((prev) => {
      const existing = prev.find((i) => i.productId === item.productId);
      if (existing) {
        return prev.map((i) =>
          i.productId === item.productId
            ? { ...i, quantity: i.quantity + safeQty }
            : i
        );
      }
      return [
        ...prev,
        {
          ...item,
          quantity: safeQty,
        },
      ];
    });
  };

  const removeFromCart = (productId) => {
    setCartItems((prev) => prev.filter((i) => i.productId !== productId));
  };

  const updateQuantity = (productId, quantity) => {
    const nextQty = Number(quantity);
    setCartItems((prev) =>
      prev.map((i) =>
        i.productId === productId
          ? {
              ...i,
              quantity: Number.isFinite(nextQty) && nextQty > 0 ? nextQty : 1,
              supplierId: i.supplierId,
            }
          : i
      )
    );
  };

  const clearCart = () => setCartItems([]);

  return (
    <AdminCartContext.Provider
      value={{ cartItems, addToCart, removeFromCart, updateQuantity, clearCart }}
    >
      {children}
    </AdminCartContext.Provider>
  );
};
