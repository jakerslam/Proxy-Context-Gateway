# Dedicated host staging

This directory prepares files only. It does not create a host, request certificates, install a service, or update the plugin.

Use one dedicated Linux VM with systemd, Node 24.5+ at /usr/bin/node, and nginx. No database credentials or Runium configuration are needed. Keep the service single-instance because sessions live in RAM. Disable core dumps and swap or encrypt swap. Restrict administrative access, allow inbound TCP 443 only for the public service, and allow outbound DNS and HTTPS to the configured Supabase project. Do not expose 8787. Use a dedicated IPv4 DNS A record. The template has no IPv6 listener.

## Offline staging

From the repository root replace gateway.example.org with the chosen hostname. Use a new output directory outside the repository.

    node --test pilot/oauth.test.mjs
    node pilot/host/prepare.mjs gateway.example.org /tmp/proxy-release

Inspect the four files and verify the origin and certificate paths. The example domain is for offline testing only.

## Future deployment, after approval

Provision a matching certificate with automatic renewal and nginx reload, for example via DNS validation. Verify nginx includes /etc/nginx/conf.d/*.conf inside http and has no conflicting default TLS server. Disable any inherited request tracing, debug logging or external traffic capture. The template suppresses request logs. Monitor availability with metadata probes.

Transfer the staged files to a protected directory on the host. Back up previous files before upgrading. From the staged directory as administrator:

    test -x /usr/bin/node
    /usr/bin/node -v
    install -d -m 755 /opt/proxy-knowledge
    install -m 644 oauth.mjs /opt/proxy-knowledge/
    install -m 600 proxy-knowledge.env /etc/
    install -m 644 proxy-knowledge.service /etc/systemd/system/
    install -m 644 proxy-knowledge.conf /etc/nginx/conf.d/
    systemd-analyze verify /etc/systemd/system/proxy-knowledge.service
    nginx -t

Stop on any error. After both checks pass:

    systemctl daemon-reload
    systemctl enable --now proxy-knowledge.service
    systemctl restart proxy-knowledge.service
    systemctl reload-or-restart nginx

Verify both discovery documents from outside the host using the actual HTTPS origin. Check issuer, resource and authorization server match that origin. Confirm tools/list returns five tools and unauthenticated tools/call returns 401 with WWW-Authenticate. Follow the [pilot test plan](../README.md) before using any records. Keep existing plugin settings until the new endpoint passes discovery. No real personal data.

## Rollback

Disable the pilot with systemctl disable --now proxy-knowledge.service and revoke test grants in the gateway. Restore previous nginx configuration or remove only the pilot include, run nginx -t and reload nginx. Revert the plugin URL if changed. Restore the previous release files before restarting any previous service. All pilot sessions expire on restart.
