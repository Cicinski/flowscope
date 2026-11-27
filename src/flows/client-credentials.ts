import type { Flow } from "../model";
import { sampleJwt, T0 } from "../lib/encode";

export const CLIENT_ASSERTION = sampleJwt(
  { alg: "PS256", typ: "JWT", kid: "billing-svc-2026" },
  {
    iss: "billing-service",
    sub: "billing-service",
    aud: "https://idp.example.com/token",
    jti: "7b0e6a52-2f6c-4d3e-8a10-5c9e1f4d2b77",
    iat: T0,
    exp: T0 + 60,
  },
);

export const M2M_TOKEN = sampleJwt(
  { alg: "RS256", typ: "at+jwt", kid: "idp-2026-11" },
  {
    iss: "https://idp.example.com",
    sub: "billing-service",
    client_id: "billing-service",
    aud: "https://invoices.example.com",
    scope: "invoices:read",
    iat: T0,
    exp: T0 + 300,
    jti: "f3d1b5c2-8e47-4a90-b6d2-0c1e9a7f5e33",
  },
);

export const clientCredentials: Flow = {
  id: "client-credentials",
  title: "Service-to-service access (client credentials)",
  category: "OAuth 2.0 & OpenID Connect",
  level: "basics",
  summary:
    "No user involved: a backend service gets an access token **for itself** to call another API. The service proves its identity to the authorization server, ideally with a private key instead of a shared secret.",
  whereYouSeeIt:
    "Microservices, nightly batch jobs, integrations between companies, CI pipelines calling internal APIs, Entra ID app registrations with application permissions.",
  actors: [
    { id: "svc", label: "Billing service", kind: "service", role: "Confidential client" },
    { id: "idp", label: "Auth server", kind: "idp", role: "Authorization server" },
    { id: "api", label: "Invoices API", kind: "api", role: "Resource server" },
  ],
  steps: [
    {
      id: "cache",
      from: "svc",
      to: "svc",
      kind: "internal",
      label: "token in cache? no",
      title: "The service checks for a cached token",
      explain: {
        new: "Tokens are valid for a few minutes, so a well-behaved service reuses one until it is about to expire, instead of asking for a new token on every call.",
        engineer: "Cache per (audience, scope). Refresh a little before `exp` (e.g. at 80 % of `expires_in`). There is no refresh token in this grant: just request a new token.",
      },
    },
    {
      id: "assertion",
      from: "svc",
      to: "svc",
      kind: "internal",
      label: "sign client assertion",
      title: "The service signs a short proof of identity",
      explain: {
        new: "Instead of sending a password (client secret), the service signs a small note with its private key: \"I am billing-service, this note is for the token endpoint, valid for 60 seconds\".",
        engineer:
          "`private_key_jwt` client authentication (RFC 7523, OIDC Core §9). Claims: `iss` = `sub` = client_id, `aud` = token endpoint, unique `jti`, short `exp`. The authorization server holds only the public key.",
        security: "A leaked client secret works for anyone, forever, until rotated. A private key can live in a [[KMS]] or HSM and never leave it.",
      },
      artefacts: [
        {
          kind: "jwt",
          label: "client_assertion (decoded)",
          value: CLIENT_ASSERTION,
          fields: {
            iss: "The client_id. Who is signing.",
            sub: "Also the client_id.",
            aud: "The token endpoint URL. Stops the assertion being replayed at another server.",
            jti: "Unique ID. The server remembers it until `exp` to block replays.",
            iat: "Issued at.",
            exp: "Very short lifetime: 60 seconds.",
            alg: "PS256 (RSA-PSS). ES256 is also common.",
            kid: "Which of the client's registered keys was used. Allows key rotation.",
            typ: "Token type.",
          },
        },
      ],
    },
    {
      id: "token-request",
      from: "svc",
      to: "idp",
      kind: "request",
      label: "POST /token grant_type=client_credentials",
      title: "The service asks for a token",
      explain: {
        new: "The service asks: \"give me a token to read invoices\" and attaches its signed proof.",
        engineer: "`grant_type=client_credentials`, `scope`, `client_assertion_type=urn:ietf:params:oauth:client-assertion-type:jwt-bearer` and the `client_assertion`.",
      },
      artefacts: [
        {
          kind: "http",
          label: "Request",
          value:
            "POST /token HTTP/1.1\nHost: idp.example.com\nContent-Type: application/x-www-form-urlencoded\n\ngrant_type=client_credentials&scope=invoices%3Aread\n&client_assertion_type=urn%3Aietf%3Aparams%3Aoauth%3Aclient-assertion-type%3Ajwt-bearer\n&client_assertion=" +
            CLIENT_ASSERTION.slice(0, 40) +
            "…",
        },
      ],
    },
    {
      id: "token-validate",
      from: "idp",
      to: "idp",
      kind: "internal",
      label: "verify assertion + allowed scopes",
      title: "The authorization server authenticates the service",
      explain: {
        new: "The server checks the signature with the public key it has on file for billing-service, and checks billing-service is actually allowed to read invoices.",
        engineer: "Verify signature against the client's registered JWKS, `iss`/`sub` = client_id, `aud` = own token endpoint, `exp` not passed, `jti` unseen. Grant only the intersection of requested and allowed scopes.",
      },
      checks: [
        "assertion signature matches the client's registered key",
        "aud is this token endpoint",
        "jti not seen before, exp not passed",
        "client is allowed the requested scope",
      ],
    },
    {
      id: "token-response",
      from: "idp",
      to: "svc",
      kind: "response",
      label: "200 {access_token, expires_in: 300}",
      title: "The service receives an access token",
      explain: {
        new: "A short-lived token, only for the Invoices API, only for reading.",
        engineer: "No `refresh_token` and no `id_token`: there is no user. `sub` is the client itself.",
      },
      artefacts: [
        {
          kind: "jwt",
          label: "Access token (decoded)",
          value: M2M_TOKEN,
          fields: {
            sub: "The service itself: no human user in this flow.",
            client_id: "Same as sub here.",
            aud: "Only valid at the Invoices API.",
            scope: "Least privilege: read only.",
            exp: "5 minutes.",
            iss: "Issuer.",
            iat: "Issued at.",
            jti: "Token ID.",
            alg: "Signature algorithm.",
            kid: "Signing key ID.",
            typ: "`at+jwt`: an access token.",
          },
        },
      ],
    },
    {
      id: "api-call",
      from: "svc",
      to: "api",
      kind: "request",
      label: "GET /invoices Bearer …",
      title: "The service calls the API",
      explain: {
        new: "The service presents the token. The API checks it was issued for **this** API before trusting it.",
        engineer: "Standard bearer token validation: signature via JWKS, `iss`, `aud` = own identifier, `exp`, then scope.",
        security: "If the API skips the `aud` check, a token issued for any other API in the company is accepted here. See *Break it*.",
      },
      checks: ["signature valid (JWKS)", "aud is https://invoices.example.com", "exp not passed", "scope includes invoices:read"],
    },
    {
      id: "api-response",
      from: "api",
      to: "svc",
      kind: "response",
      label: "200 [invoices]",
      title: "The API answers",
      explain: {
        new: "Access granted for exactly what the token allows.",
        engineer: "Log `client_id` and `jti` with the request for audit.",
      },
    },
  ],
  breaks: [
    {
      id: "no-audience",
      title: "API does not check the audience",
      change: "The Invoices API validates the signature and expiry, but not `aud`.",
      removeChecks: { "api-call": ["aud is https://invoices.example.com"] },
      extraActors: [{ id: "attacker", label: "Hacked service", role: "Low-value, compromised", kind: "attacker" }],
      insert: [
        {
          after: "api-response",
          steps: [
            {
              id: "atk-replay",
              from: "attacker",
              to: "api",
              kind: "request",
              label: "Bearer <token for newsletter API>",
              title: "A token for another API is replayed here",
              attack: true,
              explain: {
                new: "A small, poorly protected service (say, the newsletter sender) is hacked. Its tokens were only meant for the newsletter API, but the Invoices API accepts them too, because they are signed by the same company IdP.",
                engineer: "Token with `aud: https://newsletter.example.com` presented to the Invoices API. Signature, issuer and expiry are all valid.",
              },
            },
          ],
        },
      ],
      outcome: "One compromised service can reach every API in the company that trusts the same IdP. The blast radius is the whole estate.",
      fix: "Every API checks `aud` against its own identifier and rejects everything else. Scopes alone are not enough if names overlap between APIs.",
      refs: [{ label: "RFC 9068 §4 (validating JWT access tokens)", url: "https://www.rfc-editor.org/rfc/rfc9068#section-4" }],
    },
  ],
  refs: [
    { label: "RFC 6749 §4.4", url: "https://www.rfc-editor.org/rfc/rfc6749#section-4.4" },
    { label: "RFC 7523 (JWT client authentication)", url: "https://www.rfc-editor.org/rfc/rfc7523" },
  ],
};
