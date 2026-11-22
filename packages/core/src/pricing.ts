import { createPublicClient, defineChain, http, parseAbi, type Address } from 'viem';

/** Chainlink Data Feeds on Base mainnet: invoices are priced on the chain they settle on. */
export const DEFAULT_PRICE_RPC = 'https://mainnet.base.org';
export const PRICE_CHAIN_ID = 8453;
export const USDC_USD_FEED = '0x7e860098F58bBFC8648a4311b374B1D669a2bc6B' as Address;
export const feedAbi = parseAbi([
  'function description() view returns (string)',
  'function decimals() view returns (uint8)',
  'function latestRoundData() view returns (uint80 roundId,int256 answer,uint256 startedAt,uint256 updatedAt,uint80 answeredInRound)',
  'function getRoundData(uint80 roundId) view returns (uint80,int256,uint256,uint256,uint80)',
]);

export const CURRENCIES = [
  { code: 'USD', name: 'US Dollar', symbol: '$', decimals: 2, feed: null },
  { code: 'EUR', name: 'Euro', symbol: '€', decimals: 2, feed: '0xc91D87E81faB8f93699ECf7Ee9B44D11e1D53F0F' },
  { code: 'GBP', name: 'British Pound', symbol: '£', decimals: 2, feed: '0xCceA6576904C118037695eB71195a5425E69Fa15' },
  { code: 'CHF', name: 'Swiss Franc', symbol: 'CHF', decimals: 2, feed: '0x3A1d6444fb6a402470098E23DaD0B7E86E14252F' },
  { code: 'CAD', name: 'Canadian Dollar', symbol: 'CA$', decimals: 2, feed: '0xA840145F87572E82519d578b1F36340368a25D5d' },
  { code: 'AUD', name: 'Australian Dollar', symbol: 'A$', decimals: 2, feed: '0x46e51B8cA41d709928EdA9Ae43e42193E6CDf229' },
  { code: 'MXN', name: 'Mexican Peso', symbol: 'MX$', decimals: 2, feed: '0x9e8Ee77c76d4fa41306056D1C3196AF5da1600bd' },
  { code: 'BRL', name: 'Brazilian Real', symbol: 'R$', decimals: 2, feed: '0x0b0E64c05083FdF9ED7C5D3d8262c4216eFc9394' },
  { code: 'SGD', name: 'Singapore Dollar', symbol: 'S$', decimals: 2, feed: '0x81575495532fB311Efc5C993B612564274F0949b' },
] as const satisfies readonly { code: string; name: string; symbol: string; decimals: number; feed: Address | null }[];

export type CurrencyCode = typeof CURRENCIES[number]['code'];
export type PricePoint = { feed: Address | null; answer: bigint; decimals: number; roundId: bigint; updatedAt: bigint };
export type UsdcQuote = { currency: CurrencyCode; fiatAmount: bigint; usdcAmount: bigint; fiatUsd: PricePoint; usdcUsd: PricePoint; rate: string; quotedAt: number; chain: 'base-mainnet'; chainId: 8453 };

const baseChain = defineChain({ id: PRICE_CHAIN_ID, name: 'Base', nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: { default: { http: [DEFAULT_PRICE_RPC] } } });

export async function quoteUsdc({ currency, fiatAmount, rpcUrl = DEFAULT_PRICE_RPC, maxAgeSeconds = 86400 + 3600 }: { currency: string; fiatAmount: bigint; rpcUrl?: string; maxAgeSeconds?: number }): Promise<UsdcQuote> {
  const unit = CURRENCIES.find(c => c.code === currency.toUpperCase());
  if (!unit) throw new Error(`Unsupported currency: ${currency}`);
  if (typeof fiatAmount !== 'bigint' || fiatAmount <= 0n) throw new Error('fiatAmount must be a positive integer in minor units');
  if (!Number.isSafeInteger(maxAgeSeconds) || maxAgeSeconds < 0) throw new Error('maxAgeSeconds must be a non-negative integer');
  const client: any = createPublicClient({ chain: baseChain, transport: http(rpcUrl, { timeout: 10_000, retryCount: 0 }) });
  let usdcUsd: PricePoint, fiatUsd: PricePoint;
  try {
    if (await client.getChainId() !== PRICE_CHAIN_ID) throw new Error('wrong chain ID; expected Base 8453');
    const read = async (feed: Address): Promise<PricePoint> => {
      const [decimals, round] = await Promise.all([
        client.readContract({ address: feed, abi: feedAbi, functionName: 'decimals' }),
        client.readContract({ address: feed, abi: feedAbi, functionName: 'latestRoundData' }),
      ]);
      return { feed, answer: BigInt(round[1]), decimals: Number(decimals), roundId: BigInt(round[0]), updatedAt: BigInt(round[3]) };
    };
    [usdcUsd, fiatUsd] = await Promise.all([
      read(USDC_USD_FEED),
      unit.feed ? read(unit.feed) : Promise.resolve({ feed: null, answer: 1n, decimals: 0, roundId: 0n, updatedAt: BigInt(Math.floor(Date.now() / 1000)) }),
    ]);
  } catch (error: any) {
    throw new Error(`Setup required: Chainlink price RPC unreachable at ${rpcUrl}: ${error?.shortMessage ?? error?.message ?? error}`);
  }
  const quotedAt = Math.floor(Date.now() / 1000);
  const validate = (point: PricePoint, pair: string) => {
    if (point.answer <= 0n) throw new Error(`InvalidPrice: ${pair} answer must be positive`);
    if (point.updatedAt === 0n) throw new Error(`InvalidPrice: ${pair} round is incomplete`);
    const age = BigInt(quotedAt) - point.updatedAt;
    if (age < 0n || age > BigInt(maxAgeSeconds)) throw new Error(`StalePrice: ${pair} updated ${age} s ago`);
  };
  validate(fiatUsd, `${unit.code}/USD`);
  validate(usdcUsd, 'USDC/USD');
  const numerator = fiatAmount * fiatUsd.answer * 1_000_000n * 10n ** BigInt(usdcUsd.decimals);
  const denominator = usdcUsd.answer * 10n ** BigInt(unit.decimals + fiatUsd.decimals);
  const usdcAmount = (numerator + denominator - 1n) / denominator;
  const rateNumerator = fiatUsd.answer * 10n ** BigInt(usdcUsd.decimals);
  const rateDenominator = usdcUsd.answer * 10n ** BigInt(fiatUsd.decimals);
  const rateScaled = rateNumerator * 10n ** 12n / rateDenominator;
  const rate = `${rateScaled / 10n ** 12n}.${(rateScaled % 10n ** 12n).toString().padStart(12, '0')}`.replace(/\.?0+$/, '');
  return { currency: unit.code, fiatAmount, usdcAmount, fiatUsd, usdcUsd, rate, quotedAt, chain: 'base-mainnet', chainId: PRICE_CHAIN_ID };
}
