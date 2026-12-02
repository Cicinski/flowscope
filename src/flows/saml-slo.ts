import type { Flow } from "../model";

export const LOGOUT_REQUEST_XML =
  '<samlp:LogoutRequest xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="_lr8b21f4c0" Version="2.0" IssueInstant="2026-11-27T17:30:00Z" Destination="https://idp.example.com/saml/slo"><saml:Issuer>https://hr.example.com/saml/metadata</saml:Issuer><saml:NameID Format="urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress">jane.doe@example.com</saml:NameID><samlp:SessionIndex>_sess42</samlp:SessionIndex></samlp:LogoutRequest>';

/** Raw DEFLATE + base64 of LOGOUT_REQUEST_XML (HTTP-Redirect binding). Verified in tests. */
export const LOGOUT_REQUEST_DEFLATED =
  "fZFbS8NAEIX/Stj35maxMjTBQhEC1QcrPvhSxuzURvYSdybQn+82sVAVfdud8509c9glozU9bPybH+SRPgZiSY7WOIZRqdQQHHjkjsGhJQZpYbu630CZ5tAHL771Rl1Y/ncgMwXpvFNJs67UzoSb17LYz9tcJc8UOCqVimCUmQdqHAs6iaO8vJ4VxaxcPBULuMohz19Uso7bdg5ldB1EeoYs63Sf0hFtbyhtvc1OS2VsvKqXpyOMD4f6jB/Cb9qSoEbBZXbpmOwPsVOzTu58sCh/ly3SYpx0erYfUSCLnVlpHYhZ1e/oKNWebi/Cv+KmhCmuh23EY7/GaTrWO463eTmBP7Tz8Ntf1p8=";

export const IDP_LOGOUT_REQUEST_XML = `<samlp:LogoutRequest xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion"
    ID="_lr2d77e9a1" Version="2.0" IssueInstant="2026-11-27T17:30:01Z" Destination="https://expenses.example.com/saml/slo">
  <saml:Issuer>https://idp.example.com/saml/metadata</saml:Issuer>
  <saml:NameID Format="urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress">jane.doe@example.com</saml:NameID>
  <samlp:SessionIndex>_sess42</samlp:SessionIndex>
</samlp:LogoutRequest>`;

export const LOGOUT_RESPONSE_XML = `<samlp:LogoutResponse xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion"
    ID="_lp5a0c3e92" InResponseTo="_lr8b21f4c0" Version="2.0" IssueInstant="2026-11-27T17:30:03Z" Destination="https://hr.example.com/saml/slo">
  <saml:Issuer>https://idp.example.com/saml/metadata</saml:Issuer>
  <samlp:Status><samlp:StatusCode Value="urn:oasis:names:tc:SAML:2.0:status:Success"/></samlp:Status>
</samlp:LogoutResponse>`;

const SIG_FIELDS = {
  SigAlg: "Signature algorithm (RSA-SHA256). With the Redirect binding the signature is not inside the XML: it covers the query string itself.",
  Signature: "Base64 signature over `SAMLRequest=…&RelayState=…&SigAlg=…` exactly as they appear in the URL. Sample value, not a real signature.",
};

