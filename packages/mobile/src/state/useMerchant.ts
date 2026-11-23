// A merchant's NorenProtect profile, read from the chain: terms, bond (USDC) and public record.
import { useCallback, useEffect, useState } from "react";
import type { Address } from "viem";
import { useApp } from "./AppProvider";
import { protectBond, protectRecord, protectTerms, type ProtectRecord, type ProtectTerms } from "../chain/protect";
import { explainError } from "../wallet/WalletProvider";

export type Bond = { staked: bigint; locked: bigint; free: bigint; slashed: bigint };

export function useMerchant(merchant: Address | null) {
  const { oc, cfg, tick } = useApp();
  const [terms, setTerms] = useState<ProtectTerms | null | undefined>(undefined);
  const [record, setRecord] = useState<ProtectRecord | null>(null);
  const [bond, setBond] = useState<Bond | null>(null);
  const [error, setError] = useState<string | null>(null);
  const protect = cfg?.credit?.protect ?? null;

  const load = useCallback(async () => {
    if (!oc || !merchant) return;
    if (!protect) return setError("Setup required: NorenProtect isn't in this server's config (pnpm dev:all on the base branch)");
    try {
      const [t, r, b] = await Promise.all([
        protectTerms(oc.pub, protect, merchant),
        protectRecord(oc.pub, protect, merchant),
        protectBond(oc.pub, protect, merchant, cfg!.deployment.usdc),
      ]);
      setTerms(t);
      setRecord(r);
      setBond(b);
      setError(null);
    } catch (e) {
      setError(explainError(e));
    }
  }, [oc, merchant, protect, cfg]);

  useEffect(() => {
    load();
  }, [load, tick]);
  return { terms, record, bond, error, reload: load, protect };
}
