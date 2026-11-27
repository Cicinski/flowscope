import type { Flow } from "../model";

export const scimLifecycle: Flow = {
  id: "scim-lifecycle",
  title: "Joiner and leaver: provisioning accounts with SCIM",
  category: "Identity lifecycle",
  level: "intermediate",
  summary:
    "Not a login at all, but just as important: how accounts get **created** in apps when someone joins and **disabled** when they leave. The HR system is the source of truth; the identity platform pushes changes to each app with [[SCIM]].",
  whereYouSeeIt:
    "Workday / SAP SuccessFactors → Entra ID / Okta → Slack, Salesforce, GitHub Enterprise. Joiner-mover-leaver ([[JML]]) processes and access audits.",
  actors: [
    { id: "hr", label: "HR system", kind: "store", role: "Source of truth" },
    { id: "idm", label: "Identity platform", kind: "idp", role: "SCIM client" },
    { id: "app", label: "SaaS app", kind: "app", role: "SCIM service provider" },
  ],
  steps: [
    {
      id: "hire",
      from: "hr",
      to: "idm",
      kind: "request",
      label: "event: new hire Jane Doe, Finance",
      title: "Joiner: HR records a new employee",
      explain: {
        new: "HR enters a new employee with a start date and department. That record drives everything else: nobody creates accounts by hand.",
        engineer: "Inbound provisioning (API, webhook, or scheduled import). The identity platform creates the core identity with a stable employee ID.",
      },
    },
    {
      id: "rules",
      from: "idm",
      to: "idm",
      kind: "internal",
      label: "map attributes, birthright access",
      title: "The platform decides what the new person gets",
      explain: {
        new: "Rules decide which apps and groups a new Finance employee gets on day one (\"birthright\" access). Anything extra must be requested and approved.",
        engineer: "Attribute mapping (HR fields → SCIM schema), username generation, role/group rules by department and job code.",
      },
    },
    {
      id: "create",
      from: "idm",
      to: "app",
      kind: "request",
      label: "POST /scim/v2/Users",
      title: "Create the account in the app",
      explain: {
        new: "The identity platform calls the app's SCIM API: \"create this user\". The format is standard, so the same code works for hundreds of apps.",
        engineer: "RFC 7644 §3.3. Authenticated with an OAuth bearer token scoped to provisioning. `externalId` links back to the HR record.",
        security: "The SCIM token can create admin accounts in the app. Treat it as a privileged credential: short-lived if possible, stored in a vault, never shared between apps.",
      },
      checks: ["bearer token is valid for provisioning", "request matches the SCIM User schema", "userName is unique"],
      artefacts: [
        {
          kind: "http",
          label: "Request",
          value:
            "POST /scim/v2/Users HTTP/1.1\nHost: app.example.com\nAuthorization: Bearer <provisioning token>\nContent-Type: application/scim+json\n\n" +
            JSON.stringify(
              {
                schemas: ["urn:ietf:params:scim:schemas:core:2.0:User"],
                externalId: "E-10442",
                userName: "jane.doe@example.com",
                name: { givenName: "Jane", familyName: "Doe" },
                emails: [{ value: "jane.doe@example.com", primary: true }],
                active: true,
              },
              null,
              2,
            ),
        },
      ],
    },
    {
      id: "created",
      from: "app",
      to: "idm",
      kind: "response",
      label: "201 Created {id}",
      title: "The app confirms and returns its own ID",
      explain: {
        new: "The app answers with its own internal ID for Jane. The platform stores it so it can update or disable exactly this account later.",
        engineer: "Store the mapping `externalId E-10442 ↔ app id 2819c223`. All later operations use the app's `id`.",
      },
      artefacts: [{ kind: "json", label: "Response body (excerpt)", value: JSON.stringify({ id: "2819c223-7f76-453a-919d-413861904646", userName: "jane.doe@example.com", active: true, meta: { resourceType: "User", created: "2026-11-27T09:15:00Z" } }, null, 2) }],
    },
    {
      id: "leave",
      from: "hr",
      to: "idm",
      kind: "request",
      label: "event: Jane leaves (termination)",
      title: "Leaver: HR records the termination",
      explain: {
        new: "Months later, Jane leaves. This is the step that matters most for security: every account she has must be switched off, quickly.",
        engineer: "Termination date reached (or immediate for dismissals). The platform disables the core identity and kills its own sessions first.",
      },
    },
    {
      id: "disable",
      from: "idm",
      to: "app",
      kind: "request",
      label: "PATCH /Users/2819c223 active=false",
      title: "Disable the account in the app",
      explain: {
        new: "The platform tells the app: \"deactivate this account\". Disabling (instead of deleting) keeps the data for audit and handover.",
        engineer: "RFC 7644 §3.5.2 PATCH. Retry with backoff on failure and alert if it keeps failing: a silent failure leaves an orphaned, active account.",
      },
      artefacts: [
        {
          kind: "json",
          label: "PATCH body",
          value: JSON.stringify({ schemas: ["urn:ietf:params:scim:api:messages:2.0:PatchOp"], Operations: [{ op: "replace", path: "active", value: false }] }, null, 2),
        },
      ],
    },
    {
      id: "app-disable",
      from: "app",
      to: "app",
      kind: "internal",
      label: "disable + revoke sessions & tokens",
      title: "The app disables the user and ends their sessions",
      explain: {
        new: "The app blocks future logins **and** ends any session or API token Jane still has open. Otherwise a browser left open at home keeps working.",
        engineer: "Set `active=false`, revoke sessions, refresh tokens, personal access tokens and API keys owned by the user.",
      },
      checks: ["account is marked inactive", "existing sessions are revoked", "refresh tokens and personal API tokens are revoked"],
    },
    {
      id: "disabled",
      from: "app",
      to: "idm",
      kind: "response",
      label: "200 OK",
      title: "Confirmed: evidence for the auditors",
      explain: {
        new: "The platform records when each app confirmed the change. Auditors will ask: \"when did this leaver lose access, everywhere?\"",
        engineer: "Log the timestamp per target system; reconcile periodically (`GET /Users?filter=active eq true`) to catch drift.",
      },
    },
  ],
  breaks: [
    {
      id: "sessions-survive",
      title: "Disable the account but keep its sessions",
      change: "The app sets `active=false` but does not revoke existing sessions or tokens.",
      removeChecks: { "app-disable": ["existing sessions are revoked", "refresh tokens and personal API tokens are revoked"] },
      extraActors: [{ id: "attacker", label: "Former employee", kind: "attacker" }],
      insert: [
        {
          after: "disabled",
          steps: [
            {
              id: "atk-still-in",
              from: "attacker",
              to: "app",
              kind: "request",
              label: "API call with personal token",
              title: "The leaver still has access",
              attack: true,
              explain: {
                new: "Jane's laptop still has an open session, and a script she wrote uses a personal API token. Both keep working: they were never tied to the login that is now blocked.",
                engineer: "Long-lived sessions (days) and personal access tokens are checked against their own store, not the user's `active` flag.",
              },
            },
          ],
        },
      ],
      outcome: "The dashboard says \"deprovisioned\", but the former employee can still read and change data. A classic audit finding and insider-threat risk.",
      fix: "On deactivation, revoke every credential the user owns, check `active` on every token use, and use [[CAEP]] / Shared Signals so the IdP can tell apps to end sessions immediately.",
    },
  ],
  refs: [
    { label: "RFC 7643 SCIM core schema", url: "https://www.rfc-editor.org/rfc/rfc7643" },
    { label: "RFC 7644 SCIM protocol", url: "https://www.rfc-editor.org/rfc/rfc7644" },
  ],
};
