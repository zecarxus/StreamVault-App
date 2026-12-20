# StreamVault

StreamVault takes a public webpage link, looks for playable video and image files, and puts the results in one place. You can play supported videos in the built-in player or send them to a compatible TV.

It’s still a work in progress. Some sites protect their media or use players that StreamVault can’t read, so results will vary from one link to another.

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https%3A%2F%2Fgithub.com%2Fzecarxus%2FStream-Vault)

## What it can do

- Find common video formats, including MP4, WebM and HLS.
- Collect page images and video posters in a gallery.
- Play supported streams in a theatre-style player.
- Send compatible playback to a TV or another device.
- Use the built-in relay when a source needs it.
- Save appearance and playback preferences in the browser.
- Install the interface on a phone as a Progressive Web App (PWA).

The app uses a dark interface with a few colour themes and optional banner artwork. Its launcher icon is a custom TV-and-play design in charcoal and gold.

## Run it locally

You’ll need Node.js 22.12 or newer.

```bash
npm install
npm run dev
```

Open http://localhost:3000.

To make a production build and run it:

```bash
npm run build
npm start
```

The build step generates the phone icon sizes from `public/icon.svg`.

## Put it on Android

StreamVault is a PWA, not a native Android app at the moment. Once it’s running at a public HTTPS address:

1. Open the address in Chrome on your Android phone.
2. Open Chrome’s menu and choose **Install app** or **Add to Home screen**.
3. Confirm the install. StreamVault will appear with its own icon and open in its own window.

The installed app keeps its interface files cached, but media extraction and casting still need the server and an internet connection.

## Deploy

The app needs its Node server; uploading only the `dist/` folder to a static host isn’t enough.

The repository includes a Render Blueprint. Use the **Deploy to Render** button above, connect your GitHub account if asked, review the service settings, and approve the deployment.

The service uses:

- **Build command:** `npm install && npm run build`
- **Start command:** `npm start`
- **Node version:** 22.12 or newer
- **Runtime:** Node web service

Copy `.env.example` to `.env` for local development and fill in any values required by the services you enable. Don’t commit real API keys or secrets.

## Notes

- Only use links and media you have permission to access.
- Some websites block automated requests or restrict playback outside their own player.
- StreamVault doesn’t guarantee that every link will work.
