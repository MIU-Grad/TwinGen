#!/bin/bash
# No internet: the only way out is the Anthropic API (D28 (3)). DNS stays open so the API's
# name resolves. Adapted from Anthropic's reference dev container for Claude Code.
set -euo pipefail

iptables -F
iptables -X
ipset destroy allowed 2>/dev/null || true
ipset create allowed hash:net

for ip in $(dig +short A api.anthropic.com | grep -E '^[0-9.]+$'); do
  ipset add allowed "$ip" -exist
done
[ "$(ipset list allowed | grep -cE '^[0-9]')" -gt 0 ] || { echo "firewall: api.anthropic.com did not resolve" >&2; exit 1; }

iptables -A INPUT -i lo -j ACCEPT
iptables -A OUTPUT -o lo -j ACCEPT
iptables -A OUTPUT -p udp --dport 53 -j ACCEPT
iptables -A OUTPUT -p tcp --dport 53 -j ACCEPT
iptables -A INPUT -m state --state ESTABLISHED,RELATED -j ACCEPT
iptables -A OUTPUT -m state --state ESTABLISHED,RELATED -j ACCEPT
iptables -A OUTPUT -p tcp --dport 443 -m set --match-set allowed dst -j ACCEPT
iptables -P INPUT DROP
iptables -P FORWARD DROP
iptables -P OUTPUT DROP
iptables -A OUTPUT -j REJECT --reject-with icmp-admin-prohibited

if curl --connect-timeout 5 -s https://example.com >/dev/null 2>&1; then
  echo "firewall: example.com is still reachable" >&2; exit 1
fi
curl --connect-timeout 5 -s -o /dev/null https://api.anthropic.com || { echo "firewall: api.anthropic.com is not reachable" >&2; exit 1; }
echo "firewall: only api.anthropic.com is reachable" >&2
