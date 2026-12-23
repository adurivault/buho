# Buho

Buho turns personal data exports (Spotify, Apple Music, Deezer, Last.fm, Netflix, Prime Video, Apple TV, Google Timeline and activity, Arc, Dawarich, Garmin, Fitbit, Oura, Strava, Apple Health, Messenger, Instagram, WhatsApp, Telegram, iMessage, Apple Photos) into interactive charts.

It's a static webapp, just a front end: no backend, no server.

It was built with privacy as a core constraint: files are read in the user's browser, never uploaded, and gone once the tab is closed.
Live version at [buho-app.com](https://buho-app.com).

Mostly vibe coded.

## Run it yourself

```sh
cd buho-app
npm install
npm run dev      # dev server
npm run build    # static build into buho-app/build/
```

## License

Buho's code is under the [MIT license](LICENSE). What it is built with keeps its own terms, in particular:

- the [Garmin FIT SDK](https://developer.garmin.com/fit/), which reads the FIT files of a Garmin or Strava export, under Garmin's FIT Protocol License Agreement;
- the borders, the city names and the demo's routes, credited in [NOTICE.txt](buho-app/static/geo/NOTICE.txt).
