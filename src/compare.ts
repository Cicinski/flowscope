/**
 * Curated side-by-side comparisons. `align` pairs steps that play the same role in both flows,
 * so the compare view can move both sides together. Tests check every flow and step id exists.
 */
export interface Comparison {
  id: string;
  title: string;
  a: string;
  b: string;
  intro: string;
  /** [aspect, flow A, flow B] */
  rows: [string, string, string][];
  align: [string, string][];
}

export const comparisons: Comparison[] = [
  {
    id: "saml-vs-oidc",
    title: "SAML SSO vs OpenID Connect",
    a: "saml-sp-initiated",
    b: "oidc-code-pkce",
    intro: "The same job (\"tell this app who the user is\") solved twenty years apart. The shape is almost identical; what travels through the browser is not.",
    rows: [
      ["Message format", "XML, signed with XML-DSig", "JSON Web Tokens (JWT), signed with JWS"],
      ["What the browser carries back", "The whole signed assertion", "Only a one-time code; tokens come over a back channel"],
      ["Proof the response answers this login", "`InResponseTo` = AuthnRequest ID", "`state` (browser) + `nonce` (in the ID token) + PKCE"],
      ["Typical signature pitfall", "XML signature wrapping, comment injection", "`alg: none`, key confusion"],
      ["Best at", "Enterprise SSO into SaaS, existing federations", "Modern web, mobile, APIs (access tokens for free)"],
    ],
    align: [
      ["visit", "start"],
      ["build-request", "prepare"],
      ["redirect", "redirect-authorize"],
      ["idp-receive", "authorize"],
      ["authn", "login"],
      ["post-form", "redirect-callback"],
      ["acs", "callback"],
      ["validate", "id-token-validate"],
      ["session", "session-cookie"],
    ],
  },
  {
    id: "oidc-vs-fapi2",
    title: "OIDC code flow vs FAPI 2.0",
    a: "oidc-code-pkce",
    b: "fapi2-par-dpop",
    intro: "FAPI 2.0 is the authorization code flow with the optional protections made mandatory and two big additions: requests pushed over a back channel, and tokens bound to a key.",
    rows: [
      ["Request parameters", "In the browser URL", "Pushed to the server first (PAR); only a reference in the URL"],
      ["Client authentication", "Client secret allowed", "`private_key_jwt` or mutual TLS only"],
      ["Access token", "Bearer: whoever holds it can use it", "DPoP or mTLS bound: useless without the client's private key"],
      ["Mix-up defence", "Optional", "`iss` in the authorization response required"],
      ["Where", "Most web and mobile apps", "Open banking, health data, high-value APIs"],
    ],
    align: [
      ["prepare", "keys"],
      ["redirect-authorize", "redirect-authorize"],
      ["login", "login"],
      ["redirect-callback", "callback"],
      ["callback", "callback-check"],
      ["token-request", "token-request"],
      ["token-validate", "token-validate"],
      ["token-response", "token-response"],
      ["api-call", "api-call"],
    ],
  },
  {
    id: "logout-saml-vs-oidc",
    title: "SAML single logout vs OIDC back-channel logout",
    a: "saml-slo",
    b: "oidc-logout",
    intro: "Both end every session that came from one login. SAML hops the browser from app to app; OIDC back-channel logout has the IdP call each app server to server.",
    rows: [
      ["How other apps are told", "Browser redirects, one app after another", "IdP calls each app's back-channel endpoint"],
      ["If the user closes the tab", "Remaining apps are never told", "Still works: no browser involved"],
      ["Message", "Signed LogoutRequest XML", "Signed `logout+jwt` with an `events` claim"],
      ["Which session", "`NameID` + `SessionIndex`", "`sub` and/or `sid`"],
    ],
    align: [
      ["click", "click"],
      ["hr-local", "shop-local"],
      ["to-idp", "to-idp"],
      ["idp-receive", "idp-receive"],
      ["idp-plan", "idp-end"],
      ["exp-receive", "support-validate"],
      ["hr-done", "signed-out"],
    ],
  },
  {
    id: "device-vs-ciba",
    title: "Device code vs CIBA",
    a: "device-code",
    b: "ciba",
    intro: "Two ways to log in on a device that cannot (or should not) show a login page. The device grant asks the user to go somewhere; CIBA comes to the user.",
    rows: [
      ["Who starts it", "The device shows a code and a URL", "The app asks the IdP to contact the user"],
      ["How the user approves", "Types the code on their phone or laptop", "Approves a push notification in their banking app"],
      ["How the two sides are linked", "The user code", "The binding message"],
      ["Typical abuse", "Device-code phishing", "Push bombing / approval fatigue"],
      ["Client gets the result", "Polls the token endpoint", "Polls, or is pinged / pushed"],
    ],
    align: [
      ["device-auth", "bc-authorize"],
      ["codes", "bc-response"],
      ["enter", "approve"],
      ["tokens", "tokens"],
    ],
  },
  {
    id: "cc-vs-exchange",
    title: "Client credentials vs token exchange",
    a: "client-credentials",
    b: "token-exchange",
    intro: "Both give a backend service a token for another API. The difference is **whose** authority it carries: the service's own, or a user's, delegated.",
    rows: [
      ["Acts for", "Itself", "A user, recorded in `sub`, with the service in `act`"],
      ["Input", "Client authentication only", "Client authentication + the user's token"],
      ["Audit trail", "\"billing-service did it\"", "\"orders-api did it for Jane\""],
      ["Main risk", "Over-broad service permissions", "Unrestricted exchange policy (privilege escalation)"],
    ],
    align: [
      ["token-request", "exchange-request"],
      ["token-validate", "exchange-policy"],
      ["token-response", "exchange-response"],
      ["api-call", "call-payments"],
      ["api-response", "payments-ok"],
    ],
  },
  {
    id: "ldap-vs-kerberos",
    title: "LDAP bind vs Kerberos",
    a: "ldap-bind",
    b: "kerberos",
    intro: "Two ways the same directory checks a password. With LDAP the application sees the password; with Kerberos nobody but the user's own machine ever does.",
    rows: [
      ["Password goes to", "The application, then the directory", "Nowhere: only a key derived from it is used locally"],
      ["Single sign-on", "No: every app asks again", "Yes: one logon, tickets for each service"],
      ["Classic attack", "Unauthenticated bind, plain-text LDAP, injection", "Kerberoasting, AS-REP roasting, golden tickets"],
      ["Modern replacement", "OIDC / SAML SSO", "Still the core of Windows domains; Entra Kerberos for hybrid"],
    ],
    align: [
      ["login", "logon"],
      ["user-bind", "as-req"],
      ["user-bound", "as-rep"],
      ["authorize", "ap-check"],
    ],
  },
];
