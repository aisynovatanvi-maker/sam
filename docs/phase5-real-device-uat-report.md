# SAM — Phase 5 Real-Device UAT Report

## Status: NOT PERFORMED

Real mobile device testing was not performed. Only desktop browser and viewport simulation were used.

## Manual UAT procedure (for future execution)

### Test environment
- Android Chrome / iOS Safari on actual device.
- SAM running on local network or staging URL.

### Test cases
1. Camera capture inside registered site.
2. Camera capture outside registered site.
3. Gallery upload of previously captured photo.
4. GPS permission granted → verify coordinates recorded.
5. GPS permission denied → verify upload succeeds with GPS unavailable.
6. Photo with full EXIF metadata → verify extraction.
7. Photo without EXIF metadata → verify Unverified status.
8. Multiple photos in one inspection → verify per-photo metadata independence.
9. Draft save → reload → reopen → verify metadata persists.
10. Submit inspection → verify metadata accessible to reviewer.
11. Network interruption during upload → verify error handling.

### Distinction
- Automated tests: 96 API + 3 web (passed).
- Browser smoke: desktop viewport (performed).
- Real device: NOT PERFORMED.

## Verdict: NOT TESTED
Real device UAT pending. Desktop simulation used for layout verification only.
