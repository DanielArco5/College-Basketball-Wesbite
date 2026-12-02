---
title: "Opponent adjustment: why beating a bad team by 40 earns almost nothing"
date: 2026-12-01
order: 11
author: CBB
summary: Every efficiency number here is adjusted for who the team played. How the adjustment works, and the bug that once put the wrong teams in the top 25.
---

Every efficiency number that feeds [the rating](/editorial/the-rating/) is adjusted for who the team played. The method is iterative, and it is simpler than it sounds.

Start by giving every team its raw offensive and defensive efficiency. Then adjust each team's offense by the quality of the defenses it faced, and each team's defense by the quality of the offenses it faced. That produces better ratings, which means better estimates of opponent quality, so do it again. Repeat until the numbers stop moving. In practice that takes a few dozen passes.

The consequence is the one in the site's own description: beating a weak team by a lot earns little, beating a good one earns a lot. A team that scores 1.15 per possession against the worst defenses in the country has not shown it can score. A team that manages 1.05 against the best has.

The sign of that adjustment is the entire ballgame, and it is easy to get backwards. If you add the opponent's defensive rating to a team's offense instead of subtracting it from the league average, you reward teams for playing weak defenses. You amplify the exact bias the adjustment exists to remove. The failure mode is not subtle once you look: an early version of this site's ratings had High Point, UT Rio Grande Valley and Robert Morris in the top 25. The arithmetic was fine. The sign was not.

The lesson generalizes, and it is the reason this site publishes team names rather than only numbers. A ratings bug does not announce itself in a column of decimals. It announces itself when you read the names out loud and they are absurd. Every model here gets checked that way before it ships.

The second adjustment is time. Preseason expectations seed the ratings in November and fade with each game played, so the list moves on evidence rather than on noise, and one upset cannot reorder the top ten.

## What it cannot tell you

Opponent adjustment assumes a team is one fixed thing all season, and teams are not. A roster that has figured something out in November gets averaged with the version that had not. It also relies on the schedule being connected: in the first weeks, conferences have barely played each other, so the estimate of how good the Big Ten is relative to the Big 12 rests on a handful of non-conference games. Those cross-conference estimates are the shakiest part of any rating in December, everywhere, including here.
