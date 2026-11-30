import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Habilita forbidden()/unauthorized() para responder 403 nas páginas protegidas.
  experimental: {
    authInterrupts: true,
  },
};

export default nextConfig;
