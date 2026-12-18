# Tiers and costs (estimates)

## In plain terms

This page contains early planning estimates for future free vs paid tiers and server bandwidth costs at 100,000 monthly active users. **None of these tiers, paywalls, or peer-to-peer limits are active today**; Riftnet is currently free with no billing system.

## Planned tier model (not active)

| | DMs / small groups | Free server | Premium | Self-host |
| --- | --- | --- | --- | --- |
| Transport | P2P (planned) | SFU | SFU | Owner pays |
| Voice | HQ | 64 kbps | HQ | No caps |
| Screen share | High quality | 720p30, ~10 viewers | 1080p60 / source, 50+ | No caps |
| Files | P2P (planned) | 24h relay + P2P | Permanent | No caps |

Two planned payment options:

- **Personal subscription:** Unlocks higher stream quality in any hosted server.
- **Server boosts:** A community pools support to upgrade its server.

Group DMs stay capped at 5 people so they remain personal squads rather than unmoderated servers.

## Rough monthly cost estimates (100k MAU)

| Scenario | Estimated monthly cost |
| --- | --- |
| Early / MVP (one home box + one media VPS) | ~EUR 5 to 60 |
| Hetzner / OVH with P2P for DMs | ~EUR 700 to 900 |
| Hetzner / OVH with all media on SFU | ~EUR 1,300 to 1,500 |
| AWS media egress (avoided) | ~$42k+ |

Assumptions: ~10% to 20% of future P2P calls fall back to TURN relay; 1% to 2% paid conversion at EUR 4/month yields ~EUR 4k to 8k/month.
