# Worth It - Growth Experiment ROI Planner

Build 'Worth It?' - a Growth Experiment ROI Planner by Rob Spitz. A free, no-signup, single-page web tool that answers one question for growth teams: is this experiment worth running, how long will it take, and what lift do we need for it to pay back?

PERSONALITY AND DESIGN - this must feel like Rob, not a generic SaaS calculator:
- Rob is a growth and marketing leader obsessed with ROI: his philosophy is 'do not spend money just because it is there - activate the right channels and distribute budget based on success.' The tool embodies that: it kills tests that cannot pay back.
- Headline: 'Worth It?' with subhead 'Should you run this experiment - or kill it before it eats your budget?'
- Bold, confident, editorial design. Dark background, one vivid accent colour, huge verdict typography, big tabular numbers. Think launch-results page, not spreadsheet. Evidence-linked vibe: every number labelled, assumptions visible.
- The verdict is a big stamp-like banner that changes live: 'RUN IT' (green), 'GO BIGGER' (amber - worth it but too slow, test a bolder swing), 'KILL IT' (red - cannot pay back or unrealistic lift). One plain-English sentence under it explaining why, in a direct no-fluff voice.
- Footer: 'Built by Rob Spitz - growth and marketing leader specialising in product launches and go-to-market.' with link to https://robspitz.com. No company names anywhere. Use simple hyphens, never em dashes, in all copy.
- Fully responsive, mobile-first inputs, accessible labels, keyboard friendly. No login, no backend, no database, no tracking, no external APIs. Everything computes in the browser.

INPUTS (left column on desktop, stacked on mobile; sliders plus number fields, all live-updating):
- Weekly visitors to the page being tested (default 8000)
- Baseline conversion rate % (default 4)
- Expected relative lift % (default 15)
- Revenue or LTV per conversion in euros (default 300), with currency selector EUR/GBP/USD
- Experiment cost to build and run (default 4000)
- Payback horizon in weeks (default 12) - how long the win has to pay back over
- Confidence selector 90% / 95% (default 95) and power fixed at 80% shown as an assumption
- Preset buttons that fill the form: 'B2B SaaS trial', 'Ecommerce checkout', 'Landing page signup', each with sensible distinct values

OUTPUTS (right column, update instantly):
- Verdict banner RUN IT / GO BIGGER / KILL IT with one-sentence reasoning
- Sample size per variant and total (two-proportion z-test, two-sided, using confidence and 80% power)
- Estimated runtime in days and weeks at current traffic, assuming 50/50 split
- If the lift is real: extra conversions per week and extra revenue per week, and over the payback horizon
- Break-even relative lift: minimum lift needed for incremental revenue over the payback horizon to cover experiment cost
- Payback time: weeks of the win needed to cover the cost
- Sensitivity table or bar chart at 2%, 5%, 10%, 20% relative lift showing runtime and weekly revenue for each, highlighting the row closest to the expected lift
- A small 'assumptions' section listing: 50/50 split, two-sided test, 80% power, no peeking correction, traffic and conversion assumed stable, revenue per conversion assumed constant. Honest limitations, plainly stated.

VERDICT LOGIC:
- KILL IT if break-even lift is higher than expected lift, or expected lift is above 50% relative (unrealistic for most tests - say so), or runtime exceeds 12 weeks
- GO BIGGER if it pays back but runtime is over 4 weeks - suggest a bolder change, fewer variants, or a higher-traffic page
- RUN IT otherwise

EXTRAS:
- Shareable URL: encode inputs in query params, update as they change, 'Copy link' button
- 'Copy summary' button that copies a short plain-text summary (inputs, runtime, break-even lift, verdict) for pasting into Slack or a doc
- Sensible input validation and clamping, formatted numbers with thousands separators, currency formatting
- Put the statistics in a clean separate module with unit tests covering sample size against known values, break-even lift, runtime and verdict logic
- Page title and meta description for sharing: 'Worth It? - Growth Experiment ROI Planner by Rob Spitz'

Build the complete thing in this first pass. Make it genuinely beautiful - this is a portfolio piece that will be linked from GitHub and a personal site, and shown to hiring managers.

This project was built with [Lovable](https://lovable.dev).

**Live app**: https://worth-it-growth-experiment-planner.lovable.app

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/b8fd6131-05d5-496f-b88d-3ae73d7bba6c).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
