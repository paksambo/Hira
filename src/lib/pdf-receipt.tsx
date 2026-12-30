import React from "react";
import {
  Circle,
  Document,
  G,
  Page,
  Path,
  Rect,
  StyleSheet,
  Svg,
  Text,
  View,
  renderToBuffer,
} from "@react-pdf/renderer";
import { getChainConfig } from "@/config/chains";
import { getTokenByAddress } from "@/config/tokens";
import type { PaymentAttemptStatus } from "@/db/schema";
import { calculatePaymentFee, formatFeePercentage } from "@/lib/fees";
import { formatTokenAmount } from "@/lib/money";
import {
  NON_CUSTODIAL_SETTLEMENT_NOTE,
  getAttemptStatusMeta,
} from "@/lib/status";

export interface ReceiptData {
  readonly attemptId: string;
  readonly status: string;
  readonly invoiceSlug: string;
  readonly invoiceTitle: string;
  readonly invoiceMode: "INVOICE" | "DIRECT_SEND";
  readonly milestoneTitle: string;
  readonly milestoneOrder: number;
  readonly totalMilestones: number;
  readonly senderAddress: string;
  readonly recipientAddress: string;
  readonly sourceChainId: number;
  readonly sourceTokenAddress: string;
  readonly sourceAmountUnits: string;
  readonly targetChainId: number;
  readonly targetTokenAddress: string;
  readonly targetTokenSymbol: string;
  readonly targetTokenDecimals: number;
  readonly targetAmountUnits: string;
  readonly minAmountOutUnits: string;
  readonly platformFeeBps: number;
  readonly lifiTool: string | null;
  readonly sourceTxHash: string;
  readonly destTxHash: string | null;
  readonly settledAt: string;
}

const styles = StyleSheet.create({
  page: {
    backgroundColor: "#F3F5F3",
    color: "#0B0D0E",
    fontFamily: "Helvetica",
    fontSize: 10,
    padding: 36,
  },
  card: {
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#DCE0DC",
    borderRadius: 10,
    padding: 28,
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    borderBottomWidth: 1,
    borderBottomColor: "#DCE0DC",
    paddingBottom: 16,
    marginBottom: 18,
  },
  brandCol: {
    flexDirection: "column",
    gap: 4,
  },
  subtitle: {
    fontSize: 8.5,
    color: "#424B4F",
    letterSpacing: 0.4,
  },
  statusBadge: {
    backgroundColor: "#E6F7F0",
    borderWidth: 1,
    borderColor: "#9CE0C5",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  statusText: {
    fontSize: 8.5,
    fontFamily: "Helvetica-Bold",
    color: "#065F46",
    letterSpacing: 0.6,
  },
  titleBlock: {
    marginBottom: 18,
  },
  docTitle: {
    fontSize: 18,
    fontFamily: "Helvetica-Bold",
    color: "#0B0D0E",
    marginBottom: 4,
  },
  docMeta: {
    fontSize: 9,
    color: "#424B4F",
  },
  section: {
    marginBottom: 16,
    borderWidth: 1,
    borderColor: "#DCE0DC",
    borderRadius: 8,
    padding: 12,
  },
  sectionTitle: {
    fontSize: 8.5,
    fontFamily: "Helvetica-Bold",
    color: "#424B4F",
    textTransform: "uppercase",
    letterSpacing: 0.7,
    marginBottom: 8,
  },
  row: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    paddingVertical: 4,
    gap: 12,
  },
  rowDivider: {
    borderTopWidth: 1,
    borderTopColor: "#EAECE9",
  },
  label: {
    fontSize: 9,
    color: "#424B4F",
    flexShrink: 0,
  },
  value: {
    fontSize: 9,
    color: "#0B0D0E",
    textAlign: "right",
    flexShrink: 1,
  },
  monoValue: {
    fontSize: 8.5,
    fontFamily: "Courier",
    color: "#0B0D0E",
    textAlign: "right",
    flexShrink: 1,
  },
  highlightValue: {
    fontSize: 11,
    fontFamily: "Courier-Bold",
    color: "#065F46",
    textAlign: "right",
  },
  footer: {
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: "#DCE0DC",
  },
  footerText: {
    fontSize: 8,
    color: "#586266",
    lineHeight: 1.5,
  },
});

const h = React.createElement;

function receiptRow(
  label: string,
  value: string,
  opts: { divider?: boolean; mono?: boolean; highlight?: boolean } = {}
) {
  const rowStyle = opts.divider ? [styles.row, styles.rowDivider] : styles.row;
  const valueStyle = opts.highlight
    ? styles.highlightValue
    : opts.mono
      ? styles.monoValue
      : styles.value;

  return h(
    View,
    { style: rowStyle },
    h(Text, { style: styles.label }, label),
    h(Text, { style: valueStyle }, value)
  );
}

