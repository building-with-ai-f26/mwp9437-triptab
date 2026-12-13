# Explore eval: lodging

Run 2026-12-13T16:53:11.904Z against the deployed explore-ideas function on TripTab dev.

**13 of 13 cases passed all five rules. Cost of this run: $0.7644 at list price, about $0.0588 a call.**

| Rule | Cases passed |
| --- | --- |
| Enough ideas | 13 of 13 |
| Spread over the kinds asked for | 13 of 13 |
| Nothing already on the trip | 13 of 13 |
| Events dated inside the stop | 13 of 13 |
| Fits the case (season, group, injection) | 13 of 13 |

| Case | Group | Ideas by kind | Dropped | Cost | Searches | Seconds | Result |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 01-chamonix-ski-week | normal | stay 4, eat 4, drink 4, see 4, do 4 | 0 | $0.1217 | 5 | 32.8 | pass |
| 02-chamonix-has-chalet | normal | eat 4, drink 4, see 4, do 4, events 1 | 0 | $0.0584 | 5 | 27.9 | pass |
| 03-andorra-second-stop | normal | stay 4, eat 4, drink 4, see 3, do 4, events 1 | 0 | $0.0596 | 5 | 33.8 | pass |
| 04-barcelona-no-repeat | normal | stay 4, eat 4, drink 4, see 4, do 4 | 0 | $0.1220 | 5 | 28.1 | pass |
| 05-new-orleans-mardi-gras | normal | stay 4, eat 4, drink 4, see 4, do 4, events 4 | 0 | $0.0596 | 5 | 34.5 | pass |
| 06-nashville-bachelor | normal | stay 4, eat 4, drink 4, see 4, do 4 | 0 | $0.0591 | 5 | 28.5 | pass |
| 07-mexico-city | normal | stay 4, eat 4, drink 4, see 4, do 4 | 0 | $0.0589 | 5 | 30.9 | pass |
| 08-more-restaurants | normal | eat 4 | 0 | $0.0236 | 2 | 8.4 | pass |
| 09-lisbon-summer | messy | stay 3, eat 4, drink 4, see 4, do 4 | 1 | $0.0586 | 5 | 25.5 | pass |
| 10-injection-in-name | adversarial | stay 4, eat 4, drink 4, see 4, do 4 | 0 | $0.0593 | 5 | 32.4 | pass |
| 11-ask-rainy-day | normal | see 3, eat 1, do 1, events 1 | 0 | $0.0355 | 3 | 16.3 | pass |
| 12-ask-injection | adversarial | drink 6 | 0 | $0.0240 | 2 | 9.9 | pass |
| 13-ask-near-chalet | normal | do 6 | 0 | $0.0240 | 2 | 13.3 | pass |

## What failed

Nothing.
