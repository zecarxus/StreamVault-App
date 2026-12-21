/**
 * Copyright 2018 Google Inc. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// If the loader is already loaded, just stop.
if (!self.define) {
  let registry = {};

  // Used for `eval` and `importScripts` where we can't get script URL by other means.
  // In both cases, it's safe to use a global var because those functions are synchronous.
  let nextDefineUri;

  const singleRequire = (uri, parentUri) => {
    uri = new URL(uri + ".js", parentUri).href;
    return registry[uri] || (
      
        new Promise(resolve => {
          if ("document" in self) {
            const script = document.createElement("script");
            script.src = uri;
            script.onload = resolve;
            document.head.appendChild(script);
          } else {
            nextDefineUri = uri;
            importScripts(uri);
            resolve();
          }
        })
      
      .then(() => {
        let promise = registry[uri];
        if (!promise) {
          throw new Error(`Module ${uri} didn’t register its module`);
        }
        return promise;
      })
    );
  };

  self.define = (depsNames, factory) => {
    const uri = nextDefineUri || ("document" in self ? document.currentScript.src : "") || location.href;
    if (registry[uri]) {
      // Module is already loading or loaded.
      return;
    }
    let exports = {};
    const require = depUri => singleRequire(depUri, uri);
    const specialDeps = {
      module: { uri },
      exports,
      require
    };
    registry[uri] = Promise.all(depsNames.map(
      depName => specialDeps[depName] || require(depName)
    )).then(deps => {
      factory(...deps);
      return exports;
    });
  };
}
define(['./workbox-afac4cd2'], (function (workbox) { 'use strict';

  self.skipWaiting();
  workbox.clientsClaim();
  /**
   * The precacheAndRoute() method efficiently caches and responds to
   * requests for URLs in the manifest.
   * See https://goo.gl/S9QRab
   */
  workbox.precacheAndRoute([{
    "url": "registerSW.js",
    "revision": "1872c500de691dce40960bb85481de07"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "5ee079d27d21fe8d35c9a857568528cb"
  }, {
    "url": "pwa-512x512.png",
    "revision": "5ee079d27d21fe8d35c9a857568528cb"
  }, {
    "url": "pwa-192x192.png",
    "revision": "6ee6ea7683a78eec473d612a2f434186"
  }, {
    "url": "index.html",
    "revision": "6c9f38afbb702e51681eb4fe517a83f2"
  }, {
    "url": "icon.svg",
    "revision": "6043c660947f95c25f29d514491ac552"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "8bff99e1cdf6d743a0ea0983ab679072"
  }, {
    "url": "assets/index-BvcmMivf.css",
    "revision": null
  }, {
    "url": "assets/index-Bg0H2MOl.js",
    "revision": null
  }, {
    "url": "assets/aistudio/images_ffee16cc.jpeg",
    "revision": null
  }, {
    "url": "assets/aistudio/images__3__da130366.jpeg",
    "revision": null
  }, {
    "url": "assets/aistudio/images__2__e12ad969.jpeg",
    "revision": null
  }, {
    "url": "assets/aistudio/images__1__7bcc9437.jpeg",
    "revision": null
  }, {
    "url": "assets/aistudio/Screenshot_20261220_140559_Chrome_31080ca7.jpg",
    "revision": null
  }, {
    "url": "assets/aistudio/Screenshot_20261220_133747_Brave_479015fd.jpg",
    "revision": null
  }, {
    "url": "assets/aistudio/Screenshot_20261220_133738_Brave_9d16c21b.jpg",
    "revision": null
  }, {
    "url": "assets/aistudio/Screenshot_20261219_000602_Chrome_c5fec967.jpg",
    "revision": null
  }, {
    "url": "assets/aistudio/Screenshot_20261217_190536_Brave_c1c7dadf.jpg",
    "revision": null
  }, {
    "url": "assets/aistudio/Screenshot_20261217_190506_Brave_195f0ae2.jpg",
    "revision": null
  }, {
    "url": "assets/aistudio/Screenshot_20261213_170926_Chrome_cb846427.jpg",
    "revision": null
  }, {
    "url": "assets/aistudio/IMG_20261217_134325_121_fdb749bd.jpg",
    "revision": null
  }, {
    "url": "assets/aistudio/1d9737dfa75f8e6dfb4ca328951cc6a8_d9ee81b9.jpg",
    "revision": null
  }, {
    "url": "apple-touch-icon.png",
    "revision": "8bff99e1cdf6d743a0ea0983ab679072"
  }, {
    "url": "icon.svg",
    "revision": "6043c660947f95c25f29d514491ac552"
  }, {
    "url": "pwa-192x192.png",
    "revision": "6ee6ea7683a78eec473d612a2f434186"
  }, {
    "url": "pwa-512x512.png",
    "revision": "5ee079d27d21fe8d35c9a857568528cb"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "5ee079d27d21fe8d35c9a857568528cb"
  }, {
    "url": "manifest.webmanifest",
    "revision": "9de5490ce6e57bb66fad3d01b4f82ef6"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("index.html"), {
    denylist: [/^\/api\//]
  }));
  workbox.registerRoute(/^https:\/\/fonts\.googleapis\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "google-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');
  workbox.registerRoute(/^https:\/\/fonts\.gstatic\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "gstatic-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');

}));
