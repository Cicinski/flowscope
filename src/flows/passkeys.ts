import type { Flow } from "../model";
import { base64url } from "../lib/encode";

export const RP_ID = "webshop.example.com";
export const ORIGIN = "https://webshop.example.com";
/** SHA-256(RP_ID) in hex: the first 32 bytes of authenticatorData. Verified in tests. */
export const RP_ID_HASH = "545de34b47acd5896d6c24d177d2fd7d5a26330ae92b50cfa339425fc672f990";

export const REG_CHALLENGE = "q3Z8xV1mB0dL5tR9wE2yH6uK4oP7sA0c";
export const LOGIN_CHALLENGE = "Jf2mT8kQ5vX0nB3wZ7cR1yL6hD9pE4sG";
export const CREDENTIAL_ID = "Xk3d9F2mQ8vB1tLzR7yW0pN5cH4sJ6aE";
export const USER_HANDLE = "dS0xNzI5NDg";

export const CREATION_OPTIONS = JSON.stringify(
  {
    rp: { id: RP_ID, name: "Webshop" },
    user: { id: USER_HANDLE, name: "jane.doe@example.com", displayName: "Jane Doe" },
    challenge: REG_CHALLENGE,
    pubKeyCredParams: [
      { type: "public-key", alg: -7 },
      { type: "public-key", alg: -257 },
    ],
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
    attestation: "none",
    timeout: 120000,
  },
  null,
  2,
);

export const REG_CLIENT_DATA = JSON.stringify({ type: "webauthn.create", challenge: REG_CHALLENGE, origin: ORIGIN, crossOrigin: false });
export const LOGIN_CLIENT_DATA = JSON.stringify({ type: "webauthn.get", challenge: LOGIN_CHALLENGE, origin: ORIGIN, crossOrigin: false });

export const REQUEST_OPTIONS = JSON.stringify({ challenge: LOGIN_CHALLENGE, rpId: RP_ID, userVerification: "required", allowCredentials: [], timeout: 120000 }, null, 2);

const CLIENT_DATA_FIELDS = {
  type: "Which ceremony: `webauthn.create` (registration) or `webauthn.get` (sign-in).",
  challenge: "The server's random challenge, copied by the browser. Must match what the server issued for this session.",
  origin: "Filled in **by the browser**, not by the page. A phishing site cannot fake it.",
  crossOrigin: "Whether the call came from an iframe on another origin.",
};

