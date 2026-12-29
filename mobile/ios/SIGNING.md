# Sign and upload Diablo Labs from a cloud Mac

Matt does not need his own Mac. After the Apple Developer Program membership is approved, an agent on this macOS environment can sign, archive, and upload the iPhone app. The missing pieces are Apple credentials. They cannot be invented in the repo.

Simulator builds already work on this Mac with no Apple team. Store builds, TestFlight, and App Store upload need the items below.

## Can this be done fully from a cloud Mac?

Yes. App Store Connect API keys are built for machines that cannot click through Apple ID two-factor prompts.

Once Matt provides the values in the next section, an agent on this Mac can:

1. Register the bundle IDs and App Group if they are not already registered
2. Create signing certificates and provisioning profiles with automatic signing
3. Archive a Release build of the app and the Home Screen widget
4. Export an App Store IPA
5. Upload that IPA to App Store Connect / TestFlight

Matt still has to do the Apple website steps that belong to the Account Holder: enrollment, paid agreements, tax/banking if the app is paid (this app is free), creating the API key, and later tapping Submit for Review if he wants to do that himself. The binary upload itself does not require a personal Mac.

## What Matt must provide after Apple approves him

Do not paste secrets into the git repo. Give them to the agent as secrets or a private file on the Mac.

| Item | Where Matt finds it | Why it is needed |
| --- | --- | --- |
| Confirmation that Apple Developer Program membership is active | Email from Apple, or [developer.apple.com/account](https://developer.apple.com/account) | Nothing can be signed until this is true |
| Apple Team ID | Membership details, 10 characters | Identifies his developer team |
| App Store Connect API key file (`.p8`) | App Store Connect → Users and Access → Integrations → App Store Connect API → Team Keys. Download is allowed once | Lets the cloud Mac talk to Apple without an Apple ID password |
| API Key ID | Same Integrations page | Names that key |
| Issuer ID | Same Integrations page, above the keys | Identifies the team to the API |
| Role on that key | App Manager is enough for upload; Admin is needed to create team keys | Least privilege is better |
| Bundle ID confirmation | Default is `com.diablolabs.weather`. Widget is `com.diablolabs.weather.widget` | Must be unique. Change before first upload if either ID is taken |
| App Store Connect app record | Apps → + → New App. Name **Diablo Labs**, bundle ID above, SKU such as `diablolabs-weather` | Apple will not accept an upload without the app record |
| Support email and public privacy policy URL | Matt chooses these | Required on the store listing |

Optional, only if remote push is added later: APNs `.p8` key, Key ID, and Team ID. Local notifications already work without that.

## Apple website steps for Matt

1. Wait until Apple emails that enrollment is approved.
2. Sign in at [appstoreconnect.apple.com](https://appstoreconnect.apple.com) and accept any pending agreements.
3. Users and Access → Integrations → App Store Connect API. If Apple asks, request access, then generate a Team Key. Download the `.p8` immediately.
4. Create the app record for **Diablo Labs** with bundle ID `com.diablolabs.weather`.
5. Hand the agent: Team ID, Issuer ID, Key ID, and the `.p8` file. Do not commit the `.p8`.

The agent can register:

- App ID `com.diablolabs.weather`
- App ID `com.diablolabs.weather.widget`
- App Group `group.com.diablolabs.weather`

Those three must exist before a device or App Store build can use the widget.

## What the agent runs on this Mac

From `mobile/`:

```sh
npm install
npx cap sync ios
```

Then, with the secrets in the environment:

```sh
export DEVELOPMENT_TEAM=TEAMIDHERE
export APP_STORE_CONNECT_KEY_ID=KEYIDHERE
export APP_STORE_CONNECT_ISSUER=ISSUER-UUID-HERE
export APP_STORE_CONNECT_KEY_PATH=/secure/path/AuthKey_KEYIDHERE.p8
export BUILD_NUMBER=1
UPLOAD=1 mobile/ios/scripts/archive-and-upload.sh
```

The script archives with Xcode, exports an App Store IPA, and uploads with Apple’s `altool` using the API key. No Apple ID password is required.

If a later Xcode version prefers `altool --upload-package`, use that instead. Transporter also accepts the same API key.

## After the upload

1. Wait for App Store Connect to finish processing the build.
2. Add Matt’s Apple ID as a TestFlight tester and install Diablo Labs on his iPhone.
3. Fill the listing: Weather category, description, keywords, screenshots, privacy answers, review notes.
4. Submit for review when the TestFlight build looks right.

Review notes can say: native home shows saved conditions offline; Alerts lists NWS warnings; location is optional; Local / Map / Lab / Marine / Station open inside the app; a Home Screen widget shows current conditions.

## Versioning

- Marketing version (`CFBundleShortVersionString`): `1.0`
- Build number (`CFBundleVersion`): `1`

Each new upload needs a higher build number. The archive script accepts `BUILD_NUMBER`.

## What is already prepared in the project

- Bundle IDs for the app and widget
- Location usage strings
- Complete 1024×1024 App Store icon with no transparency
- Privacy manifests for the app and widget
- Export compliance flag (`ITSAppUsesNonExemptEncryption` = false; the app only uses standard HTTPS)
- App Group entitlements so the widget can follow the town chosen in the app
- This signing guide and `scripts/archive-and-upload.sh`
