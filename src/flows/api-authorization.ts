import type { Flow } from "../model";
import { base64url, sampleJwt, T0 } from "../lib/encode";

export const PAYMENTS_TOKEN = sampleJwt(
  { alg: "RS256", typ: "at+jwt", kid: "idp-2026-11" },
  {
    iss: "https://idp.example.com",
    sub: "user-7731",
    aud: "https://payments.example.com",
    client_id: "banking-app",
    scope: "payments:read",
    iat: T0,
    exp: T0 + 300,
  },
);

export const ALG_NONE_TOKEN =
  base64url(JSON.stringify({ alg: "none", typ: "at+jwt" })) +
  "." +
  base64url(
    JSON.stringify({
      iss: "https://idp.example.com",
      sub: "admin",
      aud: "https://payments.example.com",
      scope: "payments:read payments:write",
      exp: T0 + 300,
    }),
  ) +
  ".";

export const apiAuthorization: Flow = {
  id: "api-authorization",
  title: "What an API checks before it answers",
  category: "Authorization",
  level: "intermediate",
  summary:
    "Login is only half the story. Every API call is a new decision: is this token genuine, is it meant for me, does it allow this action, and is **this** user allowed to touch **this** record? The last check is the one most often forgotten.",
  whereYouSeeIt:
    "Every REST or GraphQL backend, API gateways (Kong, Apigee, Azure APIM), service meshes, and policy engines like OPA, Cedar or OpenFGA.",
  actors: [
    { id: "client", label: "Banking app", kind: "app", role: "Client" },
    { id: "api", label: "Payments API", kind: "api", role: "Resource server" },
    { id: "idp", label: "Auth server", kind: "idp", role: "Authorization server" },
    { id: "pdp", label: "Policy engine", kind: "policy", role: "OPA, decision point" },
  ],
  steps: [
    {
      id: "request",
      from: "client",
      to: "api",
      kind: "request",
      label: "GET /accounts/ACC-42/payments",
      title: "A request arrives with a bearer token",
      explain: {
        new: "The app asks for the payments of account ACC-42 and attaches the user's access token.",
        engineer: "`Authorization: Bearer <JWT>`. Reject immediately if the header is missing or malformed (401).",
      },
      artefacts: [
        {
          kind: "http",
          label: "Request",
          value: "GET /accounts/ACC-42/payments HTTP/1.1\nHost: payments.example.com\nAuthorization: Bearer " + PAYMENTS_TOKEN.slice(0, 48) + "…",
        },
        {
          kind: "jwt",
          label: "Access token (decoded)",
          value: PAYMENTS_TOKEN,
          fields: {
            alg: "The API only accepts the algorithm it expects (RS256). Never trust this field to choose.",
            kid: "Selects the key from the IdP's JWKS.",
            typ: "`at+jwt`: an access token, not an ID token.",
            iss: "Must be the trusted IdP.",
            sub: "The user. Used for the ownership check later.",
            aud: "Must be this API.",
            client_id: "The app that obtained the token.",
            scope: "Coarse permission: can read payments in general.",
            iat: "Issued at.",
            exp: "Expiry.",
          },
        },
      ],
    },
    {
      id: "header-check",
      from: "api",
      to: "api",
      kind: "internal",
      label: "parse header: alg, kid",
      title: "Step 1: look at the token header (without trusting it)",
      explain: {
        new: "The token says which algorithm and key were used to sign it. The API reads this but does not let the token decide the rules: it only accepts the algorithm it was configured for.",
        engineer: "Allow-list algorithms (here `RS256`). Reject `none`, and reject HMAC algorithms when expecting RSA/EC (algorithm confusion: an attacker HMAC-signs with the public key).",
        security: "The famous `alg: none` and RS256→HS256 confusion bugs come from libraries that let the token header choose the verification algorithm.",
      },
      checks: ["alg is on the allow-list (RS256)", "kid is present"],
    },
    {
      id: "jwks",
      from: "api",
      to: "idp",
      kind: "request",
      label: "GET /.well-known/jwks.json (cached)",
      title: "Step 2: fetch the IdP's public keys",
      explain: {
        new: "To check the signature, the API needs the identity provider's public key. It downloads the key set once and caches it.",
        engineer: "[[JWKS]] URI from the IdP's discovery document. Cache for minutes to hours; on an unknown `kid`, refetch once (key rotation), with a rate limit.",
      },
    },
    {
      id: "jwks-response",
      from: "idp",
      to: "api",
      kind: "response",
      label: "200 {keys: [...]}",
      title: "The IdP returns its public keys",
      explain: {
        new: "Public keys can be shared freely: they can check signatures but not create them.",
        engineer: "Several keys may be listed during rotation; pick by `kid`.",
      },
      artefacts: [
        {
          kind: "json",
          label: "JWKS",
          value: JSON.stringify({ keys: [{ kty: "RSA", kid: "idp-2026-11", use: "sig", alg: "RS256", n: "0vx7agoebGcQSuu…", e: "AQAB" }] }, null, 2),
        },
      ],
    },
    {
      id: "validate",
      from: "api",
      to: "api",
      kind: "internal",
      label: "verify signature, iss, aud, exp",
      title: "Step 3: is the token genuine and meant for me? (authentication)",
      explain: {
        new: "The API checks the signature, who issued the token, that it is meant for the Payments API, and that it has not expired. Failing any of these means **401 Unauthorized**: \"I don't know who you are\".",
        engineer: "Signature with the JWKS key; `iss` exact match; `aud` contains own identifier; `exp`/`nbf` with ≤ 60 s clock skew; `typ` is `at+jwt`.",
      },
      checks: ["signature is valid with the IdP key", "iss is the trusted IdP", "aud is this API", "token is not expired"],
    },
    {
      id: "scope",
      from: "api",
      to: "api",
      kind: "internal",
      label: "scope payments:read?",
      title: "Step 4: does the token allow this kind of action? (coarse authorization)",
      explain: {
        new: "The token says *what kind* of thing the app may do: read payments. This endpoint reads payments, so this check passes. Failing it means **403 Forbidden**.",
        engineer: "Map endpoint + method to a required scope. Scopes describe what the **client** may do on the user's behalf; they say nothing about which records.",
      },
      checks: ["scope includes payments:read"],
    },
    {
      id: "pdp-query",
      from: "api",
      to: "pdp",
      kind: "request",
      label: "allow? {user, read, ACC-42}",
      title: "Step 5: may this user see this account? (fine-grained authorization)",
      explain: {
        new: "The crucial question: is user-7731 actually allowed to see account **ACC-42**? The API asks a policy engine, which knows who owns or has been granted access to which account.",
        engineer:
          "Externalised authorization: the API ([[PEP]]) sends subject, action, resource and context to the [[PDP]] (OPA, Cedar, OpenFGA). Rules can be [[RBAC]], [[ABAC]] or relationship-based.",
        security: "Missing this check is **BOLA / IDOR**, number one in the OWASP API Security Top 10. See *Break it*.",
      },
      artefacts: [
        {
          kind: "json",
          label: "Input to the policy engine",
          value: JSON.stringify(
            {
              input: {
                subject: { id: "user-7731", client_id: "banking-app", scopes: ["payments:read"] },
                action: "read",
                resource: { type: "account", id: "ACC-42" },
                context: { time: "2026-11-27T09:15:00Z", acr: "mfa" },
              },
            },
            null,
            2,
          ),
        },
      ],
    },
    {
      id: "pdp-eval",
      from: "pdp",
      to: "pdp",
      kind: "internal",
      label: "evaluate policy",
      title: "The policy engine evaluates the rules",
      explain: {
        new: "The engine checks its rules: the user owns the account, or has been given access to it (for example as an accountant for a company account).",
        engineer: "Rego example below. Policies are code: version-controlled, reviewed and unit-tested.",
      },
      checks: ["user owns ACC-42 or has a grant on it"],
      artefacts: [
        {
          kind: "text",
          label: "Policy (Rego)",
          value:
            'package payments\n\ndefault allow := false\n\nallow if {\n  input.action == "read"\n  "payments:read" in input.subject.scopes\n  data.accounts[input.resource.id].owner == input.subject.id\n}\n\nallow if {\n  input.action == "read"\n  some g in data.grants[input.subject.id]\n  g.account == input.resource.id\n}',
        },
      ],
    },
    {
      id: "pdp-decision",
      from: "pdp",
      to: "api",
      kind: "response",
      label: "{result: true}",
      title: "Decision: allow",
      explain: {
        new: "The engine answers yes or no. The API enforces it.",
        engineer: "Log the decision ID with the request: auditors ask \"why was this allowed\" months later.",
      },
    },
    {
      id: "response",
      from: "api",
      to: "client",
      kind: "response",
      label: "200 [payments of ACC-42]",
      title: "The API answers",
      explain: {
        new: "Only now does the API read from its database and return the data.",
        engineer: "Filter returned fields too (no internal fields, no other users' data in embedded objects).",
      },
    },
  ],
  breaks: [
    {
      id: "alg-none",
      title: "Accept alg: none",
      change: "The JWT library lets the token header choose the algorithm, and `none` is allowed.",
      removeChecks: { "header-check": ["alg is on the allow-list (RS256)"], validate: ["signature is valid with the IdP key"] },
      extraActors: [{ id: "attacker", label: "Attacker", kind: "attacker" }],
      insert: [
        {
          after: "@start",
          steps: [
            {
              id: "atk-none",
              from: "attacker",
              to: "api",
              kind: "request",
              label: "Bearer <alg:none, sub:admin>",
              title: "The attacker forges an unsigned token",
              attack: true,
              explain: {
                new: "The attacker writes their own token, says it is not signed, and makes themselves admin with write access. No key needed.",
                engineer: "Header `{\"alg\":\"none\"}`, empty signature segment. A library that honours the header skips verification entirely.",
              },
              artefacts: [
                {
                  kind: "jwt",
                  label: "Forged token (decoded)",
                  value: ALG_NONE_TOKEN,
                  fields: { alg: "`none`: no signature. Must always be rejected.", sub: "Whoever the attacker wants to be.", scope: "Whatever the attacker wants to do." },
                },
              ],
            },
          ],
        },
      ],
      outcome: "Anyone can be anyone. Complete authentication bypass for the API.",
      fix: "Configure the expected algorithm(s) on the verifier, never read it from the token. Use a maintained JWT library and test that `alg: none` and HS256-with-public-key are rejected.",
      refs: [{ label: "RFC 8725 (JWT best practices) §3.1", url: "https://www.rfc-editor.org/rfc/rfc8725#section-3.1" }],
    },
    {
      id: "bola",
      title: "Skip the per-object check (BOLA / IDOR)",
      change: "The API trusts the scope `payments:read` and returns whatever account ID is in the URL.",
      removeChecks: { "pdp-eval": ["user owns ACC-42 or has a grant on it"] },
      extraActors: [{ id: "attacker", label: "Another customer", kind: "attacker" }],
      insert: [
        {
          after: "response",
          steps: [
            {
              id: "atk-bola",
              from: "attacker",
              to: "api",
              kind: "request",
              label: "GET /accounts/ACC-43/payments",
              title: "Another customer changes the number in the URL",
              attack: true,
              explain: {
                new: "A legitimate customer, with a perfectly valid token, changes ACC-42 to ACC-43, ACC-44… and reads other people's payments.",
                engineer: "Valid token, correct audience, correct scope. Every check passes because none of them is about *which* account.",
              },
            },
          ],
        },
      ],
      outcome: "A data breach with valid credentials, no hacking tools and nothing unusual in the authentication logs. This is the most common API vulnerability.",
      fix: "Check ownership or relationship for every object on every request, in one place (a policy engine or a shared authorization layer), and test it with two users.",
      refs: [{ label: "OWASP API1:2023 BOLA", url: "https://owasp.org/API-Security/editions/2023/en/0xa1-broken-object-level-authorization/" }],
    },
  ],
  refs: [
    { label: "RFC 9068 JWT access tokens", url: "https://www.rfc-editor.org/rfc/rfc9068" },
    { label: "RFC 8725 JWT best practices", url: "https://www.rfc-editor.org/rfc/rfc8725" },
  ],
};
