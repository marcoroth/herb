import { TRUSTED_DOMAIN_SUFFIXES, TRUSTED_HOSTS } from "./trusted-hosts"

export const ALLOWED_ORIGINS_VARIABLE = "HERB_DEV_ALLOWED_ORIGINS"

/**
 * Mirrors the origins `Herb::Dev::Server` trusts without configuration. Returns `false` for origins
 * like `null`, since the server has no way to allow them.
 */
export function needsAllowedOrigin(origin: string): boolean {
  try {
    const { protocol, hostname } = new URL(origin)

    if (!["http:", "https:"].includes(protocol)) return false

    return !TRUSTED_HOSTS.includes(hostname) && !TRUSTED_DOMAIN_SUFFIXES.some(suffix => hostname.endsWith(suffix))
  } catch {
    return false
  }
}
