# Worth It? - Growth Experiment ROI Planner

Should you run that experiment? Worth It? does the maths before you spend the traffic.

**Live demo:** https://worthit.robspitz.com

[![Worth It? screenshot](https://worthit.robspitz.com/__l5e/og-image/KRpEHwexcLiidaKkfvmwiIUZ6VmqwR52vdYi58iqW-E/lovp_33mty9vgyw8mc9261kkcdxnyx1/7e4cc669048fa1ded0da6508fd19a174_1798117707037.png)](https://worthit.robspitz.com)

I have watched marketing budgets get spent because the money was there, not because the numbers worked. This tool is my ROI-first philosophy as a calculator: put in your traffic, conversion rate, value per conversion and the lift you are hoping for, and it tells you whether the test is worth running - and what it would actually pay back.

## What it does

- **A straight verdict** - RUN IT or don't, weighing the payoff against how long the test needs to run
- **THE MONEY section** - the financial impact in plain terms: expected net revenue, payback including test time, and what a win is worth per week
- **Proper statistics** - sample size and runtime from your baseline, minimum detectable effect, traffic allocation, number of variants and a power selector
- **Sensitivity table** - see how the verdict changes across a range of lifts, including your own estimate
- **Scenario comparison** - save scenarios and rank them by net revenue per week of runtime, so you run the best test first
- **Experiment brief** - copy or download a markdown brief of the plan to share with your team
- **Unit tests** - the statistics are covered by tests, because a planner that gets the maths wrong is worse than no planner

## Why I built it

After years running growth for fintech and Web3 launches - including budgets up to $1M - the pattern I kept seeing was spend that never converted into users or revenue. I am confident handling big budgets, but I will not spend money just because it is there. Worth It? is the tool I wanted in those planning meetings: activate the right channels, distribute budget based on success, and kill the tests that were never going to pay back before they eat a month of traffic.

Part of Rob Spitz Labs - more at [robspitz.com](https://robspitz.com).

## Stack

- TypeScript and React
- Built with [Lovable](https://lovable.dev)

## Run it locally

You need Node.js and npm.

```sh
git clone https://github.com/robspitz/worth-it-growth-experiment-planner.git
cd worth-it-growth-experiment-planner
npm i
npm run dev
```

## A note on syncing

This repo syncs two-way with Lovable. Changes made in the Lovable editor are committed here, and pushes to `main` on GitHub sync back into Lovable.
