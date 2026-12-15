import type { NextConfig } from "next";
import dynastyDomains from "./config/dynasty-deck-domains.json";
const retired = [
  "/shipping-returns.html",
  "/warranty.html",
  "/safety.html",
  "/thank-you.html",
  "/products/cruise-d2",
  "/products/docked-cruise-d2",
  "/cart",
  "/checkout",
];
const config: NextConfig = {
  agentRules: false,
  poweredByHeader: false,
  output: "standalone",
  outputFileTracingIncludes: {
    "/*": ["./certs/supabase-prod-ca-2021.crt"],
    "/opengraph-image": [
      "./public/brand/docked/social/docked-open-graph-1200x630.jpg",
      "./public/brand/dynasty-deck/link-preview.jpg",
      "./public/brand/docked/icons/docked-icon-512.png",
    ],
  },
  async redirects() {
    return [
      // Only the new brand's exact aliases. Old app callbacks keep their host.
      ...dynastyDomains.aliases.map((host) => ({
        source: "/:path*",
        has: [{ type: "host" as const, value: host.replaceAll(".", "\\.") }],
        destination: `https://${dynastyDomains.primary}/:path*`,
        permanent: true,
      })),
      ...retired.map((source) => ({
        source,
        destination: "/legacy-support",
        permanent: true,
      })),
      ...["contact", "privacy", "terms"].map((p) => ({
        source: `/${p}.html`,
        destination: `/${p}`,
        permanent: true,
      })),
      { source: "/index.html", destination: "/", permanent: true },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), payment=()",
          },
        ],
      },
      {
        source: "/api/:path*",
        headers: [{ key: "Cache-Control", value: "private, no-store" }],
      },
    ];
  },
};
export default config;
