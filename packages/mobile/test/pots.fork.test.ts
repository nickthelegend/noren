/// <reference types="node" />
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createPublicClient, createTestClient, createWalletClient, defineChain, erc20Abi, http, parseEther, type Address } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { base } from "viem/chains";
import {
  approveSpend, chipIntoPot, claimShare, createPot, executeSpend, myPots, potName,
  proposeClose, readPot, shareOf, spendFromPot,
} from "../src/chain/pots";

// Run against a disposable Base fork on loopback. Signing accounts exist only in memory for this run.
test("two mobile wallets create a pot, fund an approved spend, close and claim their shares", async () => {
  const rpc = new URL(process.env.NOREN_POT_TEST_RPC || "http://127.0.0.1:8720");
  assert.ok(["127.0.0.1", "localhost"].includes(rpc.hostname));
  const chain = defineChain({ id: base.id, name: "Base fork", nativeCurrency: base.nativeCurrency, rpcUrls: { default: { http: [rpc.href] } } });
  const transport = http(rpc.href);
  const pub = createPublicClient({ chain, transport, pollingInterval: 100 });
  const node = createTestClient({ mode: "anvil", chain, transport });
  const meta = await node.getAutomine();
  assert.equal(meta, true, "requires an auto-mining Anvil fork");
  const usdc = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
  const holder: Address = "0x498581fF718922c3f8e6A244956aF099B2652b2b";
  const snapshot = await node.snapshot();
  try {
    const account = () => privateKeyToAccount(generatePrivateKey());
    const alice = account(), bob = account();
    const wallets = [alice, bob].map((signer) => createWalletClient({ account: signer, chain, transport }));
    for (const address of [alice.address, bob.address, holder] as const) await node.setBalance({ address, value: parseEther("1") });
    const artifact = JSON.parse(readFileSync(new URL("../../stocks/contracts/out/NorenPot.sol/NorenPotFactory.json", import.meta.url), "utf8"));
    const hash = await wallets[0].deployContract({ abi: artifact.abi, bytecode: artifact.bytecode.object, args: [usdc] });
    const { contractAddress: factory } = await pub.waitForTransactionReceipt({ hash });
    assert.ok(factory);
    const [a, b] = wallets.map((wallet) => ({ pub, wallet, address: wallet.account.address, chain, credit: { pots: factory } }));

    await node.impersonateAccount({ address: holder });
    try {
      const treasury = createWalletClient({ account: holder, chain, transport });
      for (const member of [alice, bob]) {
        const tx = await treasury.writeContract({ address: usdc, abi: erc20Abi, functionName: "transfer", args: [member.address, 30_000_000n] });
        assert.equal((await pub.waitForTransactionReceipt({ hash: tx })).status, "success");
      }
    } finally {
      await node.stopImpersonatingAccount({ address: holder });
    }
    const { pot } = await createPot(a, { name: "Trip", members: [a.address, b.address], approvalsNeeded: 2, smallSpendLimit: 0n, proposalTtl: 86400 });
    assert.deepEqual(await myPots(b), [pot]);
    assert.equal(await potName(a, pot), "Trip");
    await chipIntoPot(a, pot, 30_000_000n);
    await spendFromPot(a, pot, b.address, 40_000_000n, "Tickets");
    await approveSpend(b, pot, 0n);
    const [pending] = (await readPot(b, pot)).proposals;
    assert.deepEqual([pending.memo, pending.mine, pending.approvals, pending.executed], ["Tickets", true, 2, false]);
    await chipIntoPot(b, pot, 30_000_000n);
    await executeSpend(a, pot, 0n);
    await proposeClose(a, pot);
    await approveSpend(b, pot, 1n);
    const closed = await readPot(a, pot);
    assert.ok(closed.closed);
    assert.equal(shareOf(closed), 10_000_000n);
    for (const member of [a, b]) await claimShare(member, pot);
    assert.equal((await readPot(b, pot)).balance, 0n);
    assert.equal(await pub.readContract({ address: usdc, abi: erc20Abi, functionName: "balanceOf", args: [b.address] }), 50_000_000n);
  } finally {
    await node.revert({ id: snapshot });
  }
});