export const passkeys: Flow = {
  id: "passkeys",
  title: "Passkeys: register and sign in (WebAuthn)",
  category: "Passwordless",
  level: "intermediate",
  summary:
    "Instead of a password, the user's device makes a key pair for this one website. The site stores only the **public** key. To sign in, the device signs a fresh challenge after a fingerprint, face or PIN. Nothing reusable is ever sent, and the key only works on the real site, so it cannot be phished.",
  whereYouSeeIt:
    "Google, Apple, Microsoft, GitHub, PayPal and most banks now offer passkeys. Synced passkeys live in iCloud Keychain, Google Password Manager or 1Password; device-bound ones on security keys and Windows Hello.",
  actors: [
    { id: "user", label: "Jane", kind: "user" },
    { id: "auth", label: "Authenticator", kind: "device", role: "Phone / Windows Hello" },
    { id: "browser", label: "Browser", kind: "browser", role: "WebAuthn client" },
    { id: "rp", label: "Webshop", kind: "app", role: "Relying Party (RP)" },
  ],
  steps: [
    {
      id: "reg-options",
      from: "browser",
      to: "rp",
      kind: "request",
      label: "POST /passkeys/register/options",
      title: "Registration: Jane asks to add a passkey",
      explain: {
        new: "Jane is signed in the old way and clicks **Create a passkey**. The webshop prepares the request.",
        engineer: "Registration should happen in an authenticated (ideally recently re-authenticated) session, so an attacker cannot add their own passkey to Jane's account.",
      },
    },
    {
      id: "reg-challenge",
      from: "rp",
      to: "browser",
      kind: "response",
      label: "200 PublicKeyCredentialCreationOptions",
      title: "The webshop sends a challenge and its requirements",
      explain: {
        new: "The webshop sends a random challenge and says what it wants: a key for `webshop.example.com`, unlocked by fingerprint, face or PIN.",
        engineer: "Store the challenge in the session (single use). `residentKey: required` makes it a discoverable credential (a passkey); `userVerification: required` demands biometrics or PIN.",
      },
      artefacts: [
        {
          kind: "json",
          label: "Creation options",
          value: CREATION_OPTIONS,
          fields: {
            rp: "The relying party ID: the domain the key will be locked to.",
            user: "An opaque, random user handle (never an email), plus names for the account picker.",
            challenge: "Random, single-use. Stops replay of old registrations.",
            pubKeyCredParams: "Accepted algorithms: -7 = ES256, -257 = RS256.",
            authenticatorSelection: "Discoverable credential + user verification = a passkey.",
            attestation: "`none`: the site does not need proof of which device model made the key.",
          },
        },
      ],
    },
    {
      id: "reg-create",
      from: "browser",
      to: "auth",
      kind: "request",
      label: "navigator.credentials.create()",
      title: "The browser asks the authenticator to make a key",
      explain: {
        new: "The browser checks the page really is on `webshop.example.com`, then asks the phone or laptop to make a new key for it.",
        engineer: "The browser enforces that `rp.id` is the page's origin or a registrable suffix of it, and passes `rpId` plus a hash of `clientDataJSON` to the authenticator.",
        security: "This browser check is the heart of phishing resistance: a page on another domain cannot ask for a key for `webshop.example.com`.",
      },
    },
    {
      id: "reg-verify",
      from: "user",
      to: "auth",
      kind: "human",
      label: "fingerprint / face / PIN",
      title: "Jane unlocks her authenticator",
      explain: {
        new: "Jane touches the fingerprint sensor. The fingerprint never leaves the device: it only unlocks it.",
        engineer: "User verification (UV). The authenticator sets the UV flag in `authenticatorData`.",
      },
    },
    {
      id: "reg-keygen",
      from: "auth",
      to: "auth",
      kind: "internal",
      label: "new key pair for webshop.example.com",
      title: "The authenticator makes a new key pair",
      explain: {
        new: "The device makes a brand-new key pair used **only** for this website. The private key stays inside the device (or in the encrypted passkey sync of the platform).",
        engineer: "Stores the credential with `rpId` and `user.id`. Returns credential ID, public key (COSE) and `authenticatorData`.",
      },
    },
    {
      id: "reg-return",
      from: "auth",
      to: "browser",
      kind: "response",
      label: "credential id + public key + authenticatorData",
      title: "The authenticator hands back the public key",
      explain: {
        new: "Only the public half comes out. It is safe to share: it can check signatures, not make them.",
        engineer: "`attestationObject` = { fmt: \"none\", authData }. `authData` = rpIdHash ‖ flags ‖ signCount ‖ attested credential data.",
      },
      artefacts: [
        {
          kind: "text",
          label: "authenticatorData (decoded)",
          value: `rpIdHash   ${RP_ID_HASH}\nflags      0x45  (UP=1, UV=1, AT=1)\nsignCount  0\naaguid     00000000-0000-0000-0000-000000000000\ncredId     ${CREDENTIAL_ID}\npublicKey  COSE EC2 P-256 (kty 2, alg -7, x …, y …)`,
          fields: {
            rpIdHash: "SHA-256 of `webshop.example.com`. Proves which site the key was made for.",
            flags: "UP = user present, UV = user verified, AT = a new credential follows.",
            signCount: "0: synced passkeys usually do not use a counter.",
            aaguid: "Authenticator model. All zeros with `attestation: none`.",
          },
        },
      ],
    },
    {
      id: "reg-submit",
      from: "browser",
      to: "rp",
      kind: "request",
      label: "POST /passkeys/register {clientDataJSON, attestationObject}",
      title: "The browser sends the new credential to the webshop",
      explain: {
        new: "The browser sends the public key, together with a note it wrote itself saying which page asked and which challenge it answered.",
        engineer: "`clientDataJSON` is base64url-encoded; the server must parse it, not trust the page's JavaScript.",
      },
      artefacts: [
        { kind: "json", label: "clientDataJSON (decoded)", value: REG_CLIENT_DATA, fields: CLIENT_DATA_FIELDS },
        {
          kind: "http",
          label: "Request body (excerpt)",
          value: `{\n  "id": "${CREDENTIAL_ID}",\n  "type": "public-key",\n  "response": {\n    "clientDataJSON": "${base64url(REG_CLIENT_DATA)}",\n    "attestationObject": "o2NmbXRkbm9uZWdhdHRTdG10oGhhdXRoRGF0YVjF…"\n  }\n}`,
        },
      ],
    },
    {
      id: "reg-validate",
      from: "rp",
      to: "rp",
      kind: "internal",
      label: "verify + store public key",
      title: "The webshop checks and stores the public key",
      explain: {
        new: "The webshop checks this answers its own challenge, came from its own website, and that Jane unlocked the device. Then it saves the public key with her account.",
        engineer: "W3C WebAuthn §7.1. Store credential ID, public key, signCount, transports and a friendly name; let users list and revoke passkeys.",
      },
      checks: [
        "type is webauthn.create",
        "challenge matches the one stored in the session",
        "origin is exactly https://webshop.example.com",
        "rpIdHash is SHA-256 of webshop.example.com",
        "UP and UV flags are set",
        "credential ID not already registered",
      ],
    },
    {
      id: "login-options",
      from: "browser",
      to: "rp",
      kind: "request",
      label: "POST /passkeys/login/options",
      title: "Sign-in, days later: the webshop sends a fresh challenge",
      explain: {
        new: "Days later, on the sign-in page. No username, no password: Jane just picks **Sign in with a passkey**.",
        engineer: "Discoverable credentials allow an empty `allowCredentials`: the authenticator shows the passkeys it has for this site.",
      },
      artefacts: [{ kind: "json", label: "Request options (response body)", value: REQUEST_OPTIONS }],
    },
    {
      id: "login-get",
      from: "browser",
      to: "auth",
      kind: "request",
      label: "navigator.credentials.get()",
      title: "The browser asks for a signature",
      explain: {
        new: "The browser asks the authenticator: \"sign this challenge with your key for `webshop.example.com`\".",
        engineer: "The browser again enforces the `rpId` against the page origin and builds `clientDataJSON`.",
      },
    },
    {
      id: "login-verify",
      from: "user",
      to: "auth",
      kind: "human",
      label: "fingerprint / face / PIN",
      title: "Jane unlocks her authenticator again",
      explain: {
        new: "One touch. This replaces both the password and the SMS code.",
        engineer: "Two factors in one gesture: possession (the key) and inherence or knowledge (the unlock).",
      },
    },
    {
      id: "login-sign",
      from: "auth",
      to: "auth",
      kind: "internal",
      label: "sign(authenticatorData ‖ SHA-256(clientDataJSON))",
      title: "The authenticator signs",
      explain: {
        new: "The device signs a fingerprint of the challenge and the website's address with the private key.",
        engineer: "The signature covers `authenticatorData` (incl. rpIdHash and flags) concatenated with the hash of `clientDataJSON` (incl. challenge and origin).",
      },
    },
    {
      id: "login-return",
      from: "auth",
      to: "browser",
      kind: "response",
      label: "assertion (signature, userHandle)",
      title: "The authenticator returns the signature",
      explain: {
        new: "A one-time signature that only fits this challenge on this website.",
        engineer: "`authenticatorData`, `signature`, `userHandle` (tells the server which account) and the credential ID.",
      },
    },
    {
      id: "login-submit",
      from: "browser",
      to: "rp",
      kind: "request",
      label: "POST /passkeys/login {authenticatorData, clientDataJSON, signature}",
      title: "The browser sends the signed answer",
      explain: {
        new: "The browser sends the signature and its own note about the page and challenge.",
        engineer: "The server looks up the credential ID, checks it belongs to `userHandle`, then verifies.",
      },
      artefacts: [{ kind: "json", label: "clientDataJSON (decoded)", value: LOGIN_CLIENT_DATA, fields: CLIENT_DATA_FIELDS }],
    },
    {
      id: "login-validate",
      from: "rp",
      to: "rp",
      kind: "internal",
      label: "verify signature with stored public key",
      title: "The webshop verifies the signature",
      explain: {
        new: "The webshop checks the signature with the public key it saved at registration. If it fits, only Jane's device could have made it.",
        engineer: "W3C WebAuthn §7.2. Mark the challenge used. Check signCount only if non-zero (synced passkeys report 0).",
      },
      checks: [
        "credential ID is registered and belongs to the userHandle",
        "type is webauthn.get",
        "challenge matches the one stored for this session, single use",
        "origin is exactly https://webshop.example.com",
        "rpIdHash is SHA-256 of webshop.example.com",
        "UP and UV flags are set",
        "signature valid with the stored public key",
      ],
    },
    {
      id: "login-done",
      from: "rp",
      to: "browser",
      kind: "response",
      label: "200 Set-Cookie: session",
      title: "Jane is signed in",
      explain: {
        new: "Signed in. The webshop holds no password that could leak, and nothing Jane sent can be reused.",
        engineer: "Record `amr: [\"hwk\", \"user\"]` (or `swk` for synced keys) so later steps can see how she authenticated.",
      },
    },
  ],
  breaks: [
    {
      id: "phishing",
      title: "A phishing site tries to use the passkey (and fails)",
      change: "Nothing is weakened. A lookalike site tries the same trick that works against passwords and SMS codes.",
      extraActors: [{ id: "attacker", label: "Phishing site", role: "webshop-example.co", kind: "attacker" }],
      insert: [
        {
          after: "login-options",
          steps: [
            {
              id: "atk-lure",
              from: "attacker",
              to: "browser",
              kind: "response",
              label: "lookalike page calls credentials.get({rpId: webshop.example.com})",
              title: "Jane lands on a convincing fake",
              explain: {
                new: "Jane clicked a link to `webshop-example.co`, a perfect copy of the sign-in page. It asks for her passkey for the real webshop.",
                engineer: "The page calls `navigator.credentials.get()` with the victim site's `rpId`, hoping to relay the assertion.",
              },
            },
            {
              id: "atk-refused",
              from: "browser",
              to: "attacker",
              kind: "response",
              label: "SecurityError: rpId does not match origin",
              title: "The browser refuses",
              explain: {
                new: "The browser sees the page is not on `webshop.example.com` and refuses to ask for that key at all. Jane is never even shown a prompt for the real site's passkey.",
                engineer: "The `rpId` must equal the caller's effective domain or a registrable suffix of it. Even if a proxy got an assertion, `origin` in `clientDataJSON` would say `webshop-example.co`.",
              },
            },
          ],
        },
      ],
      outcome: "Nothing goes wrong. Unlike passwords, one-time codes and push approvals, a passkey cannot be used on the wrong website, however convincing it looks.",
      fix: "Nothing to fix: this is why passkeys are called phishing-resistant. Keep the server's origin and rpIdHash checks: they cover non-browser clients and misconfigured related origins.",
      refs: [{ label: "WebAuthn §13.4.9 (phishing resistance)", url: "https://www.w3.org/TR/webauthn-3/#sctn-validating-origin" }],
    },
    {
      id: "no-challenge-check",
      title: "Server does not check the challenge",
      change: "The webshop verifies the signature but does not check that the signed challenge is the one it issued for this session.",
      removeChecks: { "login-validate": ["challenge matches the one stored for this session, single use"] },
      extraActors: [{ id: "attacker", label: "Attacker", role: "Has an old login request", kind: "attacker" }],
      insert: [
        {
          after: "login-done",
          steps: [
            {
              id: "atk-get",
              from: "attacker",
              to: "attacker",
              kind: "internal",
              label: "old assertion from a HAR file / malware",
              title: "The attacker has a copy of an earlier sign-in",
              explain: {
                new: "A copy of Jane's sign-in request leaked: a support HAR file, a debugging proxy, or malware that recorded it.",
                engineer: "The assertion's signature is genuinely Jane's; only its challenge is stale.",
              },
            },
            {
              id: "atk-replay",
              from: "attacker",
              to: "rp",
              kind: "request",
              label: "POST /passkeys/login (replayed assertion)",
              title: "The replay is accepted",
              explain: {
                new: "The webshop checks the signature (valid!) but not whether it answers today's challenge. The attacker is signed in as Jane.",
                engineer: "The challenge is the only thing that makes each assertion unique. Without the check, a passkey assertion is a replayable bearer credential.",
              },
            },
          ],
        },
      ],
      outcome: "A phishing-resistant credential becomes replayable. Strong cryptography, defeated by one missing comparison.",
      fix: "Store the challenge server side, compare it exactly, and delete it after one use (and on expiry). Use a maintained WebAuthn server library rather than hand-written verification.",
      refs: [{ label: "WebAuthn §7.2 step 12", url: "https://www.w3.org/TR/webauthn-3/#sctn-verifying-assertion" }],
    },
  ],
  refs: [
    { label: "W3C Web Authentication Level 3", url: "https://www.w3.org/TR/webauthn-3/" },
    { label: "passkeys.dev", url: "https://passkeys.dev/" },
    { label: "FIDO Alliance: passkeys", url: "https://fidoalliance.org/passkeys/" },
  ],
};
