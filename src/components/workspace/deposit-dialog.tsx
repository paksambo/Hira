"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useFundWallet } from "@privy-io/react-auth";
import {
  AlertCircle,
  ArrowDownToLine,
  Check,
  Copy,
  ExternalLink,
  KeyRound,
  Loader2,
  ShieldCheck,
  X,
} from "lucide-react";
import QRCode from "qrcode";
import { arbitrum, base, bsc, mainnet, polygon } from "viem/chains";
import { Button } from "@/components/ui/button";
import { HiraLogo } from "@/components/ui/hira-logo";
import { Select } from "@/components/ui/select";
import { useWorkspace } from "@/components/workspace/workspace-context";
import {
  CHAIN_LIST,
  getChainConfig,
  getExplorerAddressUrl,
  isSupportedChainId,
  type SupportedChainId,
} from "@/config/chains";
import { getTokensForChain } from "@/config/tokens";
import { getNativeGasSymbol } from "@/lib/privy-wallet";

const VIEM_CHAIN_BY_ID = {
  1: mainnet,
  42161: arbitrum,
  56: bsc,
  8453: base,
  137: polygon,
} as const;

export function DepositDialog() {
  const {
    user,
    depositOpen,
    closeDeposit,
    embeddedWalletAddress,
    isEmbeddedWallet,
    exportPrivateKey,
    exportingKey,
  } = useWorkspace();
  const { fundWallet } = useFundWallet();

  const dialogRef = useRef<HTMLDialogElement>(null);
  const pressedOutsideRef = useRef(false);

  const defaultChainId: SupportedChainId =
    user.defaultPayoutChainId && isSupportedChainId(user.defaultPayoutChainId)
      ? user.defaultPayoutChainId
      : 8453;

  const [chainId, setChainId] = useState<SupportedChainId>(defaultChainId);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [funding, setFunding] = useState(false);
  const [fundError, setFundError] = useState<string | null>(null);

  const walletAddress = embeddedWalletAddress ?? user.walletAddress;
  const selectedChain = getChainConfig(chainId);
  const acceptedTokens = useMemo(() => getTokensForChain(chainId), [chainId]);
  const gasSymbol = getNativeGasSymbol(chainId);

  useEffect(() => {
    setChainId(defaultChainId);
  }, [defaultChainId]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (depositOpen && !dialog.open) {
      setFundError(null);
      setCopied(false);
      dialog.showModal();
    } else if (!depositOpen && dialog.open) {
      dialog.close();
    }
  }, [depositOpen]);

  useEffect(() => {
    if (!depositOpen || !walletAddress) return;

    let cancelled = false;
    void QRCode.toDataURL(walletAddress, {
      width: 240,
      margin: 1,
      color: {
        dark: "#09090B",
        light: "#FFFFFF",
      },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl(null);
      });

    return () => {
      cancelled = true;
    };
  }, [depositOpen, walletAddress]);

  function isPointerOutsideDialog(
    event: React.PointerEvent<HTMLDialogElement>,
    dialog: HTMLDialogElement
  ): boolean {
    const rect = dialog.getBoundingClientRect();
    return (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    );
  }

  // Fallback for browsers without native dialog closedby="any" support.
  function handlePointerDown(event: React.PointerEvent<HTMLDialogElement>) {
    const dialog = dialogRef.current;
    if (!dialog || "closedBy" in HTMLDialogElement.prototype) return;
    pressedOutsideRef.current = isPointerOutsideDialog(event, dialog);
  }

  function handlePointerUp(event: React.PointerEvent<HTMLDialogElement>) {
    const dialog = dialogRef.current;
    if (!dialog || "closedBy" in HTMLDialogElement.prototype) return;
    if (pressedOutsideRef.current && isPointerOutsideDialog(event, dialog)) {
      closeDeposit();
    }
    pressedOutsideRef.current = false;
  }

  async function handleCopyAddress() {
    if (!walletAddress) return;
    try {
      await navigator.clipboard.writeText(walletAddress);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setFundError("Clipboard access was blocked by the browser.");
    }
  }

  async function handlePrivyFund() {
    if (!walletAddress) return;
    setFundError(null);
    setFunding(true);
    try {
      // Close our top-layer dialog before opening Privy's funding modal so it stays interactive.
      closeDeposit();
      await fundWallet({
        address: walletAddress,
        options: {
          chain: VIEM_CHAIN_BY_ID[chainId],
        },
      });
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : "Privy funding modal is unavailable. Send directly to your wallet address above.";
      setFundError(msg);
    } finally {
      setFunding(false);
    }
  }

  async function handleBackupKey() {
    closeDeposit();
    await exportPrivateKey();
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="deposit-dialog-title"
      {...({ closedby: "any" } as Record<string, string>)}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onClose={closeDeposit}
      className="m-auto w-[min(520px,calc(100dvw-2rem))] rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] p-0 text-[var(--hira-ink)] shadow-xl backdrop:bg-[var(--hira-backdrop)]"
    >
      <div className="flex items-center justify-between gap-3 border-b border-[var(--hira-border)] px-6 py-4">
        <div className="flex items-center gap-2.5">
          <HiraLogo size={22} variant="icon" />
          <div>
            <h1
              id="deposit-dialog-title"
              className="font-display text-base font-bold text-[var(--hira-ink)]"
            >
              Deposit to Hira Wallet
            </h1>
            <p className="text-xs text-[var(--hira-ink-muted)]">
              {isEmbeddedWallet ? "Privy Embedded Wallet" : "Connected Wallet"}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={closeDeposit}
          aria-label="Close deposit dialog"
          className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-[var(--hira-radius-control)] text-[var(--hira-ink-secondary)] transition-colors hover:bg-[var(--hira-subtle)] hover:text-[var(--hira-ink)]"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="space-y-5 p-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-12 sm:items-center">
          <div className="flex justify-center sm:col-span-5">
            <div className="rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-white p-3">
              {qrDataUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={qrDataUrl}
                  alt={`Deposit QR code for ${walletAddress}`}
                  width={168}
                  height={168}
                  className="block h-[168px] w-[168px]"
                />
              ) : (
                <div className="flex h-[168px] w-[168px] items-center justify-center text-xs text-zinc-500">
                  {walletAddress ? "Generating QR..." : "Wallet pending"}
                </div>
              )}
            </div>
          </div>

          <div className="space-y-3 sm:col-span-7">
            <div>
              <label
                htmlFor="deposit-network"
                className="block text-xs font-medium text-[var(--hira-ink)]"
              >
                Deposit network
              </label>
              <Select
                id="deposit-network"
                value={chainId}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  if (isSupportedChainId(next)) setChainId(next);
                }}
                className="mt-1.5"
              >
                {CHAIN_LIST.map((chain) => (
                  <option key={chain.id} value={chain.id}>
                    {chain.name}
                  </option>
                ))}
              </Select>
            </div>

            <div className="rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-3">
              <p className="text-xs font-medium text-[var(--hira-ink)]">
                Supported assets on {selectedChain?.shortName ?? "network"}
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {acceptedTokens.map((token) => (
                  <span
                    key={token.address}
                    className="rounded-[var(--hira-radius-pill)] border border-[var(--hira-border)] bg-[var(--hira-surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--hira-ink)]"
                  >
                    {token.symbol}
                  </span>
                ))}
                <span className="rounded-[var(--hira-radius-pill)] border border-[var(--hira-accent-border)] bg-[var(--hira-accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--hira-status-paid-fg)]">
                  {gasSymbol} (gas)
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--hira-ink)]">
              Wallet address
            </span>
            {walletAddress ? (
              <a
                href={getExplorerAddressUrl(chainId, walletAddress)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-medium text-[var(--hira-ink-secondary)] hover:text-[var(--hira-ink)] hover:underline"
              >
                View on {selectedChain?.shortName ?? "Explorer"}
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-border)] bg-[var(--hira-canvas)] p-2.5">
            <code className="tabular-money min-w-0 flex-1 break-all px-1 text-xs text-[var(--hira-ink)]">
              {walletAddress || "No wallet address connected yet."}
            </code>
            <Button
              type="button"
              variant="primary"
              size="sm"
              autoFocus
              disabled={!walletAddress}
              onClick={() => void handleCopyAddress()}
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  Copy
                </>
              )}
            </Button>
          </div>
        </div>

        {fundError ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-[var(--hira-radius-control)] border border-[var(--hira-status-error-border)] bg-[var(--hira-status-error-bg)] px-3 py-2.5 text-xs text-[var(--hira-status-error-fg)]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{fundError}</span>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-[var(--hira-border)] pt-4">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!walletAddress || funding}
            onClick={() => void handlePrivyFund()}
          >
            {funding ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <ArrowDownToLine className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            Fund with Privy
          </Button>

          {isEmbeddedWallet ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={exportingKey}
              onClick={() => void handleBackupKey()}
            >
              <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
              Backup Private Key
            </Button>
          ) : (
            <Link
              href="/settings?tab=wallet"
              onClick={closeDeposit}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-[var(--hira-radius-control)] px-3 text-xs font-medium text-[var(--hira-ink-secondary)] hover:bg-[var(--hira-subtle)] hover:text-[var(--hira-ink)]"
            >
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Wallet Security
            </Link>
          )}
        </div>

        <p className="text-[11px] leading-relaxed text-[var(--hira-ink-muted)]">
          Send assets only on {selectedChain?.name ?? "supported EVM networks"}.
          Deposits on unsupported networks cannot be recovered.
        </p>
      </div>
    </dialog>
  );
}
