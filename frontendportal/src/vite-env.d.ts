/// <reference types="vite/client" />

interface ImportMetaEnv {
  // The API's origin (production): https://…onrender.com — /api is added.
  readonly VITE_API_URL?: string
  // The domain every client's portal is a subdomain of: gotofriend.in.
  readonly VITE_PORTAL_DOMAIN?: string
}
