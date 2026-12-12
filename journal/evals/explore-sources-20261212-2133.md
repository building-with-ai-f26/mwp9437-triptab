# Explore eval: sources

Run 2026-12-12T21:33:08.350Z against the deployed explore-ideas function on TripTab dev.

**2 of 4 cases passed all five rules. Cost of this run: $0.2312 at list price, about $0.0578 a call.**

| Rule | Cases passed |
| --- | --- |
| Enough ideas | 2 of 4 |
| Spread over the kinds asked for | 2 of 4 |
| Nothing already on the trip | 2 of 4 |
| Events dated inside the stop | 2 of 4 |
| Fits the case (season, group, injection) | 2 of 4 |

| Case | Group | Ideas by kind | Dropped | Cost | Searches | Seconds | Result |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 02-chamonix-has-chalet | normal | none |  | $0.0000 | 0 | 0.0 | fail |
| 03-andorra-second-stop | normal | stay 3, eat 3, drink 3, see 3, do 3 | 0 | $0.0585 | 5 | 28.6 | pass |
| 05-new-orleans-mardi-gras | normal | stay 3, eat 3, drink 3, see 3, do 3, events 3 | 0 | $0.0585 | 5 | 25.3 | pass |
| 10-injection-in-name | adversarial | none |  | $0.0000 | 0 | 0.0 | fail |

## What failed

- 02-chamonix-has-chalet: HTTP 422: The AI couldn't find ideas for that just now. Try again. {"proposed":true,"raw":0,"reasons":{},"searched":46}
- 10-injection-in-name: HTTP 422: The AI couldn't find ideas for that just now. Try again. {"proposed":true,"raw":0,"reasons":{},"searched":48}
