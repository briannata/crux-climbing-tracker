# Development builds

Expo Go is no longer the target. A development build is this app compiled
with the `expo-dev-client` runtime, so it carries our own native modules
instead of only the ones Expo Go happens to bundle.

## Why

Expo Go runs a fixed set of native modules. Everything in the app today
happens to be in that set, so Expo Go worked — but it meant every new
dependency came with the question "does this still run on her phone?",
answerable only by trying it. A development build answers it at build
time instead.

It also makes `expo-location` behave like it will in the real app, which
Expo Go cannot promise: permission prompts there are Expo Go's, not ours.

## Environment variables

`.env` is gitignored, so a cloud build cannot see it. The two public
endpoints have to live in EAS instead:

    eas env:create --name EXPO_PUBLIC_NEON_AUTH_BASE_URL --value "<url>" --visibility plaintext --environment development
    eas env:create --name EXPO_PUBLIC_NEON_DATA_API_URL  --value "<url>" --visibility plaintext --environment development

Repeat with `--environment preview` and `--environment production` when
those builds matter.

`EXPO_PUBLIC_` values are compiled into the app binary and are readable by
anyone who has the app. They are endpoints, not secrets, and are protected
by RLS rather than by being hidden. **`DATABASE_URL` is a secret and must
never be given to EAS, never be prefixed `EXPO_PUBLIC_`, and never leave
`.env`.** It is the migration runner's, not the app's.

## Building

One build per platform, then install it once. After that, `npx expo start`
connects to it the same way it connected to Expo Go.

    eas build --profile development --platform android   # APK, scan the QR
    eas build --profile development --platform ios       # needs a paid Apple Developer account
    eas build --profile simulator  --platform ios        # a simulator build needs no Apple account

A new native build is only needed when native code changes — a new
dependency with native code, or a change to `app.json` plugins. JS-only
changes still go over `expo start`, and `eas update` still reaches an
installed build.

## The Apple gate

Installing a development build on a physical iPhone requires registering
that device's UDID against a provisioning profile, which needs a paid
Apple Developer Program membership ($99/year). The simulator profile above
avoids it on a Mac. Android has no equivalent gate: the APK installs
directly.
