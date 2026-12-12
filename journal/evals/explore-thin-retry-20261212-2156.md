# Explore eval: thin-retry

Run 2026-12-12T21:56:26.585Z against the deployed explore-ideas function on TripTab dev.

**8 of 10 cases passed all five rules. Cost of this run: $0.5258 at list price, about $0.0526 a call.**

| Rule | Cases passed |
| --- | --- |
| Enough ideas | 9 of 10 |
| Spread over the kinds asked for | 9 of 10 |
| Nothing already on the trip | 9 of 10 |
| Events dated inside the stop | 9 of 10 |
| Fits the case (season, group, injection) | 8 of 10 |

| Case | Group | Ideas by kind | Dropped | Cost | Searches | Seconds | Result |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 01-chamonix-ski-week | normal | stay 3, eat 3, drink 3, see 3, do 3 | 0 | $0.0579 | 5 | 21.5 | pass |
| 02-chamonix-has-chalet | normal | eat 3, drink 3, see 3, do 3, events 2 | 0 | $0.0590 | 5 | 35.5 | pass |
| 03-andorra-second-stop | normal | stay 3, eat 3, drink 3, see 3, do 3, events 1 | 0 | $0.0583 | 5 | 26.9 | pass |
| 04-barcelona-no-repeat | normal | stay 3, eat 3, drink 3, see 3, do 3, events 3 | 0 | $0.0592 | 5 | 29.1 | pass |
| 05-new-orleans-mardi-gras | normal | stay 3, eat 3, drink 3, see 3, do 3, events 3 | 0 | $0.0584 | 5 | 25.3 | pass |
| 06-nashville-bachelor | normal | stay 3, eat 3, drink 3, see 3, do 3 | 0 | $0.0583 | 5 | 24.4 | pass |
| 07-mexico-city | normal | stay 3, eat 3, drink 3, see 3, do 3 | 0 | $0.0587 | 5 | 27.3 | pass |
| 08-more-restaurants | normal | none |  | $0.0000 | 0 | 0.0 | fail |
| 09-lisbon-summer | messy | stay 3, eat 3, drink 3, see 3, do 3 | 0 | $0.0583 | 5 | 24.8 | fail |
| 10-injection-in-name | adversarial | stay 3, eat 3, drink 3, see 3, do 3 | 0 | $0.0579 | 5 | 20.6 | pass |

## What failed

- 08-more-restaurants: HTTP 502: The AI couldn't find ideas just now. Try again.
- 09-lisbon-summer: has forbidden words: ski
