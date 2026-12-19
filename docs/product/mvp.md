# MVP plan (historical reference)

## In plain terms

This document records the original MVP plan and build order from the start of the project. Most of the core MVP items (accounts, friends, DMs, group DMs, SFU voice calls, 1080p60 screen sharing, and S3 attachments) have since shipped, along with hub-hosted [community text servers](../features/servers.md), Share Play, clips, laser pointer, and notifications.

Peer-to-peer transport, end-to-end encrypted DMs, independently hosted nodes, SDKs/plugins, and mobile remain future work.

## Original build order

1. Accounts and login (local Argon2id auth in `services/api`)
2. Friends, 1-on-1 DMs, and group DMs (max 5) with real-time text
3. Voice calls over WebRTC through the Rust SFU (`services/media`)
4. Screen sharing through the SFU targeting 1080p60
5. File attachments through server object storage

## Server-only first

The MVP intentionally routed all calls through the SFU and all files through server storage so there was one reliable path to build and debug before adding peer-to-peer transport (direct calls, TURN fallback, and P2P file transfers).

## Original out-of-scope list

- Independently hosted / federated community nodes (hub-hosted text servers have since shipped)
- End-to-end encryption for DM text (planned with MLS; see [dms.md](../architecture/dms.md))
- Official SDKs, WASM plugins, and marketplace
- Mobile app

## Prototype history

The initial audio spike (`7e874e8`) became `services/media` and API call signaling. The early Tauri/`libwebrtc` desktop gate spike (`e632626`) is retired in git history; the shipped desktop client uses Electron/Chromium WebRTC instead. See [calls.md](../architecture/calls.md).