export const samlSlo: Flow = {
  id: "saml-slo",
  title: "SAML 2.0 single logout (front-channel)",
  category: "SAML 2.0",
  level: "advanced",
  summary:
    "Signing out of one app should sign you out of **every** app you reached through the same IdP login. In SAML [[single logout]] the IdP passes logout messages from app to app **through the browser**, one redirect at a time.",
  whereYouSeeIt:
    "Shared or kiosk computers in hospitals, banks and call centres, where \"log out\" must really mean out of everything. Also a common source of support tickets: one broken app in the chain stops the whole logout.",
  actors: [
    { id: "browser", label: "Browser", kind: "browser" },
    { id: "hr", label: "HR portal", kind: "app", role: "SP that starts logout" },
    { id: "idp", label: "Corporate IdP", kind: "idp", role: "Session authority" },
    { id: "exp", label: "Expense app", kind: "app", role: "Another SP, same login" },
  ],
  steps: [
    {
      id: "click",
      from: "browser",
      to: "hr",
      kind: "request",
      label: "POST /logout",
      title: "The user clicks \"Log out\" in the HR portal",
      explain: {
        new: "Jane signed in this morning once, and used both the HR portal and the Expense app. Now she clicks **Log out** in the HR portal and expects to be logged out of both.",
        engineer: "A POST with a CSRF token, not a GET: a logout link that any page can trigger is a nuisance attack (forced logout).",
      },
    },
    {
      id: "hr-local",
      from: "hr",
      to: "hr",
      kind: "internal",
      label: "end local session, build LogoutRequest",
      title: "The HR portal ends its own session and tells the IdP",
      explain: {
        new: "The HR portal deletes its own [[session]] first (so even if the rest fails, this app is logged out), then writes a note to the IdP: \"Jane's login number 42 is over\".",
        engineer:
          "`<LogoutRequest>` with a fresh `ID`, the `NameID` and `SessionIndex` saved from the original assertion. Remember the ID to check `InResponseTo` on the reply.",
      },
      artefacts: [{ kind: "xml", label: "LogoutRequest", value: LOGOUT_REQUEST_XML }],
    },
    {
      id: "to-idp",
      from: "hr",
      to: "browser",
      kind: "redirect",
      label: "302 → IdP /saml/slo?SAMLRequest=…&Signature=…",
      title: "The request travels to the IdP through the browser",
      explain: {
        new: "Just like at login, the message rides in the URL of a redirect. This time it is signed, because a fake logout message could log people out at will.",
        engineer: "HTTP-Redirect [[SAML binding]]: DEFLATE + base64 in `SAMLRequest`, signature in `SigAlg` and `Signature`. SAML requires logout messages to be signed.",
      },
      artefacts: [
        {
          kind: "url",
          label: "Location header",
          value:
            "https://idp.example.com/saml/slo?SAMLRequest=" +
            encodeURIComponent(LOGOUT_REQUEST_DEFLATED) +
            "&RelayState=%2Fbye&SigAlg=" +
            encodeURIComponent("http://www.w3.org/2001/04/xmldsig-more#rsa-sha256") +
            "&Signature=ZXhhbXBsZS1zaWduYXR1cmUtbm90LXZhbGlk",
          fields: {
            SAMLRequest: "The compressed LogoutRequest from the previous step.",
            RelayState: "Where to send the user when the whole logout is done.",
            ...SIG_FIELDS,
          },
        },
      ],
    },
    {
      id: "idp-receive",
      from: "browser",
      to: "idp",
      kind: "request",
      label: "GET /saml/slo?SAMLRequest=…",
      title: "The IdP checks the logout request",
      explain: {
        new: "The IdP checks the note really comes from the HR portal and refers to a login it knows about.",
        engineer: "Verify the query-string signature with the certificate in the HR portal's [[metadata]]. Look up the IdP session by `NameID` + `SessionIndex`.",
      },
      checks: [
        "signature over the query string is valid (HR portal's certificate)",
        "Issuer is a known SP",
        "NameID and SessionIndex match an IdP session",
        "Destination is this SLO endpoint",
      ],
    },
    {
      id: "idp-plan",
      from: "idp",
      to: "idp",
      kind: "internal",
      label: "who else shares session _sess42? → Expense app",
      title: "The IdP works out which other apps must be told",
      explain: {
        new: "The IdP remembers every app it sent Jane to during this login. The Expense app is on the list, so it must be told too.",
        engineer: "The IdP keeps, per session, the SPs that received an assertion and their `SessionIndex`. It notifies each one that supports SLO (from its metadata `SingleLogoutService`).",
      },
    },
    {
      id: "to-exp",
      from: "idp",
      to: "browser",
      kind: "redirect",
      label: "302 → Expense /saml/slo?SAMLRequest=…",
      title: "The IdP sends the browser on to the Expense app",
      explain: {
        new: "The browser is bounced to the Expense app with a new, IdP-signed logout note. This is the *front-channel*: every hop needs the browser tab to stay open.",
        engineer: "A new LogoutRequest, issued by the IdP, with the Expense app's `SessionIndex`.",
        security: "If the user closes the tab now, the Expense app never hears about the logout and its session stays alive. Front-channel logout is best effort by design.",
      },
      artefacts: [{ kind: "xml", label: "LogoutRequest (decoded)", value: IDP_LOGOUT_REQUEST_XML }],
    },
    {
      id: "exp-receive",
      from: "browser",
      to: "exp",
      kind: "request",
      label: "GET /saml/slo?SAMLRequest=…",
      title: "The Expense app ends Jane's session",
      explain: {
        new: "The Expense app checks the note is signed by the IdP, finds Jane's session from this morning's login and deletes it.",
        engineer: "Verify the signature with the IdP's certificate, then delete the local session(s) holding this `NameID` + `SessionIndex`.",
      },
      checks: [
        "LogoutRequest signature is valid (IdP's certificate)",
        "NameID and SessionIndex match a local session",
        "local session for this SessionIndex is deleted",
      ],
    },
    {
      id: "exp-reply",
      from: "exp",
      to: "browser",
      kind: "redirect",
      label: "302 → IdP ?SAMLResponse=… (Success)",
      title: "The Expense app reports back",
      explain: {
        new: "The Expense app sends the browser back to the IdP with a signed \"done\".",
        engineer: "LogoutResponse with `InResponseTo` = the IdP's request ID and `Status` Success (or PartialLogout).",
      },
    },
    {
      id: "idp-done",
      from: "browser",
      to: "idp",
      kind: "request",
      label: "GET /saml/slo?SAMLResponse=…",
      title: "The IdP ends its own session",
      explain: {
        new: "Every app has answered, so the IdP ends Jane's login at the IdP too. Next time, she has to type her password again.",
        engineer: "Delete the IdP session and its SSO cookie. If any SP failed or timed out, answer the initiator with `PartialLogout`, not `Success`.",
      },
      checks: ["LogoutResponse InResponseTo matches the IdP's request", "all participating SPs answered"],
    },
    {
      id: "idp-reply",
      from: "idp",
      to: "browser",
      kind: "redirect",
      label: "302 → HR /saml/slo?SAMLResponse=…",
      title: "The IdP answers the HR portal",
      explain: {
        new: "The browser makes its last hop, back to the app where the user clicked **Log out**.",
        engineer: "LogoutResponse to the initiating SP, signed, with `InResponseTo` = `_lr8b21f4c0`.",
      },
      artefacts: [{ kind: "xml", label: "LogoutResponse (decoded)", value: LOGOUT_RESPONSE_XML }],
    },
    {
      id: "hr-done",
      from: "browser",
      to: "hr",
      kind: "request",
      label: "GET /saml/slo?SAMLResponse=…",
      title: "The HR portal confirms the logout",
      explain: {
        new: "The HR portal checks the answer matches the request it sent at the start.",
        engineer: "Verify signature and `InResponseTo`. On `PartialLogout`, tell the user to close the browser.",
      },
      checks: ["signature is valid (IdP's certificate)", "InResponseTo is _lr8b21f4c0", "Status is Success"],
    },
    {
      id: "bye",
      from: "hr",
      to: "browser",
      kind: "response",
      label: "200 \"You are signed out everywhere\"",
      title: "Jane is signed out of everything",
      explain: {
        new: "One click logged Jane out of the HR portal, the Expense app and the IdP. On a shared computer, the next person cannot continue as her.",
        engineer: "Show an honest message: \"signed out of all apps\" only on `Success`.",
      },
    },
  ],
  breaks: [
    {
      id: "sp-ignores-logout",
      title: "Expense app acknowledges logout but keeps its session",
      change: "The Expense app answers \"Success\" to the IdP but never deletes its local session (a very common integration bug).",
      removeChecks: { "exp-receive": ["local session for this SessionIndex is deleted"] },
      extraActors: [{ id: "attacker", label: "Next kiosk user", role: "Same shared computer", kind: "attacker" }],
      insert: [
        {
          after: "bye",
          steps: [
            {
              id: "atk-open",
              from: "attacker",
              to: "exp",
              kind: "request",
              label: "GET /claims (same browser, Jane's cookie)",
              title: "The next person at the kiosk opens the Expense app",
              explain: {
                new: "Jane walked away believing she was logged out. The next person at the shared computer opens the Expense app from the browser history.",
                engineer: "The browser still sends `exp_session`; the server-side session still exists.",
              },
            },
            {
              id: "atk-in",
              from: "exp",
              to: "attacker",
              kind: "response",
              label: "200 Jane's expense claims",
              title: "The Expense app still treats them as Jane",
              explain: {
                new: "They can read Jane's claims, change bank details for reimbursement, or submit claims in her name.",
                engineer: "Everyone upstream (HR portal, IdP) behaved correctly; one SP broke the chain.",
              },
            },
          ],
        },
      ],
      outcome: "\"Single logout\" is only as strong as the weakest app in the chain. Users and auditors believe sessions ended when they did not.",
      fix: "Test SLO end to end for every SP during onboarding. Keep SP sessions short, use back-channel (server-to-server) logout or Shared Signals ([[CAEP]]) where supported, and tell users to close the browser on shared machines.",
      refs: [{ label: "SAML 2.0 Profiles §4.4 (Single Logout)", url: "https://docs.oasis-open.org/security/saml/v2.0/saml-profiles-2.0-os.pdf" }],
    },
    {
      id: "unsigned-logout",
      title: "Expense app accepts unsigned logout requests",
      change: "The Expense app processes any LogoutRequest, signed or not.",
      removeChecks: { "exp-receive": ["LogoutRequest signature is valid (IdP's certificate)"] },
      extraActors: [{ id: "attacker", label: "Malicious page", role: "Any website", kind: "attacker" }],
      insert: [
        {
          after: "bye",
          steps: [
            {
              id: "atk-img",
              from: "attacker",
              to: "browser",
              kind: "response",
              label: "<img src=\"expenses…/saml/slo?SAMLRequest=…\">",
              title: "A web page embeds a fake logout request",
              explain: {
                new: "Any web page Jane visits can include an invisible image whose address is the Expense app's logout endpoint with a forged, unsigned request.",
                engineer: "The Redirect binding is a plain GET, so any cross-site request reaches it.",
              },
            },
            {
              id: "atk-logout",
              from: "browser",
              to: "exp",
              kind: "request",
              label: "GET /saml/slo?SAMLRequest=<forged>",
              title: "The Expense app logs Jane out, again and again",
              explain: {
                new: "Each time the page loads, Jane is thrown out of the Expense app, maybe in the middle of submitting a claim. In a call centre or trading floor, forced logouts stop work.",
                engineer: "Forced logout (logout CSRF). The forged request can also target other users if the SP trusts `NameID` without a session match.",
              },
            },
          ],
        },
      ],
      outcome: "Anyone can end anyone's sessions. It is denial of service rather than account takeover, but it disrupts work and hides other attacks (users get used to re-logging in).",
      fix: "Require and verify signatures on every LogoutRequest and LogoutResponse, and match `NameID` + `SessionIndex` to an existing session.",
    },
  ],
  refs: [
    { label: "SAML 2.0 Profiles §4.4 (Single Logout)", url: "https://docs.oasis-open.org/security/saml/v2.0/saml-profiles-2.0-os.pdf" },
    { label: "SAML 2.0 Core §3.7 (LogoutRequest)", url: "https://docs.oasis-open.org/security/saml/v2.0/saml-core-2.0-os.pdf" },
  ],
};
