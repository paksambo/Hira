"use client";

import { createContext, useContext } from "react";

export const PrivyConfiguredContext = createContext(false);

export function usePrivyConfigured(): boolean {
  return useContext(PrivyConfiguredContext);
}
