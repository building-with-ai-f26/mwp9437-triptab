import { describe, expect, it } from "vitest";
import { askDue, phoneBrowser } from "./homeScreen";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)";
const ANDROID = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko)";

describe("whose steps to show", () => {
  it.each([
    [`${IPHONE} Version/26.1 Mobile/15E148 Safari/604.1`, 5, "safari"],
    [`${IPHONE} CriOS/143.0.0.0 Mobile/15E148 Safari/604.1`, 5, "chrome"],
    [`${IPHONE} Version/26.0 EdgiOS/143.0.0.0 Mobile/15E148 Safari/604.1`, 5, "other iphone"],
    [`${IPHONE} FxiOS/145.0 Mobile/15E148 Safari/605.1.15`, 5, "other iphone"],
    [`${IPHONE} Mobile/22H20 Instagram 400.0.0.0`, 5, "inside an app"],
    [`${IPHONE} Mobile/22H20`, 5, "inside an app"],
    [`${ANDROID} Chrome/143.0.0.0 Mobile Safari/537.36`, 5, "android"],
    ["Mozilla/5.0 (Linux; Android 15; Pixel 9; wv) AppleWebKit/537.36 Version/4.0 Chrome/143.0.0.0 Mobile Safari/537.36", 5, "inside an app"],
    // An iPad says it's a Mac; a Mac has no touch screen.
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15", 5, "safari"],
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15", 0, null],
    ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36", 0, null],
  ])("%s", (ua, touch, want) => expect(phoneBrowser(ua, touch)).toBe(want));
});

describe("how often it asks", () => {
  const day = 24 * 60 * 60_000;
  it("asks the first time", () => expect(askDue(null)).toBe(true));
  it("leaves two weeks between", () => {
    expect(askDue({ times: 1, last: 0 }, 13 * day)).toBe(false);
    expect(askDue({ times: 1, last: 0 }, 15 * day)).toBe(true);
  });
  it("stops after three", () => expect(askDue({ times: 3, last: 0 }, 400 * day)).toBe(false));
});
