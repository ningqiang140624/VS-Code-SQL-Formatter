# Security Policy

## Supported versions

Only the latest released version receives security fixes.

| Version | Supported |
| --- | --- |
| 0.1.x | Yes |

## Reporting a vulnerability

Please report security issues privately through GitHub Security Advisories on
<https://github.com/ningqiang140624/VS-Code-SQL-Formatter/security/advisories/new>
instead of opening a public issue.

Include the extension version, VS Code / VSCodium version, and reproduction steps.
You can expect an initial response within 7 days.

## Scope notes

- The extension works fully offline: it makes no network requests and has no telemetry.
- It executes no workspace code and does not spawn external processes. `sqlkit.format.paramTypes.custom[].key`
  is a user-supplied configuration expression evaluated with `new Function` in the extension host; only configure
  values you trust.
- The extension declares support for untrusted workspaces and virtual workspaces.
