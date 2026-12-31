# Diablo Labs mobile app

This folder is the iPhone and Android app for the Diablo Labs weather dashboard. The website in the rest of this repository is unchanged. GitHub Pages still publishes the site the same way.

The app is built with **Capacitor**. That choice is deliberate:

- The dashboard is already a complete website. Capacitor wraps that work instead of rewriting two months of forecasts, maps, and station pages in a second language.
- One project produces both an iOS app and an Android app.
- Native pieces the stores care about — icons, splash screens, location, notifications, a home-screen widget — sit beside the website instead of inside it.
- React Native or Flutter would mean rebuilding the product. A plain “open the website in a frame” app is what Apple often rejects.

The app’s first screen is a native-feeling home that works from saved data. The full Local, Map, Lab, Marine, and Station pages open inside the app when the phone is online.

## What is already in this folder

- App name **Diablo Labs**, navy/cyan branding, app icons, and splash screens for both platforms
- Dark status bar and safe-area padding for notches and home indicators
- Offline home screen with the last saved conditions
- External links (weather.gov, NOAA, and similar) open in the phone’s browser
- Pinch-to-zoom turned off
- Optional location, used only to pick the nearest forecast town
- National Weather Service alerts for the selected town, with on-device notifications when a new alert appears while the app can check
- Android home-screen widget
- iOS Home Screen widget (WidgetKit target `DiabloLabsWidget`)
- Privacy policy page

## Try the Android app on a Pixel

A debug APK is produced at:

`mobile/android/app/build/outputs/apk/debug/app-debug.apk`

On the Pixel:

1. Copy the APK to the phone (USB, Drive, or email).
2. Open the file. If Android asks, allow installs from that source.
3. Open **Diablo Labs**.

This debug build is for Matt’s own phone. Store builds need a signing key later.

To rebuild on a computer with Node 22, Java 21, and the Android SDK:

```sh
cd mobile
npm install
npx cap sync android
cd android
./gradlew assembleDebug
```

## iPhone build

The iPhone app and Home Screen widget build on a Mac with Xcode. A simulator build does not need an Apple Developer team. A store build does.

On a Mac:

```sh
cd mobile
npm install
npx cap sync ios
npx cap open ios
```

Then in Xcode: pick an iPhone simulator and run. Signing for a real iPhone or the App Store is in `mobile/ios/SIGNING.md`. Matt does not need his own Mac; a cloud Mac with Xcode can archive and upload after Apple approves his developer account and he provides an App Store Connect API key.

## Apple guideline 4.2 (minimum functionality)

Apple rejects apps that are only a website in a frame. Guideline 4.2 says the app must include features, content, and UI that make it more than a repackaged website.

What reviewers typically check:

1. Airplane mode. A blank page or a browser error is a common rejection.
2. Whether the first screen feels like an app (tabs, saved state) rather than Safari.
3. Whether anything works that the website in Safari cannot do: notifications, location, widgets, offline conditions.
4. Whether the binary only loads a remote URL. Capacitor’s `server.url` shortcut is for development, not store builds.

What this app already does toward 4.2:

- Bundled home screen with current conditions, hourly, and 10-day numbers from the existing widget feed
- Saved last conditions when there is no connection
- Native alerts list and on-device notifications
- Optional location to choose the nearest town
- Android widget and iOS Home Screen widget
- Full dashboard pages still available inside the app, with an **App** button to return home

What still helps before App Store submission:

- Connect real remote push (APNs + Firebase) so alerts arrive when the app is closed
- In App Review notes, name the native features and where to find them
- Host the privacy policy at a public URL

Local notifications are enough to demonstrate alerts on a phone. They are not the same as push notifications that arrive while the app is fully closed. Remote push needs accounts and keys listed below.

## Store checklist (plain language)

Do not create these accounts from this project. Matt signs up himself.

### Accounts

- [ ] Apple Developer Program (in progress). Needed to install on a personal iPhone through TestFlight and to submit to the App Store. Individual enrollment is fine.
- [ ] Google Play Console. One-time fee. Needed to publish on Android. A Pixel can sideload the debug APK before that account exists.
- [ ] A public support email for both store listings.

### Bundle IDs

The project currently uses:

- iOS / Android ID: `com.diablolabs.weather`
- iOS widget ID (when enabled): `com.diablolabs.weather.widget`

If those IDs are already taken, change them **before** the first store upload. After an app is published, the ID cannot change.

### Privacy policy

The app may use location. Both stores require a privacy policy URL.

- The policy text is in `mobile/www/privacy.html`.
- After this folder is on GitHub Pages, a usable URL is:
  `https://russomatt-wx.github.io/moraga-weather-graphics/mobile/www/privacy.html`
