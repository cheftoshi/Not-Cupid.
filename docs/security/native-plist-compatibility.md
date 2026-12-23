# Native dependency security compatibility (December 2026)

`plist` is pinned to upstream 5.0.1 for GHSA-rwwr-mcmf-whxp. Capacitor
8.4.3 and native-run 2.0.3 still request v3. Upgrading Capacitor to the current
major does not remove that dependency, and a bare v5 override breaks native-run:
XML `<data>` becomes Uint8Array, whose `.toString()` does not decode UTF-8.

The postinstall script adapts only the Node entry's `parse` return values back
to Buffers. It leaves upstream parsing, binary reference memoization/cycle
rejection, and browser exports unchanged. Its iterative visited-object traversal
preserves shared references without exponential expansion. Installation fails
closed on unexpected package version or entry content, and rerunning is
idempotent. Production-only installs without native dev dependencies skip it.
Do not disable install scripts for native tooling. Review/remove this adapter
when Capacitor/native-run support the patched upstream API directly.

Node 24 is the existing CI runtime; the local check used 24.16.0. Both CommonJS
named imports and Capacitor's tslib default wrapper work on that runtime.
Regression tests exercise native-run XML/binary pair-record decoding, Cordova
Info.plist parsing, binary cycle rejection and the Buffer/date/array contract.
The other audit fixes pin glob 14.0.6, minimatch 11.0.22 and semver 7.8.6;
a synthetic rimraf glob operation covers its changed transitive glob API.

Validation limits: unchanged main already fails `cap --version` while loading
`capacitor.config.ts`: TypeScript 7 does not expose the JS API expected by the
Capacitor loader (`ModuleKind.CommonJS`). This patch does not change that loader
or downgrade the project's compiler. Isolated iOS and Android `cap sync` pass
using a synthetic JSON config, local placeholder web assets and copies of native
projects. Full native compilation/signing/device execution is not established:
this machine has Command Line Tools but no xcodebuild or Java runtime. No real
native signing, device pairing or production URL is used by synthetic checks.

Rollback is a normal revert of this dependency change followed by clean npm ci;
it reintroduces the original audit findings, so it is not a safe release target.
No database migration, data backfill or production flag changes are involved.