// Monochrome hira brand mark synced from Assets/brand-kit/hira-brand-monochrome.svg
function HiraMonochromeLogo() {
  return h(
    Svg,
    { viewBox: "0 0 202 64", style: { width: 76, height: 24 } },
    h(
      G,
      { fill: "#0B0D0E" },
      h(Rect, { x: 10, y: 10, width: 10.5, height: 44, rx: 2.5 }),
      h(Path, {
        d: "M20.5 34 C20.5 26 26 23.5 32 23.5 C39.5 23.5 44 28.5 44 36 V51.5 C44 52.88 42.88 54 41.5 54 H36 C34.62 54 33.5 52.88 33.5 51.5 V36.5 C33.5 33.2 31.6 31.5 28.8 31.5 C24.5 31.5 20.5 34.5 20.5 39 Z",
      }),
      h(Circle, { cx: 38.75, cy: 15.5, r: 5.5 }),
      h(
        G,
        { transform: "translate(50, 1)" },
        h(Rect, { x: 14, y: 10, width: 8.5, height: 42, rx: 2 }),
        h(Path, {
          d: "M22.5 31.5 C24 26 28.5 23.5 33.5 23.5 C40 23.5 44 27.8 44 34.5 V50 C44 51.1 43.1 52 42 52 H37.5 C36.4 52 35.5 51.1 35.5 50 V35.5 C35.5 32 33.5 30.2 30.5 30.2 C26.8 30.2 22.5 33 22.5 37.5 Z",
        }),
        h(Rect, { x: 54.75, y: 11, width: 8.5, height: 8.5, rx: 2.2 }),
        h(Rect, { x: 54.75, y: 24, width: 8.5, height: 28, rx: 2 }),
        h(Rect, { x: 74, y: 24, width: 8.5, height: 28, rx: 2 }),
        h(Path, {
          d: "M82.5 32 C84 26.5 87.8 23.8 93 23.8 H95.5 C96.6 23.8 97.5 24.7 97.5 25.8 V29.5 C97.5 30.6 96.6 31.5 95.5 31.5 H93 C87.5 31.5 82.5 34.5 82.5 39.5 Z",
        }),
        h(Path, {
          fillRule: "evenodd",
          d: "M128.5 24 H135 C136.1 24 137 24.9 137 26 V50 C137 51.1 136.1 52 135 52 H129.5 C128.4 52 127.5 51.1 127.5 50 V47.8 C125 50.8 121.3 52.5 116.8 52.5 C108.5 52.5 102.5 46.5 102.5 38 C102.5 29.5 108.5 23.5 116.8 23.5 C121.3 23.5 125 25.2 127.5 28.2 V26 C127.5 24.9 128.4 24 128.5 24 Z M119.5 45.2 C124 45.2 127.2 42.1 127.2 38 C127.2 33.9 124 30.8 119.5 30.8 C114.8 30.8 111.2 33.9 111.2 38 C111.2 42.1 114.8 45.2 119.5 45.2 Z",
        })
      )
    )
  );
}

