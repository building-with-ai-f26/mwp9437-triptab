/**
 * sweep_test_accounts() (migration 20261130180000): who may call it. Only a signed-in test account
 * can, and it answers with how many old test accounts it cleared. Run: npm run test:rls.
 */
import { describe, expect, it } from "vitest";
import { client, signedIn } from "./test/live";

describe("clearing old test accounts", () => {
  it("someone not signed in can't", async () => {
    const { error } = await client().rpc("sweep_test_accounts");
    expect(error).not.toBeNull();
  });

  it("a test account can, and gets back a count", async () => {
    const me = await signedIn("sweeper", "Sam");
    const { data, error } = await me.rpc("sweep_test_accounts");
    expect(error).toBeNull();
    expect(typeof data).toBe("number");
  });
});
