<div class="docs-intro">

# Riftnet docs

Riftnet is an open-source app for voice chat, messaging, and screen sharing with your squad.

</div>

## [Use Riftnet](features/README.md)

[Set up your account](features/auth.md), [add friends](features/friends.md), or [start a call and share your screen](features/calls.md).

## [Write a bot](features/bots.md)

[Create a bot and get an API key](features/bots.md#set-up-a-bot). Use the [bot SDK](features/bot-sdk.md#start) to answer `!ping` in your server, then copy an example from the [bot guides](features/bot-guides.md).

## [Explore the architecture](architecture/overview.md)

See how the [frontend](architecture/frontend.md) and [backend](architecture/backend.md) fit together, or follow a [message](architecture/messaging.md) or a [voice call](architecture/calls.md) through Riftnet.

<details>
<summary>More for contributors</summary>

- **Core services** — [Tech stack](architecture/tech-stack.md), [protocol](architecture/protocol.md), [identity and auth](architecture/identity-auth.md), [observability](architecture/observability.md), [deployment](architecture/deployment.md)
- **Chat and media** — [Direct messages](architecture/dms.md), [voice and video](architecture/voice-video.md), [file sharing](architecture/files.md)
- **People** — [Friends](architecture/friends.md), [presence](architecture/presence.md), [profiles](architecture/profiles.md), [user settings](architecture/user-settings.md)
- **Project** — [Product plans](product/README.md), [design decisions](decisions.md), [brand assets](brand/README.md)

When writing docs, keep planned features separate from what ships today. Treat cost and capacity numbers as estimates until benchmarked. Record architectural decisions in the [decision log](decisions.md) with the date.

</details>
