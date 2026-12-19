declare module "next-pwa" {
  import type { NextConfig } from "next";

  type NextPWAOptions = {
    dest?: string;
    register?: boolean;
    skipWaiting?: boolean;
    disable?: boolean;
    cacheOnFrontEndNav?: boolean;
    reloadOnOnline?: boolean;
    clientsClaim?: boolean;
    importScripts?: string[];
    runtimeCaching?: unknown[];
  };

  export default function withPWA(
    options?: NextPWAOptions
  ): (config: NextConfig) => NextConfig;
}
