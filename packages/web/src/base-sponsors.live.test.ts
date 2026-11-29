// Builder Code (ERC-8021) encoding against Base's own worked example, and Basenames read from Base mainnet (public RPC).
//   pnpm exec vitest run packages/web/src/base-sponsors.live.test.ts
import { describe, expect, it } from "vitest";
import { createPublicClient, http } from "viem";
import { builderCodeSuffix, builderCodesOf } from "./builder-code";
import { basenameOf, resolveBasename, toAddress } from "./basenames";

const pub = createPublicClient({ transport: http(process.env.NOREN_BASE_MAINNET_RPC ?? "https://mainnet.base.org") }) as any;

describe("Builder Codes (ERC-8021)", () => {
  it("encodes Base's documented example byte for byte", () => {
    expect(builderCodeSuffix(["bc_b7k3p9da"])).toBe("0x62635f62376b33703964610b0080218021802180218021802180218021");
  });
  it("reads the codes back from the end of calldata, and finds none in plain calldata", () => {
    const data = `0xa9059cbb${"00".repeat(64)}${builderCodeSuffix(["bc_b7k3p9da", "noren"]).slice(2)}` as const;
    expect(builderCodesOf(data)).toEqual(["bc_b7k3p9da", "noren"]);
    expect(builderCodesOf(`0xa9059cbb${"00".repeat(64)}`)).toBeNull();
  });
  it("refuses codes it can't encode", () => {
    expect(() => builderCodeSuffix([])).toThrow();
    expect(() => builderCodeSuffix(["a,b"])).toThrow();
  });
});

describe("Basenames on Base mainnet", () => {
  it("resolves jesse.base.eth and reverse-resolves its address back to it", async () => {
    const a = await resolveBasename(pub, "jesse.base.eth");
    expect(a).toBe("0x2211d1D0020DAEA8039E46Cf1367962070d77DA9");
    expect(await basenameOf(pub, a!)).toBe("jesse.base.eth");
  });
  it("answers null for an address without a basename and an error for a name without an address", async () => {
    expect(await basenameOf(pub, "0x000000000000000000000000000000000000dEaD")).toBeNull();
    expect(await toAddress(pub, "no-such-name-noren-test-8453.base.eth")).toEqual({ error: "no-such-name-noren-test-8453.base.eth has no address on Base" });
    expect(await toAddress(pub, "jesse.base.eth")).toEqual({ address: "0x2211d1D0020DAEA8039E46Cf1367962070d77DA9", name: "jesse.base.eth" });
    expect(await toAddress(pub, "hello")).toHaveProperty("error");
  });
}, 60_000);