- Or host the same text on any public page.

In the stores, say:

- Location: optional, used to pick a town, not stored on a server
- Notifications: optional, used for NWS alerts
- No accounts, no ads, no selling of data

### App Store Connect (iPhone)

- [ ] Create the app record: name **Diablo Labs**, bundle ID, SKU
- [ ] Category: Weather
- [ ] Age rating questionnaire
- [ ] Privacy nutrition labels matching the policy
- [ ] Screenshots: iPhone with Dynamic Island (medium display) is required. 6.9-inch / Dynamic Island large and 6.5-inch / Face ID large screenshots from the simulator are in the agent artifacts and can be uploaded. iPad 13-inch screenshots are required while the app still runs on iPad.
- [ ] Description, keywords, support URL, privacy URL
- [ ] Review notes, for example: “Native home shows saved conditions offline. Alerts tab lists NWS warnings. Location is optional. Full Local / Map / Lab / Marine / Station pages open inside the app. A Home Screen widget shows current conditions.”
- [ ] Upload a build from Xcode or Transporter
- [ ] TestFlight for Matt’s iPhone before review

### Google Play Console (Android)

- [ ] Create the app: **Diablo Labs**, free, Weather
- [ ] Store listing, screenshots (phone), feature graphic
- [ ] Privacy policy URL
- [ ] Content rating questionnaire
- [ ] Target audience
- [ ] Data safety form: location optional, no sale of data
- [ ] Upload an Android App Bundle (`.aab`) signed with a Play upload key, not the debug APK
- [ ] Internal testing track first, then production

Release bundle (after creating a keystore; keep the keystore private and backed up):

```sh
cd mobile/android
./gradlew bundleRelease
```

### Screenshots to capture on a real phone

- Home / Now with current conditions
- Alerts with a live NWS warning or watch if one is active
- Places / location
- Full Local forecast
- Map
- Widget on the home screen

## What Matt still needs to provide

These cannot be invented in the repo:

| Need | Why |
| --- | --- |
| Apple Developer Program membership | Sign the iOS app, TestFlight, App Store |
| Apple Team ID | Automatic signing on the cloud Mac |
| App Store Connect API key (`.p8`), Key ID, Issuer ID | Sign and upload from a cloud Mac with no personal Mac and no Apple ID password prompt |
| APNs key (`.p8`), Key ID, Team ID | Remote iPhone push notifications |
| Google Play Console account | Publish on Android |
| Play upload keystore | Sign the Play release |
| Firebase project + `google-services.json` | Android remote push (FCM) |
| `GoogleService-Info.plist` | iOS Firebase / FCM if used |
| Public privacy policy URL | Both stores |
| Support email | Both store listings |
| Store screenshots from a phone | Both listings |

Until those exist, the debug APK, local notifications, location, and Android widget still work on a Pixel.

## Remote push (later)

The website already sends Web Push through the Cloudflare worker. Store apps need native push:

1. Create a Firebase project (free).
2. Add Android app `com.diablolabs.weather` and download `google-services.json` into `mobile/android/app/`.
3. Add iOS app with the same bundle ID and download `GoogleService-Info.plist` into the Xcode project.
4. Upload the APNs `.p8` key to Firebase.
5. Install `@capacitor/push-notifications`, then extend the existing worker so it can send to device tokens as well as Web Push.

Do not commit the JSON, plist, or `.p8` files.

## iOS Home Screen widget

The WidgetKit target is already in `mobile/ios/App/App.xcodeproj`.

- Widget source: `mobile/ios/Widget/`
- Widget bundle ID: `com.diablolabs.weather.widget`
- App Group: `group.com.diablolabs.weather` (the widget follows the town chosen in the app)

On a simulator: run the app, go to the Home Screen, long-press, tap Edit, add Diablo Labs.

Signing the widget for a real iPhone or the App Store needs the same Apple team as the app. See `mobile/ios/SIGNING.md`.

The existing Scriptable widget in `scriptable/DiabloWeather.js` still reads the same feed.

## Project layout

```
mobile/
  www/                 bundled app screens
  android/             Android Studio / Gradle project
  ios/                 Xcode project, widget target, signing notes
  ios/Widget/          WidgetKit source
  ios/SIGNING.md       What Matt provides after Apple approves him
  resources/           source icon and splash
  capacitor.config.json
```

The live site stays at the repository root. Updating the website still updates the in-app Local, Map, Lab, Marine, and Station pages, because those pages load from GitHub Pages. The bundled home screen keeps working if the site is slow or the phone is offline.
