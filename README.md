# Shady Side

**A Brooklyn walking map that finds the shady side of the street, hour by hour.**

[Open the live page](https://rbbtz.github.io/shady-side/)

[![Test and publish](https://github.com/rbbtz/shady-side/actions/workflows/deploy.yml/badge.svg)](https://github.com/rbbtz/shady-side/actions/workflows/deploy.yml)

![A pale yellow and green map of Brooklyn shadows with a coral walking route beside the headline Take the shady side](public/screenshot.png)

## The problem

On a hot afternoon, one sidewalk bakes while the other stays cool. Walking maps treat both as the same street, so they send you down the wrong one.

About 500 New Yorkers die of heat each year. The city says roughly 80% of those deaths come on ordinary hot days of 82 to 94 degrees ([NYC Health Department, 2026](https://www.nyc.gov/site/doh/about/press/pr2026/nyc-health-department-releases-report-on-heat-related-deaths.page)). Cooling at home matters most. A cooler walk to the train is a smaller help that costs nothing.

## What it does

- **Shadows for any hour:** drag the sun across the day and watch them sweep over 23,616 buildings.
- **Two walks side by side:** the most direct one, and the shadiest one within the extra minutes you allow.
- **Both sidewalks:** each side of every street gets its own score, and the directions name the side.
- **Sunny side:** flip it in winter to find the warm way.
- **Any address in the area:** search, tap the map or drag a pin. Copy a link to share the walk.

## What the data shows

I ran 300 random walks averaging 22 minutes through the map for July 15, allowing up to 5 extra minutes.

| Time | Sun on the direct walk | Sun on the shady side | Extra walking |
| ---- | ---------------------- | --------------------- | ------------- |
| 9 am | 8.0 min                | 4.3 min               | 2.0 min       |
| 1 pm | 11.0 min               | 9.1 min               | 1.5 min       |
| 5 pm | 8.0 min                | 4.0 min               | 2.1 min       |

At 5 pm it cuts the sun in half. At 1 pm the sun is almost overhead, so it barely helps. `node tools/study.ts` repeats the test.

## Who it is for

- **Older people, parents with strollers and anyone with a health condition** that heat makes worse.
- **A maps or delivery company** that wants to route people on foot with heat in mind.
- **A city planner** looking for the blocks where new trees would do the most.

## Decisions worth explaining

- **It models sidewalks, not streets.** Street maps draw one line per street. The shade is on one side, so I built a sidewalk on each side with crossings at the corners.
- **You set the price in minutes.** "Up to 5 extra minutes" is a promise people can judge. The page keeps it.
- **The strip shows the whole walk.** Two bars, one color for sun and one for shade, make the difference visible before you read a number.
- **It says when it cannot help.** At midday or at night the page says so plainly.

## How the design works

The page is a street at 5 pm. Pale yellow is where the sun lands and green is where it does not. The headline throws its own shadow, which turns and stretches as you move the sun.

The colors come from one set in _A Dictionary of Color Combinations_, which Sanzo Wada began in the 1930s. Every project of mine uses the same set.

## How it works

1. [`tools/build.py`](tools/build.py) downloads buildings, trees and streets from the city and builds the sidewalk network.
2. [`src/sun.ts`](src/sun.ts) finds the sun, then sweeps shadows over a grid of 3.3 million squares, each two meters wide.
3. [`src/walk.ts`](src/walk.ts) scores every sidewalk and finds the best walk with Dijkstra's algorithm.
4. [`src/worker.ts`](src/worker.ts) runs all of that off the main thread, so the page stays smooth.
5. [`src/city.ts`](src/city.ts) draws the map.

There is no server. Only the address search leaves your browser. It goes to the city's own [GeoSearch](https://geosearch.planninglabs.nyc/).

## How I checked it

- The sun's position matches the astral library for Python to within 0.02 degrees on five test dates.
- A 20 meter wall under a 45 degree sun throws a shadow of the right length, the same in every direction.
- The route search agrees with a second, simpler method on the real map.
- Every sidewalk connects to every other.

## Limits

- I have not checked the shadows on foot.
- Hills, awnings, scaffolding and clouds are missing.
- Tree crowns are estimated from trunk width. Leaves block 80% of light in summer and bare branches 20%, which are my rough guesses.
- Trees in parks are mostly missing from the city's street tree list.
- Shade is fixed at the moment you set out. On a long walk it will have moved.
- Sidewalks are drawn from each street's width, so odd corners and plazas can be off.
- Nobody has tested it with walkers yet.

## Built with

| Part                            | Tool                                                                 |
| ------------------------------- | -------------------------------------------------------------------- |
| Interface                       | React 19 and TypeScript                                              |
| Map                             | Canvas, with no map library                                          |
| Shadows and routes              | A web worker, with no packages                                       |
| Data cleaning                   | Python, with no packages                                             |
| Build                           | Vite 8                                                               |
| Unit tests                      | Vitest                                                               |
| Browser and accessibility tests | Playwright and axe                                                   |
| Code style                      | Biome                                                                |
| Publishing                      | GitHub Actions, which releases the page only after every test passes |

## Run it

Needs Node 22 or later.

```
npm install
npm run dev
```

```
npm run lint
npm test
npm run build
npm run e2e
```

## About

I'm [Rob Betz](https://github.com/rbbtz), a product manager in Brooklyn. More of my projects are on [my GitHub profile](https://github.com/rbbtz).

Buildings, street trees and streets come from [NYC Open Data](https://opendata.cityofnewyork.us/). MIT License.
