# Security review and release gate — Happy Guandan v0.4

**Disposition: development preview; application-level checks pass; real-browser verification remains open.** This is a developer-performed code review and regression assessment, not an independent penetration test or certification. The objective is to contain damage to the game rather than the host OS or other browsing sessions.

## Scope

Reviewed application entry point, DOM rendering, CSP/referrer configuration, peer negotiation and manual signaling, invitation validity, session/peer lifecycles, incoming/outgoing messages, authoritative rules engine, private hand projections, microphone acquisition/cleanup, audio routing, runtime dependencies and static deployment. Read v0.3 sources and tests and remediated the issues below in v0.4. Native Chrome/WebRTC C++ code, sandbox internals, operating system, external STUN and hosting infrastructure were not audited. No live internet peer was probed, no browser policy was changed, and no vulnerability exploit or sandbox escape was attempted.

## Findings and changes

Priority is relative to this application, not a formal CVSS rating. Findings are source-review observations; regression tests reproduce selected behavior. Changes reduce risk but do not prove absence of additional issues.

| ID | Priority | Finding | Remediation / evidence |
|---|---|---|---|
| A01 | High defense-in-depth | Signaling SDP previously checked only media counts and presence of one fingerprint; voice could negotiate many codecs. | Bound length, line count, candidate count; restrict data and Opus-only media; require consistent SHA-256 fingerprints; reject relay/legacy crypto/unsupported transports. Native parser remains exposed to other SDP attributes. Structural regression tests passed; native compatibility pending. |
| A02 | Medium | A stale channel or deferred callback could drop a later connection occupying the same seat. | Bind callbacks to the exact peer and room epoch; close in-progress peer on exit. Simulated stale callback regression passed. |
| A03 | Medium | A guest could keep a pending connection past invitation expiration or a disconnected state indefinitely. | Guest expiration timer; host rechecks expiry during hello and bounds admission; disconnect timeout; explicit cleanup. Unit validation and simulated admission passed; real timers/network pending. |
| A04 | Medium | Delayed browser microphone permission could return after leaving the room. | Voice lifetime flag and acquisition lock; stop late-acquired tracks and clear state. Delayed-grant regression passed. |
| A05 | Medium | Turn counter reset at a new deal; stale legal requests could be reused across deals. | Monotonically increasing turn IDs across deals/matches. Multi-deal tests passed. |
| A06 | Medium | Guest-facing state parser allowed arbitrary nested properties and inconsistent mode/player counts. | Exact nested envelopes, bounded card IDs, consistent player count/team count, unique finishing seats, hand-count check. Mutation and malformed input tests passed. |
| A07 | Low/medium | Flood rejection did not explicitly stop further handler dispatch. | Fail-closed guard after invalid type, excess rate, oversized message or handler exception; bounded send buffer. Unit tests passed. Native buffers remain outside the JS guard. |
| A08 | Low | Earlier test assumed the host starts; first-round order was fixed and later levels used highest team level. | Randomized first lead, actual winner's next level, progression/tribute rules and updated tests. Not a security boundary. |
| A09 | Operational | Previous manual codes lacked an explicit compatibility break for strict schemas. | GD2/version 2, reject older signaling codes. |

Existing mitigations retained: no runtime third-party scripts or npm dependencies; no eval/Function or unsafe HTML rendering of user data; CSP with no external HTTP connection permission; no camera, video, file transfer, screen sharing, external authentication or persistent background service; application authority at host, private per-seat hand views, single-use cryptographic tokens, explicit host approval, no TURN or paid services. These app controls do not disable native network processing or browser exploitability.

## Remaining risks and deployment advice

| Risk | Status |
|---|---|
| Native browser ICE, DTLS, SCTP and audio parser vulnerabilities, including a sandbox escape chain | Not mitigable entirely in application code. Stay patched; use isolated VM/spare device for stronger protection. No quantitative estimate. |
| Accepted malicious peer or malicious SDP | Native parsing happens before application-layer validation. Only accept trusted private exchanges. Structural SDP checks are not a complete parser. ICE can attempt network connectivity to peer-provided addresses; application is not a network firewall. |
| Public IP/denial-of-service | Direct peers can learn IP addresses. STUN servers see address metadata. Host can be flooded; application limits only reduce application-level impact. |
| Compromised WeChat account or tampered signaling | Trusted private exchange is identity basis; bearer token is not a second factor. Native WebRTC authenticates negotiated fingerprint, not a person's identity. |
| Hosting or origin compromise | GitHub Pages assets public; repo owner can alter application. Use dedicated origin/account, MFA and review changes. No custom HTTP security headers from GitHub Pages assumed; meta CSP has limitations. |
| Malicious host | Host can see private hands and mix/record voice. Accepted players can independently record audio. No guest-to-guest E2EE through host mixer. |
| Browser tab sleep, mobile permissions, TURN-free NAT traversal, international reachability | Unverified; direct connection may fail. Do not weaken firewall/sandbox; try another host or network. |

A separate Chrome profile reduces data exposure but does not establish a strong native process or operating-system security boundary. For the requested stronger isolation, use a dedicated updated spare machine or VM with no personal accounts, shared host folders, shared clipboard/drag/drop or unnecessary integrations; consider an isolated guest network. Normal firewall and browser sandbox should remain enabled. No VM is guaranteed immune to escape. Card-only rooms are the safer default, because they avoid negotiating audio. Voice is an explicit optional feature.

## Evidence and release status

- `TEST-RESULTS.txt`: 24 test groups passing on Node, including full automated deals, 5,000 malformed input samples, 36 extra consecutive deals, strict schema checks, privacy assertions, mocked audio cleanup/mix-minus and actual application JS running across six simulated browser contexts with in-memory channels. The VM test contexts are testing tools, not a browser security boundary.
- `BROWSER-RESULTS.txt` and `ENVIRONMENT.txt`: local native Chromium test did not run. Managed policy prohibits URL navigation, audio capture and unproxied UDP. Normal sandbox launch fails in this environment. Previous loopback navigation failed with `ERR_BLOCKED_BY_ADMINISTRATOR`. No policies were circumvented. This is not evidence of a successful native connection or failed application functionality.
- `tests/browser_test.py` and `.github/workflows/verify.yml`: real-browser harness for native offers/answers, data, audio packet stats, 6 browsers, hostile command teardown; not executed successfully in this environment. Optional manual GitHub Actions run in a separate approved test environment, with normal browser sandbox. A passing run would still not establish cross-border connectivity or an independent security audit.
- No measured browser compromise likelihood or third-party penetration test. No actual GitHub Pages deployment. Do not label this production certified. Real-browser verification is the next release gate.

## References for design/rules

- IETF RFC 8827, WebRTC Security Architecture: https://www.rfc-editor.org/rfc/rfc8827.html (ICE consent checks, DTLS trust and IP exposure).
- China University of Petroleum staff competition rules, 2024: https://www.cup.edu.cn/jiguan/docs/2024-03/a37a68b7f82c405f94a214c2becf7cc3.pdf (play-A and opening arrangements; regional differences).
- Changzhou Institute of Technology competition rules, 2022: https://gh.ciit.edu.cn/2022/0923/c4494a105163/page.htm (four-player advancement, tribute and resistance; regional differences). Automatic tribute choice and six-seat rules remain documented household decisions.
