# Single sign-on behind a reverse proxy

Streamystats can trust a reverse proxy that already authenticated the user
(Traefik ForwardAuth, oauth2-proxy, Authelia, ...) and sign them in without a
Jellyfin password.

## How it works

1. The proxy authenticates the browser and forwards each request with the
   user's **Jellyfin username** in a header (`SSO_USER_HEADER`) and a shared
   secret in `X-Streamystats-Sso-Secret`.
2. When there is no valid Streamystats session, the proxy middleware sends the
   browser to `/api/auth/sso`.
3. That route finds the Jellyfin user by name (case-insensitive) with the
   server's API key, starts a Quick Connect request, approves it for that user
   with the API key, and finishes the Quick Connect login. The browser gets a
   normal session and a real Jellyfin token for that user, bound to a new
   Jellyfin device.
4. If anything fails, the browser lands on the login page with
   `?sso=failed`, which shows the password form instead of retrying.

Quick Connect must be enabled on the Jellyfin server.

## Configuration

| Variable | Purpose |
|---|---|
| `SSO_USER_HEADER` | Header holding the Jellyfin username, e.g. `X-Auth-User`. |
| `SSO_PROXY_SECRET` | Shared secret the proxy sends in `X-Streamystats-Sso-Secret`. Generate with `openssl rand -hex 32`. |
| `SSO_LOGOUT_URL` | Optional. "Log out" sends the browser here, so the proxy's session ends too. Without it, logging out signs the user straight back in. |

Single sign-on stays off unless both `SSO_USER_HEADER` and `SSO_PROXY_SECRET`
are set. The secret matters: Streamystats is usually also reachable on its own
port, where anyone could send the user header. Requests without the right
secret are treated as if the header wasn't there.

## Traefik example

```yaml
http:
  middlewares:
    streamystats-sso-secret:
      headers:
        customRequestHeaders:
          X-Streamystats-Sso-Secret: "<SSO_PROXY_SECRET>"
  routers:
    streamystats:
      rule: "Host(`streamystats.example.com`)"
      service: streamystats
      # home-auth: a forwardAuth middleware whose authResponseHeaders
      # include X-Auth-User, so a client can't supply its own.
      middlewares: [home-auth, streamystats-sso-secret]
    # API clients (Streamyfin, scripts) authenticate with Jellyfin tokens and
    # can't do a browser login. Let /api through, except the sign-on route.
    streamystats-api:
      rule: "Host(`streamystats.example.com`) && PathPrefix(`/api/`) && !Path(`/api/auth/sso`)"
      priority: 1000
      service: streamystats
```
