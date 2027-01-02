# Vision

## In plain terms

Riftnet is an open-source voice, chat, and screen-sharing app for gamers, squads, and coaches, built on a Rust backend. This page records the long-term product goals (see the [feature map](../features/README.md) for what ships today).

## Why people would switch (product goals)

1. **High-quality screen sharing:** Free, sharp, high-frame-rate screen sharing in DMs and coaching sessions, paired with practical tools like zoom, laser pointer, clips, and Share Play.
2. **A light, fast client:** Keep memory use low (target under 1 GB RAM) without bloated overlays or sluggish UI.
3. **Unrestricted file sharing (planned):** Move large game VODs and replays directly peer-to-peer with a temporary relay fallback, instead of tight paywalled caps.
4. **Community ownership (planned):** Free one-click hosted servers, plus the ability to self-host a community node or run one from your own PC.

## Scale targets

| Stage | Users | Messages |
| --- | --- | --- |
| Realistic start | 20 to 500 | Low |
| Design target | 100k MAU | ~2.5M/day, ~30/s avg, ~300/s peak |

Design the architecture for the 100k target, build pragmatically for the start, and benchmark before over-optimizing.
