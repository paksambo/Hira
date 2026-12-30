import { ImageResponse } from "next/og";

export const alt = "Hira | Global Remote Talent & Freelance Workspace";
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          height: "100%",
          width: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          backgroundColor: "#0a0a0a",
          color: "#fafafa",
          padding: "64px 72px",
          fontFamily: "system-ui, -apple-system, sans-serif",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
            <div
              style={{
                width: "44px",
                height: "44px",
                borderRadius: "10px",
                backgroundColor: "#14b8a6",
                color: "#042f2e",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: "24px",
                fontWeight: 700,
              }}
            >
              H
            </div>
            <span
              style={{
                fontSize: "28px",
                fontWeight: 700,
                letterSpacing: "-0.02em",
              }}
            >
              Hira
            </span>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              border: "1px solid #262626",
              backgroundColor: "#141414",
              borderRadius: "999px",
              padding: "10px 20px",
              fontSize: "18px",
              color: "#5eead4",
              fontWeight: 600,
            }}
          >
            0% direct transfers · 0.3% swaps &amp; bridges
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
          <div
            style={{
              fontSize: "58px",
              fontWeight: 700,
              lineHeight: 1.08,
              letterSpacing: "-0.03em",
              maxWidth: "980px",
            }}
          >
            Global remote work and payment-gated invoices.
          </div>
          <div
            style={{
              fontSize: "26px",
              lineHeight: 1.4,
              color: "#a3a3a3",
              maxWidth: "900px",
            }}
          >
            Discover verified remote opportunities, protect deliverables until
            settlement, and pay in USDC, USDT, DAI, or IDRX across five networks.
          </div>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            borderTop: "1px solid #262626",
            paddingTop: "24px",
            fontSize: "20px",
            color: "#a3a3a3",
          }}
        >
          <span>RemoteOK · Remotive · WeWorkRemotely · Native Hira Roles</span>
          <span style={{ color: "#fafafa", fontWeight: 600 }}>
            Non-custodial settlement
          </span>
        </div>
      </div>
    ),
    {
      ...size,
    }
  );
}
