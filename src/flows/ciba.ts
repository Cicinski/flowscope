import type { Flow } from "../model";
import { sampleJwt, T0 } from "../lib/encode";

export const AUTH_REQ_ID = "1c266114-a1be-4252-8ad1-04986c5b9ac1";
export const BINDING_MESSAGE = "Call ref 4821";

export const CIBA_ID_TOKEN = sampleJwt(
  { alg: "PS256", typ: "JWT", kid: "as-2026-11" },
  {
    iss: "https://as.bank.example",
    sub: "cust-55102",
    aud: "callcentre-app",
    iat: T0 + 95,
    exp: T0 + 95 + 300,
    auth_time: T0 + 88,
    acr: "urn:bank:loa:sca",
    amr: ["hwk", "face"],
    "urn:openid:params:jwt:claim:auth_req_id": AUTH_REQ_ID,
  },
);

export const ciba: Flow = {
  id: "ciba",
  title: "CIBA: approve a login on your phone",
  category: "Advanced OAuth",
  level: "advanced",
  summary:
    "Client-initiated backchannel authentication ([[CIBA]]). The app that needs the login is **not** on the user's device: a call-centre agent, a shop till, a smart speaker. The bank pushes a request to the user's phone, and the user approves it there.",
  whereYouSeeIt:
    "Bank call centres verifying callers, in-store payments, approving a transfer started by someone else, AI agents asking a human for permission (project 09). Part of FAPI and open banking in Brazil and the UK.",
  actors: [
    { id: "user", label: "Customer", kind: "user" },
    { id: "agent", label: "Call-centre app", kind: "app", role: "Consumption device" },
    { id: "as", label: "Bank auth server", kind: "idp", role: "OpenID Provider" },
    { id: "phone", label: "Banking app", kind: "device", role: "Authentication device" },
  ],
  steps: [
    {
      id: "call",
      from: "user",
      to: "agent",
      kind: "human",
      label: "phones the bank, gives customer number",
      title: "The customer phones the bank",
      explain: {
        new: "Jane calls her bank to raise her card limit. The agent needs to be sure it is really Jane, without asking for her password or a code over the phone (both can be phished).",
        engineer: "The consumption device (the agent's app) has an identifier for the user (`login_hint`) but no way to authenticate her itself.",
      },
    },
    {
      id: "bc-authorize",
      from: "agent",
      to: "as",
      kind: "request",
      label: "POST /bc-authorize login_hint, binding_message",
      title: "The agent's app asks the bank to authenticate Jane remotely",
      explain: {
        new: "The agent's app asks the bank's identity server: \"please confirm with this customer, on her own phone, that she is on the line\". It includes a short reference the agent will read out.",
        engineer: "CIBA backchannel authentication endpoint. Client authenticated (`private_key_jwt`). `binding_message` is shown on both devices so the user can link them.",
      },
      artefacts: [
        {
          kind: "http",
          label: "Request",
          value:
            "POST /bc-authorize HTTP/1.1\nHost: as.bank.example\nContent-Type: application/x-www-form-urlencoded\n\n" +
            "scope=openid%20limits%3Awrite&login_hint=cust-55102\n&binding_message=Call%20ref%204821&acr_values=urn%3Abank%3Aloa%3Asca\n" +
            "&client_assertion_type=urn%3Aietf%3Aparams%3Aoauth%3Aclient-assertion-type%3Ajwt-bearer&client_assertion=eyJhbGciOi…",
          fields: {
            login_hint: "Who to authenticate. Could also be an email, a phone number or a signed `login_hint_token`.",
            binding_message: "A short code shown on the agent's screen **and** on the customer's phone. The customer checks they match.",
            acr_values: "Strong customer authentication required.",
          },
        },
      ],
    },
    {
      id: "bc-validate",
      from: "as",
      to: "as",
      kind: "internal",
      label: "check client, resolve user, binding message",
      title: "The bank checks the request",
      explain: {
        new: "The bank checks which app is asking, finds Jane and her registered phone, and checks the reference to show is present.",
        engineer: "Validate client auth and scopes; resolve `login_hint` to exactly one user with a registered authentication device.",
      },
      checks: [
        "client authenticated and allowed to use CIBA",
        "login_hint resolves to exactly one customer",
        "binding_message present and shown on the phone",
        "customer has a registered authentication device",
      ],
    },
    {
      id: "bc-response",
      from: "as",
      to: "agent",
      kind: "response",
      label: "200 {auth_req_id, expires_in: 120, interval: 5}",
      title: "The bank returns a ticket number",
      explain: {
        new: "The bank answers immediately with a ticket number. The agent's app will use it to ask \"has she approved yet?\".",
        engineer: "Poll mode. (Ping mode calls the client back; push mode delivers tokens to the client directly.)",
      },
      artefacts: [{ kind: "json", label: "Response body", value: JSON.stringify({ auth_req_id: AUTH_REQ_ID, expires_in: 120, interval: 5 }, null, 2) }],
    },
    {
      id: "push",
      from: "as",
      to: "phone",
      kind: "request",
      label: "push: \"Call ref 4821: approve?\"",
      title: "Jane's phone shows the request",
      explain: {
        new: "Jane's banking app shows: \"Your bank is asking you to confirm a call. Reference: Call ref 4821\". The agent reads the same reference to her on the phone.",
        engineer: "Delivery via the banking app's push channel; the app fetches the request details from the server over an authenticated session.",
      },
    },
    {
      id: "poll-1",
      from: "agent",
      to: "as",
      kind: "request",
      label: "POST /token grant_type=ciba auth_req_id",
      title: "The agent's app asks whether Jane has approved",
      explain: {
        new: "While Jane looks at her phone, the agent's app asks the bank every few seconds.",
        engineer: "`grant_type=urn:openid:params:grant-type:ciba` with the `auth_req_id`. Respect `interval` or get `slow_down`.",
      },
    },
    {
      id: "pending",
      from: "as",
      to: "agent",
      kind: "response",
      label: "400 authorization_pending",
      title: "Not yet",
      explain: {
        new: "\"Still waiting for the customer.\"",
        engineer: "Same error codes as the device grant: `authorization_pending`, `slow_down`, `access_denied`, `expired_token`.",
      },
    },
    {
      id: "approve",
      from: "user",
      to: "phone",
      kind: "human",
      label: "references match → approve with Face ID",
      title: "Jane compares the reference and approves",
      explain: {
        new: "The reference on her phone matches what the agent said, so Jane knows this request belongs to **her** call. She approves with Face ID.",
        engineer: "Approval signs a challenge with a device-bound key, unlocked by biometrics: possession + inherence, i.e. SCA.",
        security: "The binding message is what stops *push bombing*: without it, Jane cannot tell this request from one an attacker triggered.",
      },
    },
    {
      id: "phone-confirm",
      from: "phone",
      to: "as",
      kind: "request",
      label: "approval signed with device key",
      title: "The phone sends the signed approval",
      explain: {
        new: "The banking app sends a signed \"yes\" to the bank.",
        engineer: "Signature with the key registered for this device; the server verifies it and marks the `auth_req_id` approved.",
      },
      checks: ["signature by the customer's registered device key", "approval is for this auth_req_id and not expired"],
    },
    {
      id: "poll-2",
      from: "agent",
      to: "as",
      kind: "request",
      label: "POST /token grant_type=ciba auth_req_id",
      title: "The agent's app asks again",
      explain: {
        new: "Five seconds later the agent's app asks again.",
        engineer: "Same request as before.",
      },
    },
    {
      id: "tokens",
      from: "as",
      to: "agent",
      kind: "response",
      label: "200 {id_token, access_token}",
      title: "The bank confirms: it is Jane",
      explain: {
        new: "This time the bank answers with proof that Jane approved, and a token to change her card limit.",
        engineer: "The ID token carries `urn:openid:params:jwt:claim:auth_req_id` so the client can tie it to its request.",
      },
      artefacts: [
        {
          kind: "jwt",
          label: "ID token (decoded)",
          value: CIBA_ID_TOKEN,
          fields: {
            iss: "The bank.",
            sub: "Jane.",
            aud: "The call-centre app.",
            iat: "Issued at.",
            exp: "Expiry.",
            auth_time: "When Jane approved.",
            acr: "Strong customer authentication.",
            amr: "Methods: hardware-bound key + face.",
            "urn:openid:params:jwt:claim:auth_req_id": "Ties this token to the CIBA request the agent made.",
            alg: "PS256.",
            typ: "JWT.",
            kid: "Signing key ID.",
          },
        },
      ],
    },
    {
      id: "verified",
      from: "agent",
      to: "agent",
      kind: "internal",
      label: "validate ID token → caller verified",
      title: "The agent sees \"caller verified\"",
      explain: {
        new: "The agent's screen turns green: verified. No security questions, nothing for a fraudster to overhear.",
        engineer: "Validate the ID token as usual, plus `auth_req_id` matches the request and `acr` meets the requirement.",
      },
      checks: ["ID token signature, iss, aud, exp valid", "auth_req_id claim matches the request", "acr is urn:bank:loa:sca"],
    },
  ],
  breaks: [
    {
      id: "no-binding-message",
      title: "No binding message: a generic \"Approve?\" prompt",
      change: "The bank sends a generic prompt (\"Approve sign-in?\") with no reference linking it to a specific call.",
      removeChecks: { "bc-validate": ["binding_message present and shown on the phone"] },
      extraActors: [{ id: "attacker", label: "Fraudster", role: "Calls bank and victim", kind: "attacker" }],
      insert: [
        {
          after: "verified",
          steps: [
            {
              id: "atk-call-victim",
              from: "attacker",
              to: "user",
              kind: "human",
              label: "\"This is your bank's fraud team, please approve the prompt\"",
              title: "The fraudster calls Jane, pretending to be the bank",
              explain: {
                new: "A week later, Jane gets a call: \"This is your bank's fraud team. We need to verify your account; please approve the request on your phone.\"",
                engineer: "Social engineering combined with a real request from the attacker's side.",
              },
            },
            {
              id: "atk-call-bank",
              from: "attacker",
              to: "agent",
              kind: "human",
              label: "calls the bank as Jane (customer number)",
              title: "At the same time, the fraudster calls the bank as Jane",
              explain: {
                new: "On another line, the fraudster calls the real bank, gives Jane's customer number (leaked in a data breach) and asks to add a new payee.",
                engineer: "The agent's app starts a CIBA request for Jane.",
              },
            },
            {
              id: "atk-approve",
              from: "user",
              to: "phone",
              kind: "human",
              label: "\"Approve sign-in?\" → approves",
              title: "Jane approves, because the prompt gives her no reason not to",
              explain: {
                new: "The prompt just says \"Approve sign-in?\". Jane was told to expect one, so she approves. The bank now believes the fraudster is Jane.",
                engineer: "A valid, strongly authenticated approval for the wrong session.",
              },
            },
          ],
        },
      ],
      outcome: "Strong authentication, wrongly bound: the customer approves the attacker's session. The same pattern drives MFA push-bombing attacks against workforce logins.",
      fix: "Always show a binding message on both sides and ask the user to compare it (or type it). Show what is being approved (\"add payee X\", not \"sign in\"), and rate-limit requests per customer.",
      refs: [{ label: "CIBA Core §7.1 (binding_message)", url: "https://openid.net/specs/openid-client-initiated-backchannel-authentication-core-1_0.html#auth_request" }],
    },
  ],
  refs: [
    { label: "OpenID Connect CIBA Core 1.0", url: "https://openid.net/specs/openid-client-initiated-backchannel-authentication-core-1_0.html" },
    { label: "FAPI CIBA profile", url: "https://openid.net/specs/openid-financial-api-ciba-ID1.html" },
  ],
};
