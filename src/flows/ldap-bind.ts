import type { Flow } from "../model";

export const ldapBind: Flow = {
  id: "ldap-bind",
  title: "LDAP login: search, then bind as the user",
  category: "Enterprise directory",
  level: "intermediate",
  summary:
    "Many internal apps check passwords against the company directory (Active Directory, OpenLDAP) themselves. The app finds the user's entry with a service account, then tries to **bind** (log in to LDAP) as that user with the typed password. Simple, and full of sharp edges.",
  whereYouSeeIt:
    "Jenkins, Grafana, GitLab, VPN concentrators, Wi-Fi (RADIUS), printers, legacy intranet apps, and Keycloak's LDAP user federation. The usual first step before moving an app to SSO.",
  actors: [
    { id: "browser", label: "Browser", kind: "browser" },
    { id: "app", label: "Intranet app", kind: "app", role: "LDAP client" },
    { id: "ldap", label: "Directory", kind: "store", role: "LDAP server (AD/OpenLDAP)" },
  ],
  steps: [
    {
      id: "login",
      from: "browser",
      to: "app",
      kind: "request",
      label: "POST /login username=jdoe password=…",
      title: "The user types their network username and password",
      explain: {
        new: "Jane types her usual company username and password into the intranet app's own login form. The app does not store passwords: it asks the directory.",
        engineer: "The app receives the plaintext password: unavoidable with LDAP authentication, and the main reason to move to SSO.",
      },
    },
    {
      id: "service-bind",
      from: "app",
      to: "ldap",
      kind: "request",
      label: "LDAPS bind cn=svc-intranet",
      title: "The app connects as its own service account",
      explain: {
        new: "The app first logs in to the directory with its own account, so it is allowed to search for users.",
        engineer: "Simple bind over LDAPS (636) or StartTLS (389 upgraded). The service account needs read access to user entries only.",
        security: "A simple bind sends the password in the clear inside the LDAP message: without TLS, anyone on the network path can read it.",
      },
      checks: ["connection is LDAPS / StartTLS with a verified certificate", "service account credentials valid"],
    },
    {
      id: "service-bound",
      from: "ldap",
      to: "app",
      kind: "response",
      label: "bindResponse success (0)",
      title: "The directory accepts the service account",
      explain: {
        new: "The directory says: \"OK, you are svc-intranet\".",
        engineer: "`resultCode 0 (success)`.",
      },
    },
    {
      id: "escape",
      from: "app",
      to: "app",
      kind: "internal",
      label: "validate input, escape for LDAP filter",
      title: "The app prepares a safe search",
      explain: {
        new: "Before searching, the app makes sure the typed username cannot change the meaning of the search, the same way apps must guard against SQL injection.",
        engineer: "RFC 4515 escaping of `*`, `(`, `)`, `\\` and NUL in filter values; reject empty passwords now (see next steps).",
      },
      checks: ["LDAP special characters in the username are escaped (RFC 4515)", "password is not empty"],
    },
    {
      id: "search",
      from: "app",
      to: "ldap",
      kind: "request",
      label: "search (&(objectClass=user)(sAMAccountName=jdoe))",
      title: "The app looks up the user's entry",
      explain: {
        new: "The app asks the directory: \"which entry belongs to jdoe?\". It needs the entry's full name (DN) to try her password.",
        engineer: "Search base `ou=people,dc=corp,dc=example,dc=com`, scope subtree, size limit 2 (exactly one match expected).",
      },
      artefacts: [
        {
          kind: "text",
          label: "SearchRequest",
          value: "baseObject  ou=people,dc=corp,dc=example,dc=com\nscope       wholeSubtree\nfilter      (&(objectClass=user)(sAMAccountName=jdoe))\nattributes  dn, memberOf, userAccountControl\nsizeLimit   2",
          fields: {
            filter: "Built from the typed username. If not escaped, the user controls the filter.",
            sizeLimit: "2, so the app can detect ambiguous matches instead of picking the first.",
          },
        },
      ],
    },
    {
      id: "entry",
      from: "ldap",
      to: "app",
      kind: "response",
      label: "entry CN=Jane Doe,OU=People,… memberOf …",
      title: "The directory returns Jane's entry",
      explain: {
        new: "The directory returns Jane's entry: her full name in the directory and her groups.",
        engineer: "Exactly one entry expected; anything else is a failed login.",
      },
      artefacts: [
        {
          kind: "text",
          label: "SearchResultEntry",
          value: "dn: CN=Jane Doe,OU=People,DC=corp,DC=example,DC=com\nmemberOf: CN=intranet-users,OU=Groups,DC=corp,DC=example,DC=com\nmemberOf: CN=finance,OU=Groups,DC=corp,DC=example,DC=com\nuserAccountControl: 512",
          fields: { dn: "Distinguished name: the entry's full path. Used for the bind.", memberOf: "Groups, used for authorization.", userAccountControl: "512 = normal enabled account." },
        },
      ],
    },
    {
      id: "user-bind",
      from: "app",
      to: "ldap",
      kind: "request",
      label: "bind CN=Jane Doe,… with typed password",
      title: "The app tries the password by binding as Jane",
      explain: {
        new: "The app tries to log in to the directory **as Jane**, with the password she typed. If the directory accepts it, the password is right.",
        engineer: "Simple bind with the user's DN and password on a separate connection (or re-bind), so the service account's connection is not left authenticated as the user.",
      },
      checks: ["password matches the directory", "account enabled, not locked, password not expired"],
    },
    {
      id: "user-bound",
      from: "ldap",
      to: "app",
      kind: "response",
      label: "bindResponse success (0)",
      title: "The directory accepts the password",
      explain: {
        new: "Success: Jane typed the right password.",
        engineer: "`resultCode 0`. Failures are `49 invalidCredentials`, with AD sub-codes (52e bad password, 775 locked, 532 expired).",
      },
    },
    {
      id: "authorize",
      from: "app",
      to: "app",
      kind: "internal",
      label: "member of intranet-users? → create session",
      title: "The app checks groups and creates a session",
      explain: {
        new: "Having the right password is not enough: the app also checks Jane is in the group allowed to use it, then creates a [[session]].",
        engineer: "Authorization from `memberOf` (or a nested-group query, e.g. AD's `LDAP_MATCHING_RULE_IN_CHAIN`).",
      },
      checks: ["user is in intranet-users"],
    },
    {
      id: "done",
      from: "app",
      to: "browser",
      kind: "response",
      label: "302 /home + Set-Cookie",
      title: "Jane is logged in",
      explain: {
        new: "Jane is in. From here on the app uses its own session cookie.",
        engineer: "Clear the password from memory; never log it.",
      },
    },
  ],
  breaks: [
    {
      id: "empty-password",
      title: "Empty passwords are not rejected",
      change: "The app passes whatever password it receives straight to the bind, including an empty one.",
      removeChecks: { escape: ["password is not empty"] },
      extraActors: [{ id: "attacker", label: "Attacker", role: "Knows a username", kind: "attacker" }],
      insert: [
        {
          after: "done",
          steps: [
            {
              id: "atk-login",
              from: "attacker",
              to: "app",
              kind: "request",
              label: "POST /login username=ceo password=",
              title: "The attacker logs in with an empty password",
              explain: {
                new: "The attacker types the CEO's username and leaves the password field empty.",
                engineer: "The app finds the CEO's DN and binds with that DN and an empty password.",
              },
            },
            {
              id: "atk-unauth-bind",
              from: "ldap",
              to: "app",
              kind: "response",
              label: "bindResponse success (unauthenticated bind)",
              title: "The directory says \"success\"",
              explain: {
                new: "LDAP treats \"a name but no password\" as an *anonymous* login, and many servers answer **success**. The app reads success as \"password correct\" and logs the attacker in as the CEO.",
                engineer: "RFC 4513 §5.1.2 unauthenticated bind: a DN with an empty password. Servers should reject it, but many allow it by default.",
              },
            },
          ],
        },
      ],
      outcome: "Anyone can log in as anyone, knowing only a username. A real, repeatedly found bug in LDAP-based logins.",
      fix: "Reject empty passwords before binding, and disable unauthenticated binds on the server (AD: `dSHeuristics`; OpenLDAP: no `allow bind_anon_cred`). Better: move the app to SSO so it never sees passwords.",
      refs: [{ label: "RFC 4513 §5.1.2 (unauthenticated bind)", url: "https://www.rfc-editor.org/rfc/rfc4513#section-5.1.2" }],
    },
    {
      id: "plain-ldap",
      title: "Plain LDAP on port 389, no TLS",
      change: "The app talks to the directory over unencrypted LDAP.",
      removeChecks: { "service-bind": ["connection is LDAPS / StartTLS with a verified certificate"] },
      extraActors: [{ id: "attacker", label: "Network sniffer", role: "Compromised server", kind: "attacker" }],
      insert: [
        {
          after: "user-bind",
          steps: [
            {
              id: "atk-sniff",
              from: "attacker",
              to: "attacker",
              kind: "internal",
              label: "capture port 389: svc-intranet + jdoe passwords",
              title: "Passwords cross the network in the clear",
              explain: {
                new: "A compromised machine on the same network segment captures traffic. Every simple bind contains a password in plain text: the service account's, and every user who logs in.",
                engineer: "Simple bind `authentication: simple <password>` is readable in Wireshark. The service account usually never changes its password.",
              },
            },
          ],
        },
      ],
      outcome: "Every user's domain password, and the service account's, collected passively. Domain passwords open far more than this one app.",
      fix: "Require LDAPS or StartTLS with certificate validation, enforce LDAP signing and channel binding on domain controllers, and monitor for simple binds over 389.",
      refs: [{ label: "Microsoft: LDAP channel binding and signing", url: "https://learn.microsoft.com/troubleshoot/windows-server/active-directory/enable-ldap-signing-in-windows-server" }],
    },
  ],
  refs: [
    { label: "RFC 4511 (LDAP protocol)", url: "https://www.rfc-editor.org/rfc/rfc4511" },
    { label: "RFC 4513 (LDAP authentication)", url: "https://www.rfc-editor.org/rfc/rfc4513" },
    { label: "OWASP LDAP Injection Prevention", url: "https://cheatsheetseries.owasp.org/cheatsheets/LDAP_Injection_Prevention_Cheat_Sheet.html" },
  ],
};
