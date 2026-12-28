"use client";

import Link from "next/link";
import {
  ArrowDownToLine,
  CreditCard,
  ExternalLink,
  KeyRound,
  Loader2,
  ShieldAlert,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import {
  getChainConfig,
  getExplorerAddressUrl,
  type SupportedChainId,
} from "@/config/chains";

export interface SettingsWalletTabProps {
  readonly active: boolean;
  readonly isEmbeddedWallet: boolean;
  readonly activeWalletAddress: string;
  readonly explorerChainId: SupportedChainId;
  readonly toppingUp: boolean;
  readonly exportingKey: boolean;
  readonly walletActionError: string | null;
  readonly clearWalletActionError: () => void;
  readonly openDeposit: (chainId?: SupportedChainId) => void;
  readonly openTopUp: (chainId?: SupportedChainId) => Promise<void>;
  readonly exportPrivateKey: () => Promise<void>;
}

export function SettingsWalletTab({
  active,
  isEmbeddedWallet,
  activeWalletAddress,
  explorerChainId,
  toppingUp,
  exportingKey,
  walletActionError,
  clearWalletActionError,
  openDeposit,
  openTopUp,
  exportPrivateKey,
}: SettingsWalletTabProps) {
  const explorerChain = getChainConfig(explorerChainId);

  return (
    <div
      role="tabpanel"
      id="panel-wallet"
      aria-labelledby="tab-wallet"
      hidden={!active}
    >
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <section className="hira-card flex flex-col justify-between rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5 sm:p-6 xl:col-span-6">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-lg font-semibold text-[var(--hira-ink)]">
                Hira Wallet
              </h2>
              <span className="inline-flex items-center rounded-[var(--hira-radius-pill)] border border-[var(--hira-accent-border)] bg-[var(--hira-accent-soft)] px-2.5 py-0.5 text-xs font-medium text-[var(--hira-status-paid-fg)]">
                {isEmbeddedWallet ? "Built-in wallet" : "External wallet"}
              </span>
            </div>

            <p className="mt-1.5 text-sm text-[var(--hira-ink-secondary)]">
              Receive invoice settlements, fund your balance, or send assets
              across Ethereum, Arbitrum, BSC, Base, and Polygon.
            </p>

            <div className="mt-5 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-[var(--hira-ink)]">
                  Active address
                </span>
                {activeWalletAddress ? (
                  <a
                    href={getExplorerAddressUrl(
                      explorerChainId,
                      activeWalletAddress
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-11 items-center gap-1 font-medium text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)] hover:underline"
                  >
                    View on {explorerChain?.shortName ?? "explorer"}
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                ) : null}
              </div>

              <div className="flex items-center gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-2.5">
                <code className="tabular-money min-w-0 flex-1 break-all px-1 text-xs text-[var(--hira-ink)]">
                  {activeWalletAddress || "Wallet pending"}
                </code>
                <CopyButton
                  variant="outline"
                  size="sm"
                  disabled={!activeWalletAddress}
                  value={activeWalletAddress ?? ""}
                  label="Copy"
                  copiedLabel="Copied"
                  copiedAnnouncement="Active wallet address copied to clipboard."
                />
              </div>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-1 gap-2.5 border-t border-[var(--hira-border)] pt-4 sm:grid-cols-3">
            <Button
              type="button"
              variant="emerald"
              onClick={() => openDeposit(explorerChainId)}
            >
              <ArrowDownToLine className="h-4 w-4" aria-hidden="true" />
              Deposit
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={toppingUp}
              onClick={() => void openTopUp(explorerChainId)}
            >
              {toppingUp ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <CreditCard className="h-4 w-4" aria-hidden="true" />
              )}
              Top up
            </Button>
            <Link
              href="/send"
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-3 py-2.5 text-sm font-medium text-[var(--hira-ink)] transition-colors hover:bg-[var(--hira-subtle)]"
            >
              <Wallet className="h-4 w-4" aria-hidden="true" />
              Wallet &amp; Send
            </Link>
          </div>
        </section>

        <section className="hira-card flex flex-col justify-between rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-5 sm:p-6 xl:col-span-6">
          <div>
            <div className="flex items-center gap-2">
              <KeyRound
                className="h-5 w-5 text-[var(--hira-accent)]"
                aria-hidden="true"
              />
              <h2 className="font-display text-lg font-semibold text-[var(--hira-ink)]">
                Private key backup
              </h2>
            </div>

            <p className="mt-1.5 text-sm text-[var(--hira-ink-secondary)]">
              Export your built-in Hira wallet private key for offline backup or
              import into another EVM wallet client.
            </p>

            <div className="mt-5 rounded-[var(--hira-radius-control)] border border-[var(--hira-status-pending-border)] bg-[var(--hira-status-pending-bg)] p-3.5 text-xs leading-relaxed text-[var(--hira-status-pending-fg)]">
              <div className="flex items-start gap-2">
                <ShieldAlert
                  className="mt-0.5 h-4 w-4 shrink-0"
                  aria-hidden="true"
                />
                <span>
                  Never share your private key or store it in plain text chats.
                  Privy loads the key inside an isolated secure modal that Hira
                  cannot read.
                </span>
              </div>
            </div>

            {walletActionError ? (
              <div
                role="alert"
                className="mt-3 flex items-start justify-between gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-status-error-border)] bg-[var(--hira-status-error-bg)] px-3 py-2.5 text-xs text-[var(--hira-status-error-fg)]"
              >
                <span>{walletActionError}</span>
                <button
                  type="button"
                  onClick={clearWalletActionError}
                  className="inline-flex min-h-11 shrink-0 items-center rounded-[6px] px-2.5 font-semibold underline hover:bg-[var(--hira-status-error-border)]/30"
                >
                  Dismiss
                </button>
              </div>
            ) : null}
          </div>

          <div className="mt-6 border-t border-[var(--hira-border)] pt-4">
            {isEmbeddedWallet ? (
              <Button
                type="button"
                variant="outline"
                className="w-full"
                disabled={exportingKey}
                onClick={() => void exportPrivateKey()}
              >
                {exportingKey ? (
                  <>
                    <Loader2
                      className="h-4 w-4 animate-spin"
                      aria-hidden="true"
                    />
                    Opening secure key export...
                  </>
                ) : (
                  <>
                    <KeyRound className="h-4 w-4" aria-hidden="true" />
                    Export private key
                  </>
                )}
              </Button>
            ) : (
              <p className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] px-3.5 py-3 text-xs text-[var(--hira-ink-secondary)]">
                You signed in with an external wallet. Export or back up your
                recovery phrase directly inside your connected wallet provider.
              </p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
