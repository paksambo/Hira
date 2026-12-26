"use client";

import { createContext, useContext } from "react";

export type WalletAuthStatus = "unconfigured" | "loading" | "ready";

export interface PrivySessionState {
  readonly ready: boolean;
  readonly authenticated: boolean;
  readonly getAccessToken: () => Promise<string | null>;
}

export async function noopGetAccessToken(): Promise<string | null> {
  return null;
}

export const DEFAULT_UNCONFIGURED_SESSION: PrivySessionState = {
  ready: true,
  authenticated: false,
  getAccessToken: noopGetAccessToken,
};

export const DEFAULT_LOADING_SESSION: PrivySessionState = {
  ready: false,
  authenticated: false,
  getAccessToken: noopGetAccessToken,
};

export const WalletAuthStatusContext =
  createContext<WalletAuthStatus>("unconfigured");

export const PrivyConfiguredContext = createContext(false);

export const PrivySessionContext = createContext<PrivySessionState>(
  DEFAULT_UNCONFIGURED_SESSION
);

export function useWalletAuthStatus(): WalletAuthStatus {
  return useContext(WalletAuthStatusContext);
}

export function usePrivyConfigured(): boolean {
  return useContext(PrivyConfiguredContext);
}

export function usePrivySession(): PrivySessionState {
  return useContext(PrivySessionContext);
}
