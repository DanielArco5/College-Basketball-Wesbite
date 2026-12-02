---
draft: true
title: Why a 75% shooter is not a 75% shooter
date: 2026-12-01
order: 5
author: CBB
summary: Three for four from the left wing is not a skill, it is four shots. How this site keeps small samples from lighting up a shot chart.
---

Take a real player page. A.J. Neal Jr. of Long Island University, last season, went 3 for 4 from the left wing. That is 75.0%, which is 41 percentage points above the Division I rate. On a naive shot chart it is the brightest red cell on the floor.

From the right wing he went 0 for 1. That is 0.0%, 34 points below average, and it renders as the coldest spot on the same chart. The same player, in the same season, on five total shots, apparently the best wing shooter alive from one side and unplayable from the other.

Both cells are noise. A single shot cannot distinguish a 30% shooter from a 40% shooter, and four shots barely do better. The honest answer to "how does he shoot from the left wing" is: nobody knows, and the chart should not pretend otherwise.

So every zone rate on this site is shrunk toward the Division I average before it is colored, by an amount that depends on how many shots there are:

<p class="ed-formula">shrunk rate = (makes + <i>k</i> × league rate) ÷ (attempts + <i>k</i>)</p>

The *k* is fitted separately for every zone from the actual spread of player talent in that zone, not chosen by hand. That detail does the real work. At the rim, *k* comes out large, because nearly everyone in Division I finishes layups at a similar rate, so a surprising rim number is probably luck. From three, *k* comes out small, because three-point shooting genuinely varies between players, so a surprising three-point number deserves more belief.

The effect is measurable. Comparing raw percentages against a player's eventual true rate, the average error collapses from 0.325 at tiny samples to 0.044 at large ones. That is pure noise draining away as attempts accumulate. The shrunk estimate holds steady around 0.03 to 0.04 the whole way. No player with fewer than five attempts in a zone can reach a hot or cold color, by construction.

One more rule worth stating: below the attempt floor, cells render gray, not neutral. Gray means no data. Neutral would be a claim, that the player is exactly average there, and it would be a claim the data does not support.

## What it cannot tell you

Shrinkage is deliberately conservative, which means it will understate a genuinely elite shooter early in a season. A freshman who really is a 45% three-point shooter will read closer to 38% for his first dozen games. The method trades a little accuracy at the top end for not lying about everyone else, and that is the right trade for a public chart. But if you are scouting a specific player on twenty attempts, look at the raw count too. Both numbers are on the page for exactly that reason.
