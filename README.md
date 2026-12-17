# Welcome to your prime project

## Project info

There are several ways of editing your application.


Changes made via Lovable will be committed automatically to this repo.

**Use your preferred IDE**


The only requirement is having Node.js & npm installed - [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating)

Follow these steps:

```sh
# Step 1: Clone the repository using the project's Git URL.
git clone <YOUR_GIT_URL>

# Step 2: Navigate to the project directory.
cd <YOUR_PROJECT_NAME>

# Step 3: Install the necessary dependencies.
npm i

# Step 4: Start the development server with auto-reloading and an instant preview.
npm run dev
```

**Edit a file directly in GitHub**

- Navigate to the desired file(s).
- Click the "Edit" button (pencil icon) at the top right of the file view.
- Make your changes and commit the changes.

**Use GitHub Codespaces**

- Navigate to the main page of your repository.
- Click on the "Code" button (green button) near the top right.
- Select the "Codespaces" tab.
- Click on "New codespace" to launch a new Codespace environment.
- Edit files directly within the Codespace and commit and push your changes once you're done.

## What technologies are used for this project?

This project is built with:

- Vite
- TypeScript
- React
- shadcn-ui
- Tailwind CSS

## GitHub Pages deployment

The `main` branch deploys to `https://omerijavan-sys.github.io/PIXEL/`. The workflow enables GitHub Pages; if that step is denied, set **Pages → Build and deployment → Source** to **GitHub Actions** in repository settings. Add the Actions secrets `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` so the deployed client can connect to Supabase.

## Android APK

Pushes to `main` build a Capacitor Android APK and publish it as the `PIXEL.apk` asset on the [`pixel-android-latest` GitHub release](https://github.com/omerijavan-sys/PIXEL/releases/download/pixel-android-latest/PIXEL.apk). The Settings page links directly to this download. The APK is debug-signed for sideloading; installing a future build may require uninstalling the previous one.

To build locally, use Node.js 20, install Android Studio and its Android 35 SDK, then run:

```sh
npm ci
npm run android:apk
```

The generated APK is at `android/app/build/outputs/apk/debug/app-debug.apk`.

## Push notifications

Every row added to the `notifications` table is also sent as a push to the recipient's devices by the `pixel-push` edge function (migration `20261217130000_pixel_push_notifications.sql` adds the device table and the trigger). People turn pushes on for each device in **Settings → Push notifications**.

- **Browsers** need no setup: `pixel-push` creates its key pair on first use. On iPhone and iPad, web push works only after **Add to Home Screen**.
- **Android app** uses Primegram X's Firebase project (`primegram-86331`): `android/app/google-services.json` registers `com.pixel.social` there, and `pixel-push` falls back to Primegram X's `FCM_SERVICE_ACCOUNT` secret when `PIXEL_FCM_SERVICE_ACCOUNT` is not set. To use a different Firebase project instead:
  1. In the Firebase console, add an Android app with the package name `com.pixel.social` and download its `google-services.json`.
  2. Add that file's contents as the `GOOGLE_SERVICES_JSON` GitHub Actions secret. The APK workflow then writes the file and builds with `VITE_ANDROID_PUSH=true`. Local builds: put the file at `android/app/google-services.json` and set `VITE_ANDROID_PUSH=true`.
  3. Create a Firebase service-account key and save the whole JSON as the `PIXEL_FCM_SERVICE_ACCOUNT` Supabase edge-function secret.

  Android builds without `VITE_ANDROID_PUSH=true` show the switch disabled, because registering without Firebase config crashes the app.

## Scheduled posts

Premium Pro subscribers (and higher) can schedule a post up to 30 days ahead from the Create page. A scheduled post is an ordinary row whose `created_at` is in the future: `can_view_post` hides it from everyone but its author until then, so it appears in feeds at its time without a background job. The `guard_post_schedule` trigger checks the plan and the 30-day limit, and keeps live posts from being moved into the future. Authors see "Scheduled for …" on the post and can choose **Publish now**. Mentions in a scheduled post do not send notifications.
