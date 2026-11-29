// A transaction sent through a wallet client with Noren's Builder Code suffix carries the code on chain (ERC-8021),
// and Basenames resolve on a Base mainnet fork exactly as on Base. Fork only; reverted afterwards.
//   NOREN_BASE_RPC=http://127.0.0.1:8720 pnpm exec vitest run --config /dev/null packages/web/src/base-sponsors.fork.test.ts
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPublicClient, createWalletClient, http, parseAbi, toHex, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { builderCodeSuffix, builderCodesOf } from "./builder-code";
import { basenameOf, resolveBasename } from "./basenames";

const RPC = process.env.NOREN_BASE_RPC ?? "http://127.0.0.1:8720";
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const pub = createPublicClient({ transport: http(RPC) }) as any;
let snap: Hex;
beforeAll(async () => {
  if (Number(await pub.getChainId()) !== 8453) throw new Error(`Setup required: a Base mainnet fork at ${RPC}`);
  snap = await pub.request({ method: "evm_snapshot" });
});
afterAll(async () => { if (snap) await pub.request({ method: "evm_revert", params: [snap] }); });

describe("Base sponsors on the fork", () => {
  it("a wallet client with dataSuffix puts the builder code at the end of the transaction's calldata", async () => {
    const account = privateKeyToAccount(generatePrivateKey());
    await pub.request({ method: "anvil_setBalance", params: [account.address, toHex(10n ** 17n)] });
    const wallet = createWalletClient({ account, transport: http(RPC), dataSuffix: builderCodeSuffix(["bc_noren01"]) });
    const hash = await wallet.writeContract({ address: USDC, abi: parseAbi(["function approve(address,uint256) returns (bool)"]), functionName: "approve", args: [account.address, 1n], chain: null });
    const r = await pub.waitForTransactionReceipt({ hash });
    expect(r.status).toBe("success"); // the suffix doesn't break the call
    const tx = await pub.getTransaction({ hash });
    expect(builderCodesOf(tx.input)).toEqual(["bc_noren01"]);
  });
  it("Basenames resolve on the fork from Base's own state", async () => {
    const a = await resolveBasename(pub, "jesse.base.eth");
    expect(a).toBe("0x2211d1D0020DAEA8039E46Cf1367962070d77DA9");
    expect(await basenameOf(pub, a!)).toBe("jesse.base.eth");
  });
});
