# flowscope

**See what really happens in the backend during identity flows, one step at a time.**

Live at **https://flowscope.cicinski.dev**

flowscope is an interactive web tool for people new to identity and access management: junior IAM and backend engineers, developers wiring up login for the first time, and support or security analysts who need to understand what happens behind a login, a token call or a provisioning event.

Pick a flow, press **Next**, and watch it play out on a sequence diagram:

- **Who talks to whom**: every arrow is a real request, response, browser redirect or internal check.
- **What is actually sent**: the real HTTP messages, URLs split into parameters, JWTs decoded claim by claim, SAML XML, SCIM JSON, with every field explained.
- **What each side checks**: the list of validations the receiving backend must do before it continues (signature, `aud`, `state`, PKCE, `InResponseTo`, object ownership…).
- **Three levels of explanation** per step: *New to this* (plain language), *Engineer* (exact parameters and spec rules), *Security* (the attack this step prevents).
- **Break it**: switch off one protection and see the attack it was stopping (login CSRF, code interception, XML signature wrapping, `alg: none`, BOLA/IDOR, session fixation, device-code phishing, and more).
- **Glossary**: dotted terms open a plain-language definition.

## Flows

| Category | Flow | Break-it scenarios |
|---|---|---|
| Basics | Password + MFA login with a session cookie | session fixation; no rate limiting / MFA |
| OAuth 2.0 & OIDC | OpenID Connect login (authorization code + PKCE) | skip `state` (login CSRF); drop PKCE (code interception) |
| OAuth 2.0 & OIDC | Service-to-service access (client credentials, `private_key_jwt`) | API skips the audience check |
| OAuth 2.0 & OIDC | Refresh tokens with rotation and reuse detection | rotation turned off |
| OAuth 2.0 & OIDC | Device authorization grant (TV / CLI) | device-code phishing |
| SAML 2.0 | SP-initiated SSO (Redirect + POST bindings) | skip signature validation; XML signature wrapping |
| Authorization | What an API checks before it answers (JWT validation, scopes, policy engine) | accept `alg: none`; skip the per-object check (BOLA) |
| Identity lifecycle | Joiner and leaver with SCIM | account disabled but sessions survive |

Coming next: SAML IdP-initiated SSO and logout, OIDC logout, FAPI 2.0 (PAR + DPoP), token exchange, CIBA, step-up, passkeys, Kerberos.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # flow content + artefact tests
npm run build      # static site in dist/
```

The build is a static site with no backend, no tracking and no network access (its Content Security Policy sets `connect-src 'none'`). It works from any sub-path, so it can be hosted on the portfolio site or opened offline.

Keyboard: <kbd>→</kbd>/<kbd>←</kbd> step, <kbd>Space</kbd> play, <kbd>1</kbd>/<kbd>2</kbd>/<kbd>3</kbd> explanation level, <kbd>b</kbd> cycle break-it scenarios. Every step has a shareable URL, e.g. `#/oidc-code-pkce/8?break=no-pkce`.

## Deploy (Cloudflare Pages)

The site is a Git-connected Cloudflare Pages project: every push to `main` is built and deployed by Cloudflare (no GitHub Actions needed).

| Setting | Value |
|---|---|
| Project | `flowscope` (`flowscope-d30.pages.dev`) |
| Production branch | `main` |
| Build command | `npm run build` |
| Output directory | `dist` |
| Node version | from `.node-version` (22) |
| Custom domain | `flowscope.cicinski.dev` (CNAME → `flowscope-d30.pages.dev`) |

Security headers (CSP with `connect-src 'none'` and `frame-ancestors 'none'`, HSTS, no referrer) come from [public/_headers](public/_headers).

To check a build exactly as Cloudflare will serve it, headers included:

```bash
npm run build && npx wrangler pages dev dist
```

## Adding a flow

Flows are data, not code. Create `src/flows/<id>.ts` exporting a `Flow` (see [src/model.ts](src/model.ts)) and add it to [src/flows/index.ts](src/flows/index.ts). Text supports `` `code` ``, `**bold**`, `*italic*` and `[[glossary term]]`.

The tests check every flow automatically:

- actors and steps reference each other correctly, and every actor is used;
- every step has a beginner and an engineer explanation;
- every glossary link resolves;
- every sample JWT decodes and **every claim is explained**; every URL parameter is explained;
- break-it scenarios only remove checks that exist;
- the artefacts are real, not just plausible: the PKCE challenge is the SHA-256 of the verifier, the `SAMLRequest` inflates to the AuthnRequest shown, the ID token's `nonce` and `aud` match the authorization request, the SAML response's `InResponseTo` and signature reference match.

Sample tokens carry a placeholder signature and the UI says so; they are for reading, not for use.

## License

GPL-3.0-or-later, like samlscope.
