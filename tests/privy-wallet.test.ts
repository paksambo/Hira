import { describe, expect, it } from "vitest";
import { getExplorerAddressUrl } from "@/config/chains";
import {
  findPrivyEmbeddedEvmAddress,
  formatShortWallet,
  getNativeGasSymbol,
} from "@/lib/privy-wallet";

describe("Privy embedded wallet helpers", () => {
  it("finds a Privy embedded EVM wallet from connected wallets first", () => {
    const addr = findPrivyEmbeddedEvmAddress(
      [
        {
          address: "0x1111111111111111111111111111111111111111",
          walletClientType: "metamask",
        },
        {
          address: "0x2222222222222222222222222222222222222222",
          walletClientType: "privy",
        },
      ],
      undefined
    );
    expect(addr).toBe("0x2222222222222222222222222222222222222222");
  });

  it("falls back to linkedAccounts for Privy ethereum embedded wallets", () => {
    const addr = findPrivyEmbeddedEvmAddress([], [
      {
        type: "wallet",
        walletClientType: "privy",
        chainType: "solana",
        address: "So11111111111111111111111111111111111111112",
      },
      {
        type: "wallet",
        walletClientType: "privy",
        chainType: "ethereum",
        address: "0x3333333333333333333333333333333333333333",
      },
    ]);
    expect(addr).toBe("0x3333333333333333333333333333333333333333");
  });

  it("returns null when only external wallets are present", () => {
    const addr = findPrivyEmbeddedEvmAddress(
      [
        {
          address: "0x4444444444444444444444444444444444444444",
          walletClientType: "rabby",
        },
      ],
      [
        {
          type: "wallet",
          walletClientType: "metamask",
          chainType: "ethereum",
          address: "0x4444444444444444444444444444444444444444",
        },
      ]
    );
    expect(addr).toBeNull();
  });

  it("maps native gas symbols and explorer address URLs across supported chains", () => {
    expect(getNativeGasSymbol(8453)).toBe("ETH");
    expect(getNativeGasSymbol(56)).toBe("BNB");
    expect(getNativeGasSymbol(137)).toBe("POL");
    expect(
      getExplorerAddressUrl(
        8453,
        "0x2222222222222222222222222222222222222222"
      )
    ).toBe("https://basescan.org/address/0x2222222222222222222222222222222222222222");
    expect(formatShortWallet("0x222222222222222222222222222222222222abcd")).toBe(
      "0x2222...abcd"
    );
    expect(formatShortWallet("")).toBe("Wallet pending");
  });
});