export function HiraReceiptDocument({ data }: { data: ReceiptData }) {
  const sourceChain = getChainConfig(data.sourceChainId);
  const targetChain = getChainConfig(data.targetChainId);
  const sourceToken = getTokenByAddress(
    data.sourceChainId,
    data.sourceTokenAddress
  );

  const sourceDecimals = sourceToken?.decimals ?? data.targetTokenDecimals;
  const sourceSymbol = sourceToken?.symbol ?? "TOKEN";
  const formattedSourceAmount = formatTokenAmount(
    data.sourceAmountUnits,
    sourceDecimals,
    6
  );
  const formattedTargetAmount = formatTokenAmount(
    data.targetAmountUnits,
    data.targetTokenDecimals,
    6
  );
  const formattedMinOut = formatTokenAmount(
    data.minAmountOutUnits,
    data.targetTokenDecimals,
    6
  );
  const feeSummary = calculatePaymentFee({
    sourceChainId: data.sourceChainId,
    sourceTokenAddress: data.sourceTokenAddress,
    targetChainId: data.targetChainId,
    targetTokenAddress: data.targetTokenAddress,
    sourceAmountUnits: data.sourceAmountUnits,
    quotedFeeBps: data.platformFeeBps,
  });
  const isZeroFeeDirect = feeSummary.feeBps === 0 && feeSummary.isDirectTransfer;
  const formattedFeeAmount = formatTokenAmount(
    feeSummary.feeUnits,
    sourceDecimals,
    6
  );

  const milestoneLabel =
    data.invoiceMode === "DIRECT_SEND"
      ? "Direct send"
      : data.totalMilestones > 1
        ? `Milestone ${data.milestoneOrder} of ${data.totalMilestones}: ${data.milestoneTitle}`
        : `Full payment: ${data.milestoneTitle}`;

  const statusLabel =
    data.status === "COMPLETED" ||
    data.status === "SUBMITTED" ||
    data.status === "BRIDGING" ||
    data.status === "FAILED" ||
    data.status === "REFUNDED"
      ? getAttemptStatusMeta(data.status as PaymentAttemptStatus).label
      : data.status;

  return h(
    Document,
    {
      title: `Hira Receipt ${data.attemptId}`,
      author: "Hira Workspace",
      subject: "Non-custodial cross-border settlement receipt",
    },
    h(
      Page,
      { size: "A4", style: styles.page },
      h(
        View,
        { style: styles.card },
        h(
          View,
          { style: styles.header },
          h(
            View,
            { style: styles.brandCol },
            h(HiraMonochromeLogo, null),
            h(
              Text,
              { style: styles.subtitle },
              "Global Remote Talent & Freelance Workspace"
            )
          ),
          h(
            View,
            { style: styles.statusBadge },
            h(Text, { style: styles.statusText }, statusLabel)
          )
        ),
        h(
          View,
          { style: styles.titleBlock },
          h(Text, { style: styles.docTitle }, "Settlement receipt"),
          h(
            Text,
            { style: styles.docMeta },
            `Receipt ID: ${data.attemptId} | Invoice: ${data.invoiceSlug}`
          )
        ),
        h(
          View,
          { style: styles.section },
          h(Text, { style: styles.sectionTitle }, "Payment summary"),
          receiptRow("Reference", data.invoiceTitle),
          receiptRow("Stage", milestoneLabel, { divider: true }),
          receiptRow("Settled at (UTC)", data.settledAt, {
            divider: true,
            mono: true,
          }),
          receiptRow(
            "Routing provider",
            data.lifiTool ?? "Direct on-chain settlement",
            { divider: true }
          )
        ),
        h(
          View,
          { style: styles.section },
          h(Text, { style: styles.sectionTitle }, "Amount & fee breakdown"),
          receiptRow(
            "Paid by sender",
            `${formattedSourceAmount} ${sourceSymbol} (${sourceChain?.name ?? `Chain ${data.sourceChainId}`})`,
            { mono: true }
          ),
          isZeroFeeDirect
            ? receiptRow("Hira fee", "0% (Direct transfer)", {
                divider: true,
              })
            : feeSummary.feeBps === 0
              ? receiptRow("Hira fee", "0% (Swap / bridge)", {
                  divider: true,
                })
              : receiptRow(
                  `Hira fee (${formatFeePercentage(feeSummary.feeBps)})`,
                  `${formattedFeeAmount} ${sourceSymbol}`,
                  { divider: true, mono: true }
                ),
          receiptRow(
            "Minimum received output",
            `${formattedMinOut} ${data.targetTokenSymbol}`,
            { divider: true, mono: true }
          ),
          receiptRow(
            "Settled to recipient",
            `${formattedTargetAmount} ${data.targetTokenSymbol} (${targetChain?.name ?? `Chain ${data.targetChainId}`})`,
            { divider: true, highlight: true }
          )
        ),
        h(
          View,
          { style: styles.section },
          h(Text, { style: styles.sectionTitle }, "Counterparties & audit hashes"),
          receiptRow("Sender account", data.senderAddress, { mono: true }),
          receiptRow("Recipient account", data.recipientAddress, {
            divider: true,
            mono: true,
          }),
          receiptRow("Source tx hash", data.sourceTxHash, {
            divider: true,
            mono: true,
          }),
          receiptRow(
            "Destination tx hash",
            data.destTxHash ?? "Same-network settlement (see source hash)",
            { divider: true, mono: true }
          )
        ),
        h(
          View,
          { style: styles.footer },
          h(
            Text,
            { style: styles.footerText },
            `${NON_CUSTODIAL_SETTLEMENT_NOTE} Hira never holds user funds or private keys.`
          )
        )
      )
    )
  );
}

export async function renderReceiptPdfBuffer(
  data: ReceiptData
): Promise<Buffer> {
  return renderToBuffer(HiraReceiptDocument({ data }));
}
