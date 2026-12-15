# PWA and media

The web manifest sets a stable app ID, Persian RTL metadata, standalone display, portrait orientation, app scope and home route. Android installation uses the browser prompt when available; iOS receives a localized Add to Home Screen explanation. Safe-area padding is used for the persistent bottom navigation. Install state is detected to avoid repeating the control after installation.

Workbox precaches the app shell and versioned assets. Only `/public-media/` may use stale-while-revalidate; that path is reserved for approved public event/editorial media. All `/api/` calls are network-only, including authenticated calls. The empty event shell makes no offline success claim.

Normal photographs should be stored/served as WebP, logos and icons as SVG, with PNG limited to PWA installation compatibility icons. User uploads require signature/dimension/size checks, orientation correction, EXIF/GPS removal and WebP derivatives before private delivery. These upload and object-storage flows are not yet implemented.

PWA PNG icons are generated from the provisional connected-letter mark using `python scripts/generate_pwa_icons.py` from the `frontend` directory. Replace the provisional master artwork before public release.
