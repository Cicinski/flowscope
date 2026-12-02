/** Plain-language definitions. Keys are matched case-insensitively against [[term]] in flow text. */
export const glossary: Record<string, string> = {
  ABAC: "Attribute-based access control: decisions use attributes of the user, the resource and the context (department, amount, time, risk) instead of fixed roles.",
  ACS: "Assertion Consumer Service: the SAML service provider's endpoint that receives and validates SAML responses.",
  BFF: "Backend for frontend: the web app's server holds the OAuth tokens and gives the browser only a session cookie, so tokens never reach JavaScript.",
  CAEP: "Continuous Access Evaluation Profile (part of OpenID Shared Signals): lets an identity provider tell apps in real time that a session must end or a user's risk changed.",
  CSRF: "Cross-site request forgery: a malicious site makes the victim's browser send a request to another site, where the browser automatically attaches the victim's cookies.",
  DPoP: "Demonstrating Proof of Possession (RFC 9449): the access token is bound to a key held by the client, which signs a fresh proof for each request. A stolen token alone is useless.",
  "back-channel logout":
    "Logout messages sent server to server (the IdP calls each app directly) instead of through the browser, so they still arrive if the user closed the tab.",
  CIBA: "Client-Initiated Backchannel Authentication: an app asks the identity provider to authenticate a user on a different device (usually their phone), then collects the result. No browser redirect.",
  KDC: "Key Distribution Center: the Kerberos server (in Active Directory, every domain controller) that checks passwords and issues tickets.",
  SPN: "Service Principal Name: the Kerberos name of a service (e.g. `cifs/fs01.corp.example.com`), registered on the account that runs it. Its tickets are encrypted with that account's key.",
  TGT: "Ticket-granting ticket: the Kerberos ticket you get at logon. It proves you authenticated and is used to request tickets for individual services, without your password.",
  "single logout": "Ending a user's sessions in every application that shared the same identity provider login, not just in the one where they clicked \"log out\".",
  "identity provider":
    "IdP: the system that authenticates users and tells other applications who they are (Entra ID, Okta, Keycloak, Google). In OAuth it is called the authorization server.",
  JML: "Joiner, mover, leaver: the lifecycle processes that create, change and remove a person's access as they join, change role and leave.",
  JWKS: "JSON Web Key Set: a public URL where an identity provider publishes the public keys used to verify its token signatures.",
  JWT: "JSON Web Token: three base64url parts (header.payload.signature) separated by dots. Anyone can read it; only the signature proves who issued it and that it was not changed.",
  KMS: "Key management service (AWS KMS, Azure Key Vault, an HSM): stores private keys so they can be used for signing without ever being exported.",
  MFA: "Multi-factor authentication: proving identity with two or more different kinds of factor: something you know (password), have (phone, security key) or are (fingerprint).",
  PAR: "Pushed Authorization Requests (RFC 9126): the client sends the authorization parameters directly to the server first, and only a short reference goes through the browser.",
  passkey: "A FIDO2/WebAuthn credential: a key pair stored on the device, unlocked by fingerprint, face or PIN. It only works on the real website, so it cannot be phished.",
  "password hash":
    "A one-way transformation of a password using a slow, salted algorithm (Argon2id, scrypt, bcrypt). The server can check a password against it but cannot reverse it.",
  PDP: "Policy decision point: the component that evaluates rules and answers allow or deny (OPA, Cedar, OpenFGA).",
  PEP: "Policy enforcement point: the component that asks the PDP and enforces its answer (the API, a gateway, a sidecar).",
  PKCE: "Proof Key for Code Exchange (RFC 7636, said \"pixie\"): the client sends a hash of a secret at the start and the secret itself at the end, so a stolen authorization code cannot be redeemed by anyone else.",
  RBAC: "Role-based access control: permissions are attached to roles (\"Accountant\"), and users get roles.",
  redirect: "An HTTP 302/303 response with a `Location` header. The browser automatically goes to that URL. Federation protocols use redirects to move the user between sites.",
  "refresh token":
    "A long-lived credential the client uses at the token endpoint to obtain new access tokens without user interaction. Never sent to APIs.",
  "SAML binding":
    "How a SAML message is carried over HTTP: HTTP-Redirect (compressed in a URL), HTTP-POST (base64 in an auto-submitted form) or Artifact (a reference fetched back-channel).",
  SCIM: "System for Cross-domain Identity Management (RFC 7643/7644): a standard REST API for creating, updating and deactivating users and groups in applications.",
  "service provider": "SP: in SAML, the application the user wants to use. It relies on the identity provider for authentication.",
  session: "The server's memory that a browser is logged in, usually a record keyed by a random ID that the browser sends back in a cookie.",
  metadata: "SAML metadata: an XML document describing an entity's ID, endpoints and signing certificates. Exchanged once to set up trust.",
  TOTP: "Time-based one-time password (RFC 6238): a 6-digit code computed from a shared secret and the current 30-second time window.",
  XSW: "XML Signature Wrapping: an attack where a validly signed SAML element is kept but moved, and a forged element is placed where the application reads from.",
};

const index = new Map(Object.entries(glossary).map(([k, v]) => [k.toLowerCase(), { term: k, text: v }]));

export function lookup(term: string): { term: string; text: string } | undefined {
  return index.get(term.toLowerCase());
}
