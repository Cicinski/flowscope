import type { Flow } from "../model";

export const deviceCode: Flow = {
  id: "device-code",
  title: "Logging in on a TV or CLI (device authorization grant)",
  category: "OAuth 2.0 & OpenID Connect",
  level: "intermediate",
  summary:
    "For devices with no browser or no keyboard. The device shows a short code; the user approves it on their phone or laptop; meanwhile the device keeps asking \"approved yet?\" until tokens arrive.",
  whereYouSeeIt:
    "Smart-TV streaming apps, game consoles, `az login --use-device-code`, `gh auth login`, AWS CLI SSO, IoT devices.",
  actors: [
    { id: "device", label: "TV app", kind: "device", role: "Client, no keyboard" },
    { id: "user", label: "User", kind: "user" },
    { id: "phone", label: "Phone browser", kind: "browser" },
    { id: "idp", label: "Auth server", kind: "idp", role: "Authorization server" },
  ],
  steps: [
    {
      id: "device-auth",
      from: "device",
      to: "idp",
      kind: "request",
      label: "POST /device_authorization",
      title: "The device asks to start a login",
      explain: {
        new: "Typing a password with a TV remote is painful and unsafe. Instead, the TV asks the server for a pair of codes.",
        engineer: "RFC 8628 §3.1: `client_id` and `scope`. The device is a public client.",
      },
      artefacts: [
        { kind: "http", label: "Request", value: "POST /device_authorization HTTP/1.1\nHost: idp.example.com\nContent-Type: application/x-www-form-urlencoded\n\nclient_id=tv-app&scope=openid%20profile%20offline_access" },
      ],
    },
    {
      id: "codes",
      from: "idp",
      to: "device",
      kind: "response",
      label: "200 {device_code, user_code}",
      title: "The server returns two codes",
      explain: {
        new: "A long secret **device code** that the TV keeps to itself, and a short **user code** that a human can type.",
        engineer: "`device_code` (high entropy, secret), `user_code` (short, unambiguous characters), `verification_uri`, `expires_in`, and the polling `interval`.",
      },
      artefacts: [
        {
          kind: "json",
          label: "Response body",
          value: JSON.stringify(
            {
              device_code: "GmRhmhcxhwAzkoEqiMEg_DnyEysNkuNhszIySk9eS",
              user_code: "WDJB-MJHT",
              verification_uri: "https://idp.example.com/device",
              verification_uri_complete: "https://idp.example.com/device?user_code=WDJB-MJHT",
              expires_in: 900,
              interval: 5,
            },
            null,
            2,
          ),
          fields: {
            device_code: "Secret. Only the TV uses it, to poll for tokens.",
            user_code: "Short code the user types on their phone. Consonants only to avoid confusing characters.",
            verification_uri: "Where the user goes.",
            verification_uri_complete: "Same URL with the code included, usually shown as a QR code.",
            expires_in: "15 minutes to finish.",
            interval: "Seconds the TV must wait between polls.",
          },
        },
      ],
    },
    {
      id: "show",
      from: "device",
      to: "user",
      kind: "human",
      label: "shows URL + WDJB-MJHT (QR)",
      title: "The TV shows the code",
      explain: {
        new: "The TV screen says: \"Go to idp.example.com/device and enter WDJB-MJHT\", often with a QR code.",
        engineer: "Display both the URI and the code; the QR encodes `verification_uri_complete`.",
      },
    },
    {
      id: "enter",
      from: "phone",
      to: "idp",
      kind: "request",
      label: "GET /device, enter code, login",
      title: "The user approves on their phone",
      explain: {
        new: "On the phone, the user opens the page, logs in normally (with MFA), types or scans the code, and sees \"TV app wants access to your profile: allow?\".",
        engineer: "The verification page authenticates the user and binds their approval to the `user_code`. It must show which client is asking.",
        security: "The user should be told to **only enter codes they see on their own device**. See *Break it* for why.",
      },
      checks: ["user is authenticated (with MFA)", "user_code exists and is not expired", "user explicitly confirms the client and scopes"],
    },
    {
      id: "poll-pending",
      from: "device",
      to: "idp",
      kind: "request",
      label: "POST /token device_code (poll)",
      title: "Meanwhile, the TV polls",
      explain: {
        new: "Every 5 seconds the TV asks: \"has the user approved yet?\"",
        engineer: "`grant_type=urn:ietf:params:oauth:grant-type:device_code&device_code=…&client_id=tv-app`. Responses until approval: `authorization_pending`, or `slow_down` (add 5 s to the interval).",
      },
      checks: ["device_code is valid and not expired", "client polls no faster than the interval"],
      artefacts: [{ kind: "json", label: "Response while waiting (400)", value: JSON.stringify({ error: "authorization_pending" }, null, 2) }],
    },
    {
      id: "tokens",
      from: "idp",
      to: "device",
      kind: "response",
      label: "200 {access_token, refresh_token}",
      title: "Approved: the TV receives tokens",
      explain: {
        new: "After the user approves, the next poll returns tokens. The TV is logged in, and the user never typed a password on it.",
        engineer: "Standard token response. `offline_access` scope gives a refresh token so the TV stays logged in.",
      },
    },
  ],
  breaks: [
    {
      id: "device-code-phishing",
      title: "Device code phishing (a real attack, no bug required)",
      change: "Nothing is misconfigured: the attacker abuses the flow as designed.",
      extraActors: [{ id: "attacker", label: "Attacker", kind: "attacker" }],
      insert: [
        {
          after: "codes",
          steps: [
            {
              id: "atk-phish",
              from: "attacker",
              to: "user",
              kind: "human",
              label: "email: \"enter WDJB-MJHT to view the invoice\"",
              title: "The attacker started the flow and sends the code to the victim",
              attack: true,
              explain: {
                new: "The attacker ran the first step themselves, so *they* hold the device code. They email the victim: \"To open the shared document, go to idp.example.com/device and enter WDJB-MJHT\". The page is the **real** login page, so nothing looks wrong.",
                engineer: "Used against Microsoft 365 tenants (Storm-2372, 2025). The victim's MFA does not help: they complete it themselves on the genuine IdP.",
              },
            },
          ],
        },
      ],
      outcome: "When the victim approves, the attacker's polling \"TV\" receives the victim's tokens, including a refresh token, with MFA satisfied.",
      fix: "Disable the device grant for users and apps that do not need it (e.g. Entra Conditional Access \"authentication flows\" policy), show clear warnings and the requesting location on the approval page, keep `expires_in` short, and alert on device-code logins.",
      refs: [{ label: "RFC 8628 §5.4 (remote phishing)", url: "https://www.rfc-editor.org/rfc/rfc8628#section-5.4" }],
    },
  ],
  refs: [{ label: "RFC 8628 Device Authorization Grant", url: "https://www.rfc-editor.org/rfc/rfc8628" }],
};
