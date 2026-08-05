import type { NextConfig } from 'next'

const config: NextConfig = {
  reactStrictMode: true,
  serverExternalPackages: ['postgres'],
  experimental: {
    // Server actions receive form payloads from the modals; the default 1MB is plenty.
    serverActions: { bodySizeLimit: '1mb' },
  },
}

export default config
