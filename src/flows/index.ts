import type { Flow } from "../model";
import { sessionLogin } from "./session-login";
import { oidcCodePkce } from "./oidc-code-pkce";
import { samlSpInitiated } from "./saml-sp-initiated";
import { clientCredentials } from "./client-credentials";
import { refreshRotation } from "./refresh-rotation";
import { deviceCode } from "./device-code";
import { apiAuthorization } from "./api-authorization";
import { scimLifecycle } from "./scim-lifecycle";

/** Order here is the order in the sidebar (within each category). */
export const flows: Flow[] = [
  sessionLogin,
  oidcCodePkce,
  clientCredentials,
  refreshRotation,
  deviceCode,
  samlSpInitiated,
  apiAuthorization,
  scimLifecycle,
];

export const categoryOrder = ["Basics", "OAuth 2.0 & OpenID Connect", "SAML 2.0", "Authorization", "Identity lifecycle"];

/** Shown greyed out in the sidebar so learners see where the tool is going. */
export const comingSoon: { title: string; category: string }[] = [
  { title: "SAML IdP-initiated SSO and single logout", category: "SAML 2.0" },
  { title: "OIDC logout (RP-initiated, back-channel)", category: "OAuth 2.0 & OpenID Connect" },
  { title: "FAPI 2.0: PAR + DPoP", category: "Advanced" },
  { title: "Token exchange for delegation (RFC 8693)", category: "Advanced" },
  { title: "CIBA: approve on your phone", category: "Advanced" },
  { title: "Step-up authentication (RFC 9470)", category: "Advanced" },
  { title: "Passkeys / WebAuthn", category: "Advanced" },
  { title: "Kerberos and LDAP bind", category: "Advanced" },
];
