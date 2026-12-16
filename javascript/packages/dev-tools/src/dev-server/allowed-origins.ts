export const ALLOWED_ORIGINS_VARIABLE = "HERB_DEV_ALLOWED_ORIGINS"

const LOOPBACK_HOSTS = ["localhost", "127.0.0.1", "[::1]"]
const TRUSTED_DOMAINS = [".localhost", ".test"]

/**
 * Mirrors the origins `Herb::Dev::Server` trusts without configuration. Returns `false` for origins
 * like `null`, since the server has no way to allow them.
 */
export function needsAllowedOrigin(origin: string): boolean {
  try {
    const { protocol, hostname } = new URL(origin)

    if (!["http:", "https:"].includes(protocol)) return false

    return !LOOPBACK_HOSTS.includes(hostname) && !TRUSTED_DOMAINS.some(domain => hostname.endsWith(domain))
  } catch {
    return false
  }
}
