import type { Flow } from "../model";
import { sessionLogin } from "./session-login";
import { oidcCodePkce } from "./oidc-code-pkce";
import { samlSpInitiated } from "./saml-sp-initiated";
import { samlIdpInitiated } from "./saml-idp-initiated";
import { samlSlo } from "./saml-slo";
import { clientCredentials } from "./client-credentials";
import { refreshRotation } from "./refresh-rotation";
import { deviceCode } from "./device-code";
import { oidcLogout } from "./oidc-logout";
import { fapi2ParDpop } from "./fapi2-par-dpop";
import { tokenExchange } from "./token-exchange";
import { ciba } from "./ciba";
import { stepUp } from "./step-up";
import { passkeys } from "./passkeys";
import { kerberos } from "./kerberos";
import { ldapBind } from "./ldap-bind";
import { apiAuthorization } from "./api-authorization";
import { scimLifecycle } from "./scim-lifecycle";

/** Order here is the order in the sidebar (within each category). */
export const flows: Flow[] = [
  sessionLogin,
  oidcCodePkce,
  clientCredentials,
  refreshRotation,
  deviceCode,
  oidcLogout,
  samlSpInitiated,
  samlIdpInitiated,
  samlSlo,
  fapi2ParDpop,
  tokenExchange,
  ciba,
  stepUp,
  passkeys,
  ldapBind,
  kerberos,
  apiAuthorization,
  scimLifecycle,
];

export const categoryOrder = [
  "Basics",
  "OAuth 2.0 & OpenID Connect",
  "SAML 2.0",
  "Advanced OAuth",
  "Passwordless",
  "Enterprise directory",
  "Authorization",
  "Identity lifecycle",
];
